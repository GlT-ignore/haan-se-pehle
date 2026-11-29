// One pause for the whole tour. Media the real screens play is paused with it, and the scripted steps wait.
const media = new Set<HTMLMediaElement>();
const held = new Set<HTMLMediaElement>();
let paused = false;

export const tourPause = {
  get paused() {
    return paused;
  },
  set(next: boolean) {
    paused = next;
    const all = [...document.querySelectorAll("audio"), ...media];
    if (next)
      for (const element of all)
        if (!element.paused) {
          held.add(element);
          element.pause();
        }
    if (!next) {
      for (const element of held) void element.play().catch(() => {});
      held.clear();
    }
  },
  // Audio made outside the page (Ramesh's clips) is paused and resumed with the rest.
  track(element: HTMLMediaElement) {
    media.add(element);
    return () => media.delete(element);
  },
};

export class Stopped extends Error {
  constructor() {
    super("The tour step was left");
  }
}

const TICK_MS = 100;

// A caption stays up long enough to read: about 3.3 words a second, plus a second to find it.
export const readingMs = (text: string) =>
  Math.round((text.split(/\s+/).length / 3.3 + 1) * 1000);

export type Ring = { element: Element; kind: "tap" | "point" };

// The scripted side of a tour step: waits that stop while paused, captions that stay up until read, and taps that show
// where they land.
export function director(
  signal: AbortSignal,
  show: (ring: Ring | undefined) => void,
  caption: (text: string) => void,
) {
  const check = () => {
    if (signal.aborted) throw new Stopped();
  };

  // Time the current caption has been readable, not counting a pause.
  let read = { since: 0, held: 0, needs: 0 };

  const wait = async (ms: number) => {
    let left = ms;
    while (left > 0) {
      check();
      await new Promise((done) => setTimeout(done, TICK_MS));
      if (!paused) left -= TICK_MS;
      else read.held += TICK_MS;
    }
    check();
  };

  const hold = () =>
    wait(read.needs - (performance.now() - read.since - read.held));

  const until = async <T>(
    find: () => T | undefined | null | false,
    timeoutMs = 90_000,
  ): Promise<T> => {
    let waited = 0;
    for (;;) {
      check();
      const found = find();
      if (found) return found;
      if (waited > timeoutMs) throw new Error("A tour step did not appear");
      await new Promise((done) => setTimeout(done, TICK_MS));
      if (!paused) waited += TICK_MS;
      else read.held += TICK_MS;
    }
  };

  // Only a shown, enabled element: the patient screen has a phone and a laptop copy of some buttons.
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    [...document.querySelectorAll<T>(selector)].find(
      (element) =>
        element.offsetParent !== null && !element.matches(":disabled"),
    );

  const scrollTo = async (element: Element, block: "center" | "start") => {
    const bar = document.querySelector("[data-tour-bar]");
    const top = bar?.getBoundingClientRect().bottom ?? 0;
    const box = element.getBoundingClientRect();
    const room = window.innerHeight - top;
    const offset =
      block === "start" || box.height > room
        ? box.top - top - 16
        : box.top - top - (room - box.height) / 2;
    if (Math.abs(offset) > 8) {
      window.scrollTo({ top: window.scrollY + offset, behavior: "smooth" });
      await wait(500);
    }
  };

  return {
    wait,
    until,
    hold,
    // A new caption waits until the one before it was up long enough to read.
    say: async (text: string) => {
      await hold();
      caption(text);
      read = { since: performance.now(), held: 0, needs: readingMs(text) };
    },
    find,
    scrollTo,
    element: <T extends HTMLElement = HTMLElement>(
      selector: string,
      timeoutMs?: number,
    ) => until(() => find<T>(selector), timeoutMs),
    // A ring around something the caption talks about, for a while.
    point: async (element: Element, ms: number) => {
      await scrollTo(element, "center");
      show({ element, kind: "point" });
      try {
        await wait(ms);
      } finally {
        show(undefined);
      }
    },
    tap: async (selector: string) => {
      const element = await until(() => find(selector));
      await scrollTo(element, "center");
      show({ element, kind: "tap" });
      try {
        await wait(650);
      } finally {
        show(undefined);
      }
      check();
      element.click();
    },
    // Types into a React-controlled field the way a person does, one character at a time.
    type: async (
      element: HTMLInputElement | HTMLTextAreaElement,
      text: string,
      ms: number,
    ) => {
      const proto = Object.getPrototypeOf(element) as object;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      const step = Math.max(12, ms / Math.max(1, text.length));
      for (let i = 1; i <= text.length; i += 1) {
        setter?.call(element, text.slice(0, i));
        element.dispatchEvent(new Event("input", { bubbles: true }));
        await wait(step);
      }
    },
    choose: (element: HTMLSelectElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )?.set;
      setter?.call(element, value);
      element.dispatchEvent(new Event("change", { bubbles: true }));
    },
  };
}

export type Director = ReturnType<typeof director>;
