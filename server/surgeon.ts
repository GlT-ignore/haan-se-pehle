import type Database from "better-sqlite3";
import { Hono } from "hono";
import { requireStaff, type StaffEnv } from "./staff.ts";

// Mounted at /api, so the token routes (/verify/:token, /record/:token/...) can live here next to /api/surgeon/*.
export function surgeonRoutes(db: Database.Database): Hono<StaffEnv> {
  const api = new Hono<StaffEnv>();
  api.use("/surgeon/*", requireStaff(db, "surgeon"));
  return api;
}
