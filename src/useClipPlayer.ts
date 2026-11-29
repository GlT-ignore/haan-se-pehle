import { useEffect, useRef, useState } from "react";
import {
  forVoice,
  type Language,
  type SpokenLine,
  type Voice,
} from "../shared/schema.ts";

export const PlayerStatus = {
  idle: "idle",
  loading: "loading",
  playing: "playing",
  paused: "paused",
  done: "done",
  error: "error",
} as const;
export type PlayerStatus = (typeof PlayerStatus)[keyof typeof PlayerStatus];

const SLOW_RATE = 0.85;
// A script version from Procedures can be live before its clips exist (the hernia example has none), so a line with no
// clip on the server shows as a caption that stays up about as long as reading it takes.
const VERSION_CLIP = /^v\d+\//;
const BREATH_TICK_MS = 100;
const captionMs = (text: string, slow: boolean) =>
  Math.min(14_000, Math.max(2_500, 1_500 + 70 * text.length)) /
  (slow ? SLOW_RATE : 1);

// src overrides the clip path for audio made per answer, such as the read-back of the patient's words.
export type ScriptLine = SpokenLine & { id: string; src?: string };
// clips: the version's own clips the server has for this voice. Without it, a missing clip still falls back to the
// caption after a failed load.
export type Speech = {
  language: Language;
  voice: Voice;
  clips?: ReadonlySet<string>;
  // The demo tour leaves a breath after each line, which does not run out while held (the tour's Pause).
  breath?: { ms: number; held: () => boolean };
};

// The first play() runs inside the Start tap, so phones let the same <audio> element play every later clip.
// start() takes the voice with the script because a Listen tap picks a voice and plays it in the same tap.
export function useClipPlayer(onLine: (line: ScriptLine) => void) {
  const audio = useRef<HTMLAudioElement>(null);
  const speech = useRef<Speech>(undefined);
  const retried = useRef(false);
  const stopped = useRef(false);
  const afterEnd = useRef<() => void>(undefined);
  const caption = useRef<{ timer?: ReturnType<typeof setTimeout> }>(undefined);
  const breathing = useRef<ReturnType<typeof setInterval>>(undefined);
  // The timers and media events read the line from here: a caption's timer outlives the render that set it.
  const at = useRef<{ script: ScriptLine[]; index: number }>({
    script: [],
    index: 0,
  });
  const [lines, setLines] = useState<ScriptLine[]>([]);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<PlayerStatus>(PlayerStatus.idle);
  const [slow, setSlow] = useState(false);

  // A breath or a caption that outlives the page would start the next line, or the patient's turn, somewhere else.
  useEffect(
    () => () => {
      clearInterval(breathing.current);
      clearTimeout(caption.current?.timer);
    },
    [],
  );

  const play = async (element: HTMLAudioElement) => {
    try {
      await element.play();
    } catch (error) {
      // A new clip aborts the old play(); a load failure arrives as the error event.
      if (error instanceof DOMException && error.name === "NotAllowedError")
        setStatus(PlayerStatus.paused);
      else if (!(error instanceof DOMException)) console.error(error);
    }
  };

  const load = (script: ScriptLine[], position: number) => {
    const element = audio.current;
    const line = script[position];
    if (!element || !line || !speech.current) return;
    retried.current = false;
    stopped.current = false;
    clearInterval(breathing.current);
    clearTimeout(caption.current?.timer);
    caption.current = undefined;
    at.current = { script, index: position };
    setLines(script);
    setIndex(position);
    const clips = speech.current.clips;
    if (
      clips &&
      line.src === undefined &&
      VERSION_CLIP.test(line.audio) &&
      !clips.has(line.audio)
    ) {
      // Marked as a caption before the pause, so the pause of the last clip is not taken for the patient's.
      caption.current = {};
      element.pause();
      onLine(line);
      showCaption();
      return;
    }
    setStatus(PlayerStatus.loading);
    element.src =
      line.src ??
      [
        "/audio",
        speech.current.voice,
        speech.current.language,
        `${line.audio}.mp3`,
      ].join("/");
    element.defaultPlaybackRate = slow ? SLOW_RATE : 1;
    element.playbackRate = element.defaultPlaybackRate;
    onLine(line);
    void play(element);
  };

  const advance = () => {
    const { script, index: current } = at.current;
    if (current + 1 < script.length) {
      load(script, current + 1);
      return;
    }
    setStatus(PlayerStatus.done);
    const next = afterEnd.current;
    afterEnd.current = undefined;
    next?.();
  };

  const showCaption = () => {
    const line = at.current.script[at.current.index];
    if (!line || !speech.current) return;
    caption.current = {
      timer: setTimeout(
        advance,
        captionMs(line[speech.current.language], slow),
      ),
    };
    setStatus(PlayerStatus.playing);
  };

  const speaking =
    status === PlayerStatus.playing || status === PlayerStatus.loading;

  const element = {
    ref: audio,
    onPlaying: () => setStatus(PlayerStatus.playing),
    // A lock screen, a call or a headset can pause the clip; the pause that comes just before ended, our own stop() and
    // the failed load under a caption are not one.
    onPause: () => {
      const current = audio.current;
      if (!current || current.ended || stopped.current || caption.current)
        return;
      setStatus(PlayerStatus.paused);
    },
    onEnded: () => {
      const breath = speech.current?.breath;
      if (!breath) {
        advance();
        return;
      }
      let left = breath.ms;
      breathing.current = setInterval(() => {
        if (!breath.held()) left -= BREATH_TICK_MS;
        if (left > 0) return;
        clearInterval(breathing.current);
        advance();
      }, BREATH_TICK_MS);
    },
    onError: () => {
      const current = audio.current;
      // pause() leaves the src loading, so a late error must not retry a clip the patient stopped or one a caption
      // replaced.
      if (!current || stopped.current || caption.current) return;
      const line = at.current.script[at.current.index];
      if (retried.current && VERSION_CLIP.test(line?.audio ?? "")) {
        showCaption();
        return;
      }
      if (retried.current) {
        // The src of a read-back holds the patient link token, so the line id is logged instead.
        console.error(`Clip for line ${line?.id} did not load after a retry`);
        setStatus(PlayerStatus.error);
        return;
      }
      retried.current = true;
      current.load();
      void play(current);
    },
  };

  return {
    element,
    lines,
    index,
    status,
    speaking,
    slow,
    // after runs once, when the last line ends on its own; stop() and a new start() drop it.
    start: (
      script: ScriptLine[],
      at: number,
      next: Speech,
      after?: () => void,
    ) => {
      speech.current = next;
      afterEnd.current = after;
      load(
        script.map((line) => forVoice(line, next.voice)),
        at,
      );
    },
    repeat: () =>
      load(lines, status === PlayerStatus.done ? lines.length - 1 : index),
    togglePause: () => {
      const current = audio.current;
      if (!current) return;
      if (caption.current) {
        if (caption.current.timer === undefined) showCaption();
        else {
          clearTimeout(caption.current.timer);
          caption.current = {};
          setStatus(PlayerStatus.paused);
        }
        return;
      }
      if (speaking) {
        current.pause();
        setStatus(PlayerStatus.paused);
      } else void play(current);
    },
    toggleSlow: () => {
      const next = !slow;
      setSlow(next);
      if (!audio.current) return;
      audio.current.defaultPlaybackRate = next ? SLOW_RATE : 1;
      audio.current.playbackRate = audio.current.defaultPlaybackRate;
    },
    stop: () => {
      afterEnd.current = undefined;
      stopped.current = true;
      clearInterval(breathing.current);
      clearTimeout(caption.current?.timer);
      caption.current = undefined;
      audio.current?.pause();
      setStatus(PlayerStatus.done);
    },
  };
}
