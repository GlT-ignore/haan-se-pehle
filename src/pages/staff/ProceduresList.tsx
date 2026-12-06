import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router";
import type { Operation, StaffMe } from "../../../shared/schema.ts";
import {
  DepartmentChips,
  departmentsOf,
  inDepartment,
} from "../../components/DepartmentChips.tsx";
import { Icon } from "../../components/Icon.tsx";
import { card, focus, pill } from "../../components/styles.ts";
import { copy } from "../../copy.ts";
import { getOperations } from "../../procedures-api.ts";
import { useAutoRefresh } from "../../useAutoRefresh.ts";
import {
  Chip,
  Heading,
  LANGUAGE_NAMES,
  ProceduresShell,
  SideCard,
  StatusChip,
} from "./ProceduresParts.tsx";

const text = copy.procedures;
const POLL_MS = 3000;

const dayMonth = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function HowItGoesLive() {
  return (
    <SideCard title={text.howTitle} hi={text.howTitleHi}>
      <ol className="flex flex-col gap-4">
        {text.howSteps.map((step, index) => (
          <li key={step} className="flex gap-4 text-lg text-ink-2">
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-full bg-saathi-tint text-base font-semibold text-saathi"
            >
              {index + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
    </SideCard>
  );
}

function OperationRow({ operation }: { operation: Operation }) {
  const live = operation.languages.every((l) => l.status === "live");
  const waiting = operation.languages.find((l) => l.status === "review");
  const target =
    waiting ?? operation.languages.find((l) => l.status !== "generating");
  const run = operation.run;
  const facts = [
    operation.doctor?.name,
    operation.doctor?.department,
    operation.masterVersion > 0 && text.master(operation.masterVersion),
    operation.sourceName?.split("/").at(-1),
    operation.liveAt &&
      (operation.liveBy
        ? `approved ${dayMonth(operation.liveAt)}`
        : `live since ${dayMonth(operation.liveAt)}`),
  ].filter(Boolean);
  return (
    <li
      data-tour={live ? "operation-live" : "operation-review"}
      className="flex flex-col gap-4 py-6 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:gap-6"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2 className="flex flex-wrap items-baseline gap-x-3 text-xl font-semibold">
          {operation.nameEn}
          {operation.titleHi && (
            <span className="font-normal text-ink-2" lang="hi">
              {operation.titleHi}
            </span>
          )}
        </h2>
        {facts.length > 0 && (
          <p className="break-words text-ink-3">{facts.join(" · ")}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {operation.languages.map((l) => (
            <Fragment key={l.language}>
              <StatusChip
                language={l.language}
                status={l.status}
                version={l.version}
              />
              {l.withDoctor > 0 && (
                <Chip tone="review">
                  {text.withDoctorCount(
                    LANGUAGE_NAMES[l.language].native,
                    l.withDoctor,
                  )}
                </Chip>
              )}
            </Fragment>
          ))}
          {run?.status === "running" && (
            <Chip tone="busy">{run.step ?? text.generatingNow}</Chip>
          )}
        </div>
        {run && run.status !== "running" && run.error && (
          <p role="alert" className="text-ramesh">
            {run.error}
          </p>
        )}
      </div>
      {target && (
        <Link
          to={["/staff/procedures", operation.id, target.language].join("/")}
          className={`${waiting ? pill.primary : pill.secondary} w-full shrink-0 font-semibold lg:w-auto`}
        >
          <Icon name="arrow" />
          {waiting ? text.review : text.open}
        </Link>
      )}
      {!target && run && run.status !== "running" && (
        <Link
          to="/staff/procedures/new"
          className={`${pill.secondary} w-full shrink-0 font-semibold lg:w-auto`}
        >
          <Icon name="repeat" />
          {text.tryAgain}
        </Link>
      )}
    </li>
  );
}

export function ProceduresList({
  me,
  given,
}: {
  me: StaffMe;
  given?: Operation[];
}) {
  const [loaded, setOperations] = useState<Operation[] | undefined>();
  const operations = given ?? loaded;
  const [failed, setFailed] = useState(false);
  const [department, setDepartment] = useState<string | undefined>();
  const running = operations?.some((o) => o.run?.status === "running");
  const departments = departmentsOf(operations?.map((o) => o.doctor) ?? []);
  const shown =
    department !== undefined &&
    departments.length > 1 &&
    departments.includes(department)
      ? department
      : undefined;

  useEffect(() => {
    if (given) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        setOperations(await getOperations(controller.signal));
        setFailed(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error(error);
        setFailed(true);
      }
    };
    void load();
    const timer = running ? setInterval(() => void load(), POLL_MS) : undefined;
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [running, given]);

  const refresh = useAutoRefresh(
    given ? undefined : getOperations,
    (fresh) => {
      setOperations(fresh);
      setFailed(false);
    },
    () => running === true,
  );

  return (
    <ProceduresShell me={me} side={<HowItGoesLive />}>
      <Link
        to="/staff"
        className={`self-start font-semibold text-saathi underline-offset-4 hover:underline ${focus}`}
      >
        {text.desk}
      </Link>
      <Heading en={text.listTitle} other={text.listTitleHi} />
      <Link
        to="/staff/procedures/new"
        className={`${pill.primary} w-full font-semibold lg:w-fit`}
      >
        <Icon name="arrow" />
        {text.add}
      </Link>
      {failed && <p role="alert">{text.loadError}</p>}
      {refresh.failed && !failed && (
        <p className="text-ink-3">{copy.staff.refreshError}</p>
      )}
      {!failed && !operations && <p role="status">{text.loading}</p>}
      <DepartmentChips
        departments={departments}
        value={shown}
        onChange={setDepartment}
      />
      {operations && operations.length > 0 && (
        <ul className={`${card} divide-y divide-hairline p-5 lg:p-8`}>
          {operations
            .filter((operation) => inDepartment(operation.doctor, shown))
            .map((operation) => (
              <OperationRow key={operation.id} operation={operation} />
            ))}
        </ul>
      )}
    </ProceduresShell>
  );
}
