import { useEffect, useRef, useState } from "react";
import type { Listened } from "./useListener.ts";

// A short pause before Ramesh starts, then about the pace of calm speech.
const LEAD_IN_WORDS = 2;
const WORD_MS = 320;

// Ramesh in the Play demo: his scripted words appear as if heard, then reach the page the way browser speech does,
// so the real conversation code runs with no microphone.
export function useScriptedListener(onHeard: (heard: Listened) => void) {
  const [listening, setListening] = useState(false);
  const [words, setWords] = useState("");
  const timer = useRef<number>(undefined);
  const reply = useRef("");
  const heardRef = useRef(onHeard);

  useEffect(() => {
    heardRef.current = onHeard;
  });
  useEffect(() => () => window.clearInterval(timer.current), []);

  const stop = () => {
    window.clearInterval(timer.current);
    timer.current = undefined;
    setListening(false);
  };

  const deliver = () => {
    stop();
    heardRef.current({ kind: "text", text: reply.current, source: "browser" });
  };

  return {
    listening,
    words,
    say: (text: string) => {
      stop();
      reply.current = text;
      setWords("");
      setListening(true);
      const all = text.split(" ");
      let shown = -LEAD_IN_WORDS;
      timer.current = window.setInterval(() => {
        shown += 1;
        if (shown < 1) return;
        if (shown <= all.length) setWords(all.slice(0, shown).join(" "));
        else deliver();
      }, WORD_MS);
    },
    finish: () => {
      if (timer.current !== undefined) deliver();
    },
    cancel: stop,
  };
}
