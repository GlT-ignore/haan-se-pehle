import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomBytes, randomInt } from "node:crypto";
import Database from "better-sqlite3";
import type { Language, Voice } from "../shared/schema.ts";

const MIGRATIONS = [
  `CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    patient_token TEXT UNIQUE NOT NULL,
    summary_token TEXT UNIQUE NOT NULL,
    patient_name TEXT NOT NULL,
    language TEXT NOT NULL CHECK (language IN ('hi','en')),
    procedure_id TEXT NOT NULL DEFAULT 'gallbladder',
    path TEXT NOT NULL DEFAULT 'self',
    record_ok INTEGER,
    recording_stopped_at TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE answers (
    id INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    part_id TEXT NOT NULL,
    try_no INTEGER NOT NULL,
    source TEXT NOT NULL,
    transcript TEXT NOT NULL,
    check_kind TEXT NOT NULL,
    covered TEXT NOT NULL,
    missed TEXT NOT NULL,
    clip_file TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE questions (
    id INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    part_id TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE usage (
    day TEXT PRIMARY KEY,
    sarvam_calls INTEGER NOT NULL DEFAULT 0,
    sessions INTEGER NOT NULL DEFAULT 0
  );`,
  // SQLite cannot change a CHECK in place, so the table is rebuilt (sqlite.org/lang_altertable.html, section 7).
  `CREATE TABLE sessions_new (
    id TEXT PRIMARY KEY,
    patient_token TEXT UNIQUE NOT NULL,
    summary_token TEXT UNIQUE NOT NULL,
    patient_name TEXT NOT NULL,
    language TEXT NOT NULL CHECK (language IN ('hi','en','te')),
    procedure_id TEXT NOT NULL DEFAULT 'gallbladder',
    path TEXT NOT NULL DEFAULT 'self',
    record_ok INTEGER,
    recording_stopped_at TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  INSERT INTO sessions_new SELECT * FROM sessions;
  DROP TABLE sessions;
  ALTER TABLE sessions_new RENAME TO sessions;`,
  `ALTER TABLE sessions ADD COLUMN voice TEXT NOT NULL DEFAULT 'ishita' CHECK (voice IN ('ishita','ashutosh'));`,
];

const ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const ID_LENGTH = 8;
const ID_TRIES = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

type SessionRow = {
  id: string;
  patient_token: string;
  summary_token: string;
  patient_name: string;
  language: Language;
  voice: Voice;
  procedure_id: string;
  path: string;
  record_ok: number | null;
  created_at: string;
  expires_at: string;
};

export function openDb(dataDir: string): Database.Database {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, "hsp.db"));
  db.pragma("journal_mode = WAL");
  // With foreign keys on, dropping the old sessions table would cascade-delete every answer and question.
  db.pragma("foreign_keys = OFF");
  const version = db.pragma("user_version", { simple: true }) as number;
  for (const [index, sql] of MIGRATIONS.entries()) {
    if (index < version) continue;
    db.transaction(() => {
      db.exec(sql);
      if ((db.pragma("foreign_key_check") as unknown[]).length > 0)
        throw new Error(`Migration ${index + 1} broke a foreign key`);
      db.pragma(`user_version = ${index + 1}`);
    })();
  }
  db.pragma("foreign_keys = ON");
  return db;
}

function newDisplayId(): string {
  let code = "";
  for (let i = 0; i < ID_LENGTH; i++)
    code += ID_ALPHABET[randomInt(ID_ALPHABET.length)];
  return `HSP-${code}`;
}

function freeDisplayId(db: Database.Database): string {
  const exists = db.prepare("SELECT 1 FROM sessions WHERE id = ?");
  for (let i = 0; i < ID_TRIES; i++) {
    const id = newDisplayId();
    if (!exists.get(id)) return id;
  }
  throw new Error(`No free session id after ${ID_TRIES} tries`);
}

function newToken(): string {
  return randomBytes(16).toString("base64url");
}

function usageDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function secondsUntilUsageReset(now = new Date()): number {
  const nextDay = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  );
  return Math.ceil((nextDay - now.getTime()) / 1000);
}

// Returns undefined once today's global session cap is reached, so open session creation cannot fill the disk.
export function createSession(
  db: Database.Database,
  input: {
    patientName: string;
    language: Language;
    ttlDays: number;
    dailyCap: number;
  },
): SessionRow | undefined {
  return db.transaction(() => {
    const now = new Date();
    const counted = db
      .prepare(
        `INSERT INTO usage (day, sessions) VALUES (?, 1)
         ON CONFLICT (day) DO UPDATE SET sessions = sessions + 1 WHERE sessions < ?`,
      )
      .run(usageDay(now), input.dailyCap);
    if (counted.changes === 0) return undefined;
    const row: SessionRow = {
      id: freeDisplayId(db),
      patient_token: newToken(),
      summary_token: newToken(),
      patient_name: input.patientName,
      language: input.language,
      voice: "ishita",
      procedure_id: "gallbladder",
      path: "self",
      record_ok: null,
      created_at: now.toISOString(),
      expires_at: new Date(
        now.getTime() + input.ttlDays * DAY_MS,
      ).toISOString(),
    };
    db.prepare(
      `INSERT INTO sessions (id, patient_token, summary_token, patient_name, language, voice, procedure_id, path, created_at, expires_at)
       VALUES (@id, @patient_token, @summary_token, @patient_name, @language, @voice, @procedure_id, @path, @created_at, @expires_at)`,
    ).run(row);
    return row;
  })();
}

export function findByPatientToken(
  db: Database.Database,
  token: string,
): SessionRow | undefined {
  return db
    .prepare(
      "SELECT * FROM sessions WHERE patient_token = ? AND expires_at > ?",
    )
    .get(token, new Date().toISOString()) as SessionRow | undefined;
}

// The choices stay open until the recording answer is saved, so a reload before then can still change them.
export function setStartChoices(
  db: Database.Database,
  token: string,
  choices: { language: Language; voice: Voice },
): boolean {
  return (
    db
      .prepare(
        "UPDATE sessions SET language = ?, voice = ? WHERE patient_token = ? AND record_ok IS NULL AND expires_at > ?",
      )
      .run(choices.language, choices.voice, token, new Date().toISOString())
      .changes === 1
  );
}

export function setRecordOk(
  db: Database.Database,
  token: string,
  recordOk: boolean,
): boolean {
  return (
    db
      .prepare(
        "UPDATE sessions SET record_ok = ? WHERE patient_token = ? AND record_ok IS NULL AND expires_at > ?",
      )
      .run(recordOk ? 1 : 0, token, new Date().toISOString()).changes === 1
  );
}

export function purgeExpired(db: Database.Database): void {
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(
    new Date().toISOString(),
  );
}
