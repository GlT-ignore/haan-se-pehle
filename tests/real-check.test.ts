import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSession,
  openDb,
  type SarvamCaps,
  sessionById,
  spendSarvamCall,
} from "../server/db.ts";
import { verifyChain } from "../server/record.ts";
import { apiRoutes } from "../server/routes.ts";

let dir: string;
let db: Database.Database;
let app: Hono;
const fetchMock = vi.fn<typeof fetch>();

const CAPS: SarvamCaps = {
  dailySarvamCalls: 1000,
  demoSessionCalls: 20,
  demoDailyCalls: 100,
};

function mount(caps: Partial<SarvamCaps> = {}): Hono {
  const root = new Hono();
  root.route(
    "/api",
    apiRoutes(db, { ttlDays: 7, dailySessionCap: 100, ...CAPS, ...caps }),
  );
  return root;
}

beforeEach(() => {
  vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
  vi.spyOn(console, "error").mockImplementation(() => {});
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    if (path === "/speech-to-text")
      return Response.json({ transcript: "khoon beh sakta hai" });
    return path === "/translate"
      ? Response.json({ translated_text: "There can be bleeding." })
      : Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  covered: [{ id: "bleeding", quote: "khoon beh sakta hai" }],
                }),
              },
            },
          ],
        });
  });
  vi.stubGlobal("fetch", fetchMock);
  dir = mkdtempSync(join(tmpdir(), "hsp-real-check-"));
  db = openDb(dir);
  app = mount();
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function session(isDemo = true): string {
  const row = createSession(db, {
    patientName: "Ramesh",
    language: "hi",
    ttlDays: 7,
    dailyCap: 100,
    isDemo,
  });
  if (!row) throw new Error("no session");
  return row.patient_token;
}

function post(path: string, body: unknown = {}) {
  return app.request(`/api/s/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function realCheckOf(token: string): Promise<unknown> {
  return (await (await app.request(`/api/s/${token}`)).json()).session
    .realCheck;
}

async function answer(token: string) {
  await post(`${token}/consent`, { recordOk: false });
  const res = await post(`${token}/answers/risks`, {
    text: "khoon beh sakta hai",
    source: "typed",
  });
  expect(res.status).toBe(200);
  const saved = db
    .prepare("SELECT check_kind FROM answers ORDER BY id DESC")
    .get() as { check_kind: string };
  return saved.check_kind;
}

describe("the real check on a demo session", () => {
  it("starts off on a demo session, and is not offered on a real one", async () => {
    expect(await realCheckOf(session())).toBe("off");
    expect(await realCheckOf(session(false))).toBeUndefined();
  });

  it("turns on for an open demo session, and its answers then go to the model", async () => {
    const token = session();
    expect((await post(`${token}/real-check`)).status).toBe(204);
    expect(await realCheckOf(token)).toBe("on");
    expect(await answer(token)).toBe("sarvam");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("leaves a demo session that never asked on the keyword check, with no call", async () => {
    expect(await answer(session())).toBe("keyword");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a real session and a closed demo session with 409", async () => {
    expect((await post(`${session(false)}/real-check`)).status).toBe(409);
    const closed = session();
    db.prepare("UPDATE sessions SET closed_at = ? WHERE patient_token = ?").run(
      new Date().toISOString(),
      closed,
    );
    const res = await post(`${closed}/real-check`);
    expect(res.status).toBe(409);
    expect(await realCheckOf(closed)).toBe("off");
  });

  it("answers 404 for an unknown link", async () => {
    expect((await post("nope/real-check")).status).toBe(404);
  });

  it("answers 503 keyless with no key, and stays off", async () => {
    vi.stubEnv("SARVAM_API_KEY", "");
    const token = session();
    const res = await post(`${token}/real-check`);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ keyless: true });
    expect(await realCheckOf(token)).toBe("unavailable");
  });

  it("answers 503 keyless once today's calls are used up", async () => {
    app = mount({ dailySarvamCalls: 1 });
    const token = session();
    expect((await post(`${token}/real-check`)).status).toBe(204);
    expect(await answer(token)).toBe("sarvam");
    const later = session();
    const res = await post(`${later}/real-check`);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ keyless: true });
  });

  it("falls back to the keyword check when the day's calls run out mid-session", async () => {
    app = mount({ dailySarvamCalls: 1 });
    const token = session();
    await post(`${token}/real-check`);
    expect(await answer(token)).toBe("sarvam");
    const res = await post(`${token}/answers/risks`, {
      text: "infection ho sakta hai",
      source: "typed",
    });
    expect((await res.json()).covered).toEqual(["bleeding", "infection"]);
    const last = db
      .prepare("SELECT check_kind FROM answers ORDER BY id DESC")
      .get() as { check_kind: string };
    expect(last.check_kind).toBe("keyword");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("records from which answer the real check ran, once, and the chain still verifies", async () => {
    const token = session();
    expect(await answer(token)).toBe("keyword");
    await post(`${token}/real-check`);
    await post(`${token}/real-check`);
    const id = idOf(token);
    const turnedOn = db
      .prepare(
        "SELECT payload FROM events WHERE session_id = ? AND type = 'real_check.on'",
      )
      .all(id) as { payload: string }[];
    expect(turnedOn.map((e) => JSON.parse(e.payload))).toEqual([
      { answersBefore: 1 },
    ]);
    expect(verifyChain(db, id).steps.some((s) => s.changed)).toBe(false);
  });
});

function idOf(token: string): string {
  const row = db
    .prepare("SELECT id FROM sessions WHERE patient_token = ?")
    .get(token) as { id: string };
  return row.id;
}

function usedToday(): { sarvam_calls: number; demo_calls: number } {
  return db.prepare("SELECT sarvam_calls, demo_calls FROM usage").get() as {
    sarvam_calls: number;
    demo_calls: number;
  };
}

describe("the demo limits", () => {
  async function turnedOn(): Promise<string> {
    const token = session();
    expect((await post(`${token}/real-check`)).status).toBe(204);
    await post(`${token}/consent`, { recordOk: false });
    return token;
  }

  function say(token: string, text = "khoon beh sakta hai") {
    return post(`${token}/answers/risks`, { text, source: "typed" });
  }

  it("gives one demo session at most its own share, then says the limit is used up", async () => {
    const token = await turnedOn();
    db.prepare("UPDATE sessions SET real_check_calls = ? WHERE id = ?").run(
      CAPS.demoSessionCalls - 1,
      idOf(token),
    );
    // The check takes the last call, so the translate in parallel finds none and the English line is left out.
    const last = await (await say(token)).json();
    expect(last.realCheck).toBe("used_up");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const after = await (await say(token, "infection ho sakta hai")).json();
    expect(after.covered).toEqual(["bleeding", "infection"]);
    expect(after.realCheck).toBe("used_up");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sessionById(db, idOf(token))?.real_check_calls).toBe(
      CAPS.demoSessionCalls,
    );
    expect(await realCheckOf(token)).toBe("used_up");
  });

  it("stops every demo at the demo share of the day, and leaves real sessions their calls", async () => {
    const token = await turnedOn();
    db.prepare("UPDATE usage SET sarvam_calls = ?, demo_calls = ?").run(
      CAPS.demoDailyCalls,
      CAPS.demoDailyCalls,
    );
    expect((await (await say(token)).json()).realCheck).toBe("used_up");
    expect(fetchMock).not.toHaveBeenCalled();
    const later = session();
    expect((await post(`${later}/real-check`)).status).toBe(503);
    expect(await realCheckOf(later)).toBe("unavailable");
    expect(await answer(session(false))).toBe("sarvam");
    expect(usedToday()).toEqual({
      sarvam_calls: CAPS.demoDailyCalls + 2,
      demo_calls: CAPS.demoDailyCalls,
    });
  });

  it("never spends past a demo limit, however many calls come at once", async () => {
    const token = await turnedOn();
    const row = sessionById(db, idOf(token));
    if (!row) throw new Error("no session");
    const spent = await Promise.all(
      Array.from({ length: CAPS.demoSessionCalls + 10 }, async () =>
        spendSarvamCall(db, CAPS, row),
      ),
    );
    expect(spent.filter(Boolean)).toHaveLength(CAPS.demoSessionCalls);
    expect(usedToday()).toEqual({
      sarvam_calls: CAPS.demoSessionCalls,
      demo_calls: CAPS.demoSessionCalls,
    });
  });

  it("listens with Sarvam on a demo that never turned the real check on, inside the demo limits, and checks by key words", async () => {
    fetchMock.mockImplementation(async (url) =>
      new URL(String(url)).pathname === "/speech-to-text"
        ? Response.json({ transcript: "khoon beh sakta hai" })
        : Response.json({}),
    );
    const token = session();
    await post(`${token}/consent`, { recordOk: false });
    const res = await app.request(`/api/s/${token}/answers/risks`, {
      method: "POST",
      headers: { "content-type": "audio/webm" },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).covered).toEqual(["bleeding"]);
    expect(
      fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname),
    ).toEqual(["/speech-to-text"]);
    expect(sessionById(db, idOf(token))?.real_check_calls).toBe(1);
    expect(usedToday()).toEqual({ sarvam_calls: 1, demo_calls: 1 });
  });

  it("spends nothing on the check for a demo session that never turned the real check on", () => {
    const row = sessionById(db, idOf(session()));
    if (!row) throw new Error("no session");
    expect(spendSarvamCall(db, CAPS, row)).toBe(false);
  });

  describe("raised on the server", () => {
    function listen(token: string) {
      return app.request(`/api/s/${token}/answers/risks`, {
        method: "POST",
        headers: { "content-type": "audio/webm" },
        body: new Uint8Array([1, 2, 3]),
      });
    }

    async function listening(): Promise<string> {
      const token = session();
      await post(`${token}/consent`, { recordOk: false });
      return token;
    }

    beforeEach(() => {
      app = mount({ demoSessionCalls: 25, demoDailyCalls: 150 });
    });

    it("lets a demo session listen up to its configured share, then stops", async () => {
      const token = await listening();
      db.prepare("UPDATE sessions SET real_check_calls = ? WHERE id = ?").run(
        23,
        idOf(token),
      );
      expect((await listen(token)).status).toBe(200);
      expect((await listen(token)).status).toBe(200);
      const stopped = await listen(token);
      expect(stopped.status).toBe(503);
      expect((await stopped.json()).keyless).toBe(true);
      expect(sessionById(db, idOf(token))?.real_check_calls).toBe(25);
    });

    it("stops every demo at the configured share of the day, and leaves real sessions their calls", async () => {
      const first = await listening();
      expect((await listen(first)).status).toBe(200);
      db.prepare("UPDATE usage SET sarvam_calls = ?, demo_calls = ?").run(
        149,
        149,
      );
      expect((await listen(first)).status).toBe(200);
      expect((await listen(await listening())).status).toBe(503);
      expect(await answer(session(false))).toBe("sarvam");
      expect(usedToday()).toEqual({ sarvam_calls: 152, demo_calls: 150 });
    });
  });
});

describe("the model must agree when it runs", () => {
  it("leaves a point the key words state To discuss when the model does not confirm it", async () => {
    const token = session(false);
    await post(`${token}/consent`, { recordOk: false });
    const res = await post(`${token}/answers/risks`, {
      text: "khoon beh sakta hai aur infection ho sakta hai",
      source: "typed",
    });
    expect(res.status).toBe(200);
    const saved = db
      .prepare("SELECT check_kind, covered FROM answers ORDER BY id DESC")
      .get() as { check_kind: string; covered: string };
    expect(saved.check_kind).toBe("sarvam");
    expect(JSON.parse(saved.covered)).toEqual(["bleeding"]);
  });

  it("still counts the key words when the model fails", async () => {
    fetchMock.mockImplementation(
      async () => new Response("down", { status: 500 }),
    );
    const token = session(false);
    await post(`${token}/consent`, { recordOk: false });
    await post(`${token}/answers/risks`, {
      text: "khoon beh sakta hai aur infection ho sakta hai",
      source: "typed",
    });
    const saved = db
      .prepare("SELECT check_kind, covered FROM answers ORDER BY id DESC")
      .get() as { check_kind: string; covered: string };
    expect(saved.check_kind).toBe("keyword");
    expect(JSON.parse(saved.covered)).toEqual(["bleeding", "infection"]);
  });
});
