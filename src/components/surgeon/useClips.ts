import { useEffect, useRef, useState } from "react";

export const PLAY_ALL = "all";

// One audio element for the page, so starting a clip stops the one before it. Play all plays every kept clip in the
// order it was said; a clip that fails to load is skipped.
export function useClips() {
  const audio = useRef<HTMLAudioElement>(undefined);
  const queue = useRef<string[]>([]);
  const [playing, setPlaying] = useState<string | undefined>();

  const stop = () => {
    queue.current = [];
    audio.current?.pause();
    setPlaying(undefined);
  };

  const next = async () => {
    const url = queue.current.shift();
    const player = (audio.current ??= new Audio());
    if (!url) {
      setPlaying(undefined);
      return;
    }
    player.onended = () => void next();
    player.onerror = () => void next();
    player.src = url;
    try {
      await player.play();
    } catch (error) {
      console.error("A clip did not play", error);
      stop();
    }
  };

  const start = (urls: string[], key: string) => {
    if (playing === key) {
      stop();
      return;
    }
    audio.current?.pause();
    queue.current = [...urls];
    setPlaying(key);
    void next();
  };

  useEffect(
    () => () => {
      queue.current = [];
      audio.current?.pause();
    },
    [],
  );

  return {
    playing,
    play: (url: string) => start([url], url),
    playAll: (urls: string[]) => start(urls, PLAY_ALL),
  };
}

export type Clips = ReturnType<typeof useClips>;
