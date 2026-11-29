import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import type { RecordView, StaffMe } from "../../shared/schema.ts";
import { getRecord, getStaffMe, RefusedError } from "../api.ts";
import { StaffTopBar } from "../components/RequireStaff.tsx";
import { focus } from "../components/styles.ts";
import { RecordHeader } from "../components/surgeon/RecordHeader.tsx";
import { PartCard } from "../components/surgeon/RecordParts.tsx";
import {
  PlayAll,
  QuestionsCard,
  TranscriptCard,
  clipsInOrder,
} from "../components/surgeon/Side.tsx";
import {
  CloseCard,
  ClosedCard,
  type Stroke,
} from "../components/surgeon/Signing.tsx";
import { useClips } from "../components/surgeon/useClips.ts";
import { TopBar } from "../components/TopBar.tsx";
import { copy } from "../copy.ts";
import { Notice } from "./Notice.tsx";

const text = copy.surgeon;
const CONTEXT = `${text.context} · ${text.contextNote}`;

// Loads the record by the surgeon link token; reload() fetches it again after every save.
export function useRecord(token: string) {
  const [record, setRecord] = useState<RecordView | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setRecord(await getRecord(token, controller.signal));
        setError(undefined);
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof RefusedError) {
          setError(text.gone);
          return;
        }
        console.error("Could not load the record", err);
        setError(text.loadError);
      }
    };
    void load();
    return () => controller.abort();
  }, [token, loads]);

  const reload = useCallback(() => setLoads((n) => n + 1), []);
  return { record, error, reload };
}

// S17: parts with points still to discuss come first; the rest keep the order Saathi used.
function partsOpenFirst(record: RecordView) {
  const open = (part: RecordView["parts"][number]) =>
    part.points.some((p) => p.status === "to_discuss") ? 0 : 1;
  return [...record.parts].sort((a, b) => open(a) - open(b));
}

// Skipped until it is needed, so a demo record makes no request that answers 401 in the console.
function useSignedIn(skip: boolean): StaffMe | undefined {
  const [me, setMe] = useState<StaffMe | undefined>();
  useEffect(() => {
    if (skip) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        setMe(await getStaffMe(controller.signal));
      } catch (err) {
        if (!controller.signal.aborted)
          console.error("Could not check the sign-in", err);
      }
    };
    void load();
    return () => controller.abort();
  }, [skip]);
  return me;
}

// The surgeon's screen for one conversation (Figma 6 to 9). The demo tour renders it with a demo session's token and
// the signatures it draws.
export function SurgeonRecord({
  token,
  tour,
}: {
  token: string;
  tour?: { autographs: { patient?: Stroke[]; surgeon?: Stroke[] } };
}) {
  const { record, error, reload } = useRecord(token);
  // A demo session acts as its surgeon with no sign-in, so it makes no staff check either.
  const me = useSignedIn(
    tour !== undefined || record === undefined || record.session.demo,
  );
  const clips = useClips();
  const [activePoint, setActivePoint] = useState<string | undefined>();

  const top = me ? (
    <StaffTopBar me={me} context={CONTEXT} help={copy.surgeon.help} />
  ) : (
    <TopBar language="en" context={CONTEXT} hospital={record?.hospital} />
  );

  if (error === text.gone)
    return (
      <Notice title={copy.badLink} text={text.goneLead} context={CONTEXT} />
    );
  if (!record)
    return (
      <div className="min-h-dvh">
        {top}
        <main className="mx-auto max-w-xl p-4 text-center lg:pt-16">
          <p role={error ? "alert" : "status"} className="text-body text-ink-2">
            {error ?? text.loading}
          </p>
        </main>
      </div>
    );

  const closed = record.session.closedAt !== undefined;
  const actions = {
    token,
    canAct: record.canAct,
    canListen: !record.keyless && !record.session.demo,
    onSaved: reload,
  };
  const hasClips = clipsInOrder(record).length > 0;

  return (
    <div className={`min-h-dvh ${hasClips ? "pb-28 xl:pb-0" : ""}`}>
      {top}
      <div className="mx-auto flex max-w-[1440px] flex-col gap-4 px-4 pt-4 pb-8 lg:gap-6 lg:px-16 lg:py-8 xl:grid xl:grid-cols-[minmax(0,1fr)_400px] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-x-8">
        <main className="order-1 flex min-w-0 flex-col gap-4 lg:gap-6">
          <RecordHeader
            record={record}
            onRefresh={closed ? undefined : reload}
          />
          {!record.canAct && !closed && (
            <p className="rounded-2xl bg-saathi-tint px-4 py-3 text-saathi">
              {text.signInToAct}{" "}
              <Link
                to={`/staff/sign-in?next=${encodeURIComponent(`/summary/${token}`)}`}
                className={`font-semibold underline underline-offset-4 ${focus}`}
              >
                {text.signIn}
              </Link>
            </p>
          )}
          {partsOpenFirst(record).map((part) => (
            <PartCard
              key={part.id}
              part={part}
              record={record}
              actions={actions}
              clips={clips}
              activePoint={activePoint}
              onActivePoint={setActivePoint}
            />
          ))}
        </main>
        <aside className="contents xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:flex xl:flex-col xl:gap-6">
          <div className="order-2">
            <QuestionsCard record={record} token={token} onSaved={reload} />
          </div>
          <div className="order-4">
            <TranscriptCard record={record} clips={clips} />
          </div>
        </aside>
        <div className="order-3 flex flex-col gap-4 xl:col-start-1 xl:row-start-2 xl:gap-6">
          {closed && <ClosedCard record={record} token={token} />}
          {!closed && record.canAct && (
            <CloseCard
              record={record}
              token={token}
              surgeonName={record.actor ?? ""}
              autographs={tour?.autographs}
              onClosed={reload}
            />
          )}
          <p className="border-t border-hairline pt-4 font-semibold text-ink-2">
            {text.notConsent}
          </p>
        </div>
      </div>
      {hasClips && (
        <div className="fixed inset-x-3 bottom-3 z-10 flex justify-center rounded-[32px] border border-surface/90 bg-surface/80 p-3 shadow-dock backdrop-blur-[24px] xl:hidden">
          <PlayAll record={record} clips={clips} className="w-full" />
        </div>
      )}
    </div>
  );
}

export function Summary() {
  const { token = "" } = useParams();
  return <SurgeonRecord token={token} />;
}
