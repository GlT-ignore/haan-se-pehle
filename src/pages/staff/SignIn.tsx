import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { StaffPeople } from "../../../shared/schema.ts";
import { getStaffPeople, signIn, SignInRefusedError } from "../../api.ts";
import { Icon } from "../../components/Icon.tsx";
import { useSignedIn } from "../../components/RequireStaff.tsx";
import { backLink, card, focus, pill } from "../../components/styles.ts";
import { TopBar } from "../../components/TopBar.tsx";
import { copy } from "../../copy.ts";

const text = copy.staff;

// Only a path inside this app, so a crafted link cannot send a signed-in person to another site.
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//")
    ? next
    : "/staff";
}

export function groupByDepartment<T extends { department?: string }>(
  people: T[],
): { department: string | undefined; people: T[] }[] {
  const groups = new Map<string | undefined, T[]>([[undefined, []]]);
  for (const person of people)
    groups.set(person.department, [
      ...(groups.get(person.department) ?? []),
      person,
    ]);
  return [...groups]
    .filter(([, members]) => members.length > 0)
    .map(([department, members]) => ({ department, people: members }));
}

export function SignIn() {
  const [people, setPeople] = useState<StaffPeople | undefined>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [staffId, setStaffId] = useState<number | undefined>();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const me = useSignedIn();

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const loaded = await getStaffPeople(controller.signal);
        setPeople(loaded);
        setStaffId(loaded.people[0]?.id);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(err);
        setLoadFailed(true);
      }
    };
    void load();
    return () => controller.abort();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (staffId === undefined) return;
    setBusy(true);
    setError(undefined);
    try {
      await signIn({ staffId, pin });
      navigate(safeNext(params.get("next")), { replace: true });
    } catch (err) {
      if (err instanceof SignInRefusedError)
        setError(
          err.triesLeft === undefined
            ? err.message
            : `${err.message} ${text.triesLeft(err.triesLeft)}`,
        );
      else {
        console.error(err);
        setError(text.signInError);
      }
      setPin("");
      setBusy(false);
    }
  };

  const personCard = (person: StaffPeople["people"][number]) => (
    <label
      key={person.id}
      className={`flex cursor-pointer items-center gap-4 rounded-2xl border-[1.5px] px-5 py-4 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-saathi ${person.id === staffId ? "border-saathi bg-saathi-tint" : "border-hairline bg-surface"}`}
    >
      <input
        type="radio"
        name="staff"
        value={person.id}
        checked={person.id === staffId}
        onChange={() => setStaffId(person.id)}
        className="sr-only"
      />
      <span className="grid size-10 place-items-center rounded-full bg-canvas text-ink-2">
        <Icon name="user" />
      </span>
      <span>
        <span className="block text-xl font-semibold">{person.name}</span>
        <span className="block text-ink-2">{person.title}</span>
      </span>
    </label>
  );

  return (
    <div className="min-h-dvh">
      <TopBar
        language="en"
        context={text.signInTask}
        hospital={people?.hospital}
        help={text.help}
        home={me ? "/staff" : "/"}
      />
      <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-6 pb-8 lg:pt-12">
        <Link to="/" className={backLink}>
          {text.backHome}
        </Link>
        <h1 className="text-title-sm font-semibold lg:text-title">
          {text.signInTitle}
        </h1>
        <p className="text-lg text-ink-2">{text.signInLead}</p>
        {me && (
          <p className="rounded-2xl bg-saathi-tint px-5 py-4 text-lg">
            {text.signedInAs(me.chip)}{" "}
            <Link
              to="/staff"
              className={`font-semibold text-saathi underline underline-offset-4 ${focus}`}
            >
              {text.home}
            </Link>
          </p>
        )}
        {loadFailed && <p role="alert">{text.loadError}</p>}
        {!loadFailed && !people && <p role="status">{text.loading}</p>}
        {people && (
          <form
            onSubmit={submit}
            className={`${card} gap-5 p-5 lg:p-8`}
            noValidate
          >
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 font-semibold">{text.whoLabel}</legend>
              {groupByDepartment(people.people).map((group) =>
                group.department === undefined ? (
                  group.people.map(personCard)
                ) : (
                  <fieldset
                    key={group.department}
                    className="mt-2 flex flex-col gap-3"
                  >
                    <legend className="mb-2 font-semibold text-ink-2">
                      {group.department}
                    </legend>
                    {group.people.map(personCard)}
                  </fieldset>
                ),
              )}
            </fieldset>
            <div className="flex flex-col gap-2">
              <label htmlFor="staff-pin" className="font-semibold">
                {text.pinLabel}
              </label>
              <input
                id="staff-pin"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                pattern="[0-9]*"
                maxLength={8}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                aria-describedby="staff-pin-help"
                className={`min-h-16 rounded-2xl border-[1.5px] border-hairline bg-surface px-5 py-4 text-xl tracking-[0.3em] ${focus}`}
              />
              <p id="staff-pin-help" className="text-ink-3">
                {text.pinHelp}
              </p>
            </div>
            <button
              type="submit"
              disabled={busy || pin.length < 4 || staffId === undefined}
              className={`${pill.primary} w-full font-semibold lg:w-fit`}
            >
              <Icon name="arrow" />
              {busy ? text.signingIn : text.signIn}
            </button>
            {error !== undefined && (
              <p role="alert" className="text-ink-2">
                {error}
              </p>
            )}
          </form>
        )}
        {people?.demoPin !== undefined && (
          <p className="rounded-2xl bg-saathi-tint px-5 py-4 font-semibold text-saathi">
            {text.demoNote(people.demoPin)}
          </p>
        )}
      </main>
    </div>
  );
}
