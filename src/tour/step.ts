import { useEffect, useRef } from "react";
import { director, Stopped, type Director, type Ring } from "./director.ts";

export type StepProps = {
  // A new number starts the step's script again (Back, Replay, a new language).
  run: number;
  caption: (text: string) => void;
  ring: (ring: Ring | undefined) => void;
  onDone: () => void;
  onError: (error: unknown) => void;
};

// Runs a step's script once per run; leaving the step stops it at its next wait. The step ends only once its last
// caption was up long enough to read.
export function useStep(
  step: StepProps,
  script: (d: Director) => Promise<void>,
) {
  const latest = useRef({ step, script });
  latest.current = { step, script };

  useEffect(() => {
    const controller = new AbortController();
    const { step: props, script: play } = latest.current;
    const go = async () => {
      try {
        const d = director(controller.signal, props.ring, props.caption);
        await play(d);
        await d.hold();
        props.onDone();
      } catch (error) {
        if (!(error instanceof Stopped)) props.onError(error);
      }
    };
    void go();
    return () => {
      controller.abort();
      latest.current.step.ring(undefined);
    };
  }, [step.run]);
}
