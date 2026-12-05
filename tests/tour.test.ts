import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../server/api.ts";
import { createSession, openDb } from "../server/db.ts";
import { seedStaff } from "../server/staff.ts";
import { rameshLines } from "../shared/ramesh.ts";
import {
  CounselorSessionSchema,
  DemoSchema,
  DemoStartSchema,
  RecordViewSchema,
  ReviewSchema,
  TourHospitalSchema,
  VerifySchema,
  type DemoStart,
  type Language,
} from "../shared/schema.ts";

// A real 1 by 1 PNG, as a signature pad would send.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const LANGUAGES: Language[] = ["hi", "te", "en"];

let dir: string;
let db: Database.Database;
let app: Hono;
const fetchMock = vi.fn<typeof fetch>();

beforeEach(async () => {
  // A key is set, so the tests also prove the tour never calls Sarvam.
  vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-tour-"));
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
  vi.unstubAllGlobals();
});

async function post(path: string, body: unknown) {
  const res = await app.request(`/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return {
    status: res.status,
    body: res.status === 204 ? {} : await res.json(),
  };
}

async function get(path: string) {
  const res = await app.request(`/api/${path}`);
  return { status: res.status, body: await res.json() };
}

async function startDemo(language: Language): Promise<DemoStart> {
  const res = await post("demo", { language });
  expect(res.status).toBe(201);
  return DemoStartSchema.parse(res.body);
}

// Step 2 of the tour, the way the patient screen sends it: every reply, with "Not what I said" after the mishearing.
async function talk(demo: DemoStart, language: Language) {
  const token = demo.patientToken;
  const replies = demo.replies[language];
  const outcomes: Record<string, unknown[]> = {};
  await post(`s/${token}/start`, { language, voice: "ishita" });
  const consent = await post(`s/${token}/consent`, {
    text: replies.consent.said,
    source: "browser",
  });
  expect(consent.body).toEqual({ understood: true, recordOk: true });
  for (const [partId, lines] of Object.entries(replies.parts)) {
    outcomes[partId] = [];
    for (const line of lines) {
      const heard = await post(`s/${token}/answers/${partId}`, {
        text: line.heard ?? line.said,
        source: "browser",
      });
      expect(heard.status).toBe(200);
      outcomes[partId].push(heard.body);
      if (line.heard)
        expect(
          (await post(`s/${token}/answers/${heard.body.id}/undo`, {})).status,
        ).toBe(200);
    }
  }
  return outcomes;
}

type Outcome = {
  heard: boolean;
  covered: string[];
  missed: string[];
  done: boolean;
  questions: unknown[];
};

describe.each(LANGUAGES)("the tour in %s", (language) => {
  it("drives every scripted reply to its outcome, with no Sarvam call", async () => {
    const demo = await startDemo(language);
    const outcomes = (await talk(demo, language)) as Record<string, Outcome[]>;
    const [about] = outcomes.about;
    expect(about).toMatchObject({ heard: true, done: true, missed: [] });

    // One answer misses the bigger cut, so Saathi explains only that again; one asks a question; the bigger cut is
    // still open after the third try.
    const [first, second, third] = outcomes.risks;
    expect(first).toMatchObject({ done: false, missed: ["open_cut"] });
    expect(first.questions).toEqual([]);
    expect(second).toMatchObject({ done: false, missed: ["open_cut"] });
    expect(second.questions).toHaveLength(1);
    expect(third).toMatchObject({ done: true, missed: ["open_cut"] });

    // The mishearing drops the warning signs; after "Not what I said" the reply said again covers them.
    const [misheard, again] = outcomes.recovery;
    expect(misheard).toMatchObject({ done: false, missed: ["warning_signs"] });
    expect(again).toMatchObject({ done: true, missed: [] });

    const record = RecordViewSchema.parse(
      (await get(`record/${demo.summaryToken}`)).body,
    );
    expect(record.session.demo).toBe(true);
    const open = record.parts.flatMap((part) =>
      part.points
        .filter((p) => p.status === "to_discuss")
        .map((p) => `${part.id}/${p.id}`),
    );
    expect(open).toEqual([`${demo.recheck.partId}/${demo.recheck.pointId}`]);
    expect(record.questions).toHaveLength(1);
    expect(record.canAct).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("closes in step 3: the re-check covers the point, the question is answered, both sign, Verify shows a tamper", async () => {
    const demo = await startDemo(language);
    await talk(demo, language);
    const token = demo.summaryToken;
    const { partId, pointId } = demo.recheck;
    const recheck = await post(
      `record/${token}/points/${partId}/${pointId}/said-back`,
      { text: demo.replies[language].recheck.said, source: "typed" },
    );
    expect(recheck.body).toMatchObject({ kind: "said_back" });
    const before = RecordViewSchema.parse((await get(`record/${token}`)).body);
    for (const q of before.questions)
      expect(
        (await post(`record/${token}/questions/${q.id}/answered`, {})).status,
      ).toBe(204);
    const closed = await post(`record/${token}/close`, {
      patient: PNG,
      surgeon: PNG,
    });
    expect(closed.status).toBe(200);
    const record = RecordViewSchema.parse((await get(`record/${token}`)).body);
    expect(record.session.closedAt).toBeDefined();
    if (language !== "en")
      expect(
        record.transcript.some(
          (entry) =>
            entry.kind === "patient" &&
            entry.inPerson &&
            entry.english === demo.replies[language].recheck.en,
        ),
      ).toBe(true);

    const verify = () =>
      get(`verify/${token}`).then(({ body }) => VerifySchema.parse(body));
    expect((await verify()).ok).toBe(true);
    expect((await post(`verify/${token}/tamper`, {})).status).toBe(200);
    expect((await verify()).steps.filter((s) => s.changed)).toHaveLength(1);
    expect((await post(`verify/${token}/undo`, {})).status).toBe(200);
    expect((await verify()).ok).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("demo routes", () => {
  it("makes Ramesh's session in the language asked for, with the desk details and a code", async () => {
    const demo = await startDemo("te");
    const desk = CounselorSessionSchema.parse(
      (await get(`demo/desk/${demo.summaryToken}`)).body,
    );
    expect(desk).toMatchObject({
      id: demo.id,
      patientName: "Ramesh Kumar",
      language: "te",
      age: 58,
      sex: "male",
      surgeon: "Dr. Mehta",
    });
    const view = (await get(`s/${demo.patientToken}`)).body;
    expect(view.session.demoSummaryToken).toBe(demo.summaryToken);
    expect(db.prepare("SELECT is_demo FROM sessions").get()).toEqual({
      is_demo: 1,
    });
  });

  it("refuses a form post and a language it does not have", async () => {
    const form = await app.request("/api/demo", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "a=1",
    });
    expect(form.status).toBe(415);
    expect((await post("demo", { language: "ta" })).status).toBe(400);
  });

  it("shows the desk only for a demo session", async () => {
    const real = createSession(db, {
      patientName: "Asha",
      language: "hi",
      ttlDays: 1,
      dailyCap: 10,
    });
    expect((await get(`demo/desk/${real?.summary_token}`)).status).toBe(404);
    expect((await get("demo/desk/nope")).status).toBe(404);
    const view = (await get(`s/${real?.patient_token}`)).body;
    expect(view.session.demoSummaryToken).toBeUndefined();
  });

  it("shows the seeded operations and the hernia example's review with no sign-in", async () => {
    const hospital = TourHospitalSchema.parse(
      (await get("demo/hospital")).body,
    );
    expect(hospital.operations.map((o) => o.nameEn)).toEqual([
      "Laparoscopic gallbladder removal",
      "Inguinal hernia repair",
    ]);
    const [gallbladder, hernia] = hospital.operations;
    expect(gallbladder.languages.every((l) => l.status === "live")).toBe(true);
    expect(hernia.languages.every((l) => l.status === "review")).toBe(true);
    expect(hospital.surgeons).toEqual([{ id: 2, name: "Dr. Mehta" }]);
    expect(new Set(hospital.live.map((p) => p.language))).toEqual(
      new Set(LANGUAGES),
    );
    for (const language of ["hi", "te"] as const) {
      const review = ReviewSchema.parse(
        (await get(`demo/review/${language}`)).body,
      );
      expect(review.procedure.id).toBe(hospital.exampleId);
      expect(review.lines.some((l) => l.backText && l.check === "match")).toBe(
        true,
      );
    }
    expect((await get("demo/review/ta")).status).toBe(404);
  });
});

describe("Ramesh's voice", () => {
  it("has a clip for every line the tour plays, in every language", () => {
    const demo = DemoSchema.parse(
      JSON.parse(
        readFileSync(
          new URL("../content/demo-ramesh.json", import.meta.url),
          "utf8",
        ),
      ),
    );
    for (const language of LANGUAGES)
      for (const name of rameshLines(demo.replies[language]).keys())
        expect(
          existsSync(
            new URL(
              `../public/audio/ramesh/${language}/${name}.mp3`,
              import.meta.url,
            ),
          ),
          `${language}/${name}`,
        ).toBe(true);
  });
});
