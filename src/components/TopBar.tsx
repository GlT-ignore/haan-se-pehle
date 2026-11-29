import { useContext, useEffect, useRef, type MouseEvent } from "react";
import { Link } from "react-router";
import { forVoice, type Language, type Voice } from "../../shared/schema.ts";
import { copy, pair } from "../copy.ts";
import { InTour } from "../tour/context.ts";
import { Icon } from "./Icon.tsx";
import { chip, focus } from "./styles.ts";

// min-h-11 lifts the 42 px Figma chip to a 44 px tap target.
const topChip = `${chip} min-h-11 pr-3 pl-2.5 lg:pr-4 lg:pl-3`;

// A press on the backdrop lands on the dialog itself, outside its box; one on its padding lands inside it.
const onBackdrop = (event: MouseEvent<HTMLDialogElement>) => {
  const box = event.currentTarget.getBoundingClientRect();
  const { clientX: x, clientY: y } = event;
  return (
    event.target === event.currentTarget &&
    (x < box.left || x > box.right || y < box.top || y > box.bottom)
  );
};

export function TopBar({
  language,
  context,
  person,
  recording,
  hospital = copy.hospital,
  onSignOut,
  voice = "ishita",
  help: staffHelp,
  home = "/",
}: {
  language: Language;
  context: string;
  person?: string;
  // "on" only while the mic captures a clip that is kept; "text" once no voice is kept.
  recording?: "on" | "text";
  hospital?: string;
  onSignOut?: () => void;
  voice?: Voice;
  help?: readonly string[];
  // Where the logo goes: a signed-in staff member's own home, the landing page for everyone else.
  home?: string;
}) {
  const text = copy.patient;
  const help = useRef<HTMLDialogElement>(null);
  const tour = useContext(InTour);
  // A text selection dragged out of the sheet, or the second click of a double click on Help, ends on the backdrop
  // too; only a press that also started there closes the sheet.
  const pressedBackdrop = useRef(false);

  // The open sheet has a history entry of its own, so the browser Back button closes it instead of leaving the page.
  useEffect(() => {
    const closeOnBack = () => help.current?.close();
    window.addEventListener("popstate", closeOnBack);
    return () => window.removeEventListener("popstate", closeOnBack);
  }, []);
  const openHelp = () => {
    history.pushState({ ...history.state, help: true }, "");
    help.current?.showModal();
  };
  // Closed by Close, Esc or the backdrop: drop that entry, so the next Back still leaves the page.
  const dropHelpEntry = () => {
    if (history.state?.help) history.back();
  };

  // The tour bar is the one header in the tour; a second brand bar under it would read as another page.
  if (tour) return null;

  return (
    // On a screen wider than 1440 px the padding grows, so the bar lines up with the page column under it.
    <header className="flex h-16 items-center gap-2.5 border-b border-hairline bg-canvas px-4 lg:h-18 lg:gap-4 lg:px-[max(4rem,calc((100%_-_1440px)/2_+_4rem))]">
      <Link
        to={home}
        aria-label={copy.productName}
        className={`flex min-h-11 min-w-11 items-center justify-center gap-3 rounded-xl ${focus}`}
      >
        <span
          aria-hidden="true"
          className="grid size-9 place-items-center rounded-[10px] bg-ink pt-0.5 font-semibold text-surface"
        >
          {copy.mark}
        </span>
        <span aria-hidden="true" className="hidden lg:block">
          <span className="block font-semibold">{copy.productNameHi}</span>
          <span className="block text-ink-2">{copy.productName}</span>
        </span>
      </Link>
      <p className="hidden flex-1 justify-center gap-2 xl:flex">
        <span className="font-semibold">{hospital}</span>
        <span className="text-ink-2">·&nbsp; {context}</span>
      </p>
      <div className="ml-auto flex items-center gap-2.5 lg:gap-4">
        {recording !== undefined && (
          <p role="status" className={`${topChip} text-ink-2`}>
            <span
              aria-hidden="true"
              className={`size-2.5 rounded-full ${recording === "on" ? "animate-pulse bg-ramesh motion-reduce:animate-none" : "border-[1.5px] border-ink-3"}`}
            />
            <span className="lg:hidden">
              {recording === "on"
                ? text.recordingOn[language]
                : text.textOnly[language]}
            </span>
            <span className="hidden lg:inline">
              {pair(
                recording === "on" ? text.recording : text.textOnly,
                language,
              )}
            </span>
          </p>
        )}
        {person !== undefined &&
          (onSignOut ? (
            <p className={`${topChip} hidden lg:flex`}>
              <Icon name="user" />
              {person}
            </p>
          ) : (
            <p className="hidden items-center gap-2 font-semibold text-ink-2 lg:flex">
              <Icon name="user" />
              {person}
            </p>
          ))}
        {onSignOut && (
          <button
            type="button"
            className={`${chip} min-h-11 cursor-pointer px-4 ${focus}`}
            onClick={onSignOut}
          >
            {copy.staff.signOut}
          </button>
        )}
        <button
          type="button"
          className={`${topChip} cursor-pointer ${focus}`}
          onClick={openHelp}
        >
          <Icon name="help" />
          <span className="lg:hidden">{copy.help.label[language]}</span>
          <span className="hidden lg:inline">
            {pair(copy.help.label, language)}
          </span>
        </button>
      </div>
      <dialog
        ref={help}
        aria-labelledby="help-title"
        onClose={dropHelpEntry}
        onPointerDown={(event) => {
          pressedBackdrop.current = onBackdrop(event);
        }}
        onClick={(event) => {
          if (pressedBackdrop.current && event.detail <= 1 && onBackdrop(event))
            event.currentTarget.close();
          pressedBackdrop.current = false;
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-3xl bg-surface p-6 text-ink shadow-card backdrop:bg-ink/40"
      >
        {/* Focusable, so showModal focuses the title and a long sheet opens at its top, not at Close. */}
        <h2
          id="help-title"
          tabIndex={-1}
          className="text-title-sm font-semibold outline-none"
        >
          {pair(copy.help.label, language)}
        </h2>
        <ul className="mt-4 flex flex-col gap-3">
          {staffHelp
            ? staffHelp.map((line) => (
                <li key={line} className="rounded-2xl bg-canvas px-4 py-3">
                  <p className="text-lg">{line}</p>
                </li>
              ))
            : copy.help.lines.map((line) => (
                <li key={line.en} className="rounded-2xl bg-canvas px-4 py-3">
                  <p className="text-lg font-medium">
                    {forVoice(line, voice)[language]}
                  </p>
                  {language !== "en" && <p className="text-ink-2">{line.en}</p>}
                </li>
              ))}
        </ul>
        <form method="dialog" className="mt-5">
          <button
            type="submit"
            className="h-14 w-full cursor-pointer rounded-full bg-ink text-lg font-medium text-surface"
          >
            {pair(copy.help.close, language)}
          </button>
        </form>
      </dialog>
    </header>
  );
}
