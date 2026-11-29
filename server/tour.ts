import { readFileSync } from "node:fs";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import {
  DemoBody,
  DemoSchema,
  type DemoStart,
  type Language,
  type TourHospital,
} from "../shared/schema.ts";
import { deskDetail } from "./counselor.ts";
import {
  createSession,
  findBySummaryToken,
  secondsUntilUsageReset,
} from "./db.ts";
import { jsonLimit, readBody, requireJson } from "./http.ts";
import { newCode, todayInIndia } from "./patient.ts";
import {
  DEFAULT_PROCEDURE,
  EXAMPLE_NAME,
  procedureByName,
} from "./procedures.ts";
import { liveProcedures, operations, review } from "./procedures-routes.ts";
import { hashPin, staffList } from "./staff.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
// A demo session is only for watching, so it lives a day.
const DEMO_TTL_DAYS = 1;
const GONE = { error: "This link is not valid or has expired." };

const demo = DemoSchema.parse(
  JSON.parse(
    readFileSync(
      new URL("../content/demo-ramesh.json", import.meta.url),
      "utf8",
    ),
  ),
);

// The demo tour and "Try it as a patient", with no sign-in. Everything here is read-only except making a demo session,
// and it shows only the seeded operations (gallbladder and the hernia example), never a hospital's own scripts.
export function tourRoutes(
  db: Database.Database,
  settings: { dailySessionCap: number; hospitalName: string },
): Hono {
  const api = new Hono();

  const seeded = () => {
    const example = procedureByName(db, EXAMPLE_NAME);
    const gallbladder = db
      .prepare("SELECT id FROM procedures WHERE slug = ?")
      .get(DEFAULT_PROCEDURE) as { id: number } | undefined;
    return { example, ids: new Set([gallbladder?.id, example?.id]) };
  };

  // Sunita makes Ramesh's session in the tour; the code is real, though a demo link opens without it.
  api.post("/", requireJson, jsonLimit, async (c) => {
    const parsed = DemoBody.safeParse((await readBody(c)) ?? {});
    if (!parsed.success)
      return c.json({ error: "Pick Hindi, Telugu or English." }, 400);
    const { language } = parsed.data;
    const people = staffList(db);
    const surgeon = people.find((p) => p.role === "surgeon");
    if (!surgeon) return c.json({ error: "No surgeon is set up." }, 500);
    const otp = newCode();
    const { details } = demo;
    const now = Date.now();
    const row = createSession(db, {
      patientName: demo.patientName,
      language,
      ttlDays: DEMO_TTL_DAYS,
      dailyCap: settings.dailySessionCap,
      isDemo: true,
      counselorId: people.find((p) => p.role === "counselor")?.id,
      details: {
        phone: details.phone,
        age: details.age,
        sex: details.sex,
        mrn: details.mrn,
        surgeryDate: todayInIndia(now + details.surgeryInDays * DAY_MS),
        surgeonId: surgeon.id,
        consentPath: "self",
        pathReason: undefined,
        guardianName: undefined,
        guardianRelation: undefined,
        otpHash: await hashPin(otp),
        expiresAt: new Date(now + DEMO_TTL_DAYS * DAY_MS).toISOString(),
      },
    });
    if (!row)
      return c.json({ error: "Too many sessions today. Try tomorrow." }, 429, {
        "Retry-After": String(secondsUntilUsageReset()),
      });
    const started: DemoStart = {
      id: row.id,
      otp,
      patientToken: row.patient_token,
      summaryToken: row.summary_token,
      recheck: demo.recheck,
      replies: demo.replies,
    };
    return c.json(started, 201);
  });

  api.get("/hospital", (c) => {
    const { example, ids } = seeded();
    if (!example) return c.json({ error: "The example is missing." }, 500);
    const hospital: TourHospital = {
      hospital: settings.hospitalName,
      operations: operations(db).filter((o) => ids.has(o.id)),
      surgeons: staffList(db)
        .filter((p) => p.role === "surgeon")
        .map(({ id, name }) => ({ id, name })),
      live: liveProcedures(db).filter((p) => p.slug === DEFAULT_PROCEDURE),
      exampleId: example.id,
    };
    return c.json(hospital);
  });

  api.get("/review/:language{hi|te|en}", (c) => {
    const { example } = seeded();
    const shown =
      example &&
      review(db, example.id, c.req.param("language") as Language, undefined);
    return shown ? c.json(shown) : c.json({ error: "Not found." }, 404);
  });

  api.get("/desk/:token", (c) => {
    const session = findBySummaryToken(db, c.req.param("token"));
    if (!session || session.is_demo !== 1) return c.json(GONE, 404);
    return c.json(deskDetail(db, session));
  });

  return api;
}
