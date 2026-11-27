import type { Point } from "./schema.ts";

// \b is ASCII-only in JS, so word edges are found with Unicode letter and mark classes to cover Devanagari.
const EDGE = "[\\p{L}\\p{M}\\p{N}]";

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// NFC splits a precomposed nukta letter (ख़) into letter plus nukta, so dropping the nukta lets ख़ून match खून.
// Apostrophe look-alikes fold to ' so "won‘t" still denies, and hyphens to spaces so "blood-test" meets its exclude.
function normalize(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\u093C\u200C\u200D]/g, "")
    .replace(/['‘’ʼ`´＇]/g, "'")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function anyWord(words: string[], extra = ""): RegExp {
  const options = words.map((w) => escape(normalize(w)));
  if (extra) options.push(extra);
  return new RegExp(`(?<!${EDGE})(?:${options.join("|")})(?!${EDGE})`, "u");
}

// A cue ending in * is a stem ("infect*" finds "infection"); any other cue is a whole word, so "pus" skips "push".
function cuePattern(cue: string, flags = "u"): RegExp {
  if (!cue.endsWith("*")) return new RegExp(anyWord([cue]).source, flags);
  return new RegExp(
    `(?<!${EDGE})${escape(normalize(cue.slice(0, -1)))}`,
    flags,
  );
}

export function hasWholeWord(text: string, word: string): boolean {
  return anyWord([word]).test(normalize(text));
}

export const HINDI_NEGATORS = [
  "nahin",
  "nahi",
  "nahiin",
  "nahee",
  "nahii",
  "naheen",
  "nhi",
  "nhin",
  "nehi",
  "nai",
  "na",
  "mat",
  "नहीं",
  "नही",
  "नहीँ",
  "नहिं",
  "नहि",
  "ना",
  "न",
  "मत",
];

// These deny a point but are not a no answer, so they stay out of HINDI_NEGATORS. "Khoon thodi bahega" means
// "as if it would bleed".
const DENYING_WORDS = [
  "bina",
  "baghair",
  "bagair",
  "begair",
  "thodi",
  "बिना",
  "बगैर",
  "थोड़ी",
];

// Speech to text often writes English words in Devanagari, as it does "ब्लीडिंग".
const ENGLISH_NEGATORS = [
  "no",
  "nope",
  "nah",
  "not",
  "never",
  "नो",
  "नॉट",
  "नेवर",
  "डोंट",
  "none",
  "nor",
  "neither",
  "nothing",
  "without",
  "zero",
  "unlikely",
  "impossible",
  "ruled out",
  "free",
  "safe from",
  "cannot",
  "dont",
  "wont",
  "cant",
  "isnt",
  "arent",
  "doesnt",
  "didnt",
  "wasnt",
  "werent",
  "shouldnt",
  "wouldnt",
  "couldnt",
];

const NEGATOR = anyWord(
  [...HINDI_NEGATORS, ...DENYING_WORDS, ...ENGLISH_NEGATORS],
  "\\p{L}*n't",
);

// In a yes/no answer a clause-final "na" asks for agreement ("theek hai na"), so readYesNo drops it first.
const TAG_NA = new RegExp(`(?<!${EDGE})(?:na|ना|न)[\\s\\p{P}]*$`, "u");

export function dropTagNa(text: string): string {
  return normalize(text).replace(TAG_NA, "").trim();
}

// A sentence with one of these has its own verb; a verbless one ("khoon।") right before a question is its topic.
// Hindi future forms end in -ega/-egi/-enge (गा/गी/गे).
const PREDICATE = anyWord(
  [
    "hai",
    "hain",
    "ho",
    "hoga",
    "hogi",
    "hoge",
    "honge",
    "hota",
    "hoti",
    "hote",
    "tha",
    "thi",
    "sakta",
    "sakti",
    "sakte",
    "raha",
    "rahi",
    "rahe",
    "hua",
    "hui",
    "hue",
    "lagta",
    "lagti",
    "है",
    "हैं",
    "हो",
    "होगा",
    "होगी",
    "होंगे",
    "होता",
    "होती",
    "होते",
    "था",
    "थी",
    "थे",
    "सकता",
    "सकती",
    "सकते",
    "रहा",
    "रही",
    "रहे",
    "हुआ",
    "हुई",
    "हुए",
    "लगता",
    "लगती",
    "is",
    "are",
    "am",
    "was",
    "were",
    "be",
    "been",
    "will",
    "would",
    "can",
    "could",
    "may",
    "might",
    "must",
    "shall",
    "should",
    "has",
    "have",
    "had",
    "do",
    "does",
    "did",
    "get",
    "gets",
    "got",
  ],
  "\\p{L}*n't|\\p{L}+(?:ega|egi|enge)|[\\p{L}\\p{M}]+(?:गा|गी|गे)|(?:happen|occur|need|heal)\\p{L}*",
);

const HINDI_QUESTION_WORDS = anyWord([
  "kya",
  "kia",
  "kyaa",
  "kitne",
  "kitna",
  "kitni",
  "kab",
  "kaise",
  "kaisa",
  "kaisi",
  "kyun",
  "kyon",
  "kyu",
  "kaun",
  "kaunsa",
  "kaunsi",
  "kaunse",
  "kahan",
  "kahaan",
  "kidhar",
  "kis",
  "kise",
  "kisko",
  "क्या",
  "कितने",
  "कितना",
  "कितनी",
  "कब",
  "कैसे",
  "कैसा",
  "कैसी",
  "क्यों",
  "क्यूँ",
  "क्यूं",
  "कौन",
  "कौनसा",
  "कौनसी",
  "कहाँ",
  "कहां",
  "किधर",
  "किस",
  "किसे",
  "किसको",
]);

// A question, a request to explain again or a doubt asks from anywhere, since speech to text drops commas:
// "Bleeding how long does it last", "infection ke baare mein samjhaiye", "I have a doubt about bleeding".
const QUESTION_PHRASES = anyWord([
  "how long",
  "how much",
  "how many",
  "how often",
  "what about",
  "what if",
  "what happens",
  "what to do",
  "tell me",
  "explain",
  "ask about",
  "want to know",
  "any chance",
  "any risk",
  "doubt",
  "doubts",
  "doubtful",
  "batao",
  "bataiye",
  "samjhao",
  "samjhaiye",
  "poochna",
  "puchna",
  "बताओ",
  "बताइए",
  "बताइये",
  "समझाओ",
  "समझाइए",
  "समझाइये",
  "पूछना",
]);

const JOINER = new RegExp(
  `[,;]|${anyWord(["and", "but", "so", "aur", "lekin", "magar", "और", "लेकिन", "मगर"]).source}`,
  "u",
);

// A lone "where" or "when" is often a joining word ("leak from where the gallbladder was"), so it only asks at the
// start of a clause or before an auxiliary ("what are the chances").
const QUESTION_WORDS = ["what", "how", "when", "why", "where", "which", "who"];

const AUXILIARIES = [
  "is",
  "are",
  "am",
  "was",
  "were",
  "do",
  "does",
  "did",
  "will",
  "would",
  "can",
  "could",
  "should",
  "shall",
  "may",
  "might",
  "must",
  "has",
  "have",
  "had",
];

// An opening auxiliary asks before a subject or a point ("can I eat", "is bleeding common"), not before a verb
// ("can get an infection") or Hindi ("is mein").
const SUBJECTS = [
  "i",
  "you",
  "we",
  "they",
  "he",
  "she",
  "it",
  "there",
  "this",
  "that",
  "the",
  "a",
  "an",
  "my",
  "your",
  "people",
  "everyone",
  "anything",
  "anyone",
];

// "Is it" asks from anywhere in a clause ("bleeding is it normal"). "Do it" and "there" are left out, so "they will
// do it" and "bleeding is there" stay statements.
const ASKING_AUXILIARIES = [
  "is",
  "are",
  "was",
  "will",
  "would",
  "can",
  "could",
  "should",
  "does",
];
const ASKING_PRONOUNS = ["it", "that", "i", "you", "we", "they"];

function startsWithPoint(points: Point[], text: string): boolean {
  const normalized = normalize(text);
  return points.some((p) =>
    p.words.some((w) =>
      new RegExp(`^(?:${cuePattern(w).source})`, "u").test(normalized),
    ),
  );
}

export function isQuestion(sentence: string, points: Point[]): boolean {
  const text = normalize(sentence.trim());
  if (
    text.endsWith("?") ||
    HINDI_QUESTION_WORDS.test(text) ||
    QUESTION_PHRASES.test(text)
  )
    return true;
  return text.split(JOINER).some((clause) => {
    const words = clause
      .split(" ")
      .map((w) => w.replace(/[^\p{L}\p{M}]/gu, ""))
      .filter(Boolean);
    const [first = "", second = ""] = words;
    if (QUESTION_WORDS.includes(first)) return true;
    if (
      AUXILIARIES.includes(first) &&
      (SUBJECTS.includes(second) ||
        startsWithPoint(points, words.slice(1).join(" ")))
    )
      return true;
    return words.some((word, i) => {
      const next = words[i + 1] ?? "";
      return (
        (ASKING_AUXILIARIES.includes(word) && ASKING_PRONOUNS.includes(next)) ||
        (QUESTION_WORDS.includes(word) && AUXILIARIES.includes(next))
      );
    });
  });
}

function splitSentences(text: string): string[] {
  return (text.match(/[^.?!।\n]+[.?!।]*/g) ?? [])
    .map((s) => s.trim())
    .filter(Boolean);
}

export function mentionsKeyPoint(points: Point[], text: string): boolean {
  const normalized = normalize(text);
  return points.some((p) =>
    p.words.some((w) => cuePattern(w).test(normalized)),
  );
}

function statesPoint(point: Point, sentence: string): boolean {
  let text = normalize(sentence);
  for (const phrase of point.exclude)
    text = text.replace(cuePattern(phrase, "gu"), " ");
  return point.words.some((w) => cuePattern(w).test(text));
}

type MatchResult = { covered: string[]; questions: string[] };

// A negator anywhere in a reply leaves every point To discuss: a denial can sit before, after or a sentence away
// from the point it denies ("infection hoga, mujhe nahi lagta"), and a wrong To discuss only costs a re-explanation.
// A question keeps only its own sentence, and the verbless topics just before it, from counting.
export function match(points: Point[], text: string): MatchResult {
  const sentences = splitSentences(text).map((s) => ({
    text: s,
    question: isQuestion(s, points),
    topic: false,
  }));
  for (let i = sentences.length - 1; i > 0; i--) {
    const before = sentences[i - 1];
    if (
      sentences[i].question &&
      !before.question &&
      !PREDICATE.test(normalize(before.text))
    )
      before.question = before.topic = true;
  }
  const questions: string[] = [];
  let topic = "";
  for (const s of sentences) {
    if (s.topic) topic += `${s.text} `;
    else if (s.question) {
      questions.push(topic + s.text);
      topic = "";
    }
  }
  if (NEGATOR.test(normalize(text))) return { covered: [], questions };
  const stated = sentences.filter((s) => !s.question).map((s) => s.text);
  return {
    covered: points
      .filter((p) => stated.some((s) => statesPoint(p, s)))
      .map((p) => p.id),
    questions,
  };
}
