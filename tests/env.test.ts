import { describe, expect, it } from "vitest";
import { readEnv } from "../server/env.ts";

describe("readEnv", () => {
  it("uses the defaults when nothing is set", () => {
    expect(readEnv({})).toEqual({
      PORT: 8740,
      DATA_DIR: "./data",
      SESSION_TTL_DAYS: 7,
      SARVAM_DAILY_CALLS: 240,
    });
  });

  it("reads set values", () => {
    expect(
      readEnv({
        PORT: "9000",
        DATA_DIR: "/data",
        SESSION_TTL_DAYS: "0.5",
        SARVAM_DAILY_CALLS: "50",
      }),
    ).toEqual({
      PORT: 9000,
      DATA_DIR: "/data",
      SESSION_TTL_DAYS: 0.5,
      SARVAM_DAILY_CALLS: 50,
    });
  });

  it.each([
    ["SESSION_TTL_DAYS", ""],
    ["SESSION_TTL_DAYS", "abc"],
    ["SESSION_TTL_DAYS", "0"],
    ["SESSION_TTL_DAYS", "-3"],
    ["SESSION_TTL_DAYS", "100000000"],
    ["PORT", "abc"],
    ["PORT", "70000"],
    ["SARVAM_DAILY_CALLS", "0"],
    ["SARVAM_DAILY_CALLS", "2.5"],
  ])("fails fast on %s=%j", (name, value) => {
    expect(() => readEnv({ [name]: value })).toThrow(/Bad environment/);
  });
});
