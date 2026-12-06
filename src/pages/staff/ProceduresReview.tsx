import { useContext, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import type {
  Language,
  Review,
  ReviewLine,
  StaffMe,
} from "../../../shared/schema.ts";
import { RefusedError } from "../../api.ts";
import { Icon } from "../../components/Icon.tsx";
import { card, chip, focus, pill } from "../../components/styles.ts";
import { copy } from "../../copy.ts";
import { InTour } from "../../tour/context.ts";
import {
  ConflictError,
  editLine,
  getReview,
  keepWords,
  makeLive,
  recallLine,
  sendToDoctor,
} from "../../procedures-api.ts";
import { useAutoRefresh } from "../../useAutoRefresh.ts";
import {
  Chip,
  Heading,
  LANGUAGE_NAMES,
  longDate,
  ProceduresShell,
  shortDate,
  SideCard,
} from "./ProceduresParts.tsx";

const text = copy.procedures;
const DONE_MS = 6000;
const LANGUAGES: Language[] = ["hi", "te", "en"];

const isLanguage = (value: string | undefined): value is Language =>
  LANGUAGES.includes(value as Language);

function CheckChip({ line }: { line: ReviewLine }) {
  if (line.withDoctor) return <Chip tone="review">{text.withDoctor}</Chip>;
  if (line.check === "changed")
    return <Chip tone="review">{text.changed}</Chip>;
  if (line.check === "to_check")
    return <Chip tone="neutral">{text.toCheck}</Chip>;
  return (
    <Chip tone="live">
      {line.editedBy ? `${text.match} · ${text.edited}` : text.match}
    </Chip>
  );
}

function Column({
  label,
  lang,
  children,
}: {
  label: string;
  lang?: Language;
  children: string;
}) {
  // In the tour the screen is scrolled to one line, away from the column headings, so each column names itself.
  const tour = useContext(InTour);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p
        className={`text-sm font-semibold text-ink-3 ${tour ? "" : "lg:hidden"}`}
      >
        {label}
      </p>
      <p lang={lang} className="text-lg break-words text-ink-2">
        {children}
      </p>
    </div>
  );
}

type LineActions = {
  role: StaffMe["role"];
  surgeons: string[];
  open: boolean;
  playing: boolean;
  busy: boolean;
  error: string | undefined;
  editing: string | undefined;
  onListen: () => void;
  onEdit: () => void;
  onDraft: (draft: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onDoctor: () => void;
  onTakeBack: () => void;
  onKeep: () => void;
};

function LineCard({
  line,
  language,
  scriptColumn,
  target,
  actions,
}: {
  line: ReviewLine;
  language: Language;
  scriptColumn: string;
  target: boolean;
  actions: LineActions;
}) {
  const blocked = line.check === "changed" || line.withDoctor;
  const flagged = blocked || line.check === "to_check";
  const names = LANGUAGE_NAMES[language];
  const editing = actions.editing !== undefined;
  const waitingOnDoctor = line.withDoctor && actions.role === "counselor";
  return (
    <article
      data-line-key={line.key}
      tabIndex={target ? -1 : undefined}
      className={`flex flex-col gap-4 rounded-2xl p-4 lg:p-5 ${blocked ? "border-[1.5px] border-ramesh bg-ramesh-pale" : "bg-canvas"} ${target ? "ring-3 ring-saathi ring-offset-4 ring-offset-surface" : ""}`}
    >
      <header className="flex flex-wrap items-center gap-3">
        <h3 className="mr-auto font-semibold">{line.label}</h3>
        {actions.open && !flagged && !editing && (
          <button
            type="button"
            onClick={actions.onEdit}
            className={`cursor-pointer text-saathi underline underline-offset-4 ${focus}`}
          >
            {text.editLine}
          </button>
        )}
        {line.clip ? (
          <button
            type="button"
            onClick={actions.onListen}
            className={`${chip} cursor-pointer px-4 ${focus}`}
          >
            <Icon name={actions.playing ? "pause" : "play"} />
            {text.listen}
          </button>
        ) : (
          line.spoken && <span className="text-ink-3">{text.noClip}</span>
        )}
        <CheckChip line={line} />
      </header>
      <div className="grid gap-3 lg:grid-cols-3 lg:gap-5">
        <Column label={text.masterColumn} lang="en">
          {line.masterText}
        </Column>
        {editing ? (
          <div className="flex flex-col gap-2">
            <label
              htmlFor={`line-${line.id}`}
              className="text-sm font-semibold text-ink-3"
            >
              {text.editLabel(names.en)}
            </label>
            <textarea
              id={`line-${line.id}`}
              lang={language}
              rows={4}
              maxLength={1000}
              value={actions.editing}
              onChange={(e) => actions.onDraft(e.target.value)}
              className={`rounded-2xl border-[1.5px] border-hairline bg-surface px-4 py-3 text-lg ${focus}`}
            />
          </div>
        ) : (
          <Column label={scriptColumn} lang={language}>
            {line.text}
          </Column>
        )}
        <Column label={text.backColumn} lang="en">
          {line.backText ?? text.noBack}
        </Column>
      </div>
      {actions.open && (flagged || editing || actions.error) && (
        <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4 lg:flex-row lg:items-center">
          {waitingOnDoctor && !actions.busy && !actions.error ? (
            <div className="flex flex-1 flex-col gap-2 text-ramesh">
              {line.note && <p>{line.note}</p>}
              <p>{text.doctorWaiting(actions.surgeons)}</p>
            </div>
          ) : (
            <p
              className={`flex-1 ${blocked ? "text-ramesh" : "text-ink-2"}`}
              role={actions.error ? "alert" : undefined}
            >
              {actions.busy ? text.checking : (actions.error ?? line.note)}
            </p>
          )}
          <div className="flex flex-col gap-3 sm:flex-row">
            {editing ? (
              <>
                <button
                  type="button"
                  disabled={actions.busy || !actions.editing?.trim()}
                  onClick={actions.onSave}
                  className={`${pill.primary} font-semibold`}
                >
                  <Icon name="arrow" />
                  {text.saveCheck}
                </button>
                <button
                  type="button"
                  disabled={actions.busy}
                  onClick={actions.onCancel}
                  className={`${pill.secondary} font-semibold`}
                >
                  {text.cancel}
                </button>
              </>
            ) : (
              <>
                {waitingOnDoctor ? (
                  <button
                    type="button"
                    disabled={actions.busy}
                    onClick={actions.onTakeBack}
                    className={`${pill.secondary} font-semibold`}
                  >
                    <Icon name="repeat" />
                    {text.takeBack}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={actions.busy}
                    onClick={actions.onEdit}
                    className={`${pill.secondary} font-semibold`}
                  >
                    <Icon name="arrow" />
                    {text.editLine}
                  </button>
                )}
                {actions.role === "counselor" && !line.withDoctor && (
                  <button
                    type="button"
                    disabled={actions.busy}
                    onClick={actions.onDoctor}
                    className={`${pill.secondary} font-semibold`}
                  >
                    <Icon name="arrow" />
                    {text.sendDoctor}
                  </button>
                )}
                {actions.role === "surgeon" && line.withDoctor && (
                  <button
                    type="button"
                    disabled={actions.busy}
                    onClick={actions.onKeep}
                    className={`${pill.primary} font-semibold`}
                  >
                    <Icon name="arrow" />
                    {text.keepWords}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {(!actions.open || !flagged) &&
        line.note &&
        !editing &&
        !actions.error && <p className="text-ink-3">{line.note}</p>}
    </article>
  );
}

function Side({ review }: { review: Review }) {
  const { version } = review;
  const names = LANGUAGE_NAMES[version.language];
  return (
    <>
      <SideCard title={text.checkingTitle} hi={text.checkingTitleHi}>
        <ul className="flex list-disc flex-col gap-3 pl-5 text-lg text-ink-2 marker:text-saathi">
          {text
            .checkingPoints(names.en, text.medicalSample[version.language])
            .map((point) => (
              <li key={point}>{point}</li>
            ))}
        </ul>
      </SideCard>
      <SideCard title={text.versionCard}>
        <p className="text-lg font-semibold">
          {text.versionLine(names.en, version.version, version.masterVersion)}
        </p>
        {version.status === "review" && (
          <>
            <p className="text-ink-3">
              {text.madeAt(
                shortDate(version.createdAt),
                version.madeBy === "hand",
              )}
            </p>
            <p className="text-ink-2">
              {review.liveVersion === undefined
                ? text.noneYet(names.en)
                : text.stillHear(names.en, review.liveVersion, version.version)}
            </p>
          </>
        )}
        {version.status === "live" && version.approvedAt && (
          <>
            <p className="text-ink-3">
              {version.approvedBy
                ? text.liveAt(shortDate(version.approvedAt))
                : text.liveSince(shortDate(version.approvedAt))}
            </p>
            <p className="text-ink-2">{text.liveNote}</p>
          </>
        )}
        {version.status === "retired" && (
          <p className="text-ink-2">{text.retired}</p>
        )}
      </SideCard>
    </>
  );
}

export function ProceduresReview({
  me,
  given,
}: {
  me: StaffMe;
  given?: { review: Review; language: Language };
}) {
  const params = useParams();
  const language =
    given?.language ??
    (isLanguage(params.language) ? params.language : undefined);
  const procedureId = given
    ? String(given.review.procedure.id)
    : (params.id ?? "");
  const [loaded, setReview] = useState<Review | undefined>();
  const review = given?.review ?? loaded;
  const [failed, setFailed] = useState<string | undefined>();
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<{ id: number; draft: string }>();
  const [busy, setBusy] = useState<number | "live" | undefined>();
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [playing, setPlaying] = useState<number | undefined>();
  const [done, setDone] = useState<string | undefined>();
  const audio = useRef<HTMLAudioElement>(null);
  const approveNote = useId();
  const loading = useRef(false);
  // The surgeon's home links to one line of the version it was sent on, as ?version=<n>#<line key>.
  const target = useLocation().hash.slice(1);
  const versionParam = useSearchParams()[0].get("version");
  // Matched against the version number the server sends back, so "01" and "1.0" read as 1.
  const asked = versionParam ? String(Number(versionParam)) : undefined;
  const scrolledTo = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!language || given) return;
    const controller = new AbortController();
    const load = async () => {
      loading.current = true;
      try {
        setReview(
          await getReview(procedureId, language, asked, controller.signal),
        );
        setFailed(undefined);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof RefusedError) setFailed(text.notFound);
        else {
          console.error(error);
          setFailed(text.loadError);
        }
      } finally {
        if (!controller.signal.aborted) loading.current = false;
      }
    };
    void load();
    return () => controller.abort();
  }, [procedureId, language, asked, reload, given]);

  // Never while a line is open for editing or an action runs: a refresh would change the line under the person.
  const refresh = useAutoRefresh(
    language && !given
      ? (signal) => getReview(procedureId, language, asked, signal)
      : undefined,
    (fresh) => {
      const same =
        String(fresh.procedure.id) === procedureId &&
        fresh.version.language === language &&
        (asked === undefined || String(fresh.version.version) === asked);
      if (same) setReview(fresh);
    },
    () =>
      !loaded || loading.current || editing !== undefined || busy !== undefined,
  );

  // The lines load after the first paint, so the browser's own jump to the hash finds nothing; this runs once they are in.
  useEffect(() => {
    const at = target && [procedureId, language, asked, target].join("/");
    if (!at) {
      scrolledTo.current = undefined;
      return;
    }
    const shown =
      review !== undefined &&
      review.version.language === language &&
      (asked === undefined || String(review.version.version) === asked);
    if (!shown || scrolledTo.current === at) return;
    const line = document.querySelector<HTMLElement>(
      `[data-line-key="${CSS.escape(target)}"]`,
    );
    if (!line) return;
    scrolledTo.current = at;
    line.scrollIntoView({ block: "center" });
    line.focus({ preventScroll: true });
  }, [review, target, procedureId, language, asked]);

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(undefined), DONE_MS);
    return () => clearTimeout(timer);
  }, [done]);

  const act = async (
    key: number | "live",
    work: () => Promise<void>,
    said?: string,
  ) => {
    refresh.cancel();
    setBusy(key);
    setDone(undefined);
    setErrors((current) => ({ ...current, [key]: undefined }));
    try {
      await work();
      if (key === editing?.id) setEditing(undefined);
      setDone(said);
      setReload((n) => n + 1);
    } catch (error) {
      if (!(error instanceof RefusedError)) console.error(error);
      setErrors((current) => ({
        ...current,
        [key]: error instanceof RefusedError ? error.message : text.saveError,
      }));
      if (error instanceof ConflictError) {
        if (key === editing?.id) setEditing(undefined);
        setReload((n) => n + 1);
      }
    } finally {
      setBusy(undefined);
    }
  };

  const listen = async (line: ReviewLine) => {
    const element = audio.current;
    if (!element || !line.clip) return;
    if (playing === line.id) {
      element.pause();
      setPlaying(undefined);
      return;
    }
    element.src = line.clip;
    setPlaying(line.id);
    try {
      await element.play();
    } catch (error) {
      console.error(error);
      setPlaying(undefined);
    }
  };

  const back =
    me.role === "surgeon"
      ? { to: "/staff", label: copy.surgeon.home }
      : { to: "/staff/procedures", label: text.allOperations };

  if (!language || failed || !review)
    return (
      <ProceduresShell me={me} side={undefined} sideOnPhone={false}>
        <p role={failed ? "alert" : "status"} className="text-lg">
          {failed ?? (language ? text.loading : text.notFound)}
        </p>
        <Link to={back.to} className="text-saathi underline">
          {back.label}
        </Link>
      </ProceduresShell>
    );

  const { version } = review;
  const names = LANGUAGE_NAMES[language];
  const open = version.status === "review";
  const otherDoctor =
    me.role === "surgeon" && review.doctor?.id !== me.id
      ? review.doctor
      : undefined;
  // A version that went live while an action ran hides the line actions, so its refusal shows here instead.
  const refused = Object.values(errors).find(Boolean);
  const count = (test: (line: ReviewLine) => boolean) =>
    review.lines.filter(test).length;
  const counts = {
    match: count((l) => l.check === "match" && !l.withDoctor),
    blocked: count((l) => l.check === "changed" && !l.withDoctor),
    check: count((l) => l.check === "to_check" && !l.withDoctor),
    doctor: count((l) => l.withDoctor),
  };
  const from = text.fromMaster(
    names.en,
    version.version,
    version.masterVersion,
  );
  const scriptColumn =
    version.madeBy === "hand"
      ? names.native
      : text.generatedColumn(names.native);
  const made =
    version.madeBy === "hand"
      ? text.handDraft
      : version.approvedBy
        ? text.aiDraftApproved
        : text.aiDraft;

  return (
    <ProceduresShell me={me} side={<Side review={review} />}>
      <audio ref={audio} onEnded={() => setPlaying(undefined)} />
      <div
        role="status"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-10 flex justify-center"
      >
        {done && (
          <p className="rounded-2xl bg-ink px-5 py-3 text-lg text-surface shadow-lg">
            {done}
          </p>
        )}
      </div>
      <Heading
        en={
          open
            ? text.reviewTitle(names.en)
            : text.versionTitle(names.en, version.version)
        }
        other={language === "en" ? undefined : names.native}
        lang={language}
      />
      <p className="text-ink-3">
        {[review.procedure.nameEn, from, made].join(" · ")}
      </p>
      {open && otherDoctor && (
        <p className="text-ink-3">{text.onlyDoctor(otherDoctor.name)}</p>
      )}
      {refresh.failed && (
        <p className="text-ink-3">{copy.staff.refreshError}</p>
      )}
      {!open && refused && (
        <p role="alert" className="text-ramesh">
          {refused}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <nav aria-label={text.languagesNav} className="flex flex-wrap gap-2">
          {LANGUAGES.map((l) => (
            <Link
              key={l}
              to={["/staff/procedures", procedureId, l].join("/")}
              aria-current={l === language ? "page" : undefined}
              lang={l}
              className={`${chip} px-4 ${focus} ${l === language ? "border-saathi bg-saathi-tint text-saathi" : "text-ink-2"}`}
            >
              {LANGUAGE_NAMES[l].native}
            </Link>
          ))}
        </nav>
        <Link to={back.to} className={`${chip} px-4 text-ink-2 ${focus}`}>
          {back.label}
        </Link>
      </div>
      <section className={`${card} gap-4 p-4 lg:p-8`}>
        <div className="hidden grid-cols-3 gap-5 px-5 font-semibold text-ink-2 lg:grid">
          <p>{text.masterColumn}</p>
          <p lang={language}>{scriptColumn}</p>
          <p>{text.backColumn}</p>
        </div>
        {review.lines.map((line) => (
          <LineCard
            key={line.id}
            line={line}
            language={language}
            scriptColumn={scriptColumn}
            target={line.key === target}
            actions={{
              role: me.role,
              surgeons: review.surgeons,
              open: open && otherDoctor === undefined,
              playing: playing === line.id,
              busy: busy === line.id,
              error: errors[line.id],
              editing: editing?.id === line.id ? editing.draft : undefined,
              onListen: () => void listen(line),
              onEdit: () => setEditing({ id: line.id, draft: line.text }),
              onDraft: (draft) => setEditing({ id: line.id, draft }),
              onCancel: () => setEditing(undefined),
              onSave: () =>
                void act(line.id, () =>
                  editLine(line.id, editing?.draft.trim() ?? ""),
                ),
              onDoctor: () =>
                void act(
                  line.id,
                  () => sendToDoctor(line.id),
                  text.sentDone(line.label),
                ),
              onTakeBack: () =>
                void act(
                  line.id,
                  () => recallLine(line.id),
                  text.takenBackDone(line.label),
                ),
              onKeep: () =>
                void act(
                  line.id,
                  () => keepWords(line.id),
                  text.keptDone(line.label),
                ),
            }}
          />
        ))}
        {open && (
          <div className="flex flex-col gap-4 pt-2 lg:flex-row lg:items-center">
            {me.role === "counselor" && (
              <button
                type="button"
                disabled={
                  review.procedure.example ||
                  busy !== undefined ||
                  counts.blocked > 0 ||
                  counts.doctor > 0
                }
                onClick={() => void act("live", () => makeLive(version.id))}
                aria-describedby={approveNote}
                className={`${pill.primary} w-full shrink-0 font-semibold disabled:bg-ink-3 lg:w-fit`}
              >
                <Icon name="arrow" />
                {busy === "live"
                  ? text.makingLive
                  : text.approve(names.en, version.version)}
              </button>
            )}
            <p id={approveNote} className="text-ink-3">
              {text.counts(counts)}{" "}
              {review.procedure.example ? text.exampleStays : text.opensWhen}
            </p>
            {errors.live && (
              <p role="alert" className="text-ramesh">
                {errors.live}
              </p>
            )}
          </div>
        )}
        {version.approvedAt && version.status !== "review" && (
          <div className="flex gap-3 rounded-2xl bg-saathi-tint p-5 text-saathi">
            <span
              aria-hidden="true"
              className="mt-2 size-3 shrink-0 rounded-full bg-saathi"
            />
            <div>
              <p className="text-lg font-semibold">
                {version.approvedBy
                  ? text.approvedBy(
                      version.approvedBy,
                      longDate(version.approvedAt),
                    )
                  : text.liveSince(longDate(version.approvedAt))}
              </p>
              <p className="text-ink-2">
                {text.approvedDetail(
                  from,
                  version.sourceName ?? "",
                  review.lines.length,
                  count((l) => l.editedBy !== undefined),
                )}
              </p>
            </div>
          </div>
        )}
      </section>
    </ProceduresShell>
  );
}
