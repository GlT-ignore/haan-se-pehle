import type Database from "better-sqlite3";
import { Hono } from "hono";
import {
  AssistBody,
  CounselorSessionBody,
  type CounselorSession,
  type CounselorSessionRow,
} from "../shared/schema.ts";
import {
  createSession,
  secondsUntilUsageReset,
  sessionById,
  withoutNulls,
  type SessionRow,
} from "./db.ts";
import { jsonLimit, readBody, requireJson } from "./http.ts";
import {
  codeLocked,
  linkExpiry,
  newCode,
  partStates,
  sessionStatus,
  setPass,
  todayInIndia,
} from "./patient.ts";
import { liveVersion, loadVersion } from "./procedures.ts";
import { appendEvent, closedRace, sealed } from "./record.ts";
import {
  hashPin,
  requireStaff,
  staffById,
  type Staff,
  type StaffEnv,
} from "./staff.ts";

const LIST_LIMIT = 200;
const DAY_MS = 24 * 60 * 60 * 1000;
const NO_SESSION = { error: "No such conversation." };

// "2027-02-31" parses as a later day in some engines, so the date must read back as itself.
function isCalendarDate(date: string): boolean {
  const time = Date.parse(`${date}T00:00:00.000Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date);
}

function procedureOf(db: Database.Database, session: SessionRow) {
  const version = loadVersion(db, session.procedure_version_id);
  if (!version?.content)
    throw new Error(`Session ${session.id} has no procedure content`);
  return { version, content: version.content };
}

const nameOf = (db: Database.Database, id: number | undefined) =>
  id === undefined ? undefined : staffById(db, id)?.name;

// The counselor's view of one conversation; the demo tour shows it for a demo session too.
export function deskDetail(
  db: Database.Database,
  session: SessionRow,
): CounselorSession {
  const { version, content } = procedureOf(db, session);
  const states = partStates(db, session, content);
  return {
    id: session.id,
    patientName: session.patient_name,
    phone: session.phone,
    age: session.age,
    sex: session.sex,
    mrn: session.mrn,
    surgeryDate: session.surgery_date,
    surgeon: nameOf(db, session.surgeon_id),
    language: session.language,
    procedure: { nameEn: version.nameEn, title: content.title },
    consentPath: session.consent_path,
    pathReason: session.path_reason,
    guardianName: session.guardian_name,
    guardianRelation: session.guardian_relation,
    patientToken: session.patient_token,
    summaryToken: session.summary_token,
    expiresAt: session.expires_at,
    status: sessionStatus(db, session, content),
    codeLocked: codeLocked(session),
    codeEnteredAt: session.otp_verified_at,
    assistedBy: session.assisted_by,
    recordingStopped: session.recording_stopped_at !== undefined,
    parts: content.parts.map((part, i) => {
      const state = states[i];
      return {
        title: part.title,
        state: state?.finished
          ? "done"
          : state?.reached
            ? "in_progress"
            : "not_reached",
      };
    }),
    closedAt: session.closed_at,
    closedBy: nameOf(db, session.closed_by),
  };
}

// The counselor desk (S1 to S4, S14): create a conversation, see each one, read out the code, start it assisted.
export function counselorRoutes(
  db: Database.Database,
  settings: { dailySessionCap: number },
): Hono<StaffEnv> {
  const api = new Hono<StaffEnv>();
  api.onError(closedRace);
  const counselor = requireStaff(db, "counselor");

  function staffSession(id: string): SessionRow | undefined {
    const session = sessionById(db, id);
    return session && session.is_demo === 0 ? session : undefined;
  }

  // A new code turns off every device that entered the old one, and clears the lock.
  async function freshCode(session: SessionRow, by: Staff): Promise<string> {
    const otp = newCode();
    const hash = await hashPin(otp);
    db.transaction(() => {
      db.prepare(
        "UPDATE sessions SET otp_hash = ?, otp_fails = 0, otp_locked_until = NULL, otp_verified_at = NULL WHERE id = ?",
      ).run(hash, session.id);
      appendEvent(db, session.id, "otp.reset", { byStaffId: by.id });
    })();
    return otp;
  }

  api.post("/sessions", counselor, requireJson, jsonLimit, async (c) => {
    const parsed = CounselorSessionBody.safeParse(await readBody(c));
    if (!parsed.success) {
      const custom = parsed.error.issues.find((i) => i.code === "custom");
      return c.json(
        {
          error:
            custom?.message ??
            "Fill in the patient's name, a 10-digit phone, age, sex, surgery date, surgeon, language and operation.",
        },
        400,
      );
    }
    const body = parsed.data;
    const surgeon = staffById(db, body.surgeonId);
    if (surgeon?.role !== "surgeon")
      return c.json({ error: "Pick a surgeon from the list." }, 400);
    const today = todayInIndia();
    const lastDay = todayInIndia(Date.now() + 365 * DAY_MS);
    if (
      !isCalendarDate(body.surgeryDate) ||
      body.surgeryDate < today ||
      body.surgeryDate > lastDay
    )
      return c.json(
        { error: "Pick a surgery date from today to a year from now." },
        400,
      );
    // The form sends the live version it showed; one retired since then is refused rather than swapped silently.
    const version =
      body.procedureVersionId === undefined
        ? liveVersion(db, body.procedure, body.language)
        : loadVersion(db, body.procedureVersionId);
    if (
      version &&
      (version.slug !== body.procedure || version.language !== body.language)
    )
      return c.json(
        { error: "That script version is for another operation or language." },
        400,
      );
    if (version?.status !== "live")
      return c.json(
        {
          error: version
            ? "That script version is not live. Reload the form and pick the operation again."
            : "This operation is not ready in that language yet.",
        },
        409,
      );
    const otp = newCode();
    const otpHash = await hashPin(otp);
    const self = body.consentPath === "self";
    const row = createSession(db, {
      patientName: body.patientName,
      language: body.language,
      ttlDays: 1,
      dailyCap: settings.dailySessionCap,
      procedureVersionId: version.id,
      counselorId: c.get("staff").id,
      details: {
        phone: body.phone,
        surgeryDate: body.surgeryDate,
        age: body.age,
        sex: body.sex,
        mrn: body.mrn || undefined,
        surgeonId: surgeon.id,
        consentPath: body.consentPath,
        pathReason: self ? undefined : body.pathReason,
        guardianName: self ? undefined : body.guardianName,
        guardianRelation: self ? undefined : body.guardianRelation,
        otpHash,
        expiresAt: linkExpiry(body.surgeryDate),
      },
    });
    if (!row)
      return c.json({ error: "Too many sessions today. Try tomorrow." }, 429, {
        "Retry-After": String(secondsUntilUsageReset()),
      });
    return c.json({ id: row.id, otp }, 201);
  });

  api.get("/sessions", counselor, (c) => {
    const rows = (
      db
        .prepare(
          "SELECT * FROM sessions WHERE is_demo = 0 ORDER BY created_at DESC LIMIT ?",
        )
        .all(LIST_LIMIT) as Record<string, unknown>[]
    ).map((row) => withoutNulls<SessionRow>(row));
    const list: CounselorSessionRow[] = rows.map((session) => {
      const { version, content } = procedureOf(db, session);
      return {
        id: session.id,
        patientName: session.patient_name,
        procedure: version.nameEn,
        surgeryDate: session.surgery_date,
        status: sessionStatus(db, session, content),
        createdAt: session.created_at,
      };
    });
    return c.json(list);
  });

  api.get("/sessions/:id", counselor, (c) => {
    const session = staffSession(c.req.param("id"));
    if (!session) return c.json(NO_SESSION, 404);
    return c.json(deskDetail(db, session));
  });

  api.post("/sessions/:id/code", counselor, requireJson, async (c) => {
    const session = staffSession(c.req.param("id"));
    if (!session) return c.json(NO_SESSION, 404);
    const closed = sealed(c, session);
    if (closed) return closed;
    return c.json({ otp: await freshCode(session, c.get("staff")) });
  });

  // S14: the counselor's own device gets the pass, so the patient starts there without the code, and every answer
  // given on it is marked assisted with the helper's name.
  api.post(
    "/sessions/:id/assist",
    counselor,
    requireJson,
    jsonLimit,
    async (c) => {
      const session = staffSession(c.req.param("id"));
      if (!session) return c.json(NO_SESSION, 404);
      const closed = sealed(c, session);
      if (closed) return closed;
      const parsed = AssistBody.safeParse(await readBody(c));
      if (!parsed.success)
        return c.json({ error: "Send the helper's name." }, 400);
      const { helperName } = parsed.data;
      db.transaction(() => {
        db.prepare("UPDATE sessions SET assisted_by = ? WHERE id = ?").run(
          helperName,
          session.id,
        );
        appendEvent(db, session.id, "assist.started", {
          helperName,
          byStaffId: c.get("staff").id,
        });
      })();
      const updated = sessionById(db, session.id) ?? session;
      setPass(c, updated, "assisted");
      return c.json({ patientToken: session.patient_token });
    },
  );

  return api;
}
