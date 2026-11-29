import { useContext, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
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
  editLine,
  getReview,
  keepWords,
  makeLive,
  sendToDoctor,
} from "../../procedures-api.ts";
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
  onKeep: () => void;
};

function LineCard({
  line,
  language,
  scriptColumn,
  actions,
}: {
  line: ReviewLine;
  language: Language;
  scriptColumn: string;
  actions: LineActions;
}) {
  const blocked = line.check === "changed" || line.withDoctor;
  const flagged = blocked || line.check === "to_check";
  const names = LANGUAGE_NAMES[language];
  const editing = actions.editing !== undefined;
  return (
    <article
      data-line-key={line.key}
      className={`flex flex-col gap-4 rounded-2xl p-4 lg:p-5 ${blocked ? "border-[1.5px] border-ramesh bg-ramesh-pale" : "bg-canvas"}`}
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
      {actions.open && (flagged || editing) && (
        <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4 lg:flex-row lg:items-center">
          <p
            className={`flex-1 ${blocked ? "text-ramesh" : "text-ink-2"}`}
            role={actions.error ? "alert" : undefined}
          >
            {actions.busy
              ? text.checking
              : (actions.error ??
                (line.withDoctor && actions.role === "counselor"
                  ? [line.note, text.doctorWaiting].filter(Boolean).join(" ")
                  : line.note))}
          </p>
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
                <button
                  type="button"
                  disabled={actions.busy}
                  onClick={actions.onEdit}
                  className={`${pill.secondary} font-semibold`}
                >
                  <Icon name="arrow" />
                  {text.editLine}
                </button>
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
      {(!actions.open || !flagged) && line.note && !editing && (
        <p className="text-ink-3">{line.note}</p>
      )}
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

// The demo tour hands over the hernia example's review, so nothing is fetched.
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
  const audio = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (!language || given) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        setReview(await getReview(procedureId, language, controller.signal));
        setFailed(undefined);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof RefusedError) setFailed(text.notFound);
        else {
          console.error(error);
          setFailed(text.loadError);
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [procedureId, language, reload, given]);

  const act = async (key: number | "live", work: () => Promise<void>) => {
    setBusy(key);
    setErrors((current) => ({ ...current, [key]: undefined }));
    try {
      await work();
      if (key === editing?.id) setEditing(undefined);
      setReload((n) => n + 1);
    } catch (error) {
      if (!(error instanceof RefusedError)) console.error(error);
      setErrors((current) => ({
        ...current,
        [key]: error instanceof RefusedError ? error.message : text.saveError,
      }));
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

  // The list of operations is the counselor's, so the surgeon goes back to their own patients.
  const back =
    me.role === "surgeon"
      ? { to: "/staff", label: copy.surgeon.homeTitle }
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
        <Link to={back.to} className={`${chip} px-4 text-ink-2 ${focus}`}>
          {back.label}
        </Link>
      </nav>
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
            actions={{
              role: me.role,
              open,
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
              onDoctor: () => void act(line.id, () => sendToDoctor(line.id)),
              onKeep: () => void act(line.id, () => keepWords(line.id)),
            }}
          />
        ))}
        {open && (
          <div className="flex flex-col gap-4 pt-2 lg:flex-row lg:items-center">
            {me.role === "counselor" && (
              <button
                type="button"
                disabled={
                  busy !== undefined || counts.blocked > 0 || counts.doctor > 0
                }
                onClick={() => void act("live", () => makeLive(version.id))}
                className={`${pill.primary} w-full shrink-0 font-semibold disabled:bg-ink-3 lg:w-fit`}
              >
                <Icon name="arrow" />
                {busy === "live"
                  ? text.makingLive
                  : text.approve(names.en, version.version)}
              </button>
            )}
            <p className="text-ink-3">
              {text.counts(counts)} {text.opensWhen}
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
