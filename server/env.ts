import { z } from "zod";

// The sign-in page shows this PIN only while the server still uses it.
export const DEMO_PIN = "2026";

const Env = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8740),
  DATA_DIR: z.string().min(1).default("./data"),
  SESSION_TTL_DAYS: z.coerce.number().positive().max(365).default(7),
  // A spoken Hindi or Telugu answer costs three Sarvam calls (speech to text, the check and its English line), a typed
  // one or a spoken English one two, and a typed English one one, so 240 is at least 80 answers a day.
  SARVAM_DAILY_CALLS: z.coerce.number().int().min(1).default(240),
  // Anyone can open a demo, so demos get a small share (about one spoken conversation each) and the rest of
  // SARVAM_DAILY_CALLS stays for real patients.
  DEMO_SESSION_CALLS: z.coerce.number().int().min(1).default(20),
  DEMO_DAILY_CALLS: z.coerce.number().int().min(1).default(100),
  HOSPITAL_NAME: z.string().trim().min(1).max(80).default("City Hospital"),
  STAFF_DEMO_PIN: z
    .string()
    .regex(/^\d{4,8}$/)
    .default(DEMO_PIN),
  PROCEDURE_RUN_CAP_RUPEES: z.coerce.number().positive().max(5000).default(150),
});

type Env = z.infer<typeof Env>;

// Fails at startup so a bad value never reaches a request as a RangeError or an instant expiry.
export function readEnv(vars: Record<string, string | undefined>): Env {
  const parsed = Env.safeParse(vars);
  if (!parsed.success)
    throw new Error(`Bad environment:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
