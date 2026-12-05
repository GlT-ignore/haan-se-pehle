import type { DemoReplies, DemoReply } from "./schema.ts";

// Saathi speaks as Ishita or Ashutosh. Anand is lower and slower than Ashutosh, so Ramesh never sounds like Saathi.
export const RAMESH_SPEAKER = "anand";

// Ramesh's clip for a part reply. A reply said again after "Not what I said" has the same words, so it shares the clip.
export function partClip(partId: string, lines: DemoReply[], at: number) {
  const said = lines[at]?.said;
  return `${partId}-${lines.findIndex((line) => line.said === said) + 1}`;
}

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
