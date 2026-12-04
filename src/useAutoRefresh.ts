import { useEffect, useEffectEvent, useRef, useState } from "react";

const REFRESH_MS = 20_000;

// Loads a screen's data again every 20 seconds and when the tab shows again: never while the tab is hidden or the
// screen says skip, one request at a time. A refresh that does not finish keeps the data on screen.
export function useAutoRefresh<T>(
  load: ((signal: AbortSignal) => Promise<T>) | undefined,
  apply: (value: T) => void,
  skip: () => boolean = () => false,
) {
  const [failed, setFailed] = useState(false);
  const running = useRef<AbortController | undefined>(undefined);
  const start = useEffectEvent(() =>
    document.hidden || skip() ? undefined : load,
  );
  // An Effect Event sees the render it is called in, so the check after the wait is a call of its own.
  const finish = useEffectEvent((value: T) => {
    if (!skip()) apply(value);
  });

  useEffect(() => {
    const tick = async () => {
      const fetchLatest = start();
      if (!fetchLatest || running.current) return;
      const controller = new AbortController();
      running.current = controller;
      try {
        const value = await fetchLatest(controller.signal);
        if (controller.signal.aborted) return;
        finish(value);
        setFailed(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("A background refresh did not finish", error);
        setFailed(true);
      } finally {
        if (running.current === controller) running.current = undefined;
      }
    };
    const onShow = () => {
      if (!document.hidden) void tick();
    };
    const timer = setInterval(() => void tick(), REFRESH_MS);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
      running.current?.abort();
    };
  }, []);

  // An action on the screen calls this first, so an answer fetched before it cannot land after it.
  const cancel = () => running.current?.abort();
  return { failed, cancel };
}
