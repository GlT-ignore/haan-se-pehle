import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Listened } from "../src/useListener.ts";

// The hook runs outside React: refs and state are plain values and effects run once.
vi.mock("react", () => ({
  useRef: (value: unknown) => ({ current: value }),
  useState: (value: unknown) => [value, () => {}],
  useEffect: () => {},
}));

const { useListener } = await import("../src/useListener.ts");

class FakeRecorder {
  static failStart = false;
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((event: { data: Blob }) => void) | undefined;
  onstop: (() => void) | undefined;
  start() {
    if (FakeRecorder.failStart) throw new Error("NotSupportedError");
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["x"]) });
    queueMicrotask(() => this.onstop?.());
  }
}

class FakeContext {
  state = "running";
  createAnalyser = () => ({
    fftSize: 4,
    getFloatTimeDomainData: (samples: Float32Array) => samples.fill(0),
  });
  createMediaStreamSource = () => ({ connect() {}, disconnect() {} });
  resume = () => Promise.resolve();
  close = () => Promise.resolve();
}

class FakeRecognition {
  static last: FakeRecognition | undefined;
  onaudiostart: (() => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {}
  stop() {
    queueMicrotask(() => this.onend?.());
  }
  abort() {
    queueMicrotask(() => this.onend?.());
  }
}

let grant: ((stream: unknown) => void) | undefined;
let tracksStopped = 0;
const stream = { getTracks: () => [{ stop: () => (tracksStopped += 1) }] };

beforeEach(() => {
  vi.useFakeTimers();
  FakeRecorder.failStart = false;
  tracksStopped = 0;
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("SpeechRecognition", FakeRecognition);
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: () => new Promise((resolve) => (grant = resolve)),
    },
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function listener() {
  const heard: Listened["kind"][] = [];
  return { heard, hook: useListener((h) => heard.push(h.kind)) };
}

describe("useListener", () => {
  it("waits for the mic to open before the first-words wait starts", async () => {
    const { heard, hook } = listener();
    hook.start("keyless", "hi");
    // The permission prompt is still open after 10 s.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(heard).toEqual([]);
    FakeRecognition.last?.onaudiostart?.();
    await vi.advanceTimersByTimeAsync(6_500);
    expect(heard).toEqual(["silent"]);
  });

  it("stops at once when I'm done is tapped during the permission prompt", async () => {
    const { heard, hook } = listener();
    hook.start("sarvam", "hi");
    hook.finish();
    grant?.(stream);
    await vi.advanceTimersByTimeAsync(10);
    expect(heard).toEqual(["silent"]);
    expect(tracksStopped).toBe(1);
  });

  it("uploads a quiet recording when the patient taps I'm done", async () => {
    const { heard, hook } = listener();
    hook.start("sarvam", "hi");
    grant?.(stream);
    await vi.advanceTimersByTimeAsync(3_000);
    hook.finish();
    await vi.advanceTimersByTimeAsync(10);
    expect(heard).toEqual(["audio"]);
  });

  it("still calls a quiet recording silent when it times out", async () => {
    const { heard, hook } = listener();
    hook.start("sarvam", "hi");
    grant?.(stream);
    await vi.advanceTimersByTimeAsync(26_000);
    expect(heard).toEqual(["silent"]);
  });

  it("ends the turn when the browser never says the mic opened", async () => {
    const { heard, hook } = listener();
    hook.start("keyless", "hi");
    await vi.advanceTimersByTimeAsync(44_000);
    expect(heard).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(heard).toEqual(["silent"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears its meter when the recorder does not start", async () => {
    FakeRecorder.failStart = true;
    const { heard, hook } = listener();
    hook.start("sarvam", "hi");
    grant?.(stream);
    await vi.advanceTimersByTimeAsync(10);
    expect(heard).toEqual(["blocked"]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
