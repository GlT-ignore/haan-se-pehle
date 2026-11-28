import { useRef, useState } from "react";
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

export type ScriptLine = SpokenLine & { id: string };
export type Speech = { language: Language; voice: Voice };

// The first play() runs inside the Start tap, so phones let the same <audio> element play every later clip.
// start() takes the voice with the script because a Listen tap picks a voice and plays it in the same tap.
export function useClipPlayer(onLine: (line: ScriptLine) => void) {
  const audio = useRef<HTMLAudioElement>(null);
  const speech = useRef<Speech>(undefined);
  const retried = useRef(false);
  const stopped = useRef(false);
  const [lines, setLines] = useState<ScriptLine[]>([]);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<PlayerStatus>(PlayerStatus.idle);
  const [slow, setSlow] = useState(false);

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

  const load = (script: ScriptLine[], at: number) => {
    const element = audio.current;
    const line = script[at];
    if (!element || !line || !speech.current) return;
    retried.current = false;
    stopped.current = false;
    setLines(script);
    setIndex(at);
    setStatus(PlayerStatus.loading);
    element.src = [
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

  const speaking =
    status === PlayerStatus.playing || status === PlayerStatus.loading;

  const element = {
    ref: audio,
    onPlaying: () => setStatus(PlayerStatus.playing),
    // A lock screen, a call or a headset can pause the clip; the pause that comes just before ended and our own stop() are not one.
    onPause: () => {
      const current = audio.current;
      if (!current || current.ended || stopped.current) return;
      setStatus(PlayerStatus.paused);
    },
    onEnded: () => {
      if (index + 1 < lines.length) load(lines, index + 1);
      else setStatus(PlayerStatus.done);
    },
    onError: () => {
      const current = audio.current;
      // pause() leaves the src loading, so a late error must not retry a clip the patient stopped.
      if (!current || stopped.current) return;
      if (retried.current) {
        console.error(`Clip ${current.src} did not load after a retry`);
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
    start: (script: ScriptLine[], at: number, next: Speech) => {
      speech.current = next;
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
      stopped.current = true;
      audio.current?.pause();
      setStatus(PlayerStatus.done);
    },
  };
}
