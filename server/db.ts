import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomBytes, randomInt } from "node:crypto";
import Database from "better-sqlite3";
import { z } from "zod";
import { isFinished } from "../shared/rules.ts";
import type { AnswerSource, Language, Part, Voice } from "../shared/schema.ts";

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
  // heard_right stays NULL until the patient says whether the read-back was right; only right answers use a try.
  `ALTER TABLE sessions ADD COLUMN speech_calls INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE answers ADD COLUMN heard_right INTEGER;
  ALTER TABLE answers ADD COLUMN questions TEXT NOT NULL DEFAULT '[]';
  CREATE TABLE audio (
    answer_id INTEGER NOT NULL REFERENCES answers(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('patient','readback')),
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (answer_id, kind)
  );`,
];

const ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const ID_LENGTH = 8;
const ID_TRIES = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export type SessionRow = {
  id: string;
  patient_token: string;
  summary_token: string;
  patient_name: string;
  language: Language;
  voice: Voice;
  procedure_id: string;
  path: string;
  record_ok: number | null;
  is_demo: number;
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
    isDemo?: boolean;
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
      is_demo: input.isDemo ? 1 : 0,
      created_at: now.toISOString(),
      expires_at: new Date(
        now.getTime() + input.ttlDays * DAY_MS,
      ).toISOString(),
    };
    db.prepare(
      `INSERT INTO sessions (id, patient_token, summary_token, patient_name, language, voice, procedure_id, path, is_demo, created_at, expires_at)
       VALUES (@id, @patient_token, @summary_token, @patient_name, @language, @voice, @procedure_id, @path, @is_demo, @created_at, @expires_at)`,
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

export function findBySummaryToken(
  db: Database.Database,
  token: string,
): SessionRow | undefined {
  return db
    .prepare(
      "SELECT * FROM sessions WHERE summary_token = ? AND expires_at > ?",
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

export function countSpeechCall(
  db: Database.Database,
  sessionId: string,
  cap: number,
): boolean {
  return (
    db
      .prepare(
        "UPDATE sessions SET speech_calls = speech_calls + 1 WHERE id = ? AND speech_calls < ?",
      )
      .run(sessionId, cap).changes === 1
  );
}

// The day's paid Sarvam calls across every session, so a busy day cannot use up the credit.
export function spendSarvamCall(db: Database.Database, cap: number): boolean {
  return (
    db
      .prepare(
        `INSERT INTO usage (day, sarvam_calls) VALUES (?, 1)
         ON CONFLICT (day) DO UPDATE SET sarvam_calls = sarvam_calls + 1 WHERE sarvam_calls < ?`,
      )
      .run(usageDay(new Date()), cap).changes === 1
  );
}

export function sarvamCallsLeft(db: Database.Database, cap: number): boolean {
  const row = db
    .prepare("SELECT sarvam_calls FROM usage WHERE day = ?")
    .get(usageDay(new Date())) as { sarvam_calls: number } | undefined;
  return (row?.sarvam_calls ?? 0) < cap;
}

export function wrongReadbacks(
  db: Database.Database,
  sessionId: string,
  partId: string,
): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS n FROM answers WHERE session_id = ? AND part_id = ? AND heard_right = 0",
    )
    .get(sessionId, partId) as { n: number };
  return row.n;
}

const StringList = z.array(z.string());

export function partProgress(
  db: Database.Database,
  sessionId: string,
  partId: string,
): { tries: number; covered: Set<string> } {
  const rows = db
    .prepare(
      "SELECT covered FROM answers WHERE session_id = ? AND part_id = ? AND heard_right = 1",
    )
    .all(sessionId, partId) as { covered: string }[];
  return {
    tries: rows.length,
    covered: new Set(
      rows.flatMap((r) => StringList.parse(JSON.parse(r.covered))),
    ),
  };
}

export function insertAnswer(
  db: Database.Database,
  answer: {
    sessionId: string;
    partId: string;
    tryNo: number;
    source: AnswerSource;
    transcript: string;
    checkKind: "sarvam" | "keyword";
    covered: string[];
    missed: string[];
    questions: string[];
  },
): number {
  return Number(
    db
      .prepare(
        `INSERT INTO answers (session_id, part_id, try_no, source, transcript, check_kind, covered, missed, questions, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        answer.sessionId,
        answer.partId,
        answer.tryNo,
        answer.source,
        answer.transcript,
        answer.checkKind,
        JSON.stringify(answer.covered),
        JSON.stringify(answer.missed),
        JSON.stringify(answer.questions),
        new Date().toISOString(),
      ).lastInsertRowid,
  );
}

type AudioKind = "patient" | "readback";

export function saveAudio(
  db: Database.Database,
  answerId: number,
  kind: AudioKind,
  audio: { mime: string; data: Buffer },
): void {
  db.prepare(
    "INSERT OR REPLACE INTO audio (answer_id, kind, mime, data) VALUES (?, ?, ?, ?)",
  ).run(answerId, kind, audio.mime, audio.data);
}

export function readAudio(
  db: Database.Database,
  sessionId: string,
  answerId: number,
  kind: AudioKind,
): { mime: string; data: Buffer } | undefined {
  return db
    .prepare(
      `SELECT audio.mime, audio.data FROM audio JOIN answers ON answers.id = audio.answer_id
       WHERE audio.answer_id = ? AND audio.kind = ? AND answers.session_id = ?`,
    )
    .get(answerId, kind, sessionId) as
    { mime: string; data: Buffer } | undefined;
}

// The part of an answer that still waits for its read-back reply in this session, so a reply that cannot land is
// refused before it spends a listening turn.
export function pendingAnswerPart(
  db: Database.Database,
  sessionId: string,
  answerId: number,
): string | undefined {
  const row = db
    .prepare(
      "SELECT part_id FROM answers WHERE id = ? AND session_id = ? AND heard_right IS NULL",
    )
    .get(answerId, sessionId) as { part_id: string } | undefined;
  return row?.part_id;
}

// Returns the answer's questions, or undefined when it is not this session's, already has a reply, or its part is
// finished, so a second tap or a reply left over from before the last try never uses a try.
export function settleAnswer(
  db: Database.Database,
  input: { sessionId: string; answerId: number; right: boolean; part: Part },
): string[] | undefined {
  return db.transaction(() => {
    const row = db
      .prepare(
        "SELECT questions FROM answers WHERE id = ? AND session_id = ? AND part_id = ? AND heard_right IS NULL",
      )
      .get(input.answerId, input.sessionId, input.part.id) as
      { questions: string } | undefined;
    if (!row) return undefined;
    const progress = partProgress(db, input.sessionId, input.part.id);
    if (isFinished(input.part, progress.covered, progress.tries))
      return undefined;
    db.prepare("UPDATE answers SET heard_right = ? WHERE id = ?").run(
      input.right ? 1 : 0,
      input.answerId,
    );
    const questions = StringList.parse(JSON.parse(row.questions));
    if (input.right) {
      const save = db.prepare(
        "INSERT INTO questions (session_id, part_id, text, created_at) VALUES (?, ?, ?, ?)",
      );
      const now = new Date().toISOString();
      for (const text of questions)
        save.run(input.sessionId, input.part.id, text, now);
    }
    return questions;
  })();
}

export type AnswerRow = {
  id: number;
  part_id: string;
  transcript: string;
  heard_right: number | null;
  covered: string[];
  has_clip: boolean;
};

export function sessionAnswers(
  db: Database.Database,
  sessionId: string,
): AnswerRow[] {
  const rows = db
    .prepare(
      `SELECT answers.id, answers.part_id, answers.transcript, answers.heard_right, answers.covered,
         EXISTS (SELECT 1 FROM audio WHERE audio.answer_id = answers.id AND audio.kind = 'patient') AS has_clip
       FROM answers WHERE answers.session_id = ? ORDER BY answers.id`,
    )
    .all(sessionId) as (Omit<AnswerRow, "covered" | "has_clip"> & {
    covered: string;
    has_clip: number;
  })[];
  return rows.map((row) => ({
    ...row,
    covered: StringList.parse(JSON.parse(row.covered)),
    has_clip: row.has_clip === 1,
  }));
}

export function sessionQuestions(
  db: Database.Database,
  sessionId: string,
): { part_id: string; text: string }[] {
  return db
    .prepare(
      "SELECT part_id, text FROM questions WHERE session_id = ? ORDER BY id",
    )
    .all(sessionId) as { part_id: string; text: string }[];
}

export function purgeExpired(db: Database.Database): void {
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(
    new Date().toISOString(),
  );
}
