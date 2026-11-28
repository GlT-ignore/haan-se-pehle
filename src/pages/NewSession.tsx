import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import type { CreatedSession, Language } from "../../shared/schema.ts";
import { createSession, RefusedError } from "../api.ts";
import { Icon } from "../components/Icon.tsx";
import { LanguageChoice } from "../components/Choices.tsx";
import { Shell } from "../components/Shell.tsx";
import { card, pill } from "../components/styles.ts";
import { TopBar } from "../components/TopBar.tsx";
import { copy } from "../copy.ts";

const text = copy.counselor;

type Created = { session: CreatedSession; name: string; language: Language };

export function NewSession() {
  const [created, setCreated] = useState<Created | undefined>();

  return (
    <Shell
      top={
        <TopBar
          language="hi"
          context={`${text.context}  ·  ${text.task}`}
          person={text.context}
        />
      }
      side={<HowItWorks />}
    >
      {created ? (
        <Ready created={created} onAgain={() => setCreated(undefined)} />
      ) : (
        <SessionForm onCreated={setCreated} />
      )}
      <p className="font-semibold text-ink-2">{copy.notConsent}</p>
    </Shell>
  );
}

function HowItWorks() {
  return (
    <section className={`${card} gap-4 p-6`}>
      <h2 className="flex gap-2">
        <span className="font-semibold">{text.howTitle}</span>
        <span className="text-ink-3">{text.howTitleHi}</span>
      </h2>
      <ol className="flex flex-col gap-4">
        {text.howSteps.map((step, index) => (
          <li key={step} className="flex gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-saathi-tint font-semibold text-saathi">
              {index + 1}
            </span>
            <span className="text-lg text-ink-2">{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Heading({ title, hi }: { title: string; hi: string }) {
  return (
    <div className="flex flex-col lg:flex-row lg:items-baseline lg:gap-3">
      <h1 className="text-title-sm font-semibold lg:text-title">{title}</h1>
      <p className="text-ink-3 lg:text-body">{hi}</p>
    </div>
  );
}

function SessionForm({ onCreated }: { onCreated: (c: Created) => void }) {
  const [name, setName] = useState<string>(text.nameDefault);
  const [language, setLanguage] = useState<Language>("hi");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const session = await createSession({ patientName: name, language });
      onCreated({ session, name: name.trim(), language });
    } catch (err) {
      console.error("Could not create the session", err);
      setError(err instanceof RefusedError ? err.message : text.createError);
      setBusy(false);
    }
  };

  return (
    <>
      <Heading title={text.title} hi={text.titleHi} />
      <form
        onSubmit={submit}
        className={`${card} gap-5 p-5 lg:gap-6 lg:p-8`}
        noValidate
      >
        <div className="flex flex-col gap-2">
          <label htmlFor="patient-name" className="font-semibold">
            {text.nameLabel}
          </label>
          <input
            id="patient-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            required
            autoComplete="off"
            aria-describedby="patient-name-help"
            className="min-h-16 rounded-2xl border-[1.5px] border-hairline bg-surface px-5 py-4 text-xl focus:outline-2 focus:-outline-offset-2 focus:outline-saathi"
          />
          <p id="patient-name-help" className="text-ink-3">
            {text.nameHelp}
          </p>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-semibold">{text.languageLabel}</legend>
          <LanguageChoice value={language} onChange={setLanguage} />
          <p className="text-ink-3">{text.languageHelp}</p>
        </fieldset>
        <div className="flex flex-col gap-5 lg:flex-row lg:gap-4">
          <ReadOnly
            label={text.procedureLabel}
            value={text.procedure}
            hi={text.procedureHi}
            note={text.procedureNote}
          />
          <ReadOnly
            label={text.whoLabel}
            value={text.who}
            hi={text.whoHi}
            note={text.whoNote}
          />
        </div>
        <div className="flex flex-col gap-3">
          <button
            type="submit"
            disabled={busy || name.trim() === ""}
            className={`${pill.primary} w-full font-semibold lg:w-fit`}
          >
            <Icon name="arrow" />
            {busy ? text.creating : text.create}
          </button>
          {error !== undefined && (
            <p role="alert" className="text-ink-2">
              {error}
            </p>
          )}
        </div>
      </form>
    </>
  );
}

function ReadOnly(props: {
  label: string;
  value: string;
  hi: string;
  note: string;
}) {
  return (
    <div className="flex flex-1 flex-col gap-2">
      <p className="font-semibold">{props.label}</p>
      <p className="rounded-2xl bg-canvas px-5 py-4">
        <span className="block text-xl">{props.value}</span>
        <span className="block text-ink-2">{props.hi}</span>
      </p>
      <p className="text-ink-3">{props.note}</p>
    </div>
  );
}

function Ready({
  created,
  onAgain,
}: {
  created: Created;
  onAgain: () => void;
}) {
  const { session, name, language } = created;
  const origin = window.location.origin;
  const until = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
  }).format(new Date(session.expiresAt));
  const chosen = copy.languages.find((l) => l.id === language);
  const languageChip =
    chosen && language !== "en"
      ? `${chosen.name} · ${chosen.other}`
      : "English";

  return (
    <>
      <Heading title={text.ready(name)} hi={text.readyHi} />
      <section className={`${card} gap-5 p-5 lg:gap-6 lg:p-8`}>
        <ul className="flex flex-wrap gap-2 lg:gap-3">
          {[session.id, languageChip, text.procedure].map((item) => (
            <li
              key={item}
              className="rounded-full bg-canvas px-3 py-1 font-semibold text-ink-2"
            >
              {item}
            </li>
          ))}
        </ul>
        <CopyLink
          label={text.patientLink}
          url={`${origin}/s/${session.patientToken}`}
          note={text.patientLinkNote(name, until)}
        />
        <CopyLink
          label={text.surgeonLink}
          url={`${origin}/summary/${session.summaryToken}`}
          note={text.surgeonLinkNote}
        />
        <div className="flex flex-col gap-4 pt-2 lg:flex-row lg:items-center">
          <Link
            to={`/s/${session.patientToken}`}
            className={`${pill.primary} font-semibold`}
          >
            <Icon name="play" />
            <span className="lg:hidden">{text.startShort}</span>
            <span className="hidden lg:inline">{text.start}</span>
          </Link>
          <button
            type="button"
            onClick={onAgain}
            className={`${pill.secondary} font-medium`}
          >
            {text.again}
          </button>
        </div>
      </section>
    </>
  );
}

function CopyLink({
  label,
  url,
  note,
}: {
  label: string;
  url: string;
  note: string;
}) {
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch (error) {
      // The clipboard needs a secure page, so a plain-HTTP address falls back to selecting the text.
      console.error("Could not copy the link", error);
      if (box.current) window.getSelection()?.selectAllChildren(box.current);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-between gap-3">
        <p className="font-semibold">{label}</p>
        <p role="status" className="font-semibold text-saathi">
          {copied && (
            <>
              <span className="hidden lg:inline">{text.copied.hi} · </span>
              {text.copied.en}
            </>
          )}
        </p>
      </div>
      <div className="flex items-center gap-2 lg:gap-3">
        <p
          ref={box}
          className="flex min-h-16 min-w-0 flex-1 items-center rounded-2xl bg-canvas px-5 py-4 break-all lg:text-lg"
        >
          {url.replace(/^https?:\/\//, "")}
        </p>
        <button
          type="button"
          onClick={copyUrl}
          className={`${pill.secondary} shrink-0 px-5`}
        >
          <span className="hidden font-medium lg:inline">
            {text.copyLink.hi}
          </span>
          <span className="text-base text-ink-2">{text.copyLink.en}</span>
        </button>
      </div>
      <p className="text-ink-3">{note}</p>
    </div>
  );
}
