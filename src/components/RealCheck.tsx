import { useState } from "react";
import type { Language } from "../../shared/schema.ts";
import { KeylessError, turnOnRealCheck } from "../api.ts";
import { copy, pair, type Tri } from "../copy.ts";
import { focus } from "./styles.ts";

const text = copy.patient.realCheck;

type Status = "idle" | "busy" | "unavailable" | "error";

// "Try it as a patient" starts on the free keyword check, so a judge sees why and can switch to Sarvam's model.
// The start screen gets the full note; the answer area gets one compact line that sits below the dock.
export function RealCheck({
  token,
  language,
  on,
  onOn,
  compact = false,
}: {
  token: string;
  language: Language;
  on: boolean;
  onOn: () => void;
  compact?: boolean;
}) {
  const [status, setStatus] = useState<Status>("idle");
  const [why, setWhy] = useState(false);

  const turnOn = async () => {
    setStatus("busy");
    try {
      await turnOnRealCheck(token);
      onOn();
    } catch (err) {
      console.error("Could not turn on the real check", err);
      setStatus(err instanceof KeylessError ? "unavailable" : "error");
    }
  };

  const line = (words: Tri, strong = false) =>
    compact ? (
      <p className={strong ? "font-semibold" : undefined}>
        {pair(words, language)}
      </p>
    ) : (
      <div className="flex flex-col gap-0.5">
        <p lang={language} className={strong ? "font-semibold" : undefined}>
          {words[language]}
        </p>
        {language !== "en" && <p lang="en">{words.en}</p>}
      </div>
    );

  const link = `inline-flex min-h-11 cursor-pointer items-center text-left font-semibold underline underline-offset-4 disabled:cursor-default ${focus}`;

  return (
    <section
      className={`flex flex-col gap-1 text-ink-2 ${compact ? "text-base" : "rounded-2xl border border-hairline bg-surface p-4 text-lg"}`}
    >
      {on ? (
        line(text.on, true)
      ) : (
        <>
          {line(text.basic)}
          <div className="flex flex-wrap gap-x-6">
            <button
              type="button"
              aria-expanded={why}
              onClick={() => setWhy(!why)}
              className={link}
            >
              {pair(text.why, language)}
            </button>
            {status !== "unavailable" && (
              <button
                type="button"
                disabled={status === "busy"}
                onClick={() => void turnOn()}
                className={`${link} text-saathi`}
              >
                {pair(status === "busy" ? text.turning : text.use, language)}
              </button>
            )}
          </div>
          {why && line(text.whyText)}
          {status === "unavailable" && line(text.unavailable, true)}
          {status === "error" && (
            <p role="alert" className="font-semibold">
              {pair(text.error, language)}
            </p>
          )}
        </>
      )}
    </section>
  );
}
