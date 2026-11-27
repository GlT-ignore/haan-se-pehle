import { describe, expect, it } from "vitest";
import { isUnheard, readYesNo } from "../shared/rules.ts";
import { risks } from "./content.ts";

describe("isUnheard", () => {
  it.each([
    ["", true],
    ["   ", true],
    ["hmm", true],
    ["haan.", true],
    ["khoon", false],
    ["infection", false],
    ["खून", false],
    ["theek hai", false],
  ])("%j -> %s", (text, expected) => {
    expect(isUnheard(text, risks.points)).toBe(expected);
  });
});

describe("readYesNo", () => {
  it.each([
    ["haan ji", "yes"],
    ["हाँ", "yes"],
    ["theek hai", "yes"],
    ["nahin", "no"],
    ["sahi nahi hai", "no"],
    ["ji nahin", "no"],
    ["pata nahi", "no"],
    ["theek hai na", "yes"],
    ["haan na", "yes"],
    ["sahi hai na?", "yes"],
    ["Haan Na.", "yes"],
    ["ठीक है ना", "yes"],
    ["na", "no"],
    ["ना", "no"],
    ["nahi na", "no"],
    ["haan, nahi na", "no"],
    ["na, theek nahi hai", "no"],
    ["ठीक है न", "yes"],
    ["न", "no"],
    ["nhi", "no"],
    ["sahi nai hai", "no"],
    ["hmm", undefined],
  ])("%j -> %s", (text, expected) => {
    expect(readYesNo(text)).toBe(expected);
  });
});
