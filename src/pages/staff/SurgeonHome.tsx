import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { StaffMe, SurgeonSession } from "../../../shared/schema.ts";
import { getSurgeonSessions } from "../../api.ts";
import { StaffTopBar } from "../../components/RequireStaff.tsx";
import { card, focus } from "../../components/styles.ts";
import { surgeryDay } from "../../components/surgeon/format.tsx";
import { copy } from "../../copy.ts";

const text = copy.surgeon;

export function SurgeonHome({ me }: { me: StaffMe }) {
  const [sessions, setSessions] = useState<SurgeonSession[] | undefined>();
  const [error, setError] = useState(false);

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
    void load();
    return () => controller.abort();
  }, []);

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
                <Link
                  to={`/summary/${s.summaryToken}`}
                  className={`rounded-full border border-hairline px-4 py-1.5 font-semibold ${focus}`}
                >
                  {text.open}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
