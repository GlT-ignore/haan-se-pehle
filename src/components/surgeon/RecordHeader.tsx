import type { RecordView } from "../../../shared/schema.ts";
import { copy } from "../../copy.ts";
import { Icon } from "../Icon.tsx";
import { focus } from "../styles.ts";
import { clock, minutesBetween, surgeryDay, whole } from "./format.tsx";

const text = copy.surgeon;

const dot = (items: (string | undefined)[]) =>
  items.filter((item): item is string => Boolean(item)).join("  ·  ");

// Figma 7, 8 and 9: who the patient is, the operation and the surgeon, and a recording chip that tells the truth.
export function RecordHeader({
  record,
  onRefresh,
}: {
  record: RecordView;
  onRefresh?: () => void;
}) {
  const s = record.session;
  const name =
    s.age === undefined ? s.patientName : `${s.patientName}, ${s.age}`;
  let voice: string = text.textOnly;
  if (s.voiceKept)
    voice = s.recordingStoppedAt
      ? text.voiceUntil(clock(s.recordingStoppedAt))
      : text.voiceKept;
  const chips = [
    voice,
    !s.voiceKept &&
      s.recordingStoppedAt &&
      text.stoppedChip(clock(s.recordingStoppedAt)),
    `${copy.counselor.sessionLabel} ${s.id}`,
    s.startedAt && text.started(clock(s.startedAt)),
    s.startedAt &&
      s.finishedAt &&
      text.finished(
        clock(s.finishedAt),
        minutesBetween(s.startedAt, s.finishedAt),
      ),
    s.identity && text.identityChip(s.identity.matched),
    s.assistedBy && text.assistedStart(s.assistedBy),
    s.demo ? text.demoChip : undefined,
  ].filter((chip): chip is string => Boolean(chip));
  const path = s.consentPath === "self" ? undefined : text.path[s.consentPath];

  return (
    <header className="flex gap-4 lg:gap-6">
      <img
        src="/illus/small-cuts.svg"
        alt=""
        className="size-16 shrink-0 rounded-2xl border border-hairline bg-surface p-2 shadow-card lg:size-20"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h1 className="text-title-sm font-semibold lg:text-title">{name}</h1>
        <p className="text-ink-2">
          {dot([
            s.mrn && whole(text.mrn(s.mrn)),
            s.sex && text.sex[s.sex],
            whole(text.speaker[s.language]),
          ])}
        </p>
        <p className="text-ink-2">
          {dot([
            s.procedure.nameEn,
            s.surgeryDate && whole(text.surgery(surgeryDay(s.surgeryDate))),
            s.surgeon && whole(s.surgeon),
          ])}
        </p>
        {path && (
          <p className="text-ink-2">
            {dot([
              path,
              s.guardianName &&
                (s.guardianRelation
                  ? `${s.guardianName} (${s.guardianRelation})`
                  : s.guardianName),
              s.pathReason,
            ])}
          </p>
        )}
        <ul className="mt-2 flex flex-wrap items-center gap-2">
          {chips.map((chip) => (
            <li
              key={chip}
              title={chip}
              className="max-w-full truncate rounded-full border border-hairline bg-surface px-3 py-0.5 text-sm font-semibold text-ink-2"
            >
              {chip}
            </li>
          ))}
          {onRefresh && (
            <li>
              <button
                type="button"
                onClick={onRefresh}
                className={`flex cursor-pointer items-center gap-1 px-2 py-0.5 text-sm font-semibold text-ink-2 underline underline-offset-4 ${focus}`}
              >
                <Icon name="repeat" />
                {text.refresh}
              </button>
            </li>
          )}
        </ul>
      </div>
    </header>
  );
}
