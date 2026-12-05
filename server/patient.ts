import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { isFinished } from "../shared/rules.ts";
import { z } from "zod";
import type {
  PatientRecap,
  Procedure,
  SessionStatus,
} from "../shared/schema.ts";
import {
  partProgress,
  sessionAnswers,
  sessionQuestions,
  tappedPoints,
  type SessionRow,
} from "./db.ts";
import { appendEvent, sessionEvents, type EventRow } from "./record.ts";
import { pinMatches } from "./staff.ts";

export const MAX_CODE_TRIES = 5;
export const PASS_COOKIE = "hsp_pass";
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export type Pass = "patient" | "assisted";
export type Gate = Pass | "needed" | "locked";

export function newCode(): string {
  return String(randomInt(1_000_000)).padStart(6, "0");
}

export function todayInIndia(now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function linkExpiry(surgeryDate: string, now = Date.now()): string {
  const endOfDay = Date.parse(`${surgeryDate}T23:59:59.999+05:30`);
  return new Date(Math.max(endOfDay, now + DAY_MS)).toISOString();
}

// Keyed by the code's own hash, so a new code turns every earlier pass off without storing anything else.
function passValue(session: SessionRow, holder: Pass): string {
  const key = session.otp_hash ?? "";
  const mac = createHmac("sha256", key)
    .update(`${session.id}:${holder}`)
    .digest("base64url");
  return `${holder}.${mac}`;
}

function readPass(c: Context, session: SessionRow): Pass | undefined {
  const value = getCookie(c, PASS_COOKIE);
  const pass = value?.split(".")[0];
  if (!value || (pass !== "patient" && pass !== "assisted")) return undefined;
  const expected = Buffer.from(passValue(session, pass));
  const given = Buffer.from(value);
  return expected.length === given.length && timingSafeEqual(expected, given)
    ? pass
    : undefined;
}

export function setPass(c: Context, session: SessionRow, pass: Pass): void {
  const https =
    new URL(c.req.url).protocol === "https:" ||
    c.req.header("x-forwarded-proto") === "https";
  setCookie(c, PASS_COOKIE, passValue(session, pass), {
    httpOnly: true,
    sameSite: "Lax",
    path: `/api/s/${session.patient_token}`,
    secure: https,
    maxAge: Math.max(
      60,
      Math.floor((Date.parse(session.expires_at) - Date.now()) / 1000),
    ),
  });
}

export function codeLocked(session: SessionRow): boolean {
  return (
    session.otp_locked_until !== undefined &&
    session.otp_locked_until > new Date().toISOString()
  );
}

// Demos and sessions from before codes existed open without one.
export function gateOf(c: Context, session: SessionRow): Gate {
  const pass = readPass(c, session);
  if (pass) return pass;
  if (session.is_demo === 1 || session.otp_hash === undefined) return "patient";
  return codeLocked(session) ? "locked" : "needed";
}

type CodeTry = { kind: "locked" } | { kind: "counted"; left: number };

// Counted before the check, so parallel guesses cannot get past the limit.
// The try that reaches the limit locks the link until the counselor makes a new code.
export function takeCodeTry(db: Database.Database, sessionId: string): CodeTry {
  return db.transaction((): CodeTry => {
    const row = db
      .prepare(
        "SELECT otp_fails, otp_locked_until, expires_at FROM sessions WHERE id = ?",
      )
      .get(sessionId) as {
      otp_fails: number;
      otp_locked_until: string | null;
      expires_at: string;
    };
    if (row.otp_locked_until && row.otp_locked_until > new Date().toISOString())
      return { kind: "locked" };
    const fails = row.otp_fails + 1;
    // A closed or declined record stays readable past its expiry, so its lock needs a time of its own.
    const now = Date.now();
    const lockUntil =
      Date.parse(row.expires_at) > now
        ? row.expires_at
        : new Date(now + DAY_MS).toISOString();
    db.prepare(
      "UPDATE sessions SET otp_fails = ?, otp_locked_until = ? WHERE id = ?",
    ).run(fails, fails >= MAX_CODE_TRIES ? lockUntil : null, sessionId);
    return { kind: "counted", left: MAX_CODE_TRIES - fails };
  })();
}

export type CodeCheck =
  { kind: "ok" } | { kind: "mismatch"; left: number } | { kind: "locked" };

// The patient types the link code on the surgeon's screen before signing, so the surgeon's device cannot sign for
// them. Wrong codes count against the same five tries as the link.
export async function patientCodeTry(
  db: Database.Database,
  session: SessionRow,
  code: string,
): Promise<CodeCheck> {
  const counted = takeCodeTry(db, session.id);
  if (counted.kind === "locked") return { kind: "locked" };
  if (session.otp_hash && (await pinMatches(code, session.otp_hash))) {
    db.prepare(
      "UPDATE sessions SET otp_fails = 0, otp_locked_until = NULL WHERE id = ?",
    ).run(session.id);
    return { kind: "ok" };
  }
  if (counted.left > 0) return { kind: "mismatch", left: counted.left };
  if (counted.left === 0) appendEvent(db, session.id, "otp.locked", {});
  return { kind: "locked" };
}

// A code made after the patient typed it at signing replaces it, so the patient types the new one.
export function signCodeState(
  db: Database.Database,
  session: SessionRow,
): "none" | "needed" | "entered" {
  if (!session.otp_hash) return "none";
  const events = sessionEvents(db, session.id);
  const entered = events.findLast((e) => e.type === "patient.code_entered");
  const reset = events.findLast((e) => e.type === "otp.reset");
  return entered && (!reset || entered.seq > reset.seq) ? "entered" : "needed";
}

// Records closed before the e-consent wording signed that the talk took place; the close event says which.
export function signedAs(
  session: SessionRow,
  events: EventRow[],
): "talk" | "consent" {
  if (!session.closed_at) return "consent";
  const closed = events.findLast((e) => e.type === "session.closed");
  return closed && JSON.parse(closed.payload).statement === "consent"
    ? "consent"
    : "talk";
}

// Read the same way as the record's identity chip: the last check decides.
export function identityUnmatched(
  db: Database.Database,
  sessionId: string,
): boolean {
  const last = sessionEvents(db, sessionId).findLast(
    (e) => e.type === "identity.checked",
  );
  if (!last) return false;
  const parsed = IdentityPayload.safeParse(JSON.parse(last.payload));
  return parsed.success && !parsed.data.matched;
}

export function codeEntered(db: Database.Database, session: SessionRow): void {
  db.transaction(() => {
    db.prepare(
      "UPDATE sessions SET otp_fails = 0, otp_locked_until = NULL, otp_verified_at = ? WHERE id = ?",
    ).run(new Date().toISOString(), session.id);
    if (!session.closed_at) appendEvent(db, session.id, "otp.verified", {});
  })();
}

// Recording is part of the e-consent, so a confirmed stop ends it; the clips from before stay, marked by the stop.
export function declineEconsent(
  db: Database.Database,
  session: SessionRow,
): void {
  db.transaction(() => {
    const now = new Date().toISOString();
    const declined = db
      .prepare(
        "UPDATE sessions SET declined_at = ?, recording_stopped_at = CASE WHEN record_ok = 1 THEN COALESCE(recording_stopped_at, ?) ELSE recording_stopped_at END WHERE id = ? AND declined_at IS NULL",
      )
      .run(now, now, session.id).changes;
    if (declined === 1) appendEvent(db, session.id, "econsent.declined", {});
  })();
}

const IdentityPayload = z.object({ matched: z.boolean() });
const IDENTITY_TRIES = 2;

// The identity step ends when the code matched, or after a second try so a misheard code never blocks the patient.
export function identityTries(
  db: Database.Database,
  sessionId: string,
): { tries: number; done: boolean } {
  const checks = sessionEvents(db, sessionId)
    .filter((e) => e.type === "identity.checked")
    .map((e) => IdentityPayload.safeParse(JSON.parse(e.payload)));
  return {
    tries: checks.length,
    done:
      checks.length >= IDENTITY_TRIES ||
      checks.some((check) => check.success && check.data.matched),
  };
}

export type PartState = {
  id: string;
  finished: boolean;
  reached: boolean;
  covered: Set<string>;
  tapped: string[];
};

// A part with a tapped answer is finished: the patient has shown what they remember and goes on.
export function partStates(
  db: Database.Database,
  session: SessionRow,
  procedure: Procedure,
): PartState[] {
  const answers = sessionAnswers(db, session.id);
  const tapped = tappedPoints(db, session.id);
  return procedure.parts.map((part) => {
    const progress = partProgress(db, session.id, part.id);
    const partTapped = tapped.get(part.id) ?? [];
    return {
      id: part.id,
      reached: answers.some((a) => a.part_id === part.id),
      finished:
        tapped.has(part.id) ||
        isFinished(part, progress.covered, progress.tries),
      covered: progress.covered,
      tapped: partTapped,
    };
  });
}

export function partTapped(
  db: Database.Database,
  sessionId: string,
  partId: string,
): boolean {
  return (
    db
      .prepare(
        "SELECT 1 FROM answers WHERE session_id = ? AND part_id = ? AND heard_right = 1 AND transcript = ''",
      )
      .get(sessionId, partId) !== undefined
  );
}

export function sessionStatus(
  db: Database.Database,
  session: SessionRow,
  procedure: Procedure,
): SessionStatus {
  if (session.closed_at) return "closed";
  if (session.declined_at) return "declined";
  if (codeLocked(session)) return "locked";
  const parts = partStates(db, session, procedure);
  if (parts.every((p) => p.finished)) return "ready";
  const started =
    session.record_ok !== undefined ||
    session.otp_verified_at !== undefined ||
    sessionEvents(db, session.id).some((e) => e.type === "session.started");
  return started ? "in_progress" : "not_started";
}

export function recapOf(
  db: Database.Database,
  session: SessionRow,
  procedure: Procedure,
): PatientRecap {
  const states = partStates(db, session, procedure);
  const inPerson = db
    .prepare(
      "SELECT part_id, point_id FROM recheck WHERE session_id = ? AND kind != 'ask_again'",
    )
    .all(session.id) as { part_id: string; point_id: string }[];
  return {
    id: session.id,
    procedure: procedure.title,
    parts: procedure.parts.map((part, i) => {
      const covered = new Set([
        ...(states[i]?.covered ?? []),
        ...inPerson.filter((r) => r.part_id === part.id).map((r) => r.point_id),
      ]);
      return {
        id: part.id,
        title: part.title,
        covered: part.points
          .filter((p) => covered.has(p.id))
          .map((p) => p.label),
        toDiscuss: part.points
          .filter((p) => !covered.has(p.id))
          .map((p) => p.label),
      };
    }),
    questions: sessionQuestions(db, session.id).map((q) => q.text),
    closedAt: session.closed_at,
    signedAs: signedAs(session, sessionEvents(db, session.id)),
  };
}
