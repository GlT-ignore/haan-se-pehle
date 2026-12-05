import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../server/api.ts";
import { openDb } from "../server/db.ts";
import { seedStaff } from "../server/staff.ts";
import {
  DemoStartSchema,
  PatientViewSchema,
  SaathiSchema,
  type Language,
  type Part,
} from "../shared/schema.ts";
import { afterAnswer } from "../src/pages/Patient.tsx";
import { conversation, tourClips } from "../src/tour/plan.ts";
import { identityReply } from "../src/tour/script.ts";

const saathi = SaathiSchema.parse(
  JSON.parse(
    readFileSync(new URL("../content/saathi.json", import.meta.url), "utf8"),
  ),
);

let dir: string;
let db: Database.Database;
let app: Hono;

beforeEach(async () => {
  vi.stubEnv("SARVAM_API_KEY", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-plan-"));
  db = openDb(dir);
  await seedStaff(db, "2026");
  app = new Hono();
  app.route(
    "/api",
    api(db, {
      ttlDays: 7,
      dailySessionCap: 100,
      dailySarvamCalls: 1000,
      demoSessionCalls: 20,
      demoDailyCalls: 100,
      hospitalName: "City Hospital",
      showDemoPin: "2026",
    }),
  );
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function post(path: string, body: unknown) {
  const res = await app.request(`/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.status === 204 ? {} : await res.json();
}

// What Saathi says in step 2 when the real routes answer each of Ramesh's replies, the way the patient screen plays it.
async function saathiOnServer(language: Language): Promise<string[]> {
  const demo = DemoStartSchema.parse(await post("demo", { language }));
  const token = demo.patientToken;
  const replies = demo.replies[language];
  const view = PatientViewSchema.parse(
    await (await app.request(`/api/s/${token}`)).json(),
  );
  const said = [saathi.intro, saathi.recordExplain, saathi.recordAsk].map(
    (l) => l.audio,
  );
  await post(`s/${token}/start`, { language, voice: "ishita" });
  await post(`s/${token}/consent`, {
    text: replies.consent.said,
    source: "browser",
  });
  said.push(saathi.identityAsk.audio);
  const identity = await post(`s/${token}/identity`, {
    text: identityReply(view.session.patientName, view.session.idCode),
    source: "browser",
  });
  expect(identity).toMatchObject({ heard: true, matched: true, done: true });
  for (const part of view.procedure.parts as Part[]) {
    said.push(...part.lines.map((l) => l.audio), part.ask.audio);
    const lines = replies.parts[part.id] ?? [];
    for (let at = 0; ; at += 1) {
      const line = lines[Math.min(at, lines.length - 1)];
      if (!line) break;
      const heard = await post(`s/${token}/answers/${part.id}`, {
        text: line.heard ?? line.said,
        source: "browser",
      });
      if (line.heard) {
        await post(`s/${token}/answers/${heard.id}/undo`, {});
        said.push(part.ask.audio);
        continue;
      }
      said.push(...afterAnswer(part, saathi, heard).map((l) => l.audio));
      if (heard.done) break;
    }
  }
  said.push(saathi.finalQuestion.audio, saathi.end.audio);
  return said;
}

describe.each<Language>(["hi", "te", "en"])(
  "the tour plan in %s",
  (language) => {
    it("plays every line the real routes lead to, nothing skipped", async () => {
      const planned = conversation(language).flatMap((s) =>
        s.who === "saathi" ? [s.audio] : [],
      );
      expect(planned).toEqual(await saathiOnServer(language));
      expect(planned).toContain("saathi-intro");
      expect(planned).toContain("saathi-record-explain");
      expect(planned.filter((a) => a === "risks-open-cut-re")).toHaveLength(2);
    });

    it("names a clip on disk for every line it times", () => {
      for (const src of tourClips(language))
        expect(() =>
          readFileSync(new URL(`../public${src}`, import.meta.url)),
        ).not.toThrow();
    });
  },
);
