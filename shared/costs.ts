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

// A token is about 3 characters of English. Hindi and Telugu take more, so each of their characters counts as a token.
export const tokensFor = (chars: number, indicChars = 0) =>
  Math.ceil(chars / 3) + indicChars;

export const STRUCTURE_MAX_TOKENS = 8_000;
export const CHECK_MAX_TOKENS = 6_000;
export const CHAT_TRIES = 2;
// The longest system prompt with its example of the shape, rounded up.
const PROMPT_CHARS = 4_000;

// Measured: an 861-character sheet made 1,550 characters of script, the 1,409-character hernia sheet 1,886.
const SCRIPT_BASE_CHARS = 900;
export function scriptChars(sheetChars: number): number {
  return Math.min(6_000, SCRIPT_BASE_CHARS + sheetChars);
}
// Lines and re-explanations are spoken, titles and labels are not (90 percent in the real run; 0.95 adds margin).
const SPOKEN_SHARE = 0.95;
// Measured: Hindi and Telugu run 0.98 and 1.02 times the English length. 1.1 adds margin, and the back-translation
// and Indic clips are priced on it.
const INDIC_LENGTH = 1.1;

export type Estimate = {
  script: { chars: number; paise: number };
  check: { chars: number; paise: number };
  clips: { chars: number; paise: number };
  totalPaise: number;
  // The rupees shown: each row rounded up, so the rows add up to the total and the total never reads low.
  totalRupees: number;
};

// Priced the way the run's meter counts: every character sent to translate and to speech, and every chat at its
// largest answer on each try.
export function estimateRun(input: {
  sheetChars: number;
  languages: Language[];
  voices: Voice[];
}): Estimate {
  const script = scriptChars(input.sheetChars);
  const translated = input.languages.filter((l) => l !== "en").length;
  const forwardChars = script * translated;
  const indicChars = Math.ceil(script * INDIC_LENGTH);
  const backChars = indicChars * translated;
  const spoken = script * SPOKEN_SHARE;
  const clipChars = Math.ceil(
    input.languages.reduce(
      (sum, l) => sum + (l === "en" ? spoken : spoken * INDIC_LENGTH),
      0,
    ) * input.voices.length,
  );
  const structure =
    CHAT_TRIES *
    chatPaise(tokensFor(input.sheetChars + PROMPT_CHARS), STRUCTURE_MAX_TOKENS);
  // Each line goes to the check as the master, the translation and the back-translation.
  const checks =
    translated *
    CHAT_TRIES *
    chatPaise(
      tokensFor(script + indicChars + PROMPT_CHARS, indicChars),
      CHECK_MAX_TOKENS,
    );
  const scriptPaise = translatePaise(forwardChars) + structure;
  const checkPaise = translatePaise(backChars) + checks;
  const clipsPaise = speechPaise(clipChars);
  return {
    script: { chars: forwardChars, paise: scriptPaise },
    check: { chars: backChars, paise: checkPaise },
    clips: { chars: clipChars, paise: clipsPaise },
    totalPaise: Math.ceil(scriptPaise + checkPaise + clipsPaise),
    totalRupees: rupees(scriptPaise) + rupees(checkPaise) + rupees(clipsPaise),
  };
}
