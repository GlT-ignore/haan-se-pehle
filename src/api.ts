import { z } from "zod";
import {
  ConfigSchema,
  AssistedSchema,
  ConsentHeardSchema,
  CounselorCreatedSchema,
  CounselorSessionRowSchema,
  CounselorSessionSchema,
  DemoStartSchema,
  FinalHeardSchema,
  HeardSchema,
  IdentityHeardSchema,
  LiveProcedureSchema,
  NewCodeSchema,
  OtpGateSchema,
  PatientRecapSchema,
  PatientViewSchema,
  RecheckHeardSchema,
  RecordViewSchema,
  ReviewSchema,
  StaffMeSchema,
  StaffPeopleSchema,
  SurgeonSessionSchema,
  TappedSchema,
  TourHospitalSchema,
  UndoneSchema,
  VerifySchema,
  type Config,
  type ConsentHeard,
  type CounselorCreated,
  type CounselorSession,
  type CounselorSessionInput,
  type CounselorSessionRow,
  type DemoStart,
  type FinalHeard,
  type Heard,
  type IdentityHeard,
  type Language,
  type LiveProcedure,
  type PatientRecap,
  type PatientView,
  type RecheckHeard,
  type RecordView,
  type Review,
  type StaffMe,
  type StaffPeople,
  type SurgeonSession,
  type TourHospital,
  type Undone,
  type Verify,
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

export const REQUEST_TIMEOUT_MS = 15_000;

export async function getConfig(signal: AbortSignal): Promise<Config> {
  // AbortSignal.any() needs Safari 17.4 (MDN browser-compat-data), so the page's signal and the timeout share one controller.
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, REQUEST_TIMEOUT_MS);
  signal.addEventListener("abort", stop);
  try {
    const res = await fetch("/api/config", { signal: controller.signal });
    if (!res.ok) throw new Error(`GET /api/config returned ${res.status}`);
    return ConfigSchema.parse(await res.json());
  } catch (error) {
    throw new ConfigError("Could not read the setup", { cause: error });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

class ApiError extends Error {
  name = "ApiError";
}

// The server answers 409 when this link already has the choice saved, for example from a second tab.
export class AlreadySavedError extends Error {
  name = "AlreadySavedError";
}

// The server can take up to 8 s for speech to text, then 8 s for the check and the voice (server/sarvam.ts TIMEOUT_MS).
const SPEECH_TIMEOUT_MS = 30_000;

// A demo session (the tour, Try it as a patient) is a real session the server marks as a demo, so the same code runs
// and Sarvam is called only after "Use the real check".
export async function startDemo(language: Language): Promise<DemoStart> {
  try {
    const res = await fetch("/api/demo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ language }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 429) {
      const body = ErrorBody.safeParse(await res.json());
      if (body.success) throw new RefusedError(body.data.error);
    }
    if (!res.ok) throw new Error(`POST /api/demo returned ${res.status}`);
    return DemoStartSchema.parse(await res.json());
  } catch (error) {
    if (error instanceof RefusedError) throw error;
    throw new ApiError("Could not start the demo", { cause: error });
  }
}

export async function getPatientView(
  token: string,
  signal: AbortSignal,
): Promise<PatientView> {
  try {
    const res = await fetch(`/api/s/${token}`, { signal });
    if (res.status === 401) {
      const gate = OtpGateSchema.parse(await res.json());
      throw new CodeNeededError(gate.otp, gate.closed === true);
    }
    if (res.status === 404) {
      const body = ErrorBody.safeParse(await res.json());
      if (body.success) throw new RefusedError(body.data.error);
    }
    if (!res.ok) throw new Error(`GET /api/s/:token returned ${res.status}`);
    return PatientViewSchema.parse(await res.json());
  } catch (error) {
    if (error instanceof RefusedError || error instanceof CodeNeededError)
      throw error;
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

// The server answers 429 once this conversation has used every listening turn.
export class NoTurnsError extends Error {
  name = "NoTurnsError";
}

// The server answers 503 once today's Sarvam budget is used up; the browser listens from then on.
export class KeylessError extends Error {
  name = "KeylessError";
}

export type Spoken =
  | { kind: "audio"; blob: Blob }
  | { kind: "text"; text: string; source: "typed" | "browser" };

function encode(body: Spoken) {
  if (body.kind === "audio") return { type: body.blob.type, data: body.blob };
  return {
    type: "application/json",
    data: JSON.stringify({ text: body.text, source: body.source }),
  };
}

async function postSpeech<T>(
  token: string,
  route: string,
  body: Spoken,
  schema: z.ZodType<T>,
): Promise<T> {
  const { type, data } = encode(body);
  try {
    const res = await fetch(["/api/s", token, route].join("/"), {
      method: "POST",
      headers: { "content-type": type },
      body: data,
      signal: AbortSignal.timeout(SPEECH_TIMEOUT_MS),
    });
    const said = `POST /api/s/:token/${route} returned ${res.status}`;
    if (res.status === 409) throw new AlreadySavedError(said);
    if (res.status === 429) throw new NoTurnsError(said);
    if (res.status === 503) throw new KeylessError(said);
    if (!res.ok) throw new Error(said);
    return schema.parse(await res.json());
  } catch (error) {
    if (
      error instanceof AlreadySavedError ||
      error instanceof NoTurnsError ||
      error instanceof KeylessError
    )
      throw error;
    throw new ApiError("Could not send the answer", { cause: error });
  }
}

export async function sendAnswer(
  token: string,
  partId: string,
  speech: Spoken,
): Promise<Heard> {
  return postSpeech(token, `answers/${partId}`, speech, HeardSchema);
}

// "Not what I said": the answer stops counting and the part is asked again without using a try.
export async function undoAnswer(
  token: string,
  answerId: number,
): Promise<Undone> {
  const route = `answers/${answerId}/undo`;
  try {
    const res = await fetch(["/api/s", token, route].join("/"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const said = `POST /api/s/:token/${route} returned ${res.status}`;
    if (res.status === 409) throw new AlreadySavedError(said);
    if (!res.ok) throw new Error(said);
    return UndoneSchema.parse(await res.json());
  } catch (error) {
    if (error instanceof AlreadySavedError) throw error;
    throw new ApiError("Could not take the answer back", { cause: error });
  }
}

export async function hearConsent(
  token: string,
  speech: Spoken,
): Promise<ConsentHeard> {
  return postSpeech(token, "consent", speech, ConsentHeardSchema);
}

export async function getStaffPeople(
  signal: AbortSignal,
): Promise<StaffPeople> {
  try {
    const res = await fetch("/api/staff/people", { signal });
    if (!res.ok)
      throw new Error(`GET /api/staff/people returned ${res.status}`);
    return StaffPeopleSchema.parse(await res.json());
  } catch (error) {
    throw new ApiError("Could not load the staff list", { cause: error });
  }
}

// Undefined when nobody is signed in on this browser.
export async function getStaffMe(
  signal: AbortSignal,
): Promise<StaffMe | undefined> {
  try {
    const res = await fetch("/api/staff/me", { signal });
    if (res.status === 204) return undefined;
    if (!res.ok) throw new Error(`GET /api/staff/me returned ${res.status}`);
    return StaffMeSchema.parse(await res.json());
  } catch (error) {
    throw new ApiError("Could not check the sign-in", { cause: error });
  }
}

const SignInRefused = z.object({
  error: z.string().min(1),
  triesLeft: z.number().int().optional(),
});

// The PIN did not match (triesLeft set) or the staff member is locked out for a while.
export class SignInRefusedError extends Error {
  name = "SignInRefusedError";
  readonly triesLeft: number | undefined;
  constructor(message: string, triesLeft: number | undefined) {
    super(message);
    this.triesLeft = triesLeft;
  }
}

export async function signIn(input: {
  staffId: number;
  pin: string;
}): Promise<StaffMe> {
  try {
    const res = await fetch("/api/staff/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 429) {
      const body = SignInRefused.parse(await res.json());
      throw new SignInRefusedError(body.error, body.triesLeft);
    }
    if (!res.ok)
      throw new Error(`POST /api/staff/sign-in returned ${res.status}`);
    return StaffMeSchema.parse(await res.json());
  } catch (error) {
    if (error instanceof SignInRefusedError) throw error;
    throw new ApiError("Could not sign in", { cause: error });
  }
}

export async function signOut(): Promise<void> {
  try {
    const res = await fetch("/api/staff/sign-out", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok)
      throw new Error(`POST /api/staff/sign-out returned ${res.status}`);
  } catch (error) {
    throw new ApiError("Could not sign out", { cause: error });
  }
}

export async function getLiveProcedures(
  signal: AbortSignal,
): Promise<LiveProcedure[]> {
  try {
    const res = await fetch("/api/procedures/live", { signal });
    if (!res.ok)
      throw new Error(`GET /api/procedures/live returned ${res.status}`);
    return z.array(LiveProcedureSchema).parse(await res.json());
  } catch (error) {
    throw new ApiError("Could not load the procedures", { cause: error });
  }
}

async function getJson<T>(
  path: string,
  schema: z.ZodType<T>,
  signal: AbortSignal,
): Promise<T> {
  try {
    const res = await fetch(path, { signal });
    if (res.status >= 400 && res.status < 500) {
      const body = ErrorBody.safeParse(await res.json());
      if (body.success) throw new RefusedError(body.data.error);
    }
    if (!res.ok) throw new Error(`GET ${path} returned ${res.status}`);
    return schema.parse(await res.json());
  } catch (error) {
    if (error instanceof RefusedError) throw error;
    throw new ApiError(`Could not load ${path}`, { cause: error });
  }
}

// The surgeon link's token opens the record, its clips, Verify and the print page.
export async function getRecord(
  token: string,
  signal: AbortSignal,
): Promise<RecordView> {
  return getJson(`/api/record/${token}`, RecordViewSchema, signal);
}

export async function getVerify(
  token: string,
  signal: AbortSignal,
): Promise<Verify> {
  return getJson(`/api/verify/${token}`, VerifySchema, signal);
}

export async function getSurgeonSessions(
  signal: AbortSignal,
): Promise<SurgeonSession[]> {
  return getJson(
    "/api/surgeon/sessions",
    z.array(SurgeonSessionSchema),
    signal,
  );
}

// A refusal comes back as RefusedError in the server's words (closed, already noted, sign in first).
async function postRecord(
  path: string,
  body: { type: string; data: BodyInit },
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "content-type": body.type },
      body: body.data,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 429) throw new NoTurnsError(`POST ${path} returned 429`);
    if (res.status === 503) throw new KeylessError(`POST ${path} returned 503`);
    if (res.status >= 400 && res.status < 500) {
      const parsed = ErrorBody.safeParse(await res.json());
      if (parsed.success) throw new RefusedError(parsed.data.error);
    }
    if (!res.ok) throw new Error(`POST ${path} returned ${res.status}`);
    return res;
  } catch (error) {
    if (
      error instanceof RefusedError ||
      error instanceof NoTurnsError ||
      error instanceof KeylessError
    )
      throw error;
    throw new ApiError(`Could not save ${path}`, { cause: error });
  }
}

const asJson = (value: object) => ({
  type: "application/json",
  data: JSON.stringify(value),
});

export async function sayBackInPerson(
  token: string,
  partId: string,
  pointId: string,
  speech: Spoken,
): Promise<RecheckHeard> {
  const res = await postRecord(
    ["/api/record", token, "points", partId, pointId, "said-back"].join("/"),
    encode(speech),
    SPEECH_TIMEOUT_MS,
  );
  return RecheckHeardSchema.parse(await res.json());
}

export async function markDiscussed(
  token: string,
  partId: string,
  pointId: string,
): Promise<void> {
  await postRecord(
    ["/api/record", token, "points", partId, pointId, "discussed"].join("/"),
    asJson({}),
  );
}

export async function markAnswered(
  token: string,
  questionId: number,
): Promise<void> {
  await postRecord(
    `/api/record/${token}/questions/${questionId}/answered`,
    asJson({}),
  );
}

export async function closeConversation(
  token: string,
  signatures: { patient: string; surgeon: string },
): Promise<void> {
  await postRecord(`/api/record/${token}/close`, asJson(signatures));
}

export async function simulateTamper(token: string): Promise<void> {
  await postRecord(`/api/verify/${token}/tamper`, asJson({}));
}

export async function undoTamper(token: string): Promise<void> {
  await postRecord(`/api/verify/${token}/undo`, asJson({}));
}

// The patient link answers 401 until its code is entered on this device (S4).
export class CodeNeededError extends Error {
  name = "CodeNeededError";
  readonly locked: boolean;
  readonly closed: boolean;
  constructor(otp: "needed" | "locked", closed: boolean) {
    super(`The patient link needs its code (${otp})`);
    this.locked = otp === "locked";
    this.closed = closed;
  }
}

export type CodeResult =
  | { kind: "open" }
  | { kind: "mismatch"; triesLeft: number }
  | { kind: "locked" };

export async function enterCode(
  token: string,
  code: string,
): Promise<CodeResult> {
  try {
    const res = await fetch(`/api/s/${token}/otp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.ok) return { kind: "open" };
    if (res.status === 423) return { kind: "locked" };
    if (res.status === 401) {
      const gate = OtpGateSchema.parse(await res.json());
      return gate.otp === "locked"
        ? { kind: "locked" }
        : { kind: "mismatch", triesLeft: gate.triesLeft ?? 0 };
    }
    throw new Error(`POST /api/s/:token/otp returned ${res.status}`);
  } catch (error) {
    throw new ApiError("Could not check the code", { cause: error });
  }
}

export async function sendIdentity(
  token: string,
  speech: Spoken,
): Promise<IdentityHeard> {
  return postSpeech(token, "identity", speech, IdentityHeardSchema);
}

export async function sendFinalQuestion(
  token: string,
  speech: Spoken,
): Promise<FinalHeard> {
  return postSpeech(token, "questions", speech, FinalHeardSchema);
}

// A demo session's "Use the real check"; KeylessError means no key or no Sarvam calls left today.
export async function turnOnRealCheck(token: string): Promise<void> {
  await postRecord(`/api/s/${token}/real-check`, {
    type: "application/json",
    data: "{}",
  });
}

export async function stopRecording(token: string): Promise<void> {
  await postChoice(token, "stop-recording", {});
}

export async function sendTapped(
  token: string,
  partId: string,
  pointIds: string[],
): Promise<{ covered: string[]; missed: string[] }> {
  try {
    const res = await fetch(`/api/s/${token}/answers/${partId}/tapped`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pointIds }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const said = `POST /api/s/:token/answers/:partId/tapped returned ${res.status}`;
    if (res.status === 409) throw new AlreadySavedError(said);
    if (!res.ok) throw new Error(said);
    return TappedSchema.parse(await res.json());
  } catch (error) {
    if (error instanceof AlreadySavedError) throw error;
    throw new ApiError("Could not save the tapped points", { cause: error });
  }
}

export async function getRecap(
  token: string,
  signal: AbortSignal,
): Promise<PatientRecap> {
  try {
    const res = await fetch(`/api/s/${token}/recap`, { signal });
    if (!res.ok)
      throw new Error(`GET /api/s/:token/recap returned ${res.status}`);
    return PatientRecapSchema.parse(await res.json());
  } catch (error) {
    throw new ApiError("Could not load the recap", { cause: error });
  }
}

async function staffJson<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
): Promise<T> {
  try {
    const res = await fetch(`/api/staff/${path}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...init,
    });
    if (res.status >= 400 && res.status < 500) {
      const body = ErrorBody.safeParse(await res.json());
      if (body.success) throw new RefusedError(body.data.error);
    }
    if (!res.ok) throw new Error(`/api/staff/${path} returned ${res.status}`);
    return schema.parse(await res.json());
  } catch (error) {
    if (error instanceof RefusedError) throw error;
    throw new ApiError(`Could not reach /api/staff/${path}`, { cause: error });
  }
}

const postJson = (body: object): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export async function createDeskSession(
  input: CounselorSessionInput,
): Promise<CounselorCreated> {
  return staffJson("sessions", CounselorCreatedSchema, postJson(input));
}

export async function getDeskSessions(
  signal: AbortSignal,
): Promise<CounselorSessionRow[]> {
  return staffJson("sessions", z.array(CounselorSessionRowSchema), { signal });
}

export async function getDeskSession(
  id: string,
  signal: AbortSignal,
): Promise<CounselorSession> {
  return staffJson(`sessions/${id}`, CounselorSessionSchema, { signal });
}

export async function makeNewCode(id: string): Promise<string> {
  return (await staffJson(`sessions/${id}/code`, NewCodeSchema, postJson({})))
    .otp;
}

export async function startAssisted(
  id: string,
  helperName: string,
): Promise<string> {
  return (
    await staffJson(
      `sessions/${id}/assist`,
      AssistedSchema,
      postJson({ helperName }),
    )
  ).patientToken;
}

// The demo tour's hospital step: read-only, no sign-in.
export async function getTourHospital(
  signal: AbortSignal,
): Promise<TourHospital> {
  return getJson("/api/demo/hospital", TourHospitalSchema, signal);
}

export async function getTourReview(
  language: Language,
  signal: AbortSignal,
): Promise<Review> {
  return getJson(`/api/demo/review/${language}`, ReviewSchema, signal);
}

export async function getTourDesk(
  summaryToken: string,
  signal: AbortSignal,
): Promise<CounselorSession> {
  return getJson(
    `/api/demo/desk/${summaryToken}`,
    CounselorSessionSchema,
    signal,
  );
}
