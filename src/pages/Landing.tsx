import { lazy, Suspense, useState } from "react";
import { Link, useNavigate } from "react-router";
import { RefusedError, startDemo, turnOnRealCheck } from "../api.ts";
import { Icon } from "../components/Icon.tsx";
import { card, focus, pill } from "../components/styles.ts";
import { copy } from "../copy.ts";

const text = copy.landing;

// The visual carries a part of the operation script, so it loads on its own and the patient link never downloads it.
const Visual = lazy(async () => ({
  default: (await import("../components/LandingVisual.tsx")).LandingVisual,
}));

export function Landing() {
  const navigate = useNavigate();
  const [trying, setTrying] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const tryIt = async () => {
    setTrying(true);
    setError(undefined);
    try {
      const demo = await startDemo("hi");
      // Visitors get the AI check real patients get; without a key or calls left, the basic check carries on.
      try {
        await turnOnRealCheck(demo.patientToken);
      } catch (err) {
        console.error("Could not turn on the real check for the demo", err);
      }
      await navigate(`/s/${demo.patientToken}`);
    } catch (err) {
      console.error("Could not open a demo conversation", err);
      setError(err instanceof RefusedError ? err.message : text.patientError);
      setTrying(false);
    }
  };

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-4 lg:h-20 lg:px-16 short:h-16">
        <Link
          to="/"
          aria-label={copy.productName}
          className={`flex items-center gap-3 rounded-xl ${focus}`}
        >
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-[11px] bg-ink pt-0.5 text-lg font-semibold text-surface"
          >
            {copy.mark}
          </span>
          <span aria-hidden="true">
            <span className="block font-semibold">{copy.productNameHi}</span>
            <span className="block text-ink-2">{copy.productName}</span>
          </span>
        </Link>
        <Link
          to="/staff/sign-in"
          className={`ml-auto hidden h-11 items-center rounded-full border border-hairline bg-surface px-5 font-semibold transition-colors hover:border-ink-3 hover:bg-canvas sm:flex ${focus}`}
        >
          {text.staff}
        </Link>
      </header>

      <main className="mx-auto flex max-w-[1440px] flex-col gap-14 px-4 pt-6 pb-12 lg:gap-24 lg:px-16 lg:pt-14 lg:pb-20 short:pt-4">
        <section className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)] lg:gap-16">
          <div className="flex flex-col gap-6 lg:gap-8 lg:pt-10 short:gap-5 short:pt-0">
            <p className="font-semibold text-saathi">{text.eyebrow}</p>
            <h1 className="text-[40px] leading-[46px] font-semibold tracking-[-0.01em] text-balance lg:text-[60px] lg:leading-[66px] short:text-[48px] short:leading-[54px]">
              {text.title}
            </h1>
            <p className="max-w-[640px] text-body text-pretty text-ink-2 short:text-lg">
              {text.lead}
            </p>
            <div className="flex flex-col gap-2">
              <Link
                to="/demo"
                className={`${pill.primary} w-full font-semibold sm:w-fit`}
              >
                <Icon name="play" />
                {text.watch}
              </Link>
              <p className="text-pretty text-ink-3">{text.watchNote}</p>
            </div>
            <div className="grid gap-5 border-t border-hairline pt-6 sm:grid-cols-2 lg:max-w-[640px] short:pt-5">
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={trying}
                  onClick={() => void tryIt()}
                  className={`${pill.secondary} w-full font-medium disabled:opacity-60`}
                >
                  <Icon name="mic" />
                  {trying ? text.patientStarting : text.patient}
                </button>
                <p className="text-pretty text-ink-3">{text.patientNote}</p>
                {error && (
                  <p role="alert" className="text-ramesh">
                    {error}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <Link
                  to="/staff/sign-in"
                  className={`${pill.secondary} w-full font-medium`}
                >
                  <Icon name="user" />
                  {text.staff}
                </Link>
                <p className="text-pretty text-ink-3">{text.staffNote}</p>
              </div>
            </div>
          </div>
          <Suspense fallback={<div className="min-h-[560px]" />}>
            <Visual />
          </Suspense>
        </section>

        <section
          aria-labelledby="roles"
          className="flex flex-col gap-6 lg:gap-8"
        >
          <h2 id="roles" className="text-title-sm font-semibold lg:text-title">
            {text.rolesTitle}
          </h2>
          <ol className="grid gap-4 lg:grid-cols-3 lg:gap-6">
            {text.roles.map((role, n) => (
              <li key={role.title} className={`${card} gap-3 p-6 lg:p-8`}>
                <span className="grid size-10 place-items-center rounded-full bg-saathi-tint font-semibold text-saathi">
                  {n + 1}
                </span>
                <h3 className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-xl font-semibold">{role.title}</span>
                  <span className="text-ink-3">{role.who}</span>
                </h3>
                <p className="text-lg text-pretty text-ink-2">{role.text}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="mx-auto flex max-w-[1440px] flex-col gap-1 border-t border-hairline px-4 py-6 lg:px-16">
        <p className="font-semibold text-pretty text-ink-2">
          {copy.notConsent}
        </p>
        <p className="text-pretty text-ink-3">{text.demoData}</p>
      </footer>
    </div>
  );
}
