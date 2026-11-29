import type { DemoStart, Language } from "../../shared/schema.ts";
import { copy } from "../copy.ts";
import { PatientSession } from "../pages/Patient.tsx";
import { replyMs } from "../useScriptedListener.ts";
import {
  BREATH_MS,
  readingMs,
  SCROLL_MS,
  TAP_MS,
  type Director,
} from "./director.ts";
import { conversation, LAG_MS, rameshClip, saathiClip } from "./plan.ts";
import { useStep, type StepProps } from "./step.ts";

const say = copy.tour.captions;
// How long the tour lets a finished part, the mishearing and the end card sit before it taps on.
const SETTLE_MS = { about: 500, risks: 800, misheard: 1200, end: 1800 };

// Step 2 in ms: the conversation with its pauses, plus the tour's own taps, each with its scroll.
export function patientMs(
  language: Language,
  lengths: ReadonlyMap<string, number>,
): number {
  const tap = TAP_MS + SCROLL_MS;
  const steps = conversation(language).map((said) => {
    if (said.who === "saathi")
      return (
        LAG_MS +
        (lengths.get(saathiClip(language, said.audio)) ?? 0) +
        BREATH_MS
      );
    if (said.who === "ramesh")
      return (
        LAG_MS +
        replyMs(
          said.text,
          said.clip === undefined
            ? undefined
            : lengths.get(rameshClip(language, said.clip)),
        )
      );
    const settle = SETTLE_MS[said.after as keyof typeof SETTLE_MS];
    return settle === undefined ? 0 : settle + tap;
  });
  return (
    readingMs(say.start) +
    tap +
    steps.reduce((sum, ms) => sum + ms, 0) +
    Math.max(readingMs(say.end), SETTLE_MS.end + SCROLL_MS)
  );
}

const stage = () =>
  document.querySelector("[data-tour-stage]")?.getAttribute("data-tour-stage");
const speaker = () =>
  document
    .querySelector("[data-tour-speaker]")
    ?.getAttribute("data-tour-speaker");

// On a phone the speaker card sits under the part's points, so the tour brings it into view as each part starts.
const toSpeaker = async (d: Director) => {
  if (window.innerWidth >= 1024) return;
  const card = await d.element("[data-tour-speaker]");
  await d.scrollTo(card, "start");
};

// Step 2: the real patient screen with Ramesh's scripted, voiced replies. The tour taps what Ramesh would tap.
export function PatientStep({
  demo,
  ...step
}: StepProps & { demo: DemoStart }) {
  useStep(step, async (d) => {
    await d.say(say.start);
    await d.element('[data-tour="start"]');
    await d.hold();
    await d.tap('[data-tour="start"]');

    await d.until(() => stage() === "record");
    await d.say(say.record);
    await toSpeaker(d);
    await d.until(() => stage() === "about");
    await d.say(say.about);
    await toSpeaker(d);
    await d.element('[data-tour="next-part"]');
    await d.wait(SETTLE_MS.about);
    await d.tap('[data-tour="next-part"]');

    await d.until(() => stage() === "risks");
    await toSpeaker(d);
    await d.until(() => speaker() === "again");
    await d.say(say.risks);
    await d.element('[data-tour="questions"]');
    await d.say(say.question);
    await d.element('[data-tour="next-part"]');
    await d.say(say.discuss);
    await d.wait(SETTLE_MS.risks);
    await d.tap('[data-tour="next-part"]');

    // The caption comes with Ramesh's misheard words, which stay on screen a moment before he takes them back.
    await d.until(() => stage() === "recovery");
    await toSpeaker(d);
    await d.until(() => speaker() === "listening");
    await d.say(say.recovery);
    await d.element('[data-tour="not-what-i-said"][data-misheard]');
    await d.wait(SETTLE_MS.misheard);
    await d.tap('[data-tour="not-what-i-said"]');
    await toSpeaker(d);

    // Ramesh answers the last question himself, so Finish is never tapped over Saathi.
    await d.until(() => stage() === "end");
    await d.say(say.end);
    await d.wait(SETTLE_MS.end);
    await d.scrollTo(await d.element('[data-tour="end-questions"]'), "center");
  });

  return <PatientSession token={demo.patientToken} demo={demo} />;
}
