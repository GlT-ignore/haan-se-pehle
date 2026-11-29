import { useState, type ReactNode } from "react";
import type { Language, RecheckHeard } from "../../../shared/schema.ts";
import {
  KeylessError,
  markDiscussed,
  NoTurnsError,
  RefusedError,
  sayBackInPerson,
  type Spoken,
} from "../../api.ts";
import { copy } from "../../copy.ts";
import { useListener, type Listened } from "../../useListener.ts";
import { Icon } from "../Icon.tsx";
import { focus, pill } from "../styles.ts";
import { Both } from "./format.tsx";

const text = copy.surgeon;

type Phase =
  | { kind: "ready" }
  | { kind: "recording" }
  | { kind: "sending" }
  | { kind: "heard"; heard: RecheckHeard }
  | { kind: "error"; message: string };

const small = `${pill.secondary} py-2.5 text-lg`;
const strong = `${pill.primary} py-3 text-lg`;
const link = `cursor-pointer text-ink-2 underline underline-offset-4 ${focus}`;

// S18: the surgeon explains a To discuss point in person, then the patient says it back on the surgeon's device.
// With a key the words are recorded and turned into text; without one (and in the demo) the surgeon types them.
export function Recheck({
  token,
  partId,
  pointId,
  language,
  name,
  canListen,
  open,
  onOpen,
  onSaved,
}: {
  token: string;
  partId: string;
  pointId: string;
  language: Language;
  name: string;
  canListen: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "ready" });
  const [listening, setListening] = useState(canListen);
  const [why, setWhy] = useState<string | undefined>();
  // In the demo tour the tour types Ramesh's words itself, as he says them.
  const [typed, setTyped] = useState("");
  const listener = useListener((heard) => void onHeard(heard));

  const typeInstead = (reason: string) => {
    setListening(false);
    setWhy(reason);
    setPhase({ kind: "ready" });
  };

  const send = async (speech: Spoken) => {
    setPhase({ kind: "sending" });
    try {
      const heard = await sayBackInPerson(token, partId, pointId, speech);
      if (heard.kind === "said_back") {
        onOpen(false);
        onSaved();
        return;
      }
      setPhase({ kind: "heard", heard });
    } catch (error) {
      console.error("Could not save the in-person say-back", error);
      if (error instanceof KeylessError) typeInstead(text.keylessToday);
      else if (error instanceof NoTurnsError)
        setPhase({ kind: "error", message: text.noTurns });
      else
        setPhase({
          kind: "error",
          message:
            error instanceof RefusedError ? error.message : text.saveError,
        });
    }
  };

  const onHeard = async (heard: Listened) => {
    if (heard.kind === "audio") await send({ kind: "audio", blob: heard.blob });
    else if (heard.kind === "text")
      await send({ kind: "text", text: heard.text, source: "browser" });
    else if (heard.kind === "silent")
      setPhase({ kind: "heard", heard: { kind: "unheard", transcript: "" } });
    else typeInstead(text.micBlocked);
  };

  const record = () => {
    listener.prime();
    listener.start("sarvam", language);
    setPhase({ kind: "recording" });
  };

  const again = () => {
    listener.cancel();
    setTyped("");
    if (listening) record();
    else setPhase({ kind: "ready" });
  };

  const close = () => {
    listener.cancel();
    setPhase({ kind: "ready" });
    onOpen(false);
  };

  const discussed = async () => {
    listener.cancel();
    setPhase({ kind: "sending" });
    try {
      await markDiscussed(token, partId, pointId);
      onOpen(false);
      onSaved();
    } catch (error) {
      console.error("Could not save the in-person note", error);
      setPhase({
        kind: "error",
        message: error instanceof RefusedError ? error.message : text.saveError,
      });
    }
  };

  if (!open)
    return (
      <button
        type="button"
        onClick={() => onOpen(true)}
        data-tour="recheck"
        className={`${small} self-start`}
      >
        <Icon name="user" />
        {text.recheck}
      </button>
    );

  const busy = phase.kind === "sending";
  const recording = phase.kind === "recording";
  let body: ReactNode;
  if (phase.kind === "sending")
    body = <p className="text-xl text-ink-2">{text.checking}</p>;
  else if (phase.kind === "recording")
    body = (
      <p lang={language} className="text-spoken-sm font-medium">
        {listener.words || "..."}
      </p>
    );
  else if (phase.kind === "heard")
    body =
      phase.heard.kind === "unheard" ? (
        <p className="text-xl">{text.unheard}</p>
      ) : (
        <div className="flex flex-col gap-2">
          <p lang={language} className="text-spoken-sm font-medium">
            “{phase.heard.transcript}”
          </p>
          <p className="text-ink-2">{text.notHeardPoint(name)}</p>
        </div>
      );
  else if (phase.kind === "error")
    body = (
      <p role="alert" className="text-xl text-ramesh">
        {phase.message}
      </p>
    );
  else if (listening)
    body = <p className="text-xl text-ink-2">{text.recheckLead(name)}</p>;
  else
    body = (
      <label className="flex flex-col gap-2">
        <span className="text-ink-2">
          {why ?? text.recheckLeadKeyless(name)}
        </span>
        <span className="font-semibold">{text.typeLabel(name)}</span>
        <textarea
          lang={language}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          rows={3}
          maxLength={2000}
          className={`w-full rounded-2xl border border-hairline bg-canvas p-4 text-xl ${focus}`}
        />
      </label>
    );

  const showAgain = phase.kind === "heard" || phase.kind === "error";
  return (
    <div className="flex flex-col gap-4" data-recheck={pointId}>
      <div className="overflow-hidden rounded-3xl border border-hairline bg-surface shadow-speaker">
        <div className="flex flex-wrap items-center gap-3 bg-ramesh-tint px-5 py-3">
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-full bg-ramesh font-semibold text-surface"
          >
            {name.slice(0, 1)}
          </span>
          <p className="flex flex-col">
            <span className="font-semibold text-ramesh">{name}</span>
            <span className="text-ink-2">{text.speakingInFront}</span>
          </p>
          {recording && (
            <p className="ml-auto flex items-center gap-2 font-semibold text-ramesh">
              <span
                aria-hidden="true"
                className="size-2.5 animate-pulse rounded-full bg-ramesh"
              />
              <Both text={text.recording} language={language} />
            </p>
          )}
        </div>
        <div className="p-5" aria-live="polite">
          {body}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {phase.kind === "ready" && listening && (
          <button type="button" onClick={record} className={strong}>
            <Icon name="mic" />
            <Both text={text.record} language={language} />
          </button>
        )}
        {recording && (
          <button
            type="button"
            onClick={() => listener.finish()}
            className={strong}
          >
            <Icon name="stop" />
            <Both text={text.done} language={language} />
          </button>
        )}
        {phase.kind === "ready" && !listening && (
          <button
            type="button"
            disabled={typed.trim() === ""}
            onClick={() =>
              void send({ kind: "text", text: typed, source: "typed" })
            }
            data-tour="recheck-done"
            className={strong}
          >
            <Icon name="stop" />
            <Both text={text.done} language={language} />
          </button>
        )}
        {showAgain && (
          <button type="button" onClick={again} className={strong}>
            <Icon name="repeat" />
            <Both text={text.askAgain} language={language} />
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void discussed()}
          className={small}
        >
          <Icon name="user" />
          <Both text={text.discussedButton} language={language} />
        </button>
        {(recording || (phase.kind === "ready" && !listening)) && (
          <button type="button" onClick={again} className={link}>
            <Both text={text.askAgain} language={language} />
          </button>
        )}
        <button type="button" disabled={busy} onClick={close} className={link}>
          {text.cancel}
        </button>
      </div>
      <p className="text-ink-3">{text.recheckNote}</p>
    </div>
  );
}
