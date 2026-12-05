import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import type { Verify } from "../../shared/schema.ts";
import { getVerify, RefusedError } from "../api.ts";
import { backLink, focus, pill } from "../components/styles.ts";
import {
  clock,
  firstName,
  sinceStart,
  surgeryDay,
} from "../components/surgeon/format.tsx";
import { copy } from "../copy.ts";
import { useRecord } from "./Summary.tsx";
import { Notice } from "./Notice.tsx";
import { stepLabel } from "./Verify.tsx";

const text = copy.record;
const surgeon = copy.surgeon;

const box = "flex flex-col gap-2 break-inside-avoid";
const heading = "border-b border-ink pb-1 text-lg font-semibold";

// ?print=1 and ?pdf=1 open the print dialog once loaded; the browser's Save as PDF makes the file.
export function RecordPrint() {
  const { token = "" } = useParams();
  const [params] = useSearchParams();
  const { record, error } = useRecord(token);
  const [verify, setVerify] = useState<Verify | undefined>();
  const printed = useRef(false);
  const wantsPdf = params.has("pdf");
  const autoPrint = params.has("print") || wantsPdf;

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setVerify(await getVerify(token, controller.signal));
      } catch (err) {
        if (!controller.signal.aborted && !(err instanceof RefusedError))
          console.error("Could not load the steps", err);
      }
    };
    void load();
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (!record || !verify || !autoPrint || printed.current) return;
    printed.current = true;
    window.print();
  }, [record, verify, autoPrint]);

  if (error === surgeon.gone)
    return <Notice title={copy.badLink} text={surgeon.goneLead} />;
  if (!record || !verify)
    return (
      <main className="mx-auto max-w-xl p-4 text-center">
        <p role={error ? "alert" : "status"} className="text-ink-2">
          {error ?? surgeon.loading}
        </p>
      </main>
    );

  const s = record.session;
  const language = s.language;
  const both = (t: { hi: string; te: string; en: string }) =>
    language === "en" ? t.en : `${t[language]} · ${t.en}`;
  const speaker = firstName(
    s.consentPath !== "self" && s.guardianName ? s.guardianName : s.patientName,
  );
  const machine = (line: { english?: string; machine: boolean }) =>
    line.english &&
    line.machine && (
      <span className="block text-sm text-ink-3">{surgeon.machineEnglish}</span>
    );
  let voice: string = surgeon.textOnly;
  if (s.voiceKept)
    voice = s.recordingStoppedAt
      ? surgeon.voiceUntil(clock(s.recordingStoppedAt))
      : surgeon.voiceKept;

  return (
    <main className="mx-auto flex max-w-[800px] flex-col gap-6 bg-surface p-6 text-[15px] leading-relaxed text-ink print:max-w-none print:p-0">
      <a href={`/summary/${token}`} className={`${backLink} print:hidden`}>
        {text.backToRecord}
      </a>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <button
          type="button"
          onClick={() => window.print()}
          className={`${pill.primary} py-3 text-lg`}
        >
          {text.printNow}
        </button>
        {wantsPdf && <p className="text-ink-2">{text.pdfHint}</p>}
      </div>

      <header className="flex flex-col gap-1 border-b-2 border-ink pb-3">
        <p className="font-semibold">{record.hospital}</p>
        <h1 className="text-2xl font-semibold">{text.printTitle}</h1>
        {!s.closedAt && (
          <p className="font-semibold">
            {s.declinedAt
              ? surgeon.declinedLine(clock(s.declinedAt))
              : text.unsigned}
          </p>
        )}
        <p>{surgeon.notConsent}</p>
      </header>

      <section className={box}>
        <p className="text-xl font-semibold">
          {s.age === undefined ? s.patientName : `${s.patientName}, ${s.age}`}
        </p>
        <p>
          {[
            text.sessionLine(s.id),
            s.mrn && surgeon.mrn(s.mrn),
            s.sex && surgeon.sex[s.sex],
            surgeon.speaker[language],
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p>
          {[
            s.procedure.nameEn,
            s.surgeryDate && surgeon.surgery(surgeryDay(s.surgeryDate)),
            s.surgeon,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {s.consentPath !== "self" && (
          <p>
            {[surgeon.path[s.consentPath], s.guardianName, s.pathReason]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        <p>
          {[
            voice,
            s.declinedAt && surgeon.declinedChip(clock(s.declinedAt)),
            !s.declinedAt &&
              !s.voiceKept &&
              s.recordingStoppedAt &&
              surgeon.stoppedChip(clock(s.recordingStoppedAt)),
            s.identity && surgeon.identityChip(s.identity.matched),
            s.assistedBy && surgeon.assistedStart(s.assistedBy),
            s.startedAt && surgeon.started(clock(s.startedAt)),
            s.closedAt
              ? text.closedState(s.closedBy ?? "", clock(s.closedAt))
              : text.openState,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </section>

      <section className={box}>
        <h2 className={heading}>{text.partsTitle}</h2>
        {record.parts.map((part) => (
          <div key={part.id} className="flex flex-col gap-1 break-inside-avoid">
            <h3 className="font-semibold">{both(part.title)}</h3>
            <ul className="flex flex-col gap-1">
              {part.points.map((point) => (
                <li key={point.id}>
                  <span className="font-semibold">{point.label.en}</span>:{" "}
                  {surgeon.status[point.status].en}
                  {point.tapped &&
                    ` (${point.status === "to_discuss" ? surgeon.tapped : surgeon.tappedEarlier})`}
                  {point.words && (
                    <span lang={language} className="block pl-4">
                      “{point.words.text}”
                      {point.words.english && (
                        <span className="block text-ink-2">
                          “{point.words.english}”
                        </span>
                      )}
                      {machine(point.words)}
                    </span>
                  )}
                  {point.note && (
                    <span className="block pl-4">
                      {surgeon.yourNote(
                        clock(point.note.at),
                        point.note.by,
                        s.patientName,
                      )}
                    </span>
                  )}
                  {point.hint && (
                    <span className="block pl-4 text-sm text-ink-3">
                      {surgeon.aiHint}{" "}
                      <span lang={language}>“{point.hint}”</span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className={box}>
        <h2 className={heading}>{text.questionsTitle}</h2>
        {record.questions.length === 0 && <p>{surgeon.noQuestions}</p>}
        {record.questions.map((q) => (
          <p key={q.id}>
            <span lang={language}>“{q.text}”</span>
            {q.english && ` (“${q.english}”)`}.{" "}
            {q.answeredAt
              ? surgeon.answeredBy(q.answeredBy ?? "", clock(q.answeredAt))
              : surgeon.notAnswered(sinceStart(q.at, s.startedAt))}
            {machine(q)}
          </p>
        ))}
      </section>

      <section className={box}>
        <h2 className={heading}>{text.transcriptTitle}</h2>
        <ol className="flex flex-col gap-1">
          {record.transcript.map((entry, i) => (
            <li key={i}>
              {entry.kind === "saathi" && (
                <>
                  <span className="font-semibold">{surgeon.saathi.en}:</span>{" "}
                  <span lang={language}>{entry.text}</span>
                </>
              )}
              {entry.kind === "patient" && (
                <>
                  <span className="font-semibold">
                    {speaker}{" "}
                    {entry.inPerson
                      ? clock(entry.at)
                      : sinceStart(entry.at, s.startedAt)}
                    :
                  </span>{" "}
                  <span lang={language}>{entry.text}</span>
                  {entry.english && ` (“${entry.english}”)`}
                  {entry.takenBack && ` ${surgeon.takenBack}`}
                  {entry.assistedBy &&
                    ` (${surgeon.assisted(entry.assistedBy)})`}
                  {machine(entry)}
                </>
              )}
              {entry.kind === "identity" && (
                <>
                  <span className="font-semibold">
                    {speaker} {sinceStart(entry.at, s.startedAt)}:
                  </span>{" "}
                  <span lang={language}>{entry.text}</span>.{" "}
                  {surgeon.identityLine(entry.codeShown, entry.matched)}
                </>
              )}
              {entry.kind === "tapped" && (
                <>
                  <span className="font-semibold">
                    {speaker} {sinceStart(entry.at, s.startedAt)}:
                  </span>{" "}
                  {surgeon.tappedLine(entry.labels.length)}{" "}
                  {entry.labels.map((label) => label.en).join(", ")}
                  {entry.assistedBy &&
                    ` (${surgeon.assisted(entry.assistedBy)})`}
                </>
              )}
              {entry.kind === "stopped" && (
                <span className="font-semibold">
                  {surgeon.stoppedLine(sinceStart(entry.at, s.startedAt))}
                </span>
              )}
              {entry.kind === "declined" && (
                <span className="font-semibold">
                  {surgeon.declinedLine(sinceStart(entry.at, s.startedAt))}
                </span>
              )}
              {entry.kind === "discussed" && (
                <>
                  <span className="font-semibold">
                    {entry.by} {clock(entry.at)}:
                  </span>{" "}
                  {entry.label.en}: {surgeon.discussedLine.en}.
                </>
              )}
              {entry.kind === "answered" && (
                <>
                  <span className="font-semibold">
                    {entry.by} {clock(entry.at)}:
                  </span>{" "}
                  {surgeon.answeredLine}{" "}
                  <span lang={language}>“{entry.question}”</span>
                </>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section className={box}>
        <h2 className={heading}>{text.signaturesTitle}</h2>
        <p className="font-semibold">
          {both(
            s.signedAs === "consent"
              ? surgeon.statement
              : surgeon.statementTalk,
          )}
        </p>
        <div className="grid grid-cols-2 gap-4">
          {record.signatures.map((sig) => (
            <figure key={sig.signer} className="flex flex-col gap-1">
              <img
                src={sig.image}
                alt={surgeon.padLabel(sig.signerName)}
                className="aspect-[3/1] w-full border border-hairline"
              />
              <figcaption>
                {sig.signerName} · {surgeon.signedAt(clock(sig.at))}
              </figcaption>
            </figure>
          ))}
        </div>
        <p>{surgeon.formSeparately}</p>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className={heading}>{text.eventsTitle}</h2>
        <ol className="flex flex-col gap-1 text-[13px]">
          {verify.steps.map((step) => (
            <li key={step.seq} className="break-inside-avoid">
              {step.seq}. {stepLabel(step.type, step.detail)} · {clock(step.at)}{" "}
              · {step.changed ? text.changed : text.unchanged}
              <code className="block break-all text-ink-2">{step.hash}</code>
            </li>
          ))}
        </ol>
        {verify.finalHash && (
          <p className="break-inside-avoid">
            <span className="font-semibold">{text.finalHash}:</span>{" "}
            <code className="break-all">{verify.finalHash}</code>
          </p>
        )}
        <p>{text.honest}</p>
        {!s.closedAt && (
          <p className="font-semibold">
            {s.declinedAt
              ? surgeon.declinedLine(clock(s.declinedAt))
              : text.unsigned}
          </p>
        )}
      </section>

      <a
        href={`/summary/${token}`}
        className={`font-semibold underline underline-offset-4 print:hidden ${focus}`}
      >
        {text.backToRecord}
      </a>
    </main>
  );
}
