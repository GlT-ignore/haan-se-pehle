import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../server/api.ts";
import { openDb, sessionById } from "../server/db.ts";
import { todayInIndia } from "../server/patient.ts";
import { sessionEvents } from "../server/record.ts";
import { seedStaff } from "../server/staff.ts";
import {
  PatientRecapSchema,
  RecordViewSchema,
  SurgeonSessionSchema,
  VerifySchema,
} from "../shared/schema.ts";

// A real 1 by 1 PNG, as a signature pad would send.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const DAY_MS = 24 * 60 * 60 * 1000;

let dir: string;
let db: Database.Database;
let app: Hono;
let sunita: string;
let mehta: string;

const cookieOf = (res: Response) =>
  (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

function post(path: string, body: unknown, cookie = "") {
  return app.request(`/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

const get = (path: string, cookie = "") =>
  app.request(`/api/${path}`, { headers: { cookie } });

type Desk = {
  id: string;
  otp: string;
  token: string;
  summary: string;
  code: string;
};

async function deskSession(change: object = {}): Promise<Desk> {
  const res = await post(
    "staff/sessions",
    {
      patientName: "Ramesh Kumar",
      phone: "9000012345",
      age: 58,
      sex: "male",
      surgeryDate: todayInIndia(Date.now() + 3 * DAY_MS),
      surgeonId: 2,
      language: "en",
      procedure: "gallbladder",
      consentPath: "self",
      ...change,
    },
    sunita,
  );
  expect(res.status).toBe(201);
  const { id, otp } = await res.json();
  const row = sessionById(db, id);
  return {
    id,
    otp,
    token: row?.patient_token ?? "",
    summary: row?.summary_token ?? "",
    code: row?.id_code ?? "",
  };
}

// The patient's device: the code, the recording choice and the identity step.
async function patientReady(desk: Desk): Promise<string> {
  const entered = await post(`s/${desk.token}/otp`, { code: desk.otp });
  expect(entered.status).toBe(204);
  const cookie = cookieOf(entered);
  const typed = (text: string) => ({ text, source: "typed" });
  expect(
    (await post(`s/${desk.token}/consent`, { recordOk: false }, cookie)).status,
  ).toBe(204);
  const identity = await post(
    `s/${desk.token}/identity`,
    typed(`Ramesh Kumar, the code is ${desk.code}`),
    cookie,
  );
  expect(await identity.json()).toMatchObject({ heard: true, matched: true });
  return cookie;
}

async function say(desk: Desk, cookie: string, part: string, text: string) {
  const res = await post(
    `s/${desk.token}/answers/${part}`,
    { text, source: "typed" },
    cookie,
  );
  expect(res.status).toBe(200);
  return res.json();
}

async function record(desk: Desk, cookie = mehta) {
  const res = await get(`record/${desk.summary}`, cookie);
  expect(res.status).toBe(200);
  return RecordViewSchema.parse(await res.json());
}

// Every point and question is gone over in person, so the close can go through.
async function resolveAll(desk: Desk) {
  const view = await record(desk);
  for (const part of view.parts)
    for (const point of part.points)
      if (point.status === "to_discuss")
        expect(
          (
            await post(
              `record/${desk.summary}/points/${part.id}/${point.id}/discussed`,
              {},
              mehta,
            )
          ).status,
        ).toBe(204);
  for (const q of view.questions)
    if (!q.answeredAt)
      expect(
        (
          await post(
            `record/${desk.summary}/questions/${q.id}/answered`,
            {},
            mehta,
          )
        ).status,
      ).toBe(204);
}

const close = (desk: Desk) =>
  post(`record/${desk.summary}/close`, { patient: PNG, surgeon: PNG }, mehta);

beforeEach(async () => {
  vi.stubEnv("SARVAM_API_KEY", undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-surgeon-counselor-"));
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
  sunita = cookieOf(await post("staff/sign-in", { staffId: 1, pin: "2026" }));
  mehta = cookieOf(await post("staff/sign-in", { staffId: 2, pin: "2026" }));
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("the seal on the counselor and patient writes", () => {
  it("refuses identity, stop recording, tapped points, the last question, a new code and an assisted start after the close", async () => {
    const desk = await deskSession();
    const cookie = await patientReady(desk);
    await resolveAll(desk);
    expect((await close(desk)).status).toBe(200);
    const events = sessionEvents(db, desk.id).length;

    const typed = { text: "what can I eat after?", source: "typed" };
    const refused = [
      await post(`s/${desk.token}/identity`, typed, cookie),
      await post(`s/${desk.token}/stop-recording`, {}, cookie),
      await post(
        `s/${desk.token}/answers/risks/tapped`,
        { pointIds: ["bleeding"] },
        cookie,
      ),
      await post(`s/${desk.token}/questions`, typed, cookie),
      await post(`staff/sessions/${desk.id}/code`, {}, sunita),
      await post(
        `staff/sessions/${desk.id}/assist`,
        { helperName: "Sunita R." },
        sunita,
      ),
    ];
    for (const res of refused) {
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/closed/);
    }
    expect(sessionEvents(db, desk.id)).toHaveLength(events);
  });

  it("still opens the closed summary with the code on a new device, without a new event", async () => {
    const desk = await deskSession();
    await patientReady(desk);
    await resolveAll(desk);
    await close(desk);
    const events = sessionEvents(db, desk.id).length;

    expect((await get(`s/${desk.token}`)).status).toBe(401);
    const entered = await post(`s/${desk.token}/otp`, { code: desk.otp });
    expect(entered.status).toBe(204);
    const view = await get(`s/${desk.token}`, cookieOf(entered));
    expect((await view.json()).session.closedAt).toBeDefined();
    expect(sessionEvents(db, desk.id)).toHaveLength(events);
  });
});

describe("tapped points on the surgeon record (S12)", () => {
  it("shows tapped points as To discuss, blocks the close until the re-check resolves them, and keeps the tap", async () => {
    const desk = await deskSession();
    const cookie = await patientReady(desk);
    const tapped = await post(
      `s/${desk.token}/answers/risks/tapped`,
      { pointIds: ["bleeding", "infection"] },
      cookie,
    );
    expect(tapped.status).toBe(200);

    let view = await record(desk);
    const risks = () => view.parts.find((p) => p.id === "risks");
    expect(risks()?.finished).toBe(true);
    expect(risks()?.points.map((p) => [p.id, p.status, p.tapped])).toEqual([
      ["bleeding", "to_discuss", true],
      ["infection", "to_discuss", true],
      ["bile_leak", "to_discuss", false],
      ["open_cut", "to_discuss", false],
    ]);
    expect(
      view.parts.some((p) => p.points.some((q) => q.status === "covered")),
    ).toBe(false);

    const said = await post(
      `record/${desk.summary}/points/risks/bleeding/said-back`,
      { text: "there can be some bleeding", source: "typed" },
      mehta,
    );
    expect(await said.json()).toMatchObject({ kind: "said_back" });
    expect(
      (
        await post(
          `record/${desk.summary}/points/risks/infection/discussed`,
          {},
          mehta,
        )
      ).status,
    ).toBe(204);
    view = await record(desk);
    expect(
      risks()
        ?.points.slice(0, 2)
        .map((p) => [p.status, p.tapped]),
    ).toEqual([
      ["said_back", true],
      ["discussed", true],
    ]);

    expect((await close(desk)).status).toBe(409);
    await resolveAll(desk);
    expect((await close(desk)).status).toBe(200);
  });

  it("lists a conversation with a tapped part as ready for the surgeon", async () => {
    const desk = await deskSession();
    const cookie = await patientReady(desk);
    for (const part of ["about", "risks", "recovery"])
      await post(
        `s/${desk.token}/answers/${part}/tapped`,
        { pointIds: [] },
        cookie,
      );
    const listed = (await (await get("surgeon/sessions", mehta)).json()).map(
      (s: unknown) => SurgeonSessionSchema.parse(s),
    );
    expect(listed.find((s: { id: string }) => s.id === desk.id)?.status).toBe(
      "ready",
    );
  });
});

describe("the closed record and the WhatsApp confirmation (S23)", () => {
  it("gives the phone and the patient link only after the close, and only to the surgeon", async () => {
    const desk = await deskSession();
    await patientReady(desk);
    expect((await record(desk)).session.confirm).toBeUndefined();
    await resolveAll(desk);
    await close(desk);
    expect((await record(desk)).session.confirm).toEqual({
      phone: "9000012345",
      patientToken: desk.token,
    });
    expect((await record(desk, "")).session.confirm).toBeUndefined();
  });
});

describe("identity, guardian, assisted and stop on the record", () => {
  it("shows the guardian path, the assisted start and marks, the identity check and the stop, in order", async () => {
    const desk = await deskSession({
      age: 12,
      consentPath: "guardian",
      pathReason: "The patient is 12.",
      guardianName: "Sita Kumar",
      guardianRelation: "Mother",
    });
    const assisted = await post(
      `staff/sessions/${desk.id}/assist`,
      { helperName: "Sunita R." },
      sunita,
    );
    expect(assisted.status).toBe(200);
    const cookie = cookieOf(assisted);
    expect(
      (await post(`s/${desk.token}/consent`, { recordOk: false }, cookie))
        .status,
    ).toBe(204);
    await post(
      `s/${desk.token}/identity`,
      { text: "Sita Kumar, the code is 0000 no", source: "typed" },
      cookie,
    );
    await say(desk, cookie, "about", "they take out the gallbladder");
    expect(
      (await post(`s/${desk.token}/stop-recording`, {}, cookie)).status,
    ).toBe(204);
    await post(
      `s/${desk.token}/answers/risks/tapped`,
      { pointIds: ["bleeding"] },
      cookie,
    );

    const view = await record(desk);
    expect(view.session).toMatchObject({
      consentPath: "guardian",
      guardianName: "Sita Kumar",
      guardianRelation: "Mother",
      pathReason: "The patient is 12.",
      assistedBy: "Sunita R.",
      voiceKept: false,
    });
    expect(view.session.recordingStoppedAt).toBeDefined();
    const matched = desk.code === "0000";
    expect(view.session.identity?.matched).toBe(matched);
    const kinds = view.transcript
      .filter((e) => e.kind !== "saathi")
      .map((e) => e.kind);
    expect(kinds).toEqual(["identity", "patient", "stopped", "tapped"]);
    for (const entry of view.transcript)
      if (entry.kind === "patient" || entry.kind === "tapped")
        expect(entry.assistedBy).toBe("Sunita R.");

    const steps = VerifySchema.parse(
      await (await get(`verify/${desk.summary}`)).json(),
    ).steps;
    expect(steps.map((s) => s.type)).toEqual([
      "session.created",
      "assist.started",
      "recording.chosen",
      "identity.checked",
      "answer.saved",
      "recording.stopped",
      "points.tapped",
    ]);
    expect(steps.find((s) => s.type === "assist.started")?.detail).toBe(
      "Sunita R.",
    );
    expect(steps.find((s) => s.type === "recording.stopped")?.detail).toBe(
      "Tapped Stop recording",
    );
    expect(steps.find((s) => s.type === "identity.checked")?.detail).toBe(
      matched ? "Code matched" : "Code did not match",
    );
  });
});

describe("what the patient and the surgeon see after the in-person talk", () => {
  it("lists points gone over in person as gone over on the patient's recap", async () => {
    const desk = await deskSession();
    const cookie = await patientReady(desk);
    await post(
      `s/${desk.token}/answers/risks/tapped`,
      { pointIds: ["bleeding"] },
      cookie,
    );
    await post(
      `record/${desk.summary}/points/risks/bleeding/said-back`,
      { text: "there can be some bleeding", source: "typed" },
      mehta,
    );
    await post(
      `record/${desk.summary}/points/risks/infection/discussed`,
      {},
      mehta,
    );
    const recap = PatientRecapSchema.parse(
      await (await get(`s/${desk.token}/recap`, cookie)).json(),
    );
    const risks = recap.parts.find((p) => p.id === "risks");
    expect(risks?.covered.map((l) => l.en)).toEqual(["Bleeding", "Infection"]);
    expect(risks?.toDiscuss.map((l) => l.en)).toEqual([
      "Bile leak",
      "Bigger cut",
    ]);
  });

  it("puts the last question in the transcript as the patient's line", async () => {
    const desk = await deskSession();
    const cookie = await patientReady(desk);
    const res = await post(
      `s/${desk.token}/questions`,
      { text: "how many days will I stay in the hospital?", source: "typed" },
      cookie,
    );
    expect(await res.json()).toEqual({ heard: true, saved: true });
    const view = await record(desk);
    const last = view.transcript.at(-1);
    expect(last).toMatchObject({ kind: "patient", inPerson: false });
    expect(last?.kind === "patient" && last.text).toMatch(/how many days/);
  });
});

describe("the record view keeps what the old summary showed", () => {
  it("does not count an answer the patient took back", async () => {
    const desk = await deskSession();
    const cookie = await patientReady(desk);
    const heard = await say(desk, cookie, "risks", "there can be bleeding");
    expect(
      (await post(`s/${desk.token}/answers/${heard.id}/undo`, {}, cookie))
        .status,
    ).toBe(200);
    const view = await record(desk);
    const risks = view.parts.find((p) => p.id === "risks");
    expect(risks?.points.find((p) => p.id === "bleeding")?.status).toBe(
      "to_discuss",
    );
    expect(
      view.transcript.find((e) => e.kind === "patient" && e.takenBack),
    ).toBeDefined();
  });

  it("ends a part after three tries and keeps the rest to discuss", async () => {
    const desk = await deskSession();
    const cookie = await patientReady(desk);
    for (const text of ["bleeding", "bleeding again", "bleeding once more"])
      await say(desk, cookie, "risks", `there can be ${text}`);
    const risks = (await record(desk)).parts.find((p) => p.id === "risks");
    expect(risks?.finished).toBe(true);
    expect(risks?.points.map((p) => p.status)).toEqual([
      "covered",
      "to_discuss",
      "to_discuss",
      "to_discuss",
    ]);
  });

  it("answers 404 for the patient's own link", async () => {
    const desk = await deskSession();
    expect((await get(`record/${desk.token}`)).status).toBe(404);
    expect((await get("summary/anything")).status).toBe(404);
  });
});
