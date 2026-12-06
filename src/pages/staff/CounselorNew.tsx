import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import {
  ADULT_AGE,
  CounselorSessionBody,
  DESK_FIELD_MESSAGES,
  deskProblems,
  stripBidi,
  type ConsentPath,
  type Language,
  type LiveProcedure,
  type Sex,
  type StaffMe,
} from "../../../shared/schema.ts";
import {
  createDeskSession,
  getLiveProcedures,
  getStaffPeople,
  RefusedError,
} from "../../api.ts";
import { LanguageChoice } from "../../components/Choices.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Shell } from "../../components/Shell.tsx";
import { backLink, card, focus, pill } from "../../components/styles.ts";
import { copy } from "../../copy.ts";
import {
  CounselorTopBar,
  Heading,
  HowItWorks,
  NotConsentLine,
} from "./CounselorParts.tsx";

const text = copy.counselor;
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const SEXES: Sex[] = ["female", "male", "other"];
const PATHS: ConsentPath[] = ["self", "guardian", "legal_rep"];

const field = `min-h-14 w-full rounded-2xl border-[1.5px] border-hairline bg-surface px-5 py-3 text-xl ${focus}`;

function indiaDay(daysAhead: number): string {
  return new Date(Date.now() + IST_OFFSET_MS + daysAhead * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

type Surgeon = { id: number; name: string };

export type TourForm = {
  surgeons: Surgeon[];
  procedures: LiveProcedure[];
  create: (language: Language) => Promise<void>;
};

export function CounselorNew({ me, tour }: { me: StaffMe; tour?: TourForm }) {
  const [loadedSurgeons, setSurgeons] = useState<Surgeon[]>([]);
  const [loadedProcedures, setProcedures] = useState<LiveProcedure[]>([]);
  const surgeons = tour?.surgeons ?? loadedSurgeons;
  const procedures = tour?.procedures ?? loadedProcedures;

  useEffect(() => {
    if (tour) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const [people, live] = await Promise.all([
          getStaffPeople(controller.signal),
          getLiveProcedures(controller.signal),
        ]);
        setSurgeons(people.people.filter((p) => p.role === "surgeon"));
        setProcedures(live);
      } catch (error) {
        if (!controller.signal.aborted)
          console.error("Could not load the form lists", error);
      }
    };
    void load();
    return () => controller.abort();
  }, [tour]);

  return (
    <Shell
      top={<CounselorTopBar me={me} task={text.task} />}
      side={<HowItWorks />}
    >
      <Link to="/staff" className={backLink}>
        {text.back}
      </Link>
      <Heading title={text.title} hi={text.titleHi} />
      <SessionForm
        surgeons={surgeons}
        procedures={procedures}
        create={tour?.create}
      />
      <NotConsentLine />
    </Shell>
  );
}

function Field({
  id,
  label,
  help,
  problem,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  problem?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children}
      {problem && (
        <p id={`${id}-problem`} className="font-semibold text-ramesh">
          {problem}
        </p>
      )}
      {help && (
        <p id={`${id}-help`} className="text-ink-3">
          {help}
        </p>
      )}
    </div>
  );
}

const INPUTS = {
  patientName: "patient-name",
  phone: "phone",
  age: "age",
  surgeryDate: "surgery-date",
  mrn: "mrn",
  pathReason: "reason",
  guardianName: "guardian-name",
  guardianRelation: "relation",
} as const;
type Input = keyof typeof INPUTS;

function Pick<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
  column,
}: {
  name: string;
  legend: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  column?: boolean;
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 font-semibold">{legend}</legend>
      <div
        className={`flex gap-2 ${column ? "flex-col" : "flex-col sm:flex-row"}`}
      >
        {options.map((option) => {
          const chosen = value === option.id;
          return (
            <label
              key={option.id}
              className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] px-4 py-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-saathi ${column ? "" : "flex-1"} ${chosen ? "border-saathi bg-saathi-tint" : "border-hairline bg-surface"}`}
            >
              <input
                type="radio"
                name={name}
                value={option.id}
                checked={chosen}
                onChange={() => onChange(option.id)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${chosen ? "border-saathi" : "border-ink-3"}`}
              >
                {chosen && <span className="size-2.5 rounded-full bg-saathi" />}
              </span>
              <span className="text-lg">{option.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function SessionForm({
  surgeons,
  procedures,
  create,
}: {
  surgeons: Surgeon[];
  procedures: LiveProcedure[];
  create: TourForm["create"] | undefined;
}) {
  const navigate = useNavigate();
  const [name, setName] = useState<string>(text.nameDefault);
  const [phone, setPhone] = useState("");
  const [age, setAge] = useState("58");
  const [sex, setSex] = useState<Sex>("male");
  const [mrn, setMrn] = useState("");
  const [surgeryDate, setSurgeryDate] = useState(indiaDay(3));
  const [surgeonId, setSurgeonId] = useState<number | undefined>();
  const [language, setLanguage] = useState<Language>("hi");
  const [procedure, setProcedure] = useState("gallbladder");
  const [path, setPath] = useState<ConsentPath>("self");
  const [reason, setReason] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [relation, setRelation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [left, setLeft] = useState<ReadonlySet<Input>>(new Set());
  const [tried, setTried] = useState(false);

  const operations = [...new Map(procedures.map((p) => [p.slug, p])).values()];
  const doctor = operations.find((p) => p.slug === procedure)?.doctor;
  const surgeon = doctor?.id ?? surgeonId ?? surgeons[0]?.id;
  const chosen = procedures.find(
    (p) => p.slug === procedure && p.language === language,
  );
  const ready = chosen !== undefined;
  const minor = age !== "" && Number(age) < ADULT_AGE;
  const other = path !== "self";

  const choosePath = (next: ConsentPath) => {
    setPath(next);
    if (next === "guardian" && reason === "") setReason(text.reasonDefault);
  };

  const parsed = CounselorSessionBody.safeParse({
    patientName: name,
    phone,
    age: age === "" ? undefined : Number(age),
    sex,
    mrn: mrn.trim() || undefined,
    surgeryDate,
    surgeonId: surgeon,
    language,
    procedure,
    procedureVersionId: chosen?.versionId,
    consentPath: path,
    pathReason: other ? reason : undefined,
    guardianName: other ? guardianName : undefined,
    guardianRelation: other ? relation : undefined,
  });
  const problems = parsed.success ? {} : deskProblems(parsed.error);
  if (
    !problems.surgeryDate &&
    (surgeryDate < indiaDay(0) || surgeryDate > indiaDay(365))
  )
    problems.surgeryDate = DESK_FIELD_MESSAGES.surgeryDate;
  const problemOf = (input: Input) =>
    tried || left.has(input) ? problems[input] : undefined;
  const describe = (input: Input, help = false) => {
    const id = INPUTS[input];
    const ids = [
      problemOf(input) && `${id}-problem`,
      help && `${id}-help`,
    ].filter(Boolean);
    return {
      onBlur: () => setLeft((was) => new Set(was).add(input)),
      "aria-invalid": problemOf(input) ? true : undefined,
      "aria-describedby": ids.length > 0 ? ids.join(" ") : undefined,
    };
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (surgeon === undefined) return;
    setTried(true);
    const first = (Object.keys(INPUTS) as Input[]).find((i) => problems[i]);
    if (first) {
      document.getElementById(INPUTS[first])?.focus();
      return;
    }
    if (!parsed.success) return;
    setBusy(true);
    setError(undefined);
    if (create) {
      await create(language);
      return;
    }
    try {
      const created = await createDeskSession(parsed.data);
      // The code is shown once, on the next screen; history state keeps it there through a reload of this tab.
      await navigate(`/staff/sessions/${created.id}`, {
        state: { otp: created.otp },
      });
    } catch (err) {
      console.error("Could not create the session", err);
      setError(err instanceof RefusedError ? err.message : text.createError);
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className={`${card} gap-5 p-5 lg:gap-6 lg:p-8`}
      noValidate
    >
      <Field
        id="patient-name"
        label={text.nameLabel}
        help={text.nameHelp}
        problem={problemOf("patientName")}
      >
        <input
          id="patient-name"
          value={name}
          onChange={(e) => setName(stripBidi(e.target.value))}
          maxLength={80}
          autoComplete="off"
          {...describe("patientName", true)}
          className={field}
        />
      </Field>
      <div className="flex flex-col gap-5 lg:flex-row lg:gap-4">
        <Field
          id="phone"
          label={text.phoneLabel}
          help={text.phoneHelp}
          problem={problemOf("phone")}
        >
          <input
            id="phone"
            type="tel"
            inputMode="numeric"
            autoComplete="off"
            placeholder="90000 12345"
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/[^\d +-]/g, ""))}
            maxLength={16}
            {...describe("phone", true)}
            className={field}
          />
        </Field>
        <div className="flex lg:w-36 lg:flex-none">
          <Field id="age" label={text.ageLabel} problem={problemOf("age")}>
            <input
              id="age"
              type="number"
              inputMode="numeric"
              min={0}
              max={120}
              value={age}
              onChange={(e) => setAge(e.target.value.slice(0, 3))}
              {...describe("age")}
              className={field}
            />
          </Field>
        </div>
      </div>
      <Pick
        name="sex"
        legend={text.sexLabel}
        options={SEXES.map((id) => ({ id, label: text.sexes[id] }))}
        value={sex}
        onChange={setSex}
      />
      <div className="flex flex-col gap-5 lg:flex-row lg:gap-4">
        <Field
          id="surgery-date"
          label={text.dateLabel}
          help={text.dateHelp}
          problem={problemOf("surgeryDate")}
        >
          <input
            id="surgery-date"
            type="date"
            min={indiaDay(0)}
            max={indiaDay(365)}
            value={surgeryDate}
            onChange={(e) => setSurgeryDate(e.target.value)}
            {...describe("surgeryDate", true)}
            className={field}
          />
        </Field>
        <Field
          id="mrn"
          label={text.mrnLabel}
          help={text.mrnHelp}
          problem={problemOf("mrn")}
        >
          <input
            id="mrn"
            value={mrn}
            onChange={(e) => setMrn(e.target.value)}
            maxLength={40}
            autoComplete="off"
            placeholder="CH-2026-0412"
            {...describe("mrn", true)}
            className={field}
          />
        </Field>
      </div>
      <div className="flex flex-col gap-5 lg:flex-row lg:gap-4">
        <Field
          id="procedure"
          label={text.procedureLabel}
          help={ready ? undefined : text.procedureMissing}
        >
          <select
            id="procedure"
            value={procedure}
            onChange={(e) => setProcedure(e.target.value)}
            className={field}
          >
            {operations.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.nameEn}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="surgeon"
          label={text.surgeonLabel}
          help={doctor ? text.surgeonFromOperation : undefined}
        >
          {doctor ? (
            <output
              id="surgeon"
              aria-describedby="surgeon-help"
              className="block min-h-14 w-full rounded-2xl border-[1.5px] border-hairline bg-canvas px-5 py-3 text-xl text-ink-2"
            >
              {[doctor.name, doctor.department].filter(Boolean).join(" · ")}
            </output>
          ) : (
            <select
              id="surgeon"
              value={surgeon ?? ""}
              onChange={(e) => setSurgeonId(Number(e.target.value))}
              className={field}
            >
              {surgeons.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">{text.languageLabel}</legend>
        <LanguageChoice value={language} onChange={setLanguage} />
        <p className="text-ink-3">{text.languageHelp}</p>
      </fieldset>
      <div className="flex flex-col gap-3">
        <Pick
          name="path"
          legend={text.whoLabel}
          options={PATHS.map((id) => ({ id, label: text.whoOptions[id] }))}
          value={path}
          onChange={choosePath}
          column
        />
        <p
          className={
            (tried && problems.consentPath) || (path === "self" && minor)
              ? "text-ramesh"
              : "text-ink-3"
          }
        >
          {(tried && problems.consentPath) ||
            (path === "self" && minor ? text.minorNote : text.whoNote)}
        </p>
      </div>
      {other && (
        <div className="flex flex-col gap-5 rounded-2xl bg-canvas p-4 lg:p-5">
          <Field
            id="reason"
            label={text.reasonLabel}
            help={text.reasonHelp}
            problem={problemOf("pathReason")}
          >
            <input
              id="reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={200}
              autoComplete="off"
              {...describe("pathReason", true)}
              className={field}
            />
          </Field>
          <div className="flex flex-col gap-5 lg:flex-row lg:gap-4">
            <Field
              id="guardian-name"
              label={text.guardianNameLabel}
              problem={problemOf("guardianName")}
            >
              <input
                id="guardian-name"
                value={guardianName}
                onChange={(e) => setGuardianName(stripBidi(e.target.value))}
                maxLength={80}
                autoComplete="off"
                {...describe("guardianName")}
                className={field}
              />
            </Field>
            <Field
              id="relation"
              label={text.relationLabel}
              problem={problemOf("guardianRelation")}
            >
              <input
                id="relation"
                value={relation}
                onChange={(e) => setRelation(e.target.value)}
                maxLength={40}
                autoComplete="off"
                {...describe("guardianRelation")}
                className={field}
              />
            </Field>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-3">
        <button
          type="submit"
          data-tour="create"
          disabled={busy || !ready || surgeon === undefined}
          className={`${pill.primary} w-full font-semibold lg:w-fit`}
        >
          <Icon name="arrow" />
          {busy ? text.creating : text.create}
        </button>
        {error !== undefined && (
          <p role="alert" className="text-ink-2">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
