import { readFileSync } from "node:fs";
import type Database from "better-sqlite3";
import { z } from "zod";
import {
  ProcedureSchema,
  type Language,
  type Procedure,
} from "../shared/schema.ts";
import { sha256Hex } from "./record.ts";

export type VersionStatus = "generating" | "review" | "live" | "retired";

export type ProcedureVersion = {
  id: number;
  procedureId: number;
  slug: string;
  nameEn: string;
  language: Language;
  version: number;
  masterVersion: number;
  status: VersionStatus;
  approvedBy: number | undefined;
  approvedAt: string | undefined;
  createdAt: string;
  // Undefined only while a version is still generating.
  content: Procedure | undefined;
};

type VersionRow = {
  id: number;
  procedure_id: number;
  slug: string;
  name_en: string;
  language: Language;
  version: number;
  master_version: number;
  status: VersionStatus;
  approved_by: number | null;
  approved_at: string | null;
  created_at: string;
  content: string | null;
};

const SELECT_VERSION = `SELECT v.id, v.procedure_id, p.slug, p.name_en, v.language, v.version, v.master_version, v.status,
    v.approved_by, v.approved_at, v.created_at, v.content
  FROM procedure_versions v JOIN procedures p ON p.id = v.procedure_id`;

function toVersion(row: VersionRow): ProcedureVersion {
  return {
    id: row.id,
    procedureId: row.procedure_id,
    slug: row.slug,
    nameEn: row.name_en,
    language: row.language,
    version: row.version,
    masterVersion: row.master_version,
    status: row.status,
    approvedBy: row.approved_by ?? undefined,
    approvedAt: row.approved_at ?? undefined,
    createdAt: row.created_at,
    content:
      row.content === null
        ? undefined
        : ProcedureSchema.parse(JSON.parse(row.content)),
  };
}

export function loadVersion(
  db: Database.Database,
  versionId: number,
): ProcedureVersion | undefined {
  const row = db.prepare(`${SELECT_VERSION} WHERE v.id = ?`).get(versionId) as
    VersionRow | undefined;
  return row && toVersion(row);
}

export function liveVersion(
  db: Database.Database,
  slug: string,
  language: Language,
): ProcedureVersion | undefined {
  const row = db
    .prepare(
      `${SELECT_VERSION} WHERE p.slug = ? AND v.language = ? AND v.status = 'live'`,
    )
    .get(slug, language) as VersionRow | undefined;
  return row && toVersion(row);
}

// Every live version, for the counselor's procedure picker and the operations list.
export function liveVersions(db: Database.Database): ProcedureVersion[] {
  return (
    db
      .prepare(
        `${SELECT_VERSION} WHERE v.status = 'live' ORDER BY p.name_en, v.language`,
      )
      .all() as VersionRow[]
  ).map(toVersion);
}

export const DEFAULT_PROCEDURE = "gallbladder";
const SEED_NAME = "Laparoscopic gallbladder removal";
const SEED_LANGUAGES: Language[] = ["hi", "te", "en"];

// Idempotent, so it runs on every start. Each language version holds the whole file: the patient screen shows the
// session language with English under it. Sessions from before the registry get the live version of their language.
export function seedProcedures(db: Database.Database): void {
  db.transaction(() => {
    const now = new Date().toISOString();
    const found = db
      .prepare("SELECT id FROM procedures WHERE slug = ?")
      .get(DEFAULT_PROCEDURE) as { id: number } | undefined;
    if (!found) {
      const text = readFileSync(
        new URL("../content/gallbladder.json", import.meta.url),
        "utf8",
      );
      const content = JSON.stringify(ProcedureSchema.parse(JSON.parse(text)));
      const procedureId = Number(
        db
          .prepare(
            "INSERT INTO procedures (slug, name_en, created_at) VALUES (?, ?, ?)",
          )
          .run(DEFAULT_PROCEDURE, SEED_NAME, now).lastInsertRowid,
      );
      const add = db.prepare(
        `INSERT INTO procedure_versions (procedure_id, language, version, master_version, source_name, source_sha256,
           content, status, approved_at, created_at)
         VALUES (?, ?, 1, 1, 'content/gallbladder.json', ?, ?, 'live', ?, ?)`,
      );
      for (const language of SEED_LANGUAGES)
        add.run(procedureId, language, sha256Hex(text), content, now, now);
    }
    db.prepare(
      `UPDATE sessions SET procedure_version_id = (
         SELECT v.id FROM procedure_versions v JOIN procedures p ON p.id = v.procedure_id
         WHERE p.slug = sessions.procedure_id AND v.language = sessions.language AND v.status = 'live')
       WHERE procedure_version_id IS NULL`,
    ).run();
  })();
}

type Text = Procedure["title"];
type LineCheck = "match" | "changed" | "to_check";

// One reviewable piece of a script. It points at the text object inside the content, so an edit writes through.
export type TextSlot = {
  key: string;
  label: string;
  text: Text & { audio?: string };
  spoken: boolean;
};

export function textSlots(content: Procedure): TextSlot[] {
  const slots: TextSlot[] = [
    {
      key: "title",
      label: "Operation name",
      text: content.title,
      spoken: false,
    },
  ];
  for (const part of content.parts) {
    const name = part.title.en;
    slots.push({
      key: `${part.id}.title`,
      label: `${name} · title`,
      text: part.title,
      spoken: false,
    });
    part.lines.forEach((line, index) =>
      slots.push({
        key: `${part.id}.${line.id}`,
        label: `${name} · line ${index + 1}`,
        text: line,
        spoken: true,
      }),
    );
    slots.push({
      key: `${part.id}.ask`,
      label: `${name} · question`,
      text: part.ask,
      spoken: true,
    });
    for (const point of part.points) {
      slots.push({
        key: `${part.id}.${point.id}.label`,
        label: `${point.label.en} · label`,
        text: point.label,
        spoken: false,
      });
      slots.push({
        key: `${part.id}.${point.id}.reexplain`,
        label: `${point.label.en} · re-explanation`,
        text: point.reexplain,
        spoken: true,
      });
    }
  }
  return slots;
}

export type NewLine = {
  key: string;
  masterText: string;
  text: string;
  backText: string | undefined;
  check: LineCheck;
  note: string | undefined;
};

export function insertLines(
  db: Database.Database,
  versionId: number,
  lines: NewLine[],
): void {
  const add = db.prepare(
    `INSERT INTO procedure_lines (version_id, line_key, master_text, text, back_text, meaning_check, note)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const line of lines)
    add.run(
      versionId,
      line.key,
      line.masterText,
      line.text,
      line.backText ?? null,
      line.check,
      line.note ?? null,
    );
}

export type LineRow = {
  id: number;
  versionId: number;
  key: string;
  masterText: string;
  text: string;
  backText: string | undefined;
  check: LineCheck;
  note: string | undefined;
  editedBy: string | undefined;
  editedAt: string | undefined;
  withDoctor: boolean;
};

type RawLine = {
  id: number;
  version_id: number;
  line_key: string;
  master_text: string;
  text: string;
  back_text: string | null;
  meaning_check: LineCheck;
  note: string | null;
  edited_by: string | null;
  edited_at: string | null;
  with_doctor: number;
};

const SELECT_LINE = `SELECT l.id, l.version_id, l.line_key, l.master_text, l.text, l.back_text, l.meaning_check, l.note,
    s.name AS edited_by, l.edited_at, l.with_doctor
  FROM procedure_lines l LEFT JOIN staff s ON s.id = l.edited_by`;

function toLine(row: RawLine): LineRow {
  return {
    id: row.id,
    versionId: row.version_id,
    key: row.line_key,
    masterText: row.master_text,
    text: row.text,
    backText: row.back_text ?? undefined,
    check: row.meaning_check,
    note: row.note ?? undefined,
    editedBy: row.edited_by ?? undefined,
    editedAt: row.edited_at ?? undefined,
    withDoctor: row.with_doctor === 1,
  };
}

export function versionLines(
  db: Database.Database,
  versionId: number,
): LineRow[] {
  return (
    db
      .prepare(`${SELECT_LINE} WHERE l.version_id = ? ORDER BY l.id`)
      .all(versionId) as RawLine[]
  ).map(toLine);
}

export function lineById(
  db: Database.Database,
  lineId: number,
): LineRow | undefined {
  const row = db.prepare(`${SELECT_LINE} WHERE l.id = ?`).get(lineId) as
    RawLine | undefined;
  return row && toLine(row);
}

export function clearHold(db: Database.Database, lineId: number): void {
  db.prepare(
    "UPDATE procedure_lines SET with_doctor = 0, doctor_sent_by = NULL, doctor_sent_at = NULL WHERE id = ?",
  ).run(lineId);
}

export function procedureByName(
  db: Database.Database,
  name: string,
): { id: number; nameEn: string } | undefined {
  const row = db
    .prepare(
      "SELECT id, name_en FROM procedures WHERE lower(name_en) = lower(?)",
    )
    .get(name.trim()) as { id: number; name_en: string } | undefined;
  return row && { id: row.id, nameEn: row.name_en };
}

export function createProcedure(db: Database.Database, name: string): number {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "operation";
  const taken = db.prepare("SELECT 1 FROM procedures WHERE slug = ?");
  let slug = base;
  for (let n = 2; taken.get(slug); n++) slug = `${base}-${n}`;
  return Number(
    db
      .prepare(
        "INSERT INTO procedures (slug, name_en, created_at) VALUES (?, ?, ?)",
      )
      .run(slug, name.trim(), new Date().toISOString()).lastInsertRowid,
  );
}

export function nextMasterVersion(
  db: Database.Database,
  procedureId: number,
): number {
  const row = db
    .prepare(
      "SELECT COALESCE(MAX(master_version), 0) + 1 AS next FROM procedure_versions WHERE procedure_id = ?",
    )
    .get(procedureId) as { next: number };
  return row.next;
}

export function insertVersion(
  db: Database.Database,
  input: {
    procedureId: number;
    language: Language;
    masterVersion: number;
    sourceName: string;
    sourceSha256: string;
    status: "generating" | "review";
    content?: Procedure;
  },
): number {
  const { next } = db
    .prepare(
      "SELECT COALESCE(MAX(version), 0) + 1 AS next FROM procedure_versions WHERE procedure_id = ? AND language = ?",
    )
    .get(input.procedureId, input.language) as { next: number };
  return Number(
    db
      .prepare(
        `INSERT INTO procedure_versions (procedure_id, language, version, master_version, source_name, source_sha256,
           content, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.procedureId,
        input.language,
        next,
        input.masterVersion,
        input.sourceName,
        input.sourceSha256,
        input.content ? JSON.stringify(input.content) : null,
        input.status,
        new Date().toISOString(),
      ).lastInsertRowid,
  );
}

export function saveContent(
  db: Database.Database,
  versionId: number,
  content: Procedure,
): void {
  db.prepare("UPDATE procedure_versions SET content = ? WHERE id = ?").run(
    JSON.stringify(ProcedureSchema.parse(content)),
    versionId,
  );
}

// A finished version goes to review, and an older version of that language still in review steps aside for it.
export function finishVersion(db: Database.Database, versionId: number): void {
  db.prepare(
    `UPDATE procedure_versions SET status = 'retired'
     WHERE status = 'review' AND id <> @id
       AND procedure_id = (SELECT procedure_id FROM procedure_versions WHERE id = @id)
       AND language = (SELECT language FROM procedure_versions WHERE id = @id)`,
  ).run({ id: versionId });
  db.prepare(
    "UPDATE procedure_versions SET status = 'review' WHERE id = ? AND status = 'generating'",
  ).run(versionId);
}

export type Master = {
  procedureId: number;
  nameEn: string;
  masterVersion: number;
};

export function masterBySha(
  db: Database.Database,
  sha256: string,
): Master | undefined {
  const row = db
    .prepare(
      `SELECT v.procedure_id, p.name_en, v.master_version
       FROM procedure_versions v JOIN procedures p ON p.id = v.procedure_id
       WHERE v.source_sha256 = ? AND v.status <> 'generating'
       ORDER BY v.master_version DESC LIMIT 1`,
    )
    .get(sha256) as
    | { procedure_id: number; name_en: string; master_version: number }
    | undefined;
  return (
    row && {
      procedureId: row.procedure_id,
      nameEn: row.name_en,
      masterVersion: row.master_version,
    }
  );
}

export const EXAMPLE_NAME = "Inguinal hernia repair";
export const EXAMPLE_SOURCE = "hernia-consent-sheet.txt";
export const EXAMPLE_NOTE =
  "Example written by hand from public patient information. Needs hospital review.";
// Asks with the same words as the reviewed gallbladder script keep its clips; every other line is this version's own.
const SHARED_CLIPS = new Set(["about-ask", "risks-ask", "recovery-ask"]);

const HAND_NOTE =
  "Written by hand before Procedures existed. Not checked line by line here.";

// The hernia example is seeded in review with no clips, so the review screens work without a key and the player falls
// back to captions. Anyone with the public demo PIN can change it, so it goes back to that state on every start.
// Versions from before Procedures (gallbladder v1) get their lines once, so every version opens.
export function seedExample(db: Database.Database): void {
  db.transaction(() => {
    const bare = db
      .prepare(
        `SELECT id, language FROM procedure_versions v WHERE content IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM procedure_lines l WHERE l.version_id = v.id)`,
      )
      .all() as { id: number; language: Language }[];
    for (const { id, language } of bare) {
      const content = loadVersion(db, id)?.content;
      if (!content) continue;
      insertLines(
        db,
        id,
        textSlots(content).map((slot) => ({
          key: slot.key,
          masterText: slot.text.en,
          text: slot.text[language],
          backText: undefined,
          check: "to_check",
          note: HAND_NOTE,
        })),
      );
    }
    const sheet = readFileSync(
      new URL("../content/hernia-sheet.txt", import.meta.url),
    );
    const base = ProcedureSchema.parse(
      JSON.parse(
        readFileSync(
          new URL("../content/hernia.json", import.meta.url),
          "utf8",
        ),
      ),
    );
    // The main risks come with a back-translation written for the example, so the review shows a checked line.
    const checked = z
      .record(z.string(), z.record(z.string(), z.string()))
      .parse(
        JSON.parse(
          readFileSync(
            new URL("../content/hernia-check.json", import.meta.url),
            "utf8",
          ),
        ),
      );
    const sheetSha = sha256Hex(sheet);
    const write = (versionId: number, language: Language) => {
      const content = structuredClone(base);
      const slots = textSlots(content);
      for (const { text } of slots)
        if (text.audio !== undefined && !SHARED_CLIPS.has(text.audio))
          text.audio = [`v${versionId}`, text.audio].join("/");
      saveContent(db, versionId, content);
      insertLines(
        db,
        versionId,
        slots.map((slot) => {
          const back = checked[language]?.[slot.key];
          return {
            key: slot.key,
            masterText: slot.text.en,
            text: slot.text[language],
            backText: back,
            check: back ? "match" : "to_check",
            note: EXAMPLE_NOTE,
          };
        }),
      );
    };
    const add = (procedureId: number, language: Language) =>
      write(
        insertVersion(db, {
          procedureId,
          language,
          masterVersion: 1,
          sourceName: EXAMPLE_SOURCE,
          sourceSha256: sheetSha,
          status: "review",
        }),
        language,
      );
    const found = procedureByName(db, EXAMPLE_NAME);
    if (!found) {
      const procedureId = createProcedure(db, EXAMPLE_NAME);
      for (const language of SEED_LANGUAGES) add(procedureId, language);
      return;
    }
    // A session's record and recap read the words of its version, so a version a session used keeps them and only steps
    // aside. The newest copy of the sheet that no session used is written again in place (nothing points at a line), or
    // a new copy is made, so a start with nothing changed adds no rows. Its runs go, since a stopped one keeps an alert
    // on the tour's list.
    db.prepare("DELETE FROM generation_runs WHERE procedure_id = ?").run(
      found.id,
    );
    db.prepare(
      "UPDATE procedure_versions SET status = 'retired' WHERE procedure_id = ? AND status IN ('review', 'live')",
    ).run(found.id);
    const unused = db.prepare(
      `SELECT id FROM procedure_versions v
       WHERE procedure_id = ? AND language = ? AND source_name = ? AND master_version = 1 AND status = 'retired'
         AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.procedure_version_id = v.id)
       ORDER BY version DESC LIMIT 1`,
    );
    for (const language of SEED_LANGUAGES) {
      const copy = unused.get(found.id, language, EXAMPLE_SOURCE) as
        { id: number } | undefined;
      if (!copy) {
        add(found.id, language);
        continue;
      }
      db.prepare(
        "UPDATE procedure_versions SET status = 'review', approved_by = NULL, approved_at = NULL, source_sha256 = ? WHERE id = ?",
      ).run(sheetSha, copy.id);
      db.prepare("DELETE FROM procedure_lines WHERE version_id = ?").run(
        copy.id,
      );
      write(copy.id, language);
    }
  })();
}
