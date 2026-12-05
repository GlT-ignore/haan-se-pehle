import type { ReactNode } from "react";
import { copy } from "../copy.ts";
import { Shell } from "./Shell.tsx";

export function Placeholder({ top, title }: { top: ReactNode; title: string }) {
  return (
    <Shell top={top} side={undefined}>
      <h1 className="text-title-sm font-semibold lg:text-title">{title}</h1>
      <p className="text-lg text-ink-2">{copy.staff.notBuilt}</p>
    </Shell>
  );
}
