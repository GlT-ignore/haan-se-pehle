import type { DemoStart } from "../../shared/schema.ts";
import { copy } from "../copy.ts";
import { PatientSession } from "../pages/Patient.tsx";
import type { Director } from "./director.ts";
import { useStep, type StepProps } from "./step.ts";

const say = copy.tour.captions;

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
    await d.wait(500);
    await d.tap('[data-tour="next-part"]');

    await d.until(() => stage() === "risks");
    await toSpeaker(d);
    await d.until(() => speaker() === "again");
    await d.say(say.risks);
    await d.element('[data-tour="questions"]');
    await d.say(say.question);
    await d.element('[data-tour="next-part"]');
    await d.say(say.discuss);
    await d.wait(800);
    await d.tap('[data-tour="next-part"]');

    // The caption comes with Ramesh's misheard words, which stay on screen a moment before he takes them back.
    await d.until(() => stage() === "recovery");
    await toSpeaker(d);
    await d.until(() => speaker() === "listening");
    await d.say(say.recovery);
    await d.element('[data-tour="not-what-i-said"][data-misheard]');
    await d.wait(1200);
    await d.tap('[data-tour="not-what-i-said"]');
    await toSpeaker(d);

    await d.until(() => stage() === "final");
    await d.wait(700);
    await d.tap('[data-tour="finish"]');
    await d.until(() => stage() === "end");
    await d.say(say.end);
    await d.wait(1800);
    await d.scrollTo(await d.element('[data-tour="end-questions"]'), "center");
  });

  return <PatientSession token={demo.patientToken} demo={demo} />;
}
