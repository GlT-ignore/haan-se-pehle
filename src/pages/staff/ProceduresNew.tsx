import { useEffect, useId, useState, type ChangeEvent } from "react";
import { Link, useNavigate } from "react-router";
import { estimateRun, rupees } from "../../../shared/costs.ts";
import type {
  Doctor,
  Language,
  SheetInfo,
  StaffMe,
  Voice,
} from "../../../shared/schema.ts";
import { getStaffPeople, RefusedError } from "../../api.ts";
import { Icon } from "../../components/Icon.tsx";
import { card, chip, focus, pill } from "../../components/styles.ts";
import { copy } from "../../copy.ts";
import {
  generate,
  getProceduresSetup,
  reuseSheet,
  uploadSheet,
  type ProceduresSetup,
} from "../../procedures-api.ts";
import {
  Heading,
  LANGUAGE_NAMES,
  ProceduresShell,
  SideCard,
} from "./ProceduresParts.tsx";

const text = copy.procedures;
const ALL_LANGUAGES: Language[] = ["hi", "te", "en"];
const ALL_VOICES: Voice[] = ["ishita", "ashutosh"];

const toggle = <T,>(list: T[], item: T, order: T[]) =>
  list.includes(item)
    ? list.filter((x) => x !== item)
    : order.filter((x) => x === item || list.includes(x));

function Toggle({
  pressed,
  onClick,
  children,
  lang,
}: {
  pressed: boolean;
  onClick: () => void;
  children: string;
  lang?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      lang={lang}
      onClick={onClick}
      className={`min-h-12 cursor-pointer rounded-full border-[1.5px] px-4 text-lg ${focus} ${pressed ? "border-saathi bg-saathi-tint text-saathi" : "border-hairline bg-surface text-ink-3"}`}
    >
      {children}
    </button>
  );
}

function CostRow({
  title,
  detail,
  paise,
}: {
  title: string;
  detail: string;
  paise: number;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <p className="text-lg">{title}</p>
        <p className="text-ink-3">{detail}</p>
      </div>
      <p className="text-lg font-semibold">₹{rupees(paise)}</p>
    </div>
  );
}

function CostCard({
  sheet,
  languages,
  voices,
  capPaise,
}: {
  sheet: SheetInfo | undefined;
  languages: Language[];
  voices: Voice[];
  capPaise: number | undefined;
}) {
  const existing = sheet?.existing;
  const translated = languages
    .filter((l) => l !== "en")
    .map((l) => LANGUAGE_NAMES[l].en);
  const estimate =
    sheet && estimateRun({ sheetChars: sheet.characters, languages, voices });
  return (
    <SideCard title={text.costTitle} hi={text.costTitleHi}>
      {!sheet && <p className="text-ink-3">{text.waitSheet}</p>}
      {existing && (
        <>
          <CostRow
            title={text.scriptRow(translated.join(" and ") || "English")}
            detail={text.alreadyScript(existing.masterVersion)}
            paise={0}
          />
          <CostRow title={text.checkRow} detail={text.alreadyCheck} paise={0} />
          <CostRow title={text.clipsRow} detail={text.alreadyClips} paise={0} />
          <div className="flex justify-between gap-4 border-t border-hairline pt-4">
            <div>
              <p className="text-lg font-semibold">{text.total}</p>
              <p className="text-ink-3">
                {text.sameTotal(existing.masterVersion)}
              </p>
            </div>
            <p className="text-lg font-semibold">₹0</p>
          </div>
          <p className="rounded-2xl bg-saathi-tint px-4 py-3 text-saathi">
            {text.alreadyNote(existing.nameEn, existing.masterVersion)}
          </p>
        </>
      )}
      {estimate && !existing && (
        <>
          <CostRow
            title={text.scriptRow(translated.join(" and ") || "English")}
            detail={
              translated.length > 0
                ? text.characters(estimate.script.chars)
                : text.englishOnly
            }
            paise={estimate.script.paise}
          />
          <CostRow
            title={text.checkRow}
            detail={text.characters(estimate.check.chars)}
            paise={estimate.check.paise}
          />
          <CostRow
            title={text.clipsRow}
            detail={text.clipsDetail(
              voices.length,
              languages.length,
              estimate.clips.chars,
            )}
            paise={estimate.clips.paise}
          />
          <div className="flex justify-between gap-4 border-t border-hairline pt-4">
            <div>
              <p className="text-lg font-semibold">{text.total}</p>
              <p className="text-ink-3">{text.gst}</p>
            </div>
            <p className="text-lg font-semibold">₹{estimate.totalRupees}</p>
          </div>
          <p className="rounded-2xl bg-canvas px-4 py-3 text-ink-2">
            {text.costNote}
            {capPaise !== undefined && ` ${text.capNote(capPaise / 100)}`}
          </p>
        </>
      )}
    </SideCard>
  );
}

export function DoctorSelect({
  id,
  surgeons,
  value,
  disabled,
  onChange,
}: {
  id: string;
  surgeons: Doctor[];
  value: number | undefined;
  disabled: boolean;
  onChange: (surgeonId: number | undefined) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-semibold">
        {text.doctorLabel}
      </label>
      <select
        id={id}
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) =>
          onChange(e.target.value === "" ? undefined : Number(e.target.value))
        }
        aria-describedby={`${id}-help`}
        className={`min-h-16 rounded-2xl border-[1.5px] border-hairline bg-surface px-5 py-3 text-xl ${focus}`}
      >
        <option value="">{text.doctorPick}</option>
        {surgeons.map((surgeon) => (
          <option key={surgeon.id} value={surgeon.id}>
            {[surgeon.name, surgeon.department].filter(Boolean).join(" · ")}
          </option>
        ))}
      </select>
      <p id={`${id}-help`} className="text-ink-3">
        {text.doctorHelp}
      </p>
    </div>
  );
}

export function ProceduresNew({ me }: { me: StaffMe }) {
  const navigate = useNavigate();
  const nameId = useId();
  const fileId = useId();
  const doctorId = useId();
  const [setup, setSetup] = useState<ProceduresSetup | undefined>();
  const [surgeons, setSurgeons] = useState<Doctor[]>([]);
  const [doctorsFailed, setDoctorsFailed] = useState(false);
  const [surgeonId, setSurgeonId] = useState<number | undefined>();
  const [name, setName] = useState("");
  const [sheet, setSheet] = useState<SheetInfo | undefined>();
  const [reading, setReading] = useState(false);
  const [languages, setLanguages] = useState<Language[]>(ALL_LANGUAGES);
  const [voices, setVoices] = useState<Voice[]>(ALL_VOICES);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setSetup(await getProceduresSetup(controller.signal));
      } catch (err) {
        if (!controller.signal.aborted) console.error(err);
      }
    };
    const loadDoctors = async () => {
      try {
        const people = await getStaffPeople(controller.signal);
        setSurgeons(people.people.filter((p) => p.role === "surgeon"));
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Doctor list did not load:", err);
        setDoctorsFailed(true);
      }
    };
    void load();
    void loadDoctors();
    return () => controller.abort();
  }, []);

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setReading(true);
    setError(undefined);
    try {
      const info = await uploadSheet(file);
      setSheet(info);
      // A name filled in from the last sheet's match belongs to that sheet, so a new sheet starts without it.
      if (info.existing) setName(info.existing.nameEn);
      else if (sheet?.existing) setName("");
    } catch (err) {
      if (err instanceof RefusedError) setError(err.message);
      else {
        console.error(err);
        setError(text.saveError);
      }
    } finally {
      setReading(false);
    }
  };

  const estimate =
    sheet && estimateRun({ sheetChars: sheet.characters, languages, voices });
  const overCap =
    estimate !== undefined &&
    setup !== undefined &&
    estimate.totalPaise > setup.capPaise;
  const keyless = setup?.mode === "keyless";

  const run = async () => {
    if (!sheet) return;
    if (!sheet.existing && !name.trim()) {
      setError(text.needName);
      return;
    }
    if (!sheet.existing && surgeonId === undefined) {
      setError(text.needDoctor);
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      if (sheet.existing) await reuseSheet(sheet.sha256);
      else if (surgeonId !== undefined)
        await generate({
          sha256: sheet.sha256,
          name: name.trim(),
          surgeonId,
          languages,
          voices,
        });
      navigate("/staff/procedures");
    } catch (err) {
      if (err instanceof RefusedError) setError(err.message);
      else {
        console.error(err);
        setError(text.saveError);
      }
      setBusy(false);
    }
  };

  const facts = sheet && [
    sheet.pages !== undefined && text.pages(sheet.pages),
    text.words(sheet.words),
    sheet.existing ? text.sameFile(sheet.existing.masterVersion) : text.justNow,
  ];

  const action = (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => void run()}
        disabled={
          busy ||
          !sheet ||
          languages.length === 0 ||
          voices.length === 0 ||
          (!sheet.existing && (keyless || overCap))
        }
        className={`${pill.primary} w-full font-semibold lg:w-fit`}
      >
        <Icon name="arrow" />
        {busy
          ? text.starting
          : sheet?.existing
            ? text.useVersion(sheet.existing.masterVersion)
            : text.generate(estimate?.totalRupees ?? 0)}
      </button>
      {error !== undefined && (
        <p role="alert" className="text-ramesh">
          {error}
        </p>
      )}
      {sheet && !sheet.existing && keyless && (
        <p className="font-semibold text-ramesh">{text.keyNotSet}</p>
      )}
      {sheet && !sheet.existing && overCap && setup && (
        <p className="font-semibold text-ramesh">
          {text.overCap(setup.capPaise / 100)}
        </p>
      )}
      <p className="text-ink-2">
        {sheet?.existing ? text.useNote : text.generateNote}
      </p>
    </div>
  );

  const cost = (
    <CostCard
      sheet={sheet}
      languages={languages}
      voices={voices}
      capPaise={setup?.capPaise}
    />
  );

  return (
    <ProceduresShell me={me} side={cost} sideOnPhone={false}>
      <Link
        to="/staff/procedures"
        className={`${chip} self-start px-4 text-ink-2 ${focus}`}
      >
        {text.allOperations}
      </Link>
      <Heading en={text.newTitle} other={text.newTitleHi} />
      <section className={`${card} gap-6 p-5 lg:p-8`}>
        <div className="flex flex-col gap-2">
          <label htmlFor={nameId} className="font-semibold">
            {text.nameLabel}
          </label>
          <input
            id={nameId}
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            disabled={sheet?.existing !== undefined}
            className={`min-h-16 rounded-2xl border-[1.5px] border-hairline bg-surface px-5 py-3 text-xl ${focus}`}
          />
          <p className="text-ink-3">{text.nameHelp}</p>
        </div>
        <DoctorSelect
          id={doctorId}
          surgeons={surgeons}
          value={sheet?.existing ? sheet.existing.doctor?.id : surgeonId}
          disabled={sheet?.existing !== undefined}
          onChange={setSurgeonId}
        />
        {doctorsFailed && (
          <p role="alert" className="text-ramesh">
            {copy.staff.loadError}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <p className="font-semibold">{text.sheetLabel}</p>
          <div className="flex flex-col gap-4 rounded-2xl border-[1.5px] border-dashed border-hairline bg-canvas p-5 lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1">
              {sheet ? (
                <>
                  <p className="text-lg font-semibold break-words">
                    {sheet.name}
                  </p>
                  <p className="text-ink-3">
                    {facts?.filter(Boolean).join(" · ")}
                  </p>
                </>
              ) : (
                <p className="text-ink-2">
                  {reading ? text.reading : text.chooseHelp}
                </p>
              )}
            </div>
            <label
              htmlFor={fileId}
              className={`${pill.secondary} w-fit cursor-pointer font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-saathi`}
            >
              <Icon name="repeat" />
              {sheet ? text.replace : text.choose}
              <input
                id={fileId}
                type="file"
                accept=".pdf,.docx,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="sr-only"
                disabled={reading || busy}
                onChange={(e) => void pick(e)}
              />
            </label>
          </div>
          <p className="text-ink-2">{text.sheetNote}</p>
          <a
            href="/api/procedures/example-sheet"
            download
            className={`w-fit text-saathi underline underline-offset-4 ${focus}`}
          >
            {text.example}
          </a>
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">
              {text.languagesLabel}
            </legend>
            <div className="flex flex-wrap gap-2">
              {ALL_LANGUAGES.map((language) => (
                <Toggle
                  key={language}
                  lang={language}
                  pressed={languages.includes(language)}
                  onClick={() =>
                    setLanguages(toggle(languages, language, ALL_LANGUAGES))
                  }
                >
                  {LANGUAGE_NAMES[language].native}
                </Toggle>
              ))}
            </div>
            <p className="text-ink-3">{text.languagesHelp}</p>
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">{text.voicesLabel}</legend>
            <div className="flex flex-wrap gap-2">
              {ALL_VOICES.map((voice) => (
                <Toggle
                  key={voice}
                  pressed={voices.includes(voice)}
                  onClick={() => setVoices(toggle(voices, voice, ALL_VOICES))}
                >
                  {text.voiceNames[voice]}
                </Toggle>
              ))}
            </div>
            <p className="text-ink-3">{text.voicesHelp}</p>
          </fieldset>
        </div>
        <div className="hidden xl:block">{action}</div>
      </section>
      <div className="flex flex-col gap-4 xl:hidden">
        {cost}
        {action}
      </div>
    </ProceduresShell>
  );
}
