import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../server/db.ts";
import { apiRoutes } from "../server/routes.ts";
import {
  ConfirmedSchema,
  ConsentHeardSchema,
  HeardSchema,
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
    apiRoutes(db, { ttlDays: 7, dailySessionCap: 100, dailySarvamCalls }),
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
  const res = await app.request("/api/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ patientName: "Ramesh", language }),
  });
  const { patientToken } = await res.json();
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

async function confirm(token: string, id: number, body: unknown) {
  return post(`${token}/answers/${id}/confirm`, body);
}

async function sayBack(token: string, text: string) {
  const heard = await (await answer(token, text)).json();
  return (await confirm(token, heard.id, { right: true })).json();
}

describe("answers", () => {
  it("reads back the words and waits for the patient before using a try", async () => {
    const token = await session();
    const res = await answer(token, "bleeding aur infection ho sakta hai");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      heard: true,
      id: 1,
      transcript: "bleeding aur infection ho sakta hai",
      readback: false,
    });
    expect(await (await confirm(token, 1, { right: true })).json()).toEqual({
      understood: true,
      right: true,
      tryNo: 1,
      covered: ["bleeding", "infection"],
      missed: ["bile_leak", "open_cut"],
      questions: [],
      done: false,
    });
  });

  it("asks again without a try when the read-back was wrong", async () => {
    const token = await session();
    const first = await (await answer(token, "bleeding ho sakta hai")).json();
    expect(
      await (await confirm(token, first.id, { right: false })).json(),
    ).toEqual({ understood: true, right: false, typing: false });
    expect((await sayBack(token, "infection ho sakta hai")).tryNo).toBe(1);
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

  it("does not save questions from a read-back the patient said was wrong", async () => {
    const token = await session();
    const heard = await (
      await answer(token, "kitne din ki chhutti hogi")
    ).json();
    expect(
      db.prepare("SELECT questions FROM answers WHERE id = ?").get(heard.id),
    ).toEqual({ questions: JSON.stringify(["kitne din ki chhutti hogi"]) });
    await confirm(token, heard.id, { right: false });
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

describe("confirm", () => {
  it("sends replies the client schemas accept", async () => {
    const token = await session();
    const heard = await (await answer(token, "khoon beh sakta hai")).json();
    expect(HeardSchema.safeParse(heard).success).toBe(true);
    for (const body of [{ text: "hmm", source: "typed" }, { right: true }]) {
      const reply = await (await confirm(token, heard.id, body)).json();
      expect(ConfirmedSchema.safeParse(reply).success).toBe(true);
    }
    const unsure = await session("hi", "unanswered");
    const consent = await post(`${unsure}/consent`, {
      text: "haan",
      source: "browser",
    });
    expect(ConsentHeardSchema.safeParse(await consent.json()).success).toBe(
      true,
    );
  });

  it.each([
    ["haan sahi hai", { understood: true, right: true }],
    ["nahin, phir se", { understood: true, right: false }],
    ["that's not correct", { understood: true, right: false }],
    ["అవును", { understood: true, right: true }],
    ["hmm", { understood: false }],
  ])("reads %j as the reply", async (text, expected) => {
    const token = await session();
    const heard = await (await answer(token, "khoon beh sakta hai")).json();
    const res = await confirm(token, heard.id, { text, source: "browser" });
    expect(await res.json()).toMatchObject(expected);
  });

  it("takes one reply per answer", async () => {
    const token = await session();
    const heard = await (await answer(token, "khoon")).json();
    await confirm(token, heard.id, { right: true });
    expect((await confirm(token, heard.id, { right: true })).status).toBe(409);
  });

  it("refuses an answer id from another session", async () => {
    const first = await session();
    const heard = await (await answer(first, "khoon")).json();
    const other = await session();
    expect((await confirm(other, heard.id, { right: true })).status).toBe(409);
  });

  it.each([true, false])(
    "refuses a reply of right %s to an answer left over after the last try",
    async (right) => {
      const token = await session();
      const spare = await (await answer(token, "khoon")).json();
      await sayBack(token, "khoon");
      await sayBack(token, "khoon");
      await sayBack(token, "khoon");
      expect((await confirm(token, spare.id, { right })).status).toBe(409);
    },
  );

  it("spends no turn on a spoken reply once the part is finished", async () => {
    const token = await session();
    const spare = await (await answer(token, "khoon")).json();
    await sayBack(token, "khoon");
    await sayBack(token, "khoon");
    await sayBack(token, "khoon");
    const used = turnsUsed(token);
    const res = await confirm(token, spare.id, {
      text: "haan",
      source: "browser",
    });
    expect(res.status).toBe(409);
    expect(turnsUsed(token)).toBe(used);
  });

  it("spends no turn on a spoken reply to an answer that cannot take one", async () => {
    const token = await session();
    const res = await confirm(token, 999, { text: "haan", source: "browser" });
    expect(res.status).toBe(409);
    expect(turnsUsed(token)).toBe(0);
  });

  it("sends the patient to the typing box from the third wrong read-back in a part", async () => {
    const token = await session();
    const replies = [];
    for (let i = 0; i < 4; i++) {
      const heard = await (await answer(token, "khoon beh sakta hai")).json();
      replies.push(
        await (await confirm(token, heard.id, { right: false })).json(),
      );
    }
    expect(replies.map((r) => r.typing)).toEqual([false, false, true, true]);
    const other = await (
      await answer(token, "camera se karenge", "about")
    ).json();
    expect(
      await (await confirm(token, other.id, { right: false })).json(),
    ).toEqual({ understood: true, right: false, typing: false });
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
  const READBACK = Buffer.from("readback-mp3");
  let transcript: string;
  let sttStatus: number;
  let modelQuestions: string[];
  let modelCovered: string[];
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    transcript = "khoon beh sakta hai";
    sttStatus = 200;
    modelQuestions = [];
    modelCovered = ["infection"];
    vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url) => {
      const path = new URL(String(url)).pathname;
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status });
      if (path === "/speech-to-text")
        return json({ transcript, language_code: "hi-IN" }, sttStatus);
      if (path === "/text-to-speech")
        return json({ audios: [READBACK.toString("base64")] });
      // The keyword check finds bleeding in this transcript, so infection proves the model's answer was used.
      return json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                covered: modelCovered,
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

  it("turns audio into words, checks them with the model and makes a read-back clip", async () => {
    const token = await session("hi", true);
    const heard = await (await sendAudio(token)).json();
    expect(heard).toEqual({
      heard: true,
      id: 1,
      transcript: "khoon beh sakta hai",
      readback: true,
    });
    const clip = await app.request(`/api/s/${token}/answers/1/readback`);
    expect(clip.headers.get("content-type")).toBe("audio/mpeg");
    expect(Buffer.from(await clip.arrayBuffer())).toEqual(READBACK);
    const confirmed = await confirm(token, 1, { right: true });
    expect((await confirmed.json()).covered).toEqual(["infection"]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("saves only the questions in the patient's words, never one the model adds", async () => {
    transcript = "khoon beh sakta hai. kitne din ki chhutti milegi?";
    modelQuestions = ["keyhole क्या है?"];
    const token = await session("hi", true);
    const heard = await (await sendAudio(token)).json();
    const confirmed = await (
      await confirm(token, heard.id, { right: true })
    ).json();
    expect(confirmed.questions).toEqual([
      { text: "kitne din ki chhutti milegi?" },
    ]);
    expect(db.prepare("SELECT text FROM questions").all()).toEqual([
      { text: "kitne din ki chhutti milegi?" },
    ]);
  });

  it("listens and voices the read-back in the session's language and voice", async () => {
    const token = await session("te", "unanswered");
    await post(`${token}/start`, { language: "te", voice: "ashutosh" });
    await post(`${token}/consent`, { recordOk: false });
    await sendAudio(token);
    const [, ttsInit] = called("/text-to-speech")[0];
    expect(JSON.parse(String(ttsInit?.body))).toMatchObject({
      language_code: "te-IN",
      speaker: "ashutosh",
    });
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
    const rows = db.prepare("SELECT 1 FROM audio WHERE kind = 'patient'").all();
    expect(rows).toHaveLength(kept);
    expect(db.prepare("SELECT transcript FROM answers").all()).toEqual([
      { transcript: "khoon beh sakta hai" },
    ]);
  });

  it("does not voice typed words, which are already on screen", async () => {
    const token = await session("hi", false);
    const heard = await (await answer(token, "khoon beh sakta hai")).json();
    expect(heard.readback).toBe(false);
    expect(called("/text-to-speech")).toHaveLength(0);
  });

  it("does not voice a transcript longer than 25 seconds of speech", async () => {
    transcript = "khoon beh sakta hai ".repeat(40);
    const token = await session("hi", false);
    const heard = await (await sendAudio(token)).json();
    expect(heard.readback).toBe(false);
    expect(called("/text-to-speech")).toHaveLength(0);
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
    ["bleeding nahi hoga", ["bleeding"], []],
    ["bleeding kitne din rahega?", ["bleeding"], []],
    [
      "khoon beh sakta hai. infection kab hota hai?",
      ["bleeding", "infection"],
      ["bleeding"],
    ],
  ])(
    "does not take the model's Covered for a denied or only asked point: %j",
    async (said, model, expected) => {
      transcript = said;
      modelCovered = model;
      const token = await session("hi", false);
      const heard = await (await sendAudio(token)).json();
      const confirmed = await (
        await confirm(token, heard.id, { right: true })
      ).json();
      expect(confirmed.covered).toEqual(expected);
    },
  );

  async function config() {
    return (await app.request("/api/config")).json();
  }

  it("goes keyless for the day once the server's Sarvam calls are used up", async () => {
    app = mount(3);
    const token = await session("hi", false);
    expect((await config()).stt).toBe("sarvam");
    // One spoken answer costs three calls: speech to text, the check and the read-back voice.
    await sendAudio(token);
    expect(await config()).toEqual({
      stt: "keyless",
      tts: "keyless",
      check: "keyless",
    });
    const refused = await sendAudio(token);
    expect(refused.status).toBe(503);
    expect(await refused.json()).toMatchObject({ keyless: true });
    const typed = await (await answer(token, "bleeding ho sakta hai")).json();
    const confirmed = await (
      await confirm(token, typed.id, { right: true })
    ).json();
    expect(confirmed.covered).toEqual(["bleeding"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("skips the read-back voice when only two calls are left today", async () => {
    app = mount(2);
    const token = await session("hi", false);
    const heard = await (await sendAudio(token)).json();
    expect(heard).toMatchObject({ heard: true, readback: false });
    expect(called("/text-to-speech")).toHaveLength(0);
  });

  it("serves a read-back only to its own session's link", async () => {
    const owner = await session("hi", false);
    await sendAudio(owner);
    expect(
      (await app.request(`/api/s/${owner}/answers/1/readback`)).status,
    ).toBe(200);
    const other = await session("hi", false);
    expect(
      (await app.request(`/api/s/${other}/answers/1/readback`)).status,
    ).toBe(404);
  });
});
