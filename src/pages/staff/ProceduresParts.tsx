import type { ReactNode } from "react";
import type {
  Language,
  StaffMe,
  VersionStatus,
} from "../../../shared/schema.ts";
import { StaffTopBar } from "../../components/RequireStaff.tsx";
import { Shell } from "../../components/Shell.tsx";
import { card } from "../../components/styles.ts";
import { copy } from "../../copy.ts";

const text = copy.procedures;

export const LANGUAGE_NAMES: Record<Language, { native: string; en: string }> =
  {
    hi: { native: "हिंदी", en: "Hindi" },
    te: { native: "తెలుగు", en: "Telugu" },
    en: { native: "English", en: "English" },
  };

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

export const longDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

export function Heading({
  en,
  other,
  lang = "hi",
}: {
  en: string;
  other?: string;
  lang?: Language;
}) {
  return (
    <h1 className="flex flex-wrap items-baseline gap-x-3 text-title-sm font-semibold lg:text-title">
      {en}
      {other && (
        <span className="text-xl font-normal text-ink-3" lang={lang}>
          {other}
        </span>
      )}
    </h1>
  );
}

export function SideCard({
  title,
  hi,
  children,
}: {
  title: string;
  hi?: string;
  children: ReactNode;
}) {
  return (
    <section className={`${card} gap-3 p-6`}>
      <h2 className="flex flex-wrap items-baseline gap-x-2 font-semibold">
        {title}
        {hi && (
          <span className="font-normal text-ink-3" lang="hi">
            {hi}
          </span>
        )}
      </h2>
      {children}
    </section>
  );
}

const CHIP_TONE = {
  live: "bg-saathi-tint text-saathi",
  review: "bg-ramesh-tint text-ramesh",
  neutral: "bg-bezel text-ink-2",
  busy: "bg-bezel text-ink-2",
} as const;

export function Chip({
  tone,
  children,
}: {
  tone: keyof typeof CHIP_TONE;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex min-h-8 items-center gap-2 rounded-full px-3 py-1 text-[15px] font-medium ${CHIP_TONE[tone]}`}
    >
      <span
        aria-hidden="true"
        className={`size-2 shrink-0 rounded-full bg-current ${tone === "busy" ? "animate-pulse" : ""}`}
      />
      {children}
    </span>
  );
}

export function StatusChip({
  language,
  status,
  version,
}: {
  language: Language;
  status: VersionStatus;
  version: number;
}) {
  const name = LANGUAGE_NAMES[language].native;
  if (status === "live")
    return <Chip tone="live">{`${name} · ${text.live(version)}`}</Chip>;
  if (status === "generating")
    return <Chip tone="busy">{`${name} · ${text.generating}`}</Chip>;
  return <Chip tone="review">{`${name} · ${text.needsReview(version)}`}</Chip>;
}

// The side column sits beside the page on a laptop and under it on a phone.
export function ProceduresShell({
  me,
  side,
  sideOnPhone = true,
  children,
}: {
  me: StaffMe;
  side: ReactNode;
  sideOnPhone?: boolean;
  children: ReactNode;
}) {
  // The surgeon opens a version to clear a line sent to the doctor; the bar keeps the surgeon's own context there.
  const surgeon = me.role === "surgeon";
  return (
    <Shell
      top={
        <StaffTopBar
          me={me}
          context={
            surgeon
              ? `${copy.surgeon.context} · ${text.listTitle}`
              : text.context
          }
          help={surgeon ? copy.surgeon.help : text.help}
        />
      }
      side={side}
    >
      {children}
      {sideOnPhone && (
        <div className="flex flex-col gap-4 xl:hidden">{side}</div>
      )}
      <p className="font-semibold text-ink-2">{copy.notConsent}</p>
    </Shell>
  );
}
