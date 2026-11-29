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
  stopRecording,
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

const text = copy.patient;

// Points with their own Figma illustration. A list shows art only when every item in it has some, so no row is left
// without a picture next to rows that have one; a placeholder sheet is never shown.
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
// The tour plays Saathi a little faster to keep the patient step short; the browser keeps the pitch.
const TOUR_RATE = 1.12;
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

// The patient's turn: the recording question, who they are, a say-back of the part, or the last question.
type Turn = "consent" | "identity" | "answer" | "final";

type Phase =
  | { kind: "play" }
  | { kind: "wait"; turn: Turn; listening: boolean }
  | { kind: "type"; why: "silent" | "blocked" | "error" | "misheard" }
  | { kind: "check" }
  | { kind: "finished" };

type Answered = Extract<Heard, { heard: true }>;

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

// The tour plays the first part's first line and then each part's question; the rest of the approved text is
// skipped, never changed.
function partScript(part: Part, kept = part.lines.length): ScriptLine[] {
  return [...part.lines.slice(0, kept), { ...part.ask, id: `${part.id}-ask` }];
}

const tourLines = (at: number) => (at === 0 ? 1 : 0);

type Reply = { text: string; clip?: string; en?: string };

export function Patient() {
  const { token = "" } = useParams();
  return <PatientSession token={token} />;
}

type Gate = { kind: "none" } | { kind: "code"; locked: boolean };

// The demo tour runs this same page with Ramesh's scripted replies, keyless, so no microphone or key is needed.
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
          setGate({ kind: "code", locked: err.locked });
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
  }, [token, demo, opened]);

  if (gate.kind === "code")
    return (
      <CodeGate
        token={token}
        locked={gate.locked}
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

// "Try it as a patient" is a demo session, so its end screen can open what the surgeon sees.
function surgeonLink(view: PatientView): string | undefined {
  const token = view.session.demoSummaryToken;
  return token && `/summary/${token}`;
}

// The guardian or legal representative is the one Saathi talks to (S13).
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
  // The surgeon closed the conversation while the patient was on it: the page shows the closed screen.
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
  const [mode, setMode] = useState(startMode);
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
  const [stopped, setStopped] = useState(session.recordingStopped);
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
  // The latest answer, which "Not what I said" can take back until the next one.
  const [latest, setLatest] = useState<Answered | undefined>();
  const [covered, setCovered] = useState<string[]>([]);
  const [discuss, setDiscuss] = useState<string[]>([]);
  const [explained, setExplained] = useState(false);
  const [questions, setQuestions] = useState<string[]>(() =>
    view.questions.toReversed(),
  );
  const [typed, setTyped] = useState("");
  // S12: after a second unheard answer the part's points become tap buttons.
  const [tapping, setTapping] = useState(false);
  const [tapped, setTapped] = useState<string[]>([]);
  const startedAt = useRef(0);
  const recordShownAt = useRef(0);
  const startSaved = useRef(false);
  const unclear = useRef(0);
  const unheard = useRef(0);
  const plays = useRef(0);
  // The turn Saathi listens for. A ref, not the phase, because the listener can answer before React renders the
  // phase listen() set (a browser with no speech API answers at once), and a tap clears it so a late answer is dropped.
  const waiting = useRef<Turn>(undefined);

  const speech: Speech = {
    rate: demo ? TOUR_RATE : undefined,
    language,
    voice,
    clips: new Set(script.clips[voice]),
  };
  const seconds = () => Math.round((Date.now() - startedAt.current) / 1000);
  const player = useClipPlayer((line) => {
    if (line.id === SAMPLE_ID) return;
    setRows((current) =>
      current.some((row) => row.id === line.id)
        ? current
        : [
            ...current,
            { id: line.id, who: "saathi", line, seconds: seconds() },
          ],
    );
  });
  // On a phone the dock sits under the speaker card; each new line brings it into view, so Pause and Repeat stay in
  // reach while the line itself stays above it. The tour scrolls its own way.
  const speakingId = player.lines[player.index]?.id;
  useEffect(() => {
    if (demo || speakingId === undefined || window.innerWidth >= 1024) return;
    document
      .querySelector("[data-dock]")
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [demo, speakingId]);
  const listener = useListener((heard) => void onHeard(heard));
  const ramesh = useScriptedListener((heard) => void onHeard(heard));
  const ears = demo ? ramesh : listener;
  // The part a scripted reply belongs to, and how many of its replies Ramesh has said.
  const partAt = useRef(0);
  const said = useRef<Record<string, number>>({});

  // A part with more turns than the script gets its last reply again. The tour skips who they are, so that turn has none.
  const scripted = (turn: Turn): Reply => {
    const replies = demo?.replies[language];
    if (!replies || turn === "identity") return { text: "" };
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
  // What Ramesh is saying now, for the English under his words.
  const replying = useRef<Reply>({ text: "" });
  // In the tour, the mishearing is the answer Ramesh takes back.
  const misheard = (words: string | undefined) =>
    Object.values(demo?.replies[language].parts ?? {}).some((lines) =>
      lines.some((line) => line.heard === words),
    );
  // A point explained again once is not played again in the tour.
  const againPlayed = useRef(new Set<string>());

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

  // A 409 can also mean the surgeon closed the conversation meanwhile; then the closed screen replaces the turn.
  const closedMeanwhile = async () => {
    try {
      const fresh = await getPatientView(
        token,
        AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      );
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

  // A callback made before a switch to keyless still holds the old mode, so the switch gives the new one.
  const listen = (turn: Turn, using = mode) => {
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
    ...(demo
      ? []
      : [
          { ...saathi.intro, id: "intro" },
          ...(forOther
            ? [{ ...saathi.guardianGreeting, id: "guardian-greeting" }]
            : []),
          { ...saathi.recordExplain, id: "record-explain" },
        ]),
    { ...saathi.recordAsk, id: "record-ask" },
  ];
  const identityAsk: ScriptLine = { ...saathi.identityAsk, id: "identity-ask" };
  const finalAsk: ScriptLine = { ...saathi.finalQuestion, id: "final-ask" };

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
    setLatest(undefined);
    setCovered([]);
    setDiscuss([]);
    setExplained(false);
    setAlert(undefined);
    setTapping(false);
    setTapped([]);
    unclear.current = 0;
    unheard.current = 0;
    againPlayed.current.clear();
    show({ kind: "part", at });
    play(partScript(part, demo ? tourLines(at) : undefined), () => {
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

  // After the recording answer comes who they are (S7), then the first part.
  const afterRecording = (at = 0) => {
    if (identityDone || demo) startPart(at);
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
      afterRecording();
    } catch (err) {
      console.error("Could not read the answer saved earlier", err);
      setAlert(text.saveError);
      askConsent();
    }
  };

  const consented = (ok: boolean) => {
    setRecordOk(ok);
    sayYou((ok ? text.yes : text.no)[language]);
    afterRecording();
  };

  // A reply that is neither yes nor no gets the question once more; after that only the buttons are left.
  const unclearReply = () => {
    if (unclear.current > 0) {
      setPhase({ kind: "wait", turn: "consent", listening: false });
      return;
    }
    unclear.current += 1;
    play([{ ...saathi.recordAsk, id: "record-ask" }], () => listen("consent"));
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
      if (err instanceof AlreadySavedError) {
        if (!(await closedMeanwhile())) await resumeSaved();
      } else setAlert(text.saveError);
    } finally {
      setSaving(false);
    }
  };

  const part = stage.kind === "part" ? procedure.parts[stage.at] : undefined;
  const last = stage.kind === "part" && stage.at === procedure.parts.length - 1;

  const reexplain = (id: string): ScriptLine | undefined => {
    const point = part?.points.find((p) => p.id === id);
    if (!point || (demo && againPlayed.current.has(id))) return undefined;
    againPlayed.current.add(id);
    return { ...point.reexplain, id: `${AGAIN_ID}-${id}` };
  };

  // The current turn is asked again: after a stop, a sorry, or "Not what I said".
  const askAgain = (turn: Turn = "answer") => {
    if (turn === "identity") play([identityAsk], () => listen("identity"));
    else if (turn === "final") play([finalAsk], () => listen("final"));
    else if (part)
      play([{ ...part.ask, id: `${part.id}-ask` }], () => listen("answer"));
  };

  // A part ends with Next part, or on the last part with the last question for the surgeon.
  const partEnded = (script: ScriptLine[]) => {
    if (last) play(script, startFinal);
    else play(script, () => setPhase({ kind: "finished" }));
  };

  // A question gets the short saved line first, then the point's own explanation from content/ if it is about one.
  const outcome = (result: Answered) => {
    if (!part) return;
    const script: ScriptLine[] = [];
    const replayed = new Set<string>();
    if (result.questions.length > 0) {
      setQuestions((current) => [
        ...result.questions.map((q) => q.text).reverse(),
        ...current,
      ]);
      script.push({ ...saathi.questionSaved, id: "question-saved" });
    }
    for (const question of result.questions) {
      const line = question.topic && reexplain(question.topic);
      if (question.topic && line && !replayed.has(question.topic)) {
        replayed.add(question.topic);
        script.push(line);
      }
    }
    setCovered(result.covered);
    if (result.done) {
      setDiscuss(result.missed);
      script.push(
        result.missed.length > 0
          ? { ...saathi.toDiscuss, id: "to-discuss" }
          : { ...saathi.partDone, id: "part-done" },
      );
      partEnded(script);
      return;
    }
    for (const id of result.missed) {
      const line = reexplain(id);
      if (line && !replayed.has(id)) script.push(line);
    }
    script.push({ ...part.ask, id: `${part.id}-ask` });
    play(script, () => listen("answer"));
  };

  // Mishearing once gets the sorry line; a second time in a row opens typing, and in a part the points to tap too.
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

  // S15: the stop holds for the rest of the conversation. Saathi says so, then asks the same turn again, and from then
  // on the browser listens, so no clip is made.
  const recordingStopped = async (turn: Turn | undefined, byTap: boolean) => {
    stopListening();
    player.stop();
    if (byTap) {
      try {
        await stopRecording(token);
      } catch (err) {
        console.error("Could not stop the recording", err);
        setAlert(text.saveError);
        return;
      }
    }
    setStopped(true);
    setMode("keyless");
    const confirm: ScriptLine = { ...saathi.stopConfirm, id: "stop-confirm" };
    const next = () => {
      if (turn === "identity") listen("identity", "keyless");
      else if (turn === "final") listen("final", "keyless");
      else if (turn === "answer" && explained) listen("answer", "keyless");
      else setPhase({ kind: "finished" });
    };
    const again: ScriptLine[] =
      turn === "identity"
        ? [identityAsk]
        : turn === "final"
          ? [finalAsk]
          : part && explained && turn === "answer"
            ? [{ ...part.ask, id: `${part.id}-ask` }]
            : [];
    if (turn === undefined && stage.kind === "part" && !explained && part) {
      play([confirm, ...partScript(part)], () => {
        setExplained(true);
        listen("answer", "keyless");
      });
      return;
    }
    play([confirm, ...again], next);
  };

  const currentTurn = (): Turn | undefined => {
    if (stage.kind === "identity") return "identity";
    if (stage.kind === "final") return "final";
    if (stage.kind === "part" && phase.kind !== "finished") return "answer";
    return undefined;
  };

  const reply = async (turn: Turn, spoken: Spoken) => {
    setPhase({ kind: "check" });
    setAlert(undefined);
    try {
      if (turn === "consent") {
        await saveStart();
        const heard = await hearConsent(token, spoken);
        if (!heard.understood) unclearReply();
        else consented(heard.recordOk);
      } else if (turn === "identity") {
        const heard = await sendIdentity(token, spoken);
        setTyped("");
        if (!heard.heard) {
          if (heard.stopped) await recordingStopped("identity", false);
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
        setTyped("");
        if (!heard.heard) {
          if (heard.stopped) await recordingStopped("final", false);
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
        setTyped("");
        if (!heard.heard) {
          if (heard.stopped) await recordingStopped("answer", false);
          else notHeard("answer");
          return;
        }
        sayYou(heard.transcript);
        setTyped("");
        setTapping(false);
        unheard.current = 0;
        setLatest(heard);
        if (heard.realCheck) setRealCheck(heard.realCheck);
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
      // Today's Sarvam budget is used up: the same turn is asked again and the browser listens.
      if (err instanceof KeylessError) {
        setMode("keyless");
        if (realCheck === "on") setRealCheck("used_up");
        play([{ ...saathi.sorry, id: "sorry" }], () => listen(turn, "keyless"));
        return;
      }
      // No turns left: taps still work for yes or no, and the part can be left with Next part.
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

  // The answer stops counting, its questions leave the list, and Saathi asks the part again without using a try.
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

  // The chip tells the truth (sweep): Recording only while the mic makes a clip that is kept, Text only once none is.
  const keepsVoice = recordOk === true && !stopped && !demo;
  const capturing =
    keepsVoice && mode === "sarvam" && phase.kind === "wait" && phase.listening;
  const chip =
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
      recording={chip}
      voice={voice}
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

  // Typing makes no clip, so there is nothing to stop while the patient types.
  const stopButton = keepsVoice && phase.kind !== "type" && (
    <button
      type="button"
      onClick={() => void recordingStopped(currentTurn(), true)}
      className={`${pill.secondary} self-start py-2 text-base`}
    >
      <Icon name="stop" />
      <PairText text={text.stopRecording} language={language} />
    </button>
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
        {/* On a phone Start stays in reach at the bottom instead of below the choices. */}
        <div className="sticky bottom-3 z-10 lg:hidden">
          <StartButton language={language} onStart={begin} />
        </div>
      </>,
    );

  const current = player.lines[player.index];
  const shownLine: Tri | undefined = current;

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
        {demo && <TourNote>{copy.tour.shortRecord}</TourNote>}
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
        {phase.kind === "wait" && !phase.listening && (
          <p className="text-lg font-semibold text-saathi">
            {pair(text.tapYesNo, language)}
          </p>
        )}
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

  // The patient's turn for identity, the say-back and the last question share one dock.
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

  // His words stay up while they are checked, with the English under them in the tour.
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
              tour="finish"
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
        onClick={player.repeat}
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
      {demo && part.lines.length > tourLines(stage.at) && (
        <TourNote>
          {copy.tour.shortPart(part.lines.length - tourLines(stage.at))}
        </TourNote>
      )}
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
        rows={rows}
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

// The code is new for every session and shown only to the person on this screen (S7).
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
  // On a phone the points sit below the typing box, so they scroll into sight when Saathi asks for a tap.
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

// Saathi's question stays above the box, so the patient knows what to type.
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

// Marks what the tour leaves out, so a viewer never takes the short version for the real one.
function TourNote({ children }: { children: string }) {
  return (
    <p className="self-start rounded-full border border-dashed border-ink-3 bg-surface px-3.5 py-1 text-[15px] font-semibold text-ink-2">
      {children}
    </p>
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

// The patient's language in bold and English under it, not joined on one bold line.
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
