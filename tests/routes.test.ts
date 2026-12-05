import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { openDb, sessionById } from "../server/db.ts";
import { apiRoutes } from "../server/routes.ts";
import { newSession } from "./counselor-helpers.ts";

const GONE = { error: "This link is not valid or has expired." };

let dir: string;
let db: Database.Database;
let app: Hono;
let warned: MockInstance<typeof console.warn>;

// Mounted like server/main.ts, with a catch-all page after the API, so the 404 tests fail if an unknown API path falls through to the page.
function mount(dailySessionCap = 100): Hono {
  const root = new Hono();
  root.route(
    "/api",
    apiRoutes(db, {
      ttlDays: 7,
      dailySessionCap,
      dailySarvamCalls: 1000,
      demoSessionCalls: 20,
      demoDailyCalls: 100,
    }),
  );
  root.get("*", (c) => c.html("<div id='root'></div>"));
  return root;
}

beforeEach(() => {
  warned = vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-routes-"));
  db = openDb(dir);
  app = mount();
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("api routes", () => {
  it.each(["/api/nope", "/api/s/x/y/z", "/api/"])(
    "answers %s with a JSON 404, not the app page",
    async (path) => {
      const res = await app.request(path);
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type")).toMatch(/application\/json/);
      expect(await res.json()).toEqual({ error: "Not found." });
    },
  );

  it("answers an unknown patient link with a 404", async () => {
    const res = await app.request("/api/s/not-a-real-token");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(GONE);
  });

  it("no longer creates a session without a counselor sign-in", async () => {
    const res = await app.request("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ patientName: "Ramesh" }),
    });
    expect(res.status).toBe(404);
    expect(db.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({
      n: 0,
    });
  });

  it("answers an expired patient link with the same 404", async () => {
    const created = newSession(db, { patientName: "Ramesh" });
    const expiresAt = sessionById(db, created.id)?.expires_at ?? "";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.parse(expiresAt) + 1000));
    const res = await app.request(`/api/s/${created.patientToken}`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(GONE);
  });

  it("reports keyless or sarvam for every feature from the key", async () => {
    vi.stubEnv("SARVAM_API_KEY", undefined);
    expect(await (await app.request("/api/config")).json()).toEqual({
      stt: "keyless",
      check: "keyless",
    });
    vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
    expect(await (await app.request("/api/config")).json()).toEqual({
      stt: "sarvam",
      check: "sarvam",
    });
  });

  describe("patient choices", () => {
    const send = (token: string, path: string, body: unknown) =>
      app.request(`/api/s/${token}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    async function created(): Promise<string> {
      return newSession(db, { patientName: "Ramesh", language: "hi" })
        .patientToken;
    }

    async function view(token: string) {
      return (await (await app.request(`/api/s/${token}`)).json()).session;
    }

    it("never logs the link token for a body that is not JSON", async () => {
      const token = await created();
      const res = await app.request(`/api/s/${token}/consent`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not json",
      });
      expect(res.status).toBe(400);
      expect(warned.mock.calls).toEqual([
        ["POST /api/s/:token/consent: body is not valid JSON"],
      ]);
    });

    it("starts every session with Ishita's voice", async () => {
      expect((await view(await created())).voice).toBe("ishita");
    });

    it("saves the language and voice the patient picks on Start", async () => {
      const token = await created();
      const res = await send(token, "start", {
        language: "te",
        voice: "ashutosh",
      });
      expect(res.status).toBe(204);
      expect(await view(token)).toMatchObject({
        language: "te",
        voice: "ashutosh",
      });
    });

    it.each([true, false])("saves recordOk %s once", async (recordOk) => {
      const token = await created();
      expect((await send(token, "consent", { recordOk })).status).toBe(204);
      expect((await view(token)).recordOk).toBe(recordOk);
      const again = await send(token, "consent", { recordOk: !recordOk });
      expect(again.status).toBe(409);
      expect((await view(token)).recordOk).toBe(recordOk);
    });

    it("keeps the language and voice once the recording choice is saved", async () => {
      const token = await created();
      await send(token, "consent", { recordOk: true });
      const res = await send(token, "start", {
        language: "en",
        voice: "ashutosh",
      });
      expect(res.status).toBe(409);
      expect(await view(token)).toMatchObject({
        language: "hi",
        voice: "ishita",
      });
    });

    it.each([
      ["start", { language: "ta", voice: "ishita" }],
      ["start", { language: "hi", voice: "shubh" }],
      ["start", { language: "hi" }],
      ["start", {}],
      ["consent", { recordOk: "yes" }],
      ["consent", {}],
    ])("rejects a bad %s body %j", async (path, body) => {
      expect((await send(await created(), path, body)).status).toBe(400);
    });

    it.each([
      ["start", { language: "hi", voice: "ishita" }],
      ["consent", { recordOk: true }],
    ])("answers %s on an unknown link with a 404", async (path, body) => {
      const res = await send("not-a-real-token", path, body);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual(GONE);
    });

    it("answers consent on an expired link with a 404", async () => {
      const token = await created();
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(Date.now() + 8 * 24 * 60 * 60 * 1000));
      expect((await send(token, "consent", { recordOk: true })).status).toBe(
        404,
      );
    });

    it("refuses a choice sent as a form post", async () => {
      const res = await app.request(`/api/s/${await created()}/consent`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "recordOk=true",
      });
      expect(res.status).toBe(415);
    });
  });

  it("answers stop-recording on an unknown link with a 404", async () => {
    const res = await app.request("/api/s/x/stop-recording", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(GONE);
  });
});
