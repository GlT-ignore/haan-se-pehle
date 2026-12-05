import { useEffect, useRef, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import {
  forVoice,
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
  CodeNeededError,
  declineConsent,
  getConfig,
  getPatientView,
  hearConsent,
  KeylessError,
  NoTurnsError,
  RefusedError,
  REQUEST_TIMEOUT_MS,
  saveConsent,
  saveStartChoices,
  sendAnswer,
  sendFinalQuestion,
  sendIdentity,
  sendTapped,
  undoAnswer,
  type Spoken,
} from "../api.ts";
import { CodeGate } from "../components/CodeGate.tsx";
import { Conversation, type Row } from "../components/Conversation.tsx";
import { AnswerButton, Dock, DockButton } from "../components/Dock.tsx";
import { Icon } from "../components/Icon.tsx";
import { LanguageChoice, VoiceChoice } from "../components/Choices.tsx";
import { PairText } from "../components/PairText.tsx";
import { PatientEnd } from "../components/PatientEnd.tsx";
import { RealCheck } from "../components/RealCheck.tsx";
import {
  SpeakerCard,
  SpeakerState,
  SpokenLine,
  WelcomeBand,
} from "../components/Saathi.tsx";
import { Shell } from "../components/Shell.tsx";
import { card, chip, focus, pill } from "../components/styles.ts";
import { TopBar } from "../components/TopBar.tsx";
import {
  SideCard,
  TopicCard,
  TopicState,
  TopicSteps,
  type Topic,
} from "../components/Topics.tsx";
import { copy, pair, type Tri } from "../copy.ts";
import { Notice } from "./Notice.tsx";
import {
  PlayerStatus,
  useClipPlayer,
  type ScriptLine,
  type Speech,
} from "../useClipPlayer.ts";
import { useListener, type Listened } from "../useListener.ts";
import { useScriptedListener } from "../useScriptedListener.ts";
import { partClip } from "../../shared/ramesh.ts";
import { BREATH_MS, tourPause } from "../tour/director.ts";
import { identityReply } from "../tour/script.ts";

const text = copy.patient;

// A list shows art only when every item has some, so no row sits without a picture next to rows with one.
const ART: Record<string, string> = {
  bleeding: "/illus/bleeding.svg",
  infection: "/illus/infection.svg",
  bile_leak: "/illus/bile.svg",
  open_cut: "/illus/cut.svg",
  keyhole: "/illus/small-cuts.svg",
  about: "/illus/small-cuts.svg",
  risks: "/illus/bleeding.svg",
};
const SAMPLE_ID = "voice-sample";
const AGAIN_ID = "again";
const ANSWER_DELAY_MS = 600;
const WHY_TYPE = {
  silent: text.noVoice,
  blocked: text.noMic,
  error: text.notSent,
  misheard: text.misheard,
};

const art = (id: string): string | undefined => ART[id];
const allArt = (ids: string[]) => ids.every((id) => ART[id] !== undefined);

type Stage =
  | { kind: "start" }
  | { kind: "record" }
  | { kind: "identity" }
  | { kind: "part"; at: number }
  | { kind: "final" }
  | { kind: "end" };

type Turn = "consent" | "identity" | "answer" | "final";

export type Phase =
  | { kind: "play" }
  | { kind: "wait"; turn: Turn; listening: boolean }
  | { kind: "type"; why: "silent" | "blocked" | "error" | "misheard" }
  | { kind: "check" }
  | { kind: "finished" };

type Answered = Extract<Heard, { heard: true }>;

function partKey(token: string): string {
  return `hsp-part-${token}`;
}

// Storage can be blocked; that only means starting from the first part.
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

type Reply = { text: string; clip?: string; en?: string };

// The demo tour works out its length from this too.
export function afterAnswer(
  part: Part,
  saathi: PatientView["saathi"],
  result: Pick<Answered, "done" | "missed" | "questions">,
): ScriptLine[] {
  const again = (id: string): ScriptLine[] => {
    const point = part.points.find((p) => p.id === id);
    return point ? [{ ...point.reexplain, id: `${AGAIN_ID}-${id}` }] : [];
  };
  const asked = [
    ...new Set(result.questions.flatMap((q) => (q.topic ? [q.topic] : []))),
  ];
  const script: ScriptLine[] = [
    ...(result.questions.length > 0
      ? [{ ...saathi.questionSaved, id: "question-saved" }]
      : []),
    ...asked.flatMap(again),
  ];
  if (result.done)
    return [
      ...script,
      result.missed.length > 0
        ? { ...saathi.toDiscuss, id: "to-discuss" }
        : { ...saathi.partDone, id: "part-done" },
    ];
  return [
    ...script,
    ...result.missed.filter((id) => !asked.includes(id)).flatMap(again),
    { ...part.ask, id: `${part.id}-ask` },
  ];
}

export type Talkback =
  | {
      heading: "saathiSaid";
      lines: { id: string; text: string; lit: boolean }[];
    }
  | { heading: "sayInOwnWords"; points: { id: string; text: string }[] };

// Lines shown while the patient answers get read aloud instead of said back, so only the point labels stay.
export function talkback(
  part: Part,
  language: Language,
  voice: Voice,
  playing: string | undefined,
  phase: Phase,
  retold: string[],
): Talkback {
  if (
    phase.kind === "check" ||
    phase.kind === "type" ||
    (phase.kind === "wait" && phase.turn === "answer")
  )
    return {
      heading: "sayInOwnWords",
      points: part.points.map((point) => ({
        id: point.id,
        text: forVoice(point.label, voice)[language],
      })),
    };
  const now = playing?.replace(/#.*/, "");
  const again = retold.flatMap((id) => {
    const point = part.points.find((p) => `${AGAIN_ID}-${p.id}` === id);
    return point ? [{ ...point.reexplain, id }] : [];
  });
  return {
    heading: "saathiSaid",
    lines: [...part.lines, ...again].map((line) => ({
      id: line.id,
      text: forVoice(line, voice)[language],
      lit: line.id === now,
    })),
  };
}

export function Patient() {
  const { token = "" } = useParams();
  return <PatientSession token={token} />;
}

type Gate =
  | { kind: "none" }
  | {
      kind: "code";
      locked: boolean;
      closed: boolean;
      counselor: string | undefined;
      declined: boolean;
    };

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
  const [gate, setGate] = useState<Gate>({ kind: "none" });
  const [opened, setOpened] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setView(await getPatientView(token, controller.signal));
        setGate({ kind: "none" });
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof CodeNeededError) {
          setGate({
            kind: "code",
            locked: err.locked,
            closed: err.closed,
            counselor: err.counselor,
            declined: err.declined,
          });
          return;
        }
        if (err instanceof RefusedError) {
          setError(text.linkGone);
          return;
        }
        console.error("Could not load the patient view", err);
        setError(text.loadError);
      }
    };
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
  }, [token, demo, opened]);

  if (gate.kind === "code")
    return (
      <CodeGate
        token={token}
        locked={gate.locked}
        closed={gate.closed}
        counselor={gate.counselor}
        declined={gate.declined}
        onOpen={() => setOpened((n) => n + 1)}
      />
    );
  if (error === text.linkGone)
    return (
      <Notice
        title={copy.badLink}
        text={text.linkGone.en}
        context={text.context.en}
      >
        <div className="flex flex-col gap-2">
          {(["hi", "te"] as const).map((id) => (
            <p key={id} lang={id} className="text-lg text-ink-2">
              {text.linkGone[id]}
            </p>
          ))}
        </div>
      </Notice>
    );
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
  if (view.session.closedAt)
    return (
      <PatientEnd
        token={token}
        name={speakerName(view)}
        language={view.session.language}
        voice={view.session.voice}
        surgeonView={surgeonLink(view)}
      />
    );
  // A stopped recording means the browser listens from then on, so no clip is made at all.
  const listening = view.session.recordingStopped ? "keyless" : mode;
  return (
    <Conversing
      token={token}
      view={view}
      mode={listening}
      demo={demo}
      onClosed={setView}
    />
  );
}

function surgeonLink(view: PatientView): string | undefined {
  const token = view.session.demoSummaryToken;
  return token && `/summary/${token}`;
}

// The guardian or legal representative is the one Saathi talks to.
function speakerName(view: PatientView): string {
  const { session } = view;
  const name =
    session.consentPath === "self"
      ? session.patientName
      : (session.guardianName ?? session.patientName);
  return name.split(/\s+/)[0] ?? name;
}

function Conversing({
  token,
  view,
  mode: startMode,
  demo,
  onClosed,
}: {
  token: string;
  view: PatientView;
  mode: Mode;
  demo: DemoStart | undefined;
  onClosed: (view: PatientView) => void;
}) {
  const { session, saathi } = view;
  // Each language of a generated operation is its own version, so a new language at the start brings its own script.
  const [script, setScript] = useState({
    procedure: view.procedure,
    clips: view.clips,
  });
  const procedure = script.procedure;
  const firstName = speakerName(view);
  const forOther = session.consentPath !== "self";
  const [mode, setModeState] = useState(startMode);
  // A re-ask callback built in the same turn as a switch to keyless reads the ref, not the stale render's mode.
  const modeRef = useRef(mode);
  const setMode = (next: Mode) => {
    modeRef.current = next;
    setModeState(next);
  };
  const [language, setLanguage] = useState<Language>(session.language);
  const [voice, setVoice] = useState<Voice>(session.voice);
  const [realCheck, setRealCheck] = useState(session.realCheck);
  const tryReal = (compact: boolean) =>
    !demo &&
    realCheck !== undefined && (
      <RealCheck
        token={token}
        language={language}
        state={realCheck}
        onState={setRealCheck}
        compact={compact}
      />
    );
  const [stage, setStage] = useState<Stage>(
    session.ended ? { kind: "end" } : { kind: "start" },
  );
  const [phase, setPhase] = useState<Phase>({ kind: "play" });
  const [recordOk, setRecordOk] = useState(session.recordOk);
  // Only records from before the e-consent rule can have a stopped recording that went on as text.
  const stopped = session.recordingStopped;
  const [stopping, setStopping] = useState<
    | {
        phase: Phase;
        resume: { script: ScriptLine[]; after?: () => void; from: number };
      }
    | undefined
  >();
  const [declined, setDeclined] = useState(session.declinedAt !== undefined);
  const [identityDone, setIdentityDone] = useState(session.identityDone);
  const [rows, setRows] = useState<Row[]>(() =>
    view.said.map((said) => ({
      id: `said-${said.id}`,
      who: "you",
      words: said.words,
      seconds: undefined,
    })),
  );
  const [saving, setSaving] = useState(false);
  const [alert, setAlert] = useState<Tri | undefined>();
  const [latest, setLatest] = useState<Answered | undefined>();
  const [covered, setCovered] = useState<string[]>([]);
  const [discuss, setDiscuss] = useState<string[]>([]);
  const [explained, setExplained] = useState(false);
  const [questions, setQuestions] = useState<string[]>(() =>
    view.questions.toReversed(),
  );
  const [typed, setTyped] = useState("");
  const [tapping, setTapping] = useState(false);
  const [tapped, setTapped] = useState<string[]>([]);
  const [retold, setRetold] = useState<string[]>([]);
  const startedAt = useRef(0);
  const recordShownAt = useRef(0);
  const startSaved = useRef(false);
  const unclear = useRef(0);
  const unheard = useRef(0);
  const plays = useRef(0);
  const lastPlay = useRef<{ script: ScriptLine[]; after?: () => void }>(
    undefined,
  );
  // Set while the stop question is open or after a decline, so a reply still in flight does not carry the talk on.
  const held = useRef(session.declinedAt !== undefined);
  // The turn Saathi listens for. A ref, not the phase, because the listener can answer before React renders the
  // phase listen() set (a browser with no speech API answers at once), and a tap clears it so a late answer is dropped.
  const waiting = useRef<Turn>(undefined);

  const speech: Speech = {
    language,
    voice,
    clips: new Set(script.clips[voice]),
    breath: demo && { ms: BREATH_MS, held: () => tourPause.paused },
  };
  const seconds = () => Math.round((Date.now() - startedAt.current) / 1000);
  const player = useClipPlayer((line) => {
    if (line.id === SAMPLE_ID) return;
    if (line.id.startsWith(AGAIN_ID)) {
      const id = line.id.replace(/#.*/, "");
      setRetold((current) =>
        current.includes(id) ? current : [...current, id],
      );
    }
    setRows((current) =>
      current.some((row) => row.id === line.id)
        ? current
        : [
            ...current,
            { id: line.id, who: "saathi", line, seconds: seconds() },
          ],
    );
  });
  // Once per screen, so Pause and Repeat are in reach but a patient who scrolls away stays put for later lines.
  const screenId = stage.kind === "part" ? `part-${stage.at}` : stage.kind;
  useEffect(() => {
    if (demo || window.innerWidth >= 1024) return;
    document
      .querySelector("[data-dock]")
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [demo, screenId]);
  const listener = useListener((heard) => void onHeard(heard));
  const ramesh = useScriptedListener((heard) => void onHeard(heard));
  const ears = demo ? ramesh : listener;
  const partAt = useRef(0);
  const said = useRef<Record<string, number>>({});

  // A part with more turns than the script repeats its last reply.
  const scripted = (turn: Turn): Reply => {
    const replies = demo?.replies[language];
    if (!replies) return { text: "" };
    if (turn === "identity")
      return { text: identityReply(session.patientName, session.idCode) };
    if (turn === "consent")
      return {
        text: replies.consent.said,
        clip: "consent",
        en: replies.consent.en,
      };
    if (turn === "final")
      return { text: replies.final.said, en: replies.final.en };
    const id = procedure.parts[partAt.current]?.id ?? "";
    const lines = replies.parts[id] ?? [];
    const next = said.current[id] ?? 0;
    said.current[id] = next + 1;
    const at = Math.min(next, lines.length - 1);
    const line = lines[at];
    if (!line) return { text: "" };
    return {
      text: line.heard ?? line.said,
      clip: partClip(id, lines, at),
      en: line.en,
    };
  };
  const replying = useRef<Reply>({ text: "" });
  const misheard = (words: string | undefined) =>
    Object.values(demo?.replies[language].parts ?? {}).some((lines) =>
      lines.some((line) => line.heard === words),
    );

  const addRow = (row: Row) => setRows((current) => [...current, row]);
  const sayYou = (words: string) =>
    addRow({
      id: `you-${++plays.current}`,
      who: "you",
      words,
      english:
        demo && replying.current.text === words
          ? replying.current.en
          : undefined,
      seconds: seconds(),
    });

  // Each play gets fresh line ids, so a line Saathi says twice (the ask after a re-explanation) shows twice.
  const play = (script: ScriptLine[], after?: () => void, from = 0) => {
    lastPlay.current = { script, after };
    const n = ++plays.current;
    setPhase({ kind: "play" });
    player.start(
      script.map((line) => ({ ...line, id: `${line.id}#${n}` })),
      from,
      speech,
      after,
    );
  };

  // A 409 can also mean the surgeon closed the conversation meanwhile; then the closed screen replaces the turn.
  const closedMeanwhile = async () => {
    try {
      const fresh = await getPatientView(
        token,
        AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      );
      if (fresh.session.declinedAt) {
        stopListening();
        player.stop();
        held.current = true;
        setStopping(undefined);
        setDeclined(true);
        return true;
      }
      if (!fresh.session.closedAt) return false;
      stopListening();
      player.stop();
      onClosed(fresh);
      return true;
    } catch (err) {
      console.error("Could not check whether the conversation was closed", err);
      return false;
    }
  };

  const listen = (turn: Turn, using = modeRef.current) => {
    waiting.current = turn;
    setPhase({ kind: "wait", turn, listening: true });
    if (demo) {
      const next = scripted(turn);
      replying.current = next;
      ramesh.say(
        next.text,
        next.clip && ["/audio/ramesh", language, `${next.clip}.mp3`].join("/"),
      );
    } else listener.start(using, language);
  };

  const stopListening = () => {
    waiting.current = undefined;
    listener.cancel();
    ramesh.cancel();
  };

  const recordScript: ScriptLine[] = [
    { ...saathi.intro, id: "intro" },
    ...(forOther
      ? [{ ...saathi.guardianGreeting, id: "guardian-greeting" }]
      : []),
    { ...saathi.recordExplain, id: "record-explain" },
    { ...saathi.recordAsk, id: "record-ask" },
  ];
  const identityAsk: ScriptLine = { ...saathi.identityAsk, id: "identity-ask" };
  const finalAsk: ScriptLine = { ...saathi.finalQuestion, id: "final-ask" };

  // Start, Yes, No and Next part sit low on a phone, so each new screen opens at its top.
  const show = (next: Stage) => {
    setStopping(undefined);
    setStage(next);
    window.scrollTo({ top: 0 });
  };

  const startPart = (at: number) => {
    const part = procedure.parts[at];
    if (!part) return;
    writePart(token, at);
    partAt.current = at;
    stopListening();
    setLatest(undefined);
    setCovered([]);
    setDiscuss([]);
    setExplained(false);
    setAlert(undefined);
    setTapping(false);
    setTapped([]);
    setRetold([]);
    unclear.current = 0;
    unheard.current = 0;
    show({ kind: "part", at });
    play(partScript(part), () => {
      setExplained(true);
      listen("answer");
    });
  };

  const startIdentity = () => {
    stopListening();
    unheard.current = 0;
    setAlert(undefined);
    show({ kind: "identity" });
    play([identityAsk], () => listen("identity"));
  };

  const afterRecording = (at = 0) => {
    if (identityDone) startPart(at);
    else startIdentity();
  };

  const finish = () => {
    stopListening();
    show({ kind: "end" });
  };

  const endWith = (script: ScriptLine[]) => {
    stopListening();
    play([...script, { ...saathi.end, id: "end" }], finish);
  };

  const startFinal = () => {
    stopListening();
    unheard.current = 0;
    setAlert(undefined);
    show({ kind: "final" });
    play([finalAsk], () => listen("final"));
  };

  const saveStart = async () => {
    if (startSaved.current) return;
    await saveStartChoices(token, speech);
    startSaved.current = true;
    if (language === session.language) return;
    const fresh = await getPatientView(
      token,
      AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    );
    setScript({ procedure: fresh.procedure, clips: fresh.clips });
  };

  const begin = async () => {
    startedAt.current = Date.now();
    if (mode === "sarvam") listener.prime();
    if (recordOk !== undefined) {
      afterRecording(Math.min(readPart(token), procedure.parts.length - 1));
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
      afterRecording();
    } catch (err) {
      console.error("Could not read the answer saved earlier", err);
      setAlert(text.saveError);
      askConsent();
    }
  };

  const consented = () => {
    setRecordOk(true);
    sayYou(text.yes[language]);
    afterRecording();
  };

  const unclearReply = () => {
    if (unclear.current > 0) {
      setPhase({ kind: "wait", turn: "consent", listening: false });
      return;
    }
    unclear.current += 1;
    play([{ ...saathi.recordAsk, id: "record-ask" }], () => listen("consent"));
  };

  // The answer is final, and on a phone the second tap of a double tap on Start lands on Yes.
  const tapConsent = async () => {
    if (performance.now() - recordShownAt.current < ANSWER_DELAY_MS) return;
    stopListening();
    player.stop();
    setSaving(true);
    try {
      await saveStart();
      await saveConsent(token, true);
      consented();
    } catch (err) {
      console.error("Could not save the recording choice", err);
      if (err instanceof AlreadySavedError) {
        if (!(await closedMeanwhile())) await resumeSaved();
      } else setAlert(text.saveError);
    } finally {
      setSaving(false);
    }
  };

  const part = stage.kind === "part" ? procedure.parts[stage.at] : undefined;
  const last = stage.kind === "part" && stage.at === procedure.parts.length - 1;

  const askAgain = (turn: Turn = "answer") => {
    if (turn === "identity") play([identityAsk], () => listen("identity"));
    else if (turn === "final") play([finalAsk], () => listen("final"));
    else if (part)
      play([{ ...part.ask, id: `${part.id}-ask` }], () => listen("answer"));
  };

  const partEnded = (script: ScriptLine[]) => {
    if (last) play(script, startFinal);
    else play(script, () => setPhase({ kind: "finished" }));
  };

  const outcome = (result: Answered) => {
    if (!part) return;
    if (result.questions.length > 0)
      setQuestions((current) => [
        ...result.questions.map((q) => q.text).reverse(),
        ...current,
      ]);
    setCovered(result.covered);
    const script = afterAnswer(part, saathi, result);
    if (result.done) {
      setDiscuss(result.missed);
      partEnded(script);
      return;
    }
    play(script, () => listen("answer"));
  };

  const notHeard = (turn: Turn) => {
    unheard.current += 1;
    if (turn === "final") {
      endWith([]);
      return;
    }
    if (unheard.current <= 1) {
      play([{ ...saathi.sorry, id: "sorry" }], () => listen(turn));
      return;
    }
    if (turn === "answer") {
      setTapping(true);
      play([{ ...saathi.tapPrompt, id: "tap-prompt" }], () =>
        setPhase({ kind: "type", why: "silent" }),
      );
    } else setPhase({ kind: "type", why: "silent" });
  };

  // Recording is part of the e-consent, so stopping ends it: Saathi asks, and the patient confirms on screen. The
  // question is not a play(), so the script it cut into stays in `playing` for No, go on.
  const askStop = () => {
    stopListening();
    const was = lastPlay.current;
    // A paused clip, or one that did not play, has not been heard to the end, so Saathi starts it again.
    const from =
      player.status === PlayerStatus.done
        ? (was?.script.length ?? 1) - 1
        : player.index;
    held.current = true;
    setStopping({
      phase,
      resume: {
        script: was?.script ?? [],
        after: was?.after,
        from: Math.max(from, 0),
      },
    });
    player.start(
      [{ ...saathi.stopAsk, id: `stop-ask#${++plays.current}` }],
      0,
      speech,
    );
  };

  const confirmStop = async () => {
    stopListening();
    player.stop();
    setSaving(true);
    try {
      await declineConsent(token);
    } catch (err) {
      console.error("Could not stop the consent", err);
      setSaving(false);
      if (err instanceof AlreadySavedError && (await closedMeanwhile())) return;
      setAlert(text.saveError);
      return;
    }
    setSaving(false);
    setStopping(undefined);
    setDeclined(true);
    play([{ ...saathi.declined, id: "declined" }]);
  };

  // Saathi picks up the line the stop cut into; a typing box or a finished part comes back as it was.
  const keepGoing = () => {
    const was = stopping;
    if (!was) return;
    held.current = false;
    setStopping(undefined);
    player.stop();
    if (was.phase.kind === "type" || was.phase.kind === "finished")
      setPhase(was.phase);
    else if (was.phase.kind === "wait" && was.phase.turn === "consent")
      play([{ ...saathi.recordAsk, id: "record-ask" }], () =>
        listen("consent"),
      );
    else if (was.phase.kind === "wait") askAgain(was.phase.turn);
    else if (was.resume.script.length > 0)
      play(was.resume.script, was.resume.after, was.resume.from);
  };

  const reply = async (turn: Turn, spoken: Spoken) => {
    setPhase({ kind: "check" });
    setAlert(undefined);
    try {
      if (turn === "consent") {
        await saveStart();
        const heard = await hearConsent(token, spoken);
        if (held.current) return;
        if (!heard.understood) unclearReply();
        else if (heard.recordOk) consented();
        else askStop();
      } else if (turn === "identity") {
        const heard = await sendIdentity(token, spoken);
        if (held.current) return;
        setTyped("");
        if (!heard.heard) {
          if (heard.stopped) askStop();
          else notHeard("identity");
          return;
        }
        if (spoken.kind === "text") sayYou(spoken.text);
        setTyped("");
        if (heard.done) {
          setIdentityDone(true);
          startPart(0);
        } else
          play([{ ...saathi.identityAgain, id: "identity-again" }], () =>
            listen("identity"),
          );
      } else if (turn === "final") {
        const heard = await sendFinalQuestion(token, spoken);
        if (held.current) return;
        setTyped("");
        if (!heard.heard) {
          if (heard.stopped) askStop();
          else notHeard("final");
          return;
        }
        if (spoken.kind === "text") sayYou(spoken.text);
        setTyped("");
        endWith(
          heard.saved
            ? [{ ...saathi.questionSaved, id: "question-saved" }]
            : [],
        );
      } else if (part) {
        const heard = await sendAnswer(token, part.id, spoken);
        if (held.current) return;
        setTyped("");
        if (!heard.heard) {
          if (heard.stopped) askStop();
          else notHeard("answer");
          return;
        }
        sayYou(heard.transcript);
        setTyped("");
        setTapping(false);
        unheard.current = 0;
        setLatest(heard);
        if (heard.realCheck) setRealCheck(heard.realCheck);
        // With the demo's calls used up, a recorded answer would only come back keyless and be asked again.
        if (heard.realCheck === "used_up") setMode("keyless");
        // The tour's mishearing stays on screen until Ramesh takes it back, so Saathi never explains past it.
        if (demo && misheard(heard.transcript))
          setPhase({ kind: "wait", turn: "answer", listening: false });
        else outcome(heard);
      }
    } catch (err) {
      console.error(`Could not send the ${turn} reply`, err);
      // A 409 means the server already moved on: the choice was saved in another tab, the part was closed (a reload
      // after its last try), or who they are was already said. Each one carries on.
      if (err instanceof AlreadySavedError) {
        if (await closedMeanwhile()) return;
        if (turn === "consent") await resumeSaved();
        else if (turn === "identity") {
          setIdentityDone(true);
          startPart(0);
        } else if (turn === "final") endWith([]);
        else if (last) startFinal();
        else setPhase({ kind: "finished" });
        return;
      }
      if (err instanceof KeylessError) {
        setMode("keyless");
        if (realCheck === "on") setRealCheck("used_up");
        play([{ ...saathi.sorry, id: "sorry" }], () => listen(turn, "keyless"));
        return;
      }
      if (err instanceof NoTurnsError) {
        setAlert(text.turnsUsed);
        if (turn === "final") endWith([]);
        else if (turn === "identity") {
          setIdentityDone(true);
          startPart(0);
        } else if (turn === "answer") setPhase({ kind: "finished" });
        else setPhase({ kind: "wait", turn, listening: false });
        return;
      }
      setAlert(text.saveError);
      if (turn === "consent")
        setPhase({ kind: "wait", turn, listening: false });
      else setPhase({ kind: "type", why: "error" });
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
    if (turn === "consent") setPhase({ kind: "wait", turn, listening: false });
    else if (heard.kind === "silent" && mode === "sarvam") notHeard(turn);
    else setPhase({ kind: "type", why: heard.kind });
  }

  const notWhatISaid = async () => {
    if (!latest) return;
    const answer = latest;
    stopListening();
    player.stop();
    setLatest(undefined);
    setPhase({ kind: "check" });
    try {
      const undone = await undoAnswer(token, answer.id);
      setCovered(undone.covered);
      setDiscuss([]);
      const dropped = new Set(answer.questions.map((q) => q.text));
      setQuestions((current) => current.filter((q) => !dropped.has(q)));
      if (undone.typing) setPhase({ kind: "type", why: "misheard" });
      else {
        setAlert(text.answerRemoved);
        askAgain();
      }
    } catch (err) {
      console.error("Could not take the answer back", err);
      if (err instanceof AlreadySavedError && (await closedMeanwhile())) return;
      setAlert(text.saveError);
      askAgain();
    }
  };

  const saveTapped = async () => {
    if (!part) return;
    stopListening();
    setPhase({ kind: "check" });
    try {
      const result = await sendTapped(token, part.id, tapped);
      setCovered(result.covered);
      setDiscuss(result.missed);
      setTapping(false);
      setLatest(undefined);
      partEnded([{ ...saathi.toDiscuss, id: "to-discuss" }]);
    } catch (err) {
      console.error("Could not save the tapped points", err);
      if (err instanceof AlreadySavedError) {
        if (await closedMeanwhile()) return;
        if (last) startFinal();
        else setPhase({ kind: "finished" });
        return;
      }
      setAlert(text.saveError);
      setPhase({ kind: "type", why: "error" });
    }
  };

  const repeatQuestion = (turn: Turn) => {
    stopListening();
    askAgain(turn);
  };

  const speaker = (() => {
    if (phase.kind === "type") return SpeakerState.typing;
    if (phase.kind === "check") return SpeakerState.checking;
    if (phase.kind === "wait" && phase.listening) return SpeakerState.listening;
    if (player.status === PlayerStatus.error) return SpeakerState.error;
    if (!player.speaking) return SpeakerState.ready;
    const id = player.lines[player.index]?.id ?? "";
    if (id.startsWith(AGAIN_ID)) return SpeakerState.again;
    return SpeakerState.speaking;
  })();

  const partsArt = allArt(procedure.parts.map((p) => p.id));
  const partTopics: Topic[] = procedure.parts.map((p) => ({
    id: p.id,
    label: p.title,
    art: partsArt ? art(p.id) : undefined,
    state: TopicState.coming,
  }));

  // The chip shows Recording only while the mic makes a clip that is kept, and Text only once the patient declines
  // or stops the recording.
  const keepsVoice = recordOk === true && !stopped && !demo;
  const capturing =
    keepsVoice && mode === "sarvam" && phase.kind === "wait" && phase.listening;
  const recordingChip =
    stage.kind === "start" || stage.kind === "record" || recordOk === undefined
      ? undefined
      : recordOk === false || stopped
        ? ("text" as const)
        : capturing
          ? ("on" as const)
          : undefined;

  // "Please say it again" does not fit once the patient types instead.
  const alertLine = alert &&
    !(alert === text.answerRemoved && phase.kind === "type") && (
      <p role="alert" className="text-body text-ink-2">
        {pair(alert, language)}
      </p>
    );
  const top = (
    <TopBar
      language={language}
      context={pair(text.context, language)}
      person={firstName}
      recording={recordingChip}
      voice={voice}
    />
  );

  // A modal over an inert screen, so no Yes, Finish or Next part behind it can answer Saathi's question.
  const stopDialog = stopping && (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-3 lg:items-center">
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="stop-ask"
        className={`${card} w-full max-w-xl gap-4 p-5 lg:p-6`}
      >
        <p id="stop-ask" className="text-lg font-semibold">
          {pair(saathi.stopAsk, language)}
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={() => void confirmStop()}
            className={pill.secondary}
          >
            <PairText text={text.stopYes} language={language} />
          </button>
          <button
            type="button"
            autoFocus
            disabled={saving}
            onClick={keepGoing}
            className={pill.primary}
          >
            <PairText text={text.stopNo} language={language} />
          </button>
        </div>
        {alertLine}
      </section>
    </div>
  );

  const screen = (side: ReactNode, main: ReactNode) => (
    <>
      <audio {...player.element} />
      <div className="contents" inert={stopping !== undefined}>
        <Shell top={top} side={side}>
          {main}
        </Shell>
      </div>
      {stopDialog}
    </>
  );

  const stopButton = keepsVoice && phase.kind !== "check" && !stopping && (
    <button
      type="button"
      onClick={askStop}
      className={`${pill.secondary} self-start py-2 text-base`}
    >
      <Icon name="stop" />
      <PairText text={text.stopRecording} language={language} />
    </button>
  );
  if (declined)
    return screen(
      <TopicCard
        title={text.inConversation}
        language={language}
        voice={voice}
        topics={partTopics}
      />,
      <>
        <SpeakerCard language={language} voice={voice} state={speaker}>
          <SpokenLine
            language={language}
            voice={voice}
            line={saathi.declined}
            state={speaker}
            art={undefined}
          />
        </SpeakerCard>
        <section role="status" className={`${card} gap-2 p-5 lg:p-8`}>
          <p className="text-title-sm font-semibold">
            {pair(text.declinedTitle, language)}
          </p>
          <p className="text-lg">{pair(text.declinedBody, language)}</p>
        </section>
      </>,
    );

  if (stage.kind === "end")
    return (
      <PatientEnd
        token={token}
        name={firstName}
        language={language}
        voice={voice}
        surgeonView={demo ? `/summary/${demo.summaryToken}` : surgeonLink(view)}
      />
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
                  data-tour-stage="start"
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
                {forOther && (
                  <p className="mt-2 text-lg font-semibold text-saathi">
                    {pair(text.guardianFor(session.patientName), language)}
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
                      only={view.languages}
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
              <div className="hidden pt-1 lg:block">
                <StartButton language={language} onStart={begin} />
              </div>
            </div>
          </div>
        </section>
        {tryReal(false)}
        <div className="xl:hidden">
          <NotConsent language={language} />
        </div>
        <div className="sticky bottom-3 z-10 lg:hidden">
          <StartButton language={language} onStart={begin} />
        </div>
      </>,
    );

  // After No, go on the player still holds the stop question; the card and Repeat use the line before it.
  const staleStop =
    !stopping && player.lines[player.index]?.id.startsWith("stop-ask");
  const current = staleStop
    ? lastPlay.current?.script.at(-1)
    : player.lines[player.index];
  const shownLine: Tri | undefined = current;
  const repeatLine = () => {
    const line = staleStop ? lastPlay.current?.script.at(-1) : undefined;
    if (line)
      player.start(
        [{ ...line, id: `${line.id}#${++plays.current}` }],
        0,
        speech,
      );
    else player.repeat();
  };
  // While the patient answers, Saathi's lines for this part leave the conversation too, as they do the talk-back
  // panel, so the answer cannot be read off the screen.
  const answering =
    phase.kind === "type" ||
    phase.kind === "check" ||
    (phase.kind === "wait" && phase.turn === "answer");
  const spokenInPart = (row: Row) =>
    part !== undefined &&
    row.who === "saathi" &&
    (row.id.startsWith(`${part.id}-`) || row.id.startsWith(AGAIN_ID));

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
        <PartLabel
          words={text.beforeWeStart}
          language={language}
          stage="record"
        />
        <div className="relative">
          <SpeakerCard
            language={language}
            voice={voice}
            state={speaker}
            patientName={demo && firstName}
          >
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
                else repeatLine();
              }}
            />
            <AnswerButton
              language={language}
              words={text.yes}
              disabled={saving || phase.kind === "check"}
              onClick={() => void tapConsent()}
            />
          </Dock>
        </div>
        <div aria-hidden="true" className="hidden h-[18px] lg:block" />
        {phase.kind === "wait" && !phase.listening && !stopping && (
          <p className="text-lg font-semibold text-saathi">
            {pair(text.tapYesNo, language)}
          </p>
        )}
        {stopButton}
        {alertLine}
        <section className="rounded-2xl border border-hairline bg-surface px-4 py-3 xl:hidden">
          <RecordNote language={language} long={false} />
        </section>
        <div className="hidden lg:block">
          <Conversation
            language={language}
            rows={rows}
            patientName={demo && firstName}
          />
        </div>
      </>,
    );
  }

  const turnDock = (turn: Turn, extra?: ReactNode) => {
    if (phase.kind === "type")
      return (
        <Dock wide={false}>
          <DockButton
            language={language}
            icon="mic"
            words={text.speakAgain}
            onClick={() => listen(turn)}
          />
          <DockButton
            language={language}
            icon="arrow"
            words={text.send}
            primary
            disabled={typed.trim() === ""}
            onClick={() =>
              void reply(turn, { kind: "text", text: typed, source: "typed" })
            }
          />
          {extra}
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
            onClick={() => repeatQuestion(turn)}
          />
          <DockButton
            language={language}
            icon="stop"
            words={text.imDone}
            primary
            disabled={phase.kind === "check" || !ears.listening}
            onClick={ears.finish}
          />
          {extra}
        </Dock>
      );
    return (
      <Dock wide={false}>
        <DockButton
          language={language}
          icon="repeat"
          words={text.repeat}
          onClick={repeatLine}
        />
        {player.status === PlayerStatus.error ? (
          <DockButton
            language={language}
            icon="play"
            words={text.tryAgain}
            primary
            onClick={repeatLine}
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
        <DockButton
          language={language}
          icon="slower"
          words={text.slower}
          pressed={player.slow}
          onClick={player.toggleSlow}
        />
        {extra}
      </Dock>
    );
  };

  const heardWords = ears.words === "" ? undefined : ears.words;
  const gloss =
    demo && heardWords === replying.current.text
      ? replying.current.en
      : undefined;
  const speakerBody = (turn: Turn, question: Tri, tile: string | undefined) =>
    phase.kind === "type" ? (
      <TypingBox
        language={language}
        question={question}
        value={typed}
        onChange={setTyped}
      />
    ) : (phase.kind === "wait" && phase.turn === turn) ||
      (phase.kind === "check" && heardWords) ? (
      <SpokenLine
        language={language}
        voice={voice}
        line={text.speakNow}
        words={heardWords}
        gloss={gloss}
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
          art={tile}
        />
      )
    );

  if (stage.kind === "identity")
    return screen(
      <>
        <SideCard title={text.identityTitle} language={language}>
          <p lang={language} className="text-lg">
            {text.identityNote[language]}
          </p>
          {language !== "en" && (
            <p lang="en" className="text-ink-2">
              {text.identityNote.en}
            </p>
          )}
        </SideCard>
        <TopicCard
          title={text.inConversation}
          language={language}
          voice={voice}
          topics={partTopics}
        />
      </>,
      <>
        <PartLabel
          words={text.identityTitle}
          language={language}
          stage="identity"
        />
        <CodeCard code={session.idCode} language={language} />
        <div className="relative">
          <SpeakerCard
            language={language}
            voice={voice}
            state={speaker}
            note={phase.kind === "type" ? WHY_TYPE[phase.why] : undefined}
            patientName={demo && firstName}
          >
            {speakerBody("identity", saathi.identityAsk, undefined)}
          </SpeakerCard>
          {turnDock("identity")}
        </div>
        <div aria-hidden="true" className="hidden h-[18px] lg:block" />
        {alertLine}
        {stopButton}
        <Conversation
          language={language}
          rows={rows}
          patientName={demo && firstName}
        />
      </>,
    );

  if (stage.kind === "final")
    return screen(
      <Questions language={language} questions={questions} />,
      <>
        <PartLabel
          words={text.yourQuestions}
          language={language}
          stage="final"
        />
        <div className="relative">
          <SpeakerCard
            language={language}
            voice={voice}
            state={speaker}
            note={phase.kind === "type" ? WHY_TYPE[phase.why] : undefined}
            patientName={demo && firstName}
          >
            {speakerBody("final", saathi.finalQuestion, undefined)}
          </SpeakerCard>
          {turnDock(
            "final",
            <DockButton
              language={language}
              icon="arrow"
              words={text.finish}
              disabled={phase.kind === "check"}
              onClick={() => endWith([])}
            />,
          )}
        </div>
        <div aria-hidden="true" className="hidden h-[18px] lg:block" />
        {alertLine}
        {stopButton}
        <div className="xl:hidden">
          {questions.length > 0 && (
            <Questions language={language} questions={questions} />
          )}
        </div>
        <Conversation
          language={language}
          rows={rows}
          patientName={demo && firstName}
        />
      </>,
    );

  if (!part) return null;
  const playing = phase.kind === "play";
  const done = phase.kind === "finished";
  const explaining = playing && !explained ? player.index - 1 : -1;
  const againId = current?.id.startsWith(AGAIN_ID)
    ? current.id.slice(AGAIN_ID.length + 1).split("#")[0]
    : undefined;
  const pointsArt = allArt(part.points.map((p) => p.id));
  const pointTopics: Topic[] = part.points.map((point, i) => ({
    id: point.id,
    label: point.label,
    art: pointsArt ? art(point.id) : undefined,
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
  const open = part.points.filter((p) => !covered.includes(p.id));

  const dock = done ? (
    <Dock wide={false}>
      <DockButton
        language={language}
        icon="repeat"
        words={text.repeat}
        onClick={repeatLine}
      />
      {!last && (
        <DockButton
          language={language}
          icon="arrow"
          words={text.nextPart}
          tour="next-part"
          primary
          onClick={() => startPart(stage.at + 1)}
        />
      )}
    </Dock>
  ) : (
    turnDock("answer")
  );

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
      <PartLabel words={part.title} language={language} stage={part.id} />
      <TopicSteps language={language} topics={pointTopics} />
      <div className="relative">
        <SpeakerCard
          language={language}
          voice={voice}
          state={speaker}
          note={phase.kind === "type" ? WHY_TYPE[phase.why] : undefined}
          patientName={demo && firstName}
        >
          {speakerBody(
            "answer",
            part.ask,
            (pointsArt && shownPoint && art(shownPoint)) || art(part.id),
          )}
        </SpeakerCard>
        {dock}
      </div>
      <div aria-hidden="true" className="hidden h-[18px] lg:block" />
      <TalkbackPanel
        language={language}
        panel={talkback(part, language, voice, current?.id, phase, retold)}
      />
      {tapping && phase.kind === "type" && (
        <TapPoints
          language={language}
          points={open.map((p) => ({ id: p.id, label: p.label }))}
          chosen={tapped}
          onToggle={(id) =>
            setTapped((current) =>
              current.includes(id)
                ? current.filter((x) => x !== id)
                : [...current, id],
            )
          }
          onSave={() => void saveTapped()}
        />
      )}
      {alertLine}
      <div className="flex flex-wrap gap-3">
        {latest && phase.kind !== "check" && (
          <button
            type="button"
            onClick={() => void notWhatISaid()}
            data-tour="not-what-i-said"
            data-misheard={misheard(latest.transcript) || undefined}
            className={`${pill.secondary} py-2 text-base`}
          >
            <Icon name="repeat" />
            <PairText text={text.notWhatISaid} language={language} />
          </button>
        )}
        {stopButton}
      </div>
      {tryReal(true)}
      {questions.length > 0 && (
        <div className="xl:hidden">
          <Questions language={language} questions={questions} />
        </div>
      )}
      <Conversation
        language={language}
        rows={answering ? rows.filter((row) => !spokenInPart(row)) : rows}
        patientName={demo && firstName}
      />
    </>,
  );
}

function StartButton({
  language,
  onStart,
}: {
  language: Language;
  onStart: () => Promise<void>;
}) {
  return (
    <button
      type="button"
      onClick={() => void onStart()}
      data-tour="start"
      className={`${pill.primary} w-full shadow-dock lg:w-fit lg:shadow-none`}
    >
      <Icon name="play" />
      <span className="font-medium">{text.start[language]}</span>
      {language !== "en" && (
        <span className="text-base text-bezel">{text.start.en}</span>
      )}
    </button>
  );
}

function CodeCard({ code, language }: { code: string; language: Language }) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border-[1.5px] border-saathi bg-saathi-tint px-5 py-4 lg:px-8">
      <p className="font-semibold text-saathi">
        {pair(text.yourCode, language)}
      </p>
      <p
        aria-label={code.split("").join(" ")}
        className="font-mono text-[40px] leading-none font-semibold tracking-[0.3em] lg:text-[48px]"
      >
        {code}
      </p>
    </section>
  );
}

function TapPoints({
  language,
  points,
  chosen,
  onToggle,
  onSave,
}: {
  language: Language;
  points: { id: string; label: Tri }[];
  chosen: string[];
  onToggle: (id: string) => void;
  onSave: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  return (
    <section ref={box} className={`${card} gap-3 p-5 lg:p-6`}>
      <h2 className="font-semibold">{pair(text.tapTitle, language)}</h2>
      <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap">
        {points.map((point) => {
          const on = chosen.includes(point.id);
          return (
            <button
              key={point.id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(point.id)}
              className={`flex min-h-16 cursor-pointer flex-col items-start justify-center rounded-2xl border-[1.5px] px-5 py-3 text-left lg:min-w-56 ${on ? "border-saathi bg-saathi-tint" : "border-hairline bg-surface"} ${focus}`}
            >
              <span lang={language} className="text-xl font-medium">
                {point.label[language]}
              </span>
              {language !== "en" && (
                <span lang="en" className="text-ink-2">
                  {point.label.en}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="text-ink-2">{pair(text.tapNote, language)}</p>
      <button
        type="button"
        onClick={onSave}
        className={`${pill.primary} font-semibold lg:w-fit`}
      >
        <Icon name="arrow" />
        {pair(text.tapSave, language)}
      </button>
    </section>
  );
}

function TalkbackPanel({
  language,
  panel,
}: {
  language: Language;
  panel: Talkback;
}) {
  return (
    <SideCard title={text[panel.heading]} language={language}>
      {panel.heading === "saathiSaid" ? (
        <ol className="flex flex-col gap-1">
          {panel.lines.map((line) => (
            <li
              key={line.id}
              lang={language}
              aria-current={line.lit ? "step" : undefined}
              className={`rounded-2xl px-4 py-2 text-lg transition-colors motion-reduce:transition-none ${line.lit ? "bg-saathi-tint text-ink" : "text-ink-2"}`}
            >
              {line.text}
            </li>
          ))}
        </ol>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {panel.points.map((point) => (
            <li key={point.id} lang={language} className={`${chip} px-4`}>
              {point.text}
            </li>
          ))}
        </ul>
      )}
    </SideCard>
  );
}

function TypingBox({
  language,
  question,
  value,
  onChange,
}: {
  language: Language;
  question: Tri;
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2 px-[18px] pt-4 pb-[18px] lg:px-10 lg:pt-8 lg:pb-[52px]">
      <p lang={language} className="text-xl leading-7 font-medium">
        {question[language]}
      </p>
      {language !== "en" && (
        <p lang="en" className="text-ink-2">
          {question.en}
        </p>
      )}
      <textarea
        aria-label={pair(text.yourAnswer, language)}
        autoFocus
        rows={3}
        maxLength={2000}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`mt-1 w-full resize-none rounded-2xl border-[1.5px] border-ramesh bg-surface p-4 text-spoken-sm ${focus}`}
      />
      <p className="text-ink-2">{pair(text.typeHint, language)}</p>
    </div>
  );
}

function PartLabel({
  words,
  language,
  stage,
}: {
  words: Tri;
  language: Language;
  stage: string;
}) {
  return (
    <h1
      data-tour-stage={stage}
      className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-balance lg:gap-x-3"
    >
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
    <section
      data-tour="questions"
      className={`${card} gap-3 border-[1.5px] border-saathi p-6`}
    >
      <h2 className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-saathi-tint text-saathi">
          <Icon name="bookmark" />
        </span>
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="font-semibold text-saathi">
            {text.forSurgeon[language]}
          </span>
          {language !== "en" && (
            <span className="text-ink-2">{text.forSurgeon.en}</span>
          )}
        </span>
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
    <div className="flex flex-col gap-0.5">
      <p lang={language} className="font-semibold text-ink-2">
        {text.notConsent[language]}
      </p>
      {language !== "en" && (
        <p lang="en" className="text-ink-2">
          {text.notConsent.en}
        </p>
      )}
    </div>
  );
}
