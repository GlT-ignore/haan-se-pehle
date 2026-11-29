import type { ReactNode } from "react";
import { forVoice, type Language, type Voice } from "../../shared/schema.ts";
import { copy, pair, type Tri } from "../copy.ts";
import { card } from "./styles.ts";

const text = copy.patient;

export const TopicState = {
  coming: "coming",
  now: "now",
  explained: "explained",
  covered: "covered",
  again: "again",
  discuss: "discuss",
} as const;
export type TopicState = (typeof TopicState)[keyof typeof TopicState];

export type Topic = {
  id: string;
  label: Tri;
  art: string | undefined;
  state: TopicState;
};

const STATE_COLOR = {
  coming: "text-ink-3",
  now: "text-saathi",
  explained: "text-ink-3",
  covered: "text-ink",
  again: "text-saathi",
  discuss: "text-ink",
};

const ROW_STYLE: Partial<Record<TopicState, string>> = {
  now: "bg-saathi-tint",
  again: "bg-surface ring-[1.5px] ring-saathi ring-inset",
};

const active = (state: TopicState) =>
  state === TopicState.now || state === TopicState.again;

function Marker({ state, size }: { state: TopicState; size: string }) {
  if (state === TopicState.covered)
    return <span className={`${size} rounded-full bg-ink`} />;
  if (state === TopicState.discuss)
    return <span className={`${size} rounded-full border-2 border-ink`} />;
  if (active(state))
    return (
      <span
        className={`${size} grid place-items-center rounded-full border-2 border-saathi`}
      >
        <span className="size-1/2 rounded-full bg-saathi" />
      </span>
    );
  return (
    <span
      className={`size-2 rounded-full ${state === TopicState.explained ? "bg-ink-2" : "bg-ink-3/60"}`}
    />
  );
}

export function SideCard({
  title,
  language,
  children,
}: {
  title: Tri;
  language: Language;
  children: ReactNode;
}) {
  return (
    <section className={`${card} gap-2 p-6`}>
      <h2 className="flex flex-wrap gap-x-2">
        <span className="font-semibold">{title[language]}</span>
        {language !== "en" && <span className="text-ink-3">{title.en}</span>}
      </h2>
      {children}
    </section>
  );
}

export function TopicCard({
  title,
  language,
  voice,
  topics,
}: {
  title: Tri;
  language: Language;
  voice: Voice;
  topics: Topic[];
}) {
  const anyArt = topics.some((topic) => topic.art !== undefined);
  return (
    <section className={`${card} gap-1 px-6 py-5`}>
      <h2 className="flex flex-wrap gap-x-2 pb-2">
        <span className="font-semibold">{title[language]}</span>
        {language !== "en" && <span className="text-ink-3">{title.en}</span>}
      </h2>
      <ol className="flex flex-col gap-1">
        {topics.map((topic) => (
          <li
            key={topic.id}
            aria-current={active(topic.state) ? "step" : undefined}
            className={`flex items-center gap-3 rounded-2xl py-3 pr-5 pl-4 ${ROW_STYLE[topic.state] ?? ""}`}
          >
            <span className="grid size-6 shrink-0 place-items-center">
              <Marker state={topic.state} size="size-5" />
            </span>
            {topic.art ? (
              <span
                className={`grid h-11 w-[38px] shrink-0 place-items-center rounded-xl border border-hairline ${active(topic.state) ? "bg-saathi-tint" : "bg-canvas"}`}
              >
                <img src={topic.art} alt="" className="size-9" />
              </span>
            ) : (
              // A point with no drawing keeps the tile's room, so the names still start in one column.
              anyArt && (
                <span aria-hidden="true" className="w-[38px] shrink-0" />
              )
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-xl leading-[30px] font-medium">
                {topic.label[language]}
              </span>
              {language !== "en" && (
                <span className="block text-balance text-ink-2">
                  {topic.label.en}
                </span>
              )}
            </span>
            <span className={`shrink-0 text-right ${STATE_COLOR[topic.state]}`}>
              <span className="block font-semibold">
                {forVoice(text.states[topic.state], voice)[language]}
              </span>
              {language !== "en" && (
                <span className="block">{text.states[topic.state].en}</span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const STEP_COLOR = {
  coming: "text-ink-3",
  now: "text-saathi",
  explained: "text-ink-2",
  covered: "text-ink",
  again: "text-saathi",
  discuss: "text-ink",
};

// The English name wraps under a long Telugu or Hindi name on a phone instead of being dropped.
export function TopicSteps({
  language,
  topics,
}: {
  language: Language;
  topics: Topic[];
}) {
  return (
    <ol className="flex flex-col gap-0.5 xl:hidden">
      {topics.map((topic) => (
        <li
          key={topic.id}
          aria-current={active(topic.state) ? "step" : undefined}
          className={`flex min-h-10 items-center gap-1.5 rounded-[14px] px-3 py-1.5 ${ROW_STYLE[topic.state] ?? ""}`}
        >
          <span className="grid h-5 w-[26px] shrink-0 place-items-center self-start pt-1">
            <Marker state={topic.state} size="size-[17px]" />
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5">
            <span className="text-lg leading-7 font-medium">
              {topic.label[language]}
            </span>
            {language !== "en" && (
              <span className="leading-7 text-ink-2">{topic.label.en}</span>
            )}
          </span>
          <span
            className={`shrink-0 self-start pl-1.5 leading-7 font-semibold ${STEP_COLOR[topic.state]}`}
          >
            {pair(text.statesShort[topic.state], language)}
          </span>
        </li>
      ))}
    </ol>
  );
}
