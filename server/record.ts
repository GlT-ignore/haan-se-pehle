import { createHash } from "node:crypto";
import type Database from "better-sqlite3";

// Every event type the build writes. A step's Verify label comes from its type, so new types are added here first.
export const EVENT_TYPES = [
  "session.created",
  "session.started",
  "recording.chosen",
  "answer.saved",
  "answer.taken_back",
  "otp.verified",
  "otp.locked",
  "otp.reset",
  "identity.checked",
  "recording.stopped",
  "points.tapped",
  "assist.started",
  "recheck.saved",
  "question.answered",
  "signature.saved",
  "session.closed",
  "question.saved",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const GENESIS_HASH = "0".repeat(64);

export type EventRow = {
  id: number;
  session_id: string;
  seq: number;
  type: EventType;
  payload: string;
  payload_hash: string;
  prev_hash: string;
  hash: string;
  at: string;
};

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

// Keys sorted at every depth, no spaces, so the same payload always hashes the same.
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value))
      throw new Error("An event payload cannot hold a non-finite number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value))
    return `[${value.map((v) => canonicalJson(v ?? null)).join(",")}]`;
  const entries = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

// prev_hash and payload_hash are 64 hex characters and at is a fixed-width ISO time, so plain joining is unambiguous.
export function eventHash(
  prevHash: string,
  type: string,
  payloadHash: string,
  at: string,
): string {
  return sha256Hex(prevHash + type + payloadHash + at);
}

// Runs inside the caller's transaction when there is one (better-sqlite3 nests it as a savepoint).
export function appendEvent(
  db: Database.Database,
  sessionId: string,
  type: EventType,
  payload: Record<string, unknown>,
): EventRow {
  return db.transaction(() => {
    const last = db
      .prepare(
        "SELECT seq, hash FROM events WHERE session_id = ? ORDER BY seq DESC LIMIT 1",
      )
      .get(sessionId) as { seq: number; hash: string } | undefined;
    const text = canonicalJson(payload);
    const at = new Date().toISOString();
    const row = {
      session_id: sessionId,
      seq: (last?.seq ?? 0) + 1,
      type,
      payload: text,
      payload_hash: sha256Hex(text),
      prev_hash: last?.hash ?? GENESIS_HASH,
      at,
    };
    const hash = eventHash(row.prev_hash, type, row.payload_hash, at);
    const id = Number(
      db
        .prepare(
          `INSERT INTO events (session_id, seq, type, payload, payload_hash, prev_hash, hash, at)
           VALUES (@session_id, @seq, @type, @payload, @payload_hash, @prev_hash, @hash, @at)`,
        )
        .run({ ...row, hash }).lastInsertRowid,
    );
    return { id, ...row, hash };
  })();
}

export function sessionEvents(
  db: Database.Database,
  sessionId: string,
): EventRow[] {
  return db
    .prepare("SELECT * FROM events WHERE session_id = ? ORDER BY seq")
    .all(sessionId) as EventRow[];
}
