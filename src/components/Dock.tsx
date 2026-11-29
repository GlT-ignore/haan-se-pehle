import type { ReactNode } from "react";
import type { Language } from "../../shared/schema.ts";
import { Icon, type IconName } from "./Icon.tsx";
import type { Tri } from "../copy.ts";
import { focus } from "./styles.ts";

// On a phone the dock sits under the speaker card, not over the page, so it never hides the line being spoken. The
// patient page scrolls it into view once when a screen starts (data-dock).
export function Dock({
  children,
  wide,
}: {
  children: ReactNode;
  wide: boolean;
}) {
  return (
    <div
      data-dock
      className={`relative z-10 mt-3 flex justify-center rounded-[32px] border border-surface/90 bg-surface/74 px-4 py-3 shadow-dock backdrop-blur-[24px] lg:absolute lg:inset-x-auto lg:mt-0 lg:bottom-0 lg:left-1/2 lg:w-max lg:-translate-x-1/2 lg:translate-y-1/2 lg:items-center lg:gap-2 lg:rounded-full lg:bg-surface/72 lg:p-2 ${wide ? "items-start gap-3" : "items-end gap-10"}`}
    >
      {children}
    </div>
  );
}

export function DockButton({
  language,
  icon,
  words,
  primary,
  pressed,
  disabled,
  tour,
  onClick,
}: {
  language: Language;
  icon: IconName;
  words: Tri;
  primary?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  // What the demo tour taps.
  tour?: string;
  onClick: () => void;
}) {
  const circle = primary
    ? "size-18 bg-ink text-surface lg:size-auto"
    : `size-14 border lg:size-auto lg:border-0 lg:bg-transparent ${pressed ? "border-saathi bg-saathi-tint" : "border-hairline bg-surface"}`;
  const pill = primary
    ? "lg:bg-ink lg:py-[18px] lg:pr-7 lg:pl-6 lg:text-surface"
    : `lg:border lg:py-[13px] lg:pr-[22px] lg:pl-[18px] ${pressed ? "lg:border-saathi lg:bg-saathi-tint" : "lg:border-hairline lg:bg-surface"}`;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      data-tour={tour}
      onClick={onClick}
      className={`flex cursor-pointer flex-col items-center gap-2 rounded-full disabled:cursor-default disabled:opacity-60 lg:flex-row lg:gap-2.5 ${pill} ${focus}`}
    >
      <span
        className={`grid shrink-0 place-items-center rounded-full ${circle}`}
      >
        <Icon name={icon} />
      </span>
      <span className="flex flex-col items-center lg:flex-row lg:items-baseline lg:gap-2.5">
        {language !== "en" && (
          <span className="font-semibold lg:text-xl lg:leading-[30px] lg:font-medium">
            {words[language]}
          </span>
        )}
        <span
          className={
            language === "en"
              ? "font-semibold lg:text-xl lg:leading-[30px] lg:font-medium"
              : primary
                ? "text-ink-2 lg:text-bezel"
                : "text-ink-2"
          }
        >
          {words.en}
        </span>
      </span>
    </button>
  );
}

// Yes and No carry equal weight so the record ask never nudges the answer.
export function AnswerButton({
  language,
  words,
  onClick,
  disabled,
}: {
  language: Language;
  words: Tri;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex h-14 flex-1 cursor-pointer items-center justify-center gap-2.5 rounded-full border-[1.5px] border-ink bg-surface px-6 disabled:cursor-default disabled:opacity-60 lg:h-15 lg:flex-none lg:px-8 ${focus}`}
    >
      {language !== "en" && (
        <span className="text-xl leading-[30px] font-medium">
          {words[language]}
        </span>
      )}
      <span
        className={
          language === "en"
            ? "text-xl leading-[30px] font-medium"
            : "text-ink-2"
        }
      >
        {words.en}
      </span>
    </button>
  );
}
