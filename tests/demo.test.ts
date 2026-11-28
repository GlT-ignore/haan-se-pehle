import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../server/db.ts";
import { apiRoutes } from "../server/routes.ts";
import { DemoStartSchema, SummarySchema } from "../shared/schema.ts";

let dir: string;
let db: Database.Database;
let app: Hono;
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  // A key is set, so the test also proves the demo never calls Sarvam.
  vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-demo-"));
  db = openDb(dir);
  app = new Hono();
  app.route(
    "/api",
    apiRoutes(db, { ttlDays: 7, dailySessionCap: 100, dailySarvamCalls: 1000 }),
  );
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function post(path: string, body: unknown) {
  const res = await app.request(`/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.status === 204 ? undefined : res.json();
}

async function startDemo() {
  return DemoStartSchema.parse(await post("demo", {}));
}

describe("Play demo", () => {
  it("makes a demo session for Ramesh with his replies", async () => {
    const demo = await startDemo();
    const view = await (
      await app.request(`/api/s/${demo.patientToken}`)
    ).json();
    expect(view.session.patientName).toBe("Ramesh Kumar");
    const row = db.prepare("SELECT is_demo FROM sessions").get();
    expect(row).toEqual({ is_demo: 1 });
  });

  it("refuses a form post", async () => {
    const res = await app.request("/api/demo", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "a=1",
    });
    expect(res.status).toBe(415);
  });

  it.each(["hi", "te", "en"] as const)(
    "runs Ramesh's %s replies through every part with no Sarvam call",
    async (language) => {
      const demo = await startDemo();
      const token = demo.patientToken;
      const replies = demo.replies[language];
      await post(`s/${token}/start`, { language, voice: "ashutosh" });
      expect(
        await post(`s/${token}/consent`, {
          text: replies.consent,
          source: "browser",
        }),
      ).toEqual({ understood: true, recordOk: true });

      const finished: Record<string, boolean> = {};
      for (const [partId, answers] of Object.entries(replies.parts)) {
        for (const text of answers) {
          const heard = await post(`s/${token}/answers/${partId}`, {
            text,
            source: "browser",
          });
          if (!heard.heard) continue;
          const confirmed = await post(
            `s/${token}/answers/${heard.id}/confirm`,
            {
              text: replies.confirm,
              source: "browser",
            },
          );
          expect(confirmed).toMatchObject({ understood: true, right: true });
          finished[partId] = confirmed.done;
        }
      }
      expect(finished).toEqual({ about: true, risks: true, recovery: true });

      const summary = SummarySchema.parse(
        await (await app.request(`/api/summary/${demo.summaryToken}`)).json(),
      );
      expect(summary.session.demo).toBe(true);
      for (const part of summary.parts) {
        expect(part.finished).toBe(true);
        expect(part.toDiscuss).toEqual([]);
      }
      expect(summary.parts.flatMap((p) => p.questions)).toHaveLength(2);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("has one unheard reply, so the demo shows Saathi asking again", async () => {
    const demo = await startDemo();
    await post(`s/${demo.patientToken}/consent`, { recordOk: false });
    for (const replies of Object.values(demo.replies)) {
      const unheard = await post(`s/${demo.patientToken}/answers/risks`, {
        text: replies.parts.risks[0],
        source: "browser",
      });
      expect(unheard).toEqual({ heard: false });
    }
  });
});
