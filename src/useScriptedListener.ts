import { useEffect, useRef, useState } from "react";
import { tourPause } from "./tour/director.ts";
import type { Listened } from "./useListener.ts";

// About the pace of calm speech, for when Ramesh's clip is missing.
const LEAD_IN_WORDS = 2;
const WORD_MS = 320;
const TICK_MS = 80;
const AFTER_CLIP_MS = 500;

export const replyMs = (text: string, clipMs?: number) =>
  clipMs === undefined
    ? (text.split(" ").length + LEAD_IN_WORDS + 1) * WORD_MS
    : clipMs + AFTER_CLIP_MS;

// Stands in for browser speech in the tour, so the real conversation code runs with no microphone.
export function useScriptedListener(onHeard: (heard: Listened) => void) {
  const [listening, setListening] = useState(false);
  const [words, setWords] = useState("");
  const timer = useRef<number>(undefined);
  const reply = useRef("");
  const voice = useRef<HTMLAudioElement>(undefined);
  const heardRef = useRef(onHeard);

  useEffect(() => {
    heardRef.current = onHeard;
  });
  useEffect(
    () => () => {
      window.clearInterval(timer.current);
      voice.current?.pause();
    },
    [],
  );

  const stop = () => {
    window.clearInterval(timer.current);
    timer.current = undefined;
    voice.current?.pause();
    setListening(false);
  };

  const deliver = () => {
    stop();
    heardRef.current({ kind: "text", text: reply.current, source: "browser" });
  };

  const audioFor = (src: string) => {
    if (typeof Audio === "undefined") return undefined;
    voice.current ??= new Audio();
    voice.current.src = src;
    return voice.current;
  };

  return {
    listening,
    words,
    say: (text: string, clip?: string) => {
      stop();
      reply.current = text;
      setWords("");
      setListening(true);
      const all = text.split(" ");
      const audio = clip === undefined ? undefined : audioFor(clip);
      let failed = audio === undefined;
      let shown = -LEAD_IN_WORDS;
      let ticks = 0;
      let afterClip = 0;
      if (audio) {
        const untrack = tourPause.track(audio);
        audio.onerror = () => {
          failed = true;
        };
        audio.onended = untrack;
        void audio.play().catch(() => {
          failed = true;
        });
      }
      timer.current = window.setInterval(() => {
        if (tourPause.paused) return;
        if (audio && !failed) {
          if (audio.ended) {
            setWords(text);
            afterClip += TICK_MS;
            if (afterClip >= AFTER_CLIP_MS) deliver();
            return;
          }
          const length = audio.duration;
          if (Number.isFinite(length) && length > 0)
            setWords(
              all
                .slice(0, Math.ceil((audio.currentTime / length) * all.length))
                .join(" "),
            );
          return;
        }
        ticks += 1;
        if (ticks * TICK_MS < WORD_MS) return;
        ticks = 0;
        shown += 1;
        if (shown < 1) return;
        if (shown <= all.length) setWords(all.slice(0, shown).join(" "));
        else deliver();
      }, TICK_MS);
    },
    finish: () => {
      if (timer.current !== undefined) deliver();
    },
    cancel: stop,
  };
}
