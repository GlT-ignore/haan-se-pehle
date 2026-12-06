import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type Database from "better-sqlite3";
import { z } from "zod";
import {
  CHAT_TRIES,
  CHECK_MAX_TOKENS,
  STRUCTURE_MAX_TOKENS,
  chatPaise,
  estimateRun,
  rupees,
  speechPaise,
  tokensFor,
  translatePaise,
} from "../shared/costs.ts";
import {
  ProcedureSchema,
  type Language,
  type LineCheck,
  type Procedure,
  type Voice,
} from "../shared/schema.ts";
import {
  clearHold,
  finishVersion,
  insertLines,
  insertVersion,
  lineById,
  nextMasterVersion,
  saveContent,
  textSlots,
  type LineRow,
  type NewLine,
  type ProcedureVersion,
  type TextSlot,
} from "./procedures.ts";
import { sarvamMode, tts } from "./sarvam.ts";
import type { Sheet } from "./sheet.ts";

const BASE_URL = "https://api.sarvam.ai";
const CHAT_TIMEOUT_MS = 180_000;
const TRANSLATE_TIMEOUT_MS = 30_000;
const PARALLEL_CALLS = 2;
const RETRIES = 4;
const RETRY_CAP_MS = 60_000;
const RETRY_STATUSES = new Set([429, 500, 502, 503]);
const VOICES: Voice[] = ["ishita", "ashutosh"];
const LANGUAGE_NAMES: Record<Language, string> = {
  hi: "Hindi",
  te: "Telugu",
  en: "English",
};

export class CapReached extends Error {
  name = "CapReached";
}

export class TimeUpError extends Error {
  name = "TimeUpError";
}

class CallError extends Error {
  name = "CallError";
}

// Spend is counted before each call, at its most, so a run stops before the call that would pass the cap.
// An edit's time limit rides on the meter because the meter already reaches every call and every wait to try again.
class Meter {
  spent = 0;
  readonly cap: number;
  readonly deadline: AbortSignal | undefined;
  constructor(cap: number, deadline?: AbortSignal) {
    this.cap = cap;
    this.deadline = deadline;
  }
  reserve(paise: number): void {
    if (this.deadline?.aborted) throw new TimeUpError();
    if (this.spent + paise > this.cap) throw new CapReached();
    this.spent += paise;
  }
  settle(reserved: number, actual: number): void {
    this.spent += actual - reserved;
  }
}

function apiKey(): string {
  const key = process.env.SARVAM_API_KEY?.trim();
  if (!key) throw new CallError("Sarvam key not set");
  return key;
}

async function pause(ms: number, deadline: AbortSignal | undefined) {
  try {
    await sleep(ms, undefined, { signal: deadline });
  } catch {
    throw new TimeUpError();
  }
}

// Sarvam's retry guide: only these statuses, 1 s doubling to at most 60 s, 5 tries in all, Retry-After when sent (docs.sarvam.ai/api/getting-started/errors-troubleshooting).
export function retryDelay(
  status: number | undefined,
  attempt: number,
  retryAfter: string | undefined,
): number | undefined {
  if (status !== undefined && !RETRY_STATUSES.has(status)) return undefined;
  if (attempt >= RETRIES) return undefined;
  const asked =
    retryAfter !== undefined && /^\d+$/.test(retryAfter.trim())
      ? Number(retryAfter) * 1000
      : 0;
  return Math.min(asked > 0 ? asked : 1000 * 2 ** attempt, RETRY_CAP_MS);
}

// Only the path and status reach the log: a Sarvam error body can quote the sheet text.
async function post(
  path: string,
  body: object,
  timeoutMs: number,
  deadline: AbortSignal | undefined,
): Promise<unknown> {
  const key = apiKey();
  for (let attempt = 0; ; attempt++) {
    let status: number | undefined;
    let retryAfter: string | undefined;
    try {
      const res = await fetch(`${BASE_URL}${path}`, {
        method: "POST",
        headers: {
          "api-subscription-key": key,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        signal: deadline
          ? AbortSignal.any([AbortSignal.timeout(timeoutMs), deadline])
          : AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return await res.json();
      status = res.status;
      retryAfter = res.headers.get("retry-after") ?? undefined;
    } catch (error) {
      if (deadline?.aborted) throw new TimeUpError();
      if (error instanceof SyntaxError)
        throw new CallError(`Sarvam ${path} sent a body that is not JSON`);
    }
    const wait = retryDelay(status, attempt, retryAfter);
    if (wait === undefined)
      throw new CallError(
        status === undefined
          ? `Sarvam ${path} did not answer`
          : `Sarvam ${path} returned ${status}`,
      );
    await pause(wait, deadline);
  }
}

async function inParallel<T, R>(
  items: T[],
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL_CALLS, items.length) }, lane),
  );
  return results;
}

// mayura:v1 takes up to 1,000 characters per call (docs.sarvam.ai/api-reference-docs/text/translate).
const MAYURA_MAX_CHARS = 1000;

export function chunks(text: string, max = MAYURA_MAX_CHARS): string[] {
  const out: string[] = [];
  let current = "";
  const push = (piece: string) => {
    if (!current) current = piece;
    else if (current.length + 1 + piece.length <= max) current += ` ${piece}`;
    else {
      out.push(current);
      current = piece;
    }
  };
  for (const sentence of text.split(/(?<=[.!?।])\s+/)) {
    if (sentence.length <= max) {
      push(sentence);
      continue;
    }
    for (const word of sentence.split(/\s+/))
      push(word.length <= max ? word : word.slice(0, max));
  }
  if (current) out.push(current);
  return out;
}

const TranslateResponse = z.object({ translated_text: z.string() });

// Translate can put a list mark before a short line ("- Temporary drain"), which the check then reads as a change.
// A dash before a number may be its minus sign ("- 20 degrees"), so it stays.
const LIST_MARK = /^-\s+(?=[^\s\p{N}])/u;

export function withoutAddedMark(input: string, output: string): string {
  return /^-\s/.test(input) ? output : output.replace(LIST_MARK, "");
}

async function translate(
  meter: Meter,
  text: string,
  from: Language,
  to: Language,
): Promise<string> {
  const pieces: string[] = [];
  for (const piece of chunks(text)) {
    meter.reserve(translatePaise(piece.length));
    const json = await post(
      "/translate",
      {
        input: piece,
        source_language_code: `${from}-IN`,
        target_language_code: `${to}-IN`,
        model: "mayura:v1",
        // Code-mixed keeps the medical words patients use in English (bile, infection) in the patient's script.
        mode: to === "en" ? "formal" : "code-mixed",
        speaker_gender: "Female",
        numerals_format: "international",
      },
      TRANSLATE_TIMEOUT_MS,
      meter.deadline,
    );
    const parsed = TranslateResponse.safeParse(json);
    if (!parsed.success)
      throw new CallError("Sarvam translate sent an unexpected body");
    pieces.push(withoutAddedMark(piece, parsed.data.translated_text.trim()));
  }
  return pieces.join(" ");
}

const ChatResponse = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullish() }),
        finish_reason: z.string().nullish(),
      }),
    )
    .min(1),
  usage: z
    .object({ prompt_tokens: z.number(), completion_tokens: z.number() })
    .nullish(),
});

// Strict json_schema decoding ran away into whitespace (29 Nov probes), so the shape goes in the prompt and zod
// checks it.

async function chat<T>(
  meter: Meter,
  input: {
    system: string;
    example: object;
    user: string;
    name: string;
    maxTokens: number;
    output: z.ZodType<T>;
  },
): Promise<T> {
  const system = `${input.system}
Answer with one JSON object in exactly this shape, with your own content in place of the example's:
${JSON.stringify(input.example)}`;
  const prompt = system + input.user;
  const indic = prompt.replace(/\p{ASCII}/gu, "").length;
  for (let attempt = 1; ; attempt++) {
    const reserved = chatPaise(
      tokensFor(prompt.length - indic, indic),
      input.maxTokens,
    );
    meter.reserve(reserved);
    const json = await post(
      "/v1/chat/completions",
      {
        model: "sarvam-105b",
        messages: [
          { role: "system", content: system },
          { role: "user", content: input.user },
        ],
        response_format: { type: "json_object" },
        // Reasoning tokens count against max_tokens; null turns reasoning off (docs.sarvam.ai chat completions).
        reasoning_effort: null,
        temperature: 0,
        max_tokens: input.maxTokens,
      },
      CHAT_TIMEOUT_MS,
      meter.deadline,
    );
    const parsed = ChatResponse.safeParse(json);
    if (!parsed.success)
      throw new CallError("Sarvam chat sent an unexpected body");
    const usage = parsed.data.usage;
    meter.settle(
      reserved,
      usage
        ? chatPaise(usage.prompt_tokens, usage.completion_tokens)
        : reserved,
    );
    const choice = parsed.data.choices[0];
    const content = choice.message.content ?? "";
    try {
      if (choice.finish_reason === "length") throw new Error("cut off");
      return input.output.parse(
        JSON.parse(
          content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1),
        ),
      );
    } catch {
      // The parse error can quote the model's text, so only the step is named.
      if (attempt >= CHAT_TRIES)
        throw new CallError(
          `Sarvam chat ${input.name} did not come back as the asked JSON`,
        );
    }
  }
}

async function speak(
  meter: Meter,
  text: string,
  language: Language,
  voice: Voice,
): Promise<Buffer> {
  meter.reserve(speechPaise(text.length));
  for (let attempt = 0; ; attempt++) {
    const result = await tts(text, { language, voice }, meter.deadline);
    if (result.kind === "ok") return result.audio;
    if (meter.deadline?.aborted) throw new TimeUpError();
    if (result.kind === "keyless") throw new CallError("Sarvam key not set");
    const wait = retryDelay(result.status, attempt, result.retryAfter);
    if (wait === undefined) throw new CallError(result.message);
    await pause(wait, meter.deadline);
  }
}

const STRUCTURE_INSTRUCTIONS = [
  "You turn a hospital's English consent sheet into a short script that a voice assistant reads to a patient before the consent talk with the surgeon.",
  "Use only facts written in the sheet. Never add a number, a time, a medicine, a risk, a percentage or a promise that the sheet does not state. If the sheet does not cover something, leave it out.",
  "Write plain spoken English in short sentences, to the patient as 'you', at most 25 words a line.",
  "Three parts: about (what the operation is and how it is done), risks (the risks the sheet lists), recovery (what happens after the operation).",
  "Each part has 2 to 6 lines and 2 to 5 points. A point is one fact the patient should be able to say back: a short label of 1 to 3 words, one sentence that explains it again, and 6 to 12 keywords a patient might say for it: single words or two-word phrases, never sentences, in English, Hindi (Devanagari and Roman letters) and Telugu (Telugu script and Roman letters). End a keyword with * to match its longer forms (infect* finds infection).",
  "For every line and every point, copy the sentence of the sheet it comes from, word for word, into source.",
].join("\n");

const PART_IDS = ["about", "risks", "recovery"] as const;
const EXAMPLE_PART = {
  lines: [
    {
      text: "A short line to the patient.",
      source: "The sentence of the sheet it comes from, word for word.",
    },
  ],
  points: [
    {
      label: "Short label",
      meaning: "One sentence that explains the point again.",
      words: [
        "keyword",
        "keyword*",
        "हिंदी शब्द",
        "hindi shabd",
        "తెలుగు పదం",
        "telugu padam",
      ],
      source: "The sentence of the sheet it comes from, word for word.",
    },
  ],
};
const STRUCTURE_EXAMPLE = Object.fromEntries(
  PART_IDS.map((id) => [id, EXAMPLE_PART]),
);

const PartOut = z.object({
  lines: z
    .array(
      z.union([
        z.object({ text: z.string().trim().min(1), source: z.string() }),
        z.string().trim().min(1),
      ]),
    )
    .min(1)
    .max(8),
  points: z
    .array(
      z.object({
        label: z.string().trim().min(1),
        meaning: z.string().trim().min(1),
        words: z.array(z.string()),
        source: z.string(),
      }),
    )
    .min(1)
    .max(6),
});
const StructureOut = z.object({
  about: PartOut,
  risks: PartOut,
  recovery: PartOut,
});
type StructureOut = z.infer<typeof StructureOut>;

// Part titles and asks are fixed wording, already reviewed in every language for the gallbladder script.
const TEMPLATE = ProcedureSchema.parse(
  JSON.parse(
    readFileSync(
      new URL("../content/gallbladder.json", import.meta.url),
      "utf8",
    ),
  ),
);

function slug(text: string, taken: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "point";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  taken.add(id);
  return id;
}

const english = (en: string) => ({ hi: en, te: en, en });

// Other languages hold the English master until translated.
export function buildScript(
  out: StructureOut,
  name: string,
): { content: Procedure; sources: Map<string, string> } {
  const sources = new Map<string, string>();
  const parts = PART_IDS.map((partId) => {
    const template = TEMPLATE.parts.find((p) => p.id === partId);
    if (!template) throw new Error(`The template has no ${partId} part`);
    const taken = new Set<string>();
    const lines = out[partId].lines.map((line, index) => {
      const id = `${partId}-l${index + 1}`;
      if (typeof line === "string") return { id, ...english(line), audio: id };
      sources.set(`${partId}.${id}`, line.source);
      return { id, ...english(line.text), audio: id };
    });
    const points = out[partId].points.map((point) => {
      const id = slug(point.label, taken);
      sources.set(`${partId}.${id}.label`, point.source);
      sources.set(`${partId}.${id}.reexplain`, point.source);
      const words = [
        ...new Set(
          [...point.words, point.label]
            .map((w) => w.trim().toLowerCase())
            // The matcher looks for each keyword in the patient's words, so a whole sentence would never match.
            .filter((w) => w.length > 1 && w.split(/\s+/).length <= 3),
        ),
      ].slice(0, 40);
      return {
        id,
        label: english(point.label),
        words,
        exclude: [],
        reexplain: {
          ...english(point.meaning),
          audio: `${partId}-${id.replace(/_/g, "-")}-re`,
        },
      };
    });
    return {
      id: partId,
      title: structuredClone(template.title),
      lines,
      ask: structuredClone(template.ask),
      points,
      review: "needs hospital review" as const,
    };
  });
  const content = ProcedureSchema.parse({
    id: "generated",
    title: english(name),
    parts,
  });
  return { content, sources };
}

const DIGIT = /\d+(?:[.,]\d+)?/g;
const NUMBER_WORDS: Record<string, string> = {
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  twenty: "20",
  thirty: "30",
  forty: "40",
  fifty: "50",
  hundred: "100",
  thousand: "1000",
};
const NUMBER_WORD = new RegExp(
  `\\b(?:${Object.keys(NUMBER_WORDS).join("|")})\\b`,
  "gi",
);
const PERCENT = /\bper\s?cent\b|%/gi;
const MEDICAL_TERM =
  /\b[a-z]{3,}(?:itis|ectomy|otomy|ostomy|oscopy|plasty|algia|cillin|mycin|prazole|olol|pril|sartan|statin|azole|profen|amol|caine|parin|oxacin|cycline|thromb\w*)\b/gi;

export function numbersIn(text: string): Set<string> {
  const found = new Set<string>();
  for (const m of text.matchAll(DIGIT)) found.add(m[0].replace(",", "."));
  for (const m of text.matchAll(NUMBER_WORD))
    found.add(NUMBER_WORDS[m[0].toLowerCase()]);
  // "One" is as often an article ("one bigger cut", "a cut") as a count, so it is not read as a number.
  found.delete("1");
  if (PERCENT.test(text)) found.add("%");
  PERCENT.lastIndex = 0;
  return found;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}%]+/gu, " ")
    .trim();

type Verdict = { check: LineCheck; note: string | undefined };

export function sheetCheck(
  text: string,
  source: string | undefined,
  sheet: string,
): Verdict | undefined {
  const inSheet = numbersIn(sheet);
  const sheetWords = ` ${words(sheet)} `;
  const missing = [
    ...[...numbersIn(text)].filter((n) => !inSheet.has(n)),
    ...[...text.matchAll(MEDICAL_TERM)]
      .map((m) => m[0].toLowerCase())
      .filter((term) => !sheetWords.includes(` ${term} `)),
  ];
  if (missing.length > 0)
    return {
      check: "changed",
      note: `Not in the master: ${[...new Set(missing)].join(", ")}. The sheet does not say this.`,
    };
  if (source !== undefined && !sheetWords.includes(` ${words(source)} `))
    return {
      check: "to_check",
      note: "Not in the master word for word. Read this line against the sheet.",
    };
  return undefined;
}

// A number the master lacks changes the meaning, whatever the model says.
// A missing one is left to the model, since rough back-translations drop them.
export function numberCheck(
  master: string,
  other: string,
): Verdict | undefined {
  const inMaster = numbersIn(master);
  const extra = [...numbersIn(other)].filter((n) => !inMaster.has(n));
  if (extra.length === 0) return undefined;
  return {
    check: "changed",
    note: `A number that is not in the master: ${extra.join(", ")}.`,
  };
}

const CHECK_INSTRUCTIONS = (language: string) =>
  [
    `You check ${language} translations of the English master lines of a patient's operation script. For each line you get the master, the translation, and a machine back-translation into English.`,
    "Judge the translation itself. The back-translation is only a help and can be rough: a word it misreads while the translation says it well is not a change.",
    'Say match when the translation states the same facts as the master. Other words, synonyms (belly, stomach), English medical words kept in the translation, word order, tense, articles, punctuation and list marks are all fine: "- Temporary drain" and "Temporary drain" match.',
    "Say changed when the translation adds, drops or changes a fact, a number, a time, a risk, a medicine, a body part, who does something, or how sure or how likely something is (can, may, will, rarely, most often).",
    "Say unsure when you cannot tell. Give one entry for every key you were sent.",
    "For changed or unsure, give the reason in one short plain sentence a counselor can act on, quoting the words that differ. For match, give an empty reason.",
  ].join("\n");

const CheckOut = z.object({
  lines: z.array(
    z.object({
      key: z.string(),
      verdict: z.enum(["match", "changed", "unsure"]),
      reason: z.string(),
    }),
  ),
});

async function meaningCheck(
  meter: Meter,
  language: Language,
  pairs: { key: string; master: string; translation: string; back: string }[],
): Promise<Map<string, Verdict>> {
  const out = await chat(meter, {
    system: CHECK_INSTRUCTIONS(LANGUAGE_NAMES[language]),
    example: {
      lines: [
        { key: "the key of the line", verdict: "match", reason: "" },
        {
          key: "the key of another line",
          verdict: "changed",
          reason: 'The master says "can leak"; this says "leaks".',
        },
      ],
    },
    user: JSON.stringify(pairs),
    name: "meaning_check",
    maxTokens: CHECK_MAX_TOKENS,
    output: CheckOut,
  });
  const verdicts = new Map<string, Verdict>();
  for (const line of out.lines)
    verdicts.set(line.key, {
      check:
        line.verdict === "match"
          ? "match"
          : line.verdict === "changed"
            ? "changed"
            : "to_check",
      note: line.reason.trim() || undefined,
    });
  return verdicts;
}

const NO_VERDICT: Verdict = {
  check: "to_check",
  note: "The meaning check gave no answer for this line. Read it against the master.",
};
const TEMPLATE_NOTE =
  "Same words as the reviewed gallbladder script, in every language.";

export function clipsRoot(db: Database.Database): string {
  return join(dirname(db.name), "clips");
}

export function clipFile(
  db: Database.Database,
  audio: string,
  voice: Voice,
): string | undefined {
  const match = /^v(\d+)\/([a-z0-9-]+)$/.exec(audio);
  if (!match) return undefined;
  return join(clipsRoot(db), `v${match[1]}`, voice, `${match[2]}.mp3`);
}

export function versionClips(
  db: Database.Database,
  content: Procedure,
): Record<Voice, string[]> {
  const own = textSlots(content).flatMap((slot) =>
    slot.text.audio?.startsWith("v") ? [slot.text.audio] : [],
  );
  const present = (voice: Voice) =>
    own.filter((audio) => {
      const file = clipFile(db, audio, voice);
      return file !== undefined && existsSync(file);
    });
  return { ishita: present("ishita"), ashutosh: present("ashutosh") };
}

const isTemplate = (slot: TextSlot) =>
  slot.key.endsWith(".title") || slot.key.endsWith(".ask");

type Job = {
  procedureId: number;
  sheet: Sheet;
  languages: Language[];
  voices: Voice[];
  capPaise: number;
};

const steps = new Map<number, string>();
let running: number | undefined;

export const runStep = (runId: number) => steps.get(runId);
export const runInProgress = () => running;

export function estimateFor(job: Omit<Job, "procedureId" | "capPaise">) {
  return estimateRun({
    sheetChars: job.sheet.characters,
    languages: job.languages,
    voices: job.voices,
  });
}

export function startRun(db: Database.Database, job: Job): number {
  const masterVersion = nextMasterVersion(db, job.procedureId);
  const { runId, versions } = db.transaction(() => {
    const runId = Number(
      db
        .prepare(
          `INSERT INTO generation_runs (procedure_id, estimate_paise, cap_paise, status, started_at)
           VALUES (?, ?, ?, 'running', ?)`,
        )
        .run(
          job.procedureId,
          estimateFor(job).totalPaise,
          job.capPaise,
          new Date().toISOString(),
        ).lastInsertRowid,
    );
    const versions = new Map<Language, number>();
    for (const language of job.languages)
      versions.set(
        language,
        insertVersion(db, {
          procedureId: job.procedureId,
          language,
          masterVersion,
          sourceName: job.sheet.name,
          sourceSha256: job.sheet.sha256,
          status: "generating",
        }),
      );
    return { runId, versions };
  })();
  running = runId;
  void runJob(db, runId, job, versions);
  return runId;
}

function saveSpent(db: Database.Database, runId: number, meter: Meter) {
  db.prepare("UPDATE generation_runs SET spent_paise = ? WHERE id = ?").run(
    Math.ceil(meter.spent),
    runId,
  );
}

function endRun(
  db: Database.Database,
  runId: number,
  meter: Meter,
  status: "done" | "stopped" | "error",
  error?: string,
) {
  db.prepare(
    "UPDATE generation_runs SET status = ?, spent_paise = ?, error = ?, finished_at = ? WHERE id = ?",
  ).run(
    status,
    Math.ceil(meter.spent),
    error ?? null,
    new Date().toISOString(),
    runId,
  );
}

function dropVersions(db: Database.Database, versions: number[]): void {
  db.transaction(() => {
    for (const id of versions)
      db.prepare(
        "DELETE FROM procedure_versions WHERE id = ? AND status = 'generating'",
      ).run(id);
  })();
  for (const id of versions)
    rmSync(join(clipsRoot(db), `v${id}`), { recursive: true, force: true });
}

async function translateVersion(
  meter: Meter,
  language: Language,
  content: Procedure,
  sources: Map<string, string>,
  sheet: string,
): Promise<NewLine[]> {
  const slots = textSlots(content);
  if (language === "en")
    return slots.map((slot) => {
      const verdict = isTemplate(slot)
        ? { check: "match" as const, note: TEMPLATE_NOTE }
        : (sheetCheck(slot.text.en, sources.get(slot.key), sheet) ?? {
            check: "match" as const,
            note: undefined,
          });
      return {
        key: slot.key,
        masterText: slot.text.en,
        text: slot.text.en,
        backText: slot.text.en,
        ...verdict,
      };
    });
  const own = slots.filter((slot) => !isTemplate(slot));
  const translated = await inParallel(own, (slot) =>
    translate(meter, slot.text.en, "en", language),
  );
  own.forEach((slot, index) => (slot.text[language] = translated[index]));
  const back = await inParallel(own, (slot) =>
    translate(meter, slot.text[language], language, "en"),
  );
  const backs = new Map(own.map((slot, index) => [slot.key, back[index]]));
  const verdicts = await meaningCheck(
    meter,
    language,
    own.map((slot, index) => ({
      key: slot.key,
      master: slot.text.en,
      translation: slot.text[language],
      back: back[index],
    })),
  );
  return slots.map((slot) => {
    if (isTemplate(slot))
      return {
        key: slot.key,
        masterText: slot.text.en,
        text: slot.text[language],
        backText: slot.text.en,
        check: "match",
        note: TEMPLATE_NOTE,
      };
    const backText = backs.get(slot.key) ?? "";
    const verdict =
      sheetCheck(slot.text.en, sources.get(slot.key), sheet) ??
      numberCheck(slot.text.en, slot.text[language]) ??
      numberCheck(slot.text.en, backText) ??
      verdicts.get(slot.key) ??
      NO_VERDICT;
    return {
      key: slot.key,
      masterText: slot.text.en,
      text: slot.text[language],
      backText,
      ...verdict,
    };
  });
}

async function makeClips(
  db: Database.Database,
  meter: Meter,
  language: Language,
  content: Procedure,
  voices: Voice[],
): Promise<void> {
  const spoken = textSlots(content).filter(
    (slot) => slot.spoken && slot.text.audio?.startsWith("v"),
  );
  const work = voices.flatMap((voice) =>
    spoken.map((slot) => ({ voice, slot })),
  );
  await inParallel(work, async ({ voice, slot }) => {
    const file = clipFile(db, slot.text.audio ?? "", voice);
    if (!file) return;
    const text =
      voice === "ashutosh" && language === "hi"
        ? (slot.text.hiMale ?? slot.text.hi)
        : slot.text[language];
    const audio = await speak(meter, text, language, voice);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, audio);
  });
}

function withVersionAudio(content: Procedure, versionId: number): Procedure {
  const copy = structuredClone(content);
  for (const slot of textSlots(copy))
    if (slot.text.audio !== undefined && !isTemplate(slot))
      slot.text.audio = [`v${versionId}`, slot.text.audio].join("/");
  return copy;
}

const STOPPED = (capPaise: number) =>
  `Stopped before going over the ₹${rupees(capPaise)} cap for one run. Nothing was saved; try fewer languages or voices.`;

async function runJob(
  db: Database.Database,
  runId: number,
  job: Job,
  versions: Map<Language, number>,
): Promise<void> {
  const meter = new Meter(job.capPaise);
  try {
    steps.set(runId, "Writing the English script from the sheet");
    const name = (
      db
        .prepare("SELECT name_en FROM procedures WHERE id = ?")
        .get(job.procedureId) as { name_en: string }
    ).name_en;
    const out = await chat(meter, {
      system: STRUCTURE_INSTRUCTIONS,
      example: STRUCTURE_EXAMPLE,
      user: job.sheet.text,
      name: "consent_script",
      maxTokens: STRUCTURE_MAX_TOKENS,
      output: StructureOut,
    });
    const script = buildScript(out, name);
    saveSpent(db, runId, meter);
    const made: { versionId: number; content: Procedure; lines: NewLine[] }[] =
      [];
    for (const language of job.languages) {
      const versionId = versions.get(language);
      if (versionId === undefined) continue;
      steps.set(
        runId,
        language === "en"
          ? "Checking the English script against the sheet"
          : `Translating to ${LANGUAGE_NAMES[language]} and checking the meaning`,
      );
      const content = withVersionAudio(script.content, versionId);
      const lines = await translateVersion(
        meter,
        language,
        content,
        script.sources,
        job.sheet.text,
      );
      made.push({ versionId, content, lines });
      saveSpent(db, runId, meter);
    }
    steps.set(runId, "Making the voice clips");
    for (const [index, language] of job.languages.entries())
      await makeClips(db, meter, language, made[index].content, job.voices);
    db.transaction(() => {
      for (const version of made) {
        saveContent(db, version.versionId, version.content);
        insertLines(db, version.versionId, version.lines);
        finishVersion(db, version.versionId);
      }
      endRun(db, runId, meter, "done");
    })();
  } catch (error) {
    dropVersions(db, [...versions.values()]);
    if (error instanceof CapReached)
      endRun(db, runId, meter, "stopped", STOPPED(job.capPaise));
    else {
      console.error(
        `Generate run ${runId} stopped:`,
        error instanceof Error ? error.message : "unknown error",
      );
      endRun(
        db,
        runId,
        meter,
        "error",
        error instanceof CallError
          ? `${error.message}. Nothing was saved; try again.`
          : "The run hit an error. Nothing was saved; try again.",
      );
    }
  } finally {
    steps.delete(runId);
    if (running === runId) running = undefined;
  }
}

export function recoverRuns(db: Database.Database): void {
  const stale = (
    db
      .prepare("SELECT id FROM procedure_versions WHERE status = 'generating'")
      .all() as { id: number }[]
  ).map((row) => row.id);
  if (stale.length > 0) dropVersions(db, stale);
  db.prepare(
    `UPDATE generation_runs SET status = 'error', error = 'The server restarted during the run. Nothing was saved; try again.',
       finished_at = ? WHERE status = 'running'`,
  ).run(new Date().toISOString());
}

// Without a key it saves the words, asks for a check by hand and drops the old clips, so the player shows captions,
// not stale audio.
export async function editLine(
  db: Database.Database,
  input: {
    line: LineRow;
    version: ProcedureVersion & { content: Procedure };
    text: string;
    staffId: number;
    capPaise: number;
    // The surgeon's name when a surgeon edits: saving a line sent to them answers the hold.
    surgeon?: string;
    deadline: AbortSignal;
  },
): Promise<{ spentPaise: number }> {
  const { line, version, text, surgeon } = input;
  const language = version.language;
  const content = structuredClone(version.content);
  const slot = textSlots(content).find((s) => s.key === line.key);
  if (!slot)
    throw new Error(`Line ${line.key} is not in version ${version.id}`);
  slot.text[language] = text;
  // Ashutosh's own Hindi form belonged to the old words.
  if (language === "hi") delete slot.text.hiMale;
  const meter = new Meter(input.capPaise, input.deadline);
  let backText: string | undefined = language === "en" ? text : undefined;
  let verdict: Verdict = {
    check: "to_check",
    note: "Key not set, so the meaning was not checked. Read it against the master.",
  };
  const clipFiles = VOICES.flatMap((voice) => {
    const file = clipFile(db, slot.text.audio ?? "", voice);
    return file !== undefined && existsSync(file) ? [{ voice, file }] : [];
  });
  const clips: { file: string; audio: Buffer }[] = [];
  if (sarvamMode() === "sarvam") {
    if (language !== "en")
      backText = await translate(meter, text, language, "en");
    const verdicts = await meaningCheck(meter, language, [
      {
        key: line.key,
        master: line.masterText,
        translation: text,
        back: backText ?? text,
      },
    ]);
    verdict =
      numberCheck(line.masterText, text) ??
      numberCheck(line.masterText, backText ?? text) ??
      verdicts.get(line.key) ??
      NO_VERDICT;
    for (const { voice, file } of clipFiles)
      clips.push({ file, audio: await speak(meter, text, language, voice) });
  }
  db.transaction(() => {
    const still = db
      .prepare("SELECT status FROM procedure_versions WHERE id = ?")
      .get(version.id) as { status: string } | undefined;
    if (still?.status !== "review") throw new LockedError();
    // Read again: the line may have been sent to the doctor while its words were being checked.
    const held = lineById(db, line.id)?.withDoctor;
    if (held && !surgeon) throw new HeldError();
    const answering = held ? surgeon : undefined;
    saveContent(db, version.id, content);
    db.prepare(
      `UPDATE procedure_lines SET text = ?, back_text = ?, meaning_check = ?, note = ?, edited_by = ?, edited_at = ?
       WHERE id = ?`,
    ).run(
      text,
      backText ?? null,
      // The surgeon is the one the line was sent to, so their words stand like a keep: read by hand, not blocked.
      answering && verdict.check === "changed" ? "to_check" : verdict.check,
      [verdict.note, answering && `${answering} changed this line.`]
        .filter(Boolean)
        .join(" ") || null,
      input.staffId,
      new Date().toISOString(),
      line.id,
    );
    if (answering) clearHold(db, line.id);
  })();
  // Only after the words are saved: a clip with no new recording is removed, so the player shows the caption.
  for (const { file } of clipFiles) rmSync(file, { force: true });
  for (const clip of clips) writeFileSync(clip.file, clip.audio);
  return { spentPaise: Math.ceil(meter.spent) };
}

export class LockedError extends Error {
  name = "LockedError";
}

export class HeldError extends Error {
  name = "HeldError";
}
