import type { Language } from "../../../shared/schema.ts";
import type { Tri } from "../../copy.ts";
import { dayLabel } from "../../whatsapp.ts";

// Hospital times are Indian Standard Time wherever the screen is opened.
const CLOCK = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Kolkata",
});

// "28 Nov, 10:42 am"
export function clock(iso: string): string {
  return CLOCK.format(new Date(iso));
}

// "30 Nov 2026" from the counselor form's YYYY-MM-DD, as on the counselor's desk; anything else shows as typed.
export function surgeryDay(date: string): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Date(`${date}T00:00:00Z`)
    : undefined;
  return day && !Number.isNaN(day.getTime()) ? dayLabel(date) : date;
}

// Spaces that do not break, so a name or a short label never splits over two lines ("Dr." / "Mehta").
export function whole(text: string): string {
  return text.replace(/ /g, "\u00a0");
}

// Time since the patient started, as on the patient's own screen: "1:09".
export function sinceStart(at: string, start: string | undefined): string {
  if (!start) return clock(at);
  const seconds = Math.max(
    0,
    Math.round((Date.parse(at) - Date.parse(start)) / 1000),
  );
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function minutesBetween(from: string, to: string): number {
  return Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60000));
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

// The session language first and English after it, for words the patient sees on the surgeon's device.
export function Both({
  text,
  language,
  strong,
}: {
  text: Tri;
  language: Language;
  strong?: boolean;
}) {
  if (language === "en") return <span>{text.en}</span>;
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <span lang={language} className={strong ? "font-semibold" : undefined}>
        {text[language]}
      </span>
      <span className="text-[0.8em] font-normal opacity-80">{text.en}</span>
    </span>
  );
}
