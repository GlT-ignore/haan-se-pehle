import { useEffect, useState } from "react";
import { useParams } from "react-router";
import type { Language, Summary as SummaryData } from "../../shared/schema.ts";
import { clipUrl, getSummary, RefusedError } from "../api.ts";
import { Icon } from "../components/Icon.tsx";
import { Shell } from "../components/Shell.tsx";
import { card, pill } from "../components/styles.ts";
import { TopBar } from "../components/TopBar.tsx";
import { copy, type Tri } from "../copy.ts";

const text = copy.surgeon;

type Part = SummaryData["parts"][number];

// Read-only. It never rates the patient: it shows only what they said and what is left to go over.
export function Summary() {
  const { token = "" } = useParams();
  const [summary, setSummary] = useState<SummaryData | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setSummary(await getSummary(token, controller.signal));
        setError(undefined);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Could not load the summary", err);
        setError(err instanceof RefusedError ? text.gone : text.loadError);
      }
    };
    void load();
    return () => controller.abort();
  }, [token, loads]);

  if (!summary)
    return (
      <main className="grid min-h-dvh place-items-center p-4 text-center">
        <p role={error ? "alert" : "status"} className="text-body text-ink-2">
          {error ?? text.loading}
        </p>
      </main>
    );

  const { session, parts } = summary;
  const language = session.language;
  const open = parts.filter((p) => p.toDiscuss.length > 0);
  const asked = parts.filter((p) => p.questions.length > 0);
  const chosen = copy.languages.find((l) => l.id === language);

  return (
    <Shell
      top={
        <TopBar
          language="en"
          context={text.context}
          person={session.patientName.split(/\s+/)[0]}
        />
      }
      side={
        <section className={`${card} gap-2 p-6`}>
          <p className="font-semibold">{text.notConsent}</p>
        </section>
      }
    >
      <div className="flex flex-col gap-3">
        <h1 className="text-title-sm font-semibold lg:text-title">
          {text.title}
        </h1>
        <ul className="flex flex-wrap items-center gap-2">
          {[
            session.patientName,
            session.id,
            chosen?.name ?? language,
            session.recordOk ? text.recorded : text.notRecorded,
            ...(session.demo ? [text.demoChip] : []),
          ].map((item) => (
            <li
              key={item}
              className="rounded-full bg-canvas px-3 py-1 font-semibold text-ink-2"
            >
              {item}
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => setLoads((n) => n + 1)}
              className={`${pill.secondary} py-1 text-base`}
            >
              <Icon name="repeat" />
              {text.refresh}
            </button>
          </li>
        </ul>
      </div>

      <section className={`${card} gap-4 border-[1.5px] border-ink p-5 lg:p-8`}>
        <div>
          <h2 className="text-xl font-semibold">{text.goOver}</h2>
          <p className="text-ink-2">{text.goOverNote}</p>
        </div>
        {open.length === 0 ? (
          <p className="text-body">{text.nothingOpen}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {open.map((part) => (
              <li key={part.id} className="flex flex-col gap-2">
                <PartTitle title={part.title} language={language} />
                <Points
                  points={part.toDiscuss}
                  language={language}
                  strong
                  tapped={part.tapped}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        className={`${card} gap-4 border-[1.5px] border-saathi p-5 lg:p-8`}
      >
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold text-saathi">
            <Icon name="bookmark" />
            {text.questions}
          </h2>
          <p className="text-ink-2">{text.questionsNote}</p>
        </div>
        {asked.length === 0 ? (
          <p className="text-body">{text.noQuestions}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {asked.map((part) =>
              part.questions.map((question, i) => (
                <li key={`${part.id}-${i}`} className="flex flex-col">
                  <span lang={language} className="text-xl font-medium">
                    {question}
                  </span>
                  <span className="text-ink-3">{part.title.en}</span>
                </li>
              )),
            )}
          </ul>
        )}
      </section>

      {parts.map((part) => (
        <PartCard key={part.id} part={part} language={language} token={token} />
      ))}

      <p className="font-semibold text-ink-2 xl:hidden">{text.notConsent}</p>
    </Shell>
  );
}

function PartTitle({ title, language }: { title: Tri; language: Language }) {
  return (
    <h3 className="flex flex-wrap items-baseline gap-x-2">
      <span className="text-lg font-semibold">{title.en}</span>
      {language !== "en" && (
        <span lang={language} className="text-ink-2">
          {title[language]}
        </span>
      )}
    </h3>
  );
}

function Points({
  points,
  language,
  strong,
  tapped = [],
}: {
  points: Part["covered"];
  language: Language;
  strong: boolean;
  tapped?: string[];
}) {
  return (
    <ul className="flex flex-wrap gap-2">
      {points.map((point) => (
        <li
          key={point.id}
          className={`rounded-full px-3 py-1 ${strong ? "bg-ink text-surface" : "bg-saathi-tint text-saathi"}`}
        >
          <span className="font-semibold">{point.label.en}</span>
          {language !== "en" && (
            <span lang={language}> · {point.label[language]}</span>
          )}
          {tapped.includes(point.id) && <span> · {text.tappedNotSaid}</span>}
        </li>
      ))}
    </ul>
  );
}

function PartCard({
  part,
  language,
  token,
}: {
  part: Part;
  language: Language;
  token: string;
}) {
  return (
    <section className={`${card} gap-4 p-5 lg:p-8`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <PartTitle title={part.title} language={language} />
        {!part.finished && (
          <span className="text-ink-3">
            {part.reached ? text.inProgress : text.notReached}
          </span>
        )}
      </div>
      {part.covered.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="font-semibold text-ink-2">{text.saidBack}</p>
          <Points points={part.covered} language={language} strong={false} />
        </div>
      )}
      {part.answers.length > 0 && (
        <div className="flex flex-col gap-3">
          <p className="font-semibold text-ink-2">{text.whatTheySaid}</p>
          <ol className="flex flex-col gap-3">
            {part.answers.map((answer) => (
              <li
                key={answer.id}
                className="flex flex-col gap-2 rounded-2xl bg-canvas px-4 py-3"
              >
                <p lang={language} className="text-lg">
                  {answer.transcript}
                </p>
                {!answer.kept && <p className="text-ink-3">{text.takenBack}</p>}
                {answer.clip && (
                  <audio
                    controls
                    preload="none"
                    src={clipUrl(token, answer.id)}
                    className="w-full"
                  />
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
