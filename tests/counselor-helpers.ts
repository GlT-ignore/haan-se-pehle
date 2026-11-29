import type Database from "better-sqlite3";
import { createSession } from "../server/db.ts";
import type { Language } from "../shared/schema.ts";

// Sessions are made at the counselor desk now, so patient-route tests make one straight in the database. It has no
// code, like a session from before the code existed, so the patient routes open without one.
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
