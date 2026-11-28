import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import {
  forVoice,
  type Confirmed,
  type DemoStart,
  type Heard,
  type Language,
  type Mode,
  type Part,
  type PatientView,
  type Voice,
} from "../../shared/schema.ts";
import {
  AlreadySavedError,
  confirmAnswer,
  getConfig,
  getPatientView,
  hearConsent,
  KeylessError,
  NoTurnsError,
  readbackUrl,
  RefusedError,
  REQUEST_TIMEOUT_MS,
  saveConsent,
  saveStartChoices,
  sendAnswer,
  type Spoken,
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
import { card, focus, pill } from "../components/styles.ts";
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
import { useListener, type Listened } from "../useListener.ts";
import { useScriptedListener } from "../useScriptedListener.ts";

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
const READBACK_ID = "readback";
const AGAIN_ID = "again";
const ANSWER_DELAY_MS = 600;
const WHY_TYPE = {
  silent: text.noVoice,
  blocked: text.noMic,
  error: text.notSent,
  misheard: text.misheard,
};

const art = (id: string) => ART[id] ?? NO_ART;

type Stage =
  { kind: "start" } | { kind: "record" } | { kind: "part"; at: number };

// The patient's turn: the recording question, a say-back of the part, or whether the read-back was right.
type Turn = "consent" | "answer" | "confirm";

type Phase =
  | { kind: "play" }
  | { kind: "wait"; turn: Turn; listening: boolean }
  | { kind: "type"; why: "silent" | "blocked" | "error" | "misheard" }
  | { kind: "check" }
  | { kind: "finished" };

type Pending = Extract<Heard, { heard: true }>;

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

// One line for the card and the conversation, while the clips play the prefix, the patient's words and the suffix.
function readbackLine(view: PatientView, transcript: string): Tri {
  const { readbackPrefix: before, readbackSuffix: after } = view.saathi;
  return {
    hi: `${before.hi} ${transcript} ${after.hi}`,
    te: `${before.te} ${transcript} ${after.te}`,
    en: `${before.en} ${transcript} ${after.en}`,
  };
}

export function Patient() {
  const { token = "" } = useParams();
  return <PatientSession token={token} />;
}

// The Play demo runs this same page with Ramesh's scripted replies, keyless, so no microphone or key is needed.
export function PatientSession({
  token,
  demo,
}: {
  token: string;
  demo?: DemoStart;
}) {
  const [view, setView] = useState<PatientView | undefined>();
  const [mode, setMode] = useState<Mode | undefined>(
    demo ? "keyless" : undefined,
  );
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
    // Without the setup the browser listens, which works with or without a key.
    const loadMode = async () => {
      try {
        setMode((await getConfig(controller.signal)).stt);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Could not read the setup; using browser speech", err);
        setMode("keyless");
      }
    };
    void load();
    if (!demo) void loadMode();
    return () => controller.abort();
  }, [token, demo]);

  if (!view || !mode)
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
  return <Conversing token={token} view={view} mode={mode} demo={demo} />;
}

function Conversing({
  token,
  view,
  mode: startMode,
  demo,
}: {
  token: string;
  view: PatientView;
  mode: Mode;
  demo: DemoStart | undefined;
}) {
  const { session, procedure, saathi } = view;
  const firstName = session.patientName.split(/\s+/)[0];
  const [mode, setMode] = useState(startMode);
  const [language, setLanguage] = useState<Language>(session.language);
  const [voice, setVoice] = useState<Voice>(session.voice);
  const [stage, setStage] = useState<Stage>({ kind: "start" });
  const [phase, setPhase] = useState<Phase>({ kind: "play" });
  const [recordOk, setRecordOk] = useState(session.recordOk);
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const [alert, setAlert] = useState<Tri | undefined>();
  const [pending, setPending] = useState<Pending | undefined>();
  const [covered, setCovered] = useState<string[]>([]);
  const [discuss, setDiscuss] = useState<string[]>([]);
  const [explained, setExplained] = useState(false);
  const [questions, setQuestions] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const startedAt = useRef(0);
  const recordShownAt = useRef(0);
  const confirmShownAt = useRef(0);
  const startSaved = useRef(false);
  const unclear = useRef(0);
  const unheard = useRef(0);
  const plays = useRef(0);
  // The turn Saathi listens for. A ref, not the phase, because the listener can answer before React renders the
  // phase listen() set (a browser with no speech API answers at once), and a tap clears it so a late answer is dropped.
  const waiting = useRef<Turn>(undefined);

  const speech: Speech = { language, voice };
  const seconds = () => Math.round((Date.now() - startedAt.current) / 1000);
  const player = useClipPlayer((line) => {
    if (line.id === SAMPLE_ID || line.id.startsWith(READBACK_ID)) return;
    setRows((current) =>
      current.some((row) => row.id === line.id)
        ? current
        : [
            ...current,
            { id: line.id, who: "saathi", line, seconds: seconds() },
          ],
    );
  });
  const listener = useListener((heard) => void onHeard(heard));
  const ramesh = useScriptedListener((heard) => void onHeard(heard));
  const ears = demo ? ramesh : listener;
  const navigate = useNavigate();
  // The part a scripted reply belongs to, and how many of its replies Ramesh has said.
  const partAt = useRef(0);
  const said = useRef<Record<string, number>>({});

  // A part with more turns than the script (a tap on "No, again") gets its last reply again.
  const scripted = (turn: Turn): string => {
    const replies = demo?.replies[language];
    if (!replies) return "";
    if (turn === "consent") return replies.consent;
    if (turn === "confirm") return replies.confirm;
    const id = procedure.parts[partAt.current]?.id ?? "";
    const answers = replies.parts[id] ?? [];
    const next = said.current[id] ?? 0;
    said.current[id] = next + 1;
    return answers[Math.min(next, answers.length - 1)] ?? "";
  };

  const addRow = (row: Row) => setRows((current) => [...current, row]);
  const sayYou = (words: string) =>
    addRow({
      id: `you-${++plays.current}`,
      who: "you",
      words,
      seconds: seconds(),
    });

  // Each play gets fresh line ids, so a line Saathi says twice (the ask after a re-explanation) shows twice.
  const play = (script: ScriptLine[], after?: () => void) => {
    const n = ++plays.current;
    setPhase({ kind: "play" });
    player.start(
      script.map((line) => ({ ...line, id: `${line.id}#${n}` })),
      0,
      speech,
      after,
    );
  };

  // A callback made before a switch to keyless still holds the old mode, so the switch gives the new one.
  const listen = (turn: Turn, using = mode) => {
    waiting.current = turn;
    if (turn === "confirm") confirmShownAt.current = performance.now();
    setPhase({ kind: "wait", turn, listening: true });
    if (demo) ramesh.say(scripted(turn));
    else listener.start(using, language);
  };

  const stopListening = () => {
    waiting.current = undefined;
    listener.cancel();
    ramesh.cancel();
  };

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
    partAt.current = at;
    stopListening();
    setPending(undefined);
    setCovered([]);
    setDiscuss([]);
    setExplained(false);
    setAlert(undefined);
    unclear.current = 0;
    unheard.current = 0;
    show({ kind: "part", at });
    play(partScript(part), () => {
      setExplained(true);
      listen("answer");
    });
  };

  const saveStart = async () => {
    if (startSaved.current) return;
    await saveStartChoices(token, speech);
    startSaved.current = true;
  };

  const begin = async () => {
    startedAt.current = Date.now();
    if (mode === "sarvam") listener.prime();
    if (recordOk !== undefined) {
      startPart(Math.min(readPart(token), procedure.parts.length - 1));
      return;
    }
    show({ kind: "record" });
    recordShownAt.current = performance.now();
    play(recordScript, () => listen("consent"));
    try {
      await saveStart();
    } catch (err) {
      console.error(
        "Could not save the start choices; they are sent again with the answer",
        err,
      );
    }
  };

  const sample = player.lines[0]?.id === SAMPLE_ID;
  const sampling = sample && player.speaking ? voice : undefined;

  // Listen picks the voice it plays; changing either choice stops a sample, so it always matches the selection.
  const listenSample = (next: Voice) => {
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

  const askConsent = () =>
    setPhase({ kind: "wait", turn: "consent", listening: false });

  // A 409 means another tab saved a choice: the start choices only (stay on the question, its buttons still work),
  // or the recording answer too (go on with it).
  const resumeSaved = async () => {
    try {
      const saved = await getPatientView(
        token,
        AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      );
      startSaved.current = true;
      if (saved.session.recordOk === undefined) {
        askConsent();
        return;
      }
      setRecordOk(saved.session.recordOk);
      startPart(0);
    } catch (err) {
      console.error("Could not read the answer saved earlier", err);
      setAlert(text.saveError);
      askConsent();
    }
  };

  const consented = (ok: boolean) => {
    setRecordOk(ok);
    sayYou((ok ? text.yes : text.no)[language]);
    startPart(0);
  };

  // A reply that is neither yes nor no gets the question once more; after that only the buttons are left.
  const unclearReply = (turn: "consent" | "confirm") => {
    if (unclear.current > 0) {
      setPhase({ kind: "wait", turn, listening: false });
      return;
    }
    unclear.current += 1;
    const ask =
      turn === "consent"
        ? { ...saathi.recordAsk, id: "record-ask" }
        : { ...saathi.readbackSuffix, id: `${READBACK_ID}-suffix` };
    play([ask], () => listen(turn));
  };

  // The answer is final, and on a phone the second tap of a double tap on Start lands on the dock's Yes or No.
  const tapConsent = async (ok: boolean) => {
    if (performance.now() - recordShownAt.current < ANSWER_DELAY_MS) return;
    stopListening();
    player.stop();
    setSaving(true);
    try {
      await saveStart();
      await saveConsent(token, ok);
      consented(ok);
    } catch (err) {
      console.error("Could not save the recording choice", err);
      if (err instanceof AlreadySavedError) await resumeSaved();
      else setAlert(text.saveError);
    } finally {
      setSaving(false);
    }
  };

  const part = stage.kind === "part" ? procedure.parts[stage.at] : undefined;
  const last = stage.kind === "part" && stage.at === procedure.parts.length - 1;

  const reexplain = (id: string): ScriptLine | undefined => {
    const point = part?.points.find((p) => p.id === id);
    return point && { ...point.reexplain, id: `${AGAIN_ID}-${id}` };
  };

  const askAgain = () => {
    if (part)
      play([{ ...part.ask, id: `${part.id}-ask` }], () => listen("answer"));
  };

  const outcome = (result: Extract<Confirmed, { right: true }>) => {
    if (!part) return;
    const script: ScriptLine[] = [];
    const replayed = new Set<string>();
    for (const question of result.questions) {
      const line = question.topic && reexplain(question.topic);
      if (question.topic && line && !replayed.has(question.topic)) {
        replayed.add(question.topic);
        script.push(line);
      }
    }
    if (result.questions.length > 0) {
      setQuestions((current) => [
        ...result.questions.map((q) => q.text).reverse(),
        ...current,
      ]);
      script.push({ ...saathi.questionSaved, id: "question-saved" });
    }
    setCovered(result.covered);
    if (result.done) {
      setDiscuss(result.missed);
      script.push(
        result.missed.length > 0
          ? { ...saathi.toDiscuss, id: "to-discuss" }
          : { ...saathi.partDone, id: "part-done" },
      );
      if (last) script.push({ ...saathi.end, id: "end" });
      play(script, () => setPhase({ kind: "finished" }));
      return;
    }
    for (const id of result.missed) {
      const line = reexplain(id);
      if (line && !replayed.has(id)) script.push(line);
    }
    script.push({ ...part.ask, id: `${part.id}-ask` });
    play(script, () => listen("answer"));
  };

  const readBack = (answer: Pending) => {
    const words: ScriptLine = {
      ...readbackLine(view, answer.transcript),
      id: `${READBACK_ID}-words`,
      audio: READBACK_ID,
      src: readbackUrl(token, answer.id),
    };
    play(
      [
        { ...saathi.readbackPrefix, id: `${READBACK_ID}-prefix` },
        ...(answer.readback ? [words] : []),
        { ...saathi.readbackSuffix, id: `${READBACK_ID}-suffix` },
      ],
      () => listen("confirm"),
    );
  };

  // Mishearing once gets the sorry line; a second time in a row opens the typing box instead of listening forever.
  const notHeard = () => {
    unheard.current += 1;
    if (unheard.current > 1) setPhase({ kind: "type", why: "silent" });
    else play([{ ...saathi.sorry, id: "sorry" }], () => listen("answer"));
  };

  const reply = async (turn: Turn, spoken: Spoken | { right: boolean }) => {
    setPhase({ kind: "check" });
    setAlert(undefined);
    try {
      if (turn === "consent" && "kind" in spoken) {
        await saveStart();
        const heard = await hearConsent(token, spoken);
        if (!heard.understood) unclearReply("consent");
        else consented(heard.recordOk);
      } else if (turn === "answer" && "kind" in spoken && part) {
        const heard = await sendAnswer(token, part.id, spoken);
        if (!heard.heard) {
          notHeard();
          return;
        }
        sayYou(heard.transcript);
        addRow({
          id: `${READBACK_ID}-${heard.id}`,
          who: "saathi",
          line: readbackLine(view, heard.transcript),
          seconds: seconds(),
        });
        setTyped("");
        unheard.current = 0;
        setPending(heard);
        readBack(heard);
      } else if (turn === "confirm" && pending) {
        const result = await confirmAnswer(token, pending.id, spoken);
        if (!result.understood) {
          unclearReply("confirm");
          return;
        }
        unclear.current = 0;
        sayYou((result.right ? text.rightYes : text.wrongAgain)[language]);
        setPending(undefined);
        if (result.right) outcome(result);
        else if (result.typing) setPhase({ kind: "type", why: "misheard" });
        else askAgain();
      }
    } catch (err) {
      console.error(`Could not send the ${turn} reply`, err);
      // A 409 means the server already moved on: the choice was saved in another tab, the part was closed (a reload
      // after its last try), or this read-back already has its reply (a lost response). Each one carries on.
      if (err instanceof AlreadySavedError) {
        if (turn === "consent") await resumeSaved();
        else if (turn === "answer") setPhase({ kind: "finished" });
        else {
          setPending(undefined);
          askAgain();
        }
        return;
      }
      // Today's Sarvam budget is used up: the same turn is asked again and the browser listens.
      if (err instanceof KeylessError) {
        setMode("keyless");
        play([{ ...saathi.sorry, id: "sorry" }], () => listen(turn, "keyless"));
        return;
      }
      // No turns left: taps still work for yes or no, and the part can be left with Next part.
      if (err instanceof NoTurnsError) {
        setAlert(text.turnsUsed);
        if (turn === "answer") setPhase({ kind: "finished" });
        else setPhase({ kind: "wait", turn, listening: false });
        return;
      }
      setAlert(text.saveError);
      if (turn === "answer") setPhase({ kind: "type", why: "error" });
      else setPhase({ kind: "wait", turn, listening: false });
    }
  };

  async function onHeard(heard: Listened) {
    const turn = waiting.current;
    if (!turn) return;
    waiting.current = undefined;
    if (heard.kind === "audio" || heard.kind === "text") {
      await reply(turn, heard);
      return;
    }
    if (turn !== "answer") setPhase({ kind: "wait", turn, listening: false });
    else if (heard.kind === "silent" && mode === "sarvam") notHeard();
    else setPhase({ kind: "type", why: heard.kind });
  }

  const tapConfirm = (right: boolean) => {
    if (performance.now() - confirmShownAt.current < ANSWER_DELAY_MS) return;
    stopListening();
    void reply("confirm", { right });
  };

  const repeatQuestion = () => {
    stopListening();
    askAgain();
  };

  const speaker = (() => {
    if (phase.kind === "type") return SpeakerState.typing;
    if (phase.kind === "check") return SpeakerState.checking;
    if (phase.kind === "wait" && phase.listening) return SpeakerState.listening;
    if (player.status === PlayerStatus.error) return SpeakerState.error;
    if (!player.speaking) return SpeakerState.ready;
    const id = player.lines[player.index]?.id ?? "";
    if (id.startsWith(READBACK_ID)) return SpeakerState.readingBack;
    if (id.startsWith(AGAIN_ID)) return SpeakerState.again;
    return SpeakerState.speaking;
  })();

  const partTopics: Topic[] = procedure.parts.map((p) => ({
    id: p.id,
    label: p.title,
    art: art(p.id),
    state: TopicState.coming,
  }));

  const alertLine = alert && (
    <p role="alert" className="text-body text-ink-2">
      {pair(alert, language)}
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
        <Questions language={language} questions={questions} />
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
                      onListen={listenSample}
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
  const readingBack =
    (phase.kind === "wait" && phase.turn === "confirm") ||
    (current?.id.startsWith(READBACK_ID) ?? false);
  const shownLine: Tri | undefined =
    readingBack && pending ? readbackLine(view, pending.transcript) : current;

  if (stage.kind === "record") {
    const asking = phase.kind === "wait" || phase.kind === "check";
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
            {shownLine && (
              <SpokenLine
                language={language}
                voice={voice}
                line={shownLine}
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
              disabled={phase.kind === "check"}
              onClick={() => {
                stopListening();
                if (asking)
                  play([{ ...saathi.recordAsk, id: "record-ask" }], () =>
                    listen("consent"),
                  );
                else player.repeat();
              }}
            />
            <AnswerButton
              language={language}
              words={text.yes}
              disabled={saving || phase.kind === "check"}
              onClick={() => void tapConsent(true)}
            />
            <AnswerButton
              language={language}
              words={text.no}
              disabled={saving || phase.kind === "check"}
              onClick={() => void tapConsent(false)}
            />
          </Dock>
        </div>
        <div aria-hidden="true" className="hidden h-[18px] lg:block" />
        {alertLine}
        <section className="rounded-2xl border border-hairline bg-surface px-4 py-3 xl:hidden">
          <RecordNote language={language} long={false} />
        </section>
        <div className="hidden lg:block">
          <Conversation language={language} rows={rows} />
        </div>
        <div aria-hidden="true" className="h-[150px] shrink-0 lg:hidden" />
      </>,
    );
  }

  if (!part) return null;
  const playing = phase.kind === "play";
  const done = phase.kind === "finished";
  const explaining = playing && !explained ? player.index - 1 : -1;
  const againId = current?.id.startsWith(AGAIN_ID)
    ? current.id.slice(AGAIN_ID.length + 1).split("#")[0]
    : undefined;
  const pointTopics: Topic[] = part.points.map((point, i) => ({
    id: point.id,
    label: point.label,
    art: art(point.id),
    state: covered.includes(point.id)
      ? TopicState.covered
      : discuss.includes(point.id)
        ? TopicState.discuss
        : playing && againId === point.id
          ? TopicState.again
          : i === explaining
            ? TopicState.now
            : explained || i < explaining
              ? TopicState.explained
              : TopicState.coming,
  }));
  const shownPoint = againId ?? part.points[explaining]?.id;

  const dock = (() => {
    const repeat = (
      <DockButton
        language={language}
        icon="repeat"
        words={text.repeat}
        onClick={player.repeat}
      />
    );
    const slower = (
      <DockButton
        language={language}
        icon="slower"
        words={text.slower}
        pressed={player.slow}
        onClick={player.toggleSlow}
      />
    );
    if (phase.kind === "wait" && phase.turn === "confirm")
      return (
        <Dock wide>
          <DockButton
            language={language}
            icon="repeat"
            words={text.repeat}
            onClick={() => {
              stopListening();
              if (pending) readBack(pending);
            }}
          />
          <AnswerButton
            language={language}
            words={text.rightYes}
            short={text.rightYesShort}
            disabled={false}
            onClick={() => tapConfirm(true)}
          />
          <AnswerButton
            language={language}
            words={text.wrongAgain}
            short={text.wrongAgain}
            disabled={false}
            onClick={() => tapConfirm(false)}
          />
        </Dock>
      );
    if (phase.kind === "type")
      return (
        <Dock wide={false}>
          <DockButton
            language={language}
            icon="mic"
            words={text.speakAgain}
            onClick={() => listen("answer")}
          />
          <DockButton
            language={language}
            icon="arrow"
            words={text.send}
            primary
            disabled={typed.trim() === ""}
            onClick={() =>
              void reply("answer", {
                kind: "text",
                text: typed,
                source: "typed",
              })
            }
          />
        </Dock>
      );
    if (phase.kind === "wait" || phase.kind === "check")
      return (
        <Dock wide={false}>
          <DockButton
            language={language}
            icon="repeat"
            words={text.repeatQuestion}
            disabled={phase.kind === "check"}
            onClick={repeatQuestion}
          />
          <DockButton
            language={language}
            icon="stop"
            words={text.imDone}
            primary
            disabled={phase.kind === "check" || !ears.listening}
            onClick={ears.finish}
          />
        </Dock>
      );
    if (done)
      return (
        <Dock wide={false}>
          {repeat}
          {!last && (
            <DockButton
              language={language}
              icon="arrow"
              words={text.nextPart}
              primary
              onClick={() => startPart(stage.at + 1)}
            />
          )}
          {last && demo && (
            <DockButton
              language={language}
              icon="arrow"
              words={text.surgeonView}
              primary
              onClick={() => void navigate(`/summary/${demo.summaryToken}`)}
            />
          )}
        </Dock>
      );
    return (
      <Dock wide={false}>
        {repeat}
        {player.status === PlayerStatus.error ? (
          <DockButton
            language={language}
            icon="play"
            words={text.tryAgain}
            primary
            onClick={player.repeat}
          />
        ) : (
          <DockButton
            language={language}
            icon={player.speaking ? "pause" : "play"}
            words={player.speaking ? text.pause : text.play}
            primary
            onClick={player.togglePause}
          />
        )}
        {slower}
      </Dock>
    );
  })();

  return screen(
    <>
      <TopicCard
        title={text.inPart}
        language={language}
        voice={voice}
        topics={pointTopics}
      />
      <Questions language={language} questions={questions} />
    </>,
    <>
      <div className="flex flex-wrap items-center gap-3">
        <PartLabel words={part.title} language={language} />
        {mode === "keyless" && (
          <span className="rounded-full border border-hairline bg-surface px-3 py-1 text-ink-2">
            {pair(text.basicCheck, language)}
          </span>
        )}
      </div>
      <TopicSteps language={language} topics={pointTopics} />
      <div className="relative">
        <SpeakerCard
          language={language}
          voice={voice}
          state={speaker}
          note={phase.kind === "type" ? WHY_TYPE[phase.why] : undefined}
        >
          {phase.kind === "type" ? (
            <TypingBox language={language} value={typed} onChange={setTyped} />
          ) : phase.kind === "wait" && phase.turn === "answer" ? (
            <SpokenLine
              language={language}
              voice={voice}
              line={text.speakNow}
              words={ears.words === "" ? undefined : ears.words}
              state={speaker}
              art={undefined}
            />
          ) : (
            shownLine && (
              <SpokenLine
                language={language}
                voice={voice}
                line={shownLine}
                state={speaker}
                art={readingBack ? undefined : art(shownPoint ?? part.id)}
              />
            )
          )}
        </SpeakerCard>
        {dock}
      </div>
      <div aria-hidden="true" className="hidden h-[18px] lg:block" />
      {alertLine}
      <Conversation language={language} rows={rows} />
      <div aria-hidden="true" className="h-[150px] shrink-0 lg:hidden" />
    </>,
  );
}

function TypingBox({
  language,
  value,
  onChange,
}: {
  language: Language;
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2 px-[18px] pt-4 pb-[18px] lg:px-10 lg:pt-10 lg:pb-[52px]">
      <textarea
        aria-label={pair(text.yourAnswer, language)}
        autoFocus
        rows={3}
        maxLength={2000}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`w-full resize-none rounded-2xl border-[1.5px] border-ramesh bg-surface p-4 text-spoken-sm ${focus}`}
      />
      <p className="text-ink-2">{pair(text.typeHint, language)}</p>
    </div>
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

// Newest first, in the patient's own words; Saathi never answers them, the surgeon does.
function Questions({
  language,
  questions,
}: {
  language: Language;
  questions: string[];
}) {
  if (questions.length === 0)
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
  return (
    <section className={`${card} gap-3 border-[1.5px] border-saathi p-6`}>
      <h2 className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-saathi-tint text-saathi">
          <Icon name="bookmark" />
        </span>
        <span className="font-semibold text-saathi">
          {text.forSurgeon[language]}
        </span>
        {language !== "en" && (
          <span className="text-ink-2">{text.forSurgeon.en}</span>
        )}
      </h2>
      <ul className="flex flex-col gap-2">
        {questions.map((question, i) => (
          <li
            key={`${i}-${question}`}
            className="text-xl leading-[30px] font-medium"
          >
            {question}
          </li>
        ))}
      </ul>
      <p className="text-ink-2">{pair(text.savedNote, language)}</p>
    </section>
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
