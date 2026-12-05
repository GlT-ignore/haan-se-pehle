import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../server/api.ts";
import { createSession, openDb, sessionById } from "../server/db.ts";
import {
  appendEvent,
  SessionClosedError,
  sessionEvents,
  sha256Hex,
} from "../server/record.ts";
import { hashPin, seedStaff, staffList } from "../server/staff.ts";
import { MAX_CODE_TRIES } from "../server/patient.ts";
import {
  DemoStartSchema,
  RecordViewSchema,
  SurgeonSessionSchema,
  VerifySchema,
  type RecordView,
} from "../shared/schema.ts";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

let dir: string;
let db: Database.Database;
let app: Hono;

beforeEach(async () => {
  vi.stubEnv("SARVAM_API_KEY", undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-surgeon-"));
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

function staffId(name: string): number {
  const found = staffList(db).find((s) => s.name === name);
  if (!found) throw new Error(`No ${name}`);
  return found.id;
}

async function signIn(name: string): Promise<string> {
  const res = await post("staff/sign-in", {
    staffId: staffId(name),
    pin: "2026",
  });
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

function post(path: string, body: unknown, cookie?: string) {
  return app.request(`/api/${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

function get(path: string, cookie?: string) {
  return app.request(`/api/${path}`, {
    headers: cookie ? { cookie } : {},
  });
}

function newSession(language: "en" | "hi" = "en", isDemo = false) {
  const row = createSession(db, {
    patientName: "Ramesh Kumar",
    language,
    ttlDays: 7,
    dailyCap: 100,
    isDemo,
  });
  if (!row) throw new Error("No session");
  return row;
}

async function say(patientToken: string, part: string, text: string) {
  const res = await post(`s/${patientToken}/answers/${part}`, {
    text,
    source: "typed",
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { id: number };
}

// Ramesh in English: bleeding and infection with a question, then bile leak on the second try; open cut stays open.
async function talked(recordOk = false) {
  const session = newSession();
  await post(`s/${session.patient_token}/consent`, { recordOk });
  await say(
    session.patient_token,
    "risks",
    "there can be bleeding and infection. what is a bile leak?",
  );
  await say(session.patient_token, "risks", "bile can leak");
  return session;
}

async function view(token: string, cookie?: string): Promise<RecordView> {
  const res = await get(`record/${token}`, cookie);
  expect(res.status).toBe(200);
  return RecordViewSchema.parse(await res.json());
}

function pointOf(record: RecordView, part: string, point: string) {
  const found = record.parts
    .find((p) => p.id === part)
    ?.points.find((p) => p.id === point);
  if (!found) throw new Error(`No ${part}/${point}`);
  return found;
}

const sayBack = (token: string, point: string, text: string, cookie?: string) =>
  post(
    `record/${token}/points/risks/${point}/said-back`,
    { text, source: "typed" },
    cookie,
  );

async function goOverEverything(token: string, cookie?: string) {
  const record = await view(token, cookie);
  for (const part of record.parts)
    for (const point of part.points.filter((p) => p.status === "to_discuss"))
      expect(
        (
          await post(
            `record/${token}/points/${part.id}/${point.id}/discussed`,
            {},
            cookie,
          )
        ).status,
      ).toBe(204);
  for (const q of record.questions.filter((q) => !q.answeredAt))
    expect(
      (await post(`record/${token}/questions/${q.id}/answered`, {}, cookie))
        .status,
    ).toBe(204);
}

describe("surgeon sign-in", () => {
  it("lists conversations only for a signed-in surgeon", async () => {
    const session = await talked();
    newSession("en", true);
    expect((await get("surgeon/sessions")).status).toBe(401);
    expect(
      (await get("surgeon/sessions", await signIn("Sunita R."))).status,
    ).toBe(403);
    const res = await get("surgeon/sessions", await signIn("Dr. Mehta"));
    expect(res.status).toBe(200);
    const list = SurgeonSessionSchema.array().parse(await res.json());
    expect(list.map((s) => [s.id, s.status])).toEqual([
      [session.id, "in_progress"],
    ]);
  });

  it("lets only the surgeon act on a real session, and only its own surgeon", async () => {
    const session = await talked();
    const token = session.summary_token;
    expect((await view(token)).canAct).toBe(false);
    expect((await sayBack(token, "open_cut", "open surgery")).status).toBe(401);
    const counselor = await signIn("Sunita R.");
    expect((await view(token, counselor)).canAct).toBe(false);
    const notSurgeon = await sayBack(
      token,
      "open_cut",
      "open surgery",
      counselor,
    );
    expect(notSurgeon.status).toBe(403);
    expect(await notSurgeon.json()).toEqual({
      error: "This needs a surgeon sign-in.",
    });

    const other = db
      .prepare(
        "INSERT INTO staff (name, role, title, pin_hash) VALUES ('Dr. Rao', 'surgeon', 'Surgeon', 'x')",
      )
      .run().lastInsertRowid;
    db.prepare("UPDATE sessions SET surgeon_id = ? WHERE id = ?").run(
      other,
      session.id,
    );
    const mehta = await signIn("Dr. Mehta");
    const refused = await sayBack(token, "open_cut", "open surgery", mehta);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: "This conversation is for Dr. Rao.",
    });
  });

  it("lets a demo session act as the seeded surgeon without a PIN", async () => {
    const demo = newSession("en", true);
    const record = await view(demo.summary_token);
    expect(record.canAct).toBe(true);
    expect(record.actor).toBe("Dr. Mehta");
  });

  it("runs a demo session as the demo surgeon when a counselor is signed in", async () => {
    const counselor = await signIn("Sunita R.");
    const token = newSession("en", true).summary_token;
    expect(await view(token, counselor)).toMatchObject({
      canAct: true,
      actor: "Dr. Mehta",
    });
    expect(
      (await sayBack(token, "open_cut", "open surgery", counselor)).status,
    ).toBe(200);
    await goOverEverything(token, counselor);
    const closed = await post(
      `record/${token}/close`,
      { patient: PNG, surgeon: PNG },
      counselor,
    );
    expect(closed.status).toBe(200);
    expect((await view(token, counselor)).session.closedBy).toBe("Dr. Mehta");
  });
});

describe("the record view", () => {
  it("shows Covered only from the patient's words, the second explanation and the transcript", async () => {
    const session = await talked();
    const record = await view(session.summary_token);
    expect(pointOf(record, "risks", "bleeding")).toMatchObject({
      status: "covered",
      words: { inPerson: false, secondTry: false },
    });
    expect(pointOf(record, "risks", "bile_leak")).toMatchObject({
      status: "covered",
      words: { text: "bile can leak", secondTry: true },
    });
    expect(pointOf(record, "risks", "open_cut").status).toBe("to_discuss");
    expect(record.session.voiceKept).toBe(false);
    expect(record.keyless).toBe(true);
    expect(record.questions.map((q) => q.text)).toEqual([
      "what is a bile leak?",
    ]);
    const kinds = record.transcript.map((e) => e.kind);
    expect(kinds.slice(0, 2)).toEqual(["saathi", "patient"]);
    expect(kinds.filter((k) => k === "patient")).toHaveLength(2);
    expect(JSON.stringify(record)).not.toMatch(/understood|score/i);
  });

  it("says Voice kept only when a clip exists, and serves only this session's clips", async () => {
    const session = await talked(true);
    expect((await view(session.summary_token)).session.voiceKept).toBe(false);
    const answer = db
      .prepare("SELECT id FROM answers WHERE session_id = ? LIMIT 1")
      .get(session.id) as { id: number };
    const clip = db
      .prepare(
        "INSERT INTO audio (session_id, answer_id, kind, mime, data, sha256, created_at) VALUES (?, ?, 'patient', 'audio/webm', ?, ?, ?)",
      )
      .run(
        session.id,
        answer.id,
        Buffer.from("clip"),
        sha256Hex(Buffer.from("clip")),
        new Date().toISOString(),
      ).lastInsertRowid;
    const record = await view(session.summary_token);
    expect(record.session.voiceKept).toBe(true);
    const url = pointOf(record, "risks", "bleeding").words?.clip;
    expect(url).toBe(`/api/record/${session.summary_token}/clips/${clip}`);
    const res = await app.request(url ?? "");
    expect(res.headers.get("content-type")).toBe("audio/webm");
    expect(await res.text()).toBe("clip");
    const other = newSession();
    expect(
      (await get(`record/${other.summary_token}/clips/${clip}`)).status,
    ).toBe(404);
  });

  it("shows the scripted English under a demo answer", async () => {
    const demo = await post("demo", {});
    const { patientToken, summaryToken, replies } = DemoStartSchema.parse(
      await demo.json(),
    );
    const [said, asked] = replies.hi.parts.risks;
    await post(`s/${patientToken}/consent`, { recordOk: true });
    await say(patientToken, "risks", said.said);
    await say(patientToken, "risks", asked.said);
    const record = await view(summaryToken);
    expect(pointOf(record, "risks", "bleeding").words?.english).toBe(said.en);
    expect(record.questions[0].english).toBe(
      "Can I take my sugar medicine before the operation?",
    );
    db.prepare("UPDATE sessions SET real_check = 1").run();
    const later = await view(summaryToken);
    expect(pointOf(later, "risks", "bleeding").words?.machine).toBe(false);
    expect(later.questions[0].machine).toBe(false);
    expect(
      later.transcript.filter((e) => e.kind === "patient" && e.machine),
    ).toEqual([]);
  });

  it("stores the English from the translate model with the answer and shows it", async () => {
    const session = newSession("hi");
    await post(`s/${session.patient_token}/consent`, { recordOk: false });
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/translate")
          ? Response.json({ translated_text: "Bleeding can happen." })
          : Response.json({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      covered: [{ id: "bleeding", quote: "खून बह सकता है" }],
                    }),
                  },
                },
              ],
            }),
      ),
    );
    await say(session.patient_token, "risks", "खून बह सकता है");
    const record = await view(session.summary_token);
    expect(record.keyless).toBe(false);
    expect(pointOf(record, "risks", "bleeding").words).toMatchObject({
      english: "Bleeding can happen.",
      machine: true,
    });
    const body = await (
      await get(`record/${session.summary_token}/export.json`)
    ).json();
    expect(body.englishNote).toBe(
      "Machine translation. The patient's own words are above.",
    );
  });

  it("returns 404 for an unknown token", async () => {
    expect((await get("record/nope")).status).toBe(404);
  });
});

describe("the model's hints", () => {
  let claims: { id: string; quote: string }[];

  beforeEach(() => {
    claims = [];
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/translate")
          ? Response.json({ translated_text: "The wound can fester." })
          : Response.json({
              choices: [
                { message: { content: JSON.stringify({ covered: claims }) } },
              ],
            }),
      ),
    );
  });

  async function hinted(isDemo = false) {
    const session = newSession("hi", isDemo);
    await post(`s/${session.patient_token}/consent`, { recordOk: false });
    claims = [{ id: "infection", quote: "घाव पक सकता है" }];
    const res = await post(`s/${session.patient_token}/answers/risks`, {
      text: "घाव पक सकता है",
      source: "typed",
    });
    return { session, reply: await res.json() };
  }

  it("shows a paraphrase as a hint on the open point, stored with the answer, never Covered", async () => {
    const { session, reply } = await hinted();
    expect(reply.covered).toEqual([]);
    expect(reply).not.toHaveProperty("hints");
    const point = pointOf(
      await view(session.summary_token),
      "risks",
      "infection",
    );
    expect(point).toMatchObject({
      status: "to_discuss",
      hint: "घाव पक सकता है",
    });
    const body = await (
      await get(`record/${session.summary_token}/export.json`)
    ).json();
    expect(
      body.events.find((e: { type: string }) => e.type === "answer.saved")
        .payload,
    ).toContain('"hints":[{"pointId":"infection","quote":"घाव पक सकता है"}]');
  });

  it("keeps the latest hint for a point", async () => {
    const { session } = await hinted();
    claims = [{ id: "infection", quote: "टांके पक सकते हैं" }];
    await say(session.patient_token, "risks", "टांके पक सकते हैं");
    expect(
      pointOf(await view(session.summary_token), "risks", "infection").hint,
    ).toBe("टांके पक सकते हैं");
  });

  it("drops the hint once the point is Discussed in person", async () => {
    const { session } = await hinted();
    const cookie = await signIn("Dr. Mehta");
    await post(
      `record/${session.summary_token}/points/risks/infection/discussed`,
      {},
      cookie,
    );
    const point = pointOf(
      await view(session.summary_token),
      "risks",
      "infection",
    );
    expect(point.status).toBe("discussed");
    expect(point.hint).toBeUndefined();
  });

  it("drops the hint once a later answer covers the point", async () => {
    const { session } = await hinted();
    claims = [{ id: "infection", quote: "इन्फेक्शन हो सकता है" }];
    await say(session.patient_token, "risks", "इन्फेक्शन हो सकता है");
    const point = pointOf(
      await view(session.summary_token),
      "risks",
      "infection",
    );
    expect(point.status).toBe("covered");
    expect(point.hint).toBeUndefined();
  });

  it("gives no hint on a demo without the real check", async () => {
    const { session } = await hinted(true);
    expect(
      pointOf(await view(session.summary_token), "risks", "infection").hint,
    ).toBeUndefined();
  });
});

describe("in-person re-check", () => {
  it("saves the patient's words as Covered after the talk when the check hears the point", async () => {
    const session = await talked();
    const cookie = await signIn("Dr. Mehta");
    const res = await sayBack(
      session.summary_token,
      "open_cut",
      "they may have to do open surgery",
      cookie,
    );
    expect(await res.json()).toEqual({
      kind: "said_back",
      transcript: "they may have to do open surgery",
    });
    const point = pointOf(
      await view(session.summary_token, cookie),
      "risks",
      "open_cut",
    );
    expect(point).toMatchObject({
      status: "said_back",
      words: { inPerson: true, text: "they may have to do open surgery" },
    });
    const event = sessionEvents(db, session.id).at(-1);
    expect(event?.type).toBe("recheck.saved");
    expect(JSON.parse(event?.payload ?? "{}")).toMatchObject({
      kind: "said_back",
      pointId: "open_cut",
      byStaffId: staffId("Dr. Mehta"),
      checkKind: "keyword",
    });
    expect(
      (await sayBack(session.summary_token, "open_cut", "open surgery", cookie))
        .status,
    ).toBe(409);
  });

  it("keeps an attempt that misses the point as ask_again and leaves the point open", async () => {
    const session = await talked();
    const cookie = await signIn("Dr. Mehta");
    const res = await sayBack(
      session.summary_token,
      "open_cut",
      "something about the stitches later",
      cookie,
    );
    expect((await res.json()).kind).toBe("ask_again");
    const record = await view(session.summary_token, cookie);
    expect(pointOf(record, "risks", "open_cut").status).toBe("to_discuss");
    expect(
      record.transcript.filter((e) => e.kind === "patient" && e.inPerson),
    ).toHaveLength(1);
  });

  it("saves nothing for blank or one stray word", async () => {
    const session = await talked();
    const cookie = await signIn("Dr. Mehta");
    for (const text of ["", "hmm"]) {
      const res = await sayBack(
        session.summary_token,
        "open_cut",
        text,
        cookie,
      );
      expect((await res.json()).kind).toBe("unheard");
    }
    expect(db.prepare("SELECT COUNT(*) AS n FROM recheck").get()).toEqual({
      n: 0,
    });
  });

  it("refuses a point that is already Covered or does not exist", async () => {
    const session = await talked();
    const cookie = await signIn("Dr. Mehta");
    expect(
      (await sayBack(session.summary_token, "bleeding", "bleeding", cookie))
        .status,
    ).toBe(409);
    expect(
      (await sayBack(session.summary_token, "nope", "bleeding", cookie)).status,
    ).toBe(404);
  });

  it("saves Discussed in person as the surgeon's note, never as Covered", async () => {
    const session = await talked();
    const cookie = await signIn("Dr. Mehta");
    const res = await post(
      `record/${session.summary_token}/points/risks/open_cut/discussed`,
      {},
      cookie,
    );
    expect(res.status).toBe(204);
    const record = await view(session.summary_token, cookie);
    const point = pointOf(record, "risks", "open_cut");
    expect(point.status).toBe("discussed");
    expect(point.words).toBeUndefined();
    expect(point.note?.by).toBe("Dr. Mehta");
    expect(record.transcript.at(-1)).toMatchObject({
      kind: "discussed",
      by: "Dr. Mehta",
    });
  });

  it("records the patient's audio and its hash when a key is set and the patient said yes to recording", async () => {
    const session = await talked(true);
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/speech-to-text"))
        return Response.json({ transcript: "they may do open surgery" });
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                covered: [{ id: "open_cut", quote: "open surgery" }],
              }),
            },
          },
        ],
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const cookie = await signIn("Dr. Mehta");
    const res = await app.request(
      `/api/record/${session.summary_token}/points/risks/open_cut/said-back`,
      {
        method: "POST",
        headers: { "content-type": "audio/webm", cookie },
        body: new Uint8Array([1, 2, 3]),
      },
    );
    expect(await res.json()).toEqual({
      kind: "said_back",
      transcript: "they may do open surgery",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const clip = db
      .prepare("SELECT kind, sha256 FROM audio WHERE session_id = ?")
      .get(session.id) as { kind: string; sha256: string };
    expect(clip.kind).toBe("recheck");
    const payload = JSON.parse(
      sessionEvents(db, session.id).at(-1)?.payload ?? "",
    );
    expect(payload.clipSha256).toBe(clip.sha256);
    expect(payload.english).toBeUndefined();
    expect(payload.machineEnglish).toBe(false);
  });

  it("does not count a re-check quote that states another point of the part", async () => {
    const session = await talked(true);
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/translate")
          ? Response.json({ translated_text: "There can be bleeding." })
          : Response.json({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      covered: [{ id: "open_cut", quote: "खून बह सकता है" }],
                    }),
                  },
                },
              ],
            }),
      ),
    );
    const cookie = await signIn("Dr. Mehta");
    const res = await sayBack(
      session.summary_token,
      "open_cut",
      "खून बह सकता है",
      cookie,
    );
    expect(await res.json()).toMatchObject({ kind: "ask_again" });
  });

  it("listens with Sarvam on a demo session, but checks by key words only", async () => {
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ transcript: "they may do open surgery" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const demo = newSession("en", true);
    const res = await app.request(
      `/api/record/${demo.summary_token}/points/risks/open_cut/said-back`,
      {
        method: "POST",
        headers: { "content-type": "audio/webm" },
        body: new Uint8Array([1, 2, 3]),
      },
    );
    expect((await res.json()).kind).toBe("said_back");
    expect(
      fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname),
    ).toEqual(["/speech-to-text"]);
  });
});

describe("questions answered in person", () => {
  it("saves the time and the surgeon once", async () => {
    const session = await talked();
    const cookie = await signIn("Dr. Mehta");
    const [question] = (await view(session.summary_token)).questions;
    const path = `record/${session.summary_token}/questions/${question.id}/answered`;
    expect((await post(path, {}, cookie)).status).toBe(204);
    expect((await post(path, {}, cookie)).status).toBe(409);
    const record = await view(session.summary_token);
    expect(record.questions[0].answeredBy).toBe("Dr. Mehta");
    expect(sessionEvents(db, session.id).at(-1)?.type).toBe(
      "question.answered",
    );
  });
});

describe("close and sign", () => {
  it("refuses to close while a point or a question is open, and refuses a signature that is not a PNG", async () => {
    const session = await talked();
    const cookie = await signIn("Dr. Mehta");
    const close = (body: unknown) =>
      post(`record/${session.summary_token}/close`, body, cookie);
    expect((await close({ patient: PNG, surgeon: PNG })).status).toBe(409);
    await goOverEverything(session.summary_token, cookie);
    expect((await close({ patient: PNG })).status).toBe(400);
    expect(
      (await close({ patient: "data:image/png;base64,AAAA", surgeon: PNG }))
        .status,
    ).toBe(400);
    expect(
      (
        await close({
          patient: `data:image/png;base64,${"A".repeat(200_000)}`,
          surgeon: PNG,
        })
      ).status,
    ).toBe(400);
    expect(sessionById(db, session.id)?.closed_at).toBeUndefined();
  });

  it("saves both signatures, the close event and the seal together", async () => {
    const session = await talked();
    const cookie = await signIn("Dr. Mehta");
    await goOverEverything(session.summary_token, cookie);
    const res = await post(
      `record/${session.summary_token}/close`,
      { patient: PNG, surgeon: PNG },
      cookie,
    );
    expect(res.status).toBe(200);
    const row = sessionById(db, session.id);
    expect(row?.closed_by).toBe(staffId("Dr. Mehta"));
    expect(row?.closed_at).toBeDefined();
    const events = sessionEvents(db, session.id).slice(-3);
    expect(events.map((e) => e.type)).toEqual([
      "signature.saved",
      "signature.saved",
      "session.closed",
    ]);
    expect(JSON.parse(events[0].payload)).toEqual({
      signer: "patient",
      signerName: "Ramesh Kumar",
      sha256: sha256Hex(PNG),
    });
    const record = await view(session.summary_token, cookie);
    expect(record.canAct).toBe(false);
    expect(record.session.closedBy).toBe("Dr. Mehta");
    expect(record.signatures.map((s) => s.signer)).toEqual([
      "patient",
      "surgeon",
    ]);
    expect(JSON.stringify(record)).not.toMatch(/consent (was |is )?given/i);
  });

  it("refuses every patient and surgeon write after the close with 409", async () => {
    const session = await talked();
    const cookie = await signIn("Dr. Mehta");
    await goOverEverything(session.summary_token, cookie);
    await post(
      `record/${session.summary_token}/close`,
      { patient: PNG, surgeon: PNG },
      cookie,
    );
    const patient = session.patient_token;
    const summary = session.summary_token;
    const answerId = (
      db.prepare("SELECT MAX(id) AS id FROM answers").get() as { id: number }
    ).id;
    const writes: [string, unknown][] = [
      [`s/${patient}/start`, { language: "en", voice: "ishita" }],
      [`s/${patient}/consent`, { recordOk: true }],
      [`s/${patient}/answers/recovery`, { text: "pain", source: "typed" }],
      [`s/${patient}/answers/${answerId}/undo`, {}],
      [
        `record/${summary}/points/about/removal/said-back`,
        { text: "take out", source: "typed" },
      ],
      [`record/${summary}/points/about/removal/discussed`, {}],
      [`record/${summary}/questions/1/answered`, {}],
      [`record/${summary}/close`, { patient: PNG, surgeon: PNG }],
    ];
    const before = sessionEvents(db, session.id).length;
    for (const [path, body] of writes) {
      const res = await post(path, body, cookie);
      expect([path, res.status]).toEqual([path, 409]);
    }
    expect(sessionEvents(db, session.id)).toHaveLength(before);
  });

  it("refuses an event on a closed session even past the route checks", async () => {
    const session = newSession();
    db.prepare(
      "UPDATE sessions SET closed_at = ?, closed_by = ? WHERE id = ?",
    ).run(new Date().toISOString(), staffId("Dr. Mehta"), session.id);
    expect(() =>
      appendEvent(db, session.id, "answer.taken_back", { answerId: 1 }),
    ).toThrow(SessionClosedError);
  });
});

const CODE = "246810";

async function withCode(sessionId: string) {
  db.prepare("UPDATE sessions SET otp_hash = ? WHERE id = ?").run(
    await hashPin(CODE),
    sessionId,
  );
}

describe("declined and older records", () => {
  it("lists a declined conversation as declined for the surgeon, read only", async () => {
    const session = await talked();
    expect((await post(`s/${session.patient_token}/decline`, {})).status).toBe(
      204,
    );
    const cookie = await signIn("Dr. Mehta");
    const home = SurgeonSessionSchema.array().parse(
      await (await get("surgeon/sessions", cookie)).json(),
    );
    expect(home.find((s) => s.id === session.id)?.status).toBe("declined");
    const record = await view(session.summary_token, cookie);
    expect(record.canAct).toBe(false);
    expect(record.session.declinedAt).toBeDefined();
  });

  it("shows a record closed before the e-consent wording as signed for the talk", async () => {
    const session = await talked();
    const cookie = await signIn("Dr. Mehta");
    await goOverEverything(session.summary_token, cookie);
    appendEvent(db, session.id, "session.closed", {
      closedBy: staffId("Dr. Mehta"),
      closedAt: new Date().toISOString(),
    });
    db.prepare("UPDATE sessions SET closed_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      session.id,
    );
    expect((await view(session.summary_token, cookie)).session.signedAs).toBe(
      "talk",
    );
  });
});

describe("the patient's code and identity at the close", () => {
  it("unlocks the patient's pad only with the patient's own code, and spends no try once it is entered", async () => {
    const session = await talked();
    await withCode(session.id);
    const cookie = await signIn("Dr. Mehta");
    const check = (code: string) =>
      post(`record/${session.summary_token}/patient-code`, { code }, cookie);
    const signCode = async () =>
      (await view(session.summary_token, cookie)).session.signCode;
    expect(await signCode()).toBe("needed");
    const short = await check("12345");
    expect(short.status).toBe(400);
    expect(await short.json()).toEqual({ error: "Send the 6-digit code." });
    const wrong = await check("111111");
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toMatchObject({ triesLeft: MAX_CODE_TRIES - 1 });
    expect((await check(CODE)).status).toBe(204);
    expect(await signCode()).toBe("entered");
    const entered = sessionEvents(db, session.id).filter(
      (e) => e.type === "patient.code_entered",
    );
    expect(entered.map((e) => JSON.parse(e.payload))).toEqual([
      { byStaffId: staffId("Dr. Mehta") },
    ]);
    for (let i = 0; i < MAX_CODE_TRIES; i++)
      expect((await check("111111")).status).toBe(204);
    expect(sessionById(db, session.id)?.otp_fails).toBe(0);
  });

  it("locks after too many wrong codes, for the link too, and a new code asks for it again", async () => {
    const session = await talked();
    await withCode(session.id);
    const cookie = await signIn("Dr. Mehta");
    const check = (code: string) =>
      post(`record/${session.summary_token}/patient-code`, { code }, cookie);
    for (let i = 0; i < MAX_CODE_TRIES - 1; i++)
      expect((await check("111111")).status).toBe(401);
    expect((await check("111111")).status).toBe(423);
    expect((await check(CODE)).status).toBe(423);
    expect(
      (await post(`s/${session.patient_token}/otp`, { code: CODE })).status,
    ).toBe(423);
  });

  it("refuses the close until the patient's code is entered, and again after a new code", async () => {
    const session = await talked();
    await withCode(session.id);
    const cookie = await signIn("Dr. Mehta");
    await goOverEverything(session.summary_token, cookie);
    const close = () =>
      post(
        `record/${session.summary_token}/close`,
        { patient: PNG, surgeon: PNG },
        cookie,
      );
    const refused = await close();
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: "The patient types their code before signing.",
    });
    await post(
      `record/${session.summary_token}/patient-code`,
      { code: CODE },
      cookie,
    );
    appendEvent(db, session.id, "otp.reset", {});
    expect((await close()).status).toBe(409);
    await post(
      `record/${session.summary_token}/patient-code`,
      { code: CODE },
      cookie,
    );
    expect((await close()).status).toBe(200);
    expect(sessionById(db, session.id)?.closed_at).toBeDefined();
  });

  it("needs the surgeon's in-person identity check when the spoken code did not match", async () => {
    const session = await talked();
    const code = sessionById(db, session.id)?.id_code ?? "0000";
    for (const step of [1, 2]) {
      const wrong = String((Number(code) + step) % 10_000).padStart(4, "0");
      await post(`s/${session.patient_token}/identity`, {
        text: `Ramesh Kumar ${wrong.split("").join(" ")}`,
        source: "typed",
      });
    }
    const cookie = await signIn("Dr. Mehta");
    await goOverEverything(session.summary_token, cookie);
    const record = await view(session.summary_token, cookie);
    expect(record.session.identity?.matched).toBe(false);
    const close = (body: object) =>
      post(
        `record/${session.summary_token}/close`,
        { patient: PNG, surgeon: PNG, ...body },
        cookie,
      );
    expect((await close({})).status).toBe(409);
    expect(sessionById(db, session.id)?.closed_at).toBeUndefined();
    expect((await close({ identityChecked: true })).status).toBe(200);
    const confirmed = sessionEvents(db, session.id).find(
      (e) => e.type === "identity.confirmed",
    );
    expect(JSON.parse(confirmed?.payload ?? "{}")).toEqual({
      byStaffId: staffId("Dr. Mehta"),
    });
  });

  it("does not ask for the identity check when the code matched", async () => {
    const session = await talked();
    const code = sessionById(db, session.id)?.id_code ?? "";
    await post(`s/${session.patient_token}/identity`, {
      text: `Ramesh Kumar ${code.split("").join(" ")}`,
      source: "typed",
    });
    const cookie = await signIn("Dr. Mehta");
    await goOverEverything(session.summary_token, cookie);
    expect(
      (
        await post(
          `record/${session.summary_token}/close`,
          { patient: PNG, surgeon: PNG },
          cookie,
        )
      ).status,
    ).toBe(200);
  });
});

describe("Verify", () => {
  async function closedDemo() {
    const demo = await post("demo", {});
    const { patientToken, summaryToken, otp } = await demo.json();
    await post(`s/${patientToken}/consent`, { recordOk: false });
    await say(patientToken, "risks", "खून बह सकता है");
    await goOverEverything(summaryToken);
    await post(`record/${summaryToken}/patient-code`, { code: otp });
    const closed = await post(`record/${summaryToken}/close`, {
      patient: PNG,
      surgeon: PNG,
    });
    expect(closed.status).toBe(200);
    return summaryToken as string;
  }

  async function verify(token: string) {
    const res = await get(`verify/${token}`);
    expect(res.status).toBe(200);
    return VerifySchema.parse(await res.json());
  }

  it("shows every step unchanged on an untouched record, with the final hash", async () => {
    const token = await closedDemo();
    const result = await verify(token);
    expect(result.ok).toBe(true);
    expect(result.steps.every((s) => !s.changed)).toBe(true);
    expect(result.steps.at(-1)?.type).toBe("session.closed");
    expect(result.finalHash).toBe(result.steps.at(-1)?.hash);
    expect(result.files.map((f) => [f.kind, f.detail])).toEqual([
      ["signature", "patient"],
      ["signature", "surgeon"],
    ]);
  });

  it("names the changed step after Simulate tamper, and Undo the tamper restores it", async () => {
    const token = await closedDemo();
    const tamper = await post(`verify/${token}/tamper`, {});
    const { seq } = await tamper.json();
    const changed = await verify(token);
    expect(changed.ok).toBe(false);
    expect(changed.steps.filter((s) => s.changed).map((s) => s.seq)).toEqual([
      seq,
    ]);
    expect(changed.steps.find((s) => s.seq === seq)?.type).toBe("answer.saved");
    await post(`verify/${token}/tamper`, {});
    expect((await verify(token)).ok).toBe(false);
    const undo = await post(`verify/${token}/undo`, {});
    expect(await undo.json()).toEqual({ restored: 1 });
    expect((await verify(token)).ok).toBe(true);
  });

  it("refuses Simulate tamper on a real session", async () => {
    const session = await talked();
    const res = await post(`verify/${session.summary_token}/tamper`, {});
    expect(res.status).toBe(403);
    expect(
      (await post(`verify/${session.summary_token}/undo`, {})).status,
    ).toBe(403);
    expect((await verify(session.summary_token)).ok).toBe(true);
  });

  it("shows a changed clip and the step that names it", async () => {
    const session = newSession("en", true);
    await post(`s/${session.patient_token}/consent`, { recordOk: true });
    const data = Buffer.from("voice");
    db.transaction(() => {
      const id = db
        .prepare(
          "INSERT INTO audio (session_id, kind, mime, data, sha256, created_at) VALUES (?, 'recheck', 'audio/webm', ?, ?, ?)",
        )
        .run(
          session.id,
          data,
          sha256Hex(data),
          new Date().toISOString(),
        ).lastInsertRowid;
      appendEvent(db, session.id, "recheck.saved", {
        recheckId: Number(id),
        clipSha256: sha256Hex(data),
      });
    })();
    expect((await verify(session.summary_token)).ok).toBe(true);
    db.prepare("UPDATE audio SET data = ? WHERE session_id = ?").run(
      Buffer.from("Voice"),
      session.id,
    );
    const result = await verify(session.summary_token);
    expect(result.files.map((f) => f.changed)).toEqual([true]);
    expect(result.steps.at(-1)?.changed).toBe(true);
  });

  it("shows a changed signature", async () => {
    const token = await closedDemo();
    db.prepare("UPDATE signatures SET image = ? WHERE signer = 'surgeon'").run(
      `${PNG}A`,
    );
    const result = await verify(token);
    expect(result.ok).toBe(false);
    expect(result.files.find((f) => f.detail === "surgeon")?.changed).toBe(
      true,
    );
  });

  it.each([
    [false, false, true],
    [true, false, false],
    [true, true, true],
  ])(
    "labels an English line saved before the flag (demo %s, real check %s) as machine-made: %s",
    async (isDemo, realCheck, machine) => {
      const session = newSession("hi", isDemo);
      db.prepare("UPDATE sessions SET real_check = ? WHERE id = ?").run(
        realCheck ? 1 : 0,
        session.id,
      );
      await post(`s/${session.patient_token}/consent`, { recordOk: false });
      const { id } = await say(session.patient_token, "risks", "खून बह सकता है");
      // The record takes an answer's last saved line, so this stands in for an event from before the flag.
      appendEvent(db, session.id, "answer.saved", {
        answerId: id,
        english: "Bleeding.",
      });
      const record = await view(session.summary_token);
      expect(pointOf(record, "risks", "bleeding").words).toMatchObject({
        english: "Bleeding.",
        machine,
      });
    },
  );

  it("exports the events and the final hash as JSON", async () => {
    const token = await closedDemo();
    const res = await get(`record/${token}/export.json`);
    expect(res.headers.get("content-disposition")).toMatch(
      /attachment; filename="HSP-[A-Z0-9]{8}-record\.json"/,
    );
    const body = await res.json();
    expect(body.unchanged).toBe(true);
    expect(body.finalHash).toBe(body.events.at(-1).hash);
    expect(body.status).toBe(
      "Closed and signed by both: this is the patient's consent.",
    );
  });

  it("calls an open record an unsigned draft in the export", async () => {
    const session = await talked();
    const body = await (
      await get(`record/${session.summary_token}/export.json`)
    ).json();
    expect(body.englishNote).toBeUndefined();
    expect(body.status).toBe(
      "Unsigned draft. Not a consent until the patient and surgeon both sign.",
    );
  });
});
