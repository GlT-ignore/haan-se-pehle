import type { DemoReplies, DemoReply } from "./schema.ts";

// docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/bulbul-v3-best-practices lists the bulbul:v3 speakers; Anand
// is lower and slower than Saathi's Ashutosh, so Ramesh sounds like an older man and never like Saathi.
export const RAMESH_SPEAKER = "anand";

// Ramesh's clip for a part reply. A reply said again after "Not what I said" has the same words, so it shares the clip.
export function partClip(partId: string, lines: DemoReply[], at: number) {
  const said = lines[at]?.said;
  return `${partId}-${lines.findIndex((line) => line.said === said) + 1}`;
}

// Every clip the tour plays for one language, by name.
export function rameshLines(replies: DemoReplies): Map<string, string> {
  const clips = new Map([
    ["consent", replies.consent.said],
    ["recheck", replies.recheck.said],
  ]);
  for (const [partId, lines] of Object.entries(replies.parts))
    lines.forEach((line, at) =>
      clips.set(partClip(partId, lines, at), line.said),
    );
  return clips;
}
