import { useEffect, useRef, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import {
  forVoice,
  type Language,
  type Part,
  type PatientView,
  type Voice,
} from "../../shared/schema.ts";
import {
  AlreadySavedError,
  getPatientView,
  RefusedError,
  REQUEST_TIMEOUT_MS,
  saveConsent,
  saveStartChoices,
} from "../api.ts";
import { Conversation, type Row } from "../components/Conversation.tsx";
import { AnswerButton, Dock, DockButton } from "../components/Dock.tsx";
import { Icon } from "../components/Icon.tsx";
import { LanguageChoice, VoiceChoice } from "../components/Choices.tsx";
import {
  SpeakerCard,
  SpeakerState,
  SpokenLine,
  WelcomeBand,
} from "../components/Saathi.tsx";
import { Shell } from "../components/Shell.tsx";
import { pill } from "../components/styles.ts";
import { TopBar } from "../components/TopBar.tsx";
import {
  SideCard,
  TopicCard,
  TopicState,
  TopicSteps,
  type Topic,
} from "../components/Topics.tsx";
import { copy, pair, type Tri } from "../copy.ts";
import {
  PlayerStatus,
  useClipPlayer,
  type ScriptLine,
  type Speech,
} from "../useClipPlayer.ts";

const text = copy.patient;

// Points with their own Figma illustration; every other point and part uses the plain sheet.
const ART: Record<string, string> = {
  bleeding: "/illus/bleeding.svg",
  infection: "/illus/infection.svg",
  bile_leak: "/illus/bile.svg",
  open_cut: "/illus/cut.svg",
  keyhole: "/illus/small-cuts.svg",
  about: "/illus/small-cuts.svg",
  risks: "/illus/bleeding.svg",
};
const NO_ART = "/illus/none.svg";
const SAMPLE_ID = "voice-sample";
const ANSWER_DELAY_MS = 600;

const art = (id: string) => ART[id] ?? NO_ART;

type Stage =
  { kind: "start" } | { kind: "record" } | { kind: "part"; at: number };

function partKey(token: string): string {
  return `hsp-part-${token}`;
}

// A reload restarts the part the patient was in; storage can be blocked, which only means starting from the first part.
function readPart(token: string): number {
  try {
    return Math.max(
      0,
      Math.trunc(Number(sessionStorage.getItem(partKey(token))) || 0),
    );
  } catch {
    return 0;
  }
}

function writePart(token: string, at: number) {
  try {
    sessionStorage.setItem(partKey(token), String(at));
  } catch (error) {
    console.error("Could not save the part index", error);
  }
}

function partScript(part: Part): ScriptLine[] {
  return [...part.lines, { ...part.ask, id: `${part.id}-ask` }];
}

export function Patient() {
  const { token = "" } = useParams();
  const [view, setView] = useState<PatientView | undefined>();
  const [error, setError] = useState<Tri | undefined>();

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setView(await getPatientView(token, controller.signal));
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Could not load the patient view", err);
        setError(err instanceof RefusedError ? text.linkGone : text.loadError);
      }
    };
    void load();
    return () => controller.abort();
  }, [token]);

  if (!view)
    return (
      <main className="grid min-h-dvh place-items-center p-4 text-center">
        {error === undefined ? (
          <p role="status" className="text-body text-ink-2">
            {pair(text.loading, "hi")}
          </p>
        ) : (
          <div
            role="alert"
            className="flex flex-col gap-2 text-body text-ink-2"
          >
            {copy.languages.map(({ id }) => (
              <p key={id} lang={id}>
                {error[id]}
              </p>
            ))}
          </div>
        )}
      </main>
    );
  return <Conversing token={token} view={view} />;
}

function Conversing({ token, view }: { token: string; view: PatientView }) {
  const { session, procedure, saathi } = view;
  const firstName = session.patientName.split(/\s+/)[0];
  const [language, setLanguage] = useState<Language>(session.language);
  const [voice, setVoice] = useState<Voice>(session.voice);
  const [stage, setStage] = useState<Stage>({ kind: "start" });
  const [recordOk, setRecordOk] = useState(session.recordOk);
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const startedAt = useRef(0);
  const recordShownAt = useRef(0);
  const startSaved = useRef(false);

  const speech: Speech = { language, voice };
  const player = useClipPlayer((line) => {
    if (line.id === SAMPLE_ID) return;
    const seconds = Math.round((Date.now() - startedAt.current) / 1000);
    setRows((current) =>
      current.some((row) => row.id === line.id)
        ? current
        : [...current, { id: line.id, line, seconds }],
    );
  });

  const recordScript: ScriptLine[] = [
    { ...saathi.intro, id: "intro" },
    { ...saathi.recordExplain, id: "record-explain" },
    { ...saathi.recordAsk, id: "record-ask" },
  ];

  // Start, Yes, No and Next part sit low on a phone, so each new screen opens at its top.
  const show = (next: Stage) => {
    setStage(next);
    window.scrollTo({ top: 0 });
  };

  const startPart = (at: number) => {
    const part = procedure.parts[at];
    if (!part) return;
    writePart(token, at);
    show({ kind: "part", at });
    player.start(partScript(part), 0, speech);
  };

  const begin = async () => {
    startedAt.current = Date.now();
    if (recordOk !== undefined) {
      startPart(Math.min(readPart(token), procedure.parts.length - 1));
      return;
    }
    show({ kind: "record" });
    recordShownAt.current = performance.now();
    player.start(recordScript, 0, speech);
    try {
      await saveStartChoices(token, speech);
      startSaved.current = true;
    } catch (err) {
      console.error(
        "Could not save the start choices; answer() sends them again",
        err,
      );
    }
  };

  const sample = player.lines[0]?.id === SAMPLE_ID;
  const sampling = sample && player.speaking ? voice : undefined;

  // Listen picks the voice it plays; changing either choice stops a sample, so it always matches the selection.
  const listen = (next: Voice) => {
    if (sampling === next) {
      player.stop();
      return;
    }
    setVoice(next);
    player.start([{ ...saathi.voiceSample, id: SAMPLE_ID }], 0, {
      language,
      voice: next,
    });
  };

  const choose = (change: () => void) => {
    change();
    if (sample) player.stop();
  };

  const resumeSaved = async () => {
    try {
      const saved = await getPatientView(
        token,
        AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      );
      setRecordOk(saved.session.recordOk);
      setSaveFailed(false);
      startPart(0);
    } catch (err) {
      console.error("Could not read the answer saved earlier", err);
      setSaveFailed(true);
    }
  };

  // The answer is final, and on a phone the second tap of a double tap on Start lands on the dock's Yes or No.
  const answer = async (ok: boolean) => {
    if (performance.now() - recordShownAt.current < ANSWER_DELAY_MS) return;
    player.stop();
    setSaving(true);
    try {
      if (!startSaved.current) {
        await saveStartChoices(token, speech);
        startSaved.current = true;
      }
      await saveConsent(token, ok);
      setRecordOk(ok);
      setSaveFailed(false);
      startPart(0);
    } catch (err) {
      if (err instanceof AlreadySavedError) await resumeSaved();
      else {
        console.error("Could not save the recording choice", err);
        setSaveFailed(true);
      }
    } finally {
      setSaving(false);
    }
  };

  const speaker = player.speaking
    ? SpeakerState.speaking
    : player.status === PlayerStatus.error
      ? SpeakerState.error
      : SpeakerState.ready;

  const partTopics: Topic[] = procedure.parts.map((part) => ({
    id: part.id,
    label: part.title,
    art: art(part.id),
    state: TopicState.coming,
  }));

  const saveAlert = saveFailed && (
    <p role="alert" className="text-body text-ink-2">
      {pair(text.saveError, language)}
    </p>
  );
  const top = (
    <TopBar
      language={language}
      context={pair(text.context, language)}
      person={firstName}
      recording={stage.kind === "part" ? recordOk : undefined}
    />
  );

  const screen = (side: ReactNode, main: ReactNode) => (
    <>
      <audio {...player.element} />
      <Shell top={top} side={side}>
        {main}
      </Shell>
    </>
  );

  if (stage.kind === "start")
    return screen(
      <>
        <SideCard title={text.beforeYouStart} language={language}>
          <Tips language={language} voice={voice} />
        </SideCard>
        <TopicCard
          title={text.inConversation}
          language={language}
          voice={voice}
          topics={partTopics}
        />
        <Questions language={language} />
        <NotConsent language={language} />
      </>,
      <>
        <section className="rounded-[30px] bg-bezel p-1.5">
          <div className="overflow-hidden rounded-3xl bg-surface shadow-speaker">
            <WelcomeBand language={language} />
            <div className="flex flex-col gap-4 p-5 lg:px-10 lg:py-8">
              <div>
                <h1
                  lang={language}
                  className="text-spoken-sm font-medium lg:text-spoken"
                >
                  {text.greeting(firstName)[language]}
                </h1>
                {language !== "en" && (
                  <p
                    lang="en"
                    className="text-xl leading-7 text-ink-2 lg:text-spoken-en"
                  >
                    {text.greeting(firstName).en}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <p lang={language} className="text-body">
                  {forVoice(text.explain, voice)[language]}
                </p>
                {language !== "en" && (
                  <p
                    lang="en"
                    className="text-xl leading-7 text-ink-2 lg:text-lg"
                  >
                    {text.explain.en}
                  </p>
                )}
              </div>
              {recordOk === undefined && (
                <>
                  <ChoiceGroup title={text.chooseLanguage} language={language}>
                    <LanguageChoice
                      value={language}
                      onChange={(next) => choose(() => setLanguage(next))}
                    />
                  </ChoiceGroup>
                  <ChoiceGroup title={text.chooseVoice} language={language}>
                    <VoiceChoice
                      language={language}
                      value={voice}
                      playing={sampling}
                      onChange={(next) => choose(() => setVoice(next))}
                      onListen={listen}
                    />
                    {sample && player.status === PlayerStatus.error && (
                      <p role="alert" className="text-ink-2">
                        {pair(text.voiceMissing, language)}
                      </p>
                    )}
                  </ChoiceGroup>
                </>
              )}
              <div className="xl:hidden">
                <Tips language={language} voice={voice} />
              </div>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => void begin()}
                  className={`${pill.primary} w-full lg:w-fit`}
                >
                  <Icon name="play" />
                  <span className="font-medium">{text.start[language]}</span>
                  {language !== "en" && (
                    <span className="text-base text-bezel">
                      {text.start.en}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </section>
        <div className="xl:hidden">
          <NotConsent language={language} />
        </div>
      </>,
    );

  const current = player.lines[player.index];

  if (stage.kind === "record")
    return screen(
      <>
        <TopicCard
          title={text.inConversation}
          language={language}
          voice={voice}
          topics={partTopics}
        />
        <SideCard title={text.recordingTitle} language={language}>
          <RecordNote language={language} long />
        </SideCard>
      </>,
      <>
        <PartLabel words={text.beforeWeStart} language={language} />
        <div className="relative">
          <SpeakerCard language={language} voice={voice} state={speaker}>
            {current && (
              <SpokenLine
                language={language}
                voice={voice}
                line={current}
                state={speaker}
                art={undefined}
              />
            )}
          </SpeakerCard>
          <Dock wide>
            <DockButton
              language={language}
              icon="repeat"
              words={text.repeat}
              onClick={player.repeat}
            />
            <AnswerButton
              language={language}
              words={text.yes}
              disabled={saving}
              onClick={() => void answer(true)}
            />
            <AnswerButton
              language={language}
              words={text.no}
              disabled={saving}
              onClick={() => void answer(false)}
            />
          </Dock>
        </div>
        <div aria-hidden="true" className="hidden h-[18px] lg:block" />
        {saveAlert}
        <section className="rounded-2xl border border-hairline bg-surface px-4 py-3 xl:hidden">
          <RecordNote language={language} long={false} />
        </section>
        <div className="hidden lg:block">
          <Conversation language={language} rows={rows} />
        </div>
        <div aria-hidden="true" className="h-[150px] shrink-0 lg:hidden" />
      </>,
    );

  const part = procedure.parts[stage.at];
  const done = player.status === PlayerStatus.done;
  const last = stage.at === procedure.parts.length - 1;
  const explaining = done ? -1 : player.index - 1;
  const pointTopics: Topic[] = part.points.map((point, i) => ({
    id: point.id,
    label: point.label,
    art: art(point.id),
    state:
      i === explaining
        ? TopicState.now
        : done || i < explaining
          ? TopicState.explained
          : TopicState.coming,
  }));
  const point = part.points[explaining];

  return screen(
    <>
      <TopicCard
        title={text.inPart}
        language={language}
        voice={voice}
        topics={pointTopics}
      />
      <Questions language={language} />
    </>,
    <>
      <PartLabel words={part.title} language={language} />
      <TopicSteps language={language} topics={pointTopics} />
      <div className="relative">
        <SpeakerCard language={language} voice={voice} state={speaker}>
          {current && (
            <SpokenLine
              language={language}
              voice={voice}
              line={current}
              state={speaker}
              art={art(point?.id ?? part.id)}
            />
          )}
        </SpeakerCard>
        <Dock wide={false}>
          <DockButton
            language={language}
            icon="repeat"
            words={text.repeat}
            onClick={player.repeat}
          />
          {player.status === PlayerStatus.error ? (
            <DockButton
              language={language}
              icon="play"
              words={text.tryAgain}
              primary
              onClick={player.repeat}
            />
          ) : done ? (
            !last && (
              <DockButton
                language={language}
                icon="arrow"
                words={text.nextPart}
                primary
                onClick={() => startPart(stage.at + 1)}
              />
            )
          ) : (
            <DockButton
              language={language}
              icon={player.speaking ? "pause" : "play"}
              words={player.speaking ? text.pause : text.play}
              primary
              onClick={player.togglePause}
            />
          )}
          {!(done && last) && (
            <DockButton
              language={language}
              icon="slower"
              words={text.slower}
              pressed={player.slow}
              onClick={player.toggleSlow}
            />
          )}
        </Dock>
      </div>
      <div aria-hidden="true" className="hidden h-[18px] lg:block" />
      <Conversation language={language} rows={rows} />
      <div aria-hidden="true" className="h-[150px] shrink-0 lg:hidden" />
    </>,
  );
}

function PartLabel({ words, language }: { words: Tri; language: Language }) {
  return (
    <h1 className="flex items-baseline gap-2.5 lg:gap-3">
      <span className="text-title-sm font-semibold lg:text-title">
        {words[language]}
      </span>
      {language !== "en" && <span className="text-ink-2">{words.en}</span>}
    </h1>
  );
}

function ChoiceGroup({
  title,
  language,
  children,
}: {
  title: Tri;
  language: Language;
  children: ReactNode;
}) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-3 flex gap-2">
        <span className="font-semibold">{title[language]}</span>
        {language !== "en" && <span className="text-ink-3">{title.en}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

// Two across in the laptop main column; stacked on a phone and in the laptop side card.
function Tips({ language, voice }: { language: Language; voice: Voice }) {
  return (
    <ul className="flex flex-col gap-2 lg:flex-row lg:gap-4 xl:flex-col xl:gap-2">
      {text.tips.map((tip) => (
        <li key={tip.en} className="flex-1 rounded-2xl bg-canvas px-4 py-3">
          <p lang={language} className="text-lg font-medium">
            {forVoice(tip, voice)[language]}
          </p>
          {language !== "en" && (
            <p lang="en" className="text-ink-2">
              {tip.en}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function Questions({ language }: { language: Language }) {
  return (
    <SideCard title={text.questionsTitle} language={language}>
      <p lang={language} className="text-body text-ink-2">
        {text.questionsEmpty[language]}
      </p>
      {language !== "en" && (
        <p lang="en" className="text-ink-2">
          {text.questionsEmpty.en}
        </p>
      )}
    </SideCard>
  );
}

function RecordNote({ language, long }: { language: Language; long: boolean }) {
  const lines = long
    ? [text.recordYes, text.recordNo]
    : [text.recordYesShort, text.recordNoShort];
  if (!long)
    return (
      <div className="flex flex-col gap-1">
        {lines.map((line) => (
          <div key={line.en}>
            <p lang={language} className="text-lg font-medium">
              {line[language]}
            </p>
            {language !== "en" && (
              <p lang="en" className="text-ink-2">
                {line.en}
              </p>
            )}
          </div>
        ))}
      </div>
    );
  return (
    <div className="flex flex-col gap-2">
      {lines.map((line) => (
        <div
          key={line.en}
          className="flex flex-col gap-0.5 rounded-2xl bg-canvas px-4 py-3"
        >
          <p lang={language} className="text-lg font-medium">
            {line[language]}
          </p>
          {language !== "en" && (
            <p lang="en" className="text-ink-2">
              {line.en}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function NotConsent({ language }: { language: Language }) {
  return (
    <p className="font-semibold text-ink-2">
      {pair(text.notConsent, language)}
    </p>
  );
}
