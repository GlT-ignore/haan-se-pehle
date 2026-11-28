import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Listened } from "../src/useListener.ts";

// The hook runs outside React: refs and state are plain values and effects run once.
const shown: string[] = [];
vi.mock("react", () => ({
  useRef: (value: unknown) => ({ current: value }),
  useState: (value: unknown) => [
    value,
    (next: unknown) => {
      if (typeof next === "string" && next !== "") shown.push(next);
    },
  ],
  useEffect: () => {},
}));

const { useScriptedListener } = await import("../src/useScriptedListener.ts");

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  shown.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function ramesh() {
  const heard: Listened[] = [];
  return { heard, hook: useScriptedListener((h) => heard.push(h)) };
}

describe("useScriptedListener", () => {
  it("shows the words one by one, then hands them over as browser speech", async () => {
    const { heard, hook } = ramesh();
    hook.say("khoon beh sakta hai");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(heard).toEqual([]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(shown).toEqual([
      "khoon",
      "khoon beh",
      "khoon beh sakta",
      "khoon beh sakta hai",
    ]);
    expect(heard).toEqual([
      { kind: "text", text: "khoon beh sakta hai", source: "browser" },
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("hands the whole reply over at once on I'm done", async () => {
    const { heard, hook } = ramesh();
    hook.say("haan sahi hai");
    hook.finish();
    expect(heard).toEqual([
      { kind: "text", text: "haan sahi hai", source: "browser" },
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops the reply when the turn is cancelled", async () => {
    const { heard, hook } = ramesh();
    hook.say("haan");
    hook.cancel();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(heard).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
