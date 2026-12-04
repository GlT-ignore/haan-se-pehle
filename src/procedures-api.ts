import { z } from "zod";
import {
  HeldLineSchema,
  OperationSchema,
  ReviewSchema,
  RunSchema,
  SheetInfoSchema,
  type HeldLine,
  type Language,
  type Operation,
  type Review,
  type Run,
  type SheetInfo,
  type Voice,
} from "../shared/schema.ts";
import { RefusedError, REQUEST_TIMEOUT_MS } from "./api.ts";

// A Sarvam check of one edited line runs a translation, a model call and up to two clips.
const EDIT_TIMEOUT_MS = 90_000;
const ErrorBody = z.object({ error: z.string().min(1) });

async function errorOf(res: Response): Promise<string | undefined> {
  try {
    return ErrorBody.safeParse(await res.json()).data?.error;
  } catch {
    return undefined;
  }
}

class ProceduresError extends Error {
  name = "ProceduresError";
}

// The line or version changed under the screen (sent, taken back, kept, made live), so the screen reloads it.
export class ConflictError extends RefusedError {
  name = "ConflictError";
}

// Every refusal from these routes carries words for the counselor, so they are shown as they are.
async function call<T>(
  method: "GET" | "POST",
  path: string,
  options: {
    body?: BodyInit;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    timeoutMs?: number;
    schema?: z.ZodType<T>;
  } = {},
): Promise<T | undefined> {
  try {
    const res = await fetch(`/api/procedures${path}`, {
      method,
      headers: options.headers,
      body: options.body,
      signal:
        options.signal ??
        AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      const refused = await errorOf(res);
      if (refused)
        throw res.status === 409
          ? new ConflictError(refused)
          : new RefusedError(refused);
      throw new Error(
        `${method} /api/procedures${path} returned ${res.status}`,
      );
    }
    if (!options.schema) return undefined;
    return options.schema.parse(await res.json());
  } catch (error) {
    if (error instanceof RefusedError) throw error;
    throw new ProceduresError(`Could not reach ${path}`, { cause: error });
  }
}

const json = (body: object) => ({
  body: JSON.stringify(body),
  headers: { "content-type": "application/json" },
});

async function required<T>(promise: Promise<T | undefined>): Promise<T> {
  const value = await promise;
  if (value === undefined) throw new ProceduresError("Empty answer");
  return value;
}

const SetupSchema = z.object({
  capPaise: z.number().int(),
  mode: z.enum(["sarvam", "keyless"]),
});
export type ProceduresSetup = z.infer<typeof SetupSchema>;

export const getProceduresSetup = (signal: AbortSignal) =>
  required(call("GET", "/setup", { signal, schema: SetupSchema }));

export const getOperations = (signal?: AbortSignal): Promise<Operation[]> =>
  required(call("GET", "", { signal, schema: z.array(OperationSchema) }));

export const getHeldLines = (signal: AbortSignal): Promise<HeldLine[]> =>
  required(call("GET", "/held", { signal, schema: z.array(HeldLineSchema) }));

export const uploadSheet = (file: File): Promise<SheetInfo> =>
  required(
    call("POST", "/sheets", {
      body: file,
      headers: {
        "content-type": file.type || "application/octet-stream",
        "x-file-name": encodeURIComponent(file.name),
      },
      timeoutMs: 60_000,
      schema: SheetInfoSchema,
    }),
  );

export const generate = (input: {
  sha256: string;
  name: string;
  languages: Language[];
  voices: Voice[];
}) =>
  required(
    call("POST", "/generate", {
      ...json(input),
      schema: z.object({ runId: z.number(), procedureId: z.number() }),
    }),
  );

export const reuseSheet = (sha256: string) =>
  required(
    call("POST", "/reuse", {
      ...json({ sha256 }),
      schema: z.object({ procedureId: z.number() }),
    }),
  );

export const getRun = (runId: number): Promise<Run> =>
  required(call("GET", `/runs/${runId}`, { schema: RunSchema }));

export const getReview = (
  procedureId: string,
  language: Language,
  version: string | undefined,
  signal?: AbortSignal,
): Promise<Review> =>
  required(
    call(
      "GET",
      `${["", procedureId, language].join("/")}${version ? `?${new URLSearchParams({ version })}` : ""}`,
      { signal, schema: ReviewSchema },
    ),
  );

export const editLine = async (lineId: number, text: string) => {
  await call("POST", `/lines/${lineId}/edit`, {
    ...json({ text }),
    timeoutMs: EDIT_TIMEOUT_MS,
  });
};

export const sendToDoctor = async (lineId: number) => {
  await call("POST", `/lines/${lineId}/doctor`, json({}));
};

export const recallLine = async (lineId: number) => {
  await call("POST", `/lines/${lineId}/recall`, json({}));
};

export const keepWords = async (lineId: number) => {
  await call("POST", `/lines/${lineId}/keep`, json({}));
};

export const makeLive = async (versionId: number) => {
  await call("POST", `/versions/${versionId}/go-live`, json({}));
};
