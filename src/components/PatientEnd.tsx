import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { Language, PatientRecap, Voice } from "../../shared/schema.ts";
import { getRecap } from "../api.ts";
import { copy, pair, type Tri } from "../copy.ts";
import { timeLabel, whatsAppLink } from "../whatsapp.ts";
import { Icon } from "./Icon.tsx";
import { PairText } from "./PairText.tsx";
import { Shell } from "./Shell.tsx";
import { card, pill } from "./styles.ts";
import { TopBar } from "./TopBar.tsx";

const text = copy.patient;

// A question keeps its own question mark; anything else ends with a full stop, so the message never reads "?.".
const sentence = (words: string) =>
  /[.?!।]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`;

function Line({ line, language }: { line: Tri; language: Language }) {
  return (
    <span>
      <span lang={language} className="text-lg font-medium">
        {line[language]}
      </span>
      {language !== "en" && (
        <span lang="en" className="text-ink-2">
          {" "}
          · {line.en}
        </span>
      )}
    </span>
  );
}

function Block({
  title,
  language,
  children,
}: {
  title: Tri;
  language: Language;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="font-semibold text-ink-2">{pair(title, language)}</h3>
      {children}
    </div>
  );
}

// S16 and S23: the patient's own summary at the end, and the read-only one after the surgeon closes the talk. It
// lists only what was gone over and what the surgeon will go over, never a count.
export function PatientEnd({
  token,
  name,
  language,
  voice,
  surgeonView,
}: {
  token: string;
  name: string;
  language: Language;
  voice: Voice;
  surgeonView: string | undefined;
}) {
  const [recap, setRecap] = useState<PatientRecap | undefined>();
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setRecap(await getRecap(token, controller.signal));
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Could not load the recap", err);
        setError(true);
      }
    };
    void load();
    return () => controller.abort();
  }, [token]);

  const top = (
    <TopBar
      language={language}
      context={pair(text.context, language)}
      person={name}
      voice={voice}
    />
  );

  if (!recap)
    return (
      <Shell top={top} side={undefined}>
        <p role={error ? "alert" : "status"} className="text-body text-ink-2">
          {pair(error ? text.recapError : text.recapLoading, language)}
        </p>
      </Shell>
    );

  const closed = recap.closedAt !== undefined;
  const list = (lines: Tri[]) =>
    lines.length === 0
      ? text.none[language]
      : lines.map((l) => l[language]).join(", ");
  const message = text.endMessage({
    hospital: copy.hospital,
    procedure: recap.procedure[language],
    goneOver: list(recap.parts.flatMap((p) => p.covered)),
    goOver: list(recap.parts.flatMap((p) => p.toDiscuss)),
    questions: (recap.questions.length === 0
      ? [text.none[language]]
      : recap.questions
    )
      .map(sentence)
      .join(" "),
    link: window.location.href,
  })[language];

  return (
    <Shell top={top} side={undefined}>
      <section className="overflow-hidden rounded-[30px] bg-bezel p-1.5">
        <div className="flex flex-col gap-3 rounded-3xl bg-surface p-5 lg:px-10 lg:py-8">
          <h1
            lang={language}
            data-tour-stage="end"
            className="text-spoken-sm font-medium lg:text-spoken"
          >
            {(closed ? text.completeTitle : text.endTitle(name))[language]}
          </h1>
          {language !== "en" && (
            <p lang="en" className="text-xl leading-7 text-ink-2">
              {(closed ? text.completeTitle : text.endTitle(name)).en}
            </p>
          )}
          <p className="text-body">
            {pair(
              closed && recap.closedAt
                ? text.completeAt(timeLabel(recap.closedAt))
                : text.endLead,
              language,
            )}
          </p>
          <p className="font-semibold text-ink-2">
            <Line line={recap.procedure} language={language} />
          </p>
        </div>
      </section>

      {recap.parts.map((part) => (
        <section key={part.id} className={`${card} gap-4 p-5 lg:p-6`}>
          <h2 className="text-xl font-semibold">
            <Line line={part.title} language={language} />
          </h2>
          {part.covered.length > 0 && (
            <Block title={text.goneOver} language={language}>
              <ul className="flex flex-col gap-1">
                {part.covered.map((point) => (
                  <li key={point.en} className="flex items-baseline gap-2">
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 translate-y-[-2px] rounded-full bg-ink"
                    />
                    <Line line={point} language={language} />
                  </li>
                ))}
              </ul>
            </Block>
          )}
          {part.toDiscuss.length > 0 && (
            <Block title={text.surgeonGoesOver} language={language}>
              <ul className="flex flex-col gap-1">
                {part.toDiscuss.map((point) => (
                  <li key={point.en} className="flex items-baseline gap-2">
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 translate-y-[-2px] rounded-full border-[1.5px] border-ink"
                    />
                    <Line line={point} language={language} />
                  </li>
                ))}
              </ul>
            </Block>
          )}
        </section>
      ))}

      {recap.questions.length > 0 && (
        <section
          data-tour="end-questions"
          className={`${card} gap-3 border-[1.5px] border-saathi p-5 lg:p-6`}
        >
          <h2 className="flex items-center gap-2 font-semibold text-saathi">
            <Icon name="bookmark" />
            {pair(text.yourQuestions, language)}
          </h2>
          <ul className="flex flex-col gap-2">
            {recap.questions.map((question, i) => (
              <li
                key={`${i}-${question}`}
                className="text-xl leading-[30px] font-medium"
              >
                {question}
              </li>
            ))}
          </ul>
          <p className="text-ink-2">{pair(text.savedNote, language)}</p>
        </section>
      )}

      <div className="flex flex-col gap-3 lg:flex-row">
        <a
          href={whatsAppLink(undefined, message)}
          target="_blank"
          rel="noopener"
          className={`${pill.primary} font-semibold`}
        >
          <Icon name="arrow" />
          <PairText text={text.sendWhatsApp} language={language} />
        </a>
        {/* Only a demo session has a surgeon view to show, and a way back to the demo's home page. */}
        {surgeonView && (
          <>
            <Link to={surgeonView} className={`${pill.secondary} font-medium`}>
              <PairText text={text.surgeonView} language={language} />
            </Link>
            <Link to="/" className={`${pill.secondary} font-medium`}>
              <PairText text={text.home} language={language} />
            </Link>
          </>
        )}
      </div>
      {closed && (
        <p className="text-ink-2">{pair(text.formSigned, language)}</p>
      )}
      <div className="flex flex-col gap-0.5">
        <p lang={language} className="font-semibold text-ink-2">
          {text.notConsentShort[language]}
        </p>
        {language !== "en" && (
          <p lang="en" className="text-ink-2">
            {text.notConsentShort.en}
          </p>
        )}
      </div>
    </Shell>
  );
}
