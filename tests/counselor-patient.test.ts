import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../server/api.ts";
import { createSession, openDb, sessionById } from "../server/db.ts";
import { MAX_CODE_TRIES, todayInIndia } from "../server/patient.ts";
import { CLOSED, closedRace, sessionEvents } from "../server/record.ts";
import { seedStaff } from "../server/staff.ts";
import {
  FinalHeardSchema,
  HeardSchema,
  IdentityHeardSchema,
  PatientRecapSchema,
  PatientViewSchema,
  RecordViewSchema,
} from "../shared/schema.ts";

let dir: string;
let db: Database.Database;
let app: Hono;
let sunita: string;

const DAY_MS = 24 * 60 * 60 * 1000;

function request(path: string, init: RequestInit = {}) {
  return app.request(`/api/${path}`, init);
}

function post(path: string, body: unknown, cookie = "") {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

const cookieOf = (res: Response) =>
  (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

type Desk = { id: string; otp: string; token: string; summary: string };

async function deskSession(change: object = {}): Promise<Desk> {
  const res = await post(
    "staff/sessions",
    {
      patientName: "Ramesh Kumar",
      phone: "9000012345",
      age: 58,
      sex: "male",
      surgeryDate: todayInIndia(Date.now() + 3 * DAY_MS),
      surgeonId: 2,
      language: "hi",
      procedure: "gallbladder",
      consentPath: "self",
      ...change,
    },
    sunita,
  );
  const { id, otp } = await res.json();
  const row = sessionById(db, id);
  return {
    id,
    otp,
    token: row?.patient_token ?? "",
    summary: row?.summary_token ?? "",
  };
}

async function entered(desk: Desk): Promise<string> {
  const res = await post(`s/${desk.token}/otp`, { code: desk.otp });
  expect(res.status).toBe(204);
  return cookieOf(res);
}

const wrongCode = (otp: string) =>
  String((Number(otp) + 1) % 1_000_000).padStart(6, "0");

const types = (id: string) => sessionEvents(db, id).map((e) => e.type);

beforeEach(async () => {
  vi.stubEnv("SARVAM_API_KEY", undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "hsp-patient-"));
  db = openDb(dir);
  await seedStaff(db, "2026");
  app = new Hono();
  app.route(
    "/api",
    api(db, {
      ttlDays: 7,
      dailySessionCap: 100,
      dailySarvamCalls: 1000,
      demoSessionCalls: 20,
      demoDailyCalls: 100,
      hospitalName: "City Hospital",
      showDemoPin: "2026",
    }),
  );
  const signedIn = await post("staff/sign-in", { staffId: 1, pin: "2026" });
  sunita = cookieOf(signedIn);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the code on the patient link (S4)", () => {
  it("asks for the code before showing anything, then opens with a cookie for this link only", async () => {
    const desk = await deskSession();
    const before = await request(`s/${desk.token}`);
    expect(before.status).toBe(401);
    const gate = await before.json();
    expect(gate).toEqual({
      error: "Enter the code your counselor gave you.",
      otp: "needed",
      closed: false,
      declined: false,
    });
    expect(JSON.stringify(gate)).not.toContain("Ramesh");
    expect(
      (await post(`s/${desk.token}/consent`, { recordOk: true })).status,
    ).toBe(401);

    const res = await post(`s/${desk.token}/otp`, { code: desk.otp });
    expect(res.status).toBe(204);
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`Path=/api/s/${desk.token}`);
    expect(setCookie).toContain("HttpOnly");
    const cookie = cookieOf(res);
    const view = await request(`s/${desk.token}`, { headers: { cookie } });
    expect(view.status).toBe(200);
    expect(PatientViewSchema.parse(await view.json()).session.patientName).toBe(
      "Ramesh Kumar",
    );
    expect(types(desk.id)).toContain("otp.verified");
    expect(sessionById(db, desk.id)?.otp_verified_at).toBeDefined();

    const other = await deskSession();
    const borrowed = await request(`s/${other.token}`, { headers: { cookie } });
    expect(borrowed.status).toBe(401);
  });

  it("locks the link on the fifth wrong code, even for the right one, until a new code", async () => {
    const desk = await deskSession();
    const wrong = wrongCode(desk.otp);
    for (const left of [4, 3, 2, 1]) {
      const res = await post(`s/${desk.token}/otp`, { code: wrong });
      expect(res.status).toBe(401);
      expect((await res.json()).triesLeft).toBe(left);
    }
    const lockedNow = await post(`s/${desk.token}/otp`, { code: wrong });
    expect(lockedNow.status).toBe(423);
    expect(await lockedNow.json()).toMatchObject({ counselor: "Sunita" });
    expect(types(desk.id)).toContain("otp.locked");
    const stillLocked = await post(`s/${desk.token}/otp`, { code: desk.otp });
    expect(stillLocked.status).toBe(423);
    expect(await stillLocked.json()).toMatchObject({ counselor: "Sunita" });
    expect(await (await request(`s/${desk.token}`)).json()).toMatchObject({
      otp: "locked",
      counselor: "Sunita",
    });

    const detail = await (
      await request(`staff/sessions/${desk.id}`, {
        headers: { cookie: sunita },
      })
    ).json();
    expect(detail).toMatchObject({ codeLocked: true, status: "locked" });

    const fresh = await post(`staff/sessions/${desk.id}/code`, {}, sunita);
    const { otp } = await fresh.json();
    expect(otp).toMatch(/^\d{6}$/);
    expect((await post(`s/${desk.token}/otp`, { code: desk.otp })).status).toBe(
      otp === desk.otp ? 204 : 401,
    );
    expect((await post(`s/${desk.token}/otp`, { code: otp })).status).toBe(204);
    expect(types(desk.id)).toContain("otp.reset");
  });

  it("tells a device without the code that the conversation is closed, also when locked", async () => {
    const desk = await deskSession();
    db.prepare(
      "UPDATE sessions SET closed_at = ?, closed_by = 2 WHERE id = ?",
    ).run(new Date().toISOString(), desk.id);
    const needed = await request(`s/${desk.token}`);
    expect(needed.status).toBe(401);
    expect(await needed.json()).toMatchObject({ otp: "needed", closed: true });

    const wrong = wrongCode(desk.otp);
    for (let i = 0; i < MAX_CODE_TRIES; i++)
      await post(`s/${desk.token}/otp`, { code: wrong });
    const locked = await request(`s/${desk.token}`);
    expect(locked.status).toBe(401);
    expect(await locked.json()).toMatchObject({ otp: "locked", closed: true });
    expect(types(desk.id)).not.toContain("otp.locked");
  });

  it("turns off a device that entered the old code when a new code is made", async () => {
    const desk = await deskSession();
    const cookie = await entered(desk);
    await post(`staff/sessions/${desk.id}/code`, {}, sunita);
    expect(
      (await request(`s/${desk.token}`, { headers: { cookie } })).status,
    ).toBe(401);
  });

  it("refuses a code that is not 6 digits without counting a try", async () => {
    const desk = await deskSession();
    expect((await post(`s/${desk.token}/otp`, { code: "12345" })).status).toBe(
      400,
    );
    expect(sessionById(db, desk.id)?.otp_fails).toBe(0);
  });

  it("opens a demo session without a code", async () => {
    const demo = createSession(db, {
      patientName: "Ramesh Kumar",
      language: "hi",
      ttlDays: 1,
      dailyCap: 100,
      isDemo: true,
    });
    expect((await request(`s/${demo?.patient_token}`)).status).toBe(200);
  });
});

describe("an assisted start (S14)", () => {
  it("opens the link on the counselor's device and marks every answer with the helper's name", async () => {
    const desk = await deskSession();
    const res = await post(
      `staff/sessions/${desk.id}/assist`,
      { helperName: "Sunita R." },
      sunita,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ patientToken: desk.token });
    const cookie = cookieOf(res);
    expect(cookie).toMatch(/^hsp_pass=assisted\./);
    expect(
      (await post(`s/${desk.token}/consent`, { recordOk: false }, cookie))
        .status,
    ).toBe(204);
    await post(
      `s/${desk.token}/answers/risks`,
      { text: "bleeding ho sakta hai", source: "typed" },
      cookie,
    );
    expect(db.prepare("SELECT assisted_by FROM answers").all()).toEqual([
      { assisted_by: "Sunita R." },
    ]);
    const saved = sessionEvents(db, desk.id).find(
      (e) => e.type === "answer.saved",
    );
    expect(JSON.parse(saved?.payload ?? "{}").assistedBy).toBe("Sunita R.");
    expect(types(desk.id)).toContain("assist.started");
  });

  it("does not mark answers given on the patient's own phone", async () => {
    const desk = await deskSession();
    await post(
      `staff/sessions/${desk.id}/assist`,
      { helperName: "Sunita R." },
      sunita,
    );
    const own = await entered(desk);
    await post(`s/${desk.token}/consent`, { recordOk: false }, own);
    await post(
      `s/${desk.token}/answers/risks`,
      { text: "bleeding ho sakta hai", source: "typed" },
      own,
    );
    expect(db.prepare("SELECT assisted_by FROM answers").all()).toEqual([
      { assisted_by: null },
    ]);
  });

  it("refuses a closed conversation", async () => {
    const desk = await deskSession();
    db.prepare(
      "UPDATE sessions SET closed_at = ?, closed_by = 2 WHERE id = ?",
    ).run(new Date().toISOString(), desk.id);
    const res = await post(
      `staff/sessions/${desk.id}/assist`,
      { helperName: "Sunita R." },
      sunita,
    );
    expect(res.status).toBe(409);
  });
});

describe("the patient's steps", () => {
  let desk: Desk;
  let cookie: string;
  const say = (path: string, text: string) =>
    post(`s/${desk.token}/${path}`, { text, source: "typed" }, cookie);

  beforeEach(async () => {
    desk = await deskSession();
    cookie = await entered(desk);
  });

  const consent = (recordOk: boolean) =>
    post(`s/${desk.token}/consent`, { recordOk }, cookie);

  describe("identity (S7)", () => {
    it("waits for the recording answer", async () => {
      expect((await say("identity", "Ramesh")).status).toBe(409);
    });

    it("saves the words and whether the code matched, once", async () => {
      await consent(false);
      const code = sessionById(db, desk.id)?.id_code ?? "";
      const view = PatientViewSchema.parse(
        await (
          await request(`s/${desk.token}`, { headers: { cookie } })
        ).json(),
      );
      expect(view.session).toMatchObject({ idCode: code, identityDone: false });
      const heard = IdentityHeardSchema.parse(
        await (
          await say(
            "identity",
            `Mera naam Ramesh Kumar, 12 March 1968, code ${code}`,
          )
        ).json(),
      );
      expect(heard).toEqual({ heard: true, matched: true, done: true });
      const event = sessionEvents(db, desk.id).at(-1);
      expect(event?.type).toBe("identity.checked");
      expect(JSON.parse(event?.payload ?? "{}")).toMatchObject({
        codeShown: code,
        matched: true,
        source: "typed",
      });
      expect((await say("identity", `code ${code}`)).status).toBe(409);
    });

    it("lets the patient go on after a second try that does not match", async () => {
      await consent(false);
      const code = sessionById(db, desk.id)?.id_code ?? "";
      const other = code === "0000" ? "1111" : "0000";
      expect(await (await say("identity", `code ${other}`)).json()).toEqual({
        heard: true,
        matched: false,
        done: false,
      });
      expect(await (await say("identity", `code ${other}`)).json()).toEqual({
        heard: true,
        matched: false,
        done: true,
      });
    });

    it("treats blank words as unheard", async () => {
      await consent(false);
      expect(await (await say("identity", "  ")).json()).toEqual({
        heard: false,
      });
    });
  });

  describe("stopping the e-consent", () => {
    it("asks first when the patient says stop, and saves nothing for those words", async () => {
      await consent(true);
      const heard = HeardSchema.parse(
        await (await say("answers/risks", "recording band karo")).json(),
      );
      expect(heard).toEqual({ heard: false, stopped: true });
      expect(db.prepare("SELECT COUNT(*) AS n FROM answers").get()).toEqual({
        n: 0,
      });
      expect(sessionById(db, desk.id)?.recording_stopped_at).toBeUndefined();
      expect(types(desk.id)).not.toContain("econsent.declined");
    });

    it("takes a denied stop as an answer", async () => {
      await consent(true);
      const heard = await (
        await say(
          "answers/risks",
          "recording band mat karo, bleeding ho sakta hai",
        )
      ).json();
      expect(heard.heard).toBe(true);
      expect(sessionById(db, desk.id)?.recording_stopped_at).toBeUndefined();
    });

    it("ends the e-consent once on a confirmed stop, and refuses the talk after it", async () => {
      await consent(true);
      for (let i = 0; i < 2; i++)
        expect((await post(`s/${desk.token}/decline`, {}, cookie)).status).toBe(
          204,
        );
      expect(
        types(desk.id).filter((t) => t === "econsent.declined"),
      ).toHaveLength(1);
      const row = sessionById(db, desk.id);
      expect(row?.declined_at).toBeDefined();
      expect(row?.recording_stopped_at).toBeDefined();
      const view = await (
        await request(`s/${desk.token}`, { headers: { cookie } })
      ).json();
      expect(view.session.declinedAt).toBeDefined();
      const after = await say("answers/risks", "bleeding ho sakta hai");
      expect(after.status).toBe(409);
      expect(await after.json()).toMatchObject({ declined: true });
      const detail = await (
        await request(`staff/sessions/${desk.id}`, {
          headers: { cookie: sunita },
        })
      ).json();
      expect(detail.status).toBe("declined");
    });

    it("still locks a declined link after it expires, and tells the gate it was declined", async () => {
      expect((await post(`s/${desk.token}/decline`, {}, cookie)).status).toBe(
        204,
      );
      db.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").run(
        new Date(Date.now() - 1000).toISOString(),
        desk.id,
      );
      const wrong = wrongCode(desk.otp);
      for (let i = 0; i < MAX_CODE_TRIES + 3; i++)
        await post(`s/${desk.token}/otp`, { code: wrong });
      expect(
        (await post(`s/${desk.token}/otp`, { code: desk.otp })).status,
      ).toBe(423);
      expect(types(desk.id).filter((t) => t === "otp.locked")).toHaveLength(1);
      expect(await (await request(`s/${desk.token}`)).json()).toMatchObject({
        otp: "locked",
        declined: true,
      });
    });

    it("can end the e-consent before the recording notice is answered", async () => {
      expect((await post(`s/${desk.token}/decline`, {}, cookie)).status).toBe(
        204,
      );
      expect(sessionById(db, desk.id)?.declined_at).toBeDefined();
      expect(sessionById(db, desk.id)?.recording_stopped_at).toBeUndefined();
    });

    it("refuses an answer that was still being heard when the patient stopped", async () => {
      vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
      vi.spyOn(console, "error").mockImplementation(() => {});
      let release = () => {};
      const heard = new Promise<void>((resolve) => (release = resolve));
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>(async (url) => {
          const path = new URL(String(url)).pathname;
          if (path === "/speech-to-text") {
            await heard;
            return new Response(
              JSON.stringify({
                transcript: "khoon beh sakta hai",
                language_code: "hi-IN",
              }),
            );
          }
          return new Response(
            JSON.stringify({
              choices: [
                { message: { content: '{"covered":[],"questions":[]}' } },
              ],
            }),
          );
        }),
      );
      await consent(true);
      const answer = request(`s/${desk.token}/answers/risks`, {
        method: "POST",
        headers: { "content-type": "audio/webm", cookie },
        body: new Uint8Array([7, 7, 7, 7]),
      });
      expect((await post(`s/${desk.token}/decline`, {}, cookie)).status).toBe(
        204,
      );
      release();
      const res = await answer;
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ declined: true });
      expect(db.prepare("SELECT COUNT(*) AS n FROM answers").get()).toEqual({
        n: 0,
      });
      expect(types(desk.id).at(-1)).toBe("econsent.declined");
    });

    it("keeps the clips from before the stop", async () => {
      vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>(async (url) => {
          const path = new URL(String(url)).pathname;
          const json = (body: unknown) => new Response(JSON.stringify(body));
          if (path === "/speech-to-text")
            return json({
              transcript: "khoon beh sakta hai",
              language_code: "hi-IN",
            });
          return json({
            choices: [
              { message: { content: '{"covered":[],"questions":[]}' } },
            ],
          });
        }),
      );
      await consent(true);
      const audio = (part: string) =>
        request(`s/${desk.token}/answers/${part}`, {
          method: "POST",
          headers: { "content-type": "audio/webm", cookie },
          body: new Uint8Array([7, 7, 7, 7]),
        });
      expect((await audio("risks")).status).toBe(200);
      await post(`s/${desk.token}/decline`, {}, cookie);
      expect((await audio("risks")).status).toBe(409);
      expect(db.prepare("SELECT COUNT(*) AS n FROM audio").get()).toEqual({
        n: 1,
      });
    });
  });

  describe("tapping the points (S12)", () => {
    it("keeps tapped points as tapped and to discuss, never covered, and ends the part", async () => {
      await consent(false);
      const res = await post(
        `s/${desk.token}/answers/risks/tapped`,
        { pointIds: ["bleeding", "infection"] },
        cookie,
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        covered: [],
        missed: ["bleeding", "infection", "bile_leak", "open_cut"],
      });
      expect((await say("answers/risks", "bleeding ho sakta hai")).status).toBe(
        409,
      );
      const record = RecordViewSchema.parse(
        await (await request(`record/${desk.summary}`)).json(),
      );
      const risks = record.parts.find((p) => p.id === "risks");
      expect(risks?.finished).toBe(true);
      expect(
        risks?.points.map((p) => [p.id, p.status, p.tapped, p.words]),
      ).toEqual([
        ["bleeding", "to_discuss", true, undefined],
        ["infection", "to_discuss", true, undefined],
        ["bile_leak", "to_discuss", false, undefined],
        ["open_cut", "to_discuss", false, undefined],
      ]);
      expect(
        record.transcript
          .filter((e) => e.kind === "tapped")
          .map((e) => e.labels.map((l) => l.en)),
      ).toEqual([["Bleeding", "Infection"]]);
      expect(record.transcript.some((e) => e.kind === "patient")).toBe(false);
      const event = sessionEvents(db, desk.id).at(-1);
      expect(event?.type).toBe("points.tapped");
      expect(JSON.parse(event?.payload ?? "{}").pointIds).toEqual([
        "bleeding",
        "infection",
      ]);
    });

    it("ends the part with nothing tapped too", async () => {
      await consent(false);
      await post(
        `s/${desk.token}/answers/about/tapped`,
        { pointIds: [] },
        cookie,
      );
      const record = RecordViewSchema.parse(
        await (await request(`record/${desk.summary}`)).json(),
      );
      expect(record.parts[0]?.finished).toBe(true);
      expect(record.parts[0]?.points.some((p) => p.tapped)).toBe(false);
    });

    it.each([
      [{ pointIds: ["nope"] }, 400],
      [{ pointIds: "bleeding" }, 400],
      [{}, 400],
    ])("refuses %j", async (body, status) => {
      await consent(false);
      expect(
        (await post(`s/${desk.token}/answers/risks/tapped`, body, cookie))
          .status,
      ).toBe(status);
    });

    it("refuses a point already covered", async () => {
      await consent(false);
      await say("answers/risks", "bleeding ho sakta hai");
      const res = await post(
        `s/${desk.token}/answers/risks/tapped`,
        { pointIds: ["bleeding"] },
        cookie,
      );
      expect(res.status).toBe(400);
    });
  });

  describe("the last question and the end (S16)", () => {
    it("keeps a question for the surgeon and nothing for a no", async () => {
      await consent(false);
      expect(
        FinalHeardSchema.parse(
          await (await say("questions", "nahi, bas")).json(),
        ),
      ).toEqual({
        heard: true,
        saved: false,
      });
      expect(
        await (
          await say("questions", "kitne din hospital mein rehna hoga?")
        ).json(),
      ).toEqual({ heard: true, saved: true });
      expect(db.prepare("SELECT part_id, text FROM questions").all()).toEqual([
        { part_id: "recovery", text: "kitne din hospital mein rehna hoga?" },
      ]);
      expect(types(desk.id).at(-1)).toBe("question.saved");
    });

    it("shows what was gone over, what is left and the questions, and says when all parts are done", async () => {
      await consent(false);
      await say(
        "answers/about",
        "gallbladder nikal denge, chhote cut, behosh karenge",
      );
      await post(
        `s/${desk.token}/answers/risks/tapped`,
        { pointIds: ["bleeding"] },
        cookie,
      );
      await post(
        `s/${desk.token}/answers/recovery/tapped`,
        { pointIds: [] },
        cookie,
      );
      await say("questions", "kitne din hospital mein rehna hoga?");
      const recap = PatientRecapSchema.parse(
        await (
          await request(`s/${desk.token}/recap`, { headers: { cookie } })
        ).json(),
      );
      expect(recap.parts[0]?.covered.length).toBeGreaterThan(0);
      expect(recap.parts[1]?.toDiscuss.map((t) => t.en)).toContain("Bleeding");
      expect(recap.questions).toEqual(["kitne din hospital mein rehna hoga?"]);
      expect(recap.closedAt).toBeUndefined();
      const view = await (
        await request(`s/${desk.token}`, { headers: { cookie } })
      ).json();
      expect(view.session.ended).toBe(true);
    });
  });

  describe("after the surgeon closes it (S23)", () => {
    it("keeps the patient link readable after it would have expired", async () => {
      await consent(false);
      const closedAt = new Date().toISOString();
      db.prepare(
        "UPDATE sessions SET closed_at = ?, closed_by = 2, expires_at = ? WHERE id = ?",
      ).run(closedAt, new Date(Date.now() - 1000).toISOString(), desk.id);
      const view = await (
        await request(`s/${desk.token}`, { headers: { cookie } })
      ).json();
      expect(view.session.closedAt).toBe(closedAt);
      const recap = await (
        await request(`s/${desk.token}/recap`, { headers: { cookie } })
      ).json();
      expect(recap.closedAt).toBe(closedAt);
      expect((await say("answers/risks", "bleeding ho sakta hai")).status).toBe(
        404,
      );
    });
  });
});

describe("a close while a patient write waits on Sarvam", () => {
  it("gets the seal's 409 and saves nothing", async () => {
    const desk = await deskSession();
    const cookie = await entered(desk);
    expect(
      (await post(`s/${desk.token}/consent`, { recordOk: false }, cookie))
        .status,
    ).toBe(204);
    vi.stubEnv("SARVAM_API_KEY", "test-key-not-real");
    // The check and the English line are asked at once, so every waiting call is let go together.
    const waiting: (() => void)[] = [];
    const reply = () => waiting.forEach((done) => done());
    const asked = new Promise<void>((resolve) => {
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>(async () => {
          resolve();
          await new Promise<void>((done) => waiting.push(done));
          return new Response(
            JSON.stringify({
              translated_text: "They will take out the gallbladder.",
              choices: [{ message: { content: '{"covered":[]}' } }],
            }),
          );
        }),
      );
    });
    const answer = post(
      `s/${desk.token}/answers/about`,
      { text: "pitt ki thaili nikalenge", source: "typed" },
      cookie,
    );
    await asked;
    db.prepare(
      "UPDATE sessions SET closed_at = ?, closed_by = 2 WHERE id = ?",
    ).run(new Date().toISOString(), desk.id);
    reply();
    const res = await answer;
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual(CLOSED);
    expect(db.prepare("SELECT COUNT(*) AS n FROM answers").get()).toEqual({
      n: 0,
    });
  });

  it("leaves any other error to the app's handler", async () => {
    const inner = new Hono();
    inner.onError(closedRace);
    inner.get("/boom", () => {
      throw new Error("not a close");
    });
    const outer = new Hono();
    outer.route("/", inner);
    outer.onError((_error, c) => c.json({ error: "server" }, 500));
    expect((await outer.request("/boom")).status).toBe(500);
  });
});
