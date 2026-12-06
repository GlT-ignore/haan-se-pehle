import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { z } from "zod";
import { checkFile } from "../scripts/guard.ts";
import { api } from "../server/api.ts";
import { createSession, openDb } from "../server/db.ts";
import {
  buildScript,
  chunks,
  clipFile,
  editLine,
  numberCheck,
  sheetCheck,
  TimeUpError,
  withoutAddedMark,
} from "../server/generate.ts";
import { procedureClips } from "../server/procedures-routes.ts";
import {
  EXAMPLE_NAME,
  EXAMPLE_SOURCE,
  finishVersion,
  insertVersion,
  lineById,
  loadVersion,
  procedureByName,
  textSlots,
} from "../server/procedures.ts";
import { readSheet } from "../server/sheet.ts";
import { seedStaff, staffList } from "../server/staff.ts";
import {
  chatPaise,
  estimateRun,
  rupees,
  speechPaise,
  translatePaise,
} from "../shared/costs.ts";
import {
  HeldLineSchema,
  LiveProcedureSchema,
  OperationSchema,
  PatientViewSchema,
  ProcedureSchema,
  ReviewSchema,
  RunSchema,
  SheetInfoSchema,
  type Language,
  type Procedure,
  type Review,
  type Voice,
} from "../shared/schema.ts";
import { copy } from "../src/copy.ts";
import { ProceduresReview } from "../src/pages/staff/ProceduresReview.tsx";

const SHEET = readFileSync(
  new URL("../content/hernia-sheet.txt", import.meta.url),
);
// A different sheet from the seeded example, so it is not "already generated".
const NEW_SHEET = Buffer.from(
  `${SHEET.toString("utf8")}\nYou may shower after two days.\n`,
);

let dir: string;
let db: Database.Database;
let app: Hono;
let fetchMock: Mock<typeof fetch>;

function mount(cap = 150): Hono {
  return api(db, {
    ttlDays: 7,
    dailySessionCap: 100,
    dailySarvamCalls: 1000,
    demoSessionCalls: 20,
    demoDailyCalls: 100,
    hospitalName: "City Hospital",
    showDemoPin: "2026",
    procedureRunCapRupees: cap,
  });
}

beforeEach(async () => {
  vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  fetchMock = vi.fn<typeof fetch>(sarvamStub);
  vi.stubGlobal("fetch", fetchMock);
  dir = mkdtempSync(join(tmpdir(), "hsp-procedures-"));
  db = openDb(dir);
  await seedStaff(db, "2026");
  app = mount();
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const STAFF_IDS = () =>
  Object.fromEntries(
    staffList(db)
      .filter((s, i, all) => all.findIndex((t) => t.role === s.role) === i)
      .map((s) => [s.role, s.id]),
  );

async function cookie(role: "counselor" | "surgeon"): Promise<string> {
  const res = await app.request("/staff/sign-in", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ staffId: STAFF_IDS()[role], pin: "2026" }),
  });
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

const idOf = (name: string) => {
  const found = staffList(db).find((s) => s.name === name);
  if (!found) throw new Error(`No ${name}`);
  return found.id;
};

async function cookieFor(name: string): Promise<string> {
  const res = await app.request("/staff/sign-in", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ staffId: idOf(name), pin: "2026" }),
  });
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

function call(
  who: string,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
) {
  return app.request(`/procedures${path}`, {
    method,
    headers: {
      cookie: who,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function upload(who: string, name: string, data: Uint8Array<ArrayBuffer>) {
  return app.request("/procedures/sheets", {
    method: "POST",
    headers: {
      cookie: who,
      "content-type": "text/plain",
      "x-file-name": encodeURIComponent(name),
    },
    body: data,
  });
}

const reply = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200 });

const chatReply = (content: object) =>
  reply({
    choices: [
      { message: { content: JSON.stringify(content) }, finish_reason: "stop" },
    ],
    usage: { prompt_tokens: 1000, completion_tokens: 2000 },
  });

const STRUCTURE = {
  about: {
    lines: [
      {
        text: "In this operation the surgeon repairs the weak spot in your groin.",
        source:
          "In this operation the surgeon pushes the bulge back into place and repairs the weak spot.",
      },
    ],
    points: [
      {
        label: "Repair",
        meaning: "The surgeon repairs the weak spot.",
        words: ["repair*", "ठीक"],
        source:
          "In this operation the surgeon pushes the bulge back into place and repairs the weak spot.",
      },
    ],
  },
  risks: {
    lines: [
      {
        text: "Rarely, the hernia can come back.",
        source: "The hernia can come back, even after a good repair.",
      },
    ],
    points: [
      {
        label: "Comes back",
        meaning: "The hernia can come back, even after a good repair.",
        words: ["come back"],
        source: "The hernia can come back, even after a good repair.",
      },
    ],
  },
  recovery: {
    lines: [
      {
        text: "Most people go home after 3 days.",
        source: "Most people go home the same day or the next day.",
      },
    ],
    points: [
      {
        label: "No heavy lifting",
        meaning: "Avoid lifting heavy things for a few weeks.",
        words: ["lift*"],
        source:
          "Avoid lifting heavy things for a few weeks, until your surgeon says it is safe.",
      },
    ],
  },
};

// Translation tags the text with its language; the way back to English turns "can come back" into "will come back".
async function sarvamStub(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const url = String(input);
  const body = JSON.parse(String(init?.body ?? "{}"));
  if (url.endsWith("/translate")) {
    const text: string = body.input;
    if (body.target_language_code !== "en-IN")
      return reply({
        translated_text: `[${body.target_language_code}] ${text}`,
      });
    return reply({
      translated_text: text
        .replace(/^\[[a-z]{2}-IN\] /, "")
        .replace("can come back", "will come back"),
    });
  }
  if (url.endsWith("/text-to-speech"))
    return reply({ audios: [Buffer.from("mp3 bytes").toString("base64")] });
  if (url.endsWith("/v1/chat/completions")) {
    if (body.messages[0].content.includes("consent sheet into a short script"))
      return chatReply(STRUCTURE);
    const pairs: {
      key: string;
      master: string;
      translation: string;
      back: string;
    }[] = JSON.parse(body.messages[1].content);
    return chatReply({
      lines: pairs.map((p) =>
        p.back.includes("will come back")
          ? {
              key: p.key,
              verdict: "changed",
              reason: 'The master says "can come back"; this says "will".',
            }
          : { key: p.key, verdict: "match", reason: "" },
      ),
    });
  }
  return new Response("{}", { status: 404 });
}

async function waitForRun(who: string, runId: number) {
  let run = RunSchema.parse(
    await (await call(who, "GET", `/runs/${runId}`)).json(),
  );
  await vi.waitFor(
    async () => {
      run = RunSchema.parse(
        await (await call(who, "GET", `/runs/${runId}`)).json(),
      );
      expect(run.status).not.toBe("running");
    },
    { timeout: 10_000, interval: 20 },
  );
  return run;
}

async function generated(who: string, languages = ["te", "en"]) {
  const info = SheetInfoSchema.parse(
    await (await upload(who, "hernia-new.txt", NEW_SHEET)).json(),
  );
  const res = await call(who, "POST", "/generate", {
    sha256: info.sha256,
    name: "Hernia repair (new sheet)",
    languages,
    voices: ["ishita", "ashutosh"],
    surgeonId: STAFF_IDS().surgeon,
  });
  expect(res.status).toBe(202);
  const { runId, procedureId } = await res.json();
  return { run: await waitForRun(who, runId), procedureId };
}

async function reviewOf(who: string, procedureId: number, language: string) {
  return ReviewSchema.parse(
    await (await call(who, "GET", `/${procedureId}/${language}`)).json(),
  );
}

const lineOf = (review: Review, key: string) => {
  const line = review.lines.find((l) => l.key === key);
  if (!line) throw new Error(`No line ${key}`);
  return line;
};

async function heldList(who: string) {
  const res = await call(who, "GET", "/held");
  expect(res.status).toBe(200);
  return z.array(HeldLineSchema).parse(await res.json());
}

async function heldCount(who: string, procedureId: number, language: string) {
  const operations = z
    .array(OperationSchema)
    .parse(await (await call(who, "GET", "")).json());
  return operations
    .find((o) => o.id === procedureId)
    ?.languages.find((l) => l.language === language)?.withDoctor;
}

const sentFields = (lineId: number) =>
  db
    .prepare(
      "SELECT doctor_sent_by, doctor_sent_at FROM procedure_lines WHERE id = ?",
    )
    .get(lineId);

// The example never goes live, so a test that needs a script to go live renames it into a hospital's own.
function hospitalScript(): number {
  const id = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
  db.prepare(
    "UPDATE procedures SET name_en = 'Hernia repair' WHERE id = ?",
  ).run(id);
  return id;
}

describe("estimate", () => {
  it("prices characters at the list prices with 18 percent GST", () => {
    expect(translatePaise(1000)).toBeCloseTo(236);
    expect(speechPaise(1000)).toBeCloseTo(354);
    expect(chatPaise(1_000_000, 0)).toBeCloseTo(1180);
    expect(chatPaise(0, 1_000_000)).toBeCloseTo(2950);
  });

  it("adds translation, the back-translation, the check and clips per language and voice", () => {
    const both = estimateRun({
      sheetChars: 4000,
      languages: ["hi", "te", "en"],
      voices: ["ishita", "ashutosh"],
    });
    // Script 4,900 characters: 9,800 translated out, 10,780 back (Hindi and Telugu at 1.1 times); 4,655 spoken per
    // voice in English and 5,120.5 in each of Hindi and Telugu, by 2 voices.
    expect(both.script.chars).toBe(9800);
    expect(both.check.chars).toBe(10_780);
    expect(both.clips.chars).toBe(Math.ceil((4655 + 4655 * 1.1 * 2) * 2));
    expect(both.totalPaise).toBe(
      Math.ceil(both.script.paise + both.check.paise + both.clips.paise),
    );
    const one = estimateRun({
      sheetChars: 4000,
      languages: ["en"],
      voices: ["ishita"],
    });
    expect(one.script.chars).toBe(0);
    expect(one.totalPaise).toBeLessThan(both.totalPaise / 5);
    expect(rupees(10_001)).toBe(101);
    expect(both.totalRupees).toBe(
      rupees(both.script.paise) +
        rupees(both.check.paise) +
        rupees(both.clips.paise),
    );
  });

  // Chat is left out: it settles to the tokens used, far under the estimate.
  function metered(content: Procedure, voices: number): number {
    const own = textSlots(content).filter(
      (s) => !s.key.endsWith(".title") && !s.key.endsWith(".ask"),
    );
    let paise = 0;
    for (const language of ["hi", "te"] as const)
      for (const slot of own)
        paise +=
          translatePaise(slot.text.en.length) +
          translatePaise(slot.text[language].length);
    for (const language of ["hi", "te", "en"] as const)
      for (const slot of own.filter((s) => s.spoken))
        paise += speechPaise(slot.text[language].length) * voices;
    return paise;
  }

  it("never reads lower than the real run for the same sheet", () => {
    const all = {
      languages: ["hi", "te", "en"] as Language[],
      voices: ["ishita", "ashutosh"] as Voice[],
    };
    // 29 Nov, the one full Generate: an 861-character sheet, 1,550 characters of script, Rs 44.26 spent.
    const real = estimateRun({ sheetChars: 861, ...all });
    expect(real.totalPaise).toBeGreaterThanOrEqual(4426);
    expect(real.script.chars).toBeGreaterThanOrEqual(1550 * 2);
    expect(real.check.chars).toBeGreaterThanOrEqual(1519 + 1583);
    expect(real.clips.chars).toBeGreaterThanOrEqual(2716 + 2832 + 2782);
    const hernia = ProcedureSchema.parse(
      JSON.parse(
        readFileSync(
          new URL("../content/hernia.json", import.meta.url),
          "utf8",
        ),
      ),
    );
    const sheetChars = SHEET.toString("utf8").length;
    expect(estimateRun({ sheetChars, ...all }).totalPaise).toBeGreaterThan(
      metered(hernia, 2),
    );
  });
});

describe("keyless", () => {
  it("shows key not set on Generate and still estimates", async () => {
    vi.stubEnv("SARVAM_API_KEY", undefined);
    const who = await cookie("counselor");
    const setup = await (await call(who, "GET", "/setup")).json();
    expect(setup).toEqual({ capPaise: 15000, mode: "keyless" });
    const info = SheetInfoSchema.parse(
      await (await upload(who, "new.txt", NEW_SHEET)).json(),
    );
    const res = await call(who, "POST", "/generate", {
      sha256: info.sha256,
      name: "Hernia",
      languages: ["hi"],
      voices: ["ishita"],
      surgeonId: STAFF_IDS().surgeon,
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      error: expect.stringContaining("key not set"),
      keyless: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("seeds the hernia example in review in every language, with no clips", async () => {
    const who = await cookie("counselor");
    const operations = OperationSchema.array().parse(
      await (await call(who, "GET", "")).json(),
    );
    const hernia = operations.find((o) => o.nameEn === EXAMPLE_NAME);
    expect(hernia?.languages.map((l) => [l.language, l.status])).toEqual([
      ["hi", "review"],
      ["te", "review"],
      ["en", "review"],
    ]);
    const review = await reviewOf(who, hernia?.id ?? 0, "te");
    expect(review.version.madeBy).toBe("hand");
    expect(
      review.lines.every((l) =>
        l.key.startsWith("risks.risks-l")
          ? l.check === "match" && l.backText !== undefined
          : l.check === "to_check" && l.backText === undefined,
      ),
    ).toBe(true);
    const line = lineOf(review, "about.about-l1");
    expect(line.clip).toBeUndefined();
    const content = loadVersion(db, review.version.id)?.content;
    expect(content?.parts[0].lines[0].audio).toBe(
      `v${review.version.id}/hernia-about-l1`,
    );
    expect(
      content?.parts.every((p) => p.review === "needs hospital review"),
    ).toBe(true);
    expect(lineOf(review, "about.ask").clip).toBe(
      "/audio/ishita/te/about-ask.mp3",
    );
  });

  it("keeps the hernia content in the shape of gallbladder.json", () => {
    const hernia = ProcedureSchema.parse(
      JSON.parse(
        readFileSync(
          new URL("../content/hernia.json", import.meta.url),
          "utf8",
        ),
      ),
    );
    expect(hernia.parts.map((p) => p.id)).toEqual([
      "about",
      "risks",
      "recovery",
    ]);
    const audio = hernia.parts.flatMap((p) => [
      ...p.lines.map((l) => l.audio),
      ...p.points.map((pt) => pt.reexplain.audio),
    ]);
    expect(new Set(audio).size).toBe(audio.length);
  });

  it("saves an edit without a key as to check, by hand", async () => {
    vi.stubEnv("SARVAM_API_KEY", undefined);
    const who = await cookie("counselor");
    const hernia = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
    const line = lineOf(await reviewOf(who, hernia, "hi"), "risks.risks-l3");
    const res = await call(who, "POST", `/lines/${line.id}/edit`, {
      text: "घाव में इन्फेक्शन हो सकता है।",
    });
    expect(res.status).toBe(200);
    const after = lineOf(await reviewOf(who, hernia, "hi"), "risks.risks-l3");
    expect(after).toMatchObject({
      check: "to_check",
      editedBy: "Sunita R.",
      note: expect.stringContaining("Key not set"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("same sheet again", () => {
  it("finds the master and makes it available for Rs 0, with no paid call", async () => {
    const who = await cookie("counselor");
    const info = SheetInfoSchema.parse(
      await (await upload(who, "hernia-consent-sheet.txt", SHEET)).json(),
    );
    expect(info.existing).toMatchObject({
      nameEn: EXAMPLE_NAME,
      masterVersion: 1,
      doctor: {
        id: STAFF_IDS().surgeon,
        name: "Dr. Mehta",
        department: "General surgery",
      },
    });
    const again = await call(who, "POST", "/generate", {
      sha256: info.sha256,
      name: EXAMPLE_NAME,
      languages: ["hi"],
      voices: ["ishita"],
      surgeonId: STAFF_IDS().surgeon,
    });
    expect(again.status).toBe(409);
    const reused = await call(who, "POST", "/reuse", { sha256: info.sha256 });
    expect(reused.status).toBe(200);
    expect((await reused.json()).procedureId).toBe(info.existing?.procedureId);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("brings a replaced master back for review as a copy", async () => {
    const who = await cookie("counselor");
    const hernia = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
    db.prepare(
      "UPDATE procedure_versions SET status = 'retired' WHERE procedure_id = ? AND language = 'hi'",
    ).run(hernia);
    const info = SheetInfoSchema.parse(
      await (await upload(who, "again.txt", SHEET)).json(),
    );
    await call(who, "POST", "/reuse", { sha256: info.sha256 });
    const review = await reviewOf(who, hernia, "hi");
    expect(review.version).toMatchObject({ version: 2, status: "review" });
    expect(review.lines.length).toBeGreaterThan(10);
  });
});

describe("generate", () => {
  it("needs a surgeon to make a new operation, and gives the operation to them", async () => {
    const who = await cookie("counselor");
    const info = SheetInfoSchema.parse(
      await (await upload(who, "knee.txt", NEW_SHEET)).json(),
    );
    const body = {
      sha256: info.sha256,
      name: "Knee replacement",
      languages: ["en"],
      voices: ["ishita"],
    };
    expect((await call(who, "POST", "/generate", body)).status).toBe(400);
    const counselorPick = await call(who, "POST", "/generate", {
      ...body,
      surgeonId: STAFF_IDS().counselor,
    });
    expect(counselorPick.status).toBe(400);
    expect((await counselorPick.json()).error).toBe(
      "Pick the operation's doctor.",
    );
    expect(
      (await call(who, "POST", "/generate", { ...body, surgeonId: 999 }))
        .status,
    ).toBe(400);
    const res = await call(who, "POST", "/generate", {
      ...body,
      surgeonId: idOf("Dr. Khan"),
    });
    expect(res.status).toBe(202);
    const { runId, procedureId } = await res.json();
    await waitForRun(who, runId);
    const knee = z
      .array(OperationSchema)
      .parse(await (await call(who, "GET", "")).json())
      .find((o) => o.id === procedureId);
    expect(knee?.doctor).toEqual({
      id: idOf("Dr. Khan"),
      name: "Dr. Khan",
      department: "Orthopedics",
    });
    const revised = SheetInfoSchema.parse(
      await (
        await upload(
          who,
          "knee-v2.txt",
          new TextEncoder().encode(
            `${new TextDecoder().decode(NEW_SHEET)}\nAsk your doctor any question.`,
          ),
        )
      ).json(),
    );
    expect(revised.existing).toBeUndefined();
    const calls = fetchMock.mock.calls.length;
    const otherDoctor = await call(who, "POST", "/generate", {
      ...body,
      sha256: revised.sha256,
      name: "knee replacement",
      surgeonId: idOf("Dr. Iyer"),
    });
    expect(otherDoctor.status).toBe(409);
    expect((await otherDoctor.json()).error).toBe(
      "Knee replacement is Dr. Khan's operation. Pick Dr. Khan or use a new name.",
    );
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it("writes the script, translates, checks each line, makes clips and starts in review", async () => {
    const who = await cookie("counselor");
    const { run, procedureId } = await generated(who);
    expect(run.status).toBe("done");
    expect(run.spentPaise).toBeGreaterThan(0);
    expect(run.spentPaise).toBeLessThanOrEqual(run.capPaise);

    const te = await reviewOf(who, procedureId, "te");
    expect(te.version).toMatchObject({ status: "review", madeBy: "generated" });
    expect(lineOf(te, "risks.risks-l1")).toMatchObject({
      check: "changed",
      backText: "Rarely, the hernia will come back.",
    });
    expect(lineOf(te, "recovery.recovery-l1")).toMatchObject({
      check: "changed",
      note: expect.stringContaining("Not in the master: 3"),
    });
    expect(lineOf(te, "about.about-l1")).toMatchObject({
      check: "match",
      text: "[te-IN] In this operation the surgeon repairs the weak spot in your groin.",
    });
    expect(lineOf(te, "about.ask").check).toBe("match");
    const chatBodies = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith("/v1/chat/completions"))
      .map(([, init]) => JSON.parse(String(init?.body)));
    for (const body of chatBodies)
      expect(body).toMatchObject({
        model: "sarvam-105b",
        reasoning_effort: null,
        response_format: { type: "json_object" },
      });
    const translateBodies = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith("/translate"))
      .map(([, init]) => JSON.parse(String(init?.body)));
    expect(translateBodies[0]).toMatchObject({
      model: "mayura:v1",
      mode: "code-mixed",
      source_language_code: "en-IN",
      target_language_code: "te-IN",
    });
    expect(translateBodies.every((b) => b.input.length <= 1000)).toBe(true);

    const content = loadVersion(db, te.version.id)?.content;
    const audio = content?.parts[0].lines[0].audio ?? "";
    for (const voice of ["ishita", "ashutosh"] as const)
      expect(existsSync(clipFile(db, audio, voice) ?? "")).toBe(true);
    expect(lineOf(te, "about.about-l1").clip).toBe(
      `/audio/ishita/te/${audio}.mp3`,
    );

    const en = await reviewOf(who, procedureId, "en");
    expect(lineOf(en, "recovery.recovery-l1").check).toBe("changed");
    expect(lineOf(en, "about.about-l1").check).toBe("match");

    const goLive = await call(
      who,
      "POST",
      `/versions/${te.version.id}/go-live`,
    );
    expect(goLive.status).toBe(409);
    expect((await goLive.json()).error).not.toMatch(/approv/i);
  });

  // Sarvam sent "- Temporary drain" back for a Telugu label that was the same English words (5 Dec, appendectomy).
  it("drops a list mark the translator adds before the check, the voice or an edit sees it", async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (
        url.endsWith("/translate") &&
        /No heavy lifting|Avoid lifting/.test(body.input)
      ) {
        const { translated_text } = await (
          await sarvamStub(input, init)
        ).json();
        return reply({ translated_text: `- ${translated_text}` });
      }
      if (
        url.endsWith("/v1/chat/completions") &&
        body.messages[0].content.includes("You check")
      ) {
        const pairs: { key: string; translation: string; back: string }[] =
          JSON.parse(body.messages[1].content);
        return chatReply({
          lines: pairs.map((p) =>
            /^-/.test(p.translation) || /^-/.test(p.back)
              ? { key: p.key, verdict: "changed", reason: 'This adds "-".' }
              : { key: p.key, verdict: "match", reason: "" },
          ),
        });
      }
      return sarvamStub(input, init);
    });
    const who = await cookie("counselor");
    const { procedureId } = await generated(who, ["te"]);
    let te = await reviewOf(who, procedureId, "te");
    expect(lineOf(te, "recovery.no_heavy_lifting.label")).toMatchObject({
      check: "match",
      text: "[te-IN] No heavy lifting",
      backText: "No heavy lifting",
    });
    const spoken = "[te-IN] Avoid lifting heavy things for a few weeks.";
    expect(lineOf(te, "recovery.no_heavy_lifting.reexplain")).toMatchObject({
      check: "match",
      text: spoken,
    });
    const voiced = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith("/text-to-speech"))
      .map(([, init]) => JSON.parse(String(init?.body)).text);
    expect(voiced).toContain(spoken);
    expect(voiced.some((text) => text.startsWith("-"))).toBe(false);

    const line = lineOf(te, "recovery.no_heavy_lifting.reexplain");
    const res = await call(who, "POST", `/lines/${line.id}/edit`, {
      text: "[te-IN] Avoid lifting heavy things for some weeks.",
    });
    expect(res.status).toBe(200);
    te = await reviewOf(who, procedureId, "te");
    expect(lineOf(te, "recovery.no_heavy_lifting.reexplain")).toMatchObject({
      check: "match",
      backText: "Avoid lifting heavy things for some weeks.",
    });
  });

  it("stops before passing the run cap and keeps nothing", async () => {
    app = mount(1);
    const who = await cookie("counselor");
    const info = SheetInfoSchema.parse(
      await (await upload(who, "hernia-new.txt", NEW_SHEET)).json(),
    );
    const refused = await call(who, "POST", "/generate", {
      sha256: info.sha256,
      name: "Hernia",
      languages: ["hi", "te", "en"],
      voices: ["ishita", "ashutosh"],
      surgeonId: STAFF_IDS().surgeon,
    });
    expect(refused.status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stops in the middle when real spend would pass the cap, and keeps nothing", async () => {
    app = mount(10);
    const who = await cookie("counselor");
    const info = SheetInfoSchema.parse(
      await (await upload(who, "hernia-new.txt", NEW_SHEET)).json(),
    );
    const long = "Most people go home the same day or the next day. ".repeat(6);
    const part = {
      lines: Array.from({ length: 8 }, () => ({ text: long, source: "" })),
      points: STRUCTURE.about.points,
    };
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith("/v1/chat/completions"))
        return chatReply({ about: part, risks: part, recovery: part });
      return sarvamStub(input, init);
    });
    const res = await call(who, "POST", "/generate", {
      sha256: info.sha256,
      name: "Hernia small",
      languages: ["en"],
      voices: ["ishita"],
      surgeonId: STAFF_IDS().surgeon,
    });
    expect(res.status).toBe(202);
    const { runId, procedureId } = await res.json();
    const run = await waitForRun(who, runId);
    expect(run.status).toBe("stopped");
    expect(run.error).toMatch(/cap/);
    expect(run.spentPaise).toBeLessThanOrEqual(run.capPaise);
    expect(run.capPaise).toBe(1000);
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM procedure_versions WHERE procedure_id = ?",
        )
        .get(procedureId),
    ).toEqual({ n: 0 });
  });

  it("asks again once when the model's reply is cut off, inside the cap", async () => {
    const who = await cookie("counselor");
    let structureCalls = 0;
    fetchMock.mockImplementation(async (input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (
        String(input).endsWith("/v1/chat/completions") &&
        body.messages[0].content.includes(
          "consent sheet into a short script",
        ) &&
        ++structureCalls === 1
      )
        return reply({
          choices: [
            {
              message: { content: '{"about": {"lines": [   ' },
              finish_reason: "length",
            },
          ],
          usage: { prompt_tokens: 1000, completion_tokens: 8000 },
        });
      return sarvamStub(input, init);
    });
    const { run } = await generated(who, ["en"]);
    expect(structureCalls).toBe(2);
    expect(run.status).toBe("done");
  });

  it("logs no sheet text when Sarvam refuses", async () => {
    const who = await cookie("counselor");
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ error: { message: SHEET.toString() } }), {
          status: 400,
        }),
    );
    const { run } = await generated(who, ["hi"]);
    expect(run.status).toBe("error");
    expect(run.error).toContain("returned 400");
    for (const [message] of vi.mocked(console.error).mock.calls)
      expect(String(message)).not.toContain("inguinal");
  });
});

describe("review", () => {
  it("blocks a changed meaning until the edited line checks as a match", async () => {
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const { procedureId } = await generated(counselor);
    let te = await reviewOf(counselor, procedureId, "te");
    const changed = te.lines.filter(
      (l) => l.check === "changed" && l.key !== "recovery.recovery-l1",
    );
    expect(changed.map((l) => l.key)).toEqual([
      "risks.risks-l1",
      "risks.comes_back.reexplain",
    ]);
    for (const line of changed) {
      const res = await call(counselor, "POST", `/lines/${line.id}/edit`, {
        text: `[te-IN] ${line.masterText.replace("can come back", "may return")}`,
      });
      expect(res.status).toBe(200);
    }
    te = await reviewOf(counselor, procedureId, "te");
    expect(lineOf(te, "risks.risks-l1")).toMatchObject({
      check: "match",
      editedBy: "Sunita R.",
      backText: "Rarely, the hernia may return.",
      editedAt: expect.any(String),
    });
    const invented = lineOf(te, "recovery.recovery-l1");
    expect(
      (await call(counselor, "POST", `/versions/${te.version.id}/go-live`))
        .status,
    ).toBe(409);
    await call(counselor, "POST", `/lines/${invented.id}/doctor`);
    await call(surgeon, "POST", `/lines/${invented.id}/keep`);
    expect(
      (await call(counselor, "POST", `/versions/${te.version.id}/go-live`))
        .status,
    ).toBe(204);
  });

  it("holds the version while a line is with the doctor, and only a surgeon clears it", async () => {
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const hernia = hospitalScript();
    const review = await reviewOf(counselor, hernia, "te");
    const line = lineOf(review, "risks.risks-l6");
    expect(
      (await call(counselor, "POST", `/lines/${line.id}/doctor`)).status,
    ).toBe(204);
    const held = await call(
      counselor,
      "POST",
      `/versions/${review.version.id}/go-live`,
    );
    expect(held.status).toBe(409);
    expect((await held.json()).error).toContain("with the doctor");
    expect(
      (await call(counselor, "POST", `/lines/${line.id}/keep`)).status,
    ).toBe(403);
    expect((await call(surgeon, "POST", `/lines/${line.id}/keep`)).status).toBe(
      204,
    );
    expect(
      (await call(surgeon, "POST", `/versions/${review.version.id}/go-live`))
        .status,
    ).toBe(403);
    const after = lineOf(
      await reviewOf(counselor, hernia, "te"),
      "risks.risks-l6",
    );
    expect(after.withDoctor).toBe(false);
    expect(after.note).toContain(
      "Dr. Mehta read this line and kept the words.",
    );
    expect(
      (await call(counselor, "POST", `/versions/${review.version.id}/go-live`))
        .status,
    ).toBe(204);
  });

  it("lists a held line for the surgeon with who sent it, until they keep it", async () => {
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const hernia = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
    const review = await reviewOf(counselor, hernia, "te");
    const line = lineOf(review, "risks.risks-l6");
    expect(await heldList(surgeon)).toEqual([]);
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    expect(await heldList(surgeon)).toEqual([
      {
        lineId: line.id,
        key: "risks.risks-l6",
        label: line.label,
        procedureId: hernia,
        nameEn: review.procedure.nameEn,
        language: "te",
        version: review.version.version,
        sentBy: "Sunita R.",
        sentAt: expect.any(String),
      },
    ]);
    expect((await call(counselor, "GET", "/held")).status).toBe(403);
    expect((await app.request("/procedures/held")).status).toBe(401);
    expect(await heldCount(counselor, hernia, "te")).toBe(1);
    expect((await call(surgeon, "POST", `/lines/${line.id}/keep`)).status).toBe(
      204,
    );
    expect(sentFields(line.id)).toEqual({
      doctor_sent_by: null,
      doctor_sent_at: null,
    });
    expect(await heldList(surgeon)).toEqual([]);
    expect(await heldCount(counselor, hernia, "te")).toBe(0);
  });

  it("lets a counselor take a line back from the doctor, and nobody else", async () => {
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const hernia = hospitalScript();
    const review = await reviewOf(counselor, hernia, "te");
    const line = lineOf(review, "risks.risks-l6");
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    expect(
      (await call(surgeon, "POST", `/lines/${line.id}/recall`)).status,
    ).toBe(403);
    expect(
      (await call(counselor, "POST", `/lines/${line.id}/recall`)).status,
    ).toBe(204);
    expect(
      lineOf(await reviewOf(counselor, hernia, "te"), "risks.risks-l6"),
    ).toMatchObject({ withDoctor: false, note: line.note });
    expect(sentFields(line.id)).toEqual({
      doctor_sent_by: null,
      doctor_sent_at: null,
    });
    expect(await heldList(surgeon)).toEqual([]);
    expect(
      (await call(counselor, "POST", `/versions/${review.version.id}/go-live`))
        .status,
    ).toBe(204);
  });

  it("refuses a surgeon keep on a line that is no longer held", async () => {
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const hernia = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
    const line = lineOf(
      await reviewOf(counselor, hernia, "te"),
      "risks.risks-l6",
    );
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    await call(counselor, "POST", `/lines/${line.id}/recall`);
    expect((await call(surgeon, "POST", `/lines/${line.id}/keep`)).status).toBe(
      409,
    );
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    await call(surgeon, "POST", `/lines/${line.id}/keep`);
    expect((await call(surgeon, "POST", `/lines/${line.id}/keep`)).status).toBe(
      409,
    );
    expect(
      lineOf(await reviewOf(counselor, hernia, "te"), "risks.risks-l6"),
    ).toMatchObject({
      check: line.check === "changed" ? "to_check" : line.check,
      note: [line.note, "Dr. Mehta read this line and kept the words."]
        .filter(Boolean)
        .join(" "),
    });
  });

  it("refuses a counselor edit on a held line before any paid check", async () => {
    const counselor = await cookie("counselor");
    const hernia = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
    const line = lineOf(
      await reviewOf(counselor, hernia, "te"),
      "risks.risks-l6",
    );
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    const res = await call(counselor, "POST", `/lines/${line.id}/edit`, {
      text: "[te-IN] new words",
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("Take it back");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      lineOf(await reviewOf(counselor, hernia, "te"), "risks.risks-l6"),
    ).toMatchObject({ text: line.text, withDoctor: true });
  });

  it("tries a Sarvam call again after a 429, and not after a 504", async () => {
    const counselor = await cookie("counselor");
    const hernia = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
    const line = lineOf(
      await reviewOf(counselor, hernia, "te"),
      "risks.risks-l6",
    );
    const edit = () =>
      call(counselor, "POST", `/lines/${line.id}/edit`, {
        text: "[te-IN] new words",
      });
    fetchMock.mockImplementationOnce(
      async () => new Response("{}", { status: 504 }),
    );
    expect((await edit()).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockClear();
    fetchMock.mockImplementationOnce(
      async () => new Response("{}", { status: 429 }),
    );
    expect((await edit()).status).toBe(200);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(fetchMock.mock.calls[0]?.[0]);
  });

  it("tries a voice clip again after a 429", async () => {
    const who = await cookie("counselor");
    const { procedureId } = await generated(who, ["te"]);
    const line = lineOf(
      await reviewOf(who, procedureId, "te"),
      "recovery.no_heavy_lifting.reexplain",
    );
    fetchMock.mockClear();
    let refused = false;
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith("/text-to-speech") && !refused) {
        refused = true;
        return new Response("{}", { status: 429 });
      }
      return sarvamStub(input, init);
    });
    const text = "[te-IN] Avoid lifting heavy things for some weeks.";
    const res = await call(who, "POST", `/lines/${line.id}/edit`, { text });
    expect(res.status).toBe(200);
    const voiced = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith("/text-to-speech"))
      .map(([, init]) => JSON.parse(String(init?.body)).text);
    expect(voiced).toEqual([text, text, text]);
  });

  it("does not try a voice clip again after an answer it cannot use", async () => {
    const who = await cookie("counselor");
    const { procedureId } = await generated(who, ["te"]);
    const line = lineOf(
      await reviewOf(who, procedureId, "te"),
      "recovery.no_heavy_lifting.reexplain",
    );
    for (const answer of [
      () => new Response("{}", { status: 200 }),
      () => new Response("{}", { status: 400 }),
    ]) {
      fetchMock.mockClear();
      fetchMock.mockImplementation(async (input, init) =>
        String(input).endsWith("/text-to-speech")
          ? answer()
          : sarvamStub(input, init),
      );
      const res = await call(who, "POST", `/lines/${line.id}/edit`, {
        text: "[te-IN] Avoid lifting heavy things for some weeks.",
      });
      expect(res.status).toBe(502);
      expect(
        fetchMock.mock.calls.filter(([url]) =>
          String(url).endsWith("/text-to-speech"),
        ),
      ).toHaveLength(1);
    }
  });

  it("answers 504 and saves nothing when an edit reaches its time limit", async () => {
    const counselor = await cookie("counselor");
    const hernia = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
    const before = lineOf(
      await reviewOf(counselor, hernia, "te"),
      "risks.risks-l6",
    );
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
      ms === 75_000 ? AbortSignal.abort() : timeout(ms),
    );
    const res = await call(counselor, "POST", `/lines/${before.id}/edit`, {
      text: "[te-IN] new words",
    });
    expect(res.status).toBe(504);
    expect((await res.json()).error).toBe(
      "This took too long. Nothing was saved; try again.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      lineOf(await reviewOf(counselor, hernia, "te"), "risks.risks-l6"),
    ).toMatchObject({ text: before.text, check: before.check });
  });

  describe("an edit past its time limit", () => {
    const KEY = "recovery.no_heavy_lifting.reexplain";
    type Answer = (
      input: string | URL | Request,
      init: RequestInit | undefined,
      stop: (afterMs: number) => void,
    ) => Promise<Response>;
    const hang: Answer = (_input, init, stop) => {
      stop(20);
      return new Promise((_resolve, reject) =>
        init?.signal?.addEventListener("abort", () =>
          reject(init.signal?.reason),
        ),
      );
    };
    const tooMany: Answer = async (_input, _init, stop) => {
      stop(20);
      return new Response("{}", { status: 429 });
    };

    // The limit runs out only once the edit reaches the stuck call, so each case shows that call stopping.
    async function editPast(path: string, answer: Answer) {
      const who = await cookie("counselor");
      const { procedureId } = await generated(who, ["te"]);
      const before = lineOf(await reviewOf(who, procedureId, "te"), KEY);
      const line = lineById(db, before.id);
      const version = line && loadVersion(db, line.versionId);
      if (!line || !version?.content) throw new Error("no generated line");
      const limit = new AbortController();
      let stoppedAt = 0;
      const stop = (afterMs: number) =>
        setTimeout(() => {
          stoppedAt = Date.now();
          limit.abort();
        }, afterMs);
      fetchMock.mockImplementation((input, init) =>
        String(input).endsWith(path)
          ? answer(input, init, stop)
          : sarvamStub(input, init),
      );
      await expect(
        editLine(db, {
          line,
          version: { ...version, content: version.content },
          text: "[te-IN] Avoid lifting heavy things for some weeks.",
          staffId: STAFF_IDS().counselor,
          capPaise: 15_000,
          deadline: limit.signal,
        }),
      ).rejects.toThrow(TimeUpError);
      expect(stoppedAt).toBeGreaterThan(0);
      expect(Date.now() - stoppedAt).toBeLessThan(500);
      expect(lineOf(await reviewOf(who, procedureId, "te"), KEY)).toMatchObject(
        { text: before.text, check: before.check },
      );
    }

    it("stops a translation still running and saves nothing", () =>
      editPast("/translate", hang));

    it("stops waiting to try a translation again and saves nothing", () =>
      editPast("/translate", tooMany));

    it("stops a voice clip still running and saves nothing", () =>
      editPast("/text-to-speech", hang));

    it("stops waiting to try a voice clip again and saves nothing", () =>
      editPast("/text-to-speech", tooMany));

    it("waits as long as Retry-After asks before trying a voice clip again", () => {
      let asked = false;
      return editPast("/text-to-speech", async (input, init, stop) => {
        if (asked) return sarvamStub(input, init);
        asked = true;
        stop(1500);
        return new Response("{}", {
          status: 429,
          headers: { "retry-after": "2" },
        });
      });
    });
  });

  it("clears the hold when the surgeon edits the held line, and notes who changed it", async () => {
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const hernia = hospitalScript();
    const review = await reviewOf(counselor, hernia, "te");
    const line = lineOf(review, "risks.risks-l6");
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    const words = `[te-IN] ${line.masterText.replace("can come back", "may return")}`;
    const res = await call(surgeon, "POST", `/lines/${line.id}/edit`, {
      text: words,
    });
    expect(res.status).toBe(200);
    const after = lineOf(
      await reviewOf(counselor, hernia, "te"),
      "risks.risks-l6",
    );
    expect(after).toMatchObject({
      withDoctor: false,
      check: "match",
      editedBy: "Dr. Mehta",
      text: words,
    });
    expect(after.note).toContain("Dr. Mehta changed this line.");
    expect(sentFields(line.id)).toEqual({
      doctor_sent_by: null,
      doctor_sent_at: null,
    });
    expect(await heldList(surgeon)).toEqual([]);
    expect(
      (await call(counselor, "POST", `/versions/${review.version.id}/go-live`))
        .status,
    ).toBe(204);
  });

  it("takes the surgeon's edit as the answer even when the meaning check says changed", async () => {
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const hernia = hospitalScript();
    const review = await reviewOf(counselor, hernia, "te");
    const line = lineOf(review, "risks.risks-l6");
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    const words = `[te-IN] ${line.masterText}`;
    expect(
      (await call(surgeon, "POST", `/lines/${line.id}/edit`, { text: words }))
        .status,
    ).toBe(200);
    const after = lineOf(
      await reviewOf(counselor, hernia, "te"),
      "risks.risks-l6",
    );
    expect(after).toMatchObject({
      withDoctor: false,
      check: "to_check",
      text: words,
    });
    expect(after.note).toContain("Dr. Mehta changed this line.");
    expect(
      (await call(counselor, "POST", `/versions/${review.version.id}/go-live`))
        .status,
    ).toBe(204);
  });

  it("refuses a counselor edit when the line is sent to the doctor during its check", async () => {
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const hernia = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
    const line = lineOf(
      await reviewOf(counselor, hernia, "te"),
      "risks.risks-l6",
    );
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    fetchMock.mockImplementationOnce(async (input, init) => {
      await gate;
      return sarvamStub(input, init);
    });
    const editing = call(counselor, "POST", `/lines/${line.id}/edit`, {
      text: "[te-IN] new words",
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(
      (await call(counselor, "POST", `/lines/${line.id}/doctor`)).status,
    ).toBe(204);
    release();
    const res = await editing;
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(
      "This line is with the doctor. Take it back to edit it.",
    );
    expect(
      lineOf(await reviewOf(counselor, hernia, "te"), "risks.risks-l6"),
    ).toMatchObject({
      text: line.text,
      note: line.note,
      check: line.check,
      withDoctor: true,
    });
    expect(await heldList(surgeon)).toHaveLength(1);
  });

  it("answers a repeat take back or send honestly", async () => {
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const hernia = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
    const line = lineOf(
      await reviewOf(counselor, hernia, "te"),
      "risks.risks-l6",
    );
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    db.prepare(
      "UPDATE procedure_lines SET doctor_sent_at = '2026-12-01T09:00:00.000Z' WHERE id = ?",
    ).run(line.id);
    const first = sentFields(line.id);
    expect(
      (await call(counselor, "POST", `/lines/${line.id}/doctor`)).status,
    ).toBe(204);
    expect(sentFields(line.id)).toEqual(first);
    await call(surgeon, "POST", `/lines/${line.id}/keep`);
    const res = await call(counselor, "POST", `/lines/${line.id}/recall`);
    expect(res.status).toBe(409);
    const { error } = await res.json();
    expect(error).toBe("The surgeon already answered this line.");
    expect(checkFile("server/procedures-routes.ts", `"${error}"`)).toEqual([]);
  });

  it("opens the held version while a newer one is being made, and counts the lines on it", async () => {
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const hernia = procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
    const review = await reviewOf(counselor, hernia, "te");
    const line = lineOf(review, "risks.risks-l6");
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    insertVersion(db, {
      procedureId: hernia,
      language: "te",
      masterVersion: review.version.masterVersion + 1,
      sourceName: "hernia-v2.txt",
      sourceSha256: "0".repeat(64),
      status: "generating",
    });
    const [held] = await heldList(surgeon);
    expect(held?.version).toBe(review.version.version);
    const opened = ReviewSchema.parse(
      await (
        await call(
          surgeon,
          "GET",
          `/${held?.procedureId}/${held?.language}?version=${held?.version}`,
        )
      ).json(),
    );
    expect(opened.version.id).toBe(review.version.id);
    expect(lineOf(opened, "risks.risks-l6").withDoctor).toBe(true);
    expect(await heldCount(counselor, hernia, "te")).toBe(1);
  });

  it("locks a version once it is live and retires the old live version", async () => {
    const who = await cookie("counselor");
    const hernia = hospitalScript();
    const review = await reviewOf(who, hernia, "hi");
    expect(
      (await call(who, "POST", `/versions/${review.version.id}/go-live`))
        .status,
    ).toBe(204);
    const live = await reviewOf(who, hernia, "hi");
    expect(live.version).toMatchObject({
      status: "live",
      approvedBy: "Sunita R.",
    });
    const line = live.lines[1];
    expect(
      (await call(who, "POST", `/lines/${line.id}/edit`, { text: "नया" }))
        .status,
    ).toBe(409);
    expect((await call(who, "POST", `/lines/${line.id}/doctor`)).status).toBe(
      409,
    );
    expect((await call(who, "POST", `/lines/${line.id}/recall`)).status).toBe(
      409,
    );
    expect(
      (await call(who, "POST", `/versions/${review.version.id}/go-live`))
        .status,
    ).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps a started session on its version after a newer one goes live", async () => {
    const who = await cookie("counselor");
    const hernia = hospitalScript();
    const v1 = (await reviewOf(who, hernia, "te")).version.id;
    await call(who, "POST", `/versions/${v1}/go-live`);
    const session = createSession(db, {
      patientName: "Ramesh Kumar",
      language: "te",
      ttlDays: 7,
      dailyCap: 100,
      procedureVersionId: v1,
    });
    const token = session?.patient_token ?? "";
    expect(
      (
        await app.request(`/s/${token}/start`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ language: "te", voice: "ishita" }),
        })
      ).status,
    ).toBe(204);

    const content = loadVersion(db, v1)?.content;
    if (!content) throw new Error("No content");
    const v2 = insertVersion(db, {
      procedureId: hernia,
      language: "te",
      masterVersion: 2,
      sourceName: "hernia-v2.txt",
      sourceSha256: "0".repeat(64),
      status: "review",
      content: { ...content, title: { ...content.title, en: "Hernia v2" } },
    });
    expect((await call(who, "POST", `/versions/${v2}/go-live`)).status).toBe(
      204,
    );
    expect(loadVersion(db, v1)?.status).toBe("retired");

    const view = await (await app.request(`/s/${token}`)).json();
    expect(view.procedure.title.en).toBe(EXAMPLE_NAME);
    const fresh = createSession(db, {
      patientName: "Ramesh Kumar",
      language: "te",
      ttlDays: 7,
      dailyCap: 100,
      procedureVersionId: v2,
    });
    expect(fresh?.procedure_version_id).toBe(v2);
  });

  it("is for signed-in staff, and only a counselor uploads or generates", async () => {
    expect((await app.request("/procedures")).status).toBe(401);
    const surgeon = await cookie("surgeon");
    expect((await upload(surgeon, "a.txt", NEW_SHEET)).status).toBe(403);
    expect(
      (await call(surgeon, "POST", "/generate", { sha256: "0".repeat(64) }))
        .status,
    ).toBe(403);
    expect((await call(surgeon, "GET", "")).status).toBe(200);
  });
});

describe("the example", () => {
  const example = () => procedureByName(db, EXAMPLE_NAME)?.id ?? 0;

  function restart() {
    db.close();
    db = openDb(dir);
    app = mount();
  }

  // Every column of the seeded versions and their lines, but the line ids, which a start may renumber.
  const seededRows = () => ({
    versions: db
      .prepare(
        `SELECT id, language, version, master_version, source_name, source_sha256, content, status, approved_by,
           approved_at FROM procedure_versions WHERE procedure_id = ? AND version = 1 ORDER BY id`,
      )
      .all(example()),
    lines: db
      .prepare(
        `SELECT l.version_id, l.line_key, l.master_text, l.text, l.back_text, l.meaning_check, l.note, l.edited_by,
           l.edited_at, l.with_doctor, l.doctor_sent_by, l.doctor_sent_at
         FROM procedure_lines l JOIN procedure_versions v ON v.id = l.version_id
         WHERE v.procedure_id = ? AND v.version = 1 ORDER BY l.version_id, l.line_key`,
      )
      .all(example()),
  });

  // What the server allowed before this guard: anyone with the demo PIN made the example live.
  const madeLive = (versionId: number) =>
    db
      .prepare(
        "UPDATE procedure_versions SET status = 'live', approved_by = ?, approved_at = ? WHERE id = ?",
      )
      .run(STAFF_IDS().counselor, new Date().toISOString(), versionId);

  async function sessionOnLiveExample() {
    const who = await cookie("counselor");
    const hi = await reviewOf(who, example(), "hi");
    madeLive(hi.version.id);
    const session = createSession(db, {
      patientName: "Ramesh Kumar",
      language: "hi",
      ttlDays: 7,
      dailyCap: 100,
      procedureVersionId: hi.version.id,
    });
    if (!session) throw new Error("No session");
    return { hi, session };
  }

  const start = (token: string, language: Language) =>
    app.request(`/s/${token}/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ language, voice: "ishita" }),
    });

  const exampleRowCounts = () =>
    db
      .prepare(
        `SELECT (SELECT count(*) FROM procedure_versions WHERE procedure_id = @id) AS versions,
           (SELECT count(*) FROM procedure_lines l JOIN procedure_versions v ON v.id = l.version_id
            WHERE v.procedure_id = @id) AS lines`,
      )
      .get({ id: example() });

  it("starts a session made on the live example", async () => {
    const { session } = await sessionOnLiveExample();
    expect((await start(session.patient_token, "hi")).status).toBe(204);
  });

  it("still starts that session on its own version after a start puts the example back in review", async () => {
    const { hi, session } = await sessionOnLiveExample();
    restart();
    expect((await start(session.patient_token, "te")).status).toBe(409);
    expect((await start(session.patient_token, "hi")).status).toBe(204);
    expect(
      db
        .prepare("SELECT procedure_version_id FROM sessions WHERE id = ?")
        .get(session.id),
    ).toEqual({ procedure_version_id: hi.version.id });
  });

  it("keeps the words a session used, and puts a fresh seeded copy in review", async () => {
    vi.stubEnv("SARVAM_API_KEY", undefined);
    const counselor = await cookie("counselor");
    const seeded = await reviewOf(counselor, example(), "hi");
    const words = (r: Review) =>
      r.lines.map((l) => [l.key, l.text, l.backText, l.check, l.note]);
    for (const [key, text] of [
      ["about.about-l1", "अनुमोदित शब्द"],
      ["about.repair.label", "मरम्मत की बात"],
    ])
      expect(
        (
          await call(
            counselor,
            "POST",
            `/lines/${lineOf(seeded, key).id}/edit`,
            { text },
          )
        ).status,
      ).toBe(200);
    const { hi, session } = await sessionOnLiveExample();
    expect((await start(session.patient_token, "hi")).status).toBe(204);

    restart();

    expect(loadVersion(db, hi.version.id)?.status).toBe("retired");
    expect(
      JSON.stringify(
        await (await app.request(`/s/${session.patient_token}`)).json(),
      ),
    ).toContain("अनुमोदित शब्द");
    expect(
      JSON.stringify(
        await (await app.request(`/s/${session.patient_token}/recap`)).json(),
      ),
    ).toContain("मरम्मत की बात");
    const record = await app.request(`/record/${session.summary_token}`, {
      headers: { cookie: await cookie("surgeon") },
    });
    expect(record.status).toBe(200);
    expect(JSON.stringify(await record.json())).toContain("मरम्मत की बात");

    const tour = ReviewSchema.parse(
      await (await app.request("/demo/review/hi")).json(),
    );
    expect(tour.version).toMatchObject({ version: 2, status: "review" });
    expect(tour.version.id).not.toBe(hi.version.id);
    expect(words(tour)).toEqual(words(seeded));
    const hospital = await (await app.request("/demo/hospital")).json();
    expect(
      OperationSchema.array()
        .parse(hospital.operations)
        .find((o) => o.id === example())
        ?.languages.find((l) => l.language === "hi"),
    ).toMatchObject({ versionId: tour.version.id, status: "review" });
    expect(
      (await call(counselor, "POST", `/versions/${tour.version.id}/go-live`))
        .status,
    ).toBe(409);
  });

  it("makes the fresh copy once, not on every start", async () => {
    await sessionOnLiveExample();
    restart();
    const counts = exampleRowCounts();
    const fresh = ReviewSchema.parse(
      await (await app.request("/demo/review/hi")).json(),
    ).version.id;
    restart();
    restart();
    expect(exampleRowCounts()).toEqual(counts);
    expect(
      ReviewSchema.parse(await (await app.request("/demo/review/hi")).json())
        .version,
    ).toMatchObject({ id: fresh, status: "review" });
  });

  it("never writes the example over a generated copy of its sheet", async () => {
    const who = await cookie("counselor");
    const seeded = await reviewOf(who, example(), "hi");
    const content = loadVersion(db, seeded.version.id)?.content;
    // Before Generate refused the example's name, an edited copy of the example sheet could make a master 2 with clips.
    const generated = insertVersion(db, {
      procedureId: example(),
      language: "hi",
      masterVersion: 2,
      sourceName: EXAMPLE_SOURCE,
      sourceSha256: "1".repeat(64),
      status: "review",
      content,
    });
    const own = textSlots(content!).find((s) => s.text.audio?.startsWith("v"));
    const file = clipFile(
      db,
      `v${generated}/${own?.text.audio?.split("/")[1]}`,
      "ishita",
    )!;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "old generated words");
    restart();
    const shown = await reviewOf(who, example(), "hi");
    expect(shown.version.id).toBe(seeded.version.id);
    expect(loadVersion(db, generated)?.status).toBe("retired");
    expect(
      shown.lines.filter((l) => l.clip?.includes(`/v${generated}/`)),
    ).toEqual([]);
  });

  it("stays in review: go live answers 409 with a plain reason", async () => {
    const who = await cookie("counselor");
    const review = await reviewOf(who, example(), "hi");
    const res = await call(
      who,
      "POST",
      `/versions/${review.version.id}/go-live`,
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "The example stays in review so everyone can try it.",
    });
    expect(loadVersion(db, review.version.id)).toMatchObject({
      status: "review",
      approvedBy: undefined,
      approvedAt: undefined,
    });
  });

  it("still lets a hospital's own script go live", async () => {
    const who = await cookie("counselor");
    const review = await reviewOf(who, hospitalScript(), "hi");
    expect(
      (await call(who, "POST", `/versions/${review.version.id}/go-live`))
        .status,
    ).toBe(204);
  });

  it("keeps every line action on the example", async () => {
    vi.stubEnv("SARVAM_API_KEY", undefined);
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const review = await reviewOf(counselor, example(), "te");
    const edited = lineOf(review, "about.about-l1");
    const held = lineOf(review, "risks.risks-l6");
    expect(
      (
        await call(counselor, "POST", `/lines/${edited.id}/edit`, {
          text: "కొత్త మాటలు",
        })
      ).status,
    ).toBe(200);
    for (const [who, action] of [
      [counselor, "doctor"],
      [counselor, "recall"],
      [counselor, "doctor"],
      [surgeon, "keep"],
    ])
      expect(
        (await call(who, "POST", `/lines/${held.id}/${action}`)).status,
      ).toBe(204);
  });

  it("tells the review and the tour which operation is the example", async () => {
    const who = await cookie("counselor");
    expect((await reviewOf(who, example(), "te")).procedure.example).toBe(true);
    const gallbladder = loadVersion(db, 1)?.procedureId ?? 0;
    expect((await reviewOf(who, gallbladder, "te")).procedure.example).toBe(
      false,
    );
    const tour = ReviewSchema.parse(
      await (await app.request("/demo/review/hi")).json(),
    );
    expect(tour.procedure.example).toBe(true);
  });

  it("goes back to its seeded state on every start, and nothing else does", async () => {
    vi.stubEnv("SARVAM_API_KEY", undefined);
    const counselor = await cookie("counselor");
    const surgeon = await cookie("surgeon");
    const seeded = seededRows();
    const hi = await reviewOf(counselor, example(), "hi");
    const te = await reviewOf(counselor, example(), "te");
    await call(
      counselor,
      "POST",
      `/lines/${lineOf(hi, "about.about-l1").id}/edit`,
      {
        text: "नए शब्द",
      },
    );
    await call(
      counselor,
      "POST",
      `/lines/${lineOf(hi, "risks.risks-l6").id}/doctor`,
    );
    const kept = lineOf(te, "risks.risks-l6").id;
    await call(counselor, "POST", `/lines/${kept}/doctor`);
    await call(surgeon, "POST", `/lines/${kept}/keep`);
    await call(
      counselor,
      "POST",
      `/lines/${lineOf(te, "risks.risks-l3").id}/doctor`,
    );
    madeLive(hi.version.id);
    const gallbladderLine = db
      .prepare("SELECT id FROM procedure_lines WHERE version_id = 1 LIMIT 1")
      .get() as { id: number };
    db.prepare(
      "UPDATE procedure_lines SET text = 'changed here', with_doctor = 1 WHERE id = ?",
    ).run(gallbladderLine.id);
    expect(seededRows()).not.toEqual(seeded);

    restart();

    expect(seededRows()).toEqual(seeded);
    expect(
      db
        .prepare("SELECT text, with_doctor FROM procedure_lines WHERE id = ?")
        .get(gallbladderLine.id),
    ).toEqual({ text: "changed here", with_doctor: 1 });
    expect(await heldList(surgeon)).toEqual([]);
  });

  it("drops a stopped run on the example at start, so its row shows no alert", async () => {
    const who = await cookie("counselor");
    db.prepare(
      `INSERT INTO generation_runs (procedure_id, estimate_paise, cap_paise, status, error, started_at)
       VALUES (?, 100, 15000, 'error', 'The run stopped.', ?)`,
    ).run(example(), new Date().toISOString());
    const runOf = async () =>
      OperationSchema.array()
        .parse(await (await call(who, "GET", "")).json())
        .find((o) => o.id === example())?.run;
    expect(await runOf()).toMatchObject({ error: "The run stopped." });

    restart();

    expect(await runOf()).toBeUndefined();
  });

  it("knows the example sheet again after start, even if its stored hash changed", async () => {
    const who = await cookie("counselor");
    db.prepare(
      "UPDATE procedure_versions SET source_sha256 = ? WHERE procedure_id = ?",
    ).run("0".repeat(64), example());

    restart();

    const info = SheetInfoSchema.parse(
      await (await upload(who, "hernia-consent-sheet.txt", SHEET)).json(),
    );
    expect(info.existing?.procedureId).toBe(example());
  });

  it("refuses Generate under the example's name before any spend, and takes another name", async () => {
    const who = await cookie("counselor");
    const info = SheetInfoSchema.parse(
      await (await upload(who, "hernia-new.txt", NEW_SHEET)).json(),
    );
    const res = await call(who, "POST", "/generate", {
      sha256: info.sha256,
      name: ` ${EXAMPLE_NAME.toUpperCase()} `,
      languages: ["te"],
      voices: ["ishita"],
      surgeonId: STAFF_IDS().surgeon,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "That name belongs to the example. Use another name.",
    });
    expect(
      db.prepare("SELECT count(*) AS n FROM generation_runs").get(),
    ).toEqual({ n: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    const { run, procedureId } = await generated(who);
    expect(run.status).toBe("done");
    expect(procedureId).not.toBe(example());
  });

  it("puts a later version of the example aside on start, so the seeded one is in review again", async () => {
    const who = await cookie("counselor");
    const seeded = await reviewOf(who, example(), "te");
    const content = loadVersion(db, seeded.version.id)?.content;
    const later = insertVersion(db, {
      procedureId: example(),
      language: "te",
      masterVersion: 2,
      sourceName: "hernia-v2.txt",
      sourceSha256: "0".repeat(64),
      status: "generating",
      content,
    });
    finishVersion(db, later);
    expect((await reviewOf(who, example(), "te")).version.id).toBe(later);

    restart();

    expect(loadVersion(db, later)?.status).toBe("retired");
    expect((await reviewOf(who, example(), "te")).version).toMatchObject({
      id: seeded.version.id,
      status: "review",
    });
  });

  it("disables Approve on the example and says why, in the tour too", async () => {
    const review = ReviewSchema.parse(
      await (await app.request("/demo/review/hi")).json(),
    );
    const me = {
      id: STAFF_IDS().counselor,
      name: "Sunita R.",
      role: "counselor" as const,
      title: "Counselor",
      chip: "SR",
      hospital: "City Hospital",
    };
    const render = (shown: Review) => {
      const html = renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(ProceduresReview, {
            me,
            given: { review: shown, language: "hi" },
          }),
        ),
      );
      const approve = html
        .match(/<button[^>]*>.*?<\/button>/gs)
        ?.find((b) => b.includes(copy.procedures.approve("Hindi", 1)));
      return { html, approve };
    };
    const shown = render(review);
    expect(shown.approve).toMatch(/ disabled=""/);
    const describedBy = / aria-describedby="([^"]+)"/.exec(
      shown.approve ?? "",
    )?.[1];
    expect(describedBy).toBeDefined();
    expect(
      shown.html.split(`id="${describedBy}"`)[1]?.split("</p>")[0],
    ).toContain(copy.procedures.exampleStays);
    const own = render({
      ...review,
      procedure: { ...review.procedure, example: false },
    });
    expect(own.approve).toBeDefined();
    expect(own.approve).not.toMatch(/ disabled=""/);
    expect(own.html).not.toContain(copy.procedures.exampleStays);
  });
});

describe("the operation's doctor", () => {
  const mehta = () => ({
    id: idOf("Dr. Mehta"),
    name: "Dr. Mehta",
    department: "General surgery",
  });
  const exampleId = () => procedureByName(db, EXAMPLE_NAME)?.id ?? 0;
  const giveTo = (surgeonId: number | null) =>
    db
      .prepare("UPDATE procedures SET surgeon_id = ? WHERE id = ?")
      .run(surgeonId, exampleId());

  it("shows each operation's doctor on the list, the live list and the review", async () => {
    const counselor = await cookie("counselor");
    const listed = z
      .array(OperationSchema)
      .parse(await (await call(counselor, "GET", "")).json());
    expect(listed.length).toBeGreaterThan(1);
    for (const operation of listed) expect(operation.doctor).toEqual(mehta());
    const live = z
      .array(LiveProcedureSchema)
      .parse(await (await call(counselor, "GET", "/live")).json());
    expect(live.length).toBeGreaterThan(0);
    for (const procedure of live) expect(procedure.doctor).toEqual(mehta());
    expect((await reviewOf(counselor, exampleId(), "te")).surgeons).toEqual([
      "Dr. Mehta",
    ]);
  });

  it("sends a held line only to the operation's doctor, and only they keep or edit it", async () => {
    const counselor = await cookie("counselor");
    const owner = await cookie("surgeon");
    const other = await cookieFor("Dr. Iyer");
    const line = lineOf(
      await reviewOf(counselor, exampleId(), "te"),
      "risks.risks-l6",
    );
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    expect((await heldList(owner)).map((l) => l.lineId)).toEqual([line.id]);
    expect(await heldList(other)).toEqual([]);
    const keep = await call(other, "POST", `/lines/${line.id}/keep`);
    expect(keep.status).toBe(403);
    expect((await keep.json()).error).toBe(
      "Only Dr. Mehta can keep or edit this line.",
    );
    const edit = await call(other, "POST", `/lines/${line.id}/edit`, {
      text: "Some new words.",
    });
    expect(edit.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      lineOf(await reviewOf(counselor, exampleId(), "te"), "risks.risks-l6")
        .withDoctor,
    ).toBe(true);

    giveTo(idOf("Dr. Iyer"));
    expect(await heldList(owner)).toEqual([]);
    expect((await heldList(other)).map((l) => l.lineId)).toEqual([line.id]);
    expect((await reviewOf(counselor, exampleId(), "te")).surgeons).toEqual([
      "Dr. Iyer",
    ]);
    expect((await call(owner, "POST", `/lines/${line.id}/keep`)).status).toBe(
      403,
    );
    expect((await call(other, "POST", `/lines/${line.id}/keep`)).status).toBe(
      204,
    );
  });

  it("lets any surgeon answer a line on an operation with no doctor", async () => {
    const counselor = await cookie("counselor");
    const other = await cookieFor("Dr. Iyer");
    giveTo(null);
    const line = lineOf(
      await reviewOf(counselor, exampleId(), "te"),
      "risks.risks-l6",
    );
    await call(counselor, "POST", `/lines/${line.id}/doctor`);
    expect((await heldList(await cookie("surgeon"))).length).toBe(1);
    expect((await heldList(other)).length).toBe(1);
    expect((await call(other, "POST", `/lines/${line.id}/keep`)).status).toBe(
      204,
    );
  });

  it("lets only the operation's doctor edit a line that is not held", async () => {
    const counselor = await cookie("counselor");
    const line = lineOf(
      await reviewOf(counselor, exampleId(), "te"),
      "risks.risks-l6",
    );
    const edit = await call(
      await cookieFor("Dr. Iyer"),
      "POST",
      `/lines/${line.id}/edit`,
      { text: "[te-IN] new words" },
    );
    expect(edit.status).toBe(403);
    expect((await edit.json()).error).toBe(
      "Only Dr. Mehta can keep or edit this line.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      (
        await call(await cookie("surgeon"), "POST", `/lines/${line.id}/edit`, {
          text: "[te-IN] new words",
        })
      ).status,
    ).toBe(200);
  });

  it("shows another surgeon the review without Keep or Edit, and says whose lines they are", async () => {
    const counselor = await cookie("counselor");
    const held = lineOf(
      await reviewOf(counselor, exampleId(), "te"),
      "risks.risks-l6",
    );
    await call(counselor, "POST", `/lines/${held.id}/doctor`);
    const review = await reviewOf(counselor, exampleId(), "te");
    expect(review.doctor).toEqual(mehta());
    const page = (id: number, name: string) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(ProceduresReview, {
            me: {
              id,
              name,
              role: "surgeon",
              title: "Surgeon",
              chip: "XX",
              hospital: "City Hospital",
            },
            given: { review, language: "te" },
          }),
        ),
      );
    const other = page(idOf("Dr. Iyer"), "Dr. Iyer");
    expect(other).not.toContain(`>${copy.procedures.editLine}<`);
    expect(other).not.toContain(copy.procedures.keepWords);
    expect(other).toContain(copy.procedures.onlyDoctor("Dr. Mehta"));
    const own = page(idOf("Dr. Mehta"), "Dr. Mehta");
    expect(own).toContain(`>${copy.procedures.editLine}<`);
    expect(own).toContain(copy.procedures.keepWords);
    expect(own).not.toContain(copy.procedures.onlyDoctor("Dr. Mehta"));
  });
});

describe("line review back link", () => {
  it.each([
    ["surgeon", "Dr. Mehta", "/staff", copy.surgeon.home],
    [
      "counselor",
      "Sunita R.",
      "/staff/procedures",
      copy.procedures.allOperations,
    ],
  ] as const)(
    "puts the %s's back link after the languages, not in them",
    async (role, name, to, label) => {
      const review = ReviewSchema.parse(
        await (await app.request("/demo/review/hi")).json(),
      );
      const html = renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(ProceduresReview, {
            me: {
              id: STAFF_IDS()[role],
              name,
              role,
              title: role,
              chip: "XX",
              hospital: "City Hospital",
            },
            given: { review, language: "hi" },
          }),
        ),
      );
      expect(html).toMatch(
        new RegExp(
          `<nav aria-label="${copy.procedures.languagesNav}"[^>]*>(?:(?!</nav>).)*</nav><a [^>]*href="${to}"[^>]*>${label}</a>`,
          "s",
        ),
      );
      expect(html).not.toContain(`>${copy.surgeon.homeTitle}</a>`);
    },
  );
});

describe("sheets", () => {
  function pdf(text: string): Uint8Array {
    const stream = `BT /F1 10 Tf 20 700 Td (${text}) Tj ET`;
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 2000 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ];
    let out = "%PDF-1.4\n";
    const offsets: number[] = [];
    objects.forEach((body, index) => {
      offsets.push(out.length);
      out += `${index + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    out += offsets
      .map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)
      .join("");
    out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new TextEncoder().encode(out);
  }

  it("reads the text of a PDF and counts its pages", async () => {
    const line =
      "An inguinal hernia is a bulge in the groin. The surgeon repairs the weak spot. Most people go home the same day or the next day. There may be bleeding. The wound can get an infection. ";
    const sheet = await readSheet("sheet.pdf", pdf(line + line));
    expect(sheet.pages).toBe(1);
    expect(sheet.text).toContain("inguinal hernia is a bulge");
    expect(sheet.words).toBeGreaterThan(40);
  });

  it("refuses a file that is not a PDF, .docx or .txt, and a sheet with almost no text", async () => {
    await expect(
      readSheet("sheet.png", new Uint8Array([1, 2, 3])),
    ).rejects.toThrow(/PDF, a .docx or a .txt/);
    await expect(
      readSheet("short.txt", new TextEncoder().encode("Too short.")),
    ).rejects.toThrow(/almost no text/);
    await expect(readSheet("x.pdf", pdf("hi"))).rejects.toThrow(
      /almost no text/,
    );
    const who = await cookie("counselor");
    const res = await upload(
      who,
      "bad.txt",
      new Uint8Array([0xff, 0xfe, 0x00]),
    );
    expect(res.status).toBe(400);
  });

  it.each(["broken.pdf", "broken.docx"])(
    "says %s could not be read, not that it is the wrong kind",
    async (name) => {
      await expect(
        readSheet(name, new TextEncoder().encode("not really a sheet")),
      ).rejects.toThrow("This file could not be read. Try another copy.");
    },
  );

  it("groups the size of a long sheet in the English way", async () => {
    const long = new TextEncoder().encode("word ".repeat(243_508));
    await expect(readSheet("long.txt", long)).rejects.toThrow(
      "This sheet has 1,217,539 characters. Upload one operation's sheet, up to 20,000.",
    );
  });

  it("serves the example sheet with the hash the seed uses", async () => {
    const who = await cookie("counselor");
    const res = await call(who, "GET", "/example-sheet");
    const info = SheetInfoSchema.parse(
      await (
        await upload(who, "x.txt", new Uint8Array(await res.arrayBuffer()))
      ).json(),
    );
    expect(info.existing?.nameEn).toBe(EXAMPLE_NAME);
  });
});

describe("checks without the model", () => {
  const sheet = SHEET.toString("utf8");

  it("flags a number or a medicine the sheet does not have, and a source it does not quote", () => {
    expect(
      sheetCheck("Most people go home in 3 days.", undefined, sheet),
    ).toEqual({
      check: "changed",
      note: expect.stringContaining("Not in the master: 3"),
    });
    expect(
      sheetCheck("You will take paracetamol.", undefined, sheet)?.note,
    ).toContain("paracetamol");
    expect(
      sheetCheck(
        "Back to work in one to two weeks.",
        "Most people go back to light work in one to two weeks.",
        sheet,
      ),
    ).toBeUndefined();
    expect(
      sheetCheck("Pain medicine helps.", "Take two tablets.", sheet),
    ).toMatchObject({
      check: "to_check",
    });
  });

  it("flags a number a translation adds, and leaves a dropped one to the model", () => {
    expect(
      numberCheck("Back in one to two weeks.", "Back in 1 to 2 weeks."),
    ).toBeUndefined();
    expect(numberCheck("Back in two weeks.", "Back in 3 weeks.")?.check).toBe(
      "changed",
    );
    expect(
      numberCheck("Home one or two days after.", "Home in a day or two."),
    ).toBeUndefined();
    expect(
      numberCheck("Make one bigger cut.", "Make a large cut."),
    ).toBeUndefined();
  });

  it("drops a dash the translator adds, and keeps a blank or a minus on a number", () => {
    for (const added of ["- Temporary drain", "-  Temporary drain"])
      expect(withoutAddedMark("Temporary drain", added)).toBe(
        "Temporary drain",
      );
    expect(withoutAddedMark("-2 degrees.", "- Keep cold.")).toBe("Keep cold.");
    expect(
      withoutAddedMark("Your surgeon is ____.", "____ is your surgeon."),
    ).toBe("____ is your surgeon.");
    expect(withoutAddedMark("Keep it at -2 degrees.", "-2 degrees.")).toBe(
      "-2 degrees.",
    );
    for (const spaced of [
      "- 20 degrees.",
      "-  20 degrees.",
      "- २० डिग्री।",
      "- ౨౦ డిగ్రీలు.",
      "- ½ degree.",
    ])
      expect(withoutAddedMark("Store it at -20 degrees.", spaced)).toBe(spaced);
    expect(withoutAddedMark("- Temporary drain", "- Temporary drain")).toBe(
      "- Temporary drain",
    );
    expect(
      withoutAddedMark("- 2 tablets after food.", "- two tablets after food."),
    ).toBe("- two tablets after food.");
  });

  it("splits text for the 1,000 character translate cap on sentence ends", () => {
    const sentence = "This is one sentence of the sheet. ";
    const pieces = chunks(sentence.repeat(60).trim());
    expect(pieces.every((p) => p.length <= 1000)).toBe(true);
    expect(pieces.join(" ")).toBe(sentence.repeat(60).trim());
  });

  it("builds the content shape with versioned clips and reviewed asks", () => {
    const { content } = buildScript(
      {
        about: STRUCTURE.about,
        risks: STRUCTURE.risks,
        recovery: STRUCTURE.recovery,
      },
      "Hernia",
    );
    const plain = buildScript(
      {
        ...STRUCTURE,
        about: { ...STRUCTURE.about, lines: ["You will be asleep."] },
      },
      "Hernia",
    );
    expect(plain.content.parts[0].lines[0]).toMatchObject({
      id: "about-l1",
      en: "You will be asleep.",
    });
    expect(plain.sources.has("about.about-l1")).toBe(false);
    expect(ProcedureSchema.parse(content)).toEqual(content);
    expect(content.parts[1].points[0]).toMatchObject({
      id: "comes_back",
      reexplain: { audio: "risks-comes-back-re" },
    });
    expect(content.parts[0].ask.audio).toBe("about-ask");
    expect(content.parts[0].points[0].words).toContain("repair");
  });
});

describe("clips", () => {
  it("serves a version's own clip only at its own language, and 404s a missing one", async () => {
    const who = await cookie("counselor");
    const { procedureId } = await generated(who, ["te"]);
    const te = await reviewOf(who, procedureId, "te");
    const clips = new Hono();
    clips.route("/audio", procedureClips(db));
    const path = lineOf(te, "about.about-l1").clip ?? "";
    const ok = await clips.request(path);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("audio/mpeg");
    expect((await clips.request(path.replace("/te/", "/hi/"))).status).toBe(
      404,
    );
    const hernia = await reviewOf(
      who,
      procedureByName(db, EXAMPLE_NAME)?.id ?? 0,
      "te",
    );
    expect(
      (
        await clips.request(
          `/audio/ishita/te/v${hernia.version.id}/hernia-about-l1.mp3`,
        )
      ).status,
    ).toBe(404);
  });
});

describe("patient view", () => {
  async function viewOf(versionId: number, language: Language) {
    const session = createSession(db, {
      patientName: "Ramesh Kumar",
      language,
      ttlDays: 7,
      dailyCap: 100,
      procedureVersionId: versionId,
    });
    return PatientViewSchema.parse(
      await (await app.request(`/s/${session?.patient_token}`)).json(),
    );
  }

  it("lists no clips for the hernia example, so the player asks for none, and offers only its live language", async () => {
    const who = await cookie("counselor");
    const hernia = hospitalScript();
    const hi = (await reviewOf(who, hernia, "hi")).version.id;
    await call(who, "POST", `/versions/${hi}/go-live`);
    const view = await viewOf(hi, "hi");
    expect(view.clips).toEqual({ ishita: [], ashutosh: [] });
    expect(view.languages).toEqual(["hi"]);
    const own = textSlots(view.procedure).filter((s) =>
      s.text.audio?.startsWith(`v${hi}/`),
    );
    expect(own.length).toBeGreaterThan(0);
  });

  it("lists a generated version's clips per voice, and drops one that is removed", async () => {
    const who = await cookie("counselor");
    const { procedureId } = await generated(who, ["te"]);
    const te = await reviewOf(who, procedureId, "te");
    const view = await viewOf(te.version.id, "te");
    const audio = `v${te.version.id}/about-l1`;
    expect(view.clips.ishita).toContain(audio);
    expect(view.clips.ashutosh).toContain(audio);
    rmSync(clipFile(db, audio, "ishita") ?? "");
    const after = await viewOf(te.version.id, "te");
    expect(after.clips.ishita).not.toContain(audio);
    expect(after.clips.ashutosh).toContain(audio);
    const gallbladder = await viewOf(loadVersion(db, 1)?.id ?? 0, "hi");
    expect(gallbladder.languages.toSorted()).toEqual(["en", "hi", "te"]);
    expect(view.languages).toEqual(["te"]);
  });
});

describe("guard", () => {
  it("allows approve and approved in the Procedures screens and copy, and nowhere on the server", () => {
    for (const file of [
      "src/copy.ts",
      "src/pages/staff/ProceduresList.tsx",
      "src/pages/staff/ProceduresNew.tsx",
      "src/pages/staff/ProceduresReview.tsx",
      "src/pages/staff/ProceduresParts.tsx",
      "server/procedures-routes.ts",
      "server/generate.ts",
      "content/hernia.json",
    ])
      expect(
        checkFile(
          file,
          readFileSync(new URL(`../${file}`, import.meta.url), "utf8"),
        ),
      ).toEqual([]);
    expect(
      checkFile(
        "server/procedures-routes.ts",
        'const a = "Approved by Sunita";',
      ),
    ).toHaveLength(1);
    expect(
      checkFile(
        "src/pages/staff/ProceduresReview.tsx",
        'const a = "Pending approval";',
      ),
    ).toHaveLength(1);
  });
});
