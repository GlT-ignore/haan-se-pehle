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
import { openDb } from "../server/db.ts";
import { apiRoutes } from "../server/routes.ts";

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
    apiRoutes(db, { ttlDays: 7, dailySessionCap, dailySarvamCalls: 1000 }),
  );
  root.get("*", (c) => c.html("<div id='root'></div>"));
  return root;
}

function postJson(body: unknown, target = app) {
  return target.request("/api/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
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

  it.each([
    ["text/plain", "patientName=Ramesh"],
    ["application/x-www-form-urlencoded", "patientName=Ramesh"],
    ["multipart/form-data; boundary=x", "--x--"],
    ["", new TextEncoder().encode('{"patientName":"Ramesh"}')],
  ])("rejects a %j body when creating a session", async (type, body) => {
    const req = new Request("http://localhost/api/sessions", {
      method: "POST",
      headers: type ? { "content-type": type } : {},
      body,
    });
    expect(req.headers.get("content-type")).toBe(type || null);
    expect((await app.request(req)).status).toBe(415);
  });

  it("rejects a body over the size limit", async () => {
    const res = await postJson({ patientName: "R".repeat(10_000) });
    expect(res.status).toBe(413);
  });

  it("rejects a body that is not JSON", async () => {
    const res = await app.request("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(res.status).toBe(400);
    expect(warned.mock.calls).toEqual([
      ["POST /api/sessions: body is not valid JSON"],
    ]);
  });

  it.each([[[]], ["x"], [3], [null]])(
    "rejects a %j JSON body that is not an object",
    async (body) => {
      expect((await postJson(body)).status).toBe(400);
    },
  );

  it.each([
    [80, 201],
    [81, 400],
  ])("answers a %i character name with %i", async (length, status) => {
    expect((await postJson({ patientName: "R".repeat(length) })).status).toBe(
      status,
    );
  });

  it("creates a session with an 8 character id and keeps Devanagari and emoji names", async () => {
    const res = await postJson({ patientName: "  रमेश कुमार 🙂  " });
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.id).toMatch(/^HSP-[2-9A-HJ-NP-Z]{8}$/);
    const read = await app.request(`/api/s/${created.patientToken}`);
    expect((await read.json()).session.patientName).toBe("रमेश कुमार 🙂");
  });

  it.each([
    ["NUL", "Ram\u0000esh"],
    ["a newline inside", "Ram\nesh"],
    ["a tab inside", "Ram\tesh"],
    ["DEL", "Ram\u007Fesh"],
    ["a C1 control", "Ram\u0085esh"],
    ["a right-to-left override", "Ram\u202Eesh"],
    ["a bidi isolate", "Ram\u2066esh"],
    ["a lone high surrogate", "Ram\uD800esh"],
    ["a lone low surrogate", "Ram\uDC00esh"],
    ["only spaces", "   "],
  ])("rejects a name with %s", async (_label, patientName) => {
    expect((await postJson({ patientName })).status).toBe(400);
  });

  it("stops creating sessions once the daily cap is reached", async () => {
    const capped = mount(2);
    expect((await postJson({ patientName: "A" }, capped)).status).toBe(201);
    expect((await postJson({ patientName: "B" }, capped)).status).toBe(201);
    const third = await postJson({ patientName: "C" }, capped);
    expect(third.status).toBe(429);
    expect(db.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({
      n: 2,
    });
  });

  it.each([
    ["2026-11-27T23:59:00.000Z", "60"],
    ["2026-11-27T23:59:59.500Z", "1"],
  ])(
    "tells a client capped at %s to retry in %s seconds, when the UTC day ends",
    async (now, retryAfter) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(now));
      const capped = mount(1);
      expect((await postJson({ patientName: "A" }, capped)).status).toBe(201);
      const refused = await postJson({ patientName: "B" }, capped);
      expect(refused.status).toBe(429);
      expect(refused.headers.get("Retry-After")).toBe(retryAfter);
      vi.setSystemTime(new Date("2026-11-28T00:00:01.000Z"));
      expect((await postJson({ patientName: "C" }, capped)).status).toBe(201);
    },
  );

  it("answers an unknown patient link with a 404", async () => {
    const res = await app.request("/api/s/not-a-real-token");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(GONE);
  });

  it("answers an expired patient link with the same 404", async () => {
    const created = await (await postJson({ patientName: "Ramesh" })).json();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.parse(created.expiresAt) + 1000));
    const res = await app.request(`/api/s/${created.patientToken}`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(GONE);
  });

  it("reports keyless or sarvam for every feature from the key", async () => {
    vi.stubEnv("SARVAM_API_KEY", undefined);
    expect(await (await app.request("/api/config")).json()).toEqual({
      stt: "keyless",
      tts: "keyless",
      check: "keyless",
    });
    vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
    expect(await (await app.request("/api/config")).json()).toEqual({
      stt: "sarvam",
      tts: "sarvam",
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
      const res = await postJson({ patientName: "Ramesh", language: "hi" });
      return (await res.json()).patientToken;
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

  it("answers a route that is not built yet with a 501", async () => {
    const res = await app.request("/api/s/x/stop-recording", {
      method: "POST",
    });
    expect(res.status).toBe(501);
    expect(await res.json()).toEqual({ error: "Not built yet." });
  });
});
