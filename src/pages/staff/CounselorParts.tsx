import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { SessionStatus, StaffMe } from "../../../shared/schema.ts";
import { useSignOut } from "../../components/RequireStaff.tsx";
import { card, pill } from "../../components/styles.ts";
import { TopBar } from "../../components/TopBar.tsx";
import { copy } from "../../copy.ts";
import { InTour } from "../../tour/context.ts";

const text = copy.counselor;

export function CounselorTopBar({ me, task }: { me: StaffMe; task?: string }) {
  const leave = useSignOut();
  const tour = useContext(InTour);
  return (
    <TopBar
      language="en"
      context={task ? `${text.context}  ·  ${task}` : text.context}
      person={me.chip}
      hospital={me.hospital}
      onSignOut={tour ? undefined : () => void leave()}
      help={text.help}
    />
  );
}

export function Heading({
  title,
  hi,
  children,
}: {
  title: string;
  hi?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h1 className="text-title-sm font-semibold lg:text-title">{title}</h1>
      {hi && <p className="text-ink-3 lg:text-body">{hi}</p>}
      {children}
    </div>
  );
}

const STATUS_STYLE: Record<SessionStatus, string> = {
  not_started: "border border-hairline bg-surface text-ink-2",
  in_progress: "bg-saathi-tint text-saathi",
  ready: "bg-ink text-surface",
  closed: "border border-ink text-ink",
  locked: "bg-ramesh-tint text-ramesh",
};

export function StatusChip({ status }: { status: SessionStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 font-semibold whitespace-nowrap ${STATUS_STYLE[status]}`}
    >
      {text.statuses[status]}
    </span>
  );
}

export function HowItWorks() {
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

export function NotConsentLine() {
  return <p className="font-semibold text-ink-2">{copy.notConsent}</p>;
}

// The link is shown on one line and copied whole; "Copied" shows on the button itself.
export function CopyLink({
  label,
  url,
  note,
  openLabel,
}: {
  label: string;
  url: string;
  note: string;
  openLabel: string;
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
      <p className="font-semibold">{label}</p>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-3">
        <p
          ref={box}
          title={url}
          className="flex min-h-14 min-w-0 flex-1 items-center overflow-hidden rounded-2xl bg-canvas px-5 py-3 text-ellipsis whitespace-nowrap lg:text-lg"
        >
          <span className="min-w-0 overflow-hidden text-ellipsis">
            {url.replace(/^https?:\/\//, "")}
          </span>
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void copyUrl()}
            aria-live="polite"
            className={`${pill.secondary} min-w-28 flex-1 py-2.5 font-medium lg:flex-none`}
          >
            {copied ? text.copied : text.copyLink}
          </button>
          <a
            href={url}
            target="_blank"
            rel="noopener"
            className={`${pill.secondary} flex-1 py-2.5 font-medium whitespace-nowrap lg:flex-none`}
          >
            <span className="lg:hidden">{text.openShort}</span>
            <span className="hidden lg:inline">{openLabel}</span>
          </a>
        </div>
      </div>
      <p className="text-ink-3">{note}</p>
    </div>
  );
}
