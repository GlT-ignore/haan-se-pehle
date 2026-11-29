import { createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { routes } from "../src/routes.tsx";

async function settle(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  await router.initialize();
  await new Promise<void>((resolve) => {
    if (router.state.initialized && router.state.navigation.state === "idle")
      return resolve();
    const stop = router.subscribe((state) => {
      if (state.initialized && state.navigation.state === "idle") {
        stop();
        resolve();
      }
    });
  });
  const at = router.state.location.pathname;
  const matched = router.state.matches.map((m) => m.route.path);
  router.dispose();
  return { at, matched };
}

describe("app routes", () => {
  it("sends the old /new link to the counselor form under /staff", async () => {
    expect(await settle("/new")).toEqual({
      at: "/staff/new",
      matched: ["/staff/new"],
    });
  });

  it.each([
    ["/staff/sign-in", "/staff/sign-in"],
    ["/staff", "/staff"],
    ["/staff/sessions/HSP-22222222", "/staff/sessions/:id"],
    ["/staff/procedures", "/staff/procedures"],
    ["/staff/procedures/new", "/staff/procedures/new"],
    ["/staff/procedures/4/te", "/staff/procedures/:id/:language"],
    ["/verify/abc", "/verify/:token"],
    ["/record/abc/print", "/record/:token/print"],
    ["/s/abc", "/s/:token"],
    ["/summary/abc", "/summary/:token"],
    ["/nowhere", "*"],
  ])("matches %s to %s", async (path, route) => {
    expect((await settle(path)).matched).toEqual([route]);
  });
});
