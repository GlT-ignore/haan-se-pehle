import { describe, expect, it } from "vitest";
import { match } from "../shared/matcher.ts";
import { DemoSchema, SaathiSchema } from "../shared/schema.ts";
import { gallbladder, readJson, risks } from "./content.ts";

describe("content", () => {
  it("validates saathi.json", () => {
    expect(SaathiSchema.safeParse(readJson("saathi.json")).success).toBe(true);
  });

  it("names the parts by title and keeps ids unique", () => {
    const ids = gallbladder.parts.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const part of gallbladder.parts) {
      expect(part.title.en).not.toMatch(/\d/);
      expect(part.title.hi).not.toMatch(/\d/);
    }
  });

  it("has the risks part fully written in Hindi and English", () => {
    expect(risks.points.map((p) => p.id)).toEqual([
      "bleeding",
      "infection",
      "bile_leak",
      "open_cut",
    ]);
    const text = [
      ...risks.lines.flatMap((l) => [l.hi, l.en]),
      ...risks.points.flatMap((p) => [p.reexplain.hi, p.reexplain.en]),
      risks.ask.hi,
      risks.ask.en,
    ];
    expect(text.some((t) => t.includes("TODO"))).toBe(false);
  });

  it("has one risk line per point, after the opening line", () => {
    expect(risks.lines).toHaveLength(risks.points.length + 1);
  });

  it.each(
    risks.points.flatMap((point, i) =>
      [
        risks.lines[i + 1].hi,
        risks.lines[i + 1].en,
        point.reexplain.hi,
        point.reexplain.en,
      ].map((line) => [point.id, line]),
    ),
  )("Saathi's own line for %s covers it when said back: %s", (id, line) => {
    expect(match(risks.points, line).covered).toEqual([id]);
  });

  it("gives every spoken line its own audio id", () => {
    const audio = [
      ...gallbladder.parts.flatMap((p) => [
        ...p.lines.map((l) => l.audio),
        p.ask.audio,
        ...p.points.map((pt) => pt.reexplain.audio),
      ]),
      ...Object.values(SaathiSchema.parse(readJson("saathi.json"))).map(
        (line) => line.audio,
      ),
    ];
    expect(new Set(audio).size).toBe(audio.length);
  });

  it("validates the demo fixture against real parts", () => {
    const demo = DemoSchema.parse(readJson("demo-ramesh.json"));
    expect(demo.procedureId).toBe(gallbladder.id);
    const partIds = gallbladder.parts.map((p) => p.id);
    for (const turn of demo.turns) expect(partIds).toContain(turn.partId);
  });
});
