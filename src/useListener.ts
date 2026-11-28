import { useEffect, useRef, useState } from "react";
import { RECORD_SECONDS } from "../shared/rules.ts";
import type { Language, Mode } from "../shared/schema.ts";

const SILENCE_MS = 2_000;
const FIRST_WORDS_MS = 6_000;
// Some browsers never fire onaudiostart, so the turn ends this long after start even without it.
const MIC_WAIT_MS = 45_000;
const TICK_MS = 100;
// Root mean square of the mic signal; quiet rooms sit near 0.005 and speech at arm's length well above 0.02.
const SPEECH_LEVEL = 0.015;
// Safari records only mp4; Chrome and Firefox record webm or ogg. Sarvam takes all three.
const RECORDING_TYPES = [
  "audio/webm;codecs=opus",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

export type Listened =
  | { kind: "audio"; blob: Blob }
  | { kind: "text"; text: string; source: "browser" }
  | { kind: "silent" }
  | { kind: "blocked" };

// lib.dom ships the SpeechRecognition events but not the class (developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition).
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onaudiostart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

// Every start bumps run, and a result from an older run is dropped: a Repeat tap during the permission prompt, a tap
// on Yes just as the recording stops, or leaving the page must never deliver a stale answer or leave the mic on.
export function useListener(onHeard: (heard: Listened) => void) {
  const [listening, setListening] = useState(false);
  const [words, setWords] = useState("");
  // tapped is true for the patient's own I'm done, never for a timeout.
  const end = useRef<(deliver: boolean, tapped?: boolean) => void>(undefined);
  const run = useRef(0);
  const context = useRef<AudioContext>(undefined);
  const heardRef = useRef(onHeard);

  useEffect(() => {
    heardRef.current = onHeard;
  });
  useEffect(
    () => () => {
      run.current += 1;
      end.current?.(false);
      void context.current?.close();
    },
    [],
  );

  const deliver = (thisRun: number, heard: Listened) => {
    if (thisRun !== run.current) return;
    setListening(false);
    heardRef.current(heard);
  };

  const record = async (thisRun: number) => {
    // I'm done during the permission prompt ends the turn as soon as the mic opens.
    let doneEarly = false;
    const early = () => {
      end.current = undefined;
      doneEarly = true;
    };
    end.current = early;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      console.error("The microphone did not open", error);
      if (end.current === early) end.current = undefined;
      deliver(thisRun, { kind: "blocked" });
      return;
    }
    if (thisRun !== run.current || doneEarly) {
      stream.getTracks().forEach((track) => track.stop());
      deliver(thisRun, { kind: "silent" });
      return;
    }
    let timer: number | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    try {
      const type = RECORDING_TYPES.find((t) =>
        MediaRecorder.isTypeSupported(t),
      );
      const recorder = new MediaRecorder(stream, { mimeType: type });
      const chunks: Blob[] = [];
      // iOS keeps an AudioContext made outside a tap suspended, so prime() makes it during the Start tap.
      const audio = context.current ?? new AudioContext();
      context.current = audio;
      const analyser = audio.createAnalyser();
      const meter = audio.createMediaStreamSource(stream);
      source = meter;
      meter.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const startedAt = performance.now();
      let quietSince = startedAt;
      let spoke = false;

      timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        const now = performance.now();
        if (Math.sqrt(sum / samples.length) > SPEECH_LEVEL) {
          spoke = true;
          quietSince = now;
        }
        if (
          (spoke && now - quietSince > SILENCE_MS) ||
          now - startedAt > RECORD_SECONDS * 1000
        )
          end.current?.(true);
      }, TICK_MS);

      let keep = true;
      let tapped = false;
      recorder.ondataavailable = (event) => chunks.push(event.data);
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        meter.disconnect();
        if (!keep) return;
        // A running meter that never heard speech means silence, which costs a paid upload for nothing. A quiet
        // speaker can stay under the level, so the patient's own I'm done always uploads.
        deliver(
          thisRun,
          audio.state === "running" && !spoke && !tapped
            ? { kind: "silent" }
            : {
                kind: "audio",
                blob: new Blob(chunks, { type: recorder.mimeType }),
              },
        );
      };
      end.current = (deliverIt, byTap = false) => {
        end.current = undefined;
        keep = deliverIt;
        tapped = byTap;
        window.clearInterval(timer);
        if (!deliverIt) setListening(false);
        if (recorder.state !== "inactive") recorder.stop();
      };
      recorder.start();
    } catch (error) {
      // Safari before 14.1 has no MediaRecorder, and the constructor refuses a type it cannot record.
      console.error("The recorder did not start", error);
      window.clearInterval(timer);
      source?.disconnect();
      end.current = undefined;
      stream.getTracks().forEach((track) => track.stop());
      deliver(thisRun, { kind: "blocked" });
    }
  };

  const recognize = (thisRun: number, language: Language) => {
    const found = window as unknown as {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    const Recognition =
      found.SpeechRecognition ?? found.webkitSpeechRecognition;
    if (!Recognition) {
      deliver(thisRun, { kind: "blocked" });
      return;
    }
    const recognition = new Recognition();
    recognition.lang = `${language}-IN`;
    recognition.continuous = true;
    recognition.interimResults = true;
    // The waits start when the mic opens, so time spent on the permission prompt does not count.
    let startedAt: number | undefined;
    const calledAt = performance.now();
    let lastWordsAt = 0;
    let text = "";
    let outcome: Listened | undefined;
    let keep = true;

    recognition.onaudiostart = () => {
      startedAt = performance.now();
    };
    recognition.onresult = (event) => {
      text = Array.from(event.results, (result) => result[0].transcript)
        .join(" ")
        .trim();
      setWords(text);
      lastWordsAt = performance.now();
    };
    recognition.onerror = (event) => {
      if (
        event.error === "not-allowed" ||
        event.error === "service-not-allowed"
      )
        outcome = { kind: "blocked" };
    };
    const timer = window.setInterval(() => {
      const now = performance.now();
      const open = startedAt === undefined ? 0 : now - startedAt;
      if (
        (!text && open > FIRST_WORDS_MS) ||
        (text && now - lastWordsAt > SILENCE_MS) ||
        open > RECORD_SECONDS * 1000 ||
        (startedAt === undefined && now - calledAt > MIC_WAIT_MS)
      )
        end.current?.(true);
    }, TICK_MS);
    const stop = (deliverIt: boolean) => {
      if (end.current === stop) end.current = undefined;
      keep = deliverIt;
      window.clearInterval(timer);
      if (deliverIt) recognition.stop();
      else recognition.abort();
    };
    recognition.onend = () => {
      window.clearInterval(timer);
      if (end.current === stop) end.current = undefined;
      if (!keep) return;
      deliver(
        thisRun,
        outcome ??
          (text
            ? { kind: "text", text, source: "browser" }
            : { kind: "silent" }),
      );
    };
    end.current = stop;
    try {
      recognition.start();
    } catch (error) {
      console.error("Speech recognition did not start", error);
      stop(false);
      deliver(thisRun, { kind: "blocked" });
    }
  };

  return {
    listening,
    words,
    // Called inside a tap, so the audio context that measures the mic is allowed to run on every phone.
    prime: () => {
      context.current ??= new AudioContext();
      void context.current.resume();
    },
    start: (mode: Mode, language: Language) => {
      end.current?.(false);
      run.current += 1;
      setWords("");
      setListening(true);
      if (mode === "sarvam") void record(run.current);
      else recognize(run.current, language);
    },
    finish: () => end.current?.(true, true),
    cancel: () => {
      end.current?.(false);
      run.current += 1;
      setListening(false);
    },
  };
}
