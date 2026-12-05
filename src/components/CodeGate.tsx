import { useState, type FormEvent } from "react";
import { enterCode } from "../api.ts";
import { copy, type Tri } from "../copy.ts";
import { Icon } from "./Icon.tsx";
import { card, focus, pill } from "./styles.ts";
import { TopBar } from "./TopBar.tsx";

const text = copy.patient;

// The session language is unknown before the code, so all three show. The code is never shown here; the counselor
// reads it out.
function AllThree({ line, className }: { line: Tri; className: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      {copy.languages.map(({ id }) => (
        <p
          key={id}
          lang={id}
          className={id === "en" ? "text-ink-2" : className}
        >
          {line[id]}
        </p>
      ))}
    </div>
  );
}

export function CodeGate({
  token,
  locked: lockedAtStart,
  closed,
  counselor: counselorAtStart,
  declined,
  onOpen,
}: {
  token: string;
  locked: boolean;
  closed: boolean;
  counselor: string | undefined;
  declined: boolean;
  onOpen: () => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(lockedAtStart);
  const [counselor, setCounselor] = useState(counselorAtStart);
  const [message, setMessage] = useState<Tri | undefined>();
  const [wantsCode, setWantsCode] = useState(false);
  // A closed session gets no new code, so a lock there ends on the done screen, never on "ask for a new code".
  const done = closed && (locked || !wantsCode);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await enterCode(token, code);
      if (result.kind === "open") {
        onOpen();
        return;
      }
      setCode("");
      if (result.kind === "locked") {
        setLocked(true);
        setCounselor(result.counselor);
        // The surgeon may have closed the session after this screen opened; reloading the gate learns that.
        onOpen();
      } else setMessage(text.codeWrong(result.triesLeft));
    } catch (error) {
      console.error("Could not check the code", error);
      setMessage(text.codeError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh">
      <TopBar language="en" context={text.context.en} />
      <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 pt-6 pb-8 lg:pt-12">
        <AllThree
          line={done ? text.completeTitle : text.codeTitle}
          className="text-title-sm font-semibold lg:text-title"
        />
        {done ? (
          <section className={`${card} gap-4 p-5 lg:p-8`}>
            <AllThree line={text.thanks} className="text-lg font-semibold" />
            <AllThree line={text.formSigned} className="text-lg" />
            {!locked && (
              <>
                <AllThree line={text.closedHaveCode} className="text-lg" />
                <button
                  type="button"
                  onClick={() => setWantsCode(true)}
                  className={`${pill.secondary} w-full font-semibold`}
                >
                  {text.codeTitle.hi} · {text.codeTitle.te} ·{" "}
                  {text.codeTitle.en}
                </button>
              </>
            )}
          </section>
        ) : locked && declined ? (
          <section role="status" className={`${card} gap-2 p-5 lg:p-8`}>
            <AllThree
              line={text.declinedTitle}
              className="text-lg font-semibold"
            />
            <AllThree line={text.declinedBody} className="text-lg" />
          </section>
        ) : locked ? (
          <section role="alert" className={`${card} gap-2 p-5 lg:p-8`}>
            <AllThree
              line={counselor ? text.codeLockedAsk(counselor) : text.codeLocked}
              className="text-lg font-semibold"
            />
          </section>
        ) : (
          <form
            onSubmit={(event) => void submit(event)}
            className={`${card} gap-5 p-5 lg:p-8`}
            noValidate
          >
            <AllThree line={text.codeLead} className="text-lg" />
            <label htmlFor="patient-code" className="font-semibold">
              {text.codeLabel.hi} · {text.codeLabel.te} · {text.codeLabel.en}
            </label>
            <input
              id="patient-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className={`min-h-18 rounded-2xl border-[1.5px] border-hairline bg-surface px-5 text-center font-mono text-[32px] tracking-[0.4em] ${focus}`}
            />
            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className={`${pill.primary} w-full font-semibold`}
            >
              <Icon name="arrow" />
              {busy
                ? text.codeChecking.en
                : `${text.codeOpen.hi} · ${text.codeOpen.te} · ${text.codeOpen.en}`}
            </button>
            {message && (
              <div role="alert">
                <AllThree line={message} className="font-medium" />
              </div>
            )}
          </form>
        )}
        <AllThree line={text.notConsentShort} className="font-semibold" />
      </main>
    </div>
  );
}
