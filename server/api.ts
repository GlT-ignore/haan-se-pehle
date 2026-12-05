import type Database from "better-sqlite3";
import { Hono } from "hono";
import type { SarvamCaps } from "./db.ts";
import { procedureRoutes } from "./procedures-routes.ts";
import { apiRoutes } from "./routes.ts";
import { staffRoutes } from "./staff.ts";
import { surgeonRoutes } from "./surgeon.ts";
import { tourRoutes } from "./tour.ts";

export type ApiSettings = SarvamCaps & {
  ttlDays: number;
  dailySessionCap: number;
  hospitalName: string;
  showDemoPin: string | undefined;
  procedureRunCapRupees?: number;
};

// The patient routes go last: they end with the JSON 404 for every /api path nothing else matched.
export function api(db: Database.Database, settings: ApiSettings): Hono {
  const app = new Hono();
  app.route("/staff", staffRoutes(db, settings));
  app.route("/procedures", procedureRoutes(db, settings));
  app.route("/demo", tourRoutes(db, settings));
  app.route("/", surgeonRoutes(db, settings));
  app.route("/", apiRoutes(db, settings));
  return app;
}
