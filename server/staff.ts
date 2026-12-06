import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import {
  SignInBody,
  type Doctor,
  type StaffMe,
  type StaffPeople,
  type StaffRole,
} from "../shared/schema.ts";
import { counselorRoutes } from "./counselor.ts";
import { withoutNulls } from "./db.ts";
import { DEMO_PIN } from "./env.ts";
import { jsonLimit, readBody, requireJson } from "./http.ts";
import { sha256Hex } from "./record.ts";

export type Staff = {
  id: number;
  name: string;
  role: StaffRole;
  title: string;
  department: string | undefined;
};
export type StaffEnv = { Variables: { staff: Staff } };

export const STAFF_COOKIE = "hsp_staff";
export const MAX_PIN_TRIES = 5;
const LOCK_MS = 5 * 60 * 1000;
const SIGN_IN_MS = 12 * 60 * 60 * 1000;
const KEY_BYTES = 32;

const SEED_STAFF: Omit<Staff, "id">[] = [
  {
    name: "Sunita R.",
    role: "counselor",
    title: "Counselor",
    department: undefined,
  },
  {
    name: "Dr. Mehta",
    role: "surgeon",
    title: "Surgeon",
    department: "General surgery",
  },
  {
    name: "Dr. Iyer",
    role: "surgeon",
    title: "Surgeon",
    department: "Cardiac",
  },
  { name: "Dr. Rao", role: "surgeon", title: "Surgeon", department: "Neuro" },
  {
    name: "Dr. Khan",
    role: "surgeon",
    title: "Surgeon",
    department: "Orthopedics",
  },
  {
    name: "Dr. Reddy",
    role: "surgeon",
    title: "Surgeon",
    department: "Gynecology",
  },
];

function scryptKey(pin: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(pin, salt, KEY_BYTES, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
}

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptKey(pin, salt);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function pinMatches(
  pin: string,
  stored: string,
): Promise<boolean> {
  const [scheme, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  const actual = await scryptKey(pin, Buffer.from(salt, "base64"));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Staff added to a volume that already has staff take the PIN the volume uses, so a changed STAFF_DEMO_PIN never splits the PIN.
export async function seedStaff(
  db: Database.Database,
  pin: string,
): Promise<void> {
  const known = db.prepare("SELECT id FROM staff WHERE name = ? AND role = ?");
  const missing = SEED_STAFF.filter((s) => !known.get(s.name, s.role));
  const existing = db
    .prepare("SELECT pin_hash FROM staff ORDER BY id LIMIT 1")
    .get() as { pin_hash: string } | undefined;
  const rows = await Promise.all(
    missing.map(async (s) => ({
      ...s,
      department: s.department ?? null,
      pin_hash: existing?.pin_hash ?? (await hashPin(pin)),
    })),
  );
  const add = db.prepare(
    "INSERT INTO staff (name, role, title, department, pin_hash) VALUES (@name, @role, @title, @department, @pin_hash)",
  );
  const fillDepartment = db.prepare(
    "UPDATE staff SET department = ? WHERE name = ? AND role = ? AND department IS NULL",
  );
  db.transaction(() => {
    rows.forEach((row) => add.run(row));
    for (const s of SEED_STAFF)
      if (s.department) fillDepartment.run(s.department, s.name, s.role);
    db.prepare(
      "UPDATE procedures SET surgeon_id = (SELECT id FROM staff WHERE role = 'surgeon' ORDER BY id LIMIT 1) WHERE surgeon_id IS NULL",
    ).run();
    // A conversation made before each one named a doctor has none, and the surgeon list shows those to every surgeon.
    // A closed one stays with the surgeon who signed it.
    db.prepare(
      `UPDATE sessions SET surgeon_id = COALESCE(
         closed_by,
         (SELECT p.surgeon_id FROM procedure_versions v JOIN procedures p ON p.id = v.procedure_id
          WHERE v.id = sessions.procedure_version_id))
       WHERE surgeon_id IS NULL`,
    ).run();
  })();
}

export async function demoPinInUse(
  db: Database.Database,
): Promise<string | undefined> {
  const rows = db.prepare("SELECT pin_hash FROM staff").all() as {
    pin_hash: string;
  }[];
  const matches = await Promise.all(
    rows.map((row) => pinMatches(DEMO_PIN, row.pin_hash)),
  );
  return matches.every(Boolean) ? DEMO_PIN : undefined;
}

export function staffList(db: Database.Database): Staff[] {
  return (
    db
      .prepare(
        "SELECT id, name, role, title, department FROM staff ORDER BY id",
      )
      .all() as Record<string, unknown>[]
  ).map((row) => withoutNulls<Staff>(row));
}

export function staffById(
  db: Database.Database,
  id: number,
): Staff | undefined {
  const row = db
    .prepare("SELECT id, name, role, title, department FROM staff WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;
  return row && withoutNulls<Staff>(row);
}

export function asDoctor({ id, name, department }: Staff): Doctor {
  return { id, name, department };
}

export function doctorOf(
  db: Database.Database,
  procedureId: number,
): Doctor | undefined {
  const row = db
    .prepare("SELECT surgeon_id FROM procedures WHERE id = ?")
    .get(procedureId) as { surgeon_id: number | null } | undefined;
  const doctor =
    row?.surgeon_id == null ? undefined : staffById(db, row.surgeon_id);
  return doctor && asDoctor(doctor);
}

// "Sunita R." shows as "Sunita", the way the Figma top bar has it.
export function shortName(name: string): string {
  return name.replace(/\s+\p{Lu}\.$/u, "");
}

export function staffChip(staff: Staff): string {
  return `${shortName(staff.name)} · ${staff.title}`;
}

export function signedInStaff(
  db: Database.Database,
  c: Context,
): Staff | undefined {
  const token = getCookie(c, STAFF_COOKIE);
  if (!token) return undefined;
  const row = db
    .prepare(
      `SELECT staff.id, staff.name, staff.role, staff.title, staff.department FROM staff_sessions
       JOIN staff ON staff.id = staff_sessions.staff_id
       WHERE staff_sessions.token_hash = ? AND staff_sessions.expires_at > ?`,
    )
    .get(sha256Hex(token), new Date().toISOString()) as
    Record<string, unknown> | undefined;
  return row && withoutNulls<Staff>(row);
}

const SIGN_IN_FIRST = { error: "Sign in first." };

export function requireStaff(db: Database.Database, role?: StaffRole) {
  return createMiddleware<StaffEnv>(async (c, next) => {
    const staff = signedInStaff(db, c);
    if (!staff) return c.json(SIGN_IN_FIRST, 401);
    if (role && staff.role !== role)
      return c.json({ error: `This needs a ${role} sign-in.` }, 403);
    c.set("staff", staff);
    await next();
  });
}

type Try =
  | { kind: "refused"; until: string }
  | { kind: "counted"; left: number; until: string | undefined };

// Counted before the PIN check, so parallel guesses cannot pass the limit. A right PIN on the locking try still
// signs in. A lock that has run out starts over.
function takeTry(db: Database.Database, staffId: number): Try {
  return db.transaction((): Try => {
    const now = new Date();
    const row = db
      .prepare("SELECT pin_fails, locked_until FROM staff WHERE id = ?")
      .get(staffId) as { pin_fails: number; locked_until: string | null };
    if (row.locked_until && row.locked_until > now.toISOString())
      return { kind: "refused", until: row.locked_until };
    const fails = (row.locked_until ? 0 : row.pin_fails) + 1;
    const until =
      fails >= MAX_PIN_TRIES
        ? new Date(now.getTime() + LOCK_MS).toISOString()
        : undefined;
    db.prepare(
      "UPDATE staff SET pin_fails = ?, locked_until = ? WHERE id = ?",
    ).run(fails, until ?? null, staffId);
    return { kind: "counted", left: MAX_PIN_TRIES - fails, until };
  })();
}

function lockedReply(c: Context, until: string): Response {
  const seconds = Math.max(
    1,
    Math.ceil((Date.parse(until) - Date.now()) / 1000),
  );
  const minutes = Math.ceil(seconds / 60);
  return c.json(
    {
      error: `Too many tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}, then try again.`,
      retryAfter: seconds,
    },
    429,
    { "Retry-After": String(seconds) },
  );
}

function isHttps(c: Context): boolean {
  return (
    new URL(c.req.url).protocol === "https:" ||
    c.req.header("x-forwarded-proto") === "https"
  );
}

export function staffRoutes(
  db: Database.Database,
  settings: {
    hospitalName: string;
    showDemoPin: string | undefined;
    dailySessionCap: number;
  },
): Hono<StaffEnv> {
  const api = new Hono<StaffEnv>();

  const meOf = (staff: Staff): StaffMe => ({
    ...staff,
    chip: staffChip(staff),
    hospital: settings.hospitalName,
  });

  api.get("/people", (c) => {
    const people: StaffPeople = {
      hospital: settings.hospitalName,
      demoPin: settings.showDemoPin,
      people: staffList(db),
    };
    return c.json(people);
  });

  api.post("/sign-in", requireJson, jsonLimit, async (c) => {
    const parsed = SignInBody.safeParse(await readBody(c));
    if (!parsed.success)
      return c.json({ error: "Send staffId and a PIN of 4 to 8 digits." }, 400);
    const { staffId, pin } = parsed.data;
    const staff = staffById(db, staffId);
    if (!staff) return c.json({ error: "No such staff member." }, 404);
    // The sign-in page shows the demo PIN, so a lock would only let any visitor lock staff out mid-demo.
    const counted =
      settings.showDemoPin === undefined ? takeTry(db, staffId) : undefined;
    if (counted?.kind === "refused") return lockedReply(c, counted.until);
    const { pin_hash } = db
      .prepare("SELECT pin_hash FROM staff WHERE id = ?")
      .get(staffId) as { pin_hash: string };
    if (!(await pinMatches(pin, pin_hash))) {
      if (counted?.until) return lockedReply(c, counted.until);
      return c.json(
        { error: "That PIN does not match.", triesLeft: counted?.left },
        401,
      );
    }
    const token = randomBytes(32).toString("base64url");
    const now = Date.now();
    db.transaction(() => {
      db.prepare(
        "UPDATE staff SET pin_fails = 0, locked_until = NULL WHERE id = ?",
      ).run(staffId);
      db.prepare(
        "INSERT INTO staff_sessions (token_hash, staff_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
      ).run(
        sha256Hex(token),
        staffId,
        new Date(now).toISOString(),
        new Date(now + SIGN_IN_MS).toISOString(),
      );
    })();
    setCookie(c, STAFF_COOKIE, token, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      secure: isHttps(c),
      maxAge: SIGN_IN_MS / 1000,
    });
    return c.json(meOf(staff));
  });

  api.post("/sign-out", requireJson, (c) => {
    const token = getCookie(c, STAFF_COOKIE);
    if (token)
      db.prepare("DELETE FROM staff_sessions WHERE token_hash = ?").run(
        sha256Hex(token),
      );
    deleteCookie(c, STAFF_COOKIE, { path: "/", secure: isHttps(c) });
    return c.body(null, 204);
  });

  // Nobody signed in is an answer, not an error, so a page anyone may open logs no 401 in the console.
  api.get("/me", (c) => {
    const staff = signedInStaff(db, c);
    return staff ? c.json(meOf(staff)) : c.body(null, 204);
  });
  api.route("/", counselorRoutes(db, settings));

  return api;
}
