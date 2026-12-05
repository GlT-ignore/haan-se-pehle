import { readFileSync } from "node:fs";
import type Database from "better-sqlite3";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { match } from "../shared/matcher.ts";
import { isFinished, isUnheard } from "../shared/rules.ts";
import {
  CloseBody,
  DemoSchema,
  OtpBody,
  type DemoReply,
  SaathiSchema,
  SpokenBody,
  forVoice,
  type AnswerSource,
  type Part,
  type Procedure,
  type RecheckHeard,
  type RecordView,
  type SurgeonSession,
  type TranscriptEntry,
  type Verify,
} from "../shared/schema.ts";
import {
  countSpeechCall,
  findBySummaryToken,
  saveAudio,
  spendsPaidCalls,
  withoutNulls,
  type SarvamCaps,
  type SessionRow,
} from "./db.ts";
import { jsonLimit, limitBody, readBody, requireJson } from "./http.ts";
import {
  identityUnmatched,
  partStates,
  patientCodeTry,
  signCodeState,
  signedAs,
  type CodeCheck,
} from "./patient.ts";
import { loadVersion } from "./procedures.ts";
import {
  appendEvent,
  closedRace,
  sealed,
  sessionEvents,
  sha256Hex,
  simulateTamper,
  undoTamper,
  verifyChain,
  type StepCheck,
} from "./record.ts";
import {
  AUDIO_TYPES,
  checkAnswer,
  isAudio,
  KEYLESS_TODAY,
  paidCaller,
  requireJsonOrAudio,
  SPEECH_CALLS_PER_SESSION,
  speechLimit,
} from "./routes.ts";
import { sarvamMode, stt } from "./sarvam.ts";
import {
  requireStaff,
  signedInStaff,
  staffById,
  staffList,
  type Staff,
  type StaffEnv,
} from "./staff.ts";

function readContent(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../content/${name}`, import.meta.url), "utf8"),
  );
}

const saathi = SaathiSchema.parse(readContent("saathi.json"));
const demo = DemoSchema.parse(readContent("demo-ramesh.json"));

const GONE = { error: "This link is not valid or has expired." };
const NO_TURNS = {
  error: "This conversation has used all its listening turns.",
};
const NOT_OPEN = {
  error: "This point is already covered or noted. Refresh to see it.",
};
const STILL_OPEN = {
  error: "Go over every open point and question before closing.",
};
const HONEST_NOTE =
  "Verify finds edits made outside the app. The storage is not tamper-proof.";
const UNSIGNED =
  "Unsigned draft. Not a consent until the patient and surgeon both sign.";
const SIGNED = "Closed and signed by both: this is the patient's consent.";
const SIGNED_TALK =
  "Closed and signed by both. The hospital consent form is signed separately.";
const DECLINED_EXPORT =
  "The patient stopped the recorded consent. The surgeon takes consent in person.";
const MACHINE_ENGLISH =
  "Machine translation. The patient's own words are above.";
// Two signatures of up to 200000 characters each, with room for the JSON around them.
const closeLimit = limitBody(420 * 1024);
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SESSIONS_LISTED = 100;

type EnglishLine = { english: string | undefined; machine: boolean };
const NO_ENGLISH: EnglishLine = { english: undefined, machine: false };

type AnswerRecord = {
  id: number;
  part_id: string;
  try_no: number;
  transcript: string;
  heard_right: number | undefined;
  covered: string[];
  tapped: string[];
  assisted_by: string | undefined;
  created_at: string;
  audio_id: number | undefined;
};

type RecheckRecord = {
  id: number;
  part_id: string;
  point_id: string;
  kind: "said_back" | "discussed" | "ask_again";
  transcript: string | undefined;
  audio_id: number | undefined;
  by_name: string;
  at: string;
};

type QuestionRecord = {
  id: number;
  part_id: string;
  answer_id: number | undefined;
  text: string;
  created_at: string;
  answered_at: string | undefined;
  answered_name: string | undefined;
};

function list(text: string): string[] {
  const value: unknown = JSON.parse(text);
  return Array.isArray(value) ? value.map(String) : [];
}

function answersOf(db: Database.Database, sessionId: string): AnswerRecord[] {
  const rows = db
    .prepare(
      `SELECT answers.id, answers.part_id, answers.try_no, answers.transcript, answers.heard_right, answers.covered,
         answers.tapped, answers.assisted_by, answers.created_at, audio.id AS audio_id
       FROM answers LEFT JOIN audio ON audio.answer_id = answers.id AND audio.kind = 'patient'
       WHERE answers.session_id = ? ORDER BY answers.id`,
    )
    .all(sessionId) as Record<string, unknown>[];
  return rows.map((row) => {
    const answer = withoutNulls<
      Omit<AnswerRecord, "covered" | "tapped"> & {
        covered: string;
        tapped: string;
      }
    >(row);
    return {
      ...answer,
      covered: list(answer.covered),
      tapped: list(answer.tapped),
    };
  });
}

function rechecksOf(db: Database.Database, sessionId: string): RecheckRecord[] {
  return (
    db
      .prepare(
        `SELECT recheck.id, recheck.part_id, recheck.point_id, recheck.kind, recheck.transcript, recheck.audio_id,
           staff.name AS by_name, recheck.at
         FROM recheck JOIN staff ON staff.id = recheck.by_staff_id WHERE recheck.session_id = ? ORDER BY recheck.id`,
      )
      .all(sessionId) as Record<string, unknown>[]
  ).map((row) => withoutNulls<RecheckRecord>(row));
}

function questionsOf(
  db: Database.Database,
  sessionId: string,
): QuestionRecord[] {
  return (
    db
      .prepare(
        `SELECT questions.id, questions.part_id, questions.answer_id, questions.text, questions.created_at,
           questions.answered_at, staff.name AS answered_name
         FROM questions LEFT JOIN staff ON staff.id = questions.answered_by
         WHERE questions.session_id = ? ORDER BY questions.id`,
      )
      .all(sessionId) as Record<string, unknown>[]
  ).map((row) => withoutNulls<QuestionRecord>(row));
}

// Covered comes only from the patient's own words; an in-person note keeps the point apart from Covered.
function pointStatus(
  part: Part,
  pointId: string,
  answers: AnswerRecord[],
  rechecks: RecheckRecord[],
) {
  const first = answers.find(
    (a) =>
      a.part_id === part.id &&
      a.heard_right === 1 &&
      a.covered.includes(pointId),
  );
  const resolved = rechecks.find(
    (r) =>
      r.part_id === part.id && r.point_id === pointId && r.kind !== "ask_again",
  );
  if (first) return { status: "covered" as const, first, resolved: undefined };
  if (!resolved) return { status: "to_discuss" as const, first, resolved };
  return {
    status:
      resolved.kind === "said_back"
        ? ("said_back" as const)
        : ("discussed" as const),
    first,
    resolved,
  };
}

function procedureOf(db: Database.Database, session: SessionRow): Procedure {
  const content = loadVersion(db, session.procedure_version_id)?.content;
  if (!content)
    throw new Error(`Session ${session.id} has no procedure content`);
  return content;
}

const isTap = (a: AnswerRecord) => a.heard_right === 1 && a.transcript === "";

const IdentityChecked = z.object({
  words: z.string(),
  codeShown: z.string(),
  matched: z.boolean(),
  clipSha256: z.string().optional(),
});

const SavedHints = z.object({
  partId: z.string(),
  answerId: z.number().optional(),
  hints: z.array(z.object({ pointId: z.string(), quote: z.string() })),
});

function payloadOf(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

// Mounted at /api, so the token routes (/verify/:token, /record/:token/...) can live here next to /api/surgeon/*.
export function surgeonRoutes(
  db: Database.Database,
  settings: SarvamCaps & { hospitalName: string },
): Hono<StaffEnv> {
  const api = new Hono<StaffEnv>();
  api.onError(closedRace);
  api.use("/surgeon/*", requireStaff(db, "surgeon"));

  const paidCall = paidCaller(db, settings);

  const nameOf = (id: number | undefined) =>
    id === undefined ? undefined : staffById(db, id)?.name;

  // A demo session needs no sign-in: anyone can make one, so it holds nothing real.
  // On a demo, a counselor's sign-in counts as none, so the tour also runs where the counselor is signed in.
  function actorFor(
    c: Context,
    session: SessionRow,
  ): Staff | { status: 401 | 403; error: string } {
    const staff = signedInStaff(db, c);
    if (staff && (staff.role === "surgeon" || session.is_demo !== 1)) {
      if (staff.role !== "surgeon")
        return { status: 403, error: "This needs a surgeon sign-in." };
      if (session.surgeon_id !== undefined && session.surgeon_id !== staff.id)
        return {
          status: 403,
          error: `This conversation is for ${nameOf(session.surgeon_id) ?? "another surgeon"}.`,
        };
      return staff;
    }
    if (session.is_demo === 1) {
      const surgeon =
        (session.surgeon_id !== undefined
          ? staffById(db, session.surgeon_id)
          : undefined) ?? staffList(db).find((s) => s.role === "surgeon");
      if (surgeon) return surgeon;
    }
    return { status: 401, error: "Sign in first." };
  }

  function acting(
    c: Context,
  ): { session: SessionRow; staff: Staff } | Response {
    const session = findBySummaryToken(db, c.req.param("token") ?? "");
    if (!session) return c.json(GONE, 404);
    const staff = actorFor(c, session);
    if ("error" in staff) return c.json({ error: staff.error }, staff.status);
    return sealed(c, session) ?? { session, staff };
  }

  // A close and a write race only while the write waits on Sarvam; appendEvent then refuses and rolls the write back.
  function saveOrRefuse(c: Context, save: () => void): Response | undefined {
    try {
      save();
      return undefined;
    } catch (error) {
      return closedRace(error as Error, c);
    }
  }

  // An English line saved before the machineEnglish flag was a translation on every session but a plain demo.
  function englishOf(session: SessionRow) {
    const byAnswer = new Map<number, EnglishLine>();
    const byRecheck = new Map<number, EnglishLine>();
    for (const event of sessionEvents(db, session.id)) {
      const data = payloadOf(event.payload);
      if (typeof data?.english !== "string" || session.language === "en")
        continue;
      const line = {
        english: data.english,
        machine:
          typeof data.machineEnglish === "boolean"
            ? data.machineEnglish
            : spendsPaidCalls(session),
      };
      if (event.type === "answer.saved" && typeof data.answerId === "number")
        byAnswer.set(data.answerId, line);
      if (event.type === "recheck.saved" && typeof data.recheckId === "number")
        byRecheck.set(data.recheckId, line);
    }
    const replies = demo.replies[session.language];
    const scripted = (lines: DemoReply[], text: string): EnglishLine => {
      const en =
        session.is_demo === 1
          ? lines.find((line) => (line.heard ?? line.said) === text)?.en
          : undefined;
      return { english: en, machine: false };
    };
    return {
      answer: (a: AnswerRecord) =>
        session.language === "en"
          ? NO_ENGLISH
          : (byAnswer.get(a.id) ??
            scripted(replies.parts[a.part_id] ?? [], a.transcript)),
      recheck: (r: RecheckRecord) =>
        session.language === "en"
          ? NO_ENGLISH
          : (byRecheck.get(r.id) ??
            scripted([replies.recheck], r.transcript ?? "")),
      machine: [...byAnswer.values(), ...byRecheck.values()].some(
        (line) => line.machine,
      ),
    };
  }

  function hintsOf(session: SessionRow, answers: AnswerRecord[]) {
    const kept = new Set(
      answers.filter((a) => a.heard_right === 1).map((a) => a.id),
    );
    const hints = new Map<string, string>();
    for (const event of sessionEvents(db, session.id)) {
      if (event.type !== "answer.saved" && event.type !== "recheck.saved")
        continue;
      const saved = SavedHints.safeParse(payloadOf(event.payload));
      if (!saved.success) continue;
      const { partId, answerId, hints: quotes } = saved.data;
      if (event.type === "answer.saved" && !kept.has(answerId ?? -1)) continue;
      for (const h of quotes) hints.set(`${partId} ${h.pointId}`, h.quote);
    }
    return (partId: string, pointId: string) =>
      hints.get(`${partId} ${pointId}`);
  }

  function recordView(
    c: Context,
    session: SessionRow,
    token: string,
  ): RecordView {
    const procedure = procedureOf(db, session);
    const answers = answersOf(db, session.id);
    const rechecks = rechecksOf(db, session.id);
    const questions = questionsOf(db, session.id);
    const english = englishOf(session);
    const hintOf = hintsOf(session, answers);
    const language = session.language;
    const clip = (id: number | undefined) =>
      id === undefined ? undefined : `/api/record/${token}/clips/${id}`;
    const say = (text: {
      hi: string;
      hiMale?: string;
      te: string;
      en: string;
    }) => {
      const line = forVoice(text, session.voice);
      return {
        kind: "saathi" as const,
        text: line[language],
        english: line.en,
      };
    };

    const parts = procedure.parts.map((part) => {
      const mine = answers.filter((a) => a.part_id === part.id);
      const kept = mine.filter((a) => a.heard_right === 1);
      const covered = new Set(kept.flatMap((a) => a.covered));
      return {
        id: part.id,
        title: part.title,
        reached: mine.length > 0,
        finished: isFinished(part, covered, kept.length) || kept.some(isTap),
        points: part.points.map((point) => {
          const { status, first, resolved } = pointStatus(
            part,
            point.id,
            answers,
            rechecks,
          );
          let words: RecordView["parts"][number]["points"][number]["words"];
          if (first)
            words = {
              text: first.transcript,
              ...english.answer(first),
              at: first.created_at,
              clip: clip(first.audio_id),
              inPerson: false,
              secondTry: first.try_no > 1,
            };
          else if (resolved?.kind === "said_back")
            words = {
              text: resolved.transcript ?? "",
              ...english.recheck(resolved),
              at: resolved.at,
              clip: clip(resolved.audio_id),
              inPerson: true,
              secondTry: false,
            };
          return {
            id: point.id,
            label: point.label,
            status,
            tapped: kept.some((a) => a.tapped.includes(point.id)),
            words,
            note:
              resolved?.kind === "discussed"
                ? { at: resolved.at, by: resolved.by_name }
                : undefined,
            hint:
              status === "to_discuss" ? hintOf(part.id, point.id) : undefined,
          };
        }),
      };
    });

    const transcript: TranscriptEntry[] = [];
    for (const part of procedure.parts) {
      const mine = answers.filter((a) => a.part_id === part.id);
      if (mine.length === 0) continue;
      transcript.push(say(part.ask));
      const covered = new Set<string>();
      let tries = 0;
      for (const answer of mine) {
        if (isTap(answer)) {
          transcript.push(say(saathi.tapPrompt), {
            kind: "tapped",
            at: answer.created_at,
            labels: part.points
              .filter((p) => answer.tapped.includes(p.id))
              .map((p) => p.label),
            assistedBy: answer.assisted_by,
          });
          transcript.push(say(saathi.toDiscuss));
          break;
        }
        transcript.push({
          kind: "patient",
          at: answer.created_at,
          inPerson: false,
          text: answer.transcript,
          ...english.answer(answer),
          clip: clip(answer.audio_id),
          takenBack: answer.heard_right !== 1,
          assistedBy: answer.assisted_by,
        });
        if (answer.heard_right !== 1) {
          transcript.push(say(part.ask));
          continue;
        }
        tries += 1;
        answer.covered.forEach((id) => covered.add(id));
        if (questions.some((q) => q.answer_id === answer.id))
          transcript.push(say(saathi.questionSaved));
        const missed = part.points.filter((p) => !covered.has(p.id));
        if (isFinished(part, covered, tries)) {
          transcript.push(
            say(missed.length > 0 ? saathi.toDiscuss : saathi.partDone),
          );
        } else {
          missed.forEach((p) => transcript.push(say(p.reexplain)));
          transcript.push(say(part.ask));
        }
      }
    }
    const events = sessionEvents(db, session.id);
    const identityClips = db
      .prepare(
        "SELECT id, sha256 FROM audio WHERE session_id = ? AND kind = 'identity'",
      )
      .all(session.id) as { id: number; sha256: string }[];
    const identity: TranscriptEntry[] = events
      .filter((e) => e.type === "identity.checked")
      .flatMap((e, i) => {
        const data = IdentityChecked.safeParse(payloadOf(e.payload));
        if (!data.success) return [];
        const sha = data.data.clipSha256;
        return [
          say(i === 0 ? saathi.identityAsk : saathi.identityAgain),
          {
            kind: "identity" as const,
            at: e.at,
            text: data.data.words,
            codeShown: data.data.codeShown,
            matched: data.data.matched,
            clip: clip(identityClips.find((c) => c.sha256 === sha)?.id),
          },
        ];
      });
    transcript.unshift(...identity);
    // The final ask saves no answer row, so it shows here only when the patient asked something that was saved.
    for (const q of questions.filter((q) => q.answer_id === undefined))
      transcript.push(say(saathi.finalQuestion), {
        kind: "patient",
        at: q.created_at,
        inPerson: false,
        text: q.text,
        ...NO_ENGLISH,
        clip: undefined,
        takenBack: false,
        assistedBy: undefined,
      });
    // Since the e-consent rule a stop ends the talk; older records stopped the recording and went on as text.
    const stop = session.declined_at
      ? {
          at: session.declined_at,
          kind: "declined" as const,
          line: saathi.declined,
        }
      : session.recording_stopped_at
        ? {
            at: session.recording_stopped_at,
            kind: "stopped" as const,
            line: saathi.stopConfirm,
          }
        : undefined;
    if (stop) {
      const next = transcript.findIndex(
        (e) => "at" in e && e.at.localeCompare(stop.at) > 0,
      );
      transcript.splice(
        next < 0 ? transcript.length : next,
        0,
        { kind: stop.kind, at: stop.at },
        say(stop.line),
      );
    }

    const pointLabel = (partId: string, pointId: string) =>
      procedure.parts
        .find((p) => p.id === partId)
        ?.points.find((p) => p.id === pointId)?.label ?? {
        hi: pointId,
        te: pointId,
        en: pointId,
      };
    const inPerson: (TranscriptEntry & { at: string })[] = [
      ...rechecks.map((r) =>
        r.kind === "discussed"
          ? {
              kind: "discussed" as const,
              at: r.at,
              by: r.by_name,
              label: pointLabel(r.part_id, r.point_id),
            }
          : {
              kind: "patient" as const,
              at: r.at,
              inPerson: true,
              text: r.transcript ?? "",
              ...english.recheck(r),
              clip: clip(r.audio_id),
              takenBack: false,
              assistedBy: undefined,
            },
      ),
      ...questions.flatMap((q) =>
        q.answered_at
          ? [
              {
                kind: "answered" as const,
                at: q.answered_at,
                by: q.answered_name ?? "",
                question: q.text,
              },
            ]
          : [],
      ),
    ].sort((a, b) => a.at.localeCompare(b.at));

    // The English line translates the whole answer, so a question's English is the matching question sentence in it.
    const questionEnglish = (q: QuestionRecord): EnglishLine => {
      const answer = answers.find((a) => a.id === q.answer_id);
      const said = answer && english.answer(answer);
      const part = procedure.parts.find((p) => p.id === q.part_id);
      if (!said?.english || !part) return NO_ENGLISH;
      const mine = questions.filter((other) => other.answer_id === q.answer_id);
      const asked = match(part.points, said.english).questions;
      return asked.length === mine.length
        ? { english: asked[mine.indexOf(q)], machine: said.machine }
        : NO_ENGLISH;
    };

    const actor = actorFor(c, session);
    const lastIdentity = identity.findLast((e) => e.kind === "identity");
    const voiceKept = db
      .prepare(
        "SELECT 1 FROM audio WHERE session_id = ? AND kind IN ('patient','recheck') LIMIT 1",
      )
      .get(session.id);

    return {
      hospital: settings.hospitalName,
      canAct:
        !("error" in actor) &&
        session.closed_at === undefined &&
        session.declined_at === undefined,
      actor: "error" in actor ? undefined : actor.name,
      keyless: sarvamMode() === "keyless",
      session: {
        id: session.id,
        patientName: session.patient_name,
        age: session.age,
        sex: session.sex,
        mrn: session.mrn,
        language,
        procedure: {
          nameEn: loadVersion(db, session.procedure_version_id)?.nameEn ?? "",
          title: procedure.title,
        },
        surgeryDate: session.surgery_date,
        surgeon: nameOf(session.surgeon_id),
        consentPath: session.consent_path,
        guardianName: session.guardian_name,
        guardianRelation: session.guardian_relation,
        pathReason: session.path_reason,
        voiceKept: voiceKept !== undefined,
        recordingStoppedAt: session.recording_stopped_at,
        declinedAt: session.declined_at,
        assistedBy: session.assisted_by,
        identity:
          lastIdentity?.kind === "identity"
            ? { matched: lastIdentity.matched, at: lastIdentity.at }
            : undefined,
        signCode: signCodeState(db, session),
        demoCode: session.is_demo === 1 ? session.demo_code : undefined,
        signedAs: signedAs(session, events),
        confirm:
          session.closed_at && !("error" in actor)
            ? { phone: session.phone, patientToken: session.patient_token }
            : undefined,
        demo: session.is_demo === 1,
        createdAt: session.created_at,
        startedAt: events.find((e) => e.type === "session.started")?.at,
        finishedAt:
          answers.length > 0 && parts.every((p) => p.finished)
            ? answers[answers.length - 1].created_at
            : undefined,
        closedAt: session.closed_at,
        closedBy: nameOf(session.closed_by),
      },
      parts,
      questions: questions.map((q) => ({
        id: q.id,
        partId: q.part_id,
        text: q.text,
        ...questionEnglish(q),
        at: q.created_at,
        answeredAt: q.answered_at,
        answeredBy: q.answered_name,
      })),
      transcript: [...transcript, ...inPerson],
      signatures: (
        db
          .prepare(
            "SELECT signer, signer_name, image, at FROM signatures WHERE session_id = ? ORDER BY id",
          )
          .all(session.id) as {
          signer: "patient" | "surgeon";
          signer_name: string;
          image: string;
          at: string;
        }[]
      ).map((s) => ({
        signer: s.signer,
        signerName: s.signer_name,
        image: s.image,
        at: s.at,
      })),
    };
  }

  function hasOpenItems(session: SessionRow): boolean {
    const answers = answersOf(db, session.id);
    const rechecks = rechecksOf(db, session.id);
    const openPoint = procedureOf(db, session).parts.some((part) =>
      part.points.some(
        (p) =>
          pointStatus(part, p.id, answers, rechecks).status === "to_discuss",
      ),
    );
    return (
      openPoint ||
      questionsOf(db, session.id).some((q) => q.answered_at === undefined)
    );
  }

  api.get("/surgeon/sessions", (c) => {
    const me = c.get("staff");
    const rows = (
      db
        .prepare(
          `SELECT * FROM sessions WHERE is_demo = 0 AND (surgeon_id = ? OR surgeon_id IS NULL)
             AND (expires_at > ? OR closed_at IS NOT NULL OR declined_at IS NOT NULL) ORDER BY created_at DESC LIMIT ?`,
        )
        .all(me.id, new Date().toISOString(), SESSIONS_LISTED) as Record<
        string,
        unknown
      >[]
    ).map((row) => withoutNulls<SessionRow>(row));
    const sessions: SurgeonSession[] = rows.map((session) => {
      const version = loadVersion(db, session.procedure_version_id);
      const parts = version?.content
        ? partStates(db, session, version.content)
        : [];
      let status: SurgeonSession["status"] = "in_progress";
      if (session.closed_at) status = "closed";
      else if (session.declined_at) status = "declined";
      else if (parts.every((p) => !p.reached)) status = "not_started";
      else if (parts.every((p) => p.finished)) status = "ready";
      return {
        id: session.id,
        patientName: session.patient_name,
        procedure: version?.nameEn ?? "",
        surgeryDate: session.surgery_date,
        status,
        summaryToken: session.summary_token,
        createdAt: session.created_at,
      };
    });
    return c.json(sessions);
  });

  api.get("/record/:token", (c) => {
    const token = c.req.param("token");
    const session = findBySummaryToken(db, token);
    if (!session) return c.json(GONE, 404);
    return c.json(recordView(c, session, token));
  });

  api.get("/record/:token/clips/:id", (c) => {
    const session = findBySummaryToken(db, c.req.param("token"));
    if (!session) return c.json(GONE, 404);
    const row = db
      .prepare("SELECT mime, data FROM audio WHERE id = ? AND session_id = ?")
      .get(Number(c.req.param("id")), session.id) as
      { mime: string; data: Buffer } | undefined;
    if (!row) return c.json({ error: "No such recording." }, 404);
    return c.body(new Uint8Array(row.data), 200, {
      "content-type": row.mime,
      "cache-control": "private, max-age=3600",
    });
  });

  function pointOf(c: Context, session: SessionRow) {
    const part = procedureOf(db, session).parts.find(
      (p) => p.id === c.req.param("partId"),
    );
    const point = part?.points.find((p) => p.id === c.req.param("pointId"));
    if (!part || !point) return undefined;
    const { status } = pointStatus(
      part,
      point.id,
      answersOf(db, session.id),
      rechecksOf(db, session.id),
    );
    return { part, point, open: status === "to_discuss" };
  }

  async function heardWords(
    c: Context,
    session: SessionRow,
  ): Promise<
    | {
        text: string;
        source: AnswerSource;
        audio?: { mime: string; data: Buffer };
      }
    | Response
  > {
    if (!isAudio(c)) {
      const parsed = SpokenBody.safeParse(await readBody(c));
      if (!parsed.success)
        return c.json(
          {
            error:
              "Send text (up to 2000 characters) and source (typed or browser).",
          },
          400,
        );
      if (
        parsed.data.text !== "" &&
        !countSpeechCall(db, session.id, SPEECH_CALLS_PER_SESSION)
      )
        return c.json(NO_TURNS, 429);
      return parsed.data;
    }
    if (sarvamMode() === "keyless")
      return c.json(
        { error: "Listening needs a Sarvam key. Type the words instead." },
        400,
      );
    const mime = (c.req.header("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    const data = Buffer.from(await c.req.arrayBuffer());
    if (data.length === 0) return { text: "", source: "voice" };
    if (!countSpeechCall(db, session.id, SPEECH_CALLS_PER_SESSION))
      return c.json(NO_TURNS, 429);
    if (!paidCall(session, "listen")) return c.json(KEYLESS_TODAY, 503);
    const heard = await stt(
      new Blob([data], { type: mime }),
      `recheck.${AUDIO_TYPES.get(mime)}`,
      session.language,
    );
    if (heard.kind !== "ok")
      return c.json(
        { error: "Could not turn the recording into words. Try again." },
        502,
      );
    return {
      text: heard.transcript.trim(),
      source: "voice",
      audio: { mime, data },
    };
  }

  // Only the check can make a point Covered after the talk; a miss is kept as ask_again.
  api.post(
    "/record/:token/points/:partId/:pointId/said-back",
    requireJsonOrAudio,
    speechLimit,
    async (c) => {
      const found = acting(c);
      if (found instanceof Response) return found;
      const { session, staff } = found;
      const target = pointOf(c, session);
      if (!target) return c.json({ error: "No such point." }, 404);
      if (!target.open) return c.json(NOT_OPEN, 409);
      const words = await heardWords(c, session);
      if (words instanceof Response) return words;
      if (isUnheard(words.text, [target.point])) {
        const unheard: RecheckHeard = {
          kind: "unheard",
          transcript: words.text,
        };
        return c.json(unheard);
      }

      // The whole part goes, so a quote that states a neighbor point is refused; only the target is read back.
      const checked = await checkAnswer(
        target.part,
        words.text,
        session.language,
        () => paidCall(session),
        procedureOf(db, session),
      );
      const kind = checked.covered.includes(target.point.id)
        ? "said_back"
        : "ask_again";
      const hints = checked.hints.filter((h) => h.pointId === target.point.id);
      const refused = saveOrRefuse(c, () =>
        db.transaction(() => {
          const clip =
            session.record_ok === 1 &&
            session.recording_stopped_at === undefined &&
            words.audio
              ? saveAudio(db, {
                  sessionId: session.id,
                  kind: "recheck",
                  ...words.audio,
                })
              : undefined;
          const recheckId = Number(
            db
              .prepare(
                "INSERT INTO recheck (session_id, part_id, point_id, kind, transcript, audio_id, by_staff_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
              )
              .run(
                session.id,
                target.part.id,
                target.point.id,
                kind,
                words.text,
                clip?.id ?? null,
                staff.id,
                new Date().toISOString(),
              ).lastInsertRowid,
          );
          appendEvent(db, session.id, "recheck.saved", {
            recheckId,
            partId: target.part.id,
            pointId: target.point.id,
            kind,
            source: words.source,
            transcript: words.text,
            checkKind: checked.kind,
            english: checked.english,
            machineEnglish: checked.english !== undefined,
            hints: hints.length > 0 ? hints : undefined,
            clipSha256: clip?.sha256,
            byStaffId: staff.id,
          });
        })(),
      );
      if (refused) return refused;
      const heard: RecheckHeard = { kind, transcript: words.text };
      return c.json(heard);
    },
  );

  api.post(
    "/record/:token/points/:partId/:pointId/discussed",
    requireJson,
    jsonLimit,
    (c) => {
      const found = acting(c);
      if (found instanceof Response) return found;
      const { session, staff } = found;
      const target = pointOf(c, session);
      if (!target) return c.json({ error: "No such point." }, 404);
      if (!target.open) return c.json(NOT_OPEN, 409);
      const refused = saveOrRefuse(c, () =>
        db.transaction(() => {
          const recheckId = Number(
            db
              .prepare(
                "INSERT INTO recheck (session_id, part_id, point_id, kind, by_staff_id, at) VALUES (?, ?, ?, 'discussed', ?, ?)",
              )
              .run(
                session.id,
                target.part.id,
                target.point.id,
                staff.id,
                new Date().toISOString(),
              ).lastInsertRowid,
          );
          appendEvent(db, session.id, "recheck.saved", {
            recheckId,
            partId: target.part.id,
            pointId: target.point.id,
            kind: "discussed",
            byStaffId: staff.id,
          });
        })(),
      );
      return refused ?? c.body(null, 204);
    },
  );

  api.post(
    "/record/:token/questions/:id/answered",
    requireJson,
    jsonLimit,
    (c) => {
      const found = acting(c);
      if (found instanceof Response) return found;
      const { session, staff } = found;
      const questionId = Number(c.req.param("id"));
      let saved = false;
      const refused = saveOrRefuse(c, () =>
        db.transaction(() => {
          saved =
            db
              .prepare(
                "UPDATE questions SET answered_at = ?, answered_by = ? WHERE id = ? AND session_id = ? AND answered_at IS NULL",
              )
              .run(new Date().toISOString(), staff.id, questionId, session.id)
              .changes === 1;
          if (saved)
            appendEvent(db, session.id, "question.answered", {
              questionId,
              byStaffId: staff.id,
            });
        })(),
      );
      if (refused) return refused;
      if (!saved)
        return c.json(
          { error: "No open question with that id in this conversation." },
          409,
        );
      return c.body(null, 204);
    },
  );

  function refusedCode(c: Context, tried: CodeCheck): Response | undefined {
    if (tried.kind === "mismatch")
      return c.json(
        {
          error: `That code does not match. ${tried.left} ${tried.left === 1 ? "try" : "tries"} left.`,
          triesLeft: tried.left,
        },
        401,
      );
    if (tried.kind === "locked")
      return c.json(
        {
          error:
            "Too many codes that did not match. The counselor makes a new code for the patient.",
        },
        423,
      );
    return undefined;
  }

  api.post("/record/:token/patient-code", requireJson, jsonLimit, async (c) => {
    const found = acting(c);
    if (found instanceof Response) return found;
    const parsed = OtpBody.safeParse(await readBody(c));
    if (!parsed.success)
      return c.json({ error: "Send the 6-digit code." }, 400);
    const { session, staff } = found;
    if (signCodeState(db, session) !== "needed") return c.body(null, 204);
    const tried = await patientCodeTry(db, session, parsed.data.code);
    return (
      refusedCode(c, tried) ??
      saveOrRefuse(c, () =>
        appendEvent(db, session.id, "patient.code_entered", {
          byStaffId: staff.id,
        }),
      ) ??
      c.body(null, 204)
    );
  });

  api.post("/record/:token/close", requireJson, closeLimit, async (c) => {
    const found = acting(c);
    if (found instanceof Response) return found;
    const { session, staff } = found;
    const parsed = CloseBody.safeParse(await readBody(c));
    const isPng = (image: string) =>
      Buffer.from(image.slice(image.indexOf(",") + 1), "base64")
        .subarray(0, PNG_MAGIC.length)
        .equals(PNG_MAGIC);
    if (
      !parsed.success ||
      !isPng(parsed.data.patient) ||
      !isPng(parsed.data.surgeon)
    )
      return c.json(
        { error: "Send both signatures as PNG images drawn on the pads." },
        400,
      );
    if (hasOpenItems(session)) return c.json(STILL_OPEN, 409);
    const unmatched = identityUnmatched(db, session.id);
    if (unmatched && parsed.data.identityChecked !== true)
      return c.json(
        {
          error:
            "The spoken code did not match. Check the patient's identity in person, then tick the box.",
        },
        409,
      );
    if (signCodeState(db, session) === "needed")
      return c.json(
        { error: "The patient types their code before signing." },
        409,
      );
    const signed = [
      [
        "patient",
        session.consent_path !== "self" && session.guardian_name
          ? session.guardian_name
          : session.patient_name,
        parsed.data.patient,
      ],
      ["surgeon", staff.name, parsed.data.surgeon],
    ] as const;
    const closedAt = new Date().toISOString();
    const refused = saveOrRefuse(c, () =>
      db.transaction(() => {
        if (unmatched)
          appendEvent(db, session.id, "identity.confirmed", {
            byStaffId: staff.id,
          });
        const sign = db.prepare(
          "INSERT INTO signatures (session_id, signer, signer_name, image, sha256, at) VALUES (?, ?, ?, ?, ?, ?)",
        );
        for (const [signer, signerName, image] of signed) {
          const sha256 = sha256Hex(image);
          sign.run(session.id, signer, signerName, image, sha256, closedAt);
          appendEvent(db, session.id, "signature.saved", {
            signer,
            signerName,
            sha256,
          });
        }
        appendEvent(db, session.id, "session.closed", {
          closedBy: staff.id,
          closedAt,
          statement: "consent",
        });
        db.prepare(
          "UPDATE sessions SET closed_at = ?, closed_by = ? WHERE id = ?",
        ).run(closedAt, staff.id, session.id);
      })(),
    );
    return refused ?? c.json({ closedAt });
  });

  function stepDetail(step: StepCheck, procedure: Procedure) {
    const data = step.data;
    if (!data) return undefined;
    const part = procedure.parts.find((p) => p.id === data.partId);
    const point = part?.points.find((p) => p.id === data.pointId);
    if (part && point) return `${part.title.en}: ${point.label.en}`;
    if (part) return part.title.en;
    if (typeof data.signerName === "string") return data.signerName;
    if (typeof data.helperName === "string") return data.helperName;
    if (step.type === "identity.checked")
      return data.matched === true ? "Code matched" : "Code did not match";
    if (step.type === "recording.stopped")
      return data.source === "tap" ? "Tapped Stop recording" : "Asked by voice";
    if (step.type === "econsent.declined") return "Confirmed Stop on screen";
    if (step.type === "real_check.on" && typeof data.answersBefore === "number")
      return data.answersBefore === 0
        ? "Before the first answer"
        : `After answer ${data.answersBefore}`;
    return undefined;
  }

  api.get("/verify/:token", (c) => {
    const session = findBySummaryToken(db, c.req.param("token"));
    if (!session) return c.json(GONE, 404);
    const procedure = procedureOf(db, session);
    const { steps, files } = verifyChain(db, session.id);
    const verify: Verify = {
      sessionId: session.id,
      patientName: session.patient_name,
      demo: session.is_demo === 1,
      closedAt: session.closed_at,
      ok: !steps.some((s) => s.changed) && !files.some((f) => f.changed),
      finalHash: steps.at(-1)?.hash,
      steps: steps.map((step) => ({
        seq: step.seq,
        type: step.type,
        detail: stepDetail(step, procedure),
        at: step.at,
        hash: step.hash,
        changed: step.changed,
      })),
      files: files.map((file) => ({
        kind: file.kind,
        detail: file.what,
        at: file.at,
        sha256: file.sha256,
        changed: file.changed,
      })),
    };
    return c.json(verify);
  });

  function demoOnly(c: Context): SessionRow | Response {
    const session = findBySummaryToken(db, c.req.param("token") ?? "");
    if (!session) return c.json(GONE, 404);
    if (session.is_demo !== 1)
      return c.json(
        { error: "Simulate tamper works only on a demo session." },
        403,
      );
    return session;
  }

  api.post("/verify/:token/tamper", requireJson, jsonLimit, (c) => {
    const session = demoOnly(c);
    if (session instanceof Response) return session;
    return c.json({ seq: simulateTamper(db, session.id) });
  });

  api.post("/verify/:token/undo", requireJson, jsonLimit, (c) => {
    const session = demoOnly(c);
    if (session instanceof Response) return session;
    return c.json({ restored: undoTamper(db, session.id) });
  });

  api.get("/record/:token/export.json", (c) => {
    const session = findBySummaryToken(db, c.req.param("token"));
    if (!session) return c.json(GONE, 404);
    const { steps, files } = verifyChain(db, session.id);
    return c.json(
      {
        hospital: settings.hospitalName,
        sessionId: session.id,
        patientName: session.patient_name,
        closedAt: session.closed_at,
        status: !session.closed_at
          ? session.declined_at
            ? DECLINED_EXPORT
            : UNSIGNED
          : signedAs(session, sessionEvents(db, session.id)) === "consent"
            ? SIGNED
            : SIGNED_TALK,
        note: HONEST_NOTE,
        englishNote: englishOf(session).machine ? MACHINE_ENGLISH : undefined,
        unchanged:
          !steps.some((s) => s.changed) && !files.some((f) => f.changed),
        finalHash: steps.at(-1)?.hash,
        events: steps.map((s) => ({
          seq: s.seq,
          type: s.type,
          at: s.at,
          payload: s.payload,
          payloadHash: s.payload_hash,
          prevHash: s.prev_hash,
          hash: s.hash,
        })),
        files: files.map((f) => ({
          kind: f.kind,
          what: f.what,
          at: f.at,
          sha256: f.sha256,
        })),
      },
      200,
      {
        "content-disposition": `attachment; filename="${session.id}-record.json"`,
      },
    );
  });

  return api;
}
