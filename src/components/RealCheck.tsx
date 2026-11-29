import { useEffect, useRef, useState } from "react";
import type { Language, RealCheckState } from "../../shared/schema.ts";
import { KeylessError, turnOnRealCheck } from "../api.ts";
import { copy, pair, type Tri } from "../copy.ts";
import { focus } from "./styles.ts";

const text = copy.patient.realCheck;

type Status = "idle" | "busy" | "error";

// "Try it as a patient" starts on the free keyword check, so a judge sees why and can switch to Sarvam's model.
// The start screen gets the full note; the answer area gets one compact line that sits below the dock. The state
// lives in the page, so a result on the start screen still shows on the part screens.
export function RealCheck({
  token,
  language,
  state,
  onState,
  compact = false,
}: {
  token: string;
  language: Language;
  state: RealCheckState;
  onState: (state: RealCheckState) => void;
  compact?: boolean;
}) {
  const [status, setStatus] = useState<Status>("idle");
  const [why, setWhy] = useState(false);
  // The button is gone after a tap, so focus moves to the line that says what happened.
  const said = useRef<HTMLDivElement>(null);
  const [tapped, setTapped] = useState(0);
  useEffect(() => {
    if (tapped > 0) said.current?.focus();
  }, [tapped]);

  const turnOn = async () => {
    setStatus("busy");
    try {
      await turnOnRealCheck(token);
      onState("on");
      setStatus("idle");
    } catch (err) {
      console.error("Could not turn on the real check", err);
      if (err instanceof KeylessError) {
        onState("unavailable");
        setStatus("idle");
      } else setStatus("error");
    }
    setTapped((n) => n + 1);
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

  const statusLine = (words: Tri, role = "status") => (
    <div ref={said} tabIndex={-1} role={role} className={focus}>
      {line(words, true)}
    </div>
  );

  const link = `inline-flex min-h-11 cursor-pointer items-center text-left font-semibold underline underline-offset-4 disabled:cursor-default ${focus}`;

  return (
    <section
      className={`flex flex-col gap-1 text-ink-2 ${compact ? "text-base" : "rounded-2xl border border-hairline bg-surface p-4 text-lg"}`}
    >
      {state === "on" && statusLine(text.on)}
      {state === "used_up" && statusLine(text.usedUp)}
      {(state === "off" || state === "unavailable") && (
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
            {state === "off" && (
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
          {state === "unavailable" && statusLine(text.unavailable)}
          {status === "error" && statusLine(text.error, "alert")}
        </>
      )}
    </section>
  );
}
