import { z } from "zod";
import {
  ConfigSchema,
  CreatedSessionSchema,
  PatientViewSchema,
  type Config,
  type CreatedSession,
  type Language,
  type PatientView,
  type Voice,
} from "../shared/schema.ts";

class ConfigError extends Error {
  name = "ConfigError";
}

// A refusal the server explained in words a person can read (bad input, daily cap).
export class RefusedError extends Error {
  name = "RefusedError";
}

const ErrorBody = z.object({ error: z.string().min(1) });

export async function getConfig(signal: AbortSignal): Promise<Config> {
  try {
    const res = await fetch("/api/config", { signal });
    if (!res.ok) throw new Error(`GET /api/config returned ${res.status}`);
    return ConfigSchema.parse(await res.json());
  } catch (error) {
    throw new ConfigError("Could not read the setup", { cause: error });
  }
}

class ApiError extends Error {
  name = "ApiError";
}

// The server answers 409 when this link already has the choice saved, for example from a second tab.
export class AlreadySavedError extends Error {
  name = "AlreadySavedError";
}

export const REQUEST_TIMEOUT_MS = 15_000;

export async function createSession(input: {
  patientName: string;
  language: Language;
}): Promise<CreatedSession> {
  try {
    const res = await fetch("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    if (res.status >= 400 && res.status < 500) {
      const body = ErrorBody.safeParse(await res.json());
      if (body.success) throw new RefusedError(body.data.error);
    }
    if (!res.ok) throw new Error(`POST /api/sessions returned ${res.status}`);
    return CreatedSessionSchema.parse(await res.json());
  } catch (error) {
    if (error instanceof RefusedError) throw error;
    throw new ApiError("Could not create the session", { cause: error });
  }
}

export async function getPatientView(
  token: string,
  signal: AbortSignal,
): Promise<PatientView> {
  try {
    const res = await fetch(`/api/s/${token}`, { signal });
    if (res.status === 404) {
      const body = ErrorBody.safeParse(await res.json());
      if (body.success) throw new RefusedError(body.data.error);
    }
    if (!res.ok) throw new Error(`GET /api/s/:token returned ${res.status}`);
    return PatientViewSchema.parse(await res.json());
  } catch (error) {
    if (error instanceof RefusedError) throw error;
    throw new ApiError("Could not load the patient view", { cause: error });
  }
}

async function postChoice(token: string, route: string, body: object) {
  try {
    const res = await fetch(["/api/s", token, route].join("/"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 409)
      throw new AlreadySavedError(`POST /api/s/:token/${route} returned 409`);
    if (!res.ok)
      throw new Error(`POST /api/s/:token/${route} returned ${res.status}`);
  } catch (error) {
    if (error instanceof AlreadySavedError) throw error;
    throw new ApiError(`Could not save ${route}`, { cause: error });
  }
}

export async function saveStartChoices(
  token: string,
  choices: { language: Language; voice: Voice },
) {
  await postChoice(token, "start", choices);
}

export async function saveConsent(token: string, recordOk: boolean) {
  await postChoice(token, "consent", { recordOk });
}
