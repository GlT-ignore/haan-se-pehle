import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { replace, type RouteObject } from "react-router";
import type { StaffMe, StaffRole } from "../shared/schema.ts";
import { RequireStaff } from "./components/RequireStaff.tsx";
import { copy } from "./copy.ts";
import { Landing } from "./pages/Landing.tsx";
import { Notice } from "./pages/Notice.tsx";
import { Patient } from "./pages/Patient.tsx";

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

function staff(Page: ComponentType<{ me: StaffMe }>, role?: StaffRole) {
  return (
    <RequireStaff role={role}>
      {(me) => (
        <Loading>
          <Page me={me} />
        </Loading>
      )}
    </RequireStaff>
  );
}

export const routes: RouteObject[] = [
  { path: "/", element: <Landing /> },
  // The counselor form moved under /staff; old links still land on it. Replace, so Back skips the old address.
  { path: "/new", loader: () => replace("/staff/new") },
  { path: "/s/:token", element: <Patient /> },
  {
    path: "/demo",
    element: (
      <Loading>
        <Demo />
      </Loading>
    ),
  },
  {
    path: "/summary/:token",
    element: (
      <Loading>
        <Summary />
      </Loading>
    ),
  },
  {
    path: "/verify/:token",
    element: (
      <Loading>
        <Verify />
      </Loading>
    ),
  },
  {
    path: "/record/:token/print",
    element: (
      <Loading>
        <RecordPrint />
      </Loading>
    ),
  },
  {
    path: "/staff/sign-in",
    element: (
      <Loading>
        <SignIn />
      </Loading>
    ),
  },
  { path: "/staff", element: staff(StaffHome) },
  { path: "/staff/new", element: staff(CounselorNew, "counselor") },
  {
    path: "/staff/sessions/:id",
    element: staff(CounselorSession, "counselor"),
  },
  { path: "/staff/procedures", element: staff(ProceduresList, "counselor") },
  {
    path: "/staff/procedures/new",
    element: staff(ProceduresNew, "counselor"),
  },
  // Any staff: the surgeon opens it to clear a line sent to the doctor.
  {
    path: "/staff/procedures/:id/:language",
    element: staff(ProceduresReview),
  },
  {
    path: "*",
    element: <Notice title={copy.notFound} text={copy.notFoundText} />,
  },
];
