import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb, saveAudio } from "../server/db.ts";
import { apiRoutes } from "../server/routes.ts";
import { newSession } from "./counselor-helpers.ts";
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
  const created = newSession(db, { patientName: "Ramesh", language: "hi" });
  await post(`s/${created.patientToken}/consent`, { recordOk });
  return created as { patientToken: string; summaryToken: string };
}

async function sayBack(
  token: string,
  part: string,
  text: string,
  takenBack = false,
) {
  const heard = await (
    await post(`s/${token}/answers/${part}`, { text, source: "typed" })
  ).json();
  if (takenBack) await post(`s/${token}/answers/${heard.id}/undo`, {});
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
        kept: true,
        clip: false,
      },
    ]);
  });

  it("does not count an answer the patient took back", async () => {
    const { patientToken, summaryToken } = await session();
    await sayBack(patientToken, "risks", "bleeding ho sakta hai", true);
    await sayBack(patientToken, "risks", "infection ho sakta hai");
    const risks = (await (await summary(summaryToken)).json()).parts[1];
    expect(risks.covered.map((p: { id: string }) => p.id)).toEqual([
      "infection",
    ]);
    expect(risks.answers.map((a: { kept: boolean }) => a.kept)).toEqual([
      false,
      true,
    ]);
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
    const sessionId = (
      db.prepare("SELECT session_id FROM answers WHERE id = ?").get(id) as {
        session_id: string;
      }
    ).session_id;
    saveAudio(db, {
      sessionId,
      answerId: id,
      kind: "patient",
      mime: "audio/webm",
      data: Buffer.from("clip"),
    });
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
