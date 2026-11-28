import { useEffect, useState } from "react";
import type { DemoStart } from "../../shared/schema.ts";
import { RefusedError, startDemo } from "../api.ts";
import { copy } from "../copy.ts";
import { PatientSession } from "./Patient.tsx";

const text = copy.demo;

export function Demo() {
  const [demo, setDemo] = useState<DemoStart | undefined>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    // React runs effects twice in development, so only the run still mounted shows its session.
    let current = true;
    const start = async () => {
      try {
        const started = await startDemo();
        if (current) setDemo(started);
      } catch (err) {
        if (!current) return;
        console.error("Could not start the demo", err);
        setError(err instanceof RefusedError ? err.message : text.error);
      }
    };
    void start();
    return () => {
      current = false;
    };
  }, []);

  if (!demo)
    return (
      <main className="grid min-h-dvh place-items-center p-4 text-center">
        <p role={error ? "alert" : "status"} className="text-body text-ink-2">
          {error ?? text.starting}
        </p>
      </main>
    );

  return (
    <>
      <p
        role="note"
        className="bg-saathi-tint px-4 py-2 text-center font-semibold text-saathi"
      >
        {text.banner}
      </p>
      <PatientSession token={demo.patientToken} demo={demo} />
    </>
  );
}
