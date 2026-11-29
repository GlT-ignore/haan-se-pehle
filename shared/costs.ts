import type { Language, Voice } from "./schema.ts";

export const rupees = (paise: number) => Math.ceil(paise / 100);

// docs.sarvam.ai/api-reference-docs/getting-started/pricing, pay as you go, checked 29 Nov 2026. Prices exclude GST.
export const PRICES = {
  speechPer1000Chars: 3,
  translatePer1000Chars: 2,
  chatInputPerMillionTokens: 10,
  chatOutputPerMillionTokens: 25,
  gst: 0.18,
} as const;

const withGst = (rupees: number) => rupees * (1 + PRICES.gst);

export const translatePaise = (chars: number) =>
  withGst((chars / 1000) * PRICES.translatePer1000Chars) * 100;
export const speechPaise = (chars: number) =>
  withGst((chars / 1000) * PRICES.speechPer1000Chars) * 100;
export const chatPaise = (inputTokens: number, outputTokens: number) =>
  withGst(
    (inputTokens / 1e6) * PRICES.chatInputPerMillionTokens +
      (outputTokens / 1e6) * PRICES.chatOutputPerMillionTokens,
  ) * 100;

// A token is about 3 characters of English, and fewer for Hindi and Telugu, so 3 errs high.
export const tokensFor = (chars: number) => Math.ceil(chars / 3);

// Room the model gets to think and answer; the cap check counts all of it before the call.
export const STRUCTURE_MAX_TOKENS = 8_000;
export const CHECK_MAX_TOKENS = 6_000;
const PROMPT_CHARS = 3_000;

// Before anything runs, the script length is unknown: a patient script is about half the sheet, within limits.
export function scriptChars(sheetChars: number): number {
  return Math.min(6_000, Math.max(1_200, Math.round(sheetChars * 0.5)));
}
// Lines and re-explanations are spoken; titles and labels are not.
const SPOKEN_SHARE = 0.85;

export type Estimate = {
  script: { chars: number; paise: number };
  check: { chars: number; paise: number };
  clips: { chars: number; paise: number };
  totalPaise: number;
  // The rupees shown: each row rounded up, so the rows add up to the total and the total never reads low.
  totalRupees: number;
};

export function estimateRun(input: {
  sheetChars: number;
  languages: Language[];
  voices: Voice[];
}): Estimate {
  const script = scriptChars(input.sheetChars);
  const translated = input.languages.filter((l) => l !== "en").length;
  const translateChars = script * translated;
  const spoken = Math.round(script * SPOKEN_SHARE);
  const clipChars = spoken * input.languages.length * input.voices.length;
  const structure = chatPaise(
    tokensFor(input.sheetChars + PROMPT_CHARS),
    STRUCTURE_MAX_TOKENS,
  );
  const checks =
    translated *
    chatPaise(tokensFor(script * 2 + PROMPT_CHARS), CHECK_MAX_TOKENS);
  const scriptPaise = translatePaise(translateChars) + structure;
  const checkPaise = translatePaise(translateChars) + checks;
  const clipsPaise = speechPaise(clipChars);
  return {
    script: { chars: translateChars, paise: scriptPaise },
    check: { chars: translateChars, paise: checkPaise },
    clips: { chars: clipChars, paise: clipsPaise },
    totalPaise: Math.ceil(scriptPaise + checkPaise + clipsPaise),
    totalRupees: rupees(scriptPaise) + rupees(checkPaise) + rupees(clipsPaise),
  };
}
