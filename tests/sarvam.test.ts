import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
  type MockInstance,
} from "vitest";
import { check, translateToEnglish } from "../server/sarvam.ts";
import { risks } from "./content.ts";

const KEY = "test-key-not-real";
const TRANSCRIPT = "khoon beh sakta hai";

let fetchMock: Mock<typeof fetch>;
let logged: MockInstance<typeof console.error>;

function reply(status: number, body: unknown): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
  });
}

function sentBody() {
  const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
  return JSON.parse(init.body as string);
}

beforeEach(() => {
  vi.stubEnv("SARVAM_API_KEY", KEY);
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("check", () => {
  it("sends the probed body and keeps only known point ids, each with its quote", async () => {
    fetchMock.mockResolvedValue(
      reply(200, {
        choices: [
          {
            message: {
              content: JSON.stringify({
                covered: [
                  { id: "bleeding", quote: "khoon beh sakta hai" },
                  { id: "made_up", quote: "khoon" },
                ],
                english: " Bleeding can happen. ",
                questions: ["kya dard hoga"],
              }),
            },
          },
        ],
      }),
    );
    expect(await check(risks, TRANSCRIPT)).toEqual({
      kind: "ok",
      covered: [{ id: "bleeding", quote: "khoon beh sakta hai" }],
    });
    const body = sentBody();
    // The model once invented "keyhole क्या है?" for an answer with no question, so it is never asked for questions.
    // It once wrote an English line the patient never said, so the English comes from the translate model instead.
    const schema = body.response_format.json_schema.schema;
    expect(schema.required).toEqual(["covered"]);
    expect(Object.keys(schema.properties)).toEqual(["covered"]);
    expect(schema.properties.covered.items.required).toEqual(["id", "quote"]);
    expect(body.messages[0].content).not.toContain("question");
    expect(Object.keys(body).sort()).toEqual([
      "messages",
      "model",
      "response_format",
      "temperature",
    ]);
    expect(body.temperature).toBe(0);
    expect(schema.properties.covered.items.properties.id.enum).toEqual([
      "bleeding",
      "infection",
      "bile_leak",
      "open_cut",
    ]);
    expect(body.messages[0].content).toContain("exact words from the answer");
  });

  it("tells the model that a denied point is not stated", async () => {
    fetchMock.mockResolvedValue(reply(500, "down"));
    await check(risks, TRANSCRIPT);
    const system = sentBody().messages[0].content;
    expect(system).toContain("only points the patient said can happen");
    expect(system).toContain("denies or says will not happen");
  });

  it("leaves out the enum for a part with no points", async () => {
    fetchMock.mockResolvedValue(reply(500, "down"));
    await check({ ...risks, points: [] }, TRANSCRIPT);
    expect(
      sentBody().response_format.json_schema.schema.properties.covered.items
        .properties.id,
    ).toEqual({ type: "string" });
  });

  it("logs only status, path and the error code of a failed call", async () => {
    fetchMock.mockResolvedValue(
      reply(403, {
        error: {
          code: "invalid_api_key_error",
          message: "Invalid key",
          request_id: "r1",
        },
      }),
    );
    expect(await check(risks, TRANSCRIPT)).toMatchObject({
      kind: "error",
      status: 403,
    });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0]?.[0])).toBe(
      "Sarvam /v1/chat/completions returned 403: invalid_api_key_error",
    );
  });

  it.each([
    ["a raw text body", `bad input: ${TRANSCRIPT}`],
    ["a JSON body without error fields", { detail: [{ input: TRANSCRIPT }] }],
  ])("never logs %s that echoes the transcript", async (_label, body) => {
    fetchMock.mockResolvedValue(reply(422, body));
    await check(risks, TRANSCRIPT);
    expect(String(logged.mock.calls[0]?.[0])).toBe(
      "Sarvam /v1/chat/completions returned 422",
    );
    for (const arg of logged.mock.calls.flat().map(String)) {
      expect(arg).not.toContain(KEY);
      expect(arg).not.toContain(TRANSCRIPT);
    }
  });

  it("logs only that a success body is not JSON, never the body", async () => {
    fetchMock.mockResolvedValue(reply(200, `not json ${TRANSCRIPT}`));
    expect(await check(risks, TRANSCRIPT)).toMatchObject({ kind: "error" });
    expect(logged.mock.calls).toEqual([
      ["Sarvam /v1/chat/completions request threw: body is not JSON"],
    ]);
  });

  it("logs a network failure and a malformed answer", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await check(risks, TRANSCRIPT)).toMatchObject({ kind: "error" });
    fetchMock.mockResolvedValueOnce(
      reply(200, {
        choices: [{ message: { content: `not json ${TRANSCRIPT}` } }],
      }),
    );
    expect(await check(risks, TRANSCRIPT)).toMatchObject({ kind: "error" });
    const lines = logged.mock.calls.map((call) => String(call[0]));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      "Sarvam /v1/chat/completions request threw: TypeError",
    );
    expect(lines.join("\n")).not.toContain(TRANSCRIPT);
  });

  it("never logs a key that fetch quotes in its error", async () => {
    fetchMock.mockRejectedValueOnce(
      new TypeError(`Headers.append: "${KEY}" is an invalid header value.`),
    );
    expect(await check(risks, TRANSCRIPT)).toMatchObject({ kind: "error" });
    expect(logged.mock.calls).toEqual([
      ["Sarvam /v1/chat/completions request threw: TypeError"],
    ]);
  });

  it("refuses a covered list of bare ids, with no quotes", async () => {
    fetchMock.mockResolvedValueOnce(
      reply(200, {
        choices: [
          { message: { content: JSON.stringify({ covered: ["bleeding"] }) } },
        ],
      }),
    );
    expect(await check(risks, TRANSCRIPT)).toMatchObject({ kind: "error" });
  });

  it("makes no call without a key", async () => {
    vi.stubEnv("SARVAM_API_KEY", "");
    expect(await check(risks, TRANSCRIPT)).toEqual({ kind: "keyless" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("translateToEnglish", () => {
  it("sends the back-translation body and trims the line", async () => {
    fetchMock.mockResolvedValue(
      reply(200, { translated_text: " Blood can flow. " }),
    );
    expect(await translateToEnglish(TRANSCRIPT, "te")).toEqual({
      kind: "ok",
      english: "Blood can flow.",
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://api.sarvam.ai/translate",
    );
    expect(sentBody()).toEqual({
      input: TRANSCRIPT,
      source_language_code: "te-IN",
      target_language_code: "en-IN",
      model: "mayura:v1",
      mode: "formal",
      speaker_gender: "Female",
      numerals_format: "international",
    });
  });

  it.each([
    ["a failed call", reply(500, `down: ${TRANSCRIPT}`)],
    ["a blank line", reply(200, { translated_text: " " })],
  ])("returns an error for %s and never logs the words", async (_l, res) => {
    fetchMock.mockResolvedValue(res);
    expect(await translateToEnglish(TRANSCRIPT, "hi")).toMatchObject({
      kind: "error",
    });
    expect(logged.mock.calls.flat().join(" ")).not.toContain(TRANSCRIPT);
  });

  it("makes no call without a key", async () => {
    vi.stubEnv("SARVAM_API_KEY", "");
    expect(await translateToEnglish(TRANSCRIPT, "hi")).toEqual({
      kind: "keyless",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
