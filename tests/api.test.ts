import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getConfig, REQUEST_TIMEOUT_MS } from "../src/api.ts";

// A server that never answers: the request ends only when its signal aborts.
function hangingFetch(_url: RequestInfo | URL, init?: RequestInit) {
  return new Promise<Response>((_resolve, reject) =>
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", hangingFetch);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("stops waiting for the setup after the request timeout", async () => {
  const config = getConfig(new AbortController().signal);
  const refused = expect(config).rejects.toThrow("Could not read the setup");
  await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
  await refused;
});

it("still stops when the page leaves", async () => {
  const leave = new AbortController();
  const config = getConfig(leave.signal);
  const refused = expect(config).rejects.toThrow("Could not read the setup");
  leave.abort();
  await refused;
});
