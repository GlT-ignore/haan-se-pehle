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

// Compiled once: a RegExp per word per call made a stop-phrase check take a second. The lookahead also finds
// overlapping words.
export function wholeWordsIn(words: string[]): (text: string) => Set<string> {
  const byForm = new Map(words.map((w) => [normalize(w), w]));
  const options = [...byForm.keys()].map(escape).join("|");
  const pattern = new RegExp(`(?<!${EDGE})(?=(${options})(?!${EDGE}))`, "gu");
  return (text) =>
    new Set(
      [...normalize(text).matchAll(pattern)].flatMap((m) => {
        const word = byForm.get(m[1] ?? "");
        return word === undefined ? [] : [word];
      }),
    );
}

export function dropWholeWord(text: string, word: string): string {
  return normalize(text).replace(new RegExp(anyWord([word]).source, "gu"), " ");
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

export const TELUGU_NEGATORS = [
  "కాదు",
  "కాదండి",
  "కాదండీ",
  "లేదు",
  "లేదండి",
  "లేదండీ",
  "లేవు",
  "వద్దు",
  "వద్దండి",
  "వద్దండీ",
  "రాదు",
  "అవ్వదు",
  "ఉండదు",
  "kaadu",
  "kadu",
  "kaadandi",
  "ledu",
  "ledhu",
  "ledandi",
  "levu",
  "vaddu",
  "vaddandi",
  "raadu",
  "radu",
  "avvadu",
  "undadu",
  "రావు",
  "కావు",
  "ఉండవు",
  "అవ్వవు",
  "raavu",
  "undavu",
  "avvavu",
];

// -దు after a bare consonant or ా/ీ/ే/ో is a negative verb ("అవ్వదు", "రాదు", "తెలీదు", "వినలేదు"), also with the
// polite -అండి ("రాదండి"); ముందు (before), మందు (medicine), అరుదు (rare) and ముద్దు end in ందు, ుదు or ్దు and are not.
const TELUGU_NEGATIVE_VERB =
  "[\\u0C00-\\u0C7F]*[\\u0C15-\\u0C39\\u0C3E\\u0C40\\u0C47\\u0C4B](?:దు|దండ[ిీ])";
// "Without" and "don't" forms: -కపో- ("అవ్వకపోవచ్చు", may not happen), -కుండా ("రాకుండా", without it coming),
// -కండి ("వెళ్ళకండి", please don't go) and -ొద్దు ("ఉండొద్దు", must not be).
const TELUGU_NOT_DOING =
  "[\\u0C00-\\u0C7F]+(?:కపో[\\u0C00-\\u0C7F]*|కుండా|కండ[ిీ]|ొద్దు)";
const TELUGU_DENIAL = anyWord(
  [],
  `${TELUGU_NEGATIVE_VERB}|${TELUGU_NOT_DOING}`,
);

// A Telugu verb that denies, for readYesNo: "సరిగ్గా వినలేదు" (did not hear it right) is a no despite సరిగ్గా.
export function deniesInTelugu(text: string): boolean {
  return TELUGU_DENIAL.test(normalize(text));
}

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
  // Not romanized "leni": in Hindi it means "to take" ("chhutti leni padegi").
  "లేని",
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
  [
    ...HINDI_NEGATORS,
    ...TELUGU_NEGATORS,
    ...DENYING_WORDS,
    ...ENGLISH_NEGATORS,
  ],
  `\\p{L}*n't|${TELUGU_NEGATIVE_VERB}|${TELUGU_NOT_DOING}`,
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
    "hoon",
    "hun",
    "हूँ",
    "हूं",
    "chahiye",
    "चाहिए",
    "bataya",
    "बताया",
    "rehta",
    "rahta",
    "rehti",
    "rahti",
    "रहता",
    "रहती",
    "रहते",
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
    "does",
    "did",
    "get",
    "gets",
    "got",
  ],
  `\\p{L}*n't|\\p{L}+(?:ega|egi|enge|unga|ungi)|[\\p{L}\\p{M}]+(?:गा|गी|गे)|(?:happen|occur|need|heal)\\p{L}*|[\\u0C00-\\u0C7F]*(?:చ్చు|ంది|ారు|ాలి|ాను|ాము|స్తాయి|టాయి|తాయి|న్నాయి|్చాయి|్యాయి|ాం|టది|తది|ండి)|${TELUGU_NEGATIVE_VERB}`,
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

// Yes/no questions end in -ుందా, -చ్చా, -ాలా, -ారా, -ాయా ("వస్తాయా"), -లనా ("వెళ్ళగలనా"), -దా after a negative verb
// stem ("అవ్వదా") or -మా after a noun ("ప్రమాదమా"). "లేదా" (or), "చాలా" (very) and "ద్వారా" (via) end the same
// way but do not ask, and అమ్మా (a call to mother) has ్ before మా.
const TELUGU_QUESTION_ENDING = `(?!(?:లేదా|చాలా|ద్వారా)(?!${EDGE}))[\\u0C00-\\u0C7F]*(?:ుందా|చ్చా|ాలా|ారా|ాయా|లనా|[\\u0C15-\\u0C39\\u0C3E\\u0C47\\u0C4B]దా|[\\u0C15-\\u0C39]మా)`;
// Question words are stems, since speech to text joins them to the next word ("ఎన్నిరోజులు", "ఏమవుతుంది"). A stem
// also finds "ఏదైనా" (anything) and "ఎంతో" (a lot), which only keeps that sentence from counting: the safe side.
const TELUGU_QUESTION_STEMS =
  "(?:ఏం|ఏమ|ఏది|ఎందుక|ఎలా|ఎప్పుడ|ఎక్కడ|ఎన్ని|ఎన్నాళ్|ఎంత|ఎవర)[\\u0C00-\\u0C7F]*";
const TELUGU_QUESTION_WORDS = anyWord(
  [
    "emiti",
    "enti",
    "enduku",
    "ela",
    "eppudu",
    "ekkada",
    "enni",
    "entha",
    "enta",
    "evaru",
    "చెప్పండి",
    "చెప్పు",
    "cheppandi",
    "అర్థం కాలేదు",
    "ఉందా",
    "ఉన్నాయా",
  ],
  `${TELUGU_QUESTION_ENDING}|${TELUGU_QUESTION_STEMS}`,
);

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
    TELUGU_QUESTION_WORDS.test(text) ||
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

// Blanked in place, so a quote's span in the blanked text still lines up with the words around it.
function blankExcluded(point: Point, text: string): string {
  let out = text;
  for (const phrase of point.exclude)
    out = out.replace(cuePattern(phrase, "gu"), (m) => " ".repeat(m.length));
  return out;
}

function statesPoint(point: Point, sentence: string): boolean {
  const text = blankExcluded(point, normalize(sentence));
  return point.words.some((w) => cuePattern(w).test(text));
}

// A question about one point ("bile leak kya hai") gets that point's approved re-explanation, never a new answer.
export function topicOf(points: Point[], question: string): string | undefined {
  return points.find((p) => statesPoint(p, question))?.id;
}

// English drops the helper verb in a plain statement ("they remove the gallbladder", "pain goes away"), so a person
// before a word, or a common verb form, stands in for it. Nouns that are also verbs (leak, cut, work) are left out.
const ENGLISH_CLAUSE =
  /(?:^|\s)(?:(?<!thank\s)(?:i|you|we|they|he|she|people|patients)\s+\p{L}{2,}|\p{L}+'(?:ll|re|ve|m|d)|(?:go|goes|went|gone|come|comes|came|take|takes|took|taken|remove|removes|removed|use|uses|used|make|makes|made|put|puts|give|gives|gave|given|stay|stays|stayed|return|returns|returned|lasts?|lasted|spreads?|heals|healed|hurts?|feels?|felt|leaks|leaked|bleeds|bled|wakes?|woke)(?=\s|$|\p{P}))/u;

function saysSomething(sentence: string): boolean {
  const text = normalize(sentence);
  return PREDICATE.test(text) || ENGLISH_CLAUSE.test(text);
}

type MatchResult = { covered: string[]; questions: string[] };

// A negator anywhere in a reply leaves every point To discuss: a denial can sit before, after or a sentence away
// from the point it denies ("infection hoga, mujhe nahi lagta"), and a wrong To discuss only costs a re-explanation.
// A question keeps only its own sentence, and the verbless topics just before it, from counting. Key words said alone
// or as a list ("bile, pain, yellow eyes") show no understanding, so a point counts only from a sentence with a verb.
export function match(points: Point[], text: string): MatchResult {
  const sentences = readSentences(points, text);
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
  const stated = sentences
    .filter((s) => !s.question && saysSomething(s.text))
    .map((s) => s.text);
  return {
    covered: points
      .filter((p) => stated.some((s) => statesPoint(p, s)))
      .map((p) => p.id),
    questions,
  };
}

// Punctuation is dropped too, so a quote the model ends with "." or "।" still meets the patient's words.
function bare(text: string): string {
  return normalize(text)
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type QuoteHint = { pointId: string; quote: string };

// The model can name a point never said, so a quote counts only as the patient's own words in a statement (not a
// question or the topic just before one), with a cue word of its own point, and not given for another point. A quote
// of two or more words missing only the cue is a hint, unless it states another point.
export function confirmQuoted(
  points: Point[],
  text: string,
  claims: { id: string; quote: string }[],
  elsewhere: Point[] = [],
): { covered: string[]; hints: QuoteHint[] } {
  const covered: string[] = [];
  const hints: QuoteHint[] = [];
  if (NEGATOR.test(normalize(text))) return { covered, hints };
  // Statements next to each other are joined, so a quote across a sentence end still counts ("Bada. Chira lag sakta
  // hai"). A sentence with no verb joins only the sentence with a verb after it, and a quote must reach into that
  // sentence: a list on its own, before or after "theek hai", is key words only, as in match().
  const runs: { text: string; verbAt: number }[] = [];
  let run: string[] = [];
  let verbAt = 0;
  let loose: string[] = [];
  const close = () => {
    if (run.length) runs.push({ text: run.join(" "), verbAt });
    run = [];
  };
  for (const s of [
    ...readSentences(points, text),
    { question: true, text: "" },
  ]) {
    if (s.question) {
      close();
      loose = [];
    } else if (saysSomething(s.text)) {
      if (!run.length) verbAt = loose.length ? loose.join(" ").length + 1 : 0;
      run.push(...loose, bare(s.text));
      loose = [];
    } else {
      close();
      loose.push(bare(s.text));
    }
  }
  for (const { id, quote } of claims) {
    const said = bare(quote);
    const point = points.find((p) => p.id === id);
    if (
      !point ||
      !/\p{L}/u.test(said) ||
      claims.some((c) => c.id !== id && bare(c.quote) === said)
    )
      continue;
    // The cue word is read in the answer, not in the quote alone: "blood" quoted out of "blood test" is no cue.
    const whole = new RegExp(`(?<!${EDGE})${escape(said)}(?!${EDGE})`, "gu");
    const spans = runs.flatMap((r) => {
      const open = blankExcluded(point, r.text);
      return [...r.text.matchAll(whole)]
        .filter((m) => m.index + m[0].length > r.verbAt)
        .map((m) => ({
          raw: m[0],
          open: open.slice(m.index, m.index + m[0].length),
        }));
    });
    if (spans.some((span) => statesPoint(point, span.open))) covered.push(id);
    else if (
      // An excluded phrase ("blood sugar" for bleeding) is the false lead the exclude list exists to stop.
      spans.some((span) => span.open === span.raw) &&
      said.split(" ").length >= 2 &&
      !hints.some((h) => h.pointId === id) &&
      ![...points, ...elsewhere].some(
        (p) => p.id !== id && statesPoint(p, said),
      )
    )
      hints.push({ pointId: id, quote: quote.trim() });
  }
  return {
    covered,
    hints: hints.filter((h) => !covered.includes(h.pointId)),
  };
}

function readSentences(points: Point[], text: string) {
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
  return sentences;
}
