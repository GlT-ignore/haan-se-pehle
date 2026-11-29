import { useEffect, useState } from "react";
import type { Config } from "../../shared/schema.ts";
import { getConfig } from "../api.ts";
import { copy } from "../copy.ts";
import { card } from "./styles.ts";

const ROWS = ["stt", "check"] as const;

// Staff see what each Sarvam feature runs on; patients and the landing page never see this.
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
    <section aria-labelledby="setup-heading" className={`${card} gap-3 p-6`}>
      <h2 id="setup-heading" className="font-semibold">
        {copy.setupHeading}
      </h2>
      <div role="status" className="text-lg text-ink-2">
        {failed && <p>{copy.setupError}</p>}
        {!failed && !config && <p>{copy.setupLoading}</p>}
        {config && (
          <ul className="flex flex-col gap-2">
            {ROWS.map((row) => (
              <li key={row}>
                <span className="font-semibold text-ink">
                  {copy.setup[row].label}
                </span>
                : {copy.setup[row][config[row]]}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
