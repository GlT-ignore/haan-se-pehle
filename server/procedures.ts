import { readFileSync } from "node:fs";
import type Database from "better-sqlite3";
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
