import type { ReactNode } from "react";
import { redirect, type RouteObject } from "react-router";
import type { StaffMe, StaffRole } from "../shared/schema.ts";
import { RequireStaff } from "./components/RequireStaff.tsx";
import { copy } from "./copy.ts";
import { Demo } from "./pages/Demo.tsx";
import { Landing } from "./pages/Landing.tsx";
import { Notice } from "./pages/Notice.tsx";
import { Patient } from "./pages/Patient.tsx";
import { RecordPrint } from "./pages/RecordPrint.tsx";
import { CounselorNew } from "./pages/staff/CounselorNew.tsx";
import { CounselorSession } from "./pages/staff/CounselorSession.tsx";
import { ProceduresList } from "./pages/staff/ProceduresList.tsx";
import { ProceduresNew } from "./pages/staff/ProceduresNew.tsx";
import { ProceduresReview } from "./pages/staff/ProceduresReview.tsx";
import { SignIn } from "./pages/staff/SignIn.tsx";
import { StaffHome } from "./pages/staff/StaffHome.tsx";
import { Summary } from "./pages/Summary.tsx";
import { Verify } from "./pages/Verify.tsx";

function staff(Page: (props: { me: StaffMe }) => ReactNode, role?: StaffRole) {
  return <RequireStaff role={role}>{(me) => <Page me={me} />}</RequireStaff>;
}

export const routes: RouteObject[] = [
  { path: "/", element: <Landing /> },
  // The counselor form moved under /staff; old links still land on it.
  { path: "/new", loader: () => redirect("/staff/new") },
  { path: "/s/:token", element: <Patient /> },
  { path: "/demo", element: <Demo /> },
  { path: "/summary/:token", element: <Summary /> },
  { path: "/verify/:token", element: <Verify /> },
  { path: "/record/:token/print", element: <RecordPrint /> },
  { path: "/staff/sign-in", element: <SignIn /> },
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
