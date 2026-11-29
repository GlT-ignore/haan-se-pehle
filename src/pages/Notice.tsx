import type { ReactNode } from "react";
import { Link } from "react-router";
import { pill } from "../components/styles.ts";
import { TopBar } from "../components/TopBar.tsx";
import { copy } from "../copy.ts";

// A page that is not there, or a link that no longer works, still sits in the app with a way on.
export function Notice({
  title,
  text,
  context = copy.productName,
  children,
}: {
  title: string;
  text: string;
  context?: string;
  children?: ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <TopBar language="en" context={context} help={copy.noticeHelp} />
      <main className="mx-auto flex max-w-[1440px] justify-center px-4 py-10 lg:px-16 lg:py-24">
        <section className="flex w-full max-w-xl flex-col items-start gap-5 rounded-3xl border border-hairline bg-surface p-6 shadow-card lg:p-10">
          <span
            aria-hidden="true"
            className="grid size-12 place-items-center rounded-[14px] bg-ink pt-0.5 text-xl font-semibold text-surface"
          >
            {copy.mark}
          </span>
          <div className="flex flex-col gap-2">
            <h1 className="text-title-sm font-semibold lg:text-title">
              {title}
            </h1>
            <p className="text-body text-ink-2">{text}</p>
          </div>
          {children}
          <Link to="/" className={`${pill.primary} font-semibold`}>
            {copy.home}
          </Link>
        </section>
      </main>
    </div>
  );
}
