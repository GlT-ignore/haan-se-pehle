import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../server/api.ts";
import { createSession, openDb, sessionById } from "../server/db.ts";
import { linkExpiry, todayInIndia } from "../server/patient.ts";
import { sessionEvents } from "../server/record.ts";
import { seedStaff } from "../server/staff.ts";
import {
  CounselorCreatedSchema,
  CounselorSessionRowSchema,
  CounselorSessionSchema,
} from "../shared/schema.ts";

let dir: string;
let db: Database.Database;
let app: Hono;
let sunita: string;

const DAY_MS = 24 * 60 * 60 * 1000;
const inDays = (days: number) => todayInIndia(Date.now() + days * DAY_MS);

function mount(dailySessionCap = 100): Hono {
  const root = new Hono();
  root.route(
    "/api",
    api(db, {
      ttlDays: 7,
      dailySessionCap,
      dailySarvamCalls: 1000,
      demoSessionCalls: 20,
      demoDailyCalls: 100,
      hospitalName: "City Hospital",
      showDemoPin: "2026",
    }),
  );
  return root;
}

function post(path: string, body: unknown, cookie = sunita, target = app) {
  return target.request(`/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function get(path: string, cookie = sunita) {
  return app.request(`/api/${path}`, { headers: { cookie } });
}

async function signIn(staffId: number): Promise<string> {
  const res = await post("staff/sign-in", { staffId, pin: "2026" }, "");
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

const form = () => ({
  patientName: "Ramesh Kumar",
  phone: "90000 12345",
  age: 58,
  sex: "male",
  mrn: "CH-2026-0412",
  surgeryDate: inDays(4),
  surgeonId: 2,
  language: "hi",
  procedure: "gallbladder",
  consentPath: "self",
});

async function create(change: object = {}, target = app) {
  return post("staff/sessions", { ...form(), ...change }, sunita, target);
}

beforeEach(async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-desk-"));
  db = openDb(dir);
  await seedStaff(db, "2026");
  app = mount();
  sunita = await signIn(1);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("creating a conversation", () => {
  it("needs a counselor sign-in", async () => {
    expect((await create({}, app)).status).toBe(201);
    expect((await post("staff/sessions", form(), "")).status).toBe(401);
    const mehta = await signIn(2);
    expect((await post("staff/sessions", form(), mehta)).status).toBe(403);
  });

  it("saves every form field, a hashed code and a fresh identity code", async () => {
    const res = await create();
    expect(res.status).toBe(201);
    const created = CounselorCreatedSchema.parse(await res.json());
    expect(created.id).toMatch(/^HSP-[2-9A-HJ-NP-Z]{8}$/);
    const row = sessionById(db, created.id);
    expect(row).toMatchObject({
      patient_name: "Ramesh Kumar",
      phone: "9000012345",
      age: 58,
      sex: "male",
      mrn: "CH-2026-0412",
      surgery_date: inDays(4),
      surgeon_id: 2,
      counselor_id: 1,
      consent_path: "self",
      otp_fails: 0,
    });
    expect(row?.otp_hash).toMatch(/^scrypt\$/);
    expect(row?.otp_hash).not.toContain(created.otp);
    expect(row?.id_code).toMatch(/^\d{4}$/);
    expect(row?.expires_at).toBe(linkExpiry(inDays(4)));
    const [event] = sessionEvents(db, created.id);
    expect(JSON.parse(event?.payload ?? "{}")).toMatchObject({
      consentPath: "self",
      surgeonId: 2,
      surgeryDate: inDays(4),
      counselorId: 1,
    });
    expect(event?.payload).not.toContain(created.otp);
  });

  it("keeps the guardian, the relation and the reason for a minor", async () => {
    const res = await create({
      age: 15,
      consentPath: "guardian",
      pathReason: "The patient is 15.",
      guardianName: "Sita Kumar",
      guardianRelation: "Mother",
    });
    const { id } = await res.json();
    expect(sessionById(db, id)).toMatchObject({
      consent_path: "guardian",
      path_reason: "The patient is 15.",
      guardian_name: "Sita Kumar",
      guardian_relation: "Mother",
    });
  });

  it.each([
    [{ age: 15 }, "A patient under 18 needs a guardian."],
    [{ surgeonId: 1 }, "Pick a surgeon from the list."],
    [
      { surgeonId: 3 },
      "This operation's doctor is Dr. Mehta. Reload the form.",
    ],
    [
      { phone: "1234567890" },
      "Enter a 10-digit mobile number that starts with 6, 7, 8 or 9.",
    ],
    [{ age: 150 }, "Enter the age in years, from 0 to 120."],
    [
      { surgeryDate: inDays(-1) },
      "Pick a surgery date from today to a year from now.",
    ],
    [
      { surgeryDate: inDays(400) },
      "Pick a surgery date from today to a year from now.",
    ],
    [
      { surgeryDate: `${inDays(400).slice(0, 4)}-02-31` },
      "Pick a surgery date from today to a year from now.",
    ],
  ])("refuses %j", async (change, error) => {
    const res = await create(change);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
  });

  const versionId = (slug: string, language: string) =>
    (
      db
        .prepare(
          "SELECT v.id FROM procedure_versions v JOIN procedures p ON p.id = v.procedure_id WHERE p.slug = ? AND v.language = ?",
        )
        .get(slug, language) as { id: number }
    ).id;

  it("starts on the live version the form showed", async () => {
    const id = versionId("gallbladder", "hi");
    const res = await create({ procedureVersionId: id });
    expect(res.status).toBe(201);
    const { id: sessionId } = await res.json();
    expect(sessionById(db, sessionId)?.procedure_version_id).toBe(id);
  });

  it("refuses an operation with nothing live in that language", async () => {
    const res = await create({ procedure: "hernia" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "This operation is not ready in that language yet.",
    });
  });

  it.each([
    ["in review", "inguinal-hernia-repair", () => {}],
    [
      "retired since the form loaded",
      "gallbladder",
      () =>
        db
          .prepare(
            "UPDATE procedure_versions SET status = 'retired' WHERE id = ?",
          )
          .run(versionId("gallbladder", "hi")),
    ],
  ])("refuses a version %s with 409", async (_label, slug, change) => {
    const id = versionId(slug, "hi");
    change();
    const res = await create({ procedure: slug, procedureVersionId: id });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error:
        "That script version is not live. Reload the form and pick the operation again.",
    });
  });

  it.each([
    ["another language", () => versionId("gallbladder", "te")],
    ["another operation", () => versionId("inguinal-hernia-repair", "hi")],
    ["no version at all", () => 99_999],
  ])("refuses a version id for %s", async (label, id) => {
    const res = await create({ procedureVersionId: id() });
    expect(res.status).toBe(label === "no version at all" ? 409 : 400);
  });

  it.each([
    ["text/plain", "patientName=Ramesh"],
    ["application/x-www-form-urlencoded", "patientName=Ramesh"],
  ])("refuses a %j body", async (type, body) => {
    const res = await app.request("/api/staff/sessions", {
      method: "POST",
      headers: { "content-type": type, cookie: sunita },
      body,
    });
    expect(res.status).toBe(415);
  });

  it("refuses a body over the size limit and one that is not JSON", async () => {
    expect((await create({ mrn: "R".repeat(10_000) })).status).toBe(413);
    expect((await post("staff/sessions", "{not json")).status).toBe(400);
  });

  it.each([
    ["a name of 81 characters", "R".repeat(81)],
    ["a newline inside", "Ram\nesh"],
    ["a lone surrogate", "Ram\uD800esh"],
    ["only spaces", "   "],
  ])("refuses %s", async (_label, patientName) => {
    expect((await create({ patientName })).status).toBe(400);
  });

  it("drops a right-to-left override instead of refusing the name", async () => {
    const { id } = await (await create({ patientName: "Ram‮esh‏" })).json();
    expect(sessionById(db, id)?.patient_name).toBe("Ramesh");
  });

  it("keeps Devanagari names", async () => {
    const { id } = await (await create({ patientName: "  रमेश कुमार  " })).json();
    expect(sessionById(db, id)?.patient_name).toBe("रमेश कुमार");
  });

  it("stops at the daily cap and says when to try again", async () => {
    const capped = mount(1);
    expect((await create({}, capped)).status).toBe(201);
    const refused = await create({}, capped);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(0);
  });
});

describe("the link expiry", () => {
  it("ends with the surgery day in India", () => {
    const now = Date.parse("2026-11-29T06:00:00.000Z");
    expect(linkExpiry("2026-12-03", now)).toBe("2026-12-03T18:29:59.999Z");
  });

  it("lasts at least a day from now", () => {
    const now = Date.parse("2026-11-29T17:00:00.000Z");
    expect(linkExpiry("2026-11-29", now)).toBe("2026-11-30T17:00:00.000Z");
  });
});

describe("the desk", () => {
  it("lists conversations newest first without demo sessions, with their status", async () => {
    const first = (await (await create({ patientName: "Asha" })).json()).id;
    const second = (await (await create({ patientName: "Ravi" })).json()).id;
    createSession(db, {
      patientName: "Demo",
      language: "hi",
      ttlDays: 1,
      dailyCap: 100,
      isDemo: true,
    });
    db.prepare("UPDATE sessions SET created_at = ? WHERE id = ?").run(
      "2026-01-01T00:00:00.000Z",
      first,
    );
    db.prepare("UPDATE sessions SET record_ok = 1 WHERE id = ?").run(second);
    const res = await get("staff/sessions");
    const list = CounselorSessionRowSchema.array().parse(await res.json());
    expect(list.map((row) => [row.patientName, row.status])).toEqual([
      ["Ravi", "in_progress"],
      ["Asha", "not_started"],
    ]);
    expect(list[0]?.procedure).toBe("Laparoscopic gallbladder removal");
    expect(list[0]?.doctor).toEqual({
      id: 2,
      name: "Dr. Mehta",
      department: "General surgery",
    });
  });

  it("takes any surgeon for an operation that has no doctor", async () => {
    db.prepare(
      "UPDATE procedures SET surgeon_id = NULL WHERE slug = 'gallbladder'",
    ).run();
    expect((await create({ surgeonId: 3 })).status).toBe(201);
  });

  it("shows locked and closed first in the status", async () => {
    const { id } = await (await create()).json();
    db.prepare("UPDATE sessions SET otp_locked_until = ? WHERE id = ?").run(
      new Date(Date.now() + DAY_MS).toISOString(),
      id,
    );
    expect((await (await get(`staff/sessions/${id}`)).json()).status).toBe(
      "locked",
    );
    db.prepare(
      "UPDATE sessions SET closed_at = ?, closed_by = 2 WHERE id = ?",
    ).run(new Date().toISOString(), id);
    const detail = CounselorSessionSchema.parse(
      await (await get(`staff/sessions/${id}`)).json(),
    );
    expect(detail).toMatchObject({ status: "closed", closedBy: "Dr. Mehta" });
  });

  it("opens one conversation with its links, its parts and no code", async () => {
    const { id, otp } = await (await create()).json();
    const res = await get(`staff/sessions/${id}`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(otp);
    const detail = CounselorSessionSchema.parse(JSON.parse(text));
    expect(detail).toMatchObject({
      patientName: "Ramesh Kumar",
      phone: "9000012345",
      surgeon: "Dr. Mehta",
      status: "not_started",
      codeLocked: false,
      recordingStopped: false,
    });
    expect(detail.parts.map((p) => p.state)).toEqual([
      "not_reached",
      "not_reached",
      "not_reached",
    ]);
    expect(detail.patientToken).toBe(sessionById(db, id)?.patient_token);
  });

  it("answers an unknown or demo conversation with a 404", async () => {
    const demo = createSession(db, {
      patientName: "Demo",
      language: "hi",
      ttlDays: 1,
      dailyCap: 100,
      isDemo: true,
    });
    expect((await get("staff/sessions/HSP-NOPE2345")).status).toBe(404);
    expect((await get(`staff/sessions/${demo?.id}`)).status).toBe(404);
    expect((await get("staff/sessions", "")).status).toBe(401);
  });
});
