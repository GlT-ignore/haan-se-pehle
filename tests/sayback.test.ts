import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../server/db.ts";
import { sha256Hex } from "../server/record.ts";
import { apiRoutes } from "../server/routes.ts";
import { newSession } from "./counselor-helpers.ts";
import {
  ConsentHeardSchema,
  HeardSchema,
  PatientViewSchema,
  UndoneSchema,
  type Language,
} from "../shared/schema.ts";

let dir: string;
let db: Database.Database;
let app: Hono;

beforeEach(() => {
  vi.stubEnv("SARVAM_API_KEY", undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-sayback-"));
  db = openDb(dir);
  app = new Hono();
  app = mount();
});

function mount(dailySarvamCalls = 1000): Hono {
  const root = new Hono();
  root.route(
    "/api",
    apiRoutes(db, {
      ttlDays: 7,
      dailySessionCap: 100,
      dailySarvamCalls,
      demoSessionCalls: 20,
      demoDailyCalls: 100,
    }),
  );
  return root;
}

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function post(path: string, body: unknown) {
  return app.request(`/api/s/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function session(
  language = "hi",
  recordOk: boolean | "unanswered" = false,
): Promise<string> {
  const { patientToken } = newSession(db, {
    patientName: "Ramesh",
    language: language as Language,
  });
  if (recordOk !== "unanswered")
    await post(`${patientToken}/consent`, { recordOk });
  return patientToken;
}

function turnsUsed(token: string): number {
  const row = db
    .prepare("SELECT speech_calls FROM sessions WHERE patient_token = ?")
    .get(token) as { speech_calls: number };
  return row.speech_calls;
}

async function answer(token: string, text: string, part = "risks") {
  return post(`${token}/answers/${part}`, { text, source: "typed" });
}

async function undo(token: string, id: number) {
  return post(`${token}/answers/${id}/undo`, {});
}

async function sayBack(token: string, text: string, part = "risks") {
  return (await answer(token, text, part)).json();
}

describe("answers", () => {
  it("checks the words at once and uses a try", async () => {
    const token = await session();
    const res = await answer(token, "bleeding aur infection ho sakta hai");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      heard: true,
      id: 1,
      transcript: "bleeding aur infection ho sakta hai",
      tryNo: 1,
      covered: ["bleeding", "infection"],
      missed: ["bile_leak", "open_cut"],
      questions: [],
      done: false,
    });
  });

  it("keeps points covered across tries and finishes when all are covered", async () => {
    const token = await session();
    await sayBack(token, "bleeding aur infection ho sakta hai");
    const second = await sayBack(
      token,
      "pitt leak ho sakta hai aur bada chira lag sakta hai",
    );
    expect(second).toMatchObject({
      tryNo: 2,
      covered: ["bleeding", "infection", "bile_leak", "open_cut"],
      missed: [],
      done: true,
    });
    expect((await answer(token, "khoon")).status).toBe(409);
  });

  it("finishes after three tries and leaves the rest to discuss", async () => {
    const token = await session();
    await sayBack(token, "bleeding ho sakta hai");
    await sayBack(token, "bleeding ho sakta hai");
    const third = await sayBack(token, "bleeding ho sakta hai");
    expect(third).toMatchObject({ tryNo: 3, done: true });
    expect(third.missed).toEqual(["infection", "bile_leak", "open_cut"]);
    expect((await answer(token, "infection")).status).toBe(409);
  });

  it("treats a lone word with no point as unheard and saves nothing", async () => {
    const token = await session();
    expect(await (await answer(token, "haan")).json()).toEqual({
      heard: false,
    });
    expect(await (await answer(token, "")).json()).toEqual({ heard: false });
    expect(db.prepare("SELECT 1 FROM answers").all()).toEqual([]);
  });

  it("returns a question about one point with that point as its topic", async () => {
    const token = await session();
    expect(
      await sayBack(token, "bleeding ho sakta hai. bile leak kya hai?"),
    ).toMatchObject({
      covered: ["bleeding"],
      questions: [{ text: "bile leak kya hai?", topic: "bile_leak" }],
    });
    const rows = db.prepare("SELECT text FROM questions").all();
    expect(rows).toEqual([{ text: "bile leak kya hai?" }]);
  });

  it("drops the questions of an answer the patient takes back", async () => {
    const token = await session();
    const heard = await sayBack(token, "kitne din ki chhutti hogi");
    expect(db.prepare("SELECT text FROM questions").all()).toEqual([
      { text: "kitne din ki chhutti hogi" },
    ]);
    await undo(token, heard.id);
    expect(db.prepare("SELECT * FROM questions").all()).toEqual([]);
  });

  it("checks a Telugu answer", async () => {
    const token = await session("te");
    expect(await sayBack(token, "బ్లీడింగ్ అవ్వచ్చు, ఇన్ఫెక్షన్ రావచ్చు.")).toMatchObject({
      covered: ["bleeding", "infection"],
    });
  });

  it("refuses an answer before the recording question is answered", async () => {
    const token = await session("hi", "unanswered");
    expect((await answer(token, "khoon")).status).toBe(409);
  });

  it.each([
    ["an unknown part", "x", "khoon", 404],
    ["a form post", "risks", undefined, 415],
  ])("refuses %s", async (_name, part, text, status) => {
    const token = await session();
    const res =
      text === undefined
        ? await app.request(`/api/s/${token}/answers/${part}`, {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: "text=khoon",
          })
        : await answer(token, text, part);
    expect(res.status).toBe(status);
  });

  it("answers an unknown link with a 404", async () => {
    expect((await answer("not-a-real-token", "khoon")).status).toBe(404);
  });

  it("refuses audio when no Sarvam key is set", async () => {
    const token = await session();
    const res = await app.request(`/api/s/${token}/answers/risks`, {
      method: "POST",
      headers: { "content-type": "audio/webm" },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(res.status).toBe(400);
  });

  it("stops after the session's listening turns are used", async () => {
    const token = await session();
    const statuses: number[] = [];
    for (let i = 0; i < 81; i++)
      statuses.push((await answer(token, "hmm")).status);
    expect(statuses.slice(0, 80).every((s) => s === 200)).toBe(true);
    expect(statuses[80]).toBe(429);
  });

  it("spends no turn on blank text", async () => {
    const token = await session();
    await answer(token, "   ");
    expect(turnsUsed(token)).toBe(0);
  });

  it("refuses a content type that only looks like a known key", async () => {
    const token = await session();
    const res = await app.request(`/api/s/${token}/answers/risks`, {
      method: "POST",
      headers: { "content-type": "constructor" },
      body: "x",
    });
    expect(res.status).toBe(415);
  });

  it("caps a JSON body far below the audio limit", async () => {
    const token = await session();
    const res = await app.request(`/api/s/${token}/answers/risks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(20_000), source: "typed" }),
    });
    expect(res.status).toBe(413);
  });

  it("takes 2000 Telugu characters as typed text", async () => {
    const token = await session("te");
    const res = await answer(token, "బ్లీడింగ్ ".repeat(200).slice(0, 2000));
    expect(res.status).toBe(200);
  });
});

describe("Not what I said", () => {
  it("sends replies the client schemas accept", async () => {
    const token = await session();
    const heard = await (await answer(token, "khoon beh sakta hai")).json();
    expect(HeardSchema.safeParse(heard).success).toBe(true);
    const undone = await (await undo(token, heard.id)).json();
    expect(UndoneSchema.safeParse(undone).success).toBe(true);
    const unsure = await session("hi", "unanswered");
    const consent = await post(`${unsure}/consent`, {
      text: "haan",
      source: "browser",
    });
    expect(ConsentHeardSchema.safeParse(await consent.json()).success).toBe(
      true,
    );
  });

  it("takes the answer back without using a try", async () => {
    const token = await session();
    const first = await sayBack(token, "bleeding ho sakta hai");
    expect(await (await undo(token, first.id)).json()).toEqual({
      covered: [],
      missed: ["bleeding", "infection", "bile_leak", "open_cut"],
      typing: false,
    });
    expect((await sayBack(token, "infection ho sakta hai")).tryNo).toBe(1);
  });

  it("keeps what earlier answers covered", async () => {
    const token = await session();
    await sayBack(token, "bleeding ho sakta hai");
    const second = await sayBack(token, "infection ho sakta hai");
    expect((await (await undo(token, second.id)).json()).covered).toEqual([
      "bleeding",
    ]);
  });

  it("takes back an answer only once", async () => {
    const token = await session();
    const heard = await sayBack(token, "khoon");
    await undo(token, heard.id);
    expect((await undo(token, heard.id)).status).toBe(409);
  });

  it("takes back only the latest answer in its part", async () => {
    const token = await session();
    const first = await sayBack(token, "khoon");
    await sayBack(token, "infection ho sakta hai");
    expect((await undo(token, first.id)).status).toBe(409);
  });

  it("refuses an answer id from another session", async () => {
    const first = await session();
    const heard = await sayBack(first, "khoon");
    const other = await session();
    expect((await undo(other, heard.id)).status).toBe(409);
  });

  it("opens a finished part again when its last answer is taken back", async () => {
    const token = await session();
    await sayBack(token, "khoon");
    await sayBack(token, "khoon");
    const third = await sayBack(token, "khoon");
    expect(third.done).toBe(true);
    await undo(token, third.id);
    expect((await sayBack(token, "infection")).tryNo).toBe(3);
  });

  it("spends no listening turn", async () => {
    const token = await session();
    const heard = await sayBack(token, "khoon");
    const used = turnsUsed(token);
    await undo(token, heard.id);
    expect(turnsUsed(token)).toBe(used);
  });

  it("sends the patient to the typing box from the third answer taken back in a part", async () => {
    const token = await session();
    const replies = [];
    for (let i = 0; i < 4; i++) {
      const heard = await sayBack(token, "khoon beh sakta hai");
      replies.push(await (await undo(token, heard.id)).json());
    }
    expect(replies.map((r) => r.typing)).toEqual([false, false, true, true]);
    const other = await sayBack(token, "camera se karenge", "about");
    expect((await (await undo(token, other.id)).json()).typing).toBe(false);
  });
});

describe("after a reload", () => {
  it("brings back the patient's own words and saved questions, without a taken-back answer", async () => {
    const token = await session();
    const kept = await sayBack(
      token,
      "bleeding ho sakta hai. bile leak kya hai?",
    );
    const taken = await sayBack(token, "kitne din ki chhutti hogi");
    await undo(token, taken.id);
    const view = PatientViewSchema.parse(
      await (await app.request(`/api/s/${token}`)).json(),
    );
    expect(view.said).toEqual([{ id: kept.id, words: kept.transcript }]);
    expect(view.questions).toEqual(["bile leak kya hai?"]);
  });
});

describe("spoken recording choice", () => {
  it.each([
    ["haan", true],
    ["hmm", undefined],
    ["haan?", undefined],
    ["I am not okay with that", false],
    ["వద్దు", false],
    ["nahin", false],
  ])("reads %j", async (text, recordOk) => {
    const token = await session("hi", "unanswered");
    const res = await post(`${token}/consent`, { text, source: "browser" });
    expect(await res.json()).toEqual(
      recordOk === undefined
        ? { understood: false }
        : { understood: true, recordOk },
    );
    // Only a yes is saved; a no waits for the patient to confirm the stop on screen.
    const saved = db
      .prepare("SELECT record_ok FROM sessions WHERE patient_token = ?")
      .get(token) as { record_ok: number | null };
    expect(saved.record_ok).toBe(recordOk === true ? 1 : null);
  });

  it("spends no turn once the choice is saved", async () => {
    const token = await session("hi", true);
    const res = await post(`${token}/consent`, {
      text: "nahin",
      source: "browser",
    });
    expect(res.status).toBe(409);
    expect(turnsUsed(token)).toBe(0);
  });
});

describe("with a Sarvam key", () => {
  const AUDIO = new Uint8Array([7, 7, 7, 7]);
  let transcript: string;
  let sttStatus: number;
  let modelQuestions: string[];
  let modelCovered: { id: string; quote: string }[];
  let translateStatus: number;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    transcript = "khoon beh sakta hai. Bada. Chira lag sakta hai";
    sttStatus = 200;
    modelQuestions = [];
    modelCovered = [
      { id: "bleeding", quote: "khoon beh sakta hai" },
      { id: "open_cut", quote: "bada chira" },
    ];
    translateStatus = 200;
    vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url) => {
      const path = new URL(String(url)).pathname;
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status });
      if (path === "/speech-to-text")
        return json({ transcript, language_code: "hi-IN" }, sttStatus);
      if (path === "/translate")
        return json({ translated_text: " Blood can flow. " }, translateStatus);
      // The keyword check cannot read "bada chira" across the sentence end, so open_cut proves the quote was used.
      return json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                covered: modelCovered,
                english: "The model's own English, never kept.",
                questions: modelQuestions,
              }),
            },
          },
        ],
      });
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  const called = (path: string) =>
    fetchMock.mock.calls.filter(
      ([url]) => new URL(String(url)).pathname === path,
    );

  async function sendAudio(
    token: string,
    body: Uint8Array<ArrayBuffer> = AUDIO,
  ) {
    return app.request(`/api/s/${token}/answers/risks`, {
      method: "POST",
      headers: { "content-type": "audio/webm;codecs=opus" },
      body,
    });
  }

  it("turns audio into words and checks them with the model, with no read-back voice", async () => {
    const token = await session("hi", true);
    const heard = await (await sendAudio(token)).json();
    expect(heard).toMatchObject({
      heard: true,
      id: 1,
      transcript: "khoon beh sakta hai. Bada. Chira lag sakta hai",
      covered: ["bleeding", "open_cut"],
    });
    expect(called("/text-to-speech")).toHaveLength(0);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("saves only the questions in the patient's words, never one the model adds", async () => {
    transcript = "khoon beh sakta hai. kitne din ki chhutti milegi?";
    modelQuestions = ["keyhole क्या है?"];
    const token = await session("hi", true);
    const heard = await (await sendAudio(token)).json();
    expect(heard.questions).toEqual([{ text: "kitne din ki chhutti milegi?" }]);
    expect(db.prepare("SELECT text FROM questions").all()).toEqual([
      { text: "kitne din ki chhutti milegi?" },
    ]);
  });

  it("listens in the session's language", async () => {
    const token = await session("te", "unanswered");
    await post(`${token}/start`, { language: "te", voice: "ashutosh" });
    await post(`${token}/consent`, { recordOk: false });
    await sendAudio(token);
    const [, sttInit] = called("/speech-to-text")[0];
    expect((sttInit?.body as FormData).get("language_code")).toBe("te-IN");
  });

  it.each([
    [true, 1],
    [false, 0],
  ])("keeps the patient's audio only when recordOk is %s", async (ok, kept) => {
    const token = await session("hi", ok);
    const heard = await (await sendAudio(token)).json();
    expect(heard).toMatchObject({ heard: true });
    const rows = db
      .prepare("SELECT sha256 FROM audio WHERE kind = 'patient'")
      .all() as { sha256: string }[];
    expect(rows).toHaveLength(kept);
    expect(db.prepare("SELECT transcript FROM answers").all()).toEqual([
      { transcript: "khoon beh sakta hai. Bada. Chira lag sakta hai" },
    ]);
    const saved = db
      .prepare("SELECT payload FROM events WHERE type = 'answer.saved'")
      .get() as { payload: string };
    expect(JSON.parse(saved.payload).clipSha256).toBe(
      ok ? sha256Hex(AUDIO) : undefined,
    );
    if (ok) expect(rows[0].sha256).toBe(sha256Hex(AUDIO));
  });

  it("answers 502 and saves nothing when speech to text fails", async () => {
    sttStatus = 500;
    const token = await session("hi", false);
    expect((await sendAudio(token)).status).toBe(502);
    expect(db.prepare("SELECT 1 FROM answers").all()).toEqual([]);
  });

  it("calls nobody and spends no turn for an empty recording", async () => {
    const token = await session("hi", false);
    const res = await sendAudio(token, new Uint8Array());
    expect(await res.json()).toEqual({ heard: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(turnsUsed(token)).toBe(0);
  });

  it("reads a spoken recording choice", async () => {
    transcript = "haan";
    const token = await session("hi", "unanswered");
    const res = await app.request(`/api/s/${token}/consent`, {
      method: "POST",
      headers: { "content-type": "audio/webm" },
      body: AUDIO,
    });
    expect(await res.json()).toEqual({ understood: true, recordOk: true });
  });

  it.each([
    [
      "a point with no quote",
      "Bada. Chira lag sakta hai",
      [["open_cut", ""]],
      [],
    ],
    [
      "a quote the patient never said",
      "Bada. Chira lag sakta hai",
      [["open_cut", "bada chira lagega"]],
      [],
    ],
    [
      "a quote inside a question",
      "Bada. Chira lag sakta hai kya?",
      [["open_cut", "bada chira lag sakta hai"]],
      [],
    ],
    [
      "a quote in a denied answer",
      "Bada. Chira lag sakta hai, mujhe nahi lagta",
      [["open_cut", "bada chira lag sakta hai"]],
      [],
    ],
    [
      "a quote that is only part of a word",
      "Bada. Chira lag sakta hai",
      [["open_cut", "ada chira"]],
      [],
    ],
    [
      "the sugar medicine question counted as bleeding",
      "क्या मैं ऑपरेशन से पहले अपनी शुगर की दवा ले सकता हूँ?",
      [["bleeding", "शुगर की दवा"]],
      [],
    ],
    [
      "a quote with only another point's cue words",
      "khoon beh sakta hai",
      [["infection", "khoon beh sakta hai"]],
      [],
    ],
    [
      "one quote given for two points",
      "Bada. Chira lag sakta hai",
      [
        ["open_cut", "bada chira"],
        ["bile_leak", "bada chira"],
      ],
      [],
    ],
    ["a denied point", "bleeding nahi hoga", [["bleeding", "bleeding"]], []],
    [
      "an only asked point",
      "khoon beh sakta hai. infection kab hota hai?",
      [
        ["bleeding", "khoon beh sakta hai"],
        ["infection", "infection kab hota hai"],
      ],
      ["bleeding"],
    ],
  ])("counts no model point for %s", async (_label, said, claims, expected) => {
    transcript = said;
    modelCovered = claims.map(([id, quote]) => ({ id, quote }));
    const token = await session("hi", false);
    const heard = await (await sendAudio(token)).json();
    expect(heard.covered).toEqual(expected);
  });

  it("counts no point for an answer about another part", async () => {
    transcript = "गॉलब्लैडर निकाल देंगे, छोटे छेद करके, और मुझे बेहोश करेंगे।";
    modelCovered = [
      { id: "pain", quote: "some pain in the belly or shoulder is common" },
      { id: "back_to_work", quote: "back to work in one to two weeks" },
    ];
    const token = await session("hi", false);
    const res = await app.request(`/api/s/${token}/answers/recovery`, {
      method: "POST",
      headers: { "content-type": "audio/webm" },
      body: AUDIO,
    });
    expect((await res.json()).covered).toEqual([]);
  });

  it("leaves a point the key words state To discuss when the model does not quote it", async () => {
    transcript = "khoon beh sakta hai aur bada. Chira lag sakta hai";
    modelCovered = [{ id: "open_cut", quote: "Bada. Chira." }];
    const token = await session("hi", false);
    const heard = await (await sendAudio(token)).json();
    expect(heard.covered).toEqual(["open_cut"]);
  });

  function savedEnglish(): unknown {
    const saved = db
      .prepare("SELECT payload FROM events WHERE type = 'answer.saved'")
      .get() as { payload: string };
    return JSON.parse(saved.payload).english;
  }

  it("takes the English line from the translate model, at one more paid call", async () => {
    const token = await session("hi", false);
    await sendAudio(token);
    expect(savedEnglish()).toBe("Blood can flow.");
    const [, init] = called("/translate")[0];
    expect(JSON.parse(String(init?.body))).toMatchObject({
      input: "khoon beh sakta hai. Bada. Chira lag sakta hai",
      source_language_code: "hi-IN",
      target_language_code: "en-IN",
      model: "sarvam-translate:v1",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("stores no English line for an English answer, with no translate call", async () => {
    const token = await session("en", "unanswered");
    await post(`${token}/start`, { language: "en", voice: "ishita" });
    await post(`${token}/consent`, { recordOk: false });
    await sendAudio(token);
    expect(savedEnglish()).toBeUndefined();
    expect(called("/translate")).toHaveLength(0);
  });

  it("marks the saved English line as the translate model's", async () => {
    await sendAudio(await session("hi", false));
    const saved = db
      .prepare("SELECT payload FROM events WHERE type = 'answer.saved'")
      .get() as { payload: string };
    expect(JSON.parse(saved.payload)).toMatchObject({
      english: "Blood can flow.",
      machineEnglish: true,
    });
  });

  it("stores no English line when the translate call fails", async () => {
    translateStatus = 500;
    const token = await session("hi", false);
    expect((await sendAudio(token)).status).toBe(200);
    expect(savedEnglish()).toBeUndefined();
  });

  it("stores no English line when the day's calls run out before the translate", async () => {
    app = mount(2);
    const token = await session("hi", false);
    const heard = await (await sendAudio(token)).json();
    expect(heard.covered).toEqual(["bleeding", "open_cut"]);
    expect(savedEnglish()).toBeUndefined();
    expect(called("/translate")).toHaveLength(0);
  });

  // sarvam-translate:v1 takes 2,000 characters; mayura:v1 only 1,000.
  it.each([
    [1500, "Blood can flow."],
    [2001, undefined],
  ])("translates an answer of %i characters: %s", async (length, english) => {
    transcript = "khoon beh sakta hai ".padEnd(length, "bahut ");
    await sendAudio(await session("hi", false));
    expect(savedEnglish()).toBe(english);
    expect(called("/translate")).toHaveLength(english ? 1 : 0);
  });

  async function config() {
    return (await app.request("/api/config")).json();
  }

  it("goes keyless for the day once the server's Sarvam calls are used up", async () => {
    app = mount(3);
    const token = await session("hi", false);
    expect((await config()).stt).toBe("sarvam");
    // One spoken Hindi answer costs three calls: speech to text, the check and the English line.
    await sendAudio(token);
    expect(await config()).toEqual({
      stt: "keyless",
      check: "keyless",
    });
    const refused = await sendAudio(token);
    expect(refused.status).toBe(503);
    expect(await refused.json()).toMatchObject({ keyless: true });
    const typed = await sayBack(token, "bleeding ho sakta hai");
    expect(typed.covered).toEqual(["bleeding", "open_cut"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("uses the keyword check when only speech to text fits in today's calls", async () => {
    app = mount(1);
    const token = await session("hi", false);
    const heard = await (await sendAudio(token)).json();
    expect(heard).toMatchObject({ heard: true, covered: ["bleeding"] });
    expect(called("/speech-to-text")).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
