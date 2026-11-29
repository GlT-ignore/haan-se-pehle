import demoScript from "../../content/demo-ramesh.json";
import gallbladder from "../../content/gallbladder.json";
import saathiScript from "../../content/saathi.json";
import { match, topicOf } from "../../shared/matcher.ts";
import { partClip } from "../../shared/ramesh.ts";
import { isFinished } from "../../shared/rules.ts";
import {
  DemoSchema,
  ProcedureSchema,
  SaathiSchema,
  type Language,
  type SpokenLine,
} from "../../shared/schema.ts";
import { afterAnswer } from "../pages/Patient.tsx";
import { readingMs } from "./director.ts";
import { identityReply } from "./script.ts";

// The tour's countdown is worked out from the script it plays: the seeded operation, Saathi's lines, Ramesh's replies
// and the length of every clip, so it follows the content and the audio instead of a guess.
const procedure = ProcedureSchema.parse(gallbladder);
const saathi = SaathiSchema.parse(saathiScript);
const demo = DemoSchema.parse(demoScript);
const TOUR_VOICE = "ishita";
// Each clip takes a moment to start, and each reply a moment to reach the server and come back.
export const LAG_MS = 80;

export type Said =
  | { who: "saathi"; audio: string }
  | { who: "ramesh"; text: string; clip?: string }
  // Where the tour taps on: the end of a part, or "Not what I said" after the mishearing.
  | { who: "tour"; after: string };

// Step 2 as the patient screen runs it with the free keyword check: every line of Saathi's and every reply of Ramesh's.
export function conversation(language: Language): Said[] {
  const replies = demo.replies[language];
  const said: Said[] = [];
  const speak = (lines: SpokenLine[]) =>
    lines.forEach((line) => said.push({ who: "saathi", audio: line.audio }));
  speak([saathi.intro, saathi.recordExplain, saathi.recordAsk]);
  said.push({ who: "ramesh", text: replies.consent.said, clip: "consent" });
  speak([saathi.identityAsk]);
  said.push({ who: "ramesh", text: identityReply(demo.patientName, "0000") });
  for (const part of procedure.parts) {
    speak([...part.lines, part.ask]);
    const lines = replies.parts[part.id] ?? [];
    const covered = new Set<string>();
    let tries = 0;
    for (let at = 0; ; at += 1) {
      const line = lines[Math.min(at, lines.length - 1)];
      if (!line) break;
      const text = line.heard ?? line.said;
      said.push({
        who: "ramesh",
        text,
        clip: partClip(part.id, lines, Math.min(at, lines.length - 1)),
      });
      const result = match(part.points, text);
      // The mishearing is taken back before it counts, and Saathi asks again.
      if (line.heard) {
        said.push({ who: "tour", after: "misheard" });
        speak([part.ask]);
        continue;
      }
      tries += 1;
      result.covered.forEach((id) => covered.add(id));
      const done = isFinished(part, covered, tries);
      speak(
        afterAnswer(part, saathi, {
          done,
          missed: part.points.map((p) => p.id).filter((id) => !covered.has(id)),
          questions: result.questions.map((q) => ({
            text: q,
            topic: topicOf(part.points, q),
          })),
        }),
      );
      if (done) break;
    }
    said.push({ who: "tour", after: part.id });
  }
  speak([saathi.finalQuestion]);
  said.push({ who: "ramesh", text: replies.final.said });
  speak([saathi.end]);
  return said;
}

export const saathiClip = (language: Language, audio: string) =>
  ["/audio", TOUR_VOICE, language, `${audio}.mp3`].join("/");
export const rameshClip = (language: Language, clip: string) =>
  ["/audio/ramesh", language, `${clip}.mp3`].join("/");
export const recheckReply = (language: Language) =>
  demo.replies[language].recheck.said;

// Every clip the tour plays in a language.
export function tourClips(language: Language): string[] {
  const clips = conversation(language).flatMap((s) =>
    s.who === "saathi"
      ? [saathiClip(language, s.audio)]
      : s.who === "ramesh" && s.clip
        ? [rameshClip(language, s.clip)]
        : [],
  );
  return [...new Set([...clips, rameshClip(language, "recheck")])];
}

// Reads only each clip's header for its length; a clip that does not load counts as nothing, so the countdown runs
// short rather than stalling.
export async function clipLengths(
  srcs: string[],
  signal: AbortSignal,
): Promise<Map<string, number>> {
  const lengths = await Promise.all(
    srcs.map(
      (src) =>
        new Promise<[string, number]>((done) => {
          const audio = new Audio();
          audio.preload = "metadata";
          const finish = (ms: number) => {
            audio.removeAttribute("src");
            audio.load();
            done([src, ms]);
          };
          audio.onloadedmetadata = () =>
            finish(Number.isFinite(audio.duration) ? audio.duration * 1000 : 0);
          audio.onerror = () => finish(0);
          signal.addEventListener("abort", () => finish(0), { once: true });
          audio.src = src;
        }),
    ),
  );
  return new Map(lengths);
}

// A run of captions, each with the work the step does while it is up: the next caption waits until this one was read.
export const captionsMs = (runs: [string, number][]) =>
  runs.reduce((sum, [text, work]) => sum + Math.max(readingMs(text), work), 0);
