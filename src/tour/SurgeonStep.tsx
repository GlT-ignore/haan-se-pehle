import { useState } from "react";
import type { DemoStart, Language } from "../../shared/schema.ts";
import type { Stroke } from "../components/surgeon/Signing.tsx";
import { copy } from "../copy.ts";
import { SurgeonRecord } from "../pages/Summary.tsx";
import { VerifyRecord } from "../pages/Verify.tsx";
import { tourPause } from "./director.ts";
import { AUTOGRAPHS } from "./script.ts";
import { useStep, type StepProps } from "./step.ts";

const say = copy.tour.captions;

// Ramesh says the point back in his own voice while the surgeon types it; without the clip the typing sets the pace.
async function playClip(src: string): Promise<number> {
  const audio = new Audio(src);
  const untrack = tourPause.track(audio);
  audio.onended = untrack;
  try {
    await audio.play();
    return Number.isFinite(audio.duration) ? audio.duration * 1000 : 3500;
  } catch (error) {
    console.error("Ramesh's clip did not play", error);
    untrack();
    return 3500;
  }
}

// Step 3: the real surgeon record and Verify for the conversation Ramesh just had.
export function SurgeonStep({
  demo,
  language,
  ...step
}: StepProps & { demo: DemoStart; language: Language }) {
  const [screen, setScreen] = useState<"record" | "verify">("record");
  const [autographs, setAutographs] = useState<{
    patient?: Stroke[];
    surgeon?: Stroke[];
  }>({});
  const token = demo.summaryToken;

  useStep(step, async (d) => {
    step.caption(say.record3);
    const recheck = await d.element('[data-tour="recheck"]');
    await d.wait(2400);
    await d.point(recheck.closest("section") ?? recheck, 4200);
    await d.tap('[data-tour="recheck"]');

    step.caption(say.recheck);
    const box = await d.element<HTMLTextAreaElement>("[data-recheck] textarea");
    await d.scrollTo(box, "center");
    await d.wait(1500);
    const reply = demo.replies[language].recheck.said;
    const ms = await playClip(
      ["/audio/ramesh", language, "recheck.mp3"].join("/"),
    );
    await d.type(box, reply, ms);
    await d.wait(600);
    await d.tap('[data-tour="recheck-done"]');
    await d.until(() => !document.querySelector("[data-recheck]"));
    await d.wait(1200);

    step.caption(say.answered);
    await d.tap('[data-tour="answered"]');
    await d.until(() => !d.find('[data-tour="answered"]'));
    await d.wait(1500);

    step.caption(say.sign);
    await d.scrollTo(await d.element("#close"), "start");
    setAutographs({ patient: AUTOGRAPHS.patient });
    await d.wait(2600);
    setAutographs(AUTOGRAPHS);
    await d.wait(2600);
    await d.tap('[data-tour="close"]');

    step.caption(say.closed);
    await d.point(await d.element('[data-tour="confirmation"]'), 4500);

    setScreen("verify");
    window.scrollTo({ top: 0 });
    step.caption(say.verify);
    await d.element('[data-tour="tamper"]');
    await d.wait(3800);
    await d.tap('[data-tour="tamper"]');
    step.caption(say.tamper);
    await d.point(await d.element('[data-changed="true"]'), 4500);
    await d.tap('[data-tour="undo-tamper"]');
    step.caption(say.undo);
    await d.element('[data-tour="tamper"]');
    await d.wait(3200);
  });

  return screen === "record" ? (
    <SurgeonRecord token={token} tour={{ autographs }} />
  ) : (
    <VerifyRecord token={token} />
  );
}
