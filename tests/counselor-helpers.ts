import type Database from "better-sqlite3";
import { createSession } from "../server/db.ts";
import type { Language } from "../shared/schema.ts";

// The session has no code, like one from before codes existed, so the patient routes open without one.
export function newSession(
  db: Database.Database,
  input: { patientName: string; language?: Language },
) {
  const row = createSession(db, {
    patientName: input.patientName,
    language: input.language ?? "hi",
    ttlDays: 7,
    dailyCap: 100,
  });
  if (!row) throw new Error("The daily session cap is reached");
  return {
    id: row.id,
    patientToken: row.patient_token,
    summaryToken: row.summary_token,
  };
}
