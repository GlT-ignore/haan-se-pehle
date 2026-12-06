import { describe, expect, it } from "vitest";
import { retryDelay } from "../server/generate.ts";

describe("waiting before a Sarvam call is tried again", () => {
  it("retries only a lost connection and 429, 500, 502 and 503", () => {
    for (const status of [undefined, 429, 500, 502, 503])
      expect(retryDelay(status, 0, undefined)).toBe(1000);
    for (const status of [400, 402, 403, 404, 422, 501, 504])
      expect(retryDelay(status, 0, undefined)).toBeUndefined();
  });

  it("doubles the wait from 1 second and stops after 5 tries in all", () => {
    expect(
      [0, 1, 2, 3].map((attempt) => retryDelay(429, attempt, undefined)),
    ).toEqual([1000, 2000, 4000, 8000]);
    expect(retryDelay(429, 4, undefined)).toBeUndefined();
  });

  it("waits the seconds Retry-After asks for, up to 60 seconds", () => {
    expect(retryDelay(429, 0, "7")).toBe(7000);
    expect(retryDelay(429, 0, " 5 ")).toBe(5000);
    expect(retryDelay(429, 0, "600")).toBe(60_000);
  });

  it("falls back to its own wait when Retry-After is not a whole number of seconds", () => {
    for (const header of [
      "soon",
      "0",
      "5.5",
      "-5",
      "Sun, 06 Dec 2026 10:00:20 GMT",
    ])
      expect(retryDelay(429, 1, header)).toBe(2000);
  });
});
