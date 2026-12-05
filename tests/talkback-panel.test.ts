import { describe, expect, it } from "vitest";
import type { Part } from "../shared/schema.ts";
import { talkback, type Phase } from "../src/pages/Patient.tsx";
import { risks } from "./content.ts";

const play: Phase = { kind: "play" };
const answering: Phase = { kind: "wait", turn: "answer", listening: true };

function lines(panel: ReturnType<typeof talkback>) {
  if (panel.heading !== "saathiSaid") throw new Error("Expected the lines");
  return panel.lines;
}

describe("talkback panel", () => {
  it("lists the part's lines in the patient's language only", () => {
    const shown = lines(talkback(risks, "te", "ishita", undefined, play, []));
    expect(shown.map((line) => line.text)).toEqual(
      risks.lines.map((line) => line.te),
    );
    expect(shown.map((line) => line.id)).toEqual(
      risks.lines.map((line) => line.id),
    );
  });

  it.each(["hi", "te", "en"] as const)("shows %s text", (language) => {
    const shown = lines(
      talkback(risks, language, "ishita", undefined, play, []),
    );
    expect(shown[0]?.text).toBe(risks.lines[0]?.[language]);
  });

  it("uses Ashutosh's Hindi form where a line has one", () => {
    const part: Part = {
      ...risks,
      lines: [{ ...risks.lines[0]!, hiMale: "male form" }],
    };
    const shown = lines(talkback(part, "hi", "ashutosh", undefined, play, []));
    expect(shown[0]?.text).toBe("male form");
  });

  it("leaves out the ask and Saathi's own lines", () => {
    const shown = lines(
      talkback(risks, "en", "ishita", "question-saved#4", play, []),
    );
    const texts = shown.map((line) => line.text);
    expect(texts).not.toContain(risks.ask.en);
    expect(shown).toHaveLength(risks.lines.length);
    expect(shown.some((line) => line.lit)).toBe(false);
  });

  it("lights the line Saathi is saying now", () => {
    const shown = lines(
      talkback(risks, "en", "ishita", "risks-l2#3", play, []),
    );
    expect(shown.filter((line) => line.lit).map((line) => line.id)).toEqual([
      "risks-l2",
    ]);
  });

  it("lights nothing while Saathi asks the question", () => {
    const shown = lines(
      talkback(risks, "en", "ishita", "risks-ask#3", play, []),
    );
    expect(shown.some((line) => line.lit)).toBe(false);
  });

  it("appends a re-explanation, lit while Saathi says it", () => {
    const shown = lines(
      talkback(risks, "te", "ishita", "again-bleeding#7", play, [
        "again-bleeding",
      ]),
    );
    const last = shown.at(-1);
    expect(shown).toHaveLength(risks.lines.length + 1);
    expect(last?.text).toBe(risks.points[0]?.reexplain.te);
    expect(last?.lit).toBe(true);
    expect(shown.filter((line) => line.lit)).toHaveLength(1);
  });

  it("keeps a re-explanation after Saathi moves on", () => {
    const shown = lines(
      talkback(risks, "hi", "ishita", "risks-ask#7", play, [
        "again-bleeding",
        "again-bile_leak",
      ]),
    );
    expect(shown.slice(-2).map((line) => line.text)).toEqual([
      risks.points[0]?.reexplain.hi,
      risks.points[2]?.reexplain.hi,
    ]);
    expect(shown.some((line) => line.lit)).toBe(false);
  });

  it.each<Phase>([
    answering,
    { kind: "wait", turn: "answer", listening: false },
    { kind: "check" },
    { kind: "type", why: "silent" },
  ])("shows only the point labels while the patient answers (%o)", (phase) => {
    const panel = talkback(risks, "te", "ishita", "risks-ask#3", phase, [
      "again-bleeding",
    ]);
    expect(panel).toEqual({
      heading: "sayInOwnWords",
      points: risks.points.map((point) => ({
        id: point.id,
        text: point.label.te,
      })),
    });
  });

  it.each<Phase>([play, { kind: "finished" }])(
    "shows the full lines again when Saathi speaks or the part is done (%o)",
    (phase) => {
      const panel = talkback(risks, "en", "ishita", "part-done#9", phase, []);
      expect(panel.heading).toBe("saathiSaid");
    },
  );
});
