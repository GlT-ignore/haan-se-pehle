import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomBytes, randomInt } from "node:crypto";
import Database from "better-sqlite3";
import { z } from "zod";
import type { AnswerSource, Language, Voice } from "../shared/schema.ts";
import {
  DEFAULT_PROCEDURE,
  liveVersion,
  loadVersion,
  seedExample,
  seedProcedures,
} from "./procedures.ts";
import { appendEvent, sha256Hex } from "./record.ts";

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
  // heard_right is 1 for an answer that counts and 0 once the patient taps "Not what I said".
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
  // A question points at its answer, so taking the answer back drops its questions too.
  `ALTER TABLE questions ADD COLUMN answer_id INTEGER REFERENCES answers(id) ON DELETE CASCADE;`,
  // Staff sign in with a PIN; a sign-in is a random token whose sha256 is stored, never the token.
  `CREATE TABLE staff (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('counselor','surgeon')),
    title TEXT NOT NULL,
    pin_hash TEXT NOT NULL,
    pin_fails INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT
  );
  CREATE TABLE staff_sessions (
    token_hash TEXT PRIMARY KEY,
    staff_id INTEGER NOT NULL REFERENCES staff(id),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );`,
  // Created before the sessions rebuild, which points at a version.
  `CREATE TABLE procedures (
    id INTEGER PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name_en TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE procedure_versions (
    id INTEGER PRIMARY KEY,
    procedure_id INTEGER NOT NULL REFERENCES procedures(id),
    language TEXT NOT NULL CHECK (language IN ('hi','te','en')),
    version INTEGER NOT NULL,
    master_version INTEGER NOT NULL,
    source_name TEXT,
    source_sha256 TEXT,
    content TEXT,
    status TEXT NOT NULL CHECK (status IN ('generating','review','live','retired')),
    approved_by INTEGER REFERENCES staff(id),
    approved_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (procedure_id, language, version)
  );
  CREATE UNIQUE INDEX procedure_versions_one_live ON procedure_versions (procedure_id, language) WHERE status = 'live';
  CREATE TABLE procedure_lines (
    id INTEGER PRIMARY KEY,
    version_id INTEGER NOT NULL REFERENCES procedure_versions(id) ON DELETE CASCADE,
    line_key TEXT NOT NULL,
    master_text TEXT NOT NULL,
    text TEXT NOT NULL,
    back_text TEXT,
    meaning_check TEXT NOT NULL DEFAULT 'to_check' CHECK (meaning_check IN ('match','changed','to_check')),
    note TEXT,
    edited_by INTEGER REFERENCES staff(id),
    edited_at TEXT,
    with_doctor INTEGER NOT NULL DEFAULT 0,
    UNIQUE (version_id, line_key)
  );
  CREATE TABLE generation_runs (
    id INTEGER PRIMARY KEY,
    procedure_id INTEGER NOT NULL REFERENCES procedures(id),
    estimate_paise INTEGER NOT NULL,
    spent_paise INTEGER NOT NULL DEFAULT 0,
    cap_paise INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running','done','stopped','error')),
    error TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT
  );`,
  // consent_path replaces the unused path and needs a CHECK, so the table is rebuilt like migration 2.
  `CREATE TABLE sessions_new (
    id TEXT PRIMARY KEY,
    patient_token TEXT UNIQUE NOT NULL,
    summary_token TEXT UNIQUE NOT NULL,
    patient_name TEXT NOT NULL,
    language TEXT NOT NULL CHECK (language IN ('hi','en','te')),
    voice TEXT NOT NULL DEFAULT 'ishita' CHECK (voice IN ('ishita','ashutosh')),
    procedure_id TEXT NOT NULL DEFAULT 'gallbladder',
    procedure_version_id INTEGER REFERENCES procedure_versions(id),
    consent_path TEXT NOT NULL DEFAULT 'self' CHECK (consent_path IN ('self','guardian','legal_rep')),
    path_reason TEXT,
    guardian_name TEXT,
    guardian_relation TEXT,
    phone TEXT,
    surgery_date TEXT,
    age INTEGER,
    sex TEXT CHECK (sex IN ('female','male','other')),
    mrn TEXT,
    counselor_id INTEGER REFERENCES staff(id),
    surgeon_id INTEGER REFERENCES staff(id),
    otp_hash TEXT,
    otp_fails INTEGER NOT NULL DEFAULT 0,
    otp_locked_until TEXT,
    otp_verified_at TEXT,
    id_code TEXT,
    assisted_by TEXT,
    record_ok INTEGER,
    recording_stopped_at TEXT,
    speech_calls INTEGER NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    closed_at TEXT,
    closed_by INTEGER REFERENCES staff(id),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  INSERT INTO sessions_new (id, patient_token, summary_token, patient_name, language, voice, procedure_id, consent_path,
      record_ok, recording_stopped_at, speech_calls, is_demo, created_at, expires_at)
    SELECT id, patient_token, summary_token, patient_name, language, voice, procedure_id, path,
      record_ok, recording_stopped_at, speech_calls, is_demo, created_at, expires_at FROM sessions;
  DROP TABLE sessions;
  ALTER TABLE sessions_new RENAME TO sessions;
  ALTER TABLE answers ADD COLUMN tapped TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE answers ADD COLUMN assisted_by TEXT;
  ALTER TABLE questions ADD COLUMN answered_at TEXT;
  ALTER TABLE questions ADD COLUMN answered_by INTEGER REFERENCES staff(id);`,
  // Clips get their own id and session so identity and re-check clips fit too; read-back clips are no longer made.
  `CREATE TABLE audio_new (
    id INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    answer_id INTEGER REFERENCES answers(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('patient','identity','recheck')),
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    sha256 TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  INSERT INTO audio_new (session_id, answer_id, kind, mime, data, sha256, created_at)
    SELECT answers.session_id, audio.answer_id, audio.kind, audio.mime, audio.data, sha256_hex(audio.data), answers.created_at
    FROM audio JOIN answers ON answers.id = audio.answer_id WHERE audio.kind = 'patient';
  DROP TABLE audio;
  ALTER TABLE audio_new RENAME TO audio;
  CREATE UNIQUE INDEX audio_one_per_answer ON audio (answer_id) WHERE answer_id IS NOT NULL;`,
  // The cascade from a purge runs after its session row is gone, so only the events of a session that still exists
  // are kept from deletion. A demo session's events can change, so Verify can show a simulated tamper.
  `CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    hash TEXT NOT NULL,
    at TEXT NOT NULL,
    UNIQUE (session_id, seq)
  );
  CREATE TRIGGER events_no_update BEFORE UPDATE ON events
    WHEN NOT EXISTS (SELECT 1 FROM sessions WHERE id = OLD.session_id AND is_demo = 1)
    BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
  CREATE TRIGGER events_no_delete BEFORE DELETE ON events
    WHEN EXISTS (SELECT 1 FROM sessions WHERE id = OLD.session_id)
    BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
  CREATE TRIGGER sessions_keep_closed BEFORE DELETE ON sessions
    WHEN OLD.closed_at IS NOT NULL
    BEGIN SELECT RAISE(ABORT, 'a closed session is kept'); END;
  CREATE TRIGGER sessions_stay_closed BEFORE UPDATE OF closed_at, closed_by ON sessions
    WHEN OLD.closed_at IS NOT NULL
    BEGIN SELECT RAISE(ABORT, 'a closed session stays closed'); END;`,
  `CREATE TABLE recheck (
    id INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    part_id TEXT NOT NULL,
    point_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('said_back','discussed','ask_again')),
    transcript TEXT,
    audio_id INTEGER REFERENCES audio(id) ON DELETE SET NULL,
    by_staff_id INTEGER NOT NULL REFERENCES staff(id),
    at TEXT NOT NULL
  );`,
  // A 600 by 200 pen signature is about 20 KB as a PNG data URL, so 200000 characters leaves room and bounds the row.
  `CREATE TABLE signatures (
    id INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    signer TEXT NOT NULL CHECK (signer IN ('patient','surgeon')),
    signer_name TEXT NOT NULL,
    image TEXT NOT NULL CHECK (image LIKE 'data:image/png;base64,%' AND length(image) <= 200000),
    sha256 TEXT NOT NULL,
    at TEXT NOT NULL,
    UNIQUE (session_id, signer)
  );`,
  // A closed demo session holds nothing real, so it expires like any demo; a real closed session is still kept.
  `DROP TRIGGER sessions_keep_closed;
  CREATE TRIGGER sessions_keep_closed BEFORE DELETE ON sessions
    WHEN OLD.closed_at IS NOT NULL AND OLD.is_demo = 0
    BEGIN SELECT RAISE(ABORT, 'a closed session is kept'); END;`,
  // "Use the real check" on a demo session: its answers may then spend Sarvam calls like a real session's.
  `ALTER TABLE sessions ADD COLUMN real_check INTEGER NOT NULL DEFAULT 0;`,
  // The paid calls of the demo limits: per demo session in all, and for every demo together per day.
  `ALTER TABLE sessions ADD COLUMN real_check_calls INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE usage ADD COLUMN demo_calls INTEGER NOT NULL DEFAULT 0;`,
  // Who sent a line to the doctor and when, for the surgeon's home. A line held before this has neither.
  `ALTER TABLE procedure_lines ADD COLUMN doctor_sent_by INTEGER REFERENCES staff(id);
  ALTER TABLE procedure_lines ADD COLUMN doctor_sent_at TEXT;`,
];

const ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const ID_LENGTH = 8;
const ID_TRIES = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ConsentPath = "self" | "guardian" | "legal_rep";
export type Sex = "female" | "male" | "other";

// What the counselor form adds to a session (S1, S2, S3, S4).
export type SessionDetails = {
  phone: string;
  surgeryDate: string;
  age: number;
  sex: Sex;
  mrn: string | undefined;
  surgeonId: number;
  consentPath: ConsentPath;
  pathReason: string | undefined;
  guardianName: string | undefined;
  guardianRelation: string | undefined;
  otpHash: string;
  expiresAt: string;
};

// A sessions row with SQLite NULL read as undefined.
export type SessionRow = {
  id: string;
  patient_token: string;
  summary_token: string;
  patient_name: string;
  language: Language;
  voice: Voice;
  procedure_id: string;
  procedure_version_id: number;
  consent_path: ConsentPath;
  path_reason: string | undefined;
  guardian_name: string | undefined;
  guardian_relation: string | undefined;
  phone: string | undefined;
  surgery_date: string | undefined;
  age: number | undefined;
  sex: Sex | undefined;
  mrn: string | undefined;
  counselor_id: number | undefined;
  surgeon_id: number | undefined;
  otp_hash: string | undefined;
  otp_fails: number;
  otp_locked_until: string | undefined;
  otp_verified_at: string | undefined;
  id_code: string | undefined;
  assisted_by: string | undefined;
  record_ok: number | undefined;
  recording_stopped_at: string | undefined;
  speech_calls: number;
  is_demo: number;
  real_check: number;
  real_check_calls: number;
  closed_at: string | undefined;
  closed_by: number | undefined;
  created_at: string;
  expires_at: string;
};

export function withoutNulls<T>(row: Record<string, unknown>): T {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [key, value ?? undefined]),
  ) as T;
}

function sessionWhere(
  db: Database.Database,
  where: string,
  ...params: unknown[]
): SessionRow | undefined {
  const row = db
    .prepare(`SELECT * FROM sessions WHERE ${where}`)
    .get(...params) as Record<string, unknown> | undefined;
  return row && withoutNulls<SessionRow>(row);
}

export function sessionById(
  db: Database.Database,
  id: string,
): SessionRow | undefined {
  return sessionWhere(db, "id = ?", id);
}

export function openDb(dataDir: string): Database.Database {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, "hsp.db"));
  db.pragma("journal_mode = WAL");
  // Only migration 9 calls it, to hash the clips saved before the sha256 column.
  db.function("sha256_hex", { deterministic: true }, (data) =>
    sha256Hex(data as Buffer),
  );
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
  seedProcedures(db);
  seedExample(db);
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
    procedureVersionId?: number;
    counselorId?: number;
    details?: SessionDetails;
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
    const version =
      input.procedureVersionId === undefined
        ? liveVersion(db, DEFAULT_PROCEDURE, input.language)
        : loadVersion(db, input.procedureVersionId);
    if (!version || version.language !== input.language)
      throw new Error("No live procedure version for this session language");
    const id = freeDisplayId(db);
    const details = input.details;
    db.prepare(
      `INSERT INTO sessions (id, patient_token, summary_token, patient_name, language, procedure_id, procedure_version_id,
         counselor_id, is_demo, created_at, expires_at, id_code, phone, surgery_date, age, sex, mrn, surgeon_id,
         consent_path, path_reason, guardian_name, guardian_relation, otp_hash)
       VALUES (@id, @patient_token, @summary_token, @patient_name, @language, @procedure_id, @procedure_version_id,
         @counselor_id, @is_demo, @created_at, @expires_at, @id_code, @phone, @surgery_date, @age, @sex, @mrn,
         @surgeon_id, @consent_path, @path_reason, @guardian_name, @guardian_relation, @otp_hash)`,
    ).run({
      id,
      patient_token: newToken(),
      summary_token: newToken(),
      patient_name: input.patientName,
      language: input.language,
      procedure_id: version.slug,
      procedure_version_id: version.id,
      counselor_id: input.counselorId ?? null,
      is_demo: input.isDemo ? 1 : 0,
      created_at: now.toISOString(),
      expires_at:
        details?.expiresAt ??
        new Date(now.getTime() + input.ttlDays * DAY_MS).toISOString(),
      id_code: String(randomInt(10_000)).padStart(4, "0"),
      phone: details?.phone ?? null,
      surgery_date: details?.surgeryDate ?? null,
      age: details?.age ?? null,
      sex: details?.sex ?? null,
      mrn: details?.mrn ?? null,
      surgeon_id: details?.surgeonId ?? null,
      consent_path: details?.consentPath ?? "self",
      path_reason: details?.pathReason ?? null,
      guardian_name: details?.guardianName ?? null,
      guardian_relation: details?.guardianRelation ?? null,
      otp_hash: details?.otpHash ?? null,
    });
    appendEvent(db, id, "session.created", {
      patientName: input.patientName,
      language: input.language,
      procedureVersionId: version.id,
      counselorId: input.counselorId,
      demo: input.isDemo === true,
      surgeonId: details?.surgeonId,
      surgeryDate: details?.surgeryDate,
      consentPath: details?.consentPath,
      pathReason: details?.pathReason,
      guardianName: details?.guardianName,
      guardianRelation: details?.guardianRelation,
    });
    return sessionById(db, id);
  })();
}

export function findByPatientToken(
  db: Database.Database,
  token: string,
): SessionRow | undefined {
  return sessionWhere(
    db,
    "patient_token = ? AND expires_at > ?",
    token,
    new Date().toISOString(),
  );
}

export function findBySummaryToken(
  db: Database.Database,
  token: string,
): SessionRow | undefined {
  return sessionWhere(
    db,
    "summary_token = ? AND (expires_at > ? OR closed_at IS NOT NULL)",
    token,
    new Date().toISOString(),
  );
}

// The choices stay open until the recording answer is saved, so a reload before then can still change them.
export function setStartChoices(
  db: Database.Database,
  token: string,
  choices: { language: Language; voice: Voice; procedureVersionId: number },
): boolean {
  return (
    db
      .prepare(
        "UPDATE sessions SET language = ?, voice = ?, procedure_version_id = ? WHERE patient_token = ? AND record_ok IS NULL AND expires_at > ?",
      )
      .run(
        choices.language,
        choices.voice,
        choices.procedureVersionId,
        token,
        new Date().toISOString(),
      ).changes === 1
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

// Anyone can open a demo, so its real check gets a small share: 20 calls per session in all, about one spoken
// conversation, and 100 a day for every demo together, so the rest of SARVAM_DAILY_CALLS stays for real patients.
export const DEMO_SESSION_CALLS = 20;
export const DEMO_DAILY_CALLS = 100;

// What a paid call is for. A demo always listens with Sarvam, since many phone browsers (Chrome on iPhone) have no
// speech recognition of their own; its model check and English line wait for "Use the real check".
export type PaidUse = "listen" | "check";

export const spendsPaidCalls = (session: SessionRow, use: PaidUse = "check") =>
  session.is_demo === 0 || session.real_check === 1 || use === "listen";

// The day's paid Sarvam calls across every session, so a busy day cannot use up the credit; a demo session also
// stays inside the demo limits.
export function sarvamCallsLeft(
  db: Database.Database,
  cap: number,
  session?: SessionRow,
): boolean {
  const today = db
    .prepare("SELECT sarvam_calls, demo_calls FROM usage WHERE day = ?")
    .get(usageDay(new Date())) as
    { sarvam_calls: number; demo_calls: number } | undefined;
  if ((today?.sarvam_calls ?? 0) >= cap) return false;
  if (session?.is_demo !== 1) return true;
  const own = db
    .prepare("SELECT real_check_calls FROM sessions WHERE id = ?")
    .get(session.id) as { real_check_calls: number } | undefined;
  return (
    (today?.demo_calls ?? 0) < DEMO_DAILY_CALLS &&
    (own?.real_check_calls ?? 0) < DEMO_SESSION_CALLS
  );
}

// Immediate takes the write lock before the counts are read, so calls at the same moment can never both take the last
// one (sqlite.org/lang_transaction.html).
export function spendSarvamCall(
  db: Database.Database,
  cap: number,
  session: SessionRow,
  use: PaidUse = "check",
): boolean {
  return db
    .transaction(() => {
      if (!spendsPaidCalls(session, use) || !sarvamCallsLeft(db, cap, session))
        return false;
      db.prepare(
        `INSERT INTO usage (day, sarvam_calls, demo_calls) VALUES (?, 1, ?)
         ON CONFLICT (day) DO UPDATE SET sarvam_calls = sarvam_calls + 1, demo_calls = demo_calls + excluded.demo_calls`,
      ).run(usageDay(new Date()), session.is_demo);
      db.prepare(
        "UPDATE sessions SET real_check_calls = real_check_calls + 1 WHERE id = ? AND is_demo = 1",
      ).run(session.id);
      return true;
    })
    .immediate();
}

export function takenBackAnswers(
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

// The answer counts at once (heard_right 1), and its questions are saved with it.
export function saveAnswer(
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
  return db.transaction(() => {
    const now = new Date().toISOString();
    const id = Number(
      db
        .prepare(
          `INSERT INTO answers (session_id, part_id, try_no, source, transcript, check_kind, covered, missed, questions, heard_right, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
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
          now,
        ).lastInsertRowid,
    );
    const save = db.prepare(
      "INSERT INTO questions (session_id, part_id, answer_id, text, created_at) VALUES (?, ?, ?, ?, ?)",
    );
    for (const text of answer.questions)
      save.run(answer.sessionId, answer.partId, id, text, now);
    return id;
  })();
}

export type AudioKind = "patient" | "identity" | "recheck";

// The sha256 is taken as the clip arrives, so Verify can tell a clip changed after saving.
export function saveAudio(
  db: Database.Database,
  clip: {
    sessionId: string;
    answerId?: number;
    kind: AudioKind;
    mime: string;
    data: Buffer;
  },
): { id: number; sha256: string } {
  const sha256 = sha256Hex(clip.data);
  const id = Number(
    db
      .prepare(
        "INSERT INTO audio (session_id, answer_id, kind, mime, data, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        clip.sessionId,
        clip.answerId ?? null,
        clip.kind,
        clip.mime,
        clip.data,
        sha256,
        new Date().toISOString(),
      ).lastInsertRowid,
  );
  return { id, sha256 };
}

// Takes back the latest counted answer of its part in this session and drops its questions. Returns the part, or
// undefined when the answer is not this session's, was already taken back, or a newer answer follows it.
export function takeBack(
  db: Database.Database,
  sessionId: string,
  answerId: number,
): string | undefined {
  return db.transaction(() => {
    const row = db
      .prepare(
        `SELECT part_id FROM answers a WHERE id = ? AND session_id = ? AND heard_right = 1
           AND NOT EXISTS (SELECT 1 FROM answers b WHERE b.session_id = a.session_id AND b.part_id = a.part_id AND b.id > a.id)`,
      )
      .get(answerId, sessionId) as { part_id: string } | undefined;
    if (!row) return undefined;
    db.prepare("UPDATE answers SET heard_right = 0 WHERE id = ?").run(answerId);
    db.prepare("DELETE FROM questions WHERE answer_id = ?").run(answerId);
    return row.part_id;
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

// A closed session is the record, so it is never purged; an open one expires as before.
export function purgeExpired(db: Database.Database): void {
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(
      "DELETE FROM sessions WHERE expires_at <= ? AND (closed_at IS NULL OR is_demo = 1)",
    ).run(now);
    db.prepare("DELETE FROM staff_sessions WHERE expires_at <= ?").run(now);
  })();
}

// The patient link of an open session, or of a closed one, which stays readable as the patient's record (S23).
export function findPatientLink(
  db: Database.Database,
  token: string,
): SessionRow | undefined {
  return sessionWhere(
    db,
    "patient_token = ? AND (expires_at > ? OR closed_at IS NOT NULL)",
    token,
    new Date().toISOString(),
  );
}

// A tapped answer (S12) is the only kind with no words, so its empty transcript marks it; its points can be none.
export function tappedPoints(
  db: Database.Database,
  sessionId: string,
): Map<string, string[]> {
  const rows = db
    .prepare(
      "SELECT part_id, tapped FROM answers WHERE session_id = ? AND heard_right = 1 AND transcript = '' ORDER BY id",
    )
    .all(sessionId) as { part_id: string; tapped: string }[];
  const tapped = new Map<string, string[]>();
  for (const row of rows)
    tapped.set(row.part_id, [
      ...(tapped.get(row.part_id) ?? []),
      ...StringList.parse(JSON.parse(row.tapped)),
    ]);
  return tapped;
}

export function markAnswer(
  db: Database.Database,
  answerId: number,
  marks: { tapped?: string[]; assistedBy?: string },
): void {
  db.prepare(
    "UPDATE answers SET tapped = coalesce(?, tapped), assisted_by = coalesce(?, assisted_by) WHERE id = ?",
  ).run(
    marks.tapped ? JSON.stringify(marks.tapped) : null,
    marks.assistedBy ?? null,
    answerId,
  );
}

export function saveQuestion(
  db: Database.Database,
  question: { sessionId: string; partId: string; text: string },
): void {
  db.prepare(
    "INSERT INTO questions (session_id, part_id, text, created_at) VALUES (?, ?, ?, ?)",
  ).run(
    question.sessionId,
    question.partId,
    question.text,
    new Date().toISOString(),
  );
}
