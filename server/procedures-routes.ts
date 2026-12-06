import { existsSync, readFileSync } from "node:fs";
import type Database from "better-sqlite3";
import { Hono, type Context } from "hono";
import { estimateRun } from "../shared/costs.ts";
import {
  EditLineBody,
  GenerateBody,
  type HeldLine,
  type Language,
  type LiveProcedure,
  type Operation,
  type Review,
  type Run,
  type SheetInfo,
} from "../shared/schema.ts";
import {
  CapReached,
  clipFile,
  editLine,
  HeldError,
  LockedError,
  recoverRuns,
  runInProgress,
  runStep,
  startRun,
  TimeUpError,
} from "./generate.ts";
import { jsonLimit, limitBody, readBody, requireJson } from "./http.ts";
import {
  clearHold,
  createProcedure,
  EXAMPLE_NAME,
  EXAMPLE_SOURCE,
  insertLines,
  insertVersion,
  lineById,
  liveVersions,
  loadVersion,
  masterBySha,
  procedureByName,
  textSlots,
  versionLines,
  type LineRow,
} from "./procedures.ts";
import { sarvamMode } from "./sarvam.ts";
import {
  keepSheet,
  keptSheet,
  MAX_SHEET_BYTES,
  readSheet,
  SheetError,
} from "./sheet.ts";
import {
  doctorOf,
  requireStaff,
  staffById,
  staffList,
  type Staff,
  type StaffEnv,
} from "./staff.ts";

const DEFAULT_CAP_RUPEES = 150;
// Under the browser's wait for an edit (EDIT_TIMEOUT_MS in src/procedures-api.ts), so the counselor always hears what
// happened.
const EDIT_LIMIT_MS = 75_000;
const LANGUAGES: Language[] = ["hi", "te", "en"];
const EXAMPLE_SHEET = new URL("../content/hernia-sheet.txt", import.meta.url);

const HAND_WRITTEN = new Set([EXAMPLE_SOURCE, "content/gallbladder.json"]);
const NOT_FOUND = { error: "No such operation, version or line." };
const KEY_NOT_SET = {
  error:
    "Sarvam key not set. Generate needs the key on the server; the hernia example shows the review without one.",
  keyless: true,
};
const LOCKED = {
  error:
    "This version is live and locked. Upload the sheet again to make a new version.",
};
const WITH_DOCTOR = {
  error: "This line is with the doctor. Take it back to edit it.",
};

type VersionRow = {
  id: number;
  language: Language;
  version: number;
  master_version: number;
  source_name: string | null;
  status: "generating" | "review" | "live" | "retired";
  approved_at: string | null;
  approved_by_name: string | null;
  created_at: string;
};

export function operations(db: Database.Database): Operation[] {
  const procedures = db
    .prepare("SELECT id, name_en FROM procedures ORDER BY id")
    .all() as { id: number; name_en: string }[];
  const versionsOf = db.prepare(
    `SELECT v.id, v.language, v.version, v.master_version, v.source_name, v.status, v.approved_at,
       s.name AS approved_by_name, v.created_at
     FROM procedure_versions v LEFT JOIN staff s ON s.id = v.approved_by
     WHERE v.procedure_id = ? ORDER BY v.version DESC`,
  );
  const lastRun = db.prepare(
    "SELECT id, status, error FROM generation_runs WHERE procedure_id = ? ORDER BY id DESC LIMIT 1",
  );
  const heldOn = db.prepare(
    `SELECT COUNT(*) AS n FROM procedure_lines l JOIN procedure_versions v ON v.id = l.version_id
     WHERE v.procedure_id = ? AND v.language = ? AND v.status = 'review' AND l.with_doctor = 1`,
  );
  return procedures.flatMap((procedure) => {
    const versions = versionsOf.all(procedure.id) as VersionRow[];
    const run = lastRun.get(procedure.id) as
      { id: number; status: Run["status"]; error: string | null } | undefined;
    const current = versions.filter((v) => v.status !== "retired");
    const master = [...current].sort(
      (a, b) => b.master_version - a.master_version,
    )[0];
    if (!master && !run) return [];
    const languages = LANGUAGES.flatMap((language) => {
      const own = current.filter((v) => v.language === language);
      const latest = own[0];
      if (!latest) return [];
      const live = own.find((v) => v.status === "live");
      return [
        {
          language,
          versionId: latest.id,
          version: latest.version,
          status: latest.status,
          liveVersion: live && live.id !== latest.id ? live.version : undefined,
          withDoctor: (heldOn.get(procedure.id, language) as { n: number }).n,
        },
      ];
    });
    const hi = current.find((v) => v.language === "hi");
    const title = hi && loadVersion(db, hi.id)?.content?.title.hi;
    const live = current
      .filter((v) => v.status === "live" && v.approved_at)
      .sort((a, b) => (a.approved_at ?? "").localeCompare(b.approved_at ?? ""))
      .at(-1);
    return [
      {
        id: procedure.id,
        nameEn: procedure.name_en,
        titleHi: title && title !== procedure.name_en ? title : undefined,
        liveAt: live?.approved_at ?? undefined,
        liveBy: live?.approved_by_name ?? undefined,
        doctor: doctorOf(db, procedure.id),
        masterVersion: master?.master_version ?? 0,
        sourceName: master?.source_name ?? undefined,
        masterAt: master?.created_at ?? new Date().toISOString(),
        languages,
        run:
          run && run.status !== "done"
            ? {
                id: run.id,
                status: run.status,
                error: run.error ?? undefined,
                step: runStep(run.id),
              }
            : undefined,
      },
    ];
  });
}

function clipPath(
  db: Database.Database,
  audio: string | undefined,
  language: Language,
): string | undefined {
  if (audio === undefined) return undefined;
  if (!audio.startsWith("v"))
    return ["/audio", "ishita", language, `${audio}.mp3`].join("/");
  for (const voice of ["ishita", "ashutosh"] as const) {
    const file = clipFile(db, audio, voice);
    if (file && existsSync(file))
      return ["/audio", voice, language, `${audio}.mp3`].join("/");
  }
  return undefined;
}

export function review(
  db: Database.Database,
  procedureId: number,
  language: Language,
  version: number | undefined,
): Review | undefined {
  const rows = db
    .prepare(
      `SELECT v.id, v.version, v.status, v.source_name, s.name AS approved_by FROM procedure_versions v
       LEFT JOIN staff s ON s.id = v.approved_by
       WHERE v.procedure_id = ? AND v.language = ? ORDER BY v.version DESC`,
    )
    .all(procedureId, language) as {
    id: number;
    version: number;
    status: string;
    source_name: string | null;
    approved_by: string | null;
  }[];
  const row =
    version === undefined
      ? (rows.find((r) => r.status !== "retired") ?? rows[0])
      : rows.find((r) => r.version === version);
  const loaded = row && loadVersion(db, row.id);
  if (!row || !loaded?.content) return undefined;
  const slots = new Map(textSlots(loaded.content).map((s) => [s.key, s]));
  return {
    procedure: {
      id: loaded.procedureId,
      nameEn: loaded.nameEn,
      example: loaded.procedureId === procedureByName(db, EXAMPLE_NAME)?.id,
    },
    version: {
      id: loaded.id,
      language,
      version: loaded.version,
      masterVersion: loaded.masterVersion,
      status: loaded.status,
      sourceName: row.source_name ?? undefined,
      madeBy: HAND_WRITTEN.has(row.source_name ?? "") ? "hand" : "generated",
      createdAt: loaded.createdAt,
      approvedBy: row.approved_by ?? undefined,
      approvedAt: loaded.approvedAt,
    },
    liveVersion: rows.find((r) => r.status === "live")?.version,
    surgeons: surgeonsFor(db, loaded.procedureId),
    doctor: doctorOf(db, loaded.procedureId),
    lines: versionLines(db, row.id).map((line) => {
      const slot = slots.get(line.key);
      return {
        id: line.id,
        key: line.key,
        label: slot?.label ?? line.key,
        masterText: line.masterText,
        text: line.text,
        backText: line.backText,
        check: line.check,
        note: line.note,
        withDoctor: line.withDoctor,
        editedBy: line.editedBy,
        editedAt: line.editedAt,
        spoken: slot?.spoken ?? false,
        clip: slot?.spoken
          ? clipPath(db, slot.text.audio, language)
          : undefined,
      };
    }),
  };
}

function surgeonsFor(db: Database.Database, procedureId: number): string[] {
  const doctor = doctorOf(db, procedureId);
  if (doctor) return [doctor.name];
  return staffList(db)
    .filter((s) => s.role === "surgeon")
    .map((s) => s.name);
}

function notTheDoctor(
  db: Database.Database,
  procedureId: number,
  staff: Staff,
): string | undefined {
  const doctor = doctorOf(db, procedureId);
  return doctor && doctor.id !== staff.id
    ? `Only ${doctor.name} can keep or edit this line.`
    : undefined;
}

function heldLines(db: Database.Database, surgeonId: number): HeldLine[] {
  const rows = db
    .prepare(
      `SELECT l.id, l.line_key, l.version_id, v.procedure_id, p.name_en, v.language, v.version,
         s.name AS sent_by, l.doctor_sent_at
       FROM procedure_lines l
       JOIN procedure_versions v ON v.id = l.version_id
       JOIN procedures p ON p.id = v.procedure_id
       LEFT JOIN staff s ON s.id = l.doctor_sent_by
       WHERE l.with_doctor = 1 AND v.status = 'review'
         AND (p.surgeon_id = ? OR p.surgeon_id IS NULL)
       ORDER BY l.doctor_sent_at, l.id`,
    )
    .all(surgeonId) as {
    id: number;
    line_key: string;
    version_id: number;
    procedure_id: number;
    name_en: string;
    language: Language;
    version: number;
    sent_by: string | null;
    doctor_sent_at: string | null;
  }[];
  return rows.map((row) => {
    const content = loadVersion(db, row.version_id)?.content;
    const slot =
      content && textSlots(content).find((s) => s.key === row.line_key);
    return {
      lineId: row.id,
      key: row.line_key,
      label: slot?.label ?? row.line_key,
      procedureId: row.procedure_id,
      nameEn: row.name_en,
      language: row.language,
      version: row.version,
      sentBy: row.sent_by ?? undefined,
      sentAt: row.doctor_sent_at ?? undefined,
    };
  });
}

function goLive(
  db: Database.Database,
  versionId: number,
  staffId: number,
): { error: string; status: 404 | 409 } | undefined {
  return db.transaction(() => {
    const version = db
      .prepare(
        "SELECT procedure_id, language, status FROM procedure_versions WHERE id = ?",
      )
      .get(versionId) as
      { procedure_id: number; language: Language; status: string } | undefined;
    if (!version) return { ...NOT_FOUND, status: 404 as const };
    if (version.procedure_id === procedureByName(db, EXAMPLE_NAME)?.id)
      return {
        error: "The example stays in review so everyone can try it.",
        status: 409 as const,
      };
    if (version.status !== "review")
      return {
        error: "Only a version in review can go live.",
        status: 409 as const,
      };
    const held = db
      .prepare(
        `SELECT SUM(meaning_check = 'changed') AS changed, SUM(with_doctor) AS doctor
         FROM procedure_lines WHERE version_id = ?`,
      )
      .get(versionId) as { changed: number | null; doctor: number | null };
    if (held.changed)
      return {
        error:
          "A line with a changed meaning is still blocked. Edit it or send it to the doctor first.",
        status: 409 as const,
      };
    if (held.doctor)
      return {
        error: "A line is with the doctor. It can go live once they clear it.",
        status: 409 as const,
      };
    db.prepare(
      "UPDATE procedure_versions SET status = 'retired' WHERE procedure_id = ? AND language = ? AND status = 'live'",
    ).run(version.procedure_id, version.language);
    db.prepare(
      "UPDATE procedure_versions SET status = 'live', approved_by = ?, approved_at = ? WHERE id = ?",
    ).run(staffId, new Date().toISOString(), versionId);
    return undefined;
  })();
}

function reuse(db: Database.Database, sha256: string): number | undefined {
  const master = masterBySha(db, sha256);
  if (!master) return undefined;
  db.transaction(() => {
    const versions = db
      .prepare(
        `SELECT id, language, status, source_name FROM procedure_versions
         WHERE procedure_id = ? AND master_version = ? ORDER BY version DESC`,
      )
      .all(master.procedureId, master.masterVersion) as {
      id: number;
      language: Language;
      status: string;
      source_name: string | null;
    }[];
    for (const language of LANGUAGES) {
      const newest = versions.find((v) => v.language === language);
      const open = db
        .prepare(
          "SELECT 1 FROM procedure_versions WHERE procedure_id = ? AND language = ? AND status IN ('review', 'generating')",
        )
        .get(master.procedureId, language);
      if (!newest || newest.status !== "retired" || open) continue;
      const old = loadVersion(db, newest.id);
      if (!old?.content) continue;
      const copy = insertVersion(db, {
        procedureId: master.procedureId,
        language,
        masterVersion: master.masterVersion,
        sourceName: newest.source_name ?? "",
        sourceSha256: sha256,
        status: "review",
        content: old.content,
      });
      insertLines(
        db,
        copy,
        versionLines(db, newest.id).map((line) => ({
          key: line.key,
          masterText: line.masterText,
          text: line.text,
          backText: line.backText,
          check: line.check,
          note: line.note,
        })),
      );
    }
  })();
  return master.procedureId;
}

const id = (c: Context) => Number(c.req.param("id"));

export type ProcedureSettings = { procedureRunCapRupees?: number };

export function liveProcedures(db: Database.Database): LiveProcedure[] {
  return liveVersions(db).flatMap((v) =>
    v.content
      ? [
          {
            versionId: v.id,
            slug: v.slug,
            nameEn: v.nameEn,
            language: v.language,
            version: v.version,
            title: v.content.title,
            doctor: doctorOf(db, v.procedureId),
          },
        ]
      : [],
  );
}

export function procedureRoutes(
  db: Database.Database,
  settings: ProcedureSettings = {},
): Hono<StaffEnv> {
  const capPaise = (settings.procedureRunCapRupees ?? DEFAULT_CAP_RUPEES) * 100;
  recoverRuns(db);
  const api = new Hono<StaffEnv>();
  api.use("*", requireStaff(db));
  const counselor = requireStaff(db, "counselor");

  api.get("/live", (c) => c.json(liveProcedures(db)));

  api.get("/setup", (c) => c.json({ capPaise, mode: sarvamMode() }));

  api.get("/example-sheet", (c) =>
    c.body(new Uint8Array(readFileSync(EXAMPLE_SHEET)), 200, {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${EXAMPLE_SOURCE}"`,
    }),
  );

  api.get("/", (c) => c.json(operations(db)));

  api.get("/held", requireStaff(db, "surgeon"), (c) =>
    c.json(heldLines(db, c.var.staff.id)),
  );

  // The file comes as the raw body with its name in a header: no form parsing, and the size cap applies as it streams.
  api.post(
    "/sheets",
    counselor,
    limitBody(MAX_SHEET_BYTES, "The file is over 5 MB."),
    async (c) => {
      let name = "";
      try {
        name = decodeURIComponent(c.req.header("x-file-name") ?? "");
      } catch {
        name = "";
      }
      name = name.replace(/[\p{Cc}\p{Bidi_Control}/\\]/gu, "").slice(0, 120);
      if (!name)
        return c.json({ error: "Send the file name in x-file-name." }, 400);
      try {
        const sheet = await readSheet(
          name,
          new Uint8Array(await c.req.arrayBuffer()),
        );
        keepSheet(sheet);
        const master = masterBySha(db, sheet.sha256);
        const info: SheetInfo = {
          name: sheet.name,
          sha256: sheet.sha256,
          pages: sheet.pages,
          words: sheet.words,
          characters: sheet.characters,
          existing: master && {
            ...master,
            doctor: doctorOf(db, master.procedureId),
          },
        };
        return c.json(info);
      } catch (error) {
        if (error instanceof SheetError)
          return c.json({ error: error.message }, 400);
        throw error;
      }
    },
  );

  api.post("/generate", counselor, requireJson, jsonLimit, async (c) => {
    const parsed = GenerateBody.safeParse(await readBody(c));
    if (!parsed.success)
      return c.json(
        {
          error:
            "Send the sheet, an operation name, a doctor, at least one language and one voice.",
        },
        400,
      );
    if (staffById(db, parsed.data.surgeonId)?.role !== "surgeon")
      return c.json({ error: "Pick the operation's doctor." }, 400);
    const example = procedureByName(db, EXAMPLE_NAME);
    const named = procedureByName(db, parsed.data.name);
    if (example && named?.id === example.id)
      return c.json(
        { error: "That name belongs to the example. Use another name." },
        409,
      );
    const owner = named && doctorOf(db, named.id);
    if (named && owner && owner.id !== parsed.data.surgeonId)
      return c.json(
        {
          error: `${named.nameEn} is ${owner.name}'s operation. Pick ${owner.name} or use a new name.`,
        },
        409,
      );
    if (sarvamMode() === "keyless") return c.json(KEY_NOT_SET, 503);
    const { sha256, name, languages, voices, surgeonId } = parsed.data;
    const sheet = keptSheet(sha256);
    if (!sheet)
      return c.json(
        { error: "The upload has expired. Upload the sheet again." },
        410,
      );
    const master = masterBySha(db, sha256);
    if (master)
      return c.json(
        {
          error: `This sheet was already used for ${master.nameEn}, master version ${master.masterVersion}. Use that version for ₹0.`,
        },
        409,
      );
    const estimate = estimateRun({
      sheetChars: sheet.characters,
      languages,
      voices,
    });
    if (estimate.totalPaise > capPaise)
      return c.json(
        {
          error: `This run would cost about ₹${estimate.totalRupees}, over the ₹${capPaise / 100} cap for one run. Pick fewer languages or voices.`,
        },
        409,
      );
    if (runInProgress() !== undefined)
      return c.json(
        { error: "Another script is being made. Try again when it is ready." },
        409,
      );
    const procedureId =
      procedureByName(db, name)?.id ?? createProcedure(db, name, surgeonId);
    const runId = startRun(db, {
      procedureId,
      sheet,
      languages,
      voices,
      capPaise,
    });
    return c.json({ runId, procedureId }, 202);
  });

  api.post("/reuse", counselor, requireJson, jsonLimit, async (c) => {
    const body = (await readBody(c)) as { sha256?: unknown } | undefined;
    const procedureId = reuse(
      db,
      typeof body?.sha256 === "string" ? body.sha256 : "",
    );
    if (procedureId === undefined)
      return c.json({ error: "No version was made from this sheet." }, 404);
    return c.json({ procedureId });
  });

  api.get("/runs/:id{[0-9]+}", (c) => {
    const row = db
      .prepare(
        "SELECT id, procedure_id, status, estimate_paise, spent_paise, cap_paise, error FROM generation_runs WHERE id = ?",
      )
      .get(id(c)) as
      | {
          id: number;
          procedure_id: number;
          status: Run["status"];
          estimate_paise: number;
          spent_paise: number;
          cap_paise: number;
          error: string | null;
        }
      | undefined;
    if (!row) return c.json(NOT_FOUND, 404);
    const run: Run = {
      id: row.id,
      procedureId: row.procedure_id,
      status: row.status,
      estimatePaise: row.estimate_paise,
      spentPaise: row.spent_paise,
      capPaise: row.cap_paise,
      error: row.error ?? undefined,
      step: runStep(row.id),
    };
    return c.json(run);
  });

  api.get("/:id{[0-9]+}/:language{hi|te|en}", (c) => {
    const version = c.req.query("version");
    const found = review(
      db,
      id(c),
      c.req.param("language") as Language,
      version === undefined ? undefined : Number(version),
    );
    if (!found) return c.json(NOT_FOUND, 404);
    return c.json(found);
  });

  api.post("/lines/:id{[0-9]+}/edit", requireJson, jsonLimit, async (c) => {
    const parsed = EditLineBody.safeParse(await readBody(c));
    if (!parsed.success)
      return c.json(
        { error: "Send the new words, up to 1000 characters." },
        400,
      );
    const line = lineById(db, id(c));
    const version = line && loadVersion(db, line.versionId);
    if (!line || !version?.content) return c.json(NOT_FOUND, 404);
    if (version.status !== "review") return c.json(LOCKED, 409);
    const { staff } = c.var;
    // Refused before the paid check: the surgeon has this line until it is taken back.
    if (line.withDoctor && staff.role !== "surgeon")
      return c.json(WITH_DOCTOR, 409);
    const elsewhere =
      staff.role === "surgeon" && notTheDoctor(db, version.procedureId, staff);
    if (elsewhere) return c.json({ error: elsewhere }, 403);
    try {
      const { spentPaise } = await editLine(db, {
        line,
        version: { ...version, content: version.content },
        text: parsed.data.text,
        staffId: staff.id,
        capPaise,
        surgeon: staff.role === "surgeon" ? staff.name : undefined,
        deadline: AbortSignal.timeout(EDIT_LIMIT_MS),
      });
      return c.json({ spentPaise });
    } catch (error) {
      if (error instanceof LockedError) return c.json(LOCKED, 409);
      if (error instanceof HeldError) return c.json(WITH_DOCTOR, 409);
      if (error instanceof TimeUpError) {
        console.error("Line edit check stopped at the time limit");
        return c.json(
          { error: "This took too long. Nothing was saved; try again." },
          504,
        );
      }
      if (error instanceof CapReached)
        return c.json(
          { error: "This check would go over the cap for one run." },
          409,
        );
      console.error(
        "Line edit check stopped:",
        error instanceof Error ? error.message : "unknown error",
      );
      return c.json(
        {
          error:
            "The meaning check did not finish. Nothing was saved; try again.",
        },
        502,
      );
    }
  });

  function holdLine(
    c: Context<StaffEnv>,
    change: (line: LineRow, procedureId: number) => Response | undefined,
  ) {
    return db.transaction(() => {
      const line = lineById(db, id(c));
      const version = line && loadVersion(db, line.versionId);
      if (!line || !version) return c.json(NOT_FOUND, 404);
      if (version.status !== "review") return c.json(LOCKED, 409);
      return change(line, version.procedureId) ?? c.body(null, 204);
    })();
  }

  // A second send keeps the first sender and time, so the surgeon's home shows how long the line has waited.
  api.post("/lines/:id{[0-9]+}/doctor", counselor, (c) =>
    holdLine(c, (line) => {
      db.prepare(
        "UPDATE procedure_lines SET with_doctor = 1, doctor_sent_by = ?, doctor_sent_at = ? WHERE id = ? AND with_doctor = 0",
      ).run(c.var.staff.id, new Date().toISOString(), line.id);
      return undefined;
    }),
  );

  api.post("/lines/:id{[0-9]+}/recall", counselor, (c) =>
    holdLine(c, (line) => {
      if (!line.withDoctor)
        return c.json(
          { error: "The surgeon already answered this line." },
          409,
        );
      clearHold(db, line.id);
      return undefined;
    }),
  );

  // A page loaded before a take back still shows Keep; keeping words nobody sent would write a false note.
  api.post("/lines/:id{[0-9]+}/keep", requireStaff(db, "surgeon"), (c) =>
    holdLine(c, (line, procedureId) => {
      if (!line.withDoctor)
        return c.json(
          {
            error:
              "This line is no longer with the doctor. Its latest words are shown.",
          },
          409,
        );
      const elsewhere = notTheDoctor(db, procedureId, c.var.staff);
      if (elsewhere) return c.json({ error: elsewhere }, 403);
      const note = [
        line.note,
        `${c.var.staff.name} read this line and kept the words.`,
      ]
        .filter(Boolean)
        .join(" ");
      db.prepare(
        `UPDATE procedure_lines SET note = ?,
           meaning_check = CASE meaning_check WHEN 'changed' THEN 'to_check' ELSE meaning_check END
         WHERE id = ?`,
      ).run(note, line.id);
      clearHold(db, line.id);
      return undefined;
    }),
  );

  api.post("/versions/:id{[0-9]+}/go-live", counselor, (c) => {
    const refused = goLive(db, id(c), c.var.staff.id);
    if (refused) return c.json({ error: refused.error }, refused.status);
    return c.body(null, 204);
  });

  return api;
}

export function procedureClips(db: Database.Database): Hono {
  const app = new Hono();
  app.get(
    "/:voice{ishita|ashutosh}/:language{hi|te|en}/:folder{v[0-9]+}/:file{[a-z0-9-]+\\.mp3}",
    (c) => {
      const versionId = Number(c.req.param("folder").slice(1));
      const version = db
        .prepare("SELECT language FROM procedure_versions WHERE id = ?")
        .get(versionId) as { language: Language } | undefined;
      const file = clipFile(
        db,
        [`v${versionId}`, c.req.param("file").slice(0, -".mp3".length)].join(
          "/",
        ),
        c.req.param("voice") as "ishita" | "ashutosh",
      );
      if (
        !version ||
        version.language !== c.req.param("language") ||
        !file ||
        !existsSync(file)
      )
        return c.json({ error: "No clip for this line." }, 404);
      return c.body(new Uint8Array(readFileSync(file)), 200, {
        "content-type": "audio/mpeg",
        "cache-control": "no-cache",
      });
    },
  );
  return app;
}
