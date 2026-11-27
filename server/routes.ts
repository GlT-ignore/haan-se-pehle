import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import type Database from "better-sqlite3";
import {
  CreateSessionBody,
  ProcedureSchema,
  SaathiSchema,
  type Config,
} from "../shared/schema.ts";
import {
  createSession,
  findByPatientToken,
  secondsUntilUsageReset,
} from "./db.ts";
import { sarvamMode } from "./sarvam.ts";

function readContent(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../content/${name}`, import.meta.url), "utf8"),
  );
}

const procedure = ProcedureSchema.parse(readContent("gallbladder.json"));
const saathi = SaathiSchema.parse(readContent("saathi.json"));

const NOT_BUILT: Array<["POST" | "GET", string]> = [
  ["POST", "/s/:token/consent"],
  ["POST", "/s/:token/stt"],
  ["POST", "/s/:token/tts"],
  ["POST", "/s/:token/answers"],
  ["POST", "/s/:token/stop-recording"],
  ["GET", "/summary/:token"],
  ["GET", "/verify/:token"],
  ["POST", "/verify/:token/tamper"],
];

// A cross-site HTML form can only send form or text/plain bodies, so requiring JSON also blocks those posts.
const requireJson = createMiddleware(async (c, next) => {
  if (!/^application\/json\s*(;|$)/i.test(c.req.header("content-type") ?? ""))
    return c.json(
      { error: "Send JSON with content-type application/json." },
      415,
    );
  await next();
});

const jsonLimit = bodyLimit({
  maxSize: 4 * 1024,
  onError: (c) => c.json({ error: "Body is too large." }, 413),
});

export function apiRoutes(
  db: Database.Database,
  settings: { ttlDays: number; dailySessionCap: number },
): Hono {
  const api = new Hono();

  api.get("/health", (c) => c.json({ ok: true }));

  api.get("/config", (c) => {
    const mode = sarvamMode();
    const config: Config = { stt: mode, tts: mode, check: mode };
    return c.json(config);
  });

  api.post("/sessions", requireJson, jsonLimit, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      // The parser's message quotes the body, which can hold a patient name, so it is not logged.
      console.warn("POST /api/sessions: body is not valid JSON");
      return c.json({ error: "Body must be JSON." }, 400);
    }
    const parsed = CreateSessionBody.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error:
            "Send patientName (plain text, up to 80 characters) and language (hi or en).",
        },
        400,
      );
    }
    const row = createSession(db, {
      ...parsed.data,
      ttlDays: settings.ttlDays,
      dailyCap: settings.dailySessionCap,
    });
    if (!row)
      return c.json({ error: "Too many sessions today. Try tomorrow." }, 429, {
        "Retry-After": String(secondsUntilUsageReset()),
      });
    return c.json(
      {
        id: row.id,
        patientToken: row.patient_token,
        summaryToken: row.summary_token,
        expiresAt: row.expires_at,
      },
      201,
    );
  });

  api.get("/s/:token", (c) => {
    const row = findByPatientToken(db, c.req.param("token"));
    if (!row)
      return c.json({ error: "This link is not valid or has expired." }, 404);
    return c.json({
      session: {
        id: row.id,
        patientName: row.patient_name,
        language: row.language,
        procedureId: row.procedure_id,
        recordOk: row.record_ok === null ? undefined : row.record_ok === 1,
      },
      procedure,
      saathi,
    });
  });

  for (const [method, path] of NOT_BUILT) {
    api.on(method, path, (c) => c.json({ error: "Not built yet." }, 501));
  }

  // notFound never fires on a sub-app mounted with app.route, so the 404 is the last route instead.
  api.all("*", (c) => c.json({ error: "Not found." }, 404));
  return api;
}
