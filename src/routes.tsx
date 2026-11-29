import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { replace, type RouteObject } from "react-router";
import type { StaffMe, StaffRole } from "../shared/schema.ts";
import { RequireStaff } from "./components/RequireStaff.tsx";
import { copy } from "./copy.ts";
import { Landing } from "./pages/Landing.tsx";
import { Notice } from "./pages/Notice.tsx";
import { Patient } from "./pages/Patient.tsx";
import { usePageTitle } from "./usePageTitle.ts";

// Staff, surgeon and tour screens load on first visit, so the patient link downloads only the patient flow.
// React.lazy needs a default export (react.dev/reference/react/lazy), so each named page is mapped to one.
// The tour renders every role's screens, so it is its own chunk too.
const Demo = lazy(async () => ({
  default: (await import("./pages/Demo.tsx")).Demo,
}));
const RecordPrint = lazy(async () => ({
  default: (await import("./pages/RecordPrint.tsx")).RecordPrint,
}));
const CounselorNew = lazy(async () => ({
  default: (await import("./pages/staff/CounselorNew.tsx")).CounselorNew,
}));
const CounselorSession = lazy(async () => ({
  default: (await import("./pages/staff/CounselorSession.tsx"))
    .CounselorSession,
}));
const ProceduresList = lazy(async () => ({
  default: (await import("./pages/staff/ProceduresList.tsx")).ProceduresList,
}));
const ProceduresNew = lazy(async () => ({
  default: (await import("./pages/staff/ProceduresNew.tsx")).ProceduresNew,
}));
const ProceduresReview = lazy(async () => ({
  default: (await import("./pages/staff/ProceduresReview.tsx"))
    .ProceduresReview,
}));
const SignIn = lazy(async () => ({
  default: (await import("./pages/staff/SignIn.tsx")).SignIn,
}));
const StaffHome = lazy(async () => ({
  default: (await import("./pages/staff/StaffHome.tsx")).StaffHome,
}));
const Summary = lazy(async () => ({
  default: (await import("./pages/Summary.tsx")).Summary,
}));
const Verify = lazy(async () => ({
  default: (await import("./pages/Verify.tsx")).Verify,
}));

const title = copy.titles;

function Titled({
  name,
  children,
}: {
  name: string | undefined;
  children: ReactNode;
}) {
  usePageTitle(name);
  return children;
}

function Loading({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-xl p-4 text-lg lg:pt-16">
          {copy.opening}
        </main>
      }
    >
      {children}
    </Suspense>
  );
}

function staff(
  name: string,
  Page: ComponentType<{ me: StaffMe }>,
  role?: StaffRole,
) {
  return (
    <Titled name={name}>
      <RequireStaff role={role}>
        {(me) => (
          <Loading>
            <Page me={me} />
          </Loading>
        )}
      </RequireStaff>
    </Titled>
  );
}

export const routes: RouteObject[] = [
  {
    path: "/",
    element: (
      <Titled name={undefined}>
        <Landing />
      </Titled>
    ),
  },
  // The counselor form moved under /staff; old links still land on it. Replace, so Back skips the old address.
  { path: "/new", loader: () => replace("/staff/new") },
  {
    path: "/s/:token",
    element: (
      <Titled name={title.patient}>
        <Patient />
      </Titled>
    ),
  },
  {
    path: "/demo",
    element: (
      <Titled name={title.demo}>
        <Loading>
          <Demo />
        </Loading>
      </Titled>
    ),
  },
  {
    path: "/summary/:token",
    element: (
      <Titled name={title.surgeon}>
        <Loading>
          <Summary />
        </Loading>
      </Titled>
    ),
  },
  {
    path: "/verify/:token",
    element: (
      <Titled name={title.verify}>
        <Loading>
          <Verify />
        </Loading>
      </Titled>
    ),
  },
  {
    path: "/record/:token/print",
    element: (
      <Titled name={title.print}>
        <Loading>
          <RecordPrint />
        </Loading>
      </Titled>
    ),
  },
  {
    path: "/staff/sign-in",
    element: (
      <Titled name={title.signIn}>
        <Loading>
          <SignIn />
        </Loading>
      </Titled>
    ),
  },
  { path: "/staff", element: staff(title.staff, StaffHome) },
  {
    path: "/staff/new",
    element: staff(title.newSession, CounselorNew, "counselor"),
  },
  {
    path: "/staff/sessions/:id",
    element: staff(title.session, CounselorSession, "counselor"),
  },
  {
    path: "/staff/procedures",
    element: staff(title.operations, ProceduresList, "counselor"),
  },
  {
    path: "/staff/procedures/new",
    element: staff(title.addOperation, ProceduresNew, "counselor"),
  },
  // Any staff: the surgeon opens it to clear a line sent to the doctor.
  {
    path: "/staff/procedures/:id/:language",
    element: staff(title.review, ProceduresReview),
  },
  {
    path: "*",
    element: (
      <Titled name={title.notFound}>
        <Notice title={copy.notFound} text={copy.notFoundText} />
      </Titled>
    ),
  },
];
