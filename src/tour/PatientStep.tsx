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
    step.caption(say.start);
    await d.element('[data-tour="start"]');
    await d.wait(1600);
    await d.tap('[data-tour="start"]');

    await d.until(() => stage() === "record");
    step.caption(say.record);
    await toSpeaker(d);
    await d.until(() => stage() === "about");
    step.caption(say.about);
    await toSpeaker(d);
    await d.element('[data-tour="next-part"]');
    await d.wait(500);
    await d.tap('[data-tour="next-part"]');

    await d.until(() => stage() === "risks");
    await toSpeaker(d);
    await d.until(() => speaker() === "again");
    step.caption(say.risks);
    await d.element('[data-tour="questions"]');
    step.caption(say.question);
    await d.element('[data-tour="next-part"]');
    step.caption(say.discuss);
    await d.wait(2200);
    await d.tap('[data-tour="next-part"]');

    await d.until(() => stage() === "recovery");
    await toSpeaker(d);
    await d.element('[data-tour="not-what-i-said"][data-misheard]');
    step.caption(say.recovery);
    await d.wait(900);
    await d.tap('[data-tour="not-what-i-said"]');
    await toSpeaker(d);

    await d.until(() => stage() === "final");
    await d.wait(700);
    await d.tap('[data-tour="finish"]');
    await d.until(() => stage() === "end");
    step.caption(say.end);
    await d.wait(1800);
    await d.scrollTo(await d.element('[data-tour="end-questions"]'), "center");
    await d.wait(3200);
  });

  return <PatientSession token={demo.patientToken} demo={demo} />;
}
