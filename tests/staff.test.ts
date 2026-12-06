import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../server/api.ts";
import { createSession, openDb, purgeExpired } from "../server/db.ts";
import {
  demoPinInUse,
  hashPin,
  MAX_PIN_TRIES,
  seedStaff,
  staffList,
} from "../server/staff.ts";
import { StaffMeSchema, StaffPeopleSchema } from "../shared/schema.ts";

let dir: string;
let db: Database.Database;
let app: Hono;

function mount(showDemoPin: string | undefined): Hono {
  return api(db, {
    ttlDays: 7,
    dailySessionCap: 100,
    dailySarvamCalls: 1000,
    demoSessionCalls: 20,
    demoDailyCalls: 100,
    hospitalName: "City Hospital",
    showDemoPin,
  });
}

beforeEach(async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-staff-"));
  db = openDb(dir);
  await seedStaff(db, "2026");
  app = mount("2026");
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function idOf(name: string): number {
  const found = staffList(db).find((s) => s.name === name);
  if (!found) throw new Error(`No ${name}`);
  return found.id;
}

function signIn(body: unknown, target = app) {
  return target.request("/staff/sign-in", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function cookieOf(res: Response): string {
  const header = res.headers.get("set-cookie") ?? "";
  return header.split(";")[0];
}

async function signedIn(name: string): Promise<string> {
  const res = await signIn({ staffId: idOf(name), pin: "2026" });
  expect(res.status).toBe(200);
  return cookieOf(res);
}

async function miss(times: number, name = "Sunita R.") {
  const statuses: number[] = [];
  for (let i = 0; i < times; i++)
    statuses.push((await signIn({ staffId: idOf(name), pin: "1111" })).status);
  return statuses;
}

function me(cookie?: string) {
  return app.request("/staff/me", {
    headers: cookie ? { cookie } : {},
  });
}

const SEEDED = [
  {
    name: "Sunita R.",
    role: "counselor",
    title: "Counselor",
    department: null,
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

function staffRows() {
  return db
    .prepare(
      "SELECT id, name, role, title, department, pin_hash, pin_fails FROM staff ORDER BY id",
    )
    .all() as {
    id: number;
    name: string;
    role: string;
    title: string;
    department: string | null;
    pin_hash: string;
    pin_fails: number;
  }[];
}

const doctorOf = (slug: string) =>
  (
    db
      .prepare(
        "SELECT s.name FROM procedures p JOIN staff s ON s.id = p.surgeon_id WHERE p.slug = ?",
      )
      .get(slug) as { name: string } | undefined
  )?.name;

describe("staff seeding", () => {
  it("seeds the counselor and one surgeon per department once, with the PIN stored only as a scrypt hash", async () => {
    await seedStaff(db, "9999");
    const rows = staffRows();
    expect(
      rows.map(({ name, role, title, department }) => ({
        name,
        role,
        title,
        department,
      })),
    ).toEqual(SEEDED);
    expect(rows.map((row) => row.id)).toEqual([1, 2, 3, 4, 5, 6]);
    for (const row of rows) {
      expect(row.pin_hash).toMatch(/^scrypt\$/);
      expect(row.pin_hash).not.toContain("2026");
    }
    expect(new Set(rows.map((row) => row.pin_hash)).size).toBe(rows.length);
    for (const { name } of SEEDED)
      expect((await signIn({ staffId: idOf(name), pin: "2026" })).status).toBe(
        200,
      );
    expect(await demoPinInUse(db)).toBe("2026");
  });

  it("adds the new doctors to a volume seeded before departments and leaves the old staff alone", async () => {
    db.exec(
      "UPDATE procedures SET surgeon_id = NULL; DELETE FROM staff_sessions; DELETE FROM staff;",
    );
    const oldHash = await hashPin("2026");
    db.prepare(
      "INSERT INTO staff (id, name, role, title, pin_hash, pin_fails) VALUES (1, 'Sunita R.', 'counselor', 'Counselor', ?, 0), (2, 'Dr. Mehta', 'surgeon', 'Surgeon', ?, 2)",
    ).run(oldHash, oldHash);
    await seedStaff(db, "2026");
    await seedStaff(db, "2026");
    const rows = staffRows();
    expect(
      rows.map(({ id, name, department }) => ({ id, name, department })),
    ).toEqual(
      SEEDED.map(({ name, department }, i) => ({
        id: i + 1,
        name,
        department,
      })),
    );
    expect(rows[1]).toMatchObject({ pin_hash: oldHash, pin_fails: 2 });
    expect(
      (await signIn({ staffId: idOf("Dr. Reddy"), pin: "2026" })).status,
    ).toBe(200);
    expect(await demoPinInUse(db)).toBe("2026");
    expect(doctorOf("gallbladder")).toBe("Dr. Mehta");
  });

  it("gives the new doctors the PIN the volume already uses, not the one in the environment", async () => {
    db.exec(
      "UPDATE procedures SET surgeon_id = NULL; DELETE FROM staff_sessions; DELETE FROM staff;",
    );
    const hospitalHash = await hashPin("4821");
    db.prepare(
      "INSERT INTO staff (id, name, role, title, pin_hash) VALUES (1, 'Sunita R.', 'counselor', 'Counselor', ?), (2, 'Dr. Mehta', 'surgeon', 'Surgeon', ?)",
    ).run(hospitalHash, hospitalHash);
    await seedStaff(db, "2026");
    expect(
      (await signIn({ staffId: idOf("Dr. Iyer"), pin: "4821" })).status,
    ).toBe(200);
    expect(
      (await signIn({ staffId: idOf("Dr. Rao"), pin: "2026" })).status,
    ).toBe(401);
    expect(await demoPinInUse(db)).toBeUndefined();
  });

  it("gives every operation without a doctor to Dr. Mehta and keeps one that has a doctor", async () => {
    expect(doctorOf("gallbladder")).toBe("Dr. Mehta");
    const example = db
      .prepare("SELECT slug FROM procedures WHERE slug != 'gallbladder'")
      .all() as { slug: string }[];
    expect(example.length).toBeGreaterThan(0);
    for (const { slug } of example) expect(doctorOf(slug)).toBe("Dr. Mehta");
    db.prepare(
      "INSERT INTO procedures (slug, name_en, created_at, surgeon_id) VALUES ('knee', 'Knee replacement', ?, ?)",
    ).run(new Date().toISOString(), idOf("Dr. Khan"));
    db.prepare(
      "INSERT INTO procedures (slug, name_en, created_at) VALUES ('appendix', 'Appendix removal', ?)",
    ).run(new Date().toISOString());
    await seedStaff(db, "2026");
    expect(doctorOf("knee")).toBe("Dr. Khan");
    expect(doctorOf("appendix")).toBe("Dr. Mehta");
  });

  it("gives every conversation without a doctor to its operation's doctor, so it shows only on that doctor's list", async () => {
    const make = (patientName: string) =>
      createSession(db, {
        patientName,
        language: "hi",
        ttlDays: 7,
        dailyCap: 100,
      })!.id;
    const old = make("Ramesh Kumar");
    const assigned = make("Asha Devi");
    const other = make("Mohan Lal");
    const signed = make("Kamala Bai");
    db.prepare(
      "UPDATE sessions SET closed_at = ?, closed_by = ? WHERE id = ?",
    ).run(new Date().toISOString(), idOf("Dr. Khan"), signed);
    const example = db
      .prepare(
        "SELECT p.id AS procedureId, v.id AS versionId FROM procedures p JOIN procedure_versions v ON v.procedure_id = p.id WHERE p.slug != 'gallbladder' LIMIT 1",
      )
      .get() as { procedureId: number; versionId: number };
    db.prepare("UPDATE procedures SET surgeon_id = ? WHERE id = ?").run(
      idOf("Dr. Rao"),
      example.procedureId,
    );
    db.prepare("UPDATE sessions SET procedure_version_id = ? WHERE id = ?").run(
      example.versionId,
      other,
    );
    db.prepare("UPDATE sessions SET surgeon_id = ? WHERE id = ?").run(
      idOf("Dr. Iyer"),
      assigned,
    );
    const listed = async (name: string) =>
      (
        (await (
          await app.request("/surgeon/sessions", {
            headers: { cookie: await signedIn(name) },
          })
        ).json()) as { patientName: string }[]
      ).map((s) => s.patientName);
    expect(await listed("Dr. Rao")).toContain("Ramesh Kumar");

    await seedStaff(db, "2026");

    const doctorIdOf = (id: string) =>
      (
        db.prepare("SELECT surgeon_id FROM sessions WHERE id = ?").get(id) as {
          surgeon_id: number;
        }
      ).surgeon_id;
    expect(doctorIdOf(old)).toBe(idOf("Dr. Mehta"));
    expect(doctorIdOf(other)).toBe(idOf("Dr. Rao"));
    expect(doctorIdOf(assigned)).toBe(idOf("Dr. Iyer"));
    expect(doctorIdOf(signed)).toBe(idOf("Dr. Khan"));
    expect(await listed("Dr. Rao")).toEqual(["Mohan Lal"]);
    expect(await listed("Dr. Mehta")).toEqual(["Ramesh Kumar"]);
    expect(await listed("Dr. Khan")).toEqual(["Kamala Bai"]);
  });

  it("returns the same person from /me as from sign-in, department included", async () => {
    const res = await signIn({ staffId: idOf("Dr. Iyer"), pin: "2026" });
    const signedInAs = await res.json();
    const current = await (await me(cookieOf(res))).json();
    expect(current).toEqual(signedInAs);
    expect(current.department).toBe("Cardiac");
    const counselor = await (await me(await signedIn("Sunita R."))).json();
    expect(counselor).not.toHaveProperty("department");
  });

  it("lists the people to pick with their department and shows the demo PIN only while it is the demo PIN", async () => {
    const people = StaffPeopleSchema.parse(
      await (await app.request("/staff/people")).json(),
    );
    expect(people.hospital).toBe("City Hospital");
    expect(people.demoPin).toBe("2026");
    expect(
      people.people.map(({ name, role, department }) => ({
        name,
        role,
        department,
      })),
    ).toEqual(
      SEEDED.map(({ name, role, department }) => ({
        name,
        role,
        department: department ?? undefined,
      })),
    );
    const custom = await (
      await mount(undefined).request("/staff/people")
    ).json();
    expect(custom).not.toHaveProperty("demoPin");
  });
});

describe("staff sign-in", () => {
  it("signs in with an HttpOnly SameSite=Lax cookie and answers me", async () => {
    const res = await signIn({ staffId: idOf("Sunita R."), pin: "2026" });
    expect(res.status).toBe(200);
    const header = res.headers.get("set-cookie") ?? "";
    expect(header).toMatch(/^hsp_staff=/);
    expect(header).toMatch(/HttpOnly/);
    expect(header).toMatch(/SameSite=Lax/);
    expect(header).toMatch(/Path=\//);
    expect(header).not.toMatch(/Secure/);
    const who = StaffMeSchema.parse(await (await me(cookieOf(res))).json());
    expect(who).toMatchObject({
      name: "Sunita R.",
      role: "counselor",
      chip: "Sunita · Counselor",
      hospital: "City Hospital",
    });
  });

  it("marks the cookie Secure behind HTTPS", async () => {
    const res = await app.request("https://hsp.example/staff/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ staffId: idOf("Dr. Mehta"), pin: "2026" }),
    });
    expect(res.headers.get("set-cookie")).toMatch(/Secure/);
  });

  it("stores only the hash of the sign-in token", async () => {
    const cookie = await signedIn("Dr. Mehta");
    const token = cookie.split("=")[1];
    const rows = db.prepare("SELECT token_hash FROM staff_sessions").all() as {
      token_hash: string;
    }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].token_hash).not.toBe(token);
  });

  it("gives Dr. Mehta the surgeon chip", async () => {
    const who = await (await me(await signedIn("Dr. Mehta"))).json();
    expect(who.chip).toBe("Dr. Mehta · Surgeon");
  });

  it.each([[undefined], ["hsp_staff=not-a-real-token"]])(
    "answers me with an empty 204, not an error, for cookie %j",
    async (cookie) => {
      const res = await me(cookie);
      expect(res.status).toBe(204);
      expect(await res.text()).toBe("");
    },
  );

  it("signs out for good: the old cookie stops working", async () => {
    const cookie = await signedIn("Sunita R.");
    const out = await app.request("/staff/sign-out", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: "{}",
    });
    expect(out.status).toBe(204);
    expect(out.headers.get("set-cookie")).toMatch(/hsp_staff=;/);
    expect((await me(cookie)).status).toBe(204);
  });

  it("ends a sign-in after 12 hours and the purge drops it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const cookie = await signedIn("Sunita R.");
    vi.setSystemTime(Date.now() + 12 * 60 * 60 * 1000 + 1000);
    expect((await me(cookie)).status).toBe(204);
    purgeExpired(db);
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM staff_sessions").get(),
    ).toEqual({ n: 0 });
  });

  it.each([
    [{ staffId: 1 }],
    [{ staffId: 1, pin: "12" }],
    [{ staffId: 1, pin: "abcd" }],
    [{ staffId: "1", pin: "2026" }],
    [{}],
  ])("rejects a bad body %j", async (body) => {
    expect((await signIn(body)).status).toBe(400);
  });

  it("answers an unknown staff id with 404", async () => {
    expect((await signIn({ staffId: 999, pin: "2026" })).status).toBe(404);
  });

  it("refuses a sign-in sent as a form post", async () => {
    const res = await app.request("/staff/sign-in", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "staffId=1&pin=2026",
    });
    expect(res.status).toBe(415);
  });

  it("says how many tries are left after a PIN that does not match, with a hospital's own PIN", async () => {
    const res = await signIn(
      { staffId: idOf("Sunita R."), pin: "1111" },
      mount(undefined),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: "That PIN does not match.",
      triesLeft: MAX_PIN_TRIES - 1,
    });
  });
});

describe("staff sign-in on the demo PIN", () => {
  function lockRow() {
    return db
      .prepare("SELECT pin_fails, locked_until FROM staff WHERE id = ?")
      .get(idOf("Sunita R."));
  }

  it("refuses a PIN that does not match without a tries count", async () => {
    const res = await signIn({ staffId: idOf("Sunita R."), pin: "1111" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "That PIN does not match." });
  });

  it("never locks or counts toward a lock, so the right PIN still signs in", async () => {
    expect(await miss(MAX_PIN_TRIES + 3)).toEqual(
      Array(MAX_PIN_TRIES + 3).fill(401),
    );
    expect(lockRow()).toEqual({ pin_fails: 0, locked_until: null });
    expect(
      (await signIn({ staffId: idOf("Sunita R."), pin: "2026" })).status,
    ).toBe(200);
  });

  it("lets a row locked before the server started in demo mode sign in", async () => {
    db.prepare(
      "UPDATE staff SET pin_fails = ?, locked_until = ? WHERE id = ?",
    ).run(
      MAX_PIN_TRIES,
      new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      idOf("Sunita R."),
    );
    expect(await miss(1)).toEqual([401]);
    expect(
      (await signIn({ staffId: idOf("Sunita R."), pin: "2026" })).status,
    ).toBe(200);
    expect(lockRow()).toEqual({ pin_fails: 0, locked_until: null });
  });
});

describe("demo mode at startup follows the PIN stored on the volume", () => {
  function freshDb(): Database.Database {
    db.close();
    rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), "hsp-staff-"));
    return openDb(dir);
  }

  it("keeps the lock and hides 2026 on a volume seeded with a hospital PIN", async () => {
    db = freshDb();
    await seedStaff(db, "48213");
    app = mount(await demoPinInUse(db));
    expect(
      await (await app.request("/staff/people")).json(),
    ).not.toHaveProperty("demoPin");
    expect(await miss(MAX_PIN_TRIES)).toEqual([401, 401, 401, 401, 429]);
    expect(
      (await signIn({ staffId: idOf("Sunita R."), pin: "48213" })).status,
    ).toBe(429);
  });

  it("shows 2026 and has no lock on a volume seeded with the demo PIN", async () => {
    app = mount(await demoPinInUse(db));
    expect(await (await app.request("/staff/people")).json()).toMatchObject({
      demoPin: "2026",
    });
    expect(await miss(MAX_PIN_TRIES + 3)).not.toContain(429);
    expect(
      (await signIn({ staffId: idOf("Sunita R."), pin: "2026" })).status,
    ).toBe(200);
  });

  it("is not demo mode unless every staff member is on the demo PIN", async () => {
    db.prepare("UPDATE staff SET pin_hash = ? WHERE id = ?").run(
      await hashPin("48213"),
      idOf("Dr. Mehta"),
    );
    expect(await demoPinInUse(db)).toBeUndefined();
  });
});

describe("staff lockout with a hospital's own PIN", () => {
  beforeEach(() => {
    app = mount(undefined);
  });

  it("locks after 5 PINs that do not match, for 5 minutes, even for the right PIN", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    expect(await miss(5)).toEqual([401, 401, 401, 401, 429]);
    const locked = await signIn({ staffId: idOf("Sunita R."), pin: "2026" });
    expect(locked.status).toBe(429);
    expect(locked.headers.get("Retry-After")).toBe("300");
    expect(await locked.json()).toMatchObject({
      error: "Too many tries. Wait 5 minutes, then try again.",
    });
    expect(
      (await signIn({ staffId: idOf("Dr. Mehta"), pin: "2026" })).status,
    ).toBe(200);
    vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1000);
    expect(
      (await signIn({ staffId: idOf("Sunita R."), pin: "2026" })).status,
    ).toBe(200);
  });

  it("says how long the lock still lasts", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await miss(5);
    const after = async (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
      const res = await signIn({ staffId: idOf("Sunita R."), pin: "2026" });
      return (await res.json()).error;
    };
    expect(await after(2 * 60 * 1000)).toBe(
      "Too many tries. Wait 3 minutes, then try again.",
    );
    expect(await after(2 * 60 * 1000 + 30 * 1000)).toBe(
      "Too many tries. Wait 1 minute, then try again.",
    );
  });

  it("starts a fresh count once a lock runs out", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await miss(5);
    vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1000);
    const res = await signIn({ staffId: idOf("Sunita R."), pin: "1111" });
    expect(await res.json()).toMatchObject({ triesLeft: MAX_PIN_TRIES - 1 });
  });

  it("resets the count after a right PIN", async () => {
    await miss(4);
    expect(
      (await signIn({ staffId: idOf("Sunita R."), pin: "2026" })).status,
    ).toBe(200);
    expect(await miss(4)).toEqual([401, 401, 401, 401]);
  });

  it("counts guesses sent at the same time, so they cannot get past the limit", async () => {
    const all = await Promise.all(
      Array.from({ length: 12 }, () =>
        signIn({ staffId: idOf("Sunita R."), pin: "1111" }),
      ),
    );
    const statuses = all.map((r) => r.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(MAX_PIN_TRIES - 1);
    expect(statuses.filter((s) => s === 429)).toHaveLength(
      12 - (MAX_PIN_TRIES - 1),
    );
  });
});

describe("requireStaff", () => {
  it("keeps /api/surgeon for the surgeon and /api/procedures for any staff", async () => {
    const counselor = await signedIn("Sunita R.");
    const surgeon = await signedIn("Dr. Mehta");
    const get = (path: string, cookie?: string) =>
      app.request(path, { headers: cookie ? { cookie } : {} });
    expect((await get("/surgeon/anything")).status).toBe(401);
    const refused = await get("/surgeon/anything", counselor);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: "This needs a surgeon sign-in.",
    });
    expect((await get("/surgeon/anything", surgeon)).status).toBe(404);
    expect((await get("/procedures/live")).status).toBe(401);
    expect((await get("/procedures/live", surgeon)).status).toBe(200);
  });

  it("lists the live procedure versions for the counselor form", async () => {
    const cookie = await signedIn("Sunita R.");
    const live = await (
      await app.request("/procedures/live", { headers: { cookie } })
    ).json();
    expect(
      live.map((v: { slug: string; language: string; version: number }) => [
        v.slug,
        v.language,
        v.version,
      ]),
    ).toEqual([
      ["gallbladder", "en", 1],
      ["gallbladder", "hi", 1],
      ["gallbladder", "te", 1],
    ]);
    expect(live[0].title.en).toBe("Laparoscopic gallbladder removal");
  });

  it("still serves the patient API behind the staff routers", async () => {
    expect((await app.request("/health")).status).toBe(200);
    expect(await (await app.request("/nope")).json()).toEqual({
      error: "Not found.",
    });
  });
});
