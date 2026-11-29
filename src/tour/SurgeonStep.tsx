import { useEffect, useRef, useState } from "react";
import type { DemoStart, Language } from "../../shared/schema.ts";
import type { Stroke } from "../components/surgeon/Signing.tsx";
import { copy } from "../copy.ts";
import { SurgeonRecord } from "../pages/Summary.tsx";
import { VerifyRecord } from "../pages/Verify.tsx";
import { SCROLL_MS, TAP_MS, tourPause } from "./director.ts";
import { captionsMs, rameshClip } from "./plan.ts";
import { AUTOGRAPHS } from "./script.ts";
import { useStep, type StepProps } from "./step.ts";

const say = copy.tour.captions;
// How long each screen settles, each thing stays ringed, and each signature is left to be seen.
const MS = { settle: 400, point: 3200, sign: 2000, end: 1500 };

// Step 3 in ms: Ramesh's re-check clip sets the typing; each ringed thing and tap may scroll first.
export const surgeonMs = (
  language: Language,
  lengths: ReadonlyMap<string, number>,
) => {
  const tap = TAP_MS + SCROLL_MS;
  return (
    captionsMs([
      [say.record3, MS.settle + MS.point + SCROLL_MS + tap],
      [
        say.recheck,
        SCROLL_MS +
          2 * MS.settle +
          (lengths.get(rameshClip(language, "recheck")) ?? 0) +
          tap,
      ],
      [say.answered, tap],
      [say.sign, SCROLL_MS + 2 * MS.sign + tap],
      [say.closed, MS.point + SCROLL_MS],
      [say.verify, 0],
    ]) +
    tap +
    captionsMs([[say.tamper, MS.point + SCROLL_MS + tap + MS.end]])
  );
};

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
  const clip = useRef<HTMLAudioElement>(undefined);
  const token = demo.summaryToken;

  // Leaving the step (Skip, Back, a new language, the logo) stops Ramesh mid-sentence, as step 2 does.
  useEffect(
    () => () => {
      clip.current?.pause();
    },
    [],
  );

  // Ramesh says the point back in his own voice while the surgeon types it; without the clip the typing sets the pace.
  const playClip = async (src: string): Promise<number> => {
    const audio = new Audio(src);
    clip.current = audio;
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
  };

  useStep(step, async (d) => {
    await d.say(say.record3);
    const recheck = await d.element('[data-tour="recheck"]');
    await d.wait(MS.settle);
    await d.point(recheck.closest("section") ?? recheck, MS.point);
    await d.tap('[data-tour="recheck"]');

    await d.say(say.recheck);
    const box = await d.element<HTMLTextAreaElement>("[data-recheck] textarea");
    await d.scrollTo(box, "center");
    await d.wait(MS.settle);
    const reply = demo.replies[language].recheck.said;
    const ms = await playClip(
      ["/audio/ramesh", language, "recheck.mp3"].join("/"),
    );
    await d.type(box, reply, ms);
    await d.wait(MS.settle);
    await d.tap('[data-tour="recheck-done"]');
    await d.until(() => !document.querySelector("[data-recheck]"));

    await d.say(say.answered);
    await d.tap('[data-tour="answered"]');
    await d.until(() => !d.find('[data-tour="answered"]'));

    await d.say(say.sign);
    await d.scrollTo(await d.element("#close"), "start");
    setAutographs({ patient: AUTOGRAPHS.patient });
    await d.wait(MS.sign);
    setAutographs(AUTOGRAPHS);
    await d.wait(MS.sign);
    await d.tap('[data-tour="close"]');

    await d.say(say.closed);
    await d.point(await d.element('[data-tour="confirmation"]'), MS.point);

    await d.hold();
    setScreen("verify");
    window.scrollTo({ top: 0 });
    await d.say(say.verify);
    await d.element('[data-tour="tamper"]');
    await d.hold();
    await d.tap('[data-tour="tamper"]');
    await d.say(say.tamper);
    await d.point(await d.element('[data-changed="true"]'), MS.point);
    await d.tap('[data-tour="undo-tamper"]');
    await d.element('[data-tour="tamper"]');
    await d.wait(MS.end);
  });

  return screen === "record" ? (
    <SurgeonRecord token={token} tour={{ autographs }} />
  ) : (
    <VerifyRecord token={token} />
  );
}
