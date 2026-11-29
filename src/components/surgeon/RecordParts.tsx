import type { Language, RecordView } from "../../../shared/schema.ts";
import { copy } from "../../copy.ts";
import { Icon } from "../Icon.tsx";
import { card, focus } from "../styles.ts";
import { Both, clock, sinceStart } from "./format.tsx";
import { Recheck } from "./Recheck.tsx";
import type { Clips } from "./useClips.ts";

const text = copy.surgeon;

type Part = RecordView["parts"][number];
type Point = Part["points"][number];
type Words = NonNullable<Point["words"]>;

// Points with their own Figma illustration; the others get no tile.
const ART: Record<string, string> = {
  bleeding: "/illus/bleeding.svg",
  infection: "/illus/infection.svg",
  bile_leak: "/illus/bile.svg",
  open_cut: "/illus/cut.svg",
  keyhole: "/illus/small-cuts.svg",
};

const ORDER: Record<Point["status"], number> = {
  to_discuss: 0,
  said_back: 1,
  discussed: 1,
  covered: 2,
};

export function PlayButton({
  url,
  language,
  clips,
  time,
}: {
  url: string;
  language: Language;
  clips: Clips;
  time?: string;
}) {
  const on = clips.playing === url;
  return (
    <button
      type="button"
      onClick={() => clips.play(url)}
      aria-pressed={on}
      className={`inline-flex h-12 shrink-0 cursor-pointer items-center gap-2 self-start rounded-full border border-hairline bg-surface pr-5 pl-4 text-lg ${focus}`}
    >
      <Icon name={on ? "stop" : "play"} />
      <Both text={on ? text.stop : text.play} language={language} />
      {time && <span className="text-base text-ink-2">{time}</span>}
    </button>
  );
}

function StatusPill({
  status,
  language,
}: {
  status: Point["status"] | "saying";
  language: Language;
}) {
  const words = <Both text={text.status[status]} language={language} />;
  if (status === "to_discuss")
    return (
      <span className="shrink-0 rounded-full border-[1.5px] border-saathi px-3 py-0.5 font-semibold text-saathi">
        {words}
      </span>
    );
  if (status === "saying")
    return (
      <span className="shrink-0 rounded-full border-[1.5px] border-ramesh bg-ramesh-pale px-3 py-0.5 font-semibold text-ramesh">
        {words}
      </span>
    );
  if (status === "discussed")
    return (
      <span className="shrink-0 rounded-full border-[1.5px] border-ink-2 px-3 py-0.5 font-semibold text-ink-2">
        {words}
      </span>
    );
  return (
    <span className="flex shrink-0 items-center gap-2 font-semibold">
      <span aria-hidden="true" className="size-2 rounded-full bg-ink" />
      {words}
    </span>
  );
}

export function EnglishLine({
  english,
  language,
  keyless,
  machine,
}: {
  english: string | undefined;
  language: Language;
  keyless: boolean;
  machine: boolean;
}) {
  if (language === "en") return null;
  if (english)
    return (
      <>
        <p className="text-ink-2">“{english}”</p>
        {machine && <p className="text-sm text-ink-3">{text.machineEnglish}</p>}
      </>
    );
  return (
    <p className="text-sm text-ink-3">
      {keyless ? text.englishKeyless : text.englishMissing}
    </p>
  );
}

function Quote({
  words,
  caption,
  language,
  keyless,
  clips,
}: {
  words: Words;
  caption: string;
  language: Language;
  keyless: boolean;
  clips: Clips;
}) {
  return (
    <div className="flex flex-col gap-3 border-l-2 border-ramesh pl-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-ink-2">{caption}</p>
        <p lang={language} className="text-xl font-medium">
          “{words.text}”
        </p>
        <EnglishLine
          english={words.english}
          language={language}
          keyless={keyless}
          machine={words.machine}
        />
      </div>
      {words.clip && (
        <PlayButton url={words.clip} language={language} clips={clips} />
      )}
    </div>
  );
}

export type RecordActions = {
  token: string;
  canAct: boolean;
  canListen: boolean;
  onSaved: () => void;
};

function PointRow({
  part,
  point,
  record,
  actions,
  clips,
  active,
  onActive,
}: {
  part: Part;
  point: Point;
  record: RecordView;
  actions: RecordActions;
  clips: Clips;
  active: boolean;
  onActive: (open: boolean) => void;
}) {
  const { language, startedAt, patientName } = record.session;
  const name = patientName.split(/\s+/)[0];
  const art = ART[point.id];
  let caption = "";
  if (point.words)
    caption = point.words.inPerson
      ? text.afterTalk(clock(point.words.at))
      : point.words.secondTry
        ? text.secondTry(sinceStart(point.words.at, startedAt))
        : text.firstTry(sinceStart(point.words.at, startedAt));

  return (
    <li className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {art ? (
          <img
            src={art}
            alt=""
            className="size-10 shrink-0 rounded-xl border border-hairline bg-canvas p-1"
          />
        ) : (
          <span aria-hidden="true" className="size-10 shrink-0" />
        )}
        <h3 className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <span className="text-lg font-semibold">{point.label.en}</span>
          {language !== "en" && (
            <span lang={language} className="text-ink-2">
              {point.label[language]}
            </span>
          )}
        </h3>
        <StatusPill
          status={active ? "saying" : point.status}
          language={language}
        />
      </div>
      <div className="flex flex-col gap-3 lg:pl-[52px]">
        {point.words && (
          <Quote
            words={point.words}
            caption={caption}
            language={language}
            keyless={record.keyless}
            clips={clips}
          />
        )}
        {point.note && (
          <p className="text-ink-2">
            {text.yourNote(clock(point.note.at), point.note.by, name)}
          </p>
        )}
        {point.tapped && (
          <p className="text-ink-2">
            {point.status === "to_discuss" ? text.tapped : text.tappedEarlier}
          </p>
        )}
        {point.hint && (
          <p className="text-sm text-ink-3">
            {text.aiHint} <span lang={language}>“{point.hint}”</span>
          </p>
        )}
        {point.status === "to_discuss" && actions.canAct && (
          <Recheck
            token={actions.token}
            partId={part.id}
            pointId={point.id}
            language={language}
            name={name}
            canListen={actions.canListen}
            open={active}
            onOpen={onActive}
            onSaved={actions.onSaved}
          />
        )}
      </div>
    </li>
  );
}

export function PartCard({
  part,
  record,
  actions,
  clips,
  activePoint,
  onActivePoint,
}: {
  part: Part;
  record: RecordView;
  actions: RecordActions;
  clips: Clips;
  activePoint: string | undefined;
  onActivePoint: (key: string | undefined) => void;
}) {
  const language = record.session.language;
  const points = [...part.points].sort(
    (a, b) => ORDER[a.status] - ORDER[b.status],
  );
  const open = points.filter((p) => p.status !== "covered");
  const covered = points.filter((p) => p.status === "covered");
  let state: string = text.allTalkedThrough;
  if (!part.reached) state = text.notReached;
  else if (part.points.some((p) => p.status === "to_discuss"))
    state = text.toDiscussFirst;
  else if (!part.finished) state = text.inProgress;

  const row = (point: Point) => {
    const key = `${part.id}.${point.id}`;
    return (
      <PointRow
        key={point.id}
        part={part}
        point={point}
        record={record}
        actions={actions}
        clips={clips}
        active={activePoint === key}
        onActive={(on) => onActivePoint(on ? key : undefined)}
      />
    );
  };

  return (
    <section className={`${card} gap-5 p-5 lg:p-8`}>
      <h2 className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-xl font-semibold">{part.title.en}</span>
        {language !== "en" && (
          <span lang={language} className="text-ink-2">
            {part.title[language]}
          </span>
        )}
        <span className="text-ink-2">· {state}</span>
      </h2>
      {open.length > 0 && (
        <ul className="flex flex-col gap-5">{open.map(row)}</ul>
      )}
      {open.length > 0 && covered.length > 0 && (
        <hr className="border-hairline" />
      )}
      {covered.length > 0 && (
        <ul className="flex flex-col gap-5">{covered.map(row)}</ul>
      )}
    </section>
  );
}
