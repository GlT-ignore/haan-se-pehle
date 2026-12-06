import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { CounselorSessionRow, StaffMe } from "../../../shared/schema.ts";
import { getDeskSessions } from "../../api.ts";
import {
  DepartmentChips,
  departmentsOf,
  inDepartment,
} from "../../components/DepartmentChips.tsx";
import { Icon } from "../../components/Icon.tsx";
import { KeyStrip } from "../../components/KeyStrip.tsx";
import { Shell } from "../../components/Shell.tsx";
import { card, focus, pill } from "../../components/styles.ts";
import { copy } from "../../copy.ts";
import { dayLabel } from "../../whatsapp.ts";
import {
  CounselorTopBar,
  Heading,
  HowItWorks,
  NotConsentLine,
  StatusChip,
} from "./CounselorParts.tsx";

const text = copy.counselor;

export function CounselorHome({ me }: { me: StaffMe }) {
  const [rows, setRows] = useState<CounselorSessionRow[] | undefined>();
  const [error, setError] = useState(false);
  const [department, setDepartment] = useState<string | undefined>();
  const departments = departmentsOf(rows?.map((row) => row.doctor) ?? []);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setRows(await getDeskSessions(controller.signal));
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
    <Shell
      top={<CounselorTopBar me={me} />}
      side={
        <>
          <HowItWorks />
          <KeyStrip />
        </>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Heading title={text.deskTitle} hi={text.deskTitleHi} />
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <Link
            to="/staff/procedures"
            className={`${pill.secondary} font-semibold`}
          >
            {text.operations}
          </Link>
          <Link to="/staff/new" className={`${pill.primary} font-semibold`}>
            <Icon name="arrow" />
            {text.title}
          </Link>
        </div>
      </div>
      {!rows ? (
        <p role={error ? "alert" : "status"} className="text-lg text-ink-2">
          {error ? text.loadError : text.loading}
        </p>
      ) : rows.length === 0 ? (
        <p className={`${card} p-6 text-lg text-ink-2`}>{text.deskEmpty}</p>
      ) : (
        <>
          <DepartmentChips
            departments={departments}
            value={department}
            onChange={setDepartment}
          />
          <section className={`${card} overflow-hidden`}>
            <div className="hidden grid-cols-[1.4fr_1.6fr_1fr_1fr_auto] gap-4 border-b border-hairline px-6 py-3 font-semibold text-ink-2 lg:grid">
              <span>{text.columns.patient}</span>
              <span>{text.columns.procedure}</span>
              <span>{text.columns.surgeryDate}</span>
              <span>{text.columns.status}</span>
              <span className="w-14" />
            </div>
            <ul>
              {rows
                .filter((row) => inDepartment(row.doctor, department))
                .map((row) => (
                  <li
                    key={row.id}
                    className="border-b border-hairline last:border-0"
                  >
                    <Link
                      to={`/staff/sessions/${row.id}`}
                      className={`grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-5 py-4 hover:bg-canvas lg:grid-cols-[1.4fr_1.6fr_1fr_1fr_auto] lg:px-6 ${focus}`}
                    >
                      <span className="min-w-0">
                        <span className="block text-lg font-semibold">
                          {row.patientName}
                        </span>
                        <span className="block text-ink-3">{row.id}</span>
                      </span>
                      <span className="col-start-1 text-ink-2 lg:col-start-auto">
                        {row.procedure}
                      </span>
                      <span className="col-start-1 text-ink-2 lg:col-start-auto">
                        {row.surgeryDate ? dayLabel(row.surgeryDate) : ""}
                      </span>
                      <span className="col-start-2 row-start-1 lg:col-start-auto lg:row-start-auto">
                        <StatusChip status={row.status} />
                      </span>
                      <span className="hidden w-14 font-semibold text-saathi lg:block">
                        {text.open}
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
          </section>
        </>
      )}
      <NotConsentLine />
    </Shell>
  );
}
