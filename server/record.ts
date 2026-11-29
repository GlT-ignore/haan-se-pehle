import { createHash } from "node:crypto";
import type Database from "better-sqlite3";
import type { Context } from "hono";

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
  "real_check.on",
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

// Runs inside the caller's transaction when there is one (better-sqlite3 nests it as a savepoint). Routes refuse a
// closed session up front; the throw here rolls back a write that raced the close while it waited on Sarvam.
export function appendEvent(
  db: Database.Database,
  sessionId: string,
  type: EventType,
  payload: Record<string, unknown>,
): EventRow {
  return db.transaction(() => {
    const session = db
      .prepare("SELECT closed_at FROM sessions WHERE id = ?")
      .get(sessionId) as { closed_at: string | null } | undefined;
    if (session?.closed_at) throw new SessionClosedError();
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

export class SessionClosedError extends Error {
  name = "SessionClosedError";
  constructor() {
    super("The session is closed");
  }
}

export const CLOSED = {
  error: "This conversation is closed. Its record can no longer change.",
};

// For a router's onError: a write that waited on Sarvam or a hash while the surgeon closed gets the seal's 409, not a
// 500. Any other error goes on to the app's handler.
export function closedRace(error: Error, c: Context): Response {
  if (error instanceof SessionClosedError) return c.json(CLOSED, 409);
  throw error;
}

// The seal: every write route calls this first, so nothing changes after the surgeon closes the conversation.
export function sealed(
  c: Context,
  session: { closed_at: string | undefined },
): Response | undefined {
  return session.closed_at === undefined ? undefined : c.json(CLOSED, 409);
}

export type StepCheck = EventRow & {
  changed: boolean;
  data: Record<string, unknown> | undefined;
};
export type FileCheck = {
  kind: "clip" | "signature";
  // The clip kind (patient, identity, recheck) or the signer (patient, surgeon).
  what: string;
  id: number;
  at: string;
  sha256: string;
  changed: boolean;
};

function parsed(payload: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(payload);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

// Recomputes every hash from the stored rows alone. A step is changed when its seq, its link to the step before, its
// payload hash, its own hash or a clip or signature hash it names no longer matches.
export function verifyChain(
  db: Database.Database,
  sessionId: string,
): { steps: StepCheck[]; files: FileCheck[] } {
  const clips = (
    db
      .prepare(
        "SELECT id, kind, sha256, data, created_at FROM audio WHERE session_id = ? ORDER BY id",
      )
      .all(sessionId) as {
      id: number;
      kind: string;
      sha256: string;
      data: Buffer;
      created_at: string;
    }[]
  ).map((row) => ({ ...row, actual: sha256Hex(row.data) }));
  const signatures = (
    db
      .prepare(
        "SELECT id, signer, sha256, image, at FROM signatures WHERE session_id = ? ORDER BY id",
      )
      .all(sessionId) as {
      id: number;
      signer: string;
      sha256: string;
      image: string;
      at: string;
    }[]
  ).map((row) => ({ ...row, actual: sha256Hex(row.image) }));
  const clipHashes = new Set(clips.map((c) => c.actual));

  let prev = GENESIS_HASH;
  const steps = sessionEvents(db, sessionId).map((event, index) => {
    const data = parsed(event.payload);
    const clip = data?.clipSha256;
    const signer = event.type === "signature.saved" ? data?.signer : undefined;
    const changed =
      event.seq !== index + 1 ||
      event.prev_hash !== prev ||
      event.payload_hash !== sha256Hex(event.payload) ||
      event.hash !==
        eventHash(event.prev_hash, event.type, event.payload_hash, event.at) ||
      (typeof clip === "string" && !clipHashes.has(clip)) ||
      (signer !== undefined &&
        !signatures.some(
          (s) => s.signer === signer && s.actual === data?.sha256,
        ));
    prev = event.hash;
    return { ...event, changed, data };
  });
  const files: FileCheck[] = [
    ...clips.map((c) => ({
      kind: "clip" as const,
      what: c.kind,
      id: c.id,
      at: c.created_at,
      sha256: c.sha256,
      changed: c.actual !== c.sha256,
    })),
    ...signatures.map((s) => ({
      kind: "signature" as const,
      what: s.signer,
      id: s.id,
      at: s.at,
      sha256: s.sha256,
      changed: s.actual !== s.sha256,
    })),
  ];
  return { steps, files };
}

// Simulate tamper swaps the case of one ASCII letter: in the patient's words when they hold one, else in the first
// key. Swapping twice gives the original back, and the stored payload hash confirms it, so undo needs no copy.
function tamperIndex(payload: string): number {
  const words = /"transcript":"/.exec(payload);
  if (words) {
    for (let i = words.index + words[0].length; i < payload.length; i++) {
      if (payload[i] === '"' && payload[i - 1] !== "\\") break;
      if (/[A-Za-z]/.test(payload[i])) return i;
    }
  }
  return payload.search(/[A-Za-z]/);
}

function swapCase(payload: string): string {
  const at = tamperIndex(payload);
  if (at < 0) return payload;
  const ch = payload[at];
  const swapped = ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase();
  return payload.slice(0, at) + swapped + payload.slice(at + 1);
}

function isDemo(db: Database.Database, sessionId: string): boolean {
  const row = db
    .prepare("SELECT is_demo FROM sessions WHERE id = ?")
    .get(sessionId) as { is_demo: number } | undefined;
  return row?.is_demo === 1;
}

// Demo sessions only (the events trigger refuses every other session too). Changes the first saved answer, or the
// last step when there is none, and returns its seq.
export function simulateTamper(
  db: Database.Database,
  sessionId: string,
): number | undefined {
  if (!isDemo(db, sessionId)) return undefined;
  const events = sessionEvents(db, sessionId);
  // A second tap must not swap the letter back.
  const already = events.find((e) => sha256Hex(e.payload) !== e.payload_hash);
  if (already) return already.seq;
  const target = events.find((e) => e.type === "answer.saved") ?? events.at(-1);
  if (!target) return undefined;
  db.prepare("UPDATE events SET payload = ? WHERE id = ?").run(
    swapCase(target.payload),
    target.id,
  );
  return target.seq;
}

export function undoTamper(db: Database.Database, sessionId: string): number {
  if (!isDemo(db, sessionId)) return 0;
  const restore = db.prepare("UPDATE events SET payload = ? WHERE id = ?");
  let restored = 0;
  for (const event of sessionEvents(db, sessionId)) {
    if (sha256Hex(event.payload) === event.payload_hash) continue;
    const original = swapCase(event.payload);
    if (sha256Hex(original) !== event.payload_hash) continue;
    restore.run(original, event.id);
    restored += 1;
  }
  return restored;
}
