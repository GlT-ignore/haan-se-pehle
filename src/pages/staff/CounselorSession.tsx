import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import type {
  CounselorSession as Detail,
  StaffMe,
} from "../../../shared/schema.ts";
import {
  getDeskSession,
  makeNewCode,
  RefusedError,
  startAssisted,
} from "../../api.ts";
import { Icon } from "../../components/Icon.tsx";
import { Shell } from "../../components/Shell.tsx";
import { backLink, card, focus, pill } from "../../components/styles.ts";
import { copy } from "../../copy.ts";
import { dayLabel, inBoth, timeLabel, whatsAppLink } from "../../whatsapp.ts";
import {
  CopyLink,
  CounselorTopBar,
  Heading,
  HowItWorks,
  NotConsentLine,
  StatusChip,
} from "./CounselorParts.tsx";

const text = copy.counselor;

function codeFromState(state: unknown): string | undefined {
  const otp = (state as { otp?: unknown } | null)?.otp;
  return typeof otp === "string" ? otp : undefined;
}

export function CounselorSession({ me }: { me: StaffMe }) {
  const { id = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<Detail | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [otp, setOtp] = useState(codeFromState(location.state));
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setDetail(await getDeskSession(id, controller.signal));
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Could not load the conversation", err);
        setError(
          err instanceof RefusedError ? text.noSession : text.loadSessionError,
        );
      }
    };
    void load();
    return () => controller.abort();
  }, [id, reloads]);

  const showCode = async (code: string) => {
    setOtp(code);
    await navigate(location.pathname, { replace: true, state: { otp: code } });
    setReloads((n) => n + 1);
  };

  return (
    <Shell top={<CounselorTopBar me={me} />} side={<HowItWorks />}>
      <Link to="/staff" className={backLink}>
        {text.back}
      </Link>
      {!detail ? (
        <p role={error ? "alert" : "status"} className="text-lg text-ink-2">
          {error ?? text.loading}
        </p>
      ) : (
        <Loaded me={me} detail={detail} otp={otp} onCode={showCode} />
      )}
      <NotConsentLine />
    </Shell>
  );
}

// The demo tour shows Ramesh's demo session with the code it was made with; its buttons are not pressed there.
export function CounselorSessionView({
  me,
  detail,
  otp,
}: {
  me: StaffMe;
  detail: Detail;
  otp: string;
}) {
  return (
    <Shell top={<CounselorTopBar me={me} />} side={<HowItWorks />}>
      <Loaded me={me} detail={detail} otp={otp} onCode={async () => {}} />
      <NotConsentLine />
    </Shell>
  );
}

function Loaded({
  me,
  detail,
  otp,
  onCode,
}: {
  me: StaffMe;
  detail: Detail;
  otp: string | undefined;
  onCode: (code: string) => Promise<void>;
}) {
  const origin = window.location.origin;
  const patientUrl = `${origin}/s/${detail.patientToken}`;
  const surgeonUrl = `${origin}/summary/${detail.summaryToken}`;
  const language = copy.languages.find((l) => l.id === detail.language);
  const firstName = detail.patientName.split(/\s+/)[0] ?? detail.patientName;
  const greeted =
    detail.consentPath === "self"
      ? firstName
      : (detail.guardianName ?? firstName);
  const closed = detail.closedAt !== undefined;

  const chips = [
    `${text.sessionLabel} ${detail.id}`,
    language && detail.language !== "en"
      ? `${language.name} · ${language.other}`
      : "English",
    detail.procedure.nameEn,
    ...(detail.surgeryDate
      ? [text.surgeryOn(dayLabel(detail.surgeryDate))]
      : []),
    ...(detail.surgeon ? [detail.surgeon] : []),
  ];

  const linkMessage = inBoth(
    text.linkMessage({
      name: greeted,
      hospital: me.hospital,
      link: patientUrl,
    }),
    detail.language,
  );
  const confirmation =
    detail.closedAt &&
    inBoth(
      text.confirmationMessage({
        name: greeted,
        hospital: me.hospital,
        surgeon: detail.closedBy ?? detail.surgeon ?? "",
        time: timeLabel(detail.closedAt),
        id: detail.id,
        link: patientUrl,
      }),
      detail.language,
    );

  return (
    <>
      <Heading title={detail.patientName}>
        <StatusChip status={detail.status} />
      </Heading>
      <section className={`${card} gap-5 p-5 lg:gap-6 lg:p-8`}>
        <ul className="flex flex-wrap gap-2">
          {chips.map((item) => (
            <li
              key={item}
              title={item}
              className="max-w-full truncate rounded-full bg-canvas px-3 py-1 text-sm font-semibold text-ink-2"
            >
              {item}
            </li>
          ))}
        </ul>
        {closed ? (
          <div className="flex flex-col gap-3 rounded-2xl bg-canvas p-4 lg:p-5">
            <p className="text-lg font-semibold">
              {text.closedNote(
                detail.closedBy ?? "",
                timeLabel(detail.closedAt ?? ""),
              )}
            </p>
            {confirmation && (
              <a
                href={whatsAppLink(detail.phone, confirmation)}
                target="_blank"
                rel="noopener"
                className={`${pill.primary} font-semibold lg:w-fit`}
              >
                <Icon name="arrow" />
                {text.sendConfirmation}
              </a>
            )}
          </div>
        ) : (
          <CodeBlock id={detail.id} otp={otp} detail={detail} onCode={onCode} />
        )}
        <CopyLink
          label={text.patientLink}
          url={patientUrl}
          note={text.patientLinkNote(firstName, timeLabel(detail.expiresAt))}
          copyLabel={text.copyPatient}
          openLabel={text.openPatient}
        />
        <CopyLink
          label={text.surgeonLink}
          url={surgeonUrl}
          note={text.surgeonLinkNote}
          copyLabel={text.copySurgeon}
          openLabel={text.openSurgeon}
        />
        {!closed && (
          <div className="flex flex-col gap-3 pt-1 lg:flex-row lg:items-center">
            <a
              href={whatsAppLink(detail.phone, linkMessage)}
              target="_blank"
              rel="noopener"
              data-tour="whatsapp"
              className={`${pill.primary} font-semibold`}
            >
              <Icon name="arrow" />
              {text.sendWhatsApp}
            </a>
            <Assist me={me} id={detail.id} />
          </div>
        )}
      </section>
      <Facts detail={detail} />
    </>
  );
}

function CodeBlock({
  id,
  otp,
  detail,
  onCode,
}: {
  id: string;
  otp: string | undefined;
  detail: Detail;
  onCode: (code: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const fresh = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await onCode(await makeNewCode(id));
    } catch (err) {
      console.error("Could not make a code", err);
      // A tab opened before the surgeon closed the talk gets the server's "closed" answer, not a retry hint.
      setError(err instanceof RefusedError ? err.message : text.codeError);
    } finally {
      setBusy(false);
    }
  };

  const button = (label: string, primary: boolean) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => void fresh()}
      className={`${primary ? pill.primary : pill.secondary} font-semibold lg:w-fit`}
    >
      {busy ? text.makingCode : label}
    </button>
  );

  return (
    <div
      data-tour="code"
      className={`flex flex-col gap-3 rounded-2xl p-4 lg:p-5 ${detail.codeLocked ? "bg-ramesh-tint" : "bg-saathi-tint"}`}
    >
      {detail.codeLocked ? (
        <>
          <p className="text-lg font-semibold text-ramesh">
            {text.lockedTitle}
          </p>
          <p className="text-ink-2">{text.lockedNote}</p>
          {button(text.unlock, true)}
        </>
      ) : (
        <>
          <p className="font-semibold text-saathi">{text.codeTitle}</p>
          {otp ? (
            <>
              <p
                aria-label={otp.split("").join(" ")}
                className="font-mono text-[44px] leading-none font-semibold tracking-[0.18em] lg:text-[56px]"
              >
                {otp.slice(0, 3)}&nbsp;{otp.slice(3)}
              </p>
              <p className="text-lg">{text.readThis}</p>
            </>
          ) : (
            <>
              <p className="text-ink-2">{text.codeHidden}</p>
              {button(text.newCode, false)}
            </>
          )}
          {detail.codeEnteredAt && (
            <p className="text-ink-2">
              {text.codeEntered(timeLabel(detail.codeEnteredAt))}
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-ink-2">
          {error}
        </p>
      )}
    </div>
  );
}

// S14: the counselor names who is helping, and the patient screen opens in a new tab so this page keeps both links.
function Assist({ me, id }: { me: StaffMe; id: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [helper, setHelper] = useState(me.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [opened, setOpened] = useState<string | undefined>();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const token = await startAssisted(id, helper);
      const url = `/s/${token}`;
      const tab = window.open(url, "_blank");
      if (tab) tab.opener = null;
      setOpened(url);
      dialog.current?.close();
    } catch (err) {
      console.error("Could not start the assisted conversation", err);
      setError(err instanceof RefusedError ? err.message : text.assistError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className={`${pill.secondary} font-medium`}
      >
        <Icon name="play" />
        <span className="lg:hidden">{text.assistShort}</span>
        <span className="hidden lg:inline">{text.assist}</span>
      </button>
      {opened && (
        <p role="status" className="text-ink-2">
          {text.assistOpened}{" "}
          <a
            href={opened}
            target="_blank"
            rel="noopener"
            className="font-semibold text-saathi underline"
          >
            {text.assistGo}
          </a>
        </p>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="assist-title"
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-3xl bg-surface p-6 text-ink shadow-card backdrop:bg-ink/40"
      >
        <form
          onSubmit={(event) => void submit(event)}
          className="flex flex-col gap-4"
        >
          <h2 id="assist-title" className="text-title-sm font-semibold">
            {text.assistTitle}
          </h2>
          <p className="text-lg text-ink-2">{text.assistLead}</p>
          <label htmlFor="helper" className="font-semibold">
            {text.helperLabel}
          </label>
          <input
            id="helper"
            value={helper}
            onChange={(e) => setHelper(e.target.value)}
            maxLength={80}
            autoComplete="off"
            className={`min-h-14 rounded-2xl border-[1.5px] border-hairline bg-surface px-5 py-3 text-xl ${focus}`}
          />
          {error && (
            <p role="alert" className="text-ink-2">
              {error}
            </p>
          )}
          <div className="flex flex-col gap-3 lg:flex-row">
            <button
              type="submit"
              disabled={busy || helper.trim() === ""}
              className={`${pill.primary} font-semibold`}
            >
              <Icon name="play" />
              {text.assistGo}
            </button>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className={`${pill.secondary} font-medium`}
            >
              {text.cancel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

function Facts({ detail }: { detail: Detail }) {
  const who =
    detail.consentPath === "self"
      ? text.whoOptions.self
      : text.pathLine(
          `${detail.guardianName ?? ""} (${detail.guardianRelation ?? ""})`,
          text.whoOptions[detail.consentPath],
        );
  return (
    <section className={`${card} gap-5 p-5 lg:p-8`}>
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold">{text.whoTitle}</h2>
        <p className="text-lg">{who}</p>
        {detail.pathReason && <p className="text-ink-2">{detail.pathReason}</p>}
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="font-semibold">{text.progressTitle}</h2>
        <ol className="flex flex-col gap-1">
          {detail.parts.map((part) => (
            <li
              key={part.title.en}
              className="flex flex-wrap items-baseline justify-between gap-x-4 rounded-2xl bg-canvas px-4 py-3"
            >
              <span className="text-lg font-medium">{part.title.en}</span>
              <span
                className={
                  part.state === "done" ? "font-semibold" : "text-ink-2"
                }
              >
                {text.partStates[part.state]}
              </span>
            </li>
          ))}
        </ol>
      </div>
      {detail.assistedBy && (
        <p className="text-ink-2 break-words">
          {text.assistedBy(detail.assistedBy)}
        </p>
      )}
      {detail.recordingStopped && (
        <p className="text-ink-2">{text.recordingStopped}</p>
      )}
    </section>
  );
}
