import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { HeldLine, SurgeonSession } from "../shared/schema.ts";
import { copy } from "../src/copy.ts";
import {
  SurgeonHomeView,
  type SurgeonHomeState,
} from "../src/pages/staff/SurgeonHome.tsx";

const text = copy.surgeon;

const me = {
  id: 1,
  name: "Dr. Mehta",
  role: "surgeon" as const,
  title: "Surgeon",
  chip: "DM",
  hospital: "City Hospital",
};

const held = (lineId: number): HeldLine => ({
  lineId,
  key: `risks.line_${lineId}`,
  label: `Line ${lineId}`,
  procedureId: 2,
  nameEn: "Hernia repair",
  language: "te",
  version: 5,
  sentBy: "Sunita R.",
  sentAt: "2026-12-06T05:00:00.000Z",
});

const session: SurgeonSession = {
  id: "HSP-1001",
  patientName: "Ramesh K.",
  procedure: "Gallbladder removal",
  status: "ready",
  summaryToken: "sum-token",
  createdAt: "2026-12-06T04:00:00.000Z",
};

const loaded: SurgeonHomeState = {
  sessions: [session],
  error: false,
  held: [held(1), held(2), held(3)],
  heldError: false,
  refreshFailed: false,
};

const render = (state: Partial<SurgeonHomeState>) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(SurgeonHomeView, { me, ...loaded, ...state }),
    ),
  );

function section(html: string, titleId: string) {
  const start = html.indexOf(`aria-labelledby="${titleId}"`);
  if (start < 0) return undefined;
  return html.slice(start, html.indexOf("</section>", start));
}

const heading = (html: string, id: string) =>
  new RegExp(`<h2 id="${id}"[^>]*>(.*?)</h2>`, "s").exec(html)?.[1];

describe("surgeon home", () => {
  it("titles the page with the doctor's name", () => {
    const html = render({});
    expect(html).toMatch(/<h1[^>]*>Dr\. Mehta<\/h1>/);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(/<h1 class="([^"]*)"/.exec(html)?.[1]).toContain("break-words");
  });

  it("puts the lines card above its own patients card", () => {
    const html = render({});
    const heldAt = html.indexOf('aria-labelledby="held-title"');
    const patientsAt = html.indexOf('aria-labelledby="patients-title"');
    expect(heldAt).toBeGreaterThan(-1);
    expect(patientsAt).toBeGreaterThan(heldAt);
    expect(heading(html, "patients-title")).toBe(text.homeTitle);
    const patients = section(html, "patients-title");
    expect(patients).toContain(text.homeLead);
    expect(patients).toContain("Ramesh K.");
    expect(section(html, "held-title")).not.toContain("Ramesh K.");
  });

  it("shows the count next to the lines title and reads it as lines", () => {
    const title = heading(render({}), "held-title");
    expect(title).toContain(text.heldTitle);
    expect(title).toMatch(/<span aria-hidden="true"[^>]*>3<\/span>/);
    expect(title).toContain(
      `<span class="sr-only"> (${text.heldCount(3)})</span>`,
    );
    expect(text.heldCount(3)).toBe("3 lines");
    expect(text.heldCount(1)).toBe("1 line");
  });

  it("counts every line even when only the first five are listed", () => {
    const lines = Array.from({ length: 7 }, (_, i) => held(i + 1));
    const html = render({ held: lines });
    expect(heading(html, "held-title")).toContain(text.heldCount(7));
    expect(html).toContain(text.heldShowAll(7));
  });

  it.each([
    ["no lines", { held: [] }],
    ["lines still loading", { held: undefined }],
  ])("hides the lines card with %s", (_, state) => {
    const html = render(state);
    expect(section(html, "held-title")).toBeUndefined();
    expect(heading(html, "patients-title")).toBe(text.homeTitle);
  });

  it.each([
    ["loading", { sessions: undefined }, text.homeLoading],
    ["empty", { sessions: [] }, text.homeEmpty],
    ["failed", { sessions: undefined, error: true }, text.homeLoadError],
  ])(
    "keeps the %s patients state inside the patients card",
    (_, state, shown) => {
      const html = render(state);
      expect(heading(html, "patients-title")).toBe(text.homeTitle);
      expect(section(html, "patients-title")).toContain(shown);
      expect(html.split(shown)).toHaveLength(2);
      expect(html).not.toContain(text.homeLead);
    },
  );

  it("keeps the refresh note inside the lines card", () => {
    const html = render({ refreshFailed: true });
    expect(section(html, "held-title")).toContain(copy.staff.refreshError);
    expect(html.split(copy.staff.refreshError)).toHaveLength(2);
  });

  it("shows no refresh note when no lines are waiting", () => {
    const html = render({ held: [], refreshFailed: true });
    expect(html).not.toContain(copy.staff.refreshError);
  });
});
