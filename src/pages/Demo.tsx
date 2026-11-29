import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import type { DemoStart, Language } from "../../shared/schema.ts";
import { RefusedError, startDemo } from "../api.ts";
import { Icon, type IconName } from "../components/Icon.tsx";
import { card, focus, pill } from "../components/styles.ts";
import { copy } from "../copy.ts";
import { InTour } from "../tour/context.ts";
import { tourPause, type Ring } from "../tour/director.ts";
import { HospitalStep, hospitalMs, Waiting } from "../tour/HospitalStep.tsx";
import { PatientStep, patientMs } from "../tour/PatientStep.tsx";
import { clipLengths, tourClips } from "../tour/plan.ts";
import { talkThrough } from "../tour/script.ts";
import { SurgeonStep, surgeonMs } from "../tour/SurgeonStep.tsx";
import { LANGUAGE_NAMES } from "./staff/ProceduresParts.tsx";

const text = copy.tour;
const STEPS = [0, 1, 2] as const;
type Step = (typeof STEPS)[number];

type View =
  | { kind: "begin" }
  | { kind: "step"; step: Step; run: number }
  | { kind: "end" };

// Ramesh's session moves on with the tour: made in step 1, talked through in step 2, closed in step 3. A run of a
// step claims it, so a step played again never reuses a conversation that already started.
type Session = {
  demo: DemoStart;
  language: Language;
  stage: "made" | "talked" | "closed";
  claimedBy?: number;
};

const LANGUAGES: { id: Language; label: string; short: string }[] = [
  { id: "hi", label: "हिंदी", short: "हि" },
  { id: "te", label: "తెలుగు", short: "తె" },
  { id: "en", label: "English", short: "En" },
];

const COUNT_MS = 250;

// Each step's length in ms for a language, from its script and the length of every clip it plays.
function usePlan(language: Language): number[] | undefined {
  const [plan, setPlan] = useState<{ language: Language; ms: number[] }>();
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const lengths = await clipLengths(tourClips(language), controller.signal);
      if (controller.signal.aborted) return;
      setPlan({
        language,
        ms: [
          hospitalMs(),
          patientMs(language, lengths),
          surgeonMs(language, lengths),
        ],
      });
    };
    void load();
    return () => controller.abort();
  }, [language]);
  return plan?.language === language ? plan.ms : undefined;
}

// A double click is two clicks; only the first changes the step (detail counts the clicks, MDN UIEvent.detail).
const once = (act: () => void) => (event: MouseEvent) => {
  if (event.detail <= 1) act();
};
// Holding Enter on a button clicks it again with every key repeat; only the first press counts.
const noRepeat = (event: KeyboardEvent) => {
  if (event.repeat) event.preventDefault();
};

// Audio needs a tap first (developer.mozilla.org/en-US/docs/Web/API/UserActivation): from the landing page's button
// the tour starts at once; a typed address gets a Play button first.
const tapped = () => navigator.userActivation?.hasBeenActive === true;

function fits(
  session: Session | undefined,
  step: Step,
  run: number,
  language: Language,
): session is Session {
  return (
    session?.language === language &&
    session.stage === (step === 1 ? "made" : "talked") &&
    (session.claimedBy === undefined || session.claimedBy === run)
  );
}

export function Demo() {
  const [view, setView] = useState<View>(() =>
    tapped() ? { kind: "step", step: 0, run: 1 } : { kind: "begin" },
  );
  const [language, setLanguage] = useState<Language>("hi");
  const [paused, setPaused] = useState(false);
  const [caption, setCaption] = useState("");
  const [ring, setRing] = useState<Ring | undefined>();
  const [failed, setFailed] = useState<string | undefined>();
  const [session, setSession] = useState<Session | undefined>();
  const runs = useRef(1);
  const plan = usePlan(language);

  useEffect(() => () => tourPause.leave(), []);

  const go = useCallback((next: View) => {
    tourPause.leave();
    setPaused(false);
    setFailed(undefined);
    setRing(undefined);
    setCaption("");
    window.scrollTo({ top: 0 });
    setView(
      next.kind === "step" ? { ...next, run: (runs.current += 1) } : next,
    );
  }, []);

  const onError = useCallback((error: unknown) => {
    console.error("The tour stopped", error);
    setFailed(error instanceof RefusedError ? error.message : text.error);
  }, []);

  const make = useCallback(async (chosen: Language) => {
    const demo = await startDemo(chosen);
    setSession({ demo, language: chosen, stage: "made" });
    return demo;
  }, []);

  const step = view.kind === "step" ? view.step : undefined;
  const run = view.kind === "step" ? view.run : 0;

  // Steps 2 and 3 need a session at the right point; one made for another language or used already is replaced.
  useEffect(() => {
    if (step === undefined || step === 0) return;
    if (fits(session, step, run, language)) {
      if (session.claimedBy === undefined)
        setSession({ ...session, claimedBy: run });
      return;
    }
    let current = true;
    const prepare = async () => {
      try {
        const demo = await startDemo(language);
        if (step === 2) await talkThrough(demo, language);
        if (current)
          setSession({
            demo,
            language,
            stage: step === 2 ? "talked" : "made",
            claimedBy: run,
          });
      } catch (error) {
        if (current) onError(error);
      }
    };
    void prepare();
    return () => {
      current = false;
    };
  }, [step, run, language, session, onError]);

  // A step that played to its end hands its session on; a skipped one does not, so the next step makes its own.
  const next = useCallback(
    (finished: boolean) => {
      if (finished && step !== undefined && step > 0)
        setSession(
          (current) =>
            current && {
              ...current,
              stage: step === 1 ? "talked" : "closed",
              claimedBy: undefined,
            },
        );
      go(
        step === undefined || step === 2
          ? { kind: "end" }
          : { kind: "step", step: (step + 1) as Step, run: 0 },
      );
    },
    [go, step],
  );
  const done = useCallback(() => next(true), [next]);

  const togglePause = () => {
    tourPause.set(!paused);
    setPaused(!paused);
  };

  const chooseLanguage = (chosen: Language) => {
    if (chosen === language) return;
    setLanguage(chosen);
    if (view.kind === "step") go(view);
  };

  const restart = () => go({ kind: "step", step: 0, run: 0 });
  const props = { run, caption: setCaption, ring: setRing, onError };
  const claimed =
    step !== undefined &&
    step > 0 &&
    fits(session, step, run, language) &&
    session.claimedBy === run
      ? session
      : undefined;

  let stage: ReactNode;
  if (view.kind === "begin")
    stage = <Begin language={language} onPlay={restart} />;
  else if (view.kind === "end")
    stage = <End language={language} onReplay={restart} />;
  else if (failed)
    stage = <Failed message={failed} onReplay={() => go(view)} />;
  else if (step === 0)
    stage = (
      <HospitalStep
        key={run}
        {...props}
        language={language}
        make={make}
        onDone={done}
      />
    );
  else if (!claimed) stage = <Waiting />;
  else if (step === 1)
    stage = (
      <PatientStep
        key={`${run}-${claimed.demo.id}`}
        {...props}
        demo={claimed.demo}
        onDone={done}
      />
    );
  else
    stage = (
      <SurgeonStep
        key={`${run}-${claimed.demo.id}`}
        {...props}
        demo={claimed.demo}
        language={language}
        onDone={done}
      />
    );

  const playing = view.kind === "step" && !failed;
  const controls = (compact: boolean) => (
    <Controls
      compact={compact}
      playing={playing}
      paused={paused}
      onPause={togglePause}
      onBack={() =>
        go({
          kind: "step",
          step: step === undefined || step === 0 ? 0 : ((step - 1) as Step),
          run: 0,
        })
      }
      onSkip={() => next(false)}
    />
  );
  return (
    <div className="min-h-dvh">
      <TourBar
        step={step}
        ended={view.kind === "end"}
        language={language}
        caption={view.kind === "step" ? caption : undefined}
        paused={paused}
        timeLeft={
          plan &&
          step !== undefined &&
          !failed && (
            <TimeLeft
              key={run}
              step={plan[step] ?? 0}
              after={plan.slice(step + 1).reduce((sum, ms) => sum + ms, 0)}
              paused={paused}
            />
          )
        }
        onLanguage={chooseLanguage}
        onStep={(chosen) => go({ kind: "step", step: chosen, run: 0 })}
        controls={view.kind === "step" ? controls : undefined}
      />
      <InTour.Provider value>
        {/* The screens are the real ones; while the tour drives them, no click, Tab or Enter may send the viewer off. */}
        <div inert={playing}>{stage}</div>
      </InTour.Provider>
      {ring && <RingOverlay ring={ring} />}
    </div>
  );
}

function TourBar({
  step,
  ended,
  language,
  caption,
  paused,
  timeLeft,
  onLanguage,
  onStep,
  controls,
}: {
  step: Step | undefined;
  ended: boolean;
  language: Language;
  caption: string | undefined;
  paused: boolean;
  timeLeft: ReactNode;
  onLanguage: (language: Language) => void;
  onStep: (step: Step) => void;
  controls: ((compact: boolean) => ReactNode) | undefined;
}) {
  return (
    <header
      data-tour-bar
      className="sticky top-0 z-40 border-b border-hairline bg-surface/95 backdrop-blur-[18px]"
    >
      <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-4 py-3 lg:gap-6 lg:px-16">
        <Link
          to="/"
          aria-label={copy.productName}
          className={`flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-3 rounded-xl ${focus}`}
        >
          <span
            aria-hidden="true"
            className="grid size-9 place-items-center rounded-[10px] bg-ink pt-0.5 font-semibold text-surface"
          >
            {copy.mark}
          </span>
          <span aria-hidden="true" className="hidden flex-col 2xl:flex">
            <span className="font-semibold">{copy.productName}</span>
            <span className="text-ink-2">{text.title}</span>
          </span>
        </Link>
        <Stepper step={step} ended={ended} onStep={onStep} />
        <div className="lg:hidden">{controls?.(true)}</div>
        <div className="hidden lg:block">{controls?.(false)}</div>
      </div>
      <div className="mx-auto flex max-w-[1440px] flex-col gap-1 px-4 pb-3 lg:flex-row lg:items-center lg:gap-4 lg:px-16 lg:pb-4">
        <div className="flex items-center justify-between gap-3 lg:contents">
          {caption !== undefined && step !== undefined && (
            <p
              className={`shrink-0 text-sm font-semibold lg:rounded-full lg:px-3 lg:py-1 lg:text-surface ${paused ? "text-ramesh lg:bg-ramesh" : "text-saathi lg:bg-saathi"}`}
            >
              {paused
                ? text.paused
                : text.stepLabel(step + 1, text.steps[step])}
            </p>
          )}
          {timeLeft}
          <div className="ml-auto lg:order-last">
            <LanguagePicker value={language} onChange={onLanguage} />
          </div>
        </div>
        {caption !== undefined && step !== undefined && (
          <p
            aria-live="polite"
            className="min-h-[72px] text-[17px] leading-6 font-medium text-balance lg:flex lg:min-h-14 lg:flex-1 lg:items-center lg:text-xl lg:leading-7"
          >
            {caption}
          </p>
        )}
      </div>
    </header>
  );
}

// The time left in the tour: this step's own length, less what has played of it (never below zero, so a slow network
// holds the count instead of running it out), plus the steps after it. A pause stops it.
function TimeLeft({
  step,
  after,
  paused,
}: {
  step: number;
  after: number;
  paused: boolean;
}) {
  const [spent, setSpent] = useState(0);
  useEffect(() => {
    if (paused) return;
    let last = performance.now();
    // The update runs later, at render, so it gets the elapsed time as a value, not the moving last.
    const count = () => {
      const now = performance.now();
      const elapsed = now - last;
      last = now;
      setSpent((ms) => ms + elapsed);
    };
    const timer = setInterval(count, COUNT_MS);
    return () => {
      clearInterval(timer);
      count();
    };
  }, [paused]);
  const seconds = Math.ceil((Math.max(0, step - spent) + after) / 1000);
  return (
    <p className="shrink-0 text-sm font-semibold text-ink-2 tabular-nums">
      {text.timeLeft(
        `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
      )}
    </p>
  );
}

function Stepper({
  step,
  ended,
  onStep,
}: {
  step: Step | undefined;
  ended: boolean;
  onStep: (step: Step) => void;
}) {
  return (
    <nav aria-label={text.title} className="min-w-0 flex-1">
      <ol className="flex items-center gap-1 lg:justify-center lg:gap-3">
        {STEPS.map((n) => {
          const done = ended || (step !== undefined && n < step);
          const now = step === n;
          return (
            <li key={n} className="flex min-w-0 items-center lg:gap-3">
              {n > 0 && (
                <span
                  aria-hidden="true"
                  className={`hidden h-px w-6 shrink-0 lg:block 2xl:w-10 ${done || now ? "bg-ink" : "bg-hairline"}`}
                />
              )}
              <button
                type="button"
                aria-current={now ? "step" : undefined}
                aria-label={text.stepLabel(n + 1, text.steps[n])}
                onClick={once(() => onStep(n))}
                onKeyDown={noRepeat}
                className={`flex min-w-0 cursor-pointer items-center gap-2 rounded-full p-1.5 lg:p-1 lg:pr-4 ${now ? "lg:bg-saathi-tint" : ""} ${focus}`}
              >
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-full text-[15px] font-semibold ${now ? "bg-saathi text-surface" : done ? "bg-ink text-surface" : "border-[1.5px] border-hairline bg-surface text-ink-3"}`}
                >
                  {n + 1}
                </span>
                <span className="hidden min-w-0 flex-col text-left lg:flex">
                  <span
                    className={`truncate leading-5 font-semibold ${now ? "text-saathi" : done ? "" : "text-ink-3"}`}
                  >
                    {text.steps[n]}
                  </span>
                  <span className="hidden text-sm leading-5 whitespace-nowrap text-ink-3 xl:block">
                    {text.stepLeads[n]}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function LanguagePicker({
  value,
  onChange,
}: {
  value: Language;
  onChange: (language: Language) => void;
}) {
  return (
    <fieldset className="flex shrink-0 rounded-full border border-hairline bg-canvas p-0.5 lg:p-1">
      <legend className="sr-only">{text.language}</legend>
      {LANGUAGES.map((option) => (
        <label
          key={option.id}
          lang={option.id}
          className={`grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-full px-2.5 text-[15px] font-semibold has-focus-visible:outline-2 has-focus-visible:outline-saathi lg:min-h-0 lg:px-3.5 lg:py-1 ${value === option.id ? "bg-ink text-surface" : "text-ink-2"}`}
        >
          <input
            type="radio"
            name="tour-language"
            value={option.id}
            checked={value === option.id}
            onChange={() => onChange(option.id)}
            className="sr-only"
          />
          <span aria-hidden="true" className="lg:hidden">
            {option.short}
          </span>
          <span className="sr-only lg:not-sr-only">{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

// On a phone the controls are icons in the top bar, so they never sit on top of the screen's own buttons.
function Control({
  icon,
  label,
  compact,
  primary,
  disabled,
  onClick,
}: {
  icon: IconName;
  label: string;
  compact: boolean;
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={once(onClick)}
      onKeyDown={noRepeat}
      aria-label={compact ? label : undefined}
      title={compact ? label : undefined}
      className={`flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap disabled:cursor-default disabled:opacity-50 ${compact ? "w-11" : "px-4"} ${primary ? "bg-ink text-surface" : "border border-hairline bg-surface text-ink"} ${focus}`}
    >
      <Icon name={icon} />
      {!compact && label}
    </button>
  );
}

function Controls({
  compact,
  playing,
  paused,
  onPause,
  onBack,
  onSkip,
}: {
  compact: boolean;
  playing: boolean;
  paused: boolean;
  onPause: () => void;
  onBack: () => void;
  onSkip: () => void;
}) {
  return (
    <div className="flex items-center gap-1 lg:gap-2">
      <Control
        compact={compact}
        icon="back"
        label={text.back}
        disabled={!playing}
        onClick={onBack}
      />
      <Control
        compact={compact}
        icon={paused ? "play" : "pause"}
        label={paused ? text.play : text.pause}
        primary
        disabled={!playing}
        onClick={onPause}
      />
      <Control
        compact={compact}
        icon="skip"
        label={text.skip}
        disabled={!playing}
        onClick={onSkip}
      />
    </div>
  );
}

// Follows the element as the page scrolls, so the ring stays on what the caption is about.
function RingOverlay({ ring }: { ring: Ring }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const follow = () => {
      const rect = ring.element.getBoundingClientRect();
      const element = box.current;
      if (element) {
        element.style.transform = `translate(${rect.left - 6}px, ${rect.top - 6}px)`;
        element.style.width = `${rect.width + 12}px`;
        element.style.height = `${rect.height + 12}px`;
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [ring]);
  return (
    <div
      ref={box}
      aria-hidden="true"
      className={`pointer-events-none fixed top-0 left-0 z-50 rounded-[22px] border-[3px] ${ring.kind === "tap" ? "border-ramesh bg-ramesh/8 motion-safe:animate-pulse" : "border-saathi shadow-[0_0_0_6px_rgb(46_58_140_/_0.12)]"}`}
    />
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex max-w-[1440px] justify-center px-4 py-8 lg:px-16 lg:py-16">
      <section
        className={`${card} w-full max-w-4xl gap-6 p-6 lg:gap-8 lg:p-12`}
      >
        {children}
      </section>
    </main>
  );
}

function StepList({ lines }: { lines: readonly string[] }) {
  return (
    <ol className="grid gap-3 lg:grid-cols-3 lg:gap-4">
      {lines.map((line, n) => (
        <li
          key={line}
          className="flex flex-col gap-2 rounded-2xl bg-canvas p-4 lg:p-5"
        >
          <span className="flex items-center gap-2.5 font-semibold">
            <span className="grid size-7 place-items-center rounded-full bg-ink text-sm text-surface">
              {n + 1}
            </span>
            {text.steps[n]}
          </span>
          <span className="text-ink-2">{line}</span>
        </li>
      ))}
    </ol>
  );
}

// The language picker sits in the bar; on the first and last panels it sets the language the next play uses.
function Begin({
  language,
  onPlay,
}: {
  language: Language;
  onPlay: () => void;
}) {
  return (
    <Panel>
      <div className="flex flex-col gap-3">
        <h1 className="text-title font-semibold lg:text-[40px] lg:leading-[48px]">
          {text.beginTitle}
        </h1>
        <p className="text-body text-ink-2">{text.beginLead}</p>
      </div>
      <StepList lines={text.stepLeads} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <button
          type="button"
          onClick={onPlay}
          className={`${pill.primary} font-semibold`}
        >
          <Icon name="play" />
          {text.begin(LANGUAGE_NAMES[language].en)}
        </button>
        <Link to="/" className={`${pill.secondary} font-medium`}>
          {text.endHome}
        </Link>
      </div>
      <p className="border-t border-hairline pt-4 text-ink-2">
        {copy.notConsent}
      </p>
    </Panel>
  );
}

function End({
  language,
  onReplay,
}: {
  language: Language;
  onReplay: () => void;
}) {
  return (
    <Panel>
      <div className="flex flex-col gap-3">
        <h1 className="text-title font-semibold lg:text-[40px] lg:leading-[48px]">
          {text.endTitle}
        </h1>
        <p className="text-body text-ink-2">{text.endLead}</p>
      </div>
      <StepList lines={text.endSteps} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <button
          type="button"
          onClick={onReplay}
          className={`${pill.primary} font-semibold`}
        >
          <Icon name="repeat" />
          {text.endReplay(LANGUAGE_NAMES[language].en)}
        </button>
        <Link to="/staff/sign-in" className={`${pill.secondary} font-medium`}>
          {text.endStaff}
        </Link>
        <Link to="/" className={`${pill.secondary} font-medium`}>
          {text.endHome}
        </Link>
      </div>
      <p className="text-pretty text-ink-2">{text.endStaffNote}</p>
      <p className="border-t border-hairline pt-4 text-ink-2">
        {copy.notConsent}
      </p>
    </Panel>
  );
}

function Failed({
  message,
  onReplay,
}: {
  message: string;
  onReplay: () => void;
}) {
  return (
    <Panel>
      <p role="alert" className="text-body">
        {message}
      </p>
      <button
        type="button"
        onClick={onReplay}
        className={`${pill.primary} self-start font-semibold`}
      >
        <Icon name="repeat" />
        {text.replay}
      </button>
    </Panel>
  );
}
