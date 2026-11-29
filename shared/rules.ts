import {
  HINDI_NEGATORS,
  TELUGU_NEGATORS,
  deniesInTelugu,
  dropTagNa,
  dropWholeWord,
  hasWholeWord,
  isQuestion,
  match,
  mentionsKeyPoint,
  wholeWordsIn,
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

const RECORDING_WORDS = [
  "recording",
  "record",
  "रिकॉर्डिंग",
  "रिकार्डिंग",
  "रेकॉर्डिंग",
  "रिकॉर्ड",
  "रिकार्ड",
  "రికార్డింగ్",
  "రికార్డింగ్ని",
  "రికార్డింగ్ను",
  "రికార్డ్",
  "రికార్డు",
];
// Hindi and Telugu put the verb after the word for recording ("recording band karo", "రికార్డింగ్ ఆపండి").
const STOP_AFTER = [
  "band",
  "bandh",
  "बंद",
  "rok do",
  "roko",
  "rokiye",
  "rok dijiye",
  "रोक दो",
  "रोको",
  "रोकिए",
  "रोक दीजिए",
  "mat karo",
  "mat kariye",
  "मत करो",
  "मत कीजिए",
  "nahi chahiye",
  "nahin chahiye",
  "नहीं चाहिए",
  "off",
  "ऑफ",
  "ఆపండి",
  "ఆపండీ",
  "ఆపు",
  "ఆపేయండి",
  "ఆపేయి",
  "ఆపెయ్యండి",
  "aapandi",
  "apandi",
  "aapu",
  "aapeyandi",
  "వద్దు",
  "వద్దండి",
  "vaddu",
  "vaddandi",
  "ఆఫ్",
  "చేయకండి",
  "చెయ్యకండి",
  "చేయొద్దు",
  "చెయ్యొద్దు",
  "cheyakandi",
  "cheyoddu",
];
// English puts the verb first ("stop the recording", "don't record").
const STOP_BEFORE = [
  "stop",
  "end",
  "turn off",
  "switch off",
  "no",
  "no more",
  "don't",
  "dont",
  "do not",
];

const STOP_PHRASES = RECORDING_WORDS.flatMap((word) => [
  ...STOP_AFTER.flatMap((verb) => [
    `${word} ${verb}`,
    `${word} ko ${verb}`,
    `${word} को ${verb}`,
  ]),
  ...STOP_BEFORE.flatMap((verb) =>
    ["", "the ", "this ", "my "].map((filler) => `${verb} ${filler}${word}`),
  ),
]).sort((a, b) => b.length - a.length);

const stopPhrasesIn = wholeWordsIn(STOP_PHRASES);

const OTHER_NEGATORS = [
  ...HINDI_NEGATORS,
  ...TELUGU_NEGATORS,
  "not",
  "never",
  "no",
  "dont",
  "cannot",
];

function denies(text: string): boolean {
  return (
    OTHER_NEGATORS.some((w) => hasWholeWord(text, w)) ||
    /n't/.test(text) ||
    deniesInTelugu(text)
  );
}

// "Recording band karo" stops the recording. A request with a denial outside its own words ("recording band mat
// karo", "don't stop recording") or asked as a question ("recording band karoon?") does not; the button always works.
export function asksToStopRecording(text: string): boolean {
  const said = dropTagNa(text);
  if (said.endsWith("?") || isQuestion(said, [])) return false;
  const found = stopPhrasesIn(said);
  const phrase = STOP_PHRASES.find((p) => found.has(p));
  return phrase !== undefined && !denies(dropWholeWord(said, phrase));
}

const DIGIT_WORDS: Record<string, string> = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  shunya: "0",
  ek: "1",
  do: "2",
  teen: "3",
  char: "4",
  chaar: "4",
  paanch: "5",
  panch: "5",
  chhe: "6",
  chhah: "6",
  saat: "7",
  aath: "8",
  nau: "9",
  शून्य: "0",
  एक: "1",
  दो: "2",
  तीन: "3",
  चार: "4",
  पाँच: "5",
  पांच: "5",
  छह: "6",
  छः: "6",
  सात: "7",
  आठ: "8",
  नौ: "9",
  సున్నా: "0",
  ఒకటి: "1",
  రెండు: "2",
  మూడు: "3",
  నాలుగు: "4",
  ఐదు: "5",
  ఆరు: "6",
  ఏడు: "7",
  ఎనిమిది: "8",
  తొమ్మిది: "9",
};

// Speech to text writes a read-out code as digits in any script or as number words, so all become ASCII digits.
export function digitsSaid(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[౦-౯]/g, (d) => String(d.charCodeAt(0) - 0x0c66))
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .map((word) => DIGIT_WORDS[word] ?? word.replace(/\D/g, ""))
    .join("");
}

// The code read from the screen counts when its digits come in order anywhere in the reply.
export function saidCode(text: string, code: string): boolean {
  return code !== "" && digitsSaid(text).includes(code);
}

// What the patient says at the last question is kept for the surgeon, unless it is only a no or too short to be one.
export function finalQuestion(text: string): string | undefined {
  const words = text.trim();
  const asked = match([], words).questions;
  if (asked.length > 0) return asked.join(" ");
  if (readYesNo(words) !== undefined || words.split(/\s+/).length < 3)
    return undefined;
  return words;
}
