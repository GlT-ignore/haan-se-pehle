import { z } from "zod";
import type { Language, Mode, Part } from "../shared/schema.ts";

const BASE_URL = "https://api.sarvam.ai";
const TIMEOUT_MS = 8_000;

type Keyless = { kind: "keyless" };
type Failed = { kind: "error"; status: number | undefined; message: string };

export type SttResult =
  | Keyless
  | Failed
  | { kind: "ok"; transcript: string; languageCode: string | undefined };
export type TtsResult =
  Keyless | Failed | { kind: "ok"; audio: Buffer; mimeType: "audio/mpeg" };
type Quoted = { id: string; quote: string };
export type CheckResult = Keyless | Failed | { kind: "ok"; covered: Quoted[] };
export type TranslateResult =
  Keyless | Failed | { kind: "ok"; english: string };

function apiKey(): string | undefined {
  return process.env.SARVAM_API_KEY?.trim() || undefined;
}

export function sarvamMode(): Mode {
  return apiKey() ? "sarvam" : "keyless";
}

// Every failure is logged here. Callers never pass transcripts or the key, and the detail stays in the log.
function fail(message: string, status?: number, detail?: string): Failed {
  console.error(detail ? `${message}: ${detail}` : message);
  return { kind: "error", status, message };
}

const SarvamError = z.object({
  error: z.object({ code: z.string().optional() }),
});

// Only the error code is logged: a body or its message can echo the input (a 422 repeats the transcript).
async function errorCode(res: Response): Promise<string | undefined> {
  try {
    return SarvamError.safeParse(await res.json()).data?.error.code;
  } catch {
    return undefined;
  }
}

async function post(
  path: string,
  key: string,
  body: FormData | object,
): Promise<{ kind: "ok"; json: unknown } | Failed> {
  const isForm = body instanceof FormData;
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      method: "POST",
      headers: {
        "api-subscription-key": key,
        ...(isForm ? {} : { "content-type": "application/json" }),
      },
      body: isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok)
      return fail(
        `Sarvam ${path} returned ${res.status}`,
        res.status,
        await errorCode(res),
      );
    return { kind: "ok", json: await res.json() };
  } catch (error) {
    // A parse message quotes the body and a bad header message quotes the key, so only the error name is logged.
    let detail = "unknown error";
    if (error instanceof SyntaxError) detail = "body is not JSON";
    else if (error instanceof Error) detail = error.name;
    return fail(`Sarvam ${path} request threw`, undefined, detail);
  }
}

const SttResponse = z.object({
  transcript: z.string(),
  language_code: z.string().nullish(),
});

// The session language is sent, not "unknown": codemix still keeps English words, and Telugu needs te-IN.
export async function stt(
  audio: Blob,
  filename: string,
  language: Language,
): Promise<SttResult> {
  const key = apiKey();
  if (!key) return { kind: "keyless" };
  const form = new FormData();
  form.append("file", audio, filename);
  form.append("model", "saaras:v4");
  form.append("mode", "codemix");
  form.append("language_code", `${language}-IN`);
  const res = await post("/speech-to-text", key, form);
  if (res.kind === "error") return res;
  const parsed = SttResponse.safeParse(res.json);
  if (!parsed.success) return fail("Sarvam STT returned an unexpected body");
  return {
    kind: "ok",
    transcript: parsed.data.transcript,
    languageCode: parsed.data.language_code ?? undefined,
  };
}

const TtsResponse = z.object({ audios: z.array(z.string().min(1)).min(1) });

// Field names and codecs from docs.sarvam.ai/api-reference-docs/text-to-speech/convert.
// voice is any bulbul:v3 speaker: Saathi's two, or Ramesh's in the demo tour (scripts only).
export async function tts(
  text: string,
  speech: { language: Language; voice: string },
): Promise<TtsResult> {
  const key = apiKey();
  if (!key) return { kind: "keyless" };
  const res = await post("/text-to-speech", key, {
    text,
    language_code: `${speech.language}-IN`,
    model: "bulbul:v3",
    speaker: speech.voice,
    output_audio_codec: "mp3",
    pace: 1,
  });
  if (res.kind === "error") return res;
  const parsed = TtsResponse.safeParse(res.json);
  if (!parsed.success) return fail("Sarvam TTS returned an unexpected body");
  return {
    kind: "ok",
    audio: Buffer.from(parsed.data.audios[0], "base64"),
    mimeType: "audio/mpeg",
  };
}

const ChatResponse = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string() }) }))
    .min(1),
});
const CheckOutput = z.object({
  covered: z.array(z.object({ id: z.string(), quote: z.string() })),
});

// Questions come from the patient's own sentences (shared/matcher.ts): asked for them, the model once invented
// "keyhole क्या है?" for an answer with no question in it. The quote lets the server see that the patient said the
// point: given ids alone, the model once counted a sugar medicine question as bleeding.
const CHECK_INSTRUCTIONS =
  "You check a patient's teach-back of one part of a surgery explanation. " +
  "Given the key points and the patient's words (Hindi, Telugu, English or mixed), list the points the patient stated in their own words. " +
  "For each one give its id and quote: the exact words from the answer that state it, copied character for character, never translated or reworded. " +
  "List only points the patient said can happen. A point the patient denies or says will not happen (for example 'infection nahi hoga' or 'no bleeding') is not stated. " +
  "A point the patient only asks about is not stated. Words about something else are not stated, even when they are about the operation. " +
  "When the answer states no point, give an empty list.";

export async function check(
  part: Part,
  transcript: string,
): Promise<CheckResult> {
  const key = apiKey();
  if (!key) return { kind: "keyless" };
  const ids = part.points.map((p) => p.id);
  // An empty enum is invalid JSON Schema, so a part with no points gets a plain string item.
  const idItem = ids.length
    ? { type: "string", enum: ids }
    : { type: "string" };
  // Same body shape as the M0 probe: json_schema strict and temperature 0, nothing unmeasured.
  const res = await post("/v1/chat/completions", key, {
    model: "sarvam-105b",
    messages: [
      { role: "system", content: CHECK_INSTRUCTIONS },
      {
        role: "user",
        content: JSON.stringify({
          // The short label ("Bigger cut") is too thin to judge a paraphrase against, so the full approved line goes.
          points: part.points.map((p) => ({
            id: p.id,
            meaning: p.reexplain.en,
          })),
          answer: transcript,
        }),
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "teach_back_check",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["covered"],
          properties: {
            covered: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["id", "quote"],
                properties: { id: idItem, quote: { type: "string" } },
              },
            },
          },
        },
      },
    },
    temperature: 0,
  });
  if (res.kind === "error") return res;
  try {
    const chat = ChatResponse.parse(res.json);
    const output = CheckOutput.parse(
      JSON.parse(chat.choices[0].message.content),
    );
    return {
      kind: "ok",
      covered: output.covered.filter((c) => ids.includes(c.id)),
    };
  } catch {
    // The parse error can quote the model output, which can repeat the patient's words.
    return fail("Sarvam check returned a body that is not the expected JSON");
  }
}

// mayura:v1 takes up to 1,000 characters per call (docs.sarvam.ai/api-reference-docs/text/translate); an answer's
// English line keeps the same cap, so it stays one call.
export const TRANSLATE_MAX_CHARS = 1000;

const TranslateResponse = z.object({ translated_text: z.string() });

// The English line under an answer for the surgeon. It comes from the translate model, not the check: asked for
// both, the check model once wrote an English line the patient never said. Live, mayura:v1 dropped a clause of a
// Hindi answer and invented a sentence for a Telugu one, so answers use sarvam-translate:v1. It takes only the
// formal mode and no output_script (docs.sarvam.ai/api-reference-docs/text/translate and
// docs.sarvam.ai/api/api-guides-tutorials/models/sarvam-translate).
export async function translateToEnglish(
  text: string,
  from: Language,
): Promise<TranslateResult> {
  const key = apiKey();
  if (!key) return { kind: "keyless" };
  const res = await post("/translate", key, {
    input: text,
    source_language_code: `${from}-IN`,
    target_language_code: "en-IN",
    model: "sarvam-translate:v1",
    mode: "formal",
    numerals_format: "international",
  });
  if (res.kind === "error") return res;
  const english = TranslateResponse.safeParse(res.json).data?.translated_text;
  if (!english?.trim())
    return fail("Sarvam translate returned an unexpected body");
  return { kind: "ok", english: english.trim() };
}
