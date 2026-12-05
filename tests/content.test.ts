import { describe, expect, it } from "vitest";
import { match } from "../shared/matcher.ts";
import { DemoSchema, forVoice, SaathiSchema } from "../shared/schema.ts";
import { gallbladder, readJson, risks } from "./content.ts";

describe("content", () => {
  it("validates saathi.json", () => {
    expect(SaathiSchema.safeParse(readJson("saathi.json")).success).toBe(true);
  });

  it("gives Ashutosh his own Hindi only on the lines whose verb changes", () => {
    const saathi = SaathiSchema.parse(readJson("saathi.json"));
    const gendered = Object.entries(saathi).filter(
      ([, line]) => line.hiMale !== undefined,
    );
    expect(gendered.map(([id]) => id).sort()).toEqual(["intro", "sorry"]);
    for (const [, line] of gendered) expect(line.hiMale).not.toBe(line.hi);
  });

  it("speaks Ishita's Hindi by default and Ashutosh's where it differs", () => {
    const line = { hi: "बोलेगी", hiMale: "बोलेगा", te: "te", en: "en" };
    expect(forVoice(line, "ishita").hi).toBe("बोलेगी");
    expect(forVoice(line, "ashutosh").hi).toBe("बोलेगा");
    expect(forVoice({ hi: "हाँ", te: "te", en: "en" }, "ashutosh").hi).toBe(
      "हाँ",
    );
  });

  it("names the parts by title and keeps ids unique", () => {
    const ids = gallbladder.parts.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const part of gallbladder.parts) {
      for (const title of Object.values(part.title))
        expect(title).not.toMatch(/\d/);
    }
  });

  it("keeps the risks points the matcher was tuned on", () => {
    expect(risks.points.map((p) => p.id)).toEqual([
      "bleeding",
      "infection",
      "bile_leak",
      "open_cut",
    ]);
  });

  it.each(gallbladder.parts.map((p) => [p.id, p]))(
    "has the %s part written in Hindi, Telugu and English",
    (_, part) => {
      const text = [
        ...part.lines,
        ...part.points.flatMap((p) => [p.label, p.reexplain]),
        part.ask,
      ].flatMap((t) => [t.hi, t.te, t.en]);
      expect(text.some((t) => t.includes("TODO"))).toBe(false);
      expect(part.points.length).toBeGreaterThan(0);
      expect(part.lines).toHaveLength(part.points.length + 1);
    },
  );

  // Hindi and English lines name exactly their own point.
  it.each(
    gallbladder.parts.flatMap((part) =>
      part.points.flatMap((point, i) =>
        [
          part.lines[i + 1].hi,
          part.lines[i + 1].en,
          point.reexplain.hi,
          point.reexplain.en,
        ].map((line) => [point.id, line, part.points] as const),
      ),
    ),
  )(
    "Saathi's own line for %s covers it when said back: %s",
    (id, line, points) => {
      expect(match(points, line).covered).toEqual([id]);
    },
  );

  // A Telugu line can name more than one point; each must still cover its own.
  it.each(
    gallbladder.parts.flatMap((part) =>
      part.points.map(
        (point, i) => [point.id, part.lines[i + 1].te, part.points] as const,
      ),
    ),
  )(
    "Saathi's Telugu line for %s covers it when said back: %s",
    (id, line, points) => {
      expect(match(points, line).covered).toContain(id);
    },
  );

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
    const partIds = gallbladder.parts.map((p) => p.id);
    for (const replies of Object.values(demo.replies))
      expect(Object.keys(replies.parts)).toEqual(partIds);
  });
});
