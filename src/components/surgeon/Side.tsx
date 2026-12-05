import { useState } from "react";
import type { RecordView, TranscriptEntry } from "../../../shared/schema.ts";
import { markAnswered, RefusedError } from "../../api.ts";
import { copy } from "../../copy.ts";
import { Icon } from "../Icon.tsx";
import { card, pill } from "../styles.ts";
import {
  Both,
  clock,
  firstName,
  minutesBetween,
  sinceStart,
} from "./format.tsx";
import { EnglishLine, PlayButton } from "./RecordParts.tsx";
import { PLAY_ALL, type Clips } from "./useClips.ts";

const text = copy.surgeon;

export function clipsInOrder(record: RecordView): string[] {
  return record.transcript.flatMap((entry) =>
    entry.kind === "patient" && entry.clip && !entry.takenBack
      ? [entry.clip]
      : [],
  );
}

export function QuestionsCard({
  record,
  token,
  onSaved,
}: {
  record: RecordView;
  token: string;
  onSaved: () => void;
}) {
  const { language, startedAt } = record.session;
  const [saving, setSaving] = useState<number | undefined>();
  const [error, setError] = useState<string | undefined>();

  const answered = async (id: number) => {
    setSaving(id);
    setError(undefined);
    try {
      await markAnswered(token, id);
      onSaved();
    } catch (err) {
      console.error("Could not save the answered question", err);
      setError(err instanceof RefusedError ? err.message : text.saveError);
    } finally {
      setSaving(undefined);
    }
  };

  return (
    <section className={`${card} gap-4 p-6`}>
      <h2 className="flex items-center gap-3 font-semibold text-saathi">
        <span className="grid size-10 place-items-center rounded-full bg-saathi-tint">
          <Icon name="bookmark" />
        </span>
        <Both text={text.questions} language={language} />
      </h2>
      {record.questions.length === 0 ? (
        <p className="text-ink-2">{text.noQuestions}</p>
      ) : (
        <ul className="flex flex-col gap-5">
          {record.questions.map((q) => (
            <li key={q.id} className="flex flex-col gap-2">
              <p lang={language} className="text-xl font-medium">
                “{q.text}”
              </p>
              <EnglishLine
                english={q.english}
                language={language}
                keyless={record.keyless}
                machine={q.machine}
              />
              <p className="text-ink-3">
                {q.answeredAt
                  ? text.answeredBy(q.answeredBy ?? "", clock(q.answeredAt))
                  : text.notAnswered(sinceStart(q.at, startedAt))}
              </p>
              {!q.answeredAt && record.canAct && (
                <button
                  type="button"
                  disabled={saving !== undefined}
                  onClick={() => void answered(q.id)}
                  data-tour="answered"
                  className={`${pill.secondary} self-start py-2.5 text-lg`}
                >
                  <Icon name="user" />
                  {text.answeredButton}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-ramesh">
          {error}
        </p>
      )}
    </section>
  );
}

function Entry({
  entry,
  record,
  clips,
}: {
  entry: TranscriptEntry;
  record: RecordView;
  clips: Clips;
}) {
  const { language, startedAt, patientName, guardianName, consentPath } =
    record.session;
  const speaker = firstName(
    consentPath !== "self" && guardianName ? guardianName : patientName,
  );
  if (entry.kind === "saathi")
    return (
      <li className="flex flex-col gap-1 px-4 py-3">
        <p className="font-semibold text-saathi">
          <Both text={text.saathi} language={language} />
        </p>
        <p lang={language} className="text-lg">
          {entry.text}
        </p>
        {language !== "en" && <p className="text-ink-2">{entry.english}</p>}
      </li>
    );
  if (entry.kind === "patient")
    return (
      <li className="flex flex-col gap-1 rounded-2xl bg-ramesh-pale px-4 py-3">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold text-ramesh">{speaker}</span>
          <span className="text-ink-3">
            {entry.inPerson ? clock(entry.at) : sinceStart(entry.at, startedAt)}
          </span>
          {entry.assistedBy && (
            <span className="text-ink-3">
              · {text.assisted(entry.assistedBy)}
            </span>
          )}
        </p>
        <p lang={language} className="text-lg">
          {entry.text}
        </p>
        <EnglishLine
          english={entry.english}
          language={language}
          keyless={record.keyless}
          machine={entry.machine}
        />
        {entry.takenBack && <p className="text-ink-3">{text.takenBack}</p>}
        {entry.clip && (
          <PlayButton url={entry.clip} language={language} clips={clips} />
        )}
      </li>
    );
  if (entry.kind === "identity")
    return (
      <li className="flex flex-col gap-1 rounded-2xl bg-ramesh-pale px-4 py-3">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold text-ramesh">{speaker}</span>
          <span className="text-ink-3">{sinceStart(entry.at, startedAt)}</span>
        </p>
        <p lang={language} className="text-lg">
          {entry.text}
        </p>
        <p className="text-ink-2">
          {text.identityLine(entry.codeShown, entry.matched)}
        </p>
        {entry.clip && (
          <PlayButton url={entry.clip} language={language} clips={clips} />
        )}
      </li>
    );
  if (entry.kind === "tapped")
    return (
      <li className="flex flex-col gap-1 rounded-2xl bg-ramesh-pale px-4 py-3">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold text-ramesh">{speaker}</span>
          <span className="text-ink-3">{sinceStart(entry.at, startedAt)}</span>
          {entry.assistedBy && (
            <span className="text-ink-3">
              · {text.assisted(entry.assistedBy)}
            </span>
          )}
        </p>
        <p className="text-lg">{text.tappedLine(entry.labels.length)}</p>
        {entry.labels.length > 0 && (
          <p className="text-ink-2">
            {entry.labels.map((label) => label.en).join(", ")}
          </p>
        )}
      </li>
    );
  if (entry.kind === "stopped" || entry.kind === "declined")
    return (
      <li className="px-4 py-3 font-semibold text-ink-2">
        {(entry.kind === "stopped" ? text.stoppedLine : text.declinedLine)(
          sinceStart(entry.at, startedAt),
        )}
      </li>
    );
  return (
    <li className="flex flex-col gap-1 px-4 py-3">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold">{entry.by}</span>
        <span className="text-ink-3">{clock(entry.at)}</span>
      </p>
      {entry.kind === "discussed" ? (
        <p className="text-lg">
          {entry.label.en}: {text.discussedLine.en}.
          {language !== "en" && (
            <span lang={language} className="block text-ink-2">
              {entry.label[language]}: {text.discussedLine[language]}
            </span>
          )}
        </p>
      ) : (
        <p className="text-lg">
          {text.answeredLine} <span lang={language}>“{entry.question}”</span>
        </p>
      )}
    </li>
  );
}

function Group({
  title,
  entries,
  record,
  clips,
}: {
  title: { hi: string; te: string; en: string };
  entries: TranscriptEntry[];
  record: RecordView;
  clips: Clips;
}) {
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="border-t border-hairline px-4 pt-3 font-semibold text-ink-2">
        <Both text={title} language={record.session.language} />
      </h3>
      <ol className="flex flex-col gap-2">
        {entries.map((entry, i) => (
          <Entry key={i} entry={entry} record={record} clips={clips} />
        ))}
      </ol>
    </div>
  );
}

export function PlayAll({
  record,
  clips,
  className = "",
}: {
  record: RecordView;
  clips: Clips;
  className?: string;
}) {
  const urls = clipsInOrder(record);
  if (urls.length === 0) return null;
  const on = clips.playing === PLAY_ALL;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => clips.playAll(urls)}
      className={`${pill.primary} ${className}`}
    >
      <Icon name={on ? "stop" : "play"} />
      <Both
        text={on ? text.stop : text.playAll}
        language={record.session.language}
      />
    </button>
  );
}

export function TranscriptCard({
  record,
  clips,
}: {
  record: RecordView;
  clips: Clips;
}) {
  const { language, startedAt, finishedAt } = record.session;
  const inPerson = record.transcript.filter(
    (e) =>
      e.kind === "discussed" ||
      e.kind === "answered" ||
      (e.kind === "patient" && e.inPerson),
  );
  const withSaathi = record.transcript.filter((e) => !inPerson.includes(e));
  return (
    <section className={`${card} gap-3 py-5`}>
      <h2 className="flex flex-wrap items-baseline gap-x-2 px-5 font-semibold">
        <Both text={text.transcript} language={language} />
        {startedAt && (
          <span className="font-normal text-ink-2">
            · {clock(startedAt)}
            {finishedAt && `, ${minutesBetween(startedAt, finishedAt)} min`}
          </span>
        )}
      </h2>
      {record.transcript.length === 0 ? (
        <p className="px-5 text-ink-2">{text.noTranscript}</p>
      ) : (
        <div className="flex flex-col gap-3 px-1 xl:max-h-[70dvh] xl:overflow-y-auto">
          <Group
            title={text.inPerson}
            entries={inPerson}
            record={record}
            clips={clips}
          />
          <Group
            title={text.withSaathi}
            entries={withSaathi}
            record={record}
            clips={clips}
          />
        </div>
      )}
      <PlayAll
        record={record}
        clips={clips}
        className="mx-5 hidden xl:inline-flex"
      />
    </section>
  );
}
