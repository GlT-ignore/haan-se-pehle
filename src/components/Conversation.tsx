import type { Language } from "../../shared/schema.ts";
import { copy, pair, type Tri } from "../copy.ts";
import { card } from "./styles.ts";

const text = copy.patient;

// A patient's own words are shown once, as heard, never translated. Words brought back after a reload have no time,
// because the clock starts again with the page.
export type Row =
  | { id: string; who: "saathi"; line: Tri; seconds: number }
  | {
      id: string;
      who: "you";
      words: string;
      // Only the demo tour knows the English of what was said.
      english?: string;
      seconds: number | undefined;
    };

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function Conversation({
  language,
  rows,
  patientName,
}: {
  language: Language;
  rows: Row[];
  patientName?: string;
}) {
  return (
    <section
      aria-labelledby="conversation-title"
      className={`${card} gap-1 px-5 pt-5 pb-2`}
    >
      <h2 id="conversation-title" className="flex gap-2">
        <span className="font-semibold">{text.conversation[language]}</span>
        {language !== "en" && (
          <span className="text-ink-2">{text.conversation.en}</span>
        )}
      </h2>
      <ol className="flex flex-col gap-1">
        {rows.toReversed().map((row) => (
          <li
            key={row.id}
            className={`flex flex-col gap-1 rounded-2xl px-5 py-3.5 ${row.who === "you" ? "bg-ramesh-tint" : ""}`}
          >
            <p className="flex gap-2">
              <span
                className={`font-semibold ${row.who === "you" ? "text-ramesh" : "text-saathi"}`}
              >
                {row.who === "you"
                  ? (patientName ?? pair(text.you, language))
                  : pair(text.saathi, language)}
              </span>
              {row.seconds !== undefined && (
                <span className="text-ink-3">{clock(row.seconds)}</span>
              )}
            </p>
            {row.who === "you" ? (
              <>
                <p lang={language} className="text-body break-words">
                  {row.words}
                </p>
                {row.english && language !== "en" && (
                  <p lang="en" className="text-lg text-ink-2">
                    {row.english}
                  </p>
                )}
              </>
            ) : (
              <>
                <p lang={language} className="text-body">
                  {row.line[language]}
                </p>
                {language !== "en" && (
                  <p lang="en" className="text-lg text-ink-2">
                    {row.line.en}
                  </p>
                )}
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
