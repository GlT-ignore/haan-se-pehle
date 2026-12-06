import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { createSession, openDb } from "../server/db.ts";
import { EXAMPLE_NAME } from "../server/procedures.ts";

let dir: string;

afterEach(() => rmSync(dir, { recursive: true, force: true }));

// The example's lines are written again on every start, so only the other lines keep their rows.
const NOT_EXAMPLE = `version_id NOT IN (SELECT v.id FROM procedure_versions v JOIN procedures p ON p.id = v.procedure_id
  WHERE p.name_en = ?)`;

// The tables as the first release created them, before Telugu was allowed.
function writeVersionOneDb(path: string) {
  const db = new Database(path);
  db.exec(`
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY, patient_token TEXT UNIQUE NOT NULL, summary_token TEXT UNIQUE NOT NULL,
      patient_name TEXT NOT NULL, language TEXT NOT NULL CHECK (language IN ('hi','en')),
      procedure_id TEXT NOT NULL DEFAULT 'gallbladder', path TEXT NOT NULL DEFAULT 'self',
      record_ok INTEGER, recording_stopped_at TEXT, is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
    CREATE TABLE answers (
      id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      part_id TEXT NOT NULL, try_no INTEGER NOT NULL, source TEXT NOT NULL, transcript TEXT NOT NULL,
      check_kind TEXT NOT NULL, covered TEXT NOT NULL, missed TEXT NOT NULL, clip_file TEXT,
      created_at TEXT NOT NULL);
    CREATE TABLE questions (
      id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      part_id TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE usage (day TEXT PRIMARY KEY, sarvam_calls INTEGER NOT NULL DEFAULT 0,
      sessions INTEGER NOT NULL DEFAULT 0);
    INSERT INTO sessions (id, patient_token, summary_token, patient_name, language, created_at, expires_at)
      VALUES ('HSP-OLD', 'p', 's', 'Ramesh', 'hi', '2026-11-27T00:00:00Z', '2999-01-01T00:00:00Z');
    INSERT INTO answers (session_id, part_id, try_no, source, transcript, check_kind, covered, missed, created_at)
      VALUES ('HSP-OLD', 'risks', 1, 'typed', 'bleeding', 'basic', '[]', '[]', '2026-11-27T00:00:00Z');
    PRAGMA user_version = 1;`);
  db.close();
}

describe("openDb migration for who sent a line to the doctor", () => {
  it("keeps every script line and its hold, with no sender yet", () => {
    dir = mkdtempSync(join(tmpdir(), "hsp-migrate-"));
    openDb(dir).close();
    const old = new Database(join(dir, "hsp.db"));
    old.exec(`
      UPDATE procedure_lines SET with_doctor = 1 WHERE id = (SELECT min(id) FROM procedure_lines);
      ALTER TABLE procedure_lines DROP COLUMN doctor_sent_by;
      ALTER TABLE procedure_lines DROP COLUMN doctor_sent_at;
      ALTER TABLE procedures DROP COLUMN surgeon_id;
      ALTER TABLE staff DROP COLUMN department;
      DROP TRIGGER sessions_keep_closed;
      ALTER TABLE sessions DROP COLUMN declined_at;
      ALTER TABLE sessions DROP COLUMN demo_code;
      CREATE TRIGGER sessions_keep_closed BEFORE DELETE ON sessions
        WHEN OLD.closed_at IS NOT NULL AND OLD.is_demo = 0
        BEGIN SELECT RAISE(ABORT, 'a closed session is kept'); END;
      PRAGMA user_version = 15;`);
    const lines = old
      .prepare(`SELECT * FROM procedure_lines WHERE ${NOT_EXAMPLE} ORDER BY id`)
      .all(EXAMPLE_NAME);
    old.close();
    const db = openDb(dir);
    try {
      expect(db.pragma("user_version", { simple: true })).toBe(18);
      expect(
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM sessions WHERE declined_at IS NOT NULL",
          )
          .get(),
      ).toEqual({ n: 0 });
      expect(
        db
          .prepare(
            `SELECT * FROM procedure_lines WHERE doctor_sent_by IS NULL AND doctor_sent_at IS NULL AND ${NOT_EXAMPLE}
             ORDER BY id`,
          )
          .all(EXAMPLE_NAME),
      ).toEqual(
        lines.map((line) => ({
          ...(line as object),
          doctor_sent_by: null,
          doctor_sent_at: null,
        })),
      );
      expect(
        db
          .prepare(
            "SELECT count(*) AS n FROM procedure_lines WHERE with_doctor = 1",
          )
          .get(),
      ).toEqual({ n: 1 });
    } finally {
      db.close();
    }
  });
});

describe("openDb migrations to Telugu and the voice choice", () => {
  it("keeps old sessions and their answers, accepts te, and gives old sessions Ishita", () => {
    dir = mkdtempSync(join(tmpdir(), "hsp-migrate-"));
    writeVersionOneDb(join(dir, "hsp.db"));
    const db = openDb(dir);
    try {
      expect(db.prepare("SELECT language, voice FROM sessions").all()).toEqual([
        { language: "hi", voice: "ishita" },
      ]);
      expect(() =>
        db.prepare("UPDATE sessions SET voice = 'shubh'").run(),
      ).toThrow(/CHECK/);
      expect(db.prepare("SELECT count(*) AS n FROM answers").get()).toEqual({
        n: 1,
      });
      const row = createSession(db, {
        patientName: "Ramesh",
        language: "te",
        ttlDays: 7,
        dailyCap: 100,
      });
      expect(row?.language).toBe("te");
      expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
      db.prepare("DELETE FROM sessions WHERE id = 'HSP-OLD'").run();
      expect(db.prepare("SELECT count(*) AS n FROM answers").get()).toEqual({
        n: 0,
      });
    } finally {
      db.close();
    }
  });
});
