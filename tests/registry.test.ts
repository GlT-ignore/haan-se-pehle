import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession, openDb, sessionById } from "../server/db.ts";
import { newSession } from "./counselor-helpers.ts";
import {
  liveVersion,
  liveVersions,
  loadVersion,
  seedProcedures,
} from "../server/procedures.ts";
import { sha256Hex } from "../server/record.ts";
import { apiRoutes } from "../server/routes.ts";
import { surgeonRoutes } from "../server/surgeon.ts";
import { ProcedureSchema, RecordViewSchema } from "../shared/schema.ts";

const FILE = new URL("../content/gallbladder.json", import.meta.url);
const gallbladder = ProcedureSchema.parse(
  JSON.parse(readFileSync(FILE, "utf8")),
);

let dir: string;
let db: Database.Database;
let app: Hono;

beforeEach(() => {
  vi.stubEnv("SARVAM_API_KEY", undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-registry-"));
  db = openDb(dir);
  app = new Hono();
  app.route(
    "/api",
    surgeonRoutes(db, {
      dailySarvamCalls: 1000,
      demoSessionCalls: 20,
      demoDailyCalls: 100,
      hospitalName: "City Hospital",
    }),
  );
  app.route(
    "/api",
    apiRoutes(db, {
      ttlDays: 7,
      dailySessionCap: 100,
      dailySarvamCalls: 1000,
      demoSessionCalls: 20,
      demoDailyCalls: 100,
    }),
  );
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function post(path: string, body: unknown) {
  return app.request(`/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

// A review version with its own title, so a test can tell which version a screen read.
function addVersion(language: "hi" | "te" | "en", titleEn: string): number {
  const content = {
    ...gallbladder,
    title: { ...gallbladder.title, en: titleEn },
  };
  return Number(
    db
      .prepare(
        `INSERT INTO procedure_versions (procedure_id, language, version, master_version, content, status, created_at)
         VALUES ((SELECT id FROM procedures WHERE slug = 'gallbladder'), ?, 2, 2, ?, 'review', ?)`,
      )
      .run(language, JSON.stringify(content), new Date().toISOString())
      .lastInsertRowid,
  );
}

describe("procedure registry", () => {
  it("seeds gallbladder v1 as live in hi, te and en from the content file, once", () => {
    seedProcedures(db);
    db.close();
    db = openDb(dir);
    const live = liveVersions(db);
    expect(live.map((v) => [v.slug, v.language, v.version, v.status])).toEqual([
      ["gallbladder", "en", 1, "live"],
      ["gallbladder", "hi", 1, "live"],
      ["gallbladder", "te", 1, "live"],
    ]);
    for (const v of live) {
      expect(v.nameEn).toBe("Laparoscopic gallbladder removal");
      expect(v.masterVersion).toBe(1);
      expect(v.content).toEqual(gallbladder);
    }
    expect(
      db
        .prepare(
          "SELECT DISTINCT source_sha256 FROM procedure_versions WHERE procedure_id = (SELECT id FROM procedures WHERE slug = 'gallbladder')",
        )
        .all(),
    ).toEqual([{ source_sha256: sha256Hex(readFileSync(FILE, "utf8")) }]);
  });

  it("allows one live version per procedure and language", () => {
    const id = addVersion("hi", "Second");
    expect(() =>
      db
        .prepare("UPDATE procedure_versions SET status = 'live' WHERE id = ?")
        .run(id),
    ).toThrow(/UNIQUE/);
  });

  it("records the live version of the session language on a new session", () => {
    const row = createSession(db, {
      patientName: "Ramesh Kumar",
      language: "te",
      ttlDays: 7,
      dailyCap: 100,
    });
    expect(row?.procedure_version_id).toBe(
      liveVersion(db, "gallbladder", "te")?.id,
    );
    expect(row?.procedure_id).toBe("gallbladder");
  });

  it("refuses a version in another language than the session", () => {
    const hi = liveVersion(db, "gallbladder", "hi")?.id;
    expect(() =>
      createSession(db, {
        patientName: "Ramesh Kumar",
        language: "en",
        ttlDays: 7,
        dailyCap: 100,
        procedureVersionId: hi,
      }),
    ).toThrow(/No live procedure version/);
  });

  it("serves the patient and the surgeon the session's own version", async () => {
    const created = newSession(db, {
      patientName: "Ramesh Kumar",
      language: "hi",
    });
    const view = await (
      await app.request(`/api/s/${created.patientToken}`)
    ).json();
    expect(view.procedure).toEqual(gallbladder);

    const other = addVersion("hi", "Gallbladder, version 2");
    db.prepare("UPDATE sessions SET procedure_version_id = ? WHERE id = ?").run(
      other,
      created.id,
    );
    const again = await (
      await app.request(`/api/s/${created.patientToken}`)
    ).json();
    expect(again.procedure.title.en).toBe("Gallbladder, version 2");
    expect(loadVersion(db, other)?.status).toBe("review");
    const record = RecordViewSchema.parse(
      await (await app.request(`/api/record/${created.summaryToken}`)).json(),
    );
    expect(record.parts.map((p) => p.id)).toEqual([
      "about",
      "risks",
      "recovery",
    ]);
  });

  it("moves the session to the live version of the language the patient picks", async () => {
    const created = newSession(db, {
      patientName: "Ramesh Kumar",
      language: "hi",
    });
    await post(`s/${created.patientToken}/start`, {
      language: "en",
      voice: "ishita",
    });
    expect(sessionById(db, created.id)?.procedure_version_id).toBe(
      liveVersion(db, "gallbladder", "en")?.id,
    );
  });

  it("refuses a language with no live version and keeps the session as it was", async () => {
    const created = newSession(db, {
      patientName: "Ramesh Kumar",
      language: "hi",
    });
    db.prepare(
      "UPDATE procedure_versions SET status = 'retired' WHERE language = 'te'",
    ).run();
    const res = await post(`s/${created.patientToken}/start`, {
      language: "te",
      voice: "ishita",
    });
    expect(res.status).toBe(409);
    expect(sessionById(db, created.id)).toMatchObject({
      language: "hi",
      procedure_version_id: liveVersion(db, "gallbladder", "hi")?.id,
    });
  });
});

// The tables as the build before this one left them (user_version 5), with a session, an answer and its clip.
function writeVersionFiveDb(path: string) {
  const old = new Database(path);
  old.exec(`
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY, patient_token TEXT UNIQUE NOT NULL, summary_token TEXT UNIQUE NOT NULL,
      patient_name TEXT NOT NULL, language TEXT NOT NULL CHECK (language IN ('hi','en','te')),
      procedure_id TEXT NOT NULL DEFAULT 'gallbladder', path TEXT NOT NULL DEFAULT 'self',
      record_ok INTEGER, recording_stopped_at TEXT, is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
      voice TEXT NOT NULL DEFAULT 'ishita' CHECK (voice IN ('ishita','ashutosh')),
      speech_calls INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE answers (
      id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      part_id TEXT NOT NULL, try_no INTEGER NOT NULL, source TEXT NOT NULL, transcript TEXT NOT NULL,
      check_kind TEXT NOT NULL, covered TEXT NOT NULL, missed TEXT NOT NULL, clip_file TEXT,
      created_at TEXT NOT NULL, heard_right INTEGER, questions TEXT NOT NULL DEFAULT '[]');
    CREATE TABLE questions (
      id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      part_id TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL,
      answer_id INTEGER REFERENCES answers(id) ON DELETE CASCADE);
    CREATE TABLE usage (day TEXT PRIMARY KEY, sarvam_calls INTEGER NOT NULL DEFAULT 0,
      sessions INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE audio (
      answer_id INTEGER NOT NULL REFERENCES answers(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('patient','readback')), mime TEXT NOT NULL, data BLOB NOT NULL,
      PRIMARY KEY (answer_id, kind));
    INSERT INTO sessions (id, patient_token, summary_token, patient_name, language, record_ok, created_at, expires_at, voice)
      VALUES ('HSP-OLD', 'p', 's', 'Ramesh', 'te', 1, '2026-11-27T00:00:00Z', '2999-01-01T00:00:00Z', 'ashutosh');
    INSERT INTO answers (id, session_id, part_id, try_no, source, transcript, check_kind, covered, missed, created_at, heard_right)
      VALUES (7, 'HSP-OLD', 'risks', 1, 'voice', 'bleeding', 'keyword', '["bleeding"]', '[]', '2026-11-27T00:01:00Z', 1);
    INSERT INTO audio (answer_id, kind, mime, data) VALUES (7, 'patient', 'audio/webm', X'636C6970');
    INSERT INTO audio (answer_id, kind, mime, data) VALUES (7, 'readback', 'audio/mpeg', X'7262');
    PRAGMA user_version = 5;`);
  old.close();
}

describe("migrating a database from the last build", () => {
  it("keeps the session, its answer and clip, hashes the clip, drops the read-back and points at the registry", async () => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), "hsp-registry-"));
    writeVersionFiveDb(join(dir, "hsp.db"));
    db = openDb(dir);
    app = new Hono();
    app.route(
      "/api",
      surgeonRoutes(db, {
        dailySarvamCalls: 1,
        demoSessionCalls: 20,
        demoDailyCalls: 100,
        hospitalName: "City Hospital",
      }),
    );
    app.route(
      "/api",
      apiRoutes(db, {
        ttlDays: 7,
        dailySessionCap: 100,
        dailySarvamCalls: 1,
        demoSessionCalls: 20,
        demoDailyCalls: 100,
      }),
    );
    expect(sessionById(db, "HSP-OLD")).toMatchObject({
      language: "te",
      voice: "ashutosh",
      consent_path: "self",
      record_ok: 1,
      procedure_version_id: liveVersion(db, "gallbladder", "te")?.id,
      closed_at: undefined,
    });
    expect(
      db
        .prepare("SELECT session_id, answer_id, kind, mime, sha256 FROM audio")
        .all(),
    ).toEqual([
      {
        session_id: "HSP-OLD",
        answer_id: 7,
        kind: "patient",
        mime: "audio/webm",
        sha256: sha256Hex(Buffer.from("clip")),
      },
    ]);
    const record = RecordViewSchema.parse(
      await (await app.request("/api/record/s")).json(),
    );
    expect(record.transcript.filter((e) => e.kind === "patient")).toEqual([
      expect.objectContaining({
        text: "bleeding",
        takenBack: false,
        clip: expect.stringMatching(/^\/api\/record\/s\/clips\/\d+$/),
      }),
    ]);
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
  });
});
