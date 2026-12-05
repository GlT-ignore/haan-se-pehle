import { describe, expect, it } from "vitest";
import { readEnv } from "../server/env.ts";

describe("readEnv", () => {
  it("uses the defaults when nothing is set", () => {
    expect(readEnv({})).toEqual({
      PORT: 8740,
      DATA_DIR: "./data",
      SESSION_TTL_DAYS: 7,
      SARVAM_DAILY_CALLS: 240,
      DEMO_SESSION_CALLS: 20,
      DEMO_DAILY_CALLS: 100,
      HOSPITAL_NAME: "City Hospital",
      STAFF_DEMO_PIN: "2026",
      PROCEDURE_RUN_CAP_RUPEES: 150,
    });
  });

  it("reads set values", () => {
    expect(
      readEnv({
        PORT: "9000",
        DATA_DIR: "/data",
        SESSION_TTL_DAYS: "0.5",
        SARVAM_DAILY_CALLS: "50",
        DEMO_SESSION_CALLS: "40",
        DEMO_DAILY_CALLS: "300",
        HOSPITAL_NAME: " Lake Clinic ",
        STAFF_DEMO_PIN: "48213",
        PROCEDURE_RUN_CAP_RUPEES: "80",
      }),
    ).toEqual({
      PORT: 9000,
      DATA_DIR: "/data",
      SESSION_TTL_DAYS: 0.5,
      SARVAM_DAILY_CALLS: 50,
      DEMO_SESSION_CALLS: 40,
      DEMO_DAILY_CALLS: 300,
      HOSPITAL_NAME: "Lake Clinic",
      STAFF_DEMO_PIN: "48213",
      PROCEDURE_RUN_CAP_RUPEES: 80,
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
    ["DEMO_SESSION_CALLS", "0"],
    ["DEMO_SESSION_CALLS", "2.5"],
    ["DEMO_DAILY_CALLS", "abc"],
    ["DEMO_DAILY_CALLS", "-1"],
    ["HOSPITAL_NAME", "  "],
    ["STAFF_DEMO_PIN", "123"],
    ["STAFF_DEMO_PIN", "12a4"],
    ["STAFF_DEMO_PIN", "123456789"],
    ["PROCEDURE_RUN_CAP_RUPEES", "0"],
    ["PROCEDURE_RUN_CAP_RUPEES", "abc"],
  ])("fails fast on %s=%j", (name, value) => {
    expect(() => readEnv({ [name]: value })).toThrow(/Bad environment/);
  });

  it("starts with demo caps above anything they could limit", () => {
    expect(
      readEnv({ DEMO_SESSION_CALLS: "300", DEMO_DAILY_CALLS: "20000" }),
    ).toMatchObject({ DEMO_SESSION_CALLS: 300, DEMO_DAILY_CALLS: 20000 });
  });
});
