import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession, openDb } from "../server/db.ts";
import { apiRoutes } from "../server/routes.ts";

let dir: string;
let db: Database.Database;
let app: Hono;
const fetchMock = vi.fn<typeof fetch>();

function mount(dailySarvamCalls = 1000): Hono {
  const root = new Hono();
  root.route(
    "/api",
    apiRoutes(db, { ttlDays: 7, dailySessionCap: 100, dailySarvamCalls }),
  );
  return root;
}

beforeEach(() => {
  vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
  vi.spyOn(console, "error").mockImplementation(() => {});
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url) =>
    new URL(String(url)).pathname === "/translate"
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
        }),
  );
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
    expect(await realCheckOf(session())).toBe(false);
    expect(await realCheckOf(session(false))).toBeUndefined();
  });

  it("turns on for an open demo session, and its answers then go to the model", async () => {
    const token = session();
    expect((await post(`${token}/real-check`)).status).toBe(204);
    expect(await realCheckOf(token)).toBe(true);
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
    expect(await realCheckOf(closed)).toBe(false);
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
    expect(await realCheckOf(token)).toBe(false);
  });

  it("answers 503 keyless once today's calls are used up", async () => {
    app = mount(1);
    const token = session();
    expect((await post(`${token}/real-check`)).status).toBe(204);
    expect(await answer(token)).toBe("sarvam");
    const later = session();
    const res = await post(`${later}/real-check`);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ keyless: true });
  });

  it("falls back to the keyword check when the day's calls run out mid-session", async () => {
    app = mount(1);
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
});
