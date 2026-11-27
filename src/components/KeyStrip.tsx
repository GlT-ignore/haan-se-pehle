import { useEffect, useState } from "react";
import type { Config } from "../../shared/schema.ts";
import { getConfig } from "../api.ts";
import { copy } from "../copy.ts";

const ROWS = ["tts", "stt", "check"] as const;

export function KeyStrip() {
  const [config, setConfig] = useState<Config | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        setConfig(await getConfig(controller.signal));
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error(error);
        setFailed(true);
      }
    };
    void load();
    return () => controller.abort();
  }, []);

  return (
    <section aria-labelledby="setup-heading" className="mt-8 border-t pt-4">
      <h2 id="setup-heading" className="font-semibold">
        {copy.setupHeading}
      </h2>
      <div role="status">
        {failed && <p>{copy.setupError}</p>}
        {!failed && !config && <p>{copy.setupLoading}</p>}
        {config && (
          <ul className="mt-2 space-y-1">
            {ROWS.map((row) => (
              <li key={row}>
                {copy.setup[row].label}: {copy.setup[row][config[row]]}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
