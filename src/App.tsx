import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { copy } from "./copy.ts";
import { Landing } from "./pages/Landing.tsx";
import { Notice } from "./pages/Notice.tsx";

const router = createBrowserRouter([
  { path: "/", element: <Landing /> },
  { path: "/new", element: <Notice title={copy.talk} text={copy.soon} /> },
  { path: "/demo", element: <Notice title={copy.playDemo} text={copy.soon} /> },
  {
    path: "*",
    element: <Notice title={copy.notFound} text={copy.notFoundText} />,
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
