import { useEffect, useRef, useState } from "react";
import type {
  CounselorSession,
  DemoStart,
  Language,
  Review,
  StaffMe,
  TourHospital,
} from "../../shared/schema.ts";
import { getTourDesk, getTourHospital, getTourReview } from "../api.ts";
import { copy } from "../copy.ts";
import { CounselorNew } from "../pages/staff/CounselorNew.tsx";
import { CounselorSessionView } from "../pages/staff/CounselorSession.tsx";
import { ProceduresList } from "../pages/staff/ProceduresList.tsx";
import { ProceduresReview } from "../pages/staff/ProceduresReview.tsx";
import { SCROLL_MS, TAP_MS, type Director } from "./director.ts";
import { captionsMs } from "./plan.ts";
import { useStep, type StepProps } from "./step.ts";

const say = copy.tour.captions;
// How long each screen settles, each thing stays ringed, and each desk field takes to type.
const MS = { settle: 500, point: 3200, line: 5000, typing: 900 };

// Step 1 in ms, with a scroll to each thing it rings, types into or taps.
export const hospitalMs = () =>
  captionsMs([
    [say.operations, MS.settle + 2 * MS.point + 2 * SCROLL_MS],
    [say.review, MS.settle + MS.line + SCROLL_MS],
    [say.desk, MS.settle + 3 * MS.typing + 2 * TAP_MS + 5 * SCROLL_MS],
    [say.session, MS.settle + 2 * MS.point + 2 * SCROLL_MS],
  ]);

type Screen = "operations" | "review" | "desk" | "session";

// The review is shown in the tour's language; an English tour shows the Hindi one, where a back-translation means
// something.
const reviewLanguage = (language: Language): Language =>
  language === "en" ? "hi" : language;

// Step 1: the real Operations, review, counselor form and session screens, driven with the seeded data.
export function HospitalStep({
  language,
  make,
  ...step
}: StepProps & {
  language: Language;
  make: (language: Language) => Promise<DemoStart>;
}) {
  const [screen, setScreen] = useState<Screen>("operations");
  const [hospital, setHospital] = useState<TourHospital | undefined>();
  const [review, setReview] = useState<Review | undefined>();
  const [desk, setDesk] = useState<
    { detail: CounselorSession; otp: string } | undefined
  >();
  const loaded = useRef({ hospital, review, desk });
  loaded.current = { hospital, review, desk };

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const [shown, lines] = await Promise.all([
          getTourHospital(controller.signal),
          getTourReview(reviewLanguage(language), controller.signal),
        ]);
        setHospital(shown);
        setReview(lines);
      } catch (error) {
        if (!controller.signal.aborted) step.onError(error);
      }
    };
    void load();
    return () => controller.abort();
  }, [language, step.onError]);

  const show = (next: Screen) => {
    setScreen(next);
    window.scrollTo({ top: 0 });
  };

  const create = async (chosen: Language) => {
    try {
      const demo = await make(chosen);
      const detail = await getTourDesk(
        demo.summaryToken,
        AbortSignal.timeout(15_000),
      );
      setDesk({ detail, otp: demo.otp });
      show("session");
    } catch (error) {
      step.onError(error);
    }
  };

  // Nothing plays in this step, so each screen stays as long as its caption takes to read, or what it rings.
  useStep(step, async (d: Director) => {
    await d.until(() => loaded.current.hospital && loaded.current.review);
    await d.say(say.operations);
    await d.wait(MS.settle);
    await d.point(await d.element('[data-tour="operation-live"]'), MS.point);
    await d.point(await d.element('[data-tour="operation-review"]'), MS.point);

    await d.hold();
    show("review");
    await d.say(say.review);
    await d.wait(MS.settle);
    await d.point(await d.element('[data-line-key="risks.risks-l2"]'), MS.line);

    await d.hold();
    show("desk");
    await d.say(say.desk);
    await d.wait(MS.settle);
    const field = async (selector: string, text: string) => {
      const element = await d.element<HTMLInputElement>(selector);
      await d.scrollTo(element, "center");
      await d.type(element, text, MS.typing);
    };
    await field("#patient-name", "Ramesh Kumar");
    await field("#phone", "90000 12345");
    await field("#mrn", "CH-2026-0412");
    await d.tap(`label:has(> input[name="language"][value="${language}"])`);
    await d.tap('[data-tour="create"]');

    await d.until(() => loaded.current.desk);
    await d.say(say.session);
    await d.wait(MS.settle);
    await d.point(await d.element('[data-tour="code"]'), MS.point);
    await d.point(await d.element('[data-tour="whatsapp"]'), MS.point);
  });

  if (!hospital || !review) return <Waiting />;
  if (screen === "operations")
    return <ProceduresList me={sunita(hospital)} given={hospital.operations} />;
  if (screen === "review")
    return (
      <ProceduresReview
        me={sunita(hospital)}
        given={{ review, language: reviewLanguage(language) }}
      />
    );
  if (screen === "desk" || !desk)
    return (
      <CounselorNew
        me={sunita(hospital)}
        tour={{
          surgeons: hospital.surgeons,
          procedures: hospital.live,
          create,
        }}
      />
    );
  return (
    <CounselorSessionView
      me={sunita(hospital)}
      detail={desk.detail}
      otp={desk.otp}
    />
  );
}

// Sunita as the staff screens show her; the tour signs nobody in.
function sunita(hospital: TourHospital): StaffMe {
  return {
    id: 1,
    name: "Sunita R.",
    role: "counselor",
    title: "Counselor",
    chip: "Sunita · Counselor",
    hospital: hospital.hospital,
  };
}

export function Waiting() {
  return (
    <p role="status" className="p-8 text-center text-body text-ink-2">
      {copy.tour.starting}
    </p>
  );
}
