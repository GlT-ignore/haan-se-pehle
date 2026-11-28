import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { openDb, purgeExpired } from "./db.ts";
import { readEnv } from "./env.ts";
import { apiRoutes } from "./routes.ts";

const env = readEnv(process.env);
const DIST = fileURLToPath(new URL("../dist", import.meta.url));
const HOUR_MS = 60 * 60 * 1000;
const DAILY_SESSION_CAP = 500;

const db = openDb(env.DATA_DIR);
purgeExpired(db);
// A failed hourly purge (a full disk) is logged and retried next hour instead of stopping the server.
const purge = setInterval(() => {
  try {
    purgeExpired(db);
  } catch (error) {
    console.error("Hourly purge of expired sessions threw", error);
  }
}, HOUR_MS);

const app = new Hono();
app.use(secureHeaders());
app.route(
  "/api",
  apiRoutes(db, {
    ttlDays: env.SESSION_TTL_DAYS,
    dailySessionCap: DAILY_SESSION_CAP,
    dailySarvamCalls: env.SARVAM_DAILY_CALLS,
  }),
);
app.use("*", serveStatic({ root: DIST }));
app.get("*", serveStatic({ root: DIST, path: "index.html" }));
app.onError((error, c) => {
  console.error(error);
  return c.json({ error: "The server hit an error. Try again." }, 500);
});

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`Haan Se Pehle listening on port ${info.port}`);
});

// In-flight requests still use the database, so it closes only after the server has drained.
function shutdown(): void {
  clearInterval(purge);
  server.close(() => db.close());
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
