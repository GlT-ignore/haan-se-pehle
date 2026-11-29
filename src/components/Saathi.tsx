import type { ReactNode } from "react";
import { forVoice, type Language, type Voice } from "../../shared/schema.ts";
import { copy, pair, type Tri } from "../copy.ts";
import { PairText } from "./PairText.tsx";

const text = copy.patient;

// Bar heights from the Figma "wave" frames, so the meter keeps the designed outline.
const LAPTOP_BARS = [
  8, 13, 17, 15, 8, 16, 18, 11, 12, 13, 12, 27, 35, 28, 9, 27, 36, 28, 12, 15,
  12, 18, 30, 27, 10, 29, 41, 37, 19, 14, 20, 13, 13, 18, 10, 18, 27, 26, 16,
  11, 16, 14, 9, 8,
];
const PHONE_BARS = [
  6, 10, 13, 12, 6, 12, 13, 9, 9, 10, 9, 20, 26, 21, 7, 21, 27, 21, 9, 11, 9,
  14, 23, 21, 8, 22, 32, 29, 15, 11, 16, 11, 11, 14, 8, 15, 23, 22, 14, 9, 14,
  13, 8, 7, 7, 6,
];

export const SpeakerState = {
  ready: "ready",
  speaking: "speaking",
  error: "error",
  listening: "listening",
  typing: "typing",
  checking: "checking",
  again: "again",
} as const;
export type SpeakerState = (typeof SpeakerState)[keyof typeof SpeakerState];

const STATE_TEXT: Record<SpeakerState, Tri & { hiMale?: string }> = {
  ready: text.ready,
  speaking: text.speaking,
  error: text.voiceMissing,
  listening: text.listening,
  typing: text.typing,
  checking: text.checking,
  again: text.explainingAgain,
};

const patientTurn = (state: SpeakerState) =>
  state === SpeakerState.listening || state === SpeakerState.typing;

const MOVING = new Set<SpeakerState>([
  SpeakerState.speaking,
  SpeakerState.listening,
  SpeakerState.again,
]);

// The meter is drawn, not measured: routing the clip through Web Audio to measure it can mute it on an iPhone in silent mode.
function Meter({
  bars,
  className,
  patient,
}: {
  bars: number[];
  className: string;
  patient: boolean;
}) {
  return (
    <span aria-hidden="true" className={className}>
      {bars.map((height, index) => (
        <span
          key={index}
          className={`w-[3px] shrink-0 animate-meter rounded-full motion-reduce:animate-none ${patient ? "bg-ramesh" : "bg-saathi"}`}
          style={{ height, animationDelay: `${(index % 7) * -0.16}s` }}
        />
      ))}
    </span>
  );
}

function Avatar({
  language,
  welcome,
  patient = false,
  name,
}: {
  language: Language;
  welcome: boolean;
  patient?: boolean;
  name?: string;
}) {
  const initial = (
    <span className="pt-0.5 font-semibold text-surface">
      {patient && name
        ? name.slice(0, 1)
        : (patient ? text.youInitial : text.initial)[language]}
    </span>
  );
  if (welcome)
    return (
      <span
        aria-hidden="true"
        className="grid size-12 shrink-0 place-items-center rounded-full border-4 border-surface bg-saathi lg:size-15 lg:text-lg"
      >
        {initial}
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className={`grid size-[54px] shrink-0 place-items-center rounded-full border-3 lg:size-[62px] ${patient ? "border-ramesh/28" : "border-saathi/28"}`}
    >
      <span
        className={`grid size-10 place-items-center rounded-full lg:size-12 ${patient ? "bg-ramesh" : "bg-saathi"}`}
      >
        {initial}
      </span>
    </span>
  );
}

function Who({ language, split }: { language: Language; split: boolean }) {
  return (
    <span className="min-w-0">
      <span className="block font-semibold text-saathi">
        {pair(text.saathi, language)}
      </span>
      {split && language !== "en" && (
        <span className="block text-ink-2 lg:hidden">
          {text.role[language]}
          <br />
          {text.role.en}
        </span>
      )}
      <span
        className={`text-ink-2 ${split && language !== "en" ? "hidden lg:block" : "block"}`}
      >
        <PairText text={text.role} language={language} />
      </span>
    </span>
  );
}

// The state word already says Saathi is listening, so under the name only a reason to type is shown.
function YouListening({
  language,
  note,
  name,
}: {
  language: Language;
  note: Tri | undefined;
  name: string | undefined;
}) {
  return (
    <span className="min-w-0">
      <span className="block font-semibold text-ramesh">
        {name ?? pair(text.you, language)}
      </span>
      {note && <span className="block text-ink-2">{pair(note, language)}</span>}
    </span>
  );
}

function StateWord({
  language,
  voice,
  state,
}: {
  language: Language;
  voice: Voice;
  state: SpeakerState;
}) {
  return (
    <p
      role="status"
      className={`font-semibold ${patientTurn(state) ? "text-ramesh" : "text-saathi"}`}
    >
      <PairText text={forVoice(STATE_TEXT[state], voice)} language={language} />
    </p>
  );
}

export function WelcomeBand({ language }: { language: Language }) {
  return (
    <div className="flex h-25 items-center gap-3 bg-saathi-tint px-4 lg:gap-4 lg:pr-7 lg:pl-6">
      <Avatar language={language} welcome />
      <div className="flex-1">
        <Who language={language} split={false} />
      </div>
      <p className="hidden font-semibold text-saathi lg:block">
        {pair(text.ready, language)}
      </p>
    </div>
  );
}

export function SpeakerCard({
  language,
  voice,
  state,
  note,
  patientName,
  children,
}: {
  language: Language;
  voice: Voice;
  state: SpeakerState;
  note?: Tri;
  // The demo tour names Ramesh; a real patient sees "You".
  patientName?: string;
  children: ReactNode;
}) {
  const patient = patientTurn(state);
  return (
    <section
      data-tour-speaker={state}
      className="rounded-[28px] bg-bezel p-1.5 shadow-speaker lg:rounded-[30px]"
    >
      <div className="overflow-hidden rounded-3xl bg-surface">
        <div
          className={`flex min-h-36 flex-col justify-center gap-3 bg-linear-to-r py-3.5 pr-4 pl-3.5 lg:min-h-[98px] lg:flex-row lg:items-center lg:gap-5 lg:py-[18px] lg:pr-7 lg:pl-5 ${patient ? "from-ramesh-deep to-ramesh-pale" : "from-saathi-deep to-saathi-pale"}`}
        >
          <div className="flex items-center gap-3 lg:contents">
            <Avatar
              language={language}
              welcome={false}
              patient={patient}
              name={patientName}
            />
            {patient ? (
              <YouListening
                language={language}
                note={note}
                name={patientName}
              />
            ) : (
              <Who language={language} split />
            )}
          </div>
          {MOVING.has(state) ? (
            <>
              <Meter
                bars={PHONE_BARS}
                patient={patient}
                className="flex h-8 items-center justify-center gap-[3.4px] overflow-hidden lg:hidden"
              />
              <Meter
                bars={LAPTOP_BARS}
                patient={patient}
                className="hidden h-[41px] min-w-0 flex-1 items-center justify-center gap-1 overflow-hidden lg:flex"
              />
            </>
          ) : (
            <span className="hidden flex-1 lg:block" />
          )}
          <div className="hidden shrink-0 whitespace-nowrap lg:block">
            <StateWord language={language} voice={voice} state={state} />
          </div>
        </div>
        {children}
      </div>
    </section>
  );
}

export function SpokenLine({
  language,
  voice,
  line,
  words,
  gloss,
  state,
  art,
}: {
  language: Language;
  voice: Voice;
  line: Tri;
  words?: string;
  // English under the patient's words, only where it is known (the demo tour's script).
  gloss?: string;
  state: SpeakerState;
  art: string | undefined;
}) {
  const tile = art !== undefined && (
    <span className="grid size-14 shrink-0 place-items-center rounded-2xl border border-hairline bg-linear-to-r from-saathi-pale to-saathi-deep lg:size-30 lg:rounded-[28px]">
      <img src={art} alt="" className="size-[42px] lg:size-[90px]" />
    </span>
  );
  return (
    <div className="flex items-center gap-8 px-[18px] pt-4 pb-[18px] lg:pt-12 lg:pr-8 lg:pb-[52px] lg:pl-10">
      <div className="flex min-w-0 flex-1 flex-col gap-2 lg:gap-3">
        <div className="flex min-h-14 items-center justify-between gap-3 lg:hidden">
          <StateWord language={language} voice={voice} state={state} />
          {tile}
        </div>
        {words !== undefined ? (
          <p
            lang={language}
            className="text-spoken-sm font-medium text-pretty break-words lg:text-spoken"
          >
            {words}
          </p>
        ) : (
          <p
            lang={language}
            className="text-spoken-sm font-medium text-pretty break-words lg:text-spoken"
          >
            {line[language]}
          </p>
        )}
        {gloss !== undefined && language !== "en" && (
          <p
            lang="en"
            className="text-xl leading-7 break-words text-ink-2 lg:text-spoken-en"
          >
            {gloss}
          </p>
        )}
        {words === undefined && language !== "en" && (
          <p
            lang="en"
            className="text-xl leading-7 break-words text-ink-2 lg:text-spoken-en"
          >
            {line.en}
          </p>
        )}
      </div>
      <span className="hidden lg:contents">{tile}</span>
    </div>
  );
}
