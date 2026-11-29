import type Database from "better-sqlite3";
import { Hono } from "hono";
import type { LiveProcedure } from "../shared/schema.ts";
import { liveVersions } from "./procedures.ts";
import { requireStaff, type StaffEnv } from "./staff.ts";

// Mounted at /api/procedures. Every route here is for signed-in staff.
export function procedureRoutes(db: Database.Database): Hono<StaffEnv> {
  const api = new Hono<StaffEnv>();
  api.use("*", requireStaff(db));

  api.get("/live", (c) => {
    const live: LiveProcedure[] = liveVersions(db).flatMap((v) =>
      v.content
        ? [
            {
              versionId: v.id,
              slug: v.slug,
              nameEn: v.nameEn,
              language: v.language,
              version: v.version,
              title: v.content.title,
            },
          ]
        : [],
    );
    return c.json(live);
  });

  return api;
}
