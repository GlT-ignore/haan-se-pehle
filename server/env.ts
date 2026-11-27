import { z } from "zod";

const Env = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8740),
  DATA_DIR: z.string().min(1).default("./data"),
  SESSION_TTL_DAYS: z.coerce.number().positive().max(365).default(7),
});

type Env = z.infer<typeof Env>;

// Fails at startup so a bad value never reaches a request as a RangeError or an instant expiry.
export function readEnv(vars: Record<string, string | undefined>): Env {
  const parsed = Env.safeParse(vars);
  if (!parsed.success)
    throw new Error(`Bad environment:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
