import {
  HINDI_NEGATORS,
  TELUGU_NEGATORS,
  deniesInTelugu,
  dropTagNa,
  dropWholeWord,
  hasWholeWord,
  mentionsKeyPoint,
} from "./matcher.ts";
import type { Part, Point } from "./schema.ts";

export const MAX_TRIES = 3;
export const RECORD_SECONDS = 25;

export function isFinished(
  part: Part,
  covered: Set<string>,
  tries: number,
): boolean {
  return tries >= MAX_TRIES || part.points.every((p) => covered.has(p.id));
}

const YES_WORDS = [
  "haan",
  "haa",
  "han",
  "hanji",
  "ji",
  "theek hai",
  "thik hai",
  "sahi",
  "bilkul",
  "yes",
  "yeah",
  "yep",
  "sure",
  "ok",
  "okay",
  "right",
  "correct",
  "हाँ",
  "हां",
  "जी",
  "ठीक",
  "ठीक है",
  "सही",
  "ओके",
  "बिल्कुल",
  "అవును",
  "అవునండి",
  "అవునండీ",
  "ఔను",
  "సరే",
  "సరి",
  "సరిగ్గా",
  "హా",
  "ఓకే",
  "కరెక్ట్",
  "avunu",
  "aunu",
  "avnu",
  "sare",
  "sari",
];

const NO_WORDS = [
  ...HINDI_NEGATORS,
  ...TELUGU_NEGATORS,
  "galat",
  "no",
  "nope",
  "nah",
  "not",
  "never",
  "wrong",
  "incorrect",
  "गलत",
  "తప్పు",
  "tappu",
];

// These say yes with a negator in them, so each one is taken out before the negators are read.
const YES_PHRASES = [
  "don't mind",
  "dont mind",
  "do not mind",
  "no problem",
  "no issue",
  "koi baat nahi",
  "koi baat nahin",
  "koi dikkat nahi",
  "koi dikkat nahin",
  "koi problem nahi",
  "कोई बात नहीं",
  "कोई दिक्कत नहीं",
  "పర్వాలేదు",
  "ఫర్వాలేదు",
  "పర్లేదు",
  "parvaledu",
  "parvaledhu",
  "parledu",
];

// "No" wins over "yes" because a refusal often carries a yes word too ("sahi nahi hai").
// A trailing "na" after a yes word only asks for agreement ("theek hai na"), so it is dropped first.
// A yes asked back ("haan?") is a patient who did not hear, so it is unclear; in "theek hai na?" the tag holds the "?".
export function readYesNo(text: string): "yes" | "no" | undefined {
  const phrased = YES_PHRASES.find((p) => hasWholeWord(text, p));
  const said = YES_PHRASES.reduce((rest, p) => dropWholeWord(rest, p), text);
  const untagged = dropTagNa(said);
  if (untagged.endsWith("?")) return undefined;
  const hasYes =
    phrased !== undefined || YES_WORDS.some((w) => hasWholeWord(untagged, w));
  const answer = hasYes ? untagged : said;
  if (
    NO_WORDS.some((w) => hasWholeWord(answer, w)) ||
    untagged.includes("n't") ||
    deniesInTelugu(answer)
  )
    return "no";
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
