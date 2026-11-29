import { useCallback, useContext, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import type { Verify as VerifyData } from "../../shared/schema.ts";
import { getVerify, RefusedError, simulateTamper, undoTamper } from "../api.ts";
import { StaffTopBar, useSignedIn } from "../components/RequireStaff.tsx";
import { backLink, card, focus, pill } from "../components/styles.ts";
import { clock } from "../components/surgeon/format.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { copy } from "../copy.ts";
import { InTour } from "../tour/context.ts";
import { Notice } from "./Notice.tsx";

const text = copy.record;

export function stepLabel(type: string, detail: string | undefined): string {
  const label = text.steps[type] ?? type;
  return detail ? `${label} · ${detail}` : label;
}

function fileLabel(kind: "clip" | "signature", detail: string): string {
  if (kind === "signature" && detail === "patient")
    return text.patientSignature;
  return text.files[detail] ?? detail;
}

function State({ changed }: { changed: boolean }) {
  return changed ? (
    <span className="shrink-0 rounded-full border-[1.5px] border-ramesh bg-ramesh-pale px-3 py-0.5 font-semibold text-ramesh">
      {text.changed}
    </span>
  ) : (
    <span className="flex shrink-0 items-center gap-2 font-semibold">
      <span aria-hidden="true" className="size-2 rounded-full bg-ink" />
      {text.unchanged}
    </span>
  );
}

// S19 and S20. The demo tour renders it with a demo session's token to show a simulated tamper and its undo.
export function VerifyRecord({ token }: { token: string }) {
  const [verify, setVerify] = useState<VerifyData | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [loads, setLoads] = useState(0);
  const reload = useCallback(() => setLoads((n) => n + 1), []);
  const tour = useContext(InTour);
  const me = useSignedIn(tour);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setVerify(await getVerify(token, controller.signal));
        setError(undefined);
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof RefusedError) {
          setError(copy.surgeon.gone);
          return;
        }
        console.error("Could not check the record", err);
        setError(text.loadError);
      }
    };
    void load();
    return () => controller.abort();
  }, [token, loads]);

  const act = async (action: (token: string) => Promise<void>) => {
    setBusy(true);
    try {
      await action(token);
      reload();
    } catch (err) {
      console.error("Could not change the demo record", err);
      setError(err instanceof RefusedError ? err.message : text.actionError);
    } finally {
      setBusy(false);
    }
  };

  const top = me ? (
    <StaffTopBar me={me} context={text.verifyContext} />
  ) : (
    <TopBar language="en" context={text.verifyContext} />
  );
  if (!verify && error === copy.surgeon.gone)
    return (
      <Notice
        title={copy.badLink}
        text={copy.surgeon.goneLead}
        context={text.verifyContext}
      />
    );
  if (!verify)
    return (
      <div className="min-h-dvh">
        {top}
        <main className="mx-auto max-w-xl p-4 text-center lg:pt-16">
          <p role={error ? "alert" : "status"} className="text-body text-ink-2">
            {error ?? text.loading}
          </p>
        </main>
      </div>
    );

  const changed = verify.steps.find((s) => s.changed);
  const changedFile = verify.files.find((f) => f.changed);
  let result: string = text.allUnchanged;
  if (changed)
    result = text.someChanged(
      `${changed.seq}. ${stepLabel(changed.type, changed.detail)}`,
      clock(changed.at),
    );
  else if (changedFile)
    result = text.someChanged(
      fileLabel(changedFile.kind, changedFile.detail),
      clock(changedFile.at),
    );

  return (
    <div className="min-h-dvh">
      {top}
      <main className="mx-auto flex max-w-4xl flex-col gap-5 px-4 pt-4 pb-12 lg:gap-6 lg:px-8 lg:pt-8">
        {!tour && (
          <Link to={`/summary/${token}`} className={backLink}>
            {text.backToRecord}
          </Link>
        )}
        <div className="flex flex-col gap-2">
          <h1 className="text-title-sm font-semibold lg:text-title">
            {text.verifyTitle}
          </h1>
          <p className="text-ink-2">
            {text.verifyLead(verify.patientName, verify.sessionId)}
          </p>
        </div>

        <section
          role="status"
          className={`${card} gap-3 border-[1.5px] p-5 lg:p-6 ${verify.ok ? "border-ink" : "border-ramesh bg-ramesh-pale"}`}
        >
          <p
            className={`text-xl font-semibold ${verify.ok ? "" : "text-ramesh"}`}
          >
            {result}
          </p>
          <p className="text-ink-2">{text.honest}</p>
          {verify.demo && (
            <div className="flex flex-col gap-3 border-t border-hairline pt-3">
              <p className="text-ink-2">{text.simulateNote}</p>
              <div className="flex flex-wrap gap-3">
                {verify.ok ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act(simulateTamper)}
                    data-tour="tamper"
                    className={`${pill.secondary} py-2.5 text-lg`}
                  >
                    {text.simulate}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act(undoTamper)}
                    data-tour="undo-tamper"
                    className={`${pill.primary} py-3 text-lg`}
                  >
                    {text.undo}
                  </button>
                )}
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="text-ramesh">
              {error}
            </p>
          )}
        </section>

        <section className={`${card} gap-3 p-5 lg:p-6`}>
          <h2 className="text-xl font-semibold">{text.stepsTitle}</h2>
          <ol className="flex flex-col">
            {verify.steps.map((step) => (
              <li
                key={step.seq}
                data-changed={step.changed}
                className={`flex flex-col gap-1 border-t border-hairline py-3 first:border-t-0 sm:flex-row sm:items-center sm:gap-4 ${step.changed ? "-mx-3 rounded-2xl bg-ramesh-pale px-3" : ""}`}
              >
                <span className="w-8 shrink-0 font-semibold text-ink-3">
                  {step.seq}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">
                    {stepLabel(step.type, step.detail)}
                  </span>
                  <span className="text-sm text-ink-3">
                    {clock(step.at)} · <code>{step.hash.slice(0, 16)}</code>
                  </span>
                </span>
                <State changed={step.changed} />
              </li>
            ))}
          </ol>
        </section>

        <section className={`${card} gap-3 p-5 lg:p-6`}>
          <h2 className="text-xl font-semibold">{text.filesTitle}</h2>
          {verify.files.length === 0 ? (
            <p className="text-ink-2">{text.noFiles}</p>
          ) : (
            <ul className="flex flex-col">
              {verify.files.map((file) => (
                <li
                  key={`${file.kind}-${file.sha256}-${file.at}`}
                  className="flex flex-col gap-1 border-t border-hairline py-3 first:border-t-0 sm:flex-row sm:items-center sm:gap-4"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold">
                      {fileLabel(file.kind, file.detail)}
                    </span>
                    <span className="text-sm text-ink-3">
                      {clock(file.at)} · <code>{file.sha256.slice(0, 16)}</code>
                    </span>
                  </span>
                  <State changed={file.changed} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {verify.finalHash && (
          <section className={`${card} gap-2 p-5 lg:p-6`}>
            <h2 className="font-semibold">{text.finalHash}</h2>
            <code className="break-all text-ink-2">{verify.finalHash}</code>
          </section>
        )}

        <div className="flex flex-wrap gap-x-6 gap-y-3">
          <Link
            to={`/summary/${token}`}
            className={`font-semibold underline underline-offset-4 ${focus}`}
          >
            {text.backToRecord}
          </Link>
          <a
            href={`/api/record/${token}/export.json`}
            className={`font-semibold underline underline-offset-4 ${focus}`}
          >
            {text.exportJson}
          </a>
        </div>
        <p className="border-t border-hairline pt-4 font-semibold text-ink-2">
          {copy.surgeon.notConsent}
        </p>
      </main>
    </div>
  );
}

export function Verify() {
  const { token = "" } = useParams();
  return <VerifyRecord token={token} />;
}
