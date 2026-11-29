import { useContext, useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import type { StaffMe, StaffRole } from "../../shared/schema.ts";
import { getStaffMe, signOut } from "../api.ts";
import { InTour } from "../tour/context.ts";
import { copy } from "../copy.ts";
import { backLink } from "./styles.ts";
import { TopBar } from "./TopBar.tsx";

const text = copy.staff;

type Check =
  | { kind: "checking" }
  | { kind: "error" }
  | { kind: "signed-out" }
  | { kind: "signed-in"; me: StaffMe };

export function useSignOut(): () => Promise<void> {
  const navigate = useNavigate();
  return async () => {
    try {
      await signOut();
    } catch (error) {
      console.error(error);
    }
    navigate("/staff/sign-in");
  };
}

// The staff top bar: hospital from the server, "Sunita · Counselor", Sign out and a logo that goes to the staff home.
// The help sheet is the staff one: the patient's lines are about talking to Saathi. The tour's visitor is not
// signed in, so there the logo stays on the landing page.
export function StaffTopBar({
  me,
  context,
  help = text.help,
}: {
  me: StaffMe;
  context: string;
  help?: readonly string[];
}) {
  const leave = useSignOut();
  const tour = useContext(InTour);
  return (
    <TopBar
      language="en"
      context={context}
      person={me.chip}
      hospital={me.hospital}
      onSignOut={tour ? undefined : () => void leave()}
      help={help}
      home={tour ? "/" : "/staff"}
    />
  );
}

// Who is signed in on this browser, for screens that anyone may open. Skipped while it is not needed yet.
export function useSignedIn(skip = false): StaffMe | undefined {
  const [me, setMe] = useState<StaffMe | undefined>();
  useEffect(() => {
    if (skip) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        setMe(await getStaffMe(controller.signal));
      } catch (err) {
        if (!controller.signal.aborted)
          console.error("Could not check the sign-in", err);
      }
    };
    void load();
    return () => controller.abort();
  }, [skip]);
  return me;
}

function Message({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto max-w-xl p-4 text-lg lg:pt-16">{children}</main>
  );
}

// Renders its children only for a signed-in staff member (of one role, when given); otherwise sends them to sign in
// and back here after.
export function RequireStaff({
  role,
  children,
}: {
  role?: StaffRole;
  children: (me: StaffMe) => ReactNode;
}) {
  const [check, setCheck] = useState<Check>({ kind: "checking" });
  const location = useLocation();

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const me = await getStaffMe(controller.signal);
        setCheck(me ? { kind: "signed-in", me } : { kind: "signed-out" });
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error(error);
        setCheck({ kind: "error" });
      }
    };
    void load();
    return () => controller.abort();
  }, []);

  if (check.kind === "checking") return <Message>{text.checking}</Message>;
  if (check.kind === "error") return <Message>{text.checkError}</Message>;
  if (check.kind === "signed-out") {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/staff/sign-in?next=${next}`} replace />;
  }
  const { me } = check;
  if (role && me.role !== role)
    return (
      <>
        <StaffTopBar me={me} context={text.context} />
        <Message>
          <p>{text.otherRole(role, me.chip)}</p>
          <Link to="/staff" className={backLink}>
            {text.home}
          </Link>
        </Message>
      </>
    );
  return children(me);
}
