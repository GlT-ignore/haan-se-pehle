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

function HeldCard({
  lines,
  refreshFailed,
}: {
  lines: HeldLine[];
  refreshFailed: boolean;
}) {
  const [all, setAll] = useState(false);
  return (
    <section
      aria-labelledby="held-title"
      className={`${card} gap-2 px-5 pt-5 lg:px-6`}
    >
      <h2
        id="held-title"
        className="flex flex-wrap items-center gap-x-2 text-xl font-semibold"
      >
        {text.heldTitle}
        <span
          aria-hidden="true"
          className="rounded-full bg-saathi-tint px-3 py-0.5 text-base text-saathi"
        >
          {lines.length}
        </span>
        <span className="sr-only">{` (${text.heldCount(lines.length)})`}</span>
      </h2>
      <p className="text-ink-2">{text.heldLead}</p>
      {refreshFailed && <p className="text-ink-3">{copy.staff.refreshError}</p>}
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

function PatientsCard({
  sessions,
  error,
}: {
  sessions: SurgeonSession[] | undefined;
  error: boolean;
}) {
  return (
    <section
      aria-labelledby="patients-title"
      className={`${card} gap-2 px-5 pt-5 lg:px-6`}
    >
      <h2 id="patients-title" className="text-xl font-semibold">
        {text.homeTitle}
      </h2>
      {error && (
        <p role="alert" className="pb-4 text-ramesh">
          {text.homeLoadError}
        </p>
      )}
      {!sessions && !error && (
        <p role="status" className="pb-4 text-ink-2">
          {text.homeLoading}
        </p>
      )}
      {sessions?.length === 0 && (
        <p className="pb-4 text-ink-2">{text.homeEmpty}</p>
      )}
      {sessions && sessions.length > 0 && (
        <>
          <p className="text-ink-2">{text.homeLead}</p>
          <ul className="divide-y divide-hairline">
            {sessions.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4"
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
        </>
      )}
    </section>
  );
}

export type SurgeonHomeState = {
  sessions: SurgeonSession[] | undefined;
  error: boolean;
  held: HeldLine[] | undefined;
  heldError: boolean;
  refreshFailed: boolean;
};

export function SurgeonHomeView({
  me,
  sessions,
  error,
  held,
  heldError,
  refreshFailed,
}: SurgeonHomeState & { me: StaffMe }) {
  return (
    <div className="min-h-dvh">
      <StaffTopBar me={me} context={text.context} help={text.help} />
      <main className="mx-auto flex max-w-4xl flex-col gap-5 px-4 pt-4 pb-12 lg:px-8 lg:pt-8">
        <h1 className="text-title-sm font-semibold break-words lg:text-title">
          {me.name}
        </h1>
        {heldError && (
          <p role="alert" className="text-ramesh">
            {text.heldLoadError}
          </p>
        )}
        {held && held.length > 0 && (
          <HeldCard lines={held} refreshFailed={refreshFailed} />
        )}
        <PatientsCard sessions={sessions} error={error} />
      </main>
    </div>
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
    <SurgeonHomeView
      me={me}
      sessions={sessions}
      error={error}
      held={held}
      heldError={heldError}
      refreshFailed={refresh.failed}
    />
  );
}
