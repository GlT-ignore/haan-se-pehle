import {
  HINDI_NEGATORS,
  dropTagNa,
  hasWholeWord,
  mentionsKeyPoint,
} from "./matcher.ts";
import type { Point } from "./schema.ts";

export const MAX_TRIES = 3;
export const RECORD_SECONDS = 25;

const YES_WORDS = [
  "haan",
  "haa",
  "han",
  "hanji",
  "ji",
  "theek hai",
  "thik hai",
  "sahi",
  "yes",
  "yeah",
  "ok",
  "okay",
  "हाँ",
  "हां",
  "जी",
  "ठीक है",
  "सही",
];

const NO_WORDS = [...HINDI_NEGATORS, "galat", "no", "nope", "गलत"];

// "No" wins over "yes" because a refusal often carries a yes word too ("sahi nahi hai").
// A trailing "na" after a yes word only asks for agreement ("theek hai na"), so it is dropped first.
export function readYesNo(text: string): "yes" | "no" | undefined {
  const untagged = dropTagNa(text);
  const hasYes = YES_WORDS.some((w) => hasWholeWord(untagged, w));
  const answer = hasYes ? untagged : text;
  if (NO_WORDS.some((w) => hasWholeWord(answer, w))) return "no";
  return hasYes ? "yes" : undefined;
}

function countWords(text: string): number {
  return text
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean).length;
}

// Unheard repeats the ask without using a try; a single key-point word ("khoon") is a real answer.
export function isUnheard(text: string, points: Point[]): boolean {
  const words = countWords(text);
  if (words === 0) return true;
  return words < 2 && !mentionsKeyPoint(points, text);
}
