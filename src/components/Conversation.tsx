import type { Language } from "../../shared/schema.ts";
import { copy, pair, type Tri } from "../copy.ts";
import { card } from "./styles.ts";

const text = copy.patient;

export type Row = {
  id: string;
  line: Tri;
  seconds: number;
};

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function Conversation({
  language,
  rows,
}: {
  language: Language;
  rows: Row[];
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
        {rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-1 px-5 py-3.5">
            <p className="flex gap-2">
              <span className="font-semibold text-saathi">
                {pair(text.saathi, language)}
              </span>
              <span className="text-ink-3">{clock(row.seconds)}</span>
            </p>
            <p lang={language} className="text-body">
              {row.line[language]}
            </p>
            {language !== "en" && (
              <p lang="en" className="text-lg text-ink-2">
                {row.line.en}
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
