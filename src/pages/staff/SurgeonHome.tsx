import { useEffect, useState } from "react";
import { Link } from "react-router";
import type {
  HeldLine,
  StaffMe,
  SurgeonSession,
} from "../../../shared/schema.ts";
import { getSurgeonSessions } from "../../api.ts";
import { StaffTopBar } from "../../components/RequireStaff.tsx";
import { card, focus } from "../../components/styles.ts";
import { surgeryDay } from "../../components/surgeon/format.tsx";
import { copy } from "../../copy.ts";
import { getHeldLines } from "../../procedures-api.ts";
import { useAutoRefresh } from "../../useAutoRefresh.ts";
import { LANGUAGE_NAMES, shortDate } from "./ProceduresParts.tsx";

const text = copy.surgeon;
const openLink = `rounded-full border border-hairline px-4 py-1.5 font-semibold ${focus}`;
const HELD_SHOWN = 5;

function HeldCard({ lines }: { lines: HeldLine[] }) {
  const [all, setAll] = useState(false);
  return (
    <section
      aria-labelledby="held-title"
      className={`${card} gap-2 px-5 pt-5 lg:px-6`}
    >
      <h2 id="held-title" className="text-xl font-semibold">
        {text.heldTitle}
      </h2>
      <p className="text-ink-2">{text.heldLead}</p>
      <ul className="divide-y divide-hairline">
        {(all ? lines : lines.slice(0, HELD_SHOWN)).map((line) => (
          <li
            key={line.lineId}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4"
          >
            <div className="flex min-w-0 flex-1 flex-col break-words">
              <span className="text-lg font-semibold">{line.nameEn}</span>
              <span className="text-ink-2">
                {`${LANGUAGE_NAMES[line.language].en} · ${line.label}`}
              </span>
              {line.sentBy && line.sentAt && (
                <span className="text-ink-3">
                  {text.heldSent(line.sentBy, shortDate(line.sentAt))}
                </span>
              )}
            </div>
            <Link
              to={{
                pathname: [
                  "/staff/procedures",
                  line.procedureId,
                  line.language,
                ].join("/"),
                search: `?version=${line.version}`,
                hash: `#${line.key}`,
              }}
              className={openLink}
            >
              {text.open}
              <span className="sr-only">
                {` ${text.heldOpen(line.nameEn, LANGUAGE_NAMES[line.language].en, line.label)}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {lines.length > HELD_SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className={`${openLink} mb-5 cursor-pointer self-start`}
        >
          {all ? text.heldShowFewer : text.heldShowAll(lines.length)}
        </button>
      )}
    </section>
  );
}

export function SurgeonHome({ me }: { me: StaffMe }) {
  const [sessions, setSessions] = useState<SurgeonSession[] | undefined>();
  const [error, setError] = useState(false);
  const [held, setHeld] = useState<HeldLine[] | undefined>();
  const [heldError, setHeldError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setSessions(await getSurgeonSessions(controller.signal));
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Could not load the conversations", err);
        setError(true);
      }
    };
    const loadHeld = async () => {
      try {
        setHeld(await getHeldLines(controller.signal));
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Could not load the lines sent to the doctor", err);
        setHeldError(true);
      }
    };
    void load();
    void loadHeld();
    return () => controller.abort();
  }, []);

  const refresh = useAutoRefresh(getHeldLines, (lines) => {
    setHeld(lines);
    setHeldError(false);
  });

  return (
    <div className="min-h-dvh">
      <StaffTopBar me={me} context={text.context} help={text.help} />
      <main className="mx-auto flex max-w-4xl flex-col gap-5 px-4 pt-4 pb-12 lg:px-8 lg:pt-8">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-sm font-semibold lg:text-title">
            {text.homeTitle}
          </h1>
          <p className="text-ink-2">{text.homeLead}</p>
        </div>
        {heldError && (
          <p role="alert" className="text-ramesh">
            {text.heldLoadError}
          </p>
        )}
        {refresh.failed && held && (
          <p className="text-ink-3">{copy.staff.refreshError}</p>
        )}
        {held && held.length > 0 && <HeldCard lines={held} />}
        {error && (
          <p role="alert" className="text-ramesh">
            {text.homeLoadError}
          </p>
        )}
        {!sessions && !error && (
          <p role="status" className="text-ink-2">
            {text.loading}
          </p>
        )}
        {sessions?.length === 0 && (
          <p className="text-ink-2">{text.homeEmpty}</p>
        )}
        {sessions && sessions.length > 0 && (
          <ul className={`${card} divide-y divide-hairline`}>
            {sessions.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-lg font-semibold">{s.patientName}</span>
                  <span className="text-ink-2">
                    {[
                      s.procedure,
                      s.surgeryDate && text.surgery(surgeryDay(s.surgeryDate)),
                    ]
                      .filter(Boolean)
                      .join(" · ")}{" "}
                    · <span className="whitespace-nowrap">{s.id}</span>
                  </span>
                </div>
                <span
                  className={`rounded-full px-3 py-0.5 font-semibold ${s.status === "ready" ? "bg-saathi-tint text-saathi" : "bg-canvas text-ink-2"}`}
                >
                  {text.homeStatus[s.status]}
                </span>
                <Link to={`/summary/${s.summaryToken}`} className={openLink}>
                  {text.open}
                  <span className="sr-only">{` ${s.patientName}`}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
