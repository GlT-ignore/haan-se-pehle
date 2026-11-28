import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { copy } from "./copy.ts";
import { Demo } from "./pages/Demo.tsx";
import { Landing } from "./pages/Landing.tsx";
import { NewSession } from "./pages/NewSession.tsx";
import { Notice } from "./pages/Notice.tsx";
import { Patient } from "./pages/Patient.tsx";
import { Summary } from "./pages/Summary.tsx";

const router = createBrowserRouter([
  { path: "/", element: <Landing /> },
  { path: "/new", element: <NewSession /> },
  { path: "/s/:token", element: <Patient /> },
  { path: "/demo", element: <Demo /> },
  { path: "/summary/:token", element: <Summary /> },
  {
    path: "*",
    element: <Notice title={copy.notFound} text={copy.notFoundText} />,
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
