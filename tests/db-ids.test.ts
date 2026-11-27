import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createSession, openDb } from "../server/db.ts";

// Every id character comes out the same, so the second session can only collide.
vi.mock("node:crypto", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:crypto")>()),
  randomInt: () => 0,
}));

describe("createSession ids", () => {
  it("gives up after a bounded number of collisions and keeps the day count", () => {
    const dir = mkdtempSync(join(tmpdir(), "hsp-ids-"));
    const db = openDb(dir);
    try {
      const input = {
        patientName: "Ramesh",
        language: "hi" as const,
        ttlDays: 7,
        dailyCap: 100,
      };
      expect(createSession(db, input)?.id).toBe("HSP-22222222");
      expect(() => createSession(db, input)).toThrow(/No free session id/);
      expect(db.prepare("SELECT sessions FROM usage").get()).toEqual({
        sessions: 1,
      });
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
