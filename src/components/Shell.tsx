import type { ReactNode } from "react";

// Laptop layout from Figma: 64 px margins, an 880 px main column and a 400 px side column at 1440.
export function Shell({
  top,
  side,
  children,
}: {
  top: ReactNode;
  side: ReactNode | undefined;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      {top}
      <div className="mx-auto flex max-w-[1440px] gap-8 px-4 pt-3.5 pb-8 lg:px-16 lg:py-8">
        {/* With nothing beside it, the column is centered instead of leaving an empty side column. */}
        <main
          className={`flex min-w-0 flex-1 flex-col gap-4 lg:gap-6 ${side === undefined ? "mx-auto max-w-[880px]" : ""}`}
        >
          {children}
        </main>
        {side !== undefined && (
          <aside className="hidden w-[400px] shrink-0 flex-col gap-4 xl:flex">
            {side}
          </aside>
        )}
      </div>
    </div>
  );
}
