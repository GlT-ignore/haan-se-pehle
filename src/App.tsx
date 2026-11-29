import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { routes } from "./routes.tsx";

const router = createBrowserRouter(routes);

// The second click of a double-click reaches a link before the new screen renders, so the link still compares its
// target with the old location and pushes the same route again; then the first Back seems to do nothing.
window.addEventListener(
  "click",
  (event) => {
    if (
      event.detail > 1 &&
      event.target instanceof Element &&
      event.target.closest("a[href]")
    )
      event.preventDefault();
  },
  true,
);

export function App() {
  return <RouterProvider router={router} />;
}
