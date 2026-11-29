import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

export type Finding = {
  file: string;
  line: number;
  rule: string;
  text: string;
};

// "pass urine" and "passing gas" are recovery instructions, not a verdict.
function productWords(approve: string): RegExp {
  return new RegExp(
    [
      "\\b(?:pass(?:es|ed|ing)?\\b(?!\\s+(?:urine|stools?|gas|wind|motions?|water|flatus)\\b)",
      "fail(?:s|ed|ing|ures?)?",
      approve,
      "understood",
      "scor(?:e|es|ed|ing)",
      "(?:in)?correct(?:ly|ness)?",
      "wrong(?:ly)?)\\b",
      "\\bconsent\\s+(?:(?:is|was|has\\s+been)\\s+)?given\\b",
      "(?<![\\p{L}\\p{M}])(?:फ\\u093C?ेल|स्कोर|ग\\u093C?लत)(?![\\p{L}\\p{M}])",
    ].join("|"),
    "iu",
  );
}

const PRODUCT_WORDS = productWords("approv(?:e|es|ed|ing|al)");
// Staff approve a script version in Procedures, so there, and only there, "approve" and "approved" are allowed.
const PROCEDURE_WORDS = productWords("approv(?:es|ing|al)");
const PROCEDURE_SCREENS = /^src\/pages\/staff\/Procedures[^/]*\.tsx$/;
const COPY_FILE = "src/copy.ts";
const PROCEDURE_COPY = "procedures";

const NUMBER = "\\p{Nd}+|one|two|three|four|five|six|seven|eight|nine|ten";
const HINDI_NUMBER =
  "ek|do|teen|char|chaar|paanch|panch|chhe|chhah|saat|aath|nau|das|एक|दो|तीन|चार|पांच|पाँच|छह|छः|छे|सात|आठ|नौ|दस";
// A digit inside a class name, URL, date or version (w-1/2, aspect-16/9, /docs/1/2, 1.2/3) is not a counter.
const BEFORE = "(?<![\\p{L}\\p{M}\\p{N}_\\-/:@\\[]|\\p{N}\\.)";
const AFTER = "(?![\\p{L}\\p{M}\\p{N}_\\-/%\\]]|\\.\\p{N})";

const X_OF_Y = [
  new RegExp(
    `${BEFORE}(?:${NUMBER})\\s*(?:of|out\\s+of)\\s*(?:${NUMBER})${AFTER}`,
    "iu",
  ),
  new RegExp(`${BEFORE}\\p{Nd}+\\s*/\\s*\\p{Nd}+${AFTER}`, "u"),
  new RegExp(
    `${BEFORE}(?:${NUMBER}|${HINDI_NUMBER})\\s*(?:में|mein|men|me)\\s*(?:से|se)\\s*(?:${NUMBER}|${HINDI_NUMBER})${AFTER}`,
    "iu",
  ),
];

// Catches counters built in code, like `Part ${n} of ${total}` or {n} of {total} in JSX.
const X_OF_Y_IN_CODE = /[}]\s*(of|out of|\/|में से|mein se)\s*\$?\{/i;

// Built from pieces so this file never contains the words it bans. No word edges, so identifiers count too.
const AI_TRACES = new RegExp(
  [
    "cla" + "ude|anthro" + "pic",
    "co-auth" + "ored-by",
    "gener" + "ated\\s+with",
  ].join("|"),
  "i",
);
const COMMIT_ONLY = /\bqa-pass\b|\bchecklist\b/i;

const SECRETS = [
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /api-subscription-key["']?\s*[:=]\s*["']?(?!\$|process\.env)[A-Za-z0-9_-]{16,}/i,
  /SARVAM_API_KEY\s*[:=]\s*["']?(?!\$)[A-Za-z0-9_-]{16,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

const SKIP_TREE = [
  /(^|\/)package-lock\.json$/,
  /^tests\/fixtures\/guard-bad\//,
];
const BINARY = /\.(mp3|m4a|wav|woff2?|png|jpe?g|gif|ico|webp)$/i;

function isProductFile(file: string): boolean {
  return (
    /^content\/[^/]+\.json$/.test(file) ||
    /^src\/.+\.tsx?$/.test(file) ||
    /^server\/[^/]+\.ts$/.test(file)
  );
}

// Product text is what a patient or surgeon reads: string literals, plus JSX text in .tsx files.
function productText(file: string, line: string): string[] {
  const pieces = [...line.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)].map(
    (m) => m[2] ?? "",
  );
  if (file.endsWith(".tsx")) {
    pieces.push(
      ...[...line.matchAll(/>([^<>{}=;()]+)</g)].map((m) => m[1] ?? ""),
    );
    const bare = line.trim();
    if (bare && !/[<>{}=;()]/.test(bare)) pieces.push(bare);
  }
  return pieces.map((p) => p.normalize("NFC"));
}

// The copy object is formatted by Prettier, so a key at two spaces of indent opens a namespace and the next line at
// that indent (its closing brace or the next key) ends it.
function copyNamespace(line: string, current: string | undefined) {
  if (/^ {2}\S/.test(line)) return /^ {2}(\w+):/.exec(line)?.[1];
  return /^\S/.test(line) ? undefined : current;
}

export function checkFile(file: string, content: string): Finding[] {
  const findings: Finding[] = [];
  const product = isProductFile(file);
  let namespace: string | undefined;
  content.split(/\r?\n/).forEach((text, index) => {
    const add = (rule: string) =>
      findings.push({ file, line: index + 1, rule, text: text.trim() });
    if (AI_TRACES.test(text)) add("ai-trace");
    if (SECRETS.some((re) => re.test(text))) add("secret");
    if (!product) return;
    if (file === COPY_FILE) namespace = copyNamespace(text, namespace);
    const words =
      PROCEDURE_SCREENS.test(file) || namespace === PROCEDURE_COPY
        ? PROCEDURE_WORDS
        : PRODUCT_WORDS;
    const pieces = productText(file, text);
    if (pieces.some((p) => words.test(p))) add("product-word");
    if (
      pieces.some((p) => X_OF_Y.some((re) => re.test(p))) ||
      X_OF_Y_IN_CODE.test(text)
    )
      add("x-of-y");
  });
  return findings;
}

// Templates (.env.example, .env.sample, .env.template and their backups) are allowed; their contents are still scanned for secrets.
export function checkPaths(files: string[]): Finding[] {
  return files
    .filter(
      (f) =>
        /(^|\/)\.env(\.[^/]*)?$/.test(f) &&
        !/(^|\/)\.env\.(example|sample|template)(\.|$)/.test(f),
    )
    .map((file) => ({
      file,
      line: 0,
      rule: "env-file",
      text: "An env file is in the tree",
    }));
}

export function checkCommits(log: string): Finding[] {
  return log
    .split(/\r?\n/)
    .flatMap((text, index) =>
      AI_TRACES.test(text) || COMMIT_ONLY.test(text)
        ? [{ file: "commits", line: index + 1, rule: "commit-trace", text }]
        : [],
    );
}

function treeFiles(): string[] {
  const out = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8" },
  );
  return out.split("\0").filter(Boolean);
}

function scanTree(): Finding[] {
  const files = treeFiles().filter((f) => !SKIP_TREE.some((re) => re.test(f)));
  return [
    ...checkPaths(files),
    ...files
      .filter((f) => !BINARY.test(f) && existsSync(f))
      .flatMap((f) => checkFile(f, readFileSync(f, "utf8"))),
  ];
}

function report(findings: Finding[]): void {
  for (const f of findings) {
    console.error(`${f.file}:${f.line} [${f.rule}] ${f.text}`);
  }
  if (findings.length) process.exitCode = 1;
}

if (import.meta.main) {
  const mode = process.argv[2];
  if (mode === "--tree") {
    report(scanTree());
  } else if (mode === "--commits") {
    report(checkCommits(readFileSync(0, "utf8")));
  } else {
    console.error("Usage: node scripts/guard.ts --tree | --commits < log");
    process.exitCode = 2;
  }
}
