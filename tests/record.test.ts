import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSession,
  findBySummaryToken,
  findPatientLink,
  openDb,
  purgeExpired,
  saveAudio,
} from "../server/db.ts";
import { newSession as deskSession } from "./counselor-helpers.ts";
import {
  appendEvent,
  canonicalJson,
  eventHash,
  GENESIS_HASH,
  sessionEvents,
  sha256Hex,
  type EventRow,
} from "../server/record.ts";
import { apiRoutes } from "../server/routes.ts";

let dir: string;
let db: Database.Database;
let app: Hono;

beforeEach(() => {
  vi.stubEnv("SARVAM_API_KEY", undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-record-"));
  db = openDb(dir);
  app = new Hono();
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
  vi.useRealTimers();
});

function newSession(isDemo = false) {
  const row = createSession(db, {
    patientName: "Ramesh Kumar",
    language: "hi",
    ttlDays: 7,
    dailyCap: 100,
    isDemo,
  });
  if (!row) throw new Error("No session");
  return row;
}

function post(path: string, body: unknown) {
  return app.request(`/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function chainHolds(events: EventRow[]): boolean {
  let prev = GENESIS_HASH;
  return events.every((e, index) => {
    const ok =
      e.seq === index + 1 &&
      e.prev_hash === prev &&
      e.payload_hash === sha256Hex(e.payload) &&
      e.hash === eventHash(e.prev_hash, e.type, e.payload_hash, e.at);
    prev = e.hash;
    return ok;
  });
}

describe("canonicalJson", () => {
  it("sorts keys at every depth and drops undefined values", () => {
    expect(
      canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: undefined } }),
    ).toBe('{"a":{"d":[3,{"y":2,"z":1}]},"b":1}');
    expect(canonicalJson({ a: "हाँ" })).toBe(canonicalJson({ a: "हाँ" }));
  });

  it("refuses a number JSON cannot hold", () => {
    expect(() => canonicalJson({ n: Number.NaN })).toThrow(/non-finite/);
  });
});

describe("appendEvent", () => {
  it("starts each session at the genesis hash and links every event to the one before", () => {
    const session = newSession();
    appendEvent(db, session.id, "recording.chosen", { recordOk: true });
    appendEvent(db, session.id, "answer.taken_back", { answerId: 1 });
    const other = newSession();
    const events = sessionEvents(db, session.id);
    expect(events.map((e) => [e.seq, e.type])).toEqual([
      [1, "session.created"],
      [2, "recording.chosen"],
      [3, "answer.taken_back"],
    ]);
    expect(events[0].prev_hash).toBe(GENESIS_HASH);
    expect(events[1].payload).toBe('{"recordOk":true}');
    expect(chainHolds(events)).toBe(true);
    expect(sessionEvents(db, other.id).map((e) => e.seq)).toEqual([1]);
  });

  it("keeps seq unique per session", () => {
    const session = newSession();
    expect(() =>
      db
        .prepare(
          "INSERT INTO events (session_id, seq, type, payload, payload_hash, prev_hash, hash, at) VALUES (?, 1, 'x', '{}', '', '', '', '')",
        )
        .run(session.id),
    ).toThrow(/UNIQUE/);
  });
});

describe("events are append-only", () => {
  it("aborts an update or a delete of an event while its session exists", () => {
    const { id } = newSession();
    expect(() =>
      db
        .prepare("UPDATE events SET payload = '{}' WHERE session_id = ?")
        .run(id),
    ).toThrow(/append-only/);
    expect(() =>
      db.prepare("DELETE FROM events WHERE session_id = ?").run(id),
    ).toThrow(/append-only/);
    expect(sessionEvents(db, id)).toHaveLength(1);
  });

  it("lets a demo session's payload change, and the chain then shows it", () => {
    const { id } = newSession(true);
    db.prepare(
      "UPDATE events SET payload = replace(payload, 'Ramesh', 'Rakesh') WHERE session_id = ?",
    ).run(id);
    expect(chainHolds(sessionEvents(db, id))).toBe(false);
  });

  it("lets the purge of an open session take its events with it", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { id } = newSession();
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    purgeExpired(db);
    expect(sessionEvents(db, id)).toEqual([]);
  });
});

describe("closed sessions are kept", () => {
  function close(id: string) {
    db.prepare(
      "UPDATE sessions SET closed_at = ?, closed_by = (SELECT id FROM staff LIMIT 1) WHERE id = ?",
    ).run(new Date().toISOString(), id);
  }

  beforeEach(() => {
    db.prepare(
      "INSERT INTO staff (name, role, title, pin_hash) VALUES ('Dr. Mehta', 'surgeon', 'Surgeon', 'x')",
    ).run();
  });

  it("never purges a closed session, its rows or its summary link", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const closed = newSession();
    const open = newSession();
    close(closed.id);
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    purgeExpired(db);
    const ids = db.prepare("SELECT id FROM sessions").all();
    expect(ids).toEqual([{ id: closed.id }]);
    expect(sessionEvents(db, closed.id)).toHaveLength(1);
    expect(findBySummaryToken(db, closed.summary_token)?.id).toBe(closed.id);
    expect(findBySummaryToken(db, open.summary_token)).toBeUndefined();
  });

  it("keeps a declined session at expiry, like a closed one", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const declined = newSession();
    db.prepare("UPDATE sessions SET declined_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      declined.id,
    );
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    purgeExpired(db);
    expect(db.prepare("SELECT id FROM sessions").all()).toEqual([
      { id: declined.id },
    ]);
  });

  it("keeps a declined session's record and patient link readable after its link expires", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const declined = newSession();
    db.prepare("UPDATE sessions SET declined_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      declined.id,
    );
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    purgeExpired(db);
    expect(findBySummaryToken(db, declined.summary_token)?.id).toBe(
      declined.id,
    );
    expect(findPatientLink(db, declined.patient_token)?.id).toBe(declined.id);
  });

  it("purges a closed demo session at expiry with every row, and keeps a closed real one", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const demo = newSession(true);
    const real = newSession();
    for (const { id } of [demo, real]) {
      appendEvent(db, id, "recording.stopped", { source: "tap" });
      db.prepare(
        "INSERT INTO signatures (session_id, signer, signer_name, image, sha256, at) VALUES (?, 'patient', 'Ramesh Kumar', 'data:image/png;base64,AA==', 'x', ?)",
      ).run(id, new Date().toISOString());
      db.prepare(
        "INSERT INTO recheck (session_id, part_id, point_id, kind, by_staff_id, at) VALUES (?, 'risks', 'bleeding', 'discussed', (SELECT id FROM staff LIMIT 1), ?)",
      ).run(id, new Date().toISOString());
      close(id);
    }
    purgeExpired(db);
    expect(db.prepare("SELECT id FROM sessions").all()).toHaveLength(2);

    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    purgeExpired(db);
    expect(db.prepare("SELECT id FROM sessions").all()).toEqual([
      { id: real.id },
    ]);
    for (const table of ["events", "signatures", "recheck"])
      expect(
        db
          .prepare(`SELECT DISTINCT session_id FROM ${table}`)
          .all()
          .map((row) => (row as { session_id: string }).session_id),
      ).toEqual([real.id]);
    expect(findBySummaryToken(db, demo.summary_token)).toBeUndefined();
    expect(findBySummaryToken(db, real.summary_token)?.id).toBe(real.id);
  });

  it("refuses to delete a closed session or open it again", () => {
    const { id } = newSession();
    close(id);
    expect(() =>
      db.prepare("DELETE FROM sessions WHERE id = ?").run(id),
    ).toThrow(/closed session is kept/);
    expect(() =>
      db.prepare("UPDATE sessions SET closed_at = NULL WHERE id = ?").run(id),
    ).toThrow(/stays closed/);
  });
});

describe("the patient routes write the record", () => {
  it("writes created, started, recording, answer and taken-back events in order", async () => {
    const created = deskSession(db, {
      patientName: "Ramesh Kumar",
      language: "hi",
    });
    const token = created.patientToken;
    expect(
      (await post(`s/${token}/start`, { language: "te", voice: "ashutosh" }))
        .status,
    ).toBe(204);
    expect((await post(`s/${token}/consent`, { recordOk: false })).status).toBe(
      204,
    );
    const heard = await (
      await post(`s/${token}/answers/risks`, {
        text: "bleeding ho sakta hai",
        source: "typed",
      })
    ).json();
    await post(`s/${token}/answers/${heard.id}/undo`, {});
    const events = sessionEvents(db, created.id);
    expect(events.map((e) => e.type)).toEqual([
      "session.created",
      "session.started",
      "recording.chosen",
      "answer.saved",
      "answer.taken_back",
    ]);
    const payloads = events.map((e) => JSON.parse(e.payload));
    expect(payloads[0]).toMatchObject({
      patientName: "Ramesh Kumar",
      language: "hi",
      demo: false,
    });
    expect(payloads[1]).toMatchObject({ language: "te", voice: "ashutosh" });
    expect(payloads[2]).toEqual({ recordOk: false, source: "tap" });
    expect(payloads[3]).toMatchObject({
      answerId: heard.id,
      partId: "risks",
      source: "typed",
      transcript: "bleeding ho sakta hai",
      covered: ["bleeding"],
    });
    expect(payloads[3]).not.toHaveProperty("clipSha256");
    expect(payloads[4]).toEqual({ answerId: heard.id, partId: "risks" });
    expect(chainHolds(events)).toBe(true);
  });

  it("writes the words heard for a spoken recording choice", async () => {
    const created = deskSession(db, { patientName: "Ramesh Kumar" });
    await post(`s/${created.patientToken}/consent`, {
      text: "haan theek hai",
      source: "browser",
    });
    const last = sessionEvents(db, created.id).at(-1);
    expect(JSON.parse(last?.payload ?? "{}")).toEqual({
      recordOk: true,
      source: "browser",
      words: "haan theek hai",
    });
  });

  it("writes no event for an answer it refuses", async () => {
    const created = deskSession(db, { patientName: "Ramesh Kumar" });
    await post(`s/${created.patientToken}/answers/risks`, {
      text: "bleeding",
      source: "typed",
    });
    expect(sessionEvents(db, created.id)).toHaveLength(1);
  });
});

describe("clips", () => {
  it("saves the sha256 of a clip as it arrives", () => {
    const { id } = newSession();
    const data = Buffer.from("a recorded answer");
    const saved = saveAudio(db, {
      sessionId: id,
      kind: "identity",
      mime: "audio/webm",
      data,
    });
    expect(saved.sha256).toBe(sha256Hex(data));
    expect(
      db.prepare("SELECT sha256 FROM audio WHERE id = ?").get(saved.id),
    ).toEqual({ sha256: sha256Hex(data) });
  });

  it("no longer takes a read-back clip", () => {
    const { id } = newSession();
    expect(() =>
      saveAudio(db, {
        sessionId: id,
        kind: "readback" as "patient",
        mime: "audio/mpeg",
        data: Buffer.from("x"),
      }),
    ).toThrow(/CHECK/);
  });
});
