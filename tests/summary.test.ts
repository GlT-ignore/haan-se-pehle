import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../server/db.ts";
import { apiRoutes } from "../server/routes.ts";
import { SummarySchema } from "../shared/schema.ts";

let dir: string;
let db: Database.Database;
let app: Hono;

beforeEach(() => {
  vi.stubEnv("SARVAM_API_KEY", undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-summary-"));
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
});

function post(path: string, body: unknown) {
  return app.request(`/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function session(recordOk = false) {
  const res = await post("sessions", { patientName: "Ramesh", language: "hi" });
  const created = await res.json();
  await post(`s/${created.patientToken}/consent`, { recordOk });
  return created as { patientToken: string; summaryToken: string };
}

async function sayBack(
  token: string,
  part: string,
  text: string,
  right = true,
) {
  const heard = await (
    await post(`s/${token}/answers/${part}`, { text, source: "typed" })
  ).json();
  await post(`s/${token}/answers/${heard.id}/confirm`, { right });
  return heard.id as number;
}

async function summary(token: string) {
  return app.request(`/api/summary/${token}`);
}

describe("surgeon summary", () => {
  it("answers 404 for an unknown link and for the patient's own link", async () => {
    const { patientToken } = await session();
    expect((await summary("nope")).status).toBe(404);
    expect((await summary(patientToken)).status).toBe(404);
  });

  it("lists every part with what to discuss, what was covered and the questions", async () => {
    const { patientToken, summaryToken } = await session();
    await sayBack(
      patientToken,
      "risks",
      "bleeding aur infection ho sakta hai. kitne din ki chhutti milegi?",
    );
    const body = await (await summary(summaryToken)).json();
    expect(SummarySchema.safeParse(body).success).toBe(true);
    expect(body.session).toMatchObject({
      patientName: "Ramesh",
      language: "hi",
      recordOk: false,
      demo: false,
    });
    expect(body.parts.map((p: { id: string }) => p.id)).toEqual([
      "about",
      "risks",
      "recovery",
    ]);
    const [about, risks] = body.parts;
    expect(about).toMatchObject({ reached: false, finished: false });
    expect(about.toDiscuss.map((p: { id: string }) => p.id)).toEqual([
      "removal",
      "keyhole",
      "asleep",
    ]);
    expect(risks).toMatchObject({ reached: true, finished: false });
    expect(risks.covered.map((p: { id: string }) => p.id)).toEqual([
      "bleeding",
      "infection",
    ]);
    expect(risks.toDiscuss.map((p: { id: string }) => p.id)).toEqual([
      "bile_leak",
      "open_cut",
    ]);
    expect(risks.questions).toEqual(["kitne din ki chhutti milegi?"]);
    expect(risks.answers).toEqual([
      {
        id: 1,
        transcript:
          "bleeding aur infection ho sakta hai. kitne din ki chhutti milegi?",
        readBack: "right",
        clip: false,
      },
    ]);
  });

  it("counts only read-backs the patient said were right", async () => {
    const { patientToken, summaryToken } = await session();
    await sayBack(patientToken, "risks", "bleeding ho sakta hai", false);
    const waiting = await (
      await post(`s/${patientToken}/answers/risks`, {
        text: "infection ho sakta hai",
        source: "typed",
      })
    ).json();
    const risks = (await (await summary(summaryToken)).json()).parts[1];
    expect(risks.covered).toEqual([]);
    expect(risks.answers.map((a: { readBack: string }) => a.readBack)).toEqual([
      "again",
      "waiting",
    ]);
    expect(waiting.id).toBe(2);
  });

  it("marks a part finished after three tries and keeps the rest to discuss", async () => {
    const { patientToken, summaryToken } = await session();
    for (let i = 0; i < 3; i++)
      await sayBack(patientToken, "risks", "bleeding ho sakta hai");
    const risks = (await (await summary(summaryToken)).json()).parts[1];
    expect(risks.finished).toBe(true);
    expect(risks.toDiscuss.map((p: { id: string }) => p.id)).toEqual([
      "infection",
      "bile_leak",
      "open_cut",
    ]);
  });

  it("serves the patient's own clip only through the summary link", async () => {
    const { patientToken, summaryToken } = await session(true);
    const id = await sayBack(patientToken, "risks", "khoon beh sakta hai");
    db.prepare(
      "INSERT INTO audio (answer_id, kind, mime, data) VALUES (?, 'patient', 'audio/webm', ?)",
    ).run(id, Buffer.from("clip"));
    const risks = (await (await summary(summaryToken)).json()).parts[1];
    expect(risks.answers[0].clip).toBe(true);
    const clip = await app.request(
      `/api/summary/${summaryToken}/answers/${id}/clip`,
    );
    expect(clip.headers.get("content-type")).toBe("audio/webm");
    expect(Buffer.from(await clip.arrayBuffer()).toString()).toBe("clip");
    expect(
      (await app.request(`/api/summary/${patientToken}/answers/${id}/clip`))
        .status,
    ).toBe(404);
  });
});
