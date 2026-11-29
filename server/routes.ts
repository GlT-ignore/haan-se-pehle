import { readFileSync } from "node:fs";
import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import type Database from "better-sqlite3";
import { confirmCovered, match, topicOf } from "../shared/matcher.ts";
import { isFinished, isUnheard, readYesNo } from "../shared/rules.ts";
import {
  ConsentBody,
  CreateSessionBody,
  DemoSchema,
  SpokenBody,
  StartBody,
  SaathiSchema,
  type AnswerSource,
  type Config,
  type Part,
  type Point,
  type Procedure,
  type Summary,
} from "../shared/schema.ts";
import {
  countSpeechCall,
  createSession,
  findByPatientToken,
  findBySummaryToken,
  partProgress,
  readAnswerAudio,
  sarvamCallsLeft,
  saveAnswer,
  saveAudio,
  secondsUntilUsageReset,
  setStartChoices,
  setRecordOk,
  sessionAnswers,
  sessionQuestions,
  spendSarvamCall,
  takeBack,
  takenBackAnswers,
  type SessionRow,
} from "./db.ts";
import {
  jsonLimit,
  limitBody,
  mediaType,
  readBody,
  requireJson,
} from "./http.ts";
import { liveVersion, loadVersion } from "./procedures.ts";
import { appendEvent, sealed } from "./record.ts";
import { check, sarvamMode, stt } from "./sarvam.ts";

function readContent(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../content/${name}`, import.meta.url), "utf8"),
  );
}

const saathi = SaathiSchema.parse(readContent("saathi.json"));
const demo = DemoSchema.parse(readContent("demo-ramesh.json"));
// A demo session is only for watching, so it lives a day.
const DEMO_TTL_DAYS = 1;

const NOT_BUILT: Array<["POST" | "GET", string]> = [
  ["POST", "/s/:token/stop-recording"],
];

// A spoken turn is speech to text, then the check, so one conversation gets enough turns for three
// tries per part plus mishearings, then stops for good: the 429 has no Retry-After because the count never resets.
export const SPEECH_CALLS_PER_SESSION = 80;
// From the third answer taken back in a part, the patient types instead of being misheard again.
const TAKEN_BACK_BEFORE_TYPING = 3;
const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
// 2000 Telugu characters are about 6 KB of UTF-8.
const MAX_SPOKEN_JSON_BYTES = 16 * 1024;
// Chrome records webm, Safari mp4 and Firefox ogg; Sarvam takes all three.
export const AUDIO_TYPES = new Map([
  ["audio/webm", "webm"],
  ["audio/mp4", "m4a"],
  ["audio/ogg", "ogg"],
]);

export const isAudio = (c: Context) => AUDIO_TYPES.has(mediaType(c));

export const requireJsonOrAudio = createMiddleware(async (c, next) => {
  if (mediaType(c) !== "application/json" && !isAudio(c))
    return c.json({ error: "Send JSON, or audio as webm, mp4 or ogg." }, 415);
  await next();
});

const GONE = { error: "This link is not valid or has expired." };
const NO_TURNS = {
  error: "This conversation has used all its listening turns.",
};
export const KEYLESS_TODAY = {
  error: "Listening by recording is off for today. Use the browser or type.",
  keyless: true,
};
const SPOKEN_HELP =
  "Send text (up to 2000 characters) and source (typed or browser).";

const spokenJsonLimit = limitBody(MAX_SPOKEN_JSON_BYTES);
const audioLimit = limitBody(MAX_AUDIO_BYTES, "The recording is too large.");

export const speechLimit = createMiddleware(async (c, next) =>
  isAudio(c) ? audioLimit(c, next) : spokenJsonLimit(c, next),
);

function yesOrNo(text: string): boolean | undefined {
  const reply = readYesNo(text);
  return reply === undefined ? undefined : reply === "yes";
}

// A failed, keyless or out-of-budget Sarvam check falls back to the keyword check, so an answer is never lost.
// The model marks only Covered; questions are always the patient's own sentences.
export async function checkAnswer(part: Part, text: string, paid: boolean) {
  const keyword = match(part.points, text);
  const keyed = paid ? await check(part, text) : undefined;
  if (keyed?.kind === "ok")
    return {
      kind: "sarvam" as const,
      covered: confirmCovered(part.points, text, keyed.covered),
      questions: keyword.questions,
      english: keyed.english,
    };
  return { kind: "keyword" as const, ...keyword, english: undefined };
}

type Words = {
  text: string;
  source: AnswerSource;
  audio?: { mime: string; data: Buffer };
};

export function apiRoutes(
  db: Database.Database,
  settings: {
    ttlDays: number;
    dailySessionCap: number;
    dailySarvamCalls: number;
  },
): Hono {
  const api = new Hono();

  // Only a keyed server spends from the day's budget; keyless calls cost nothing. The Play demo never spends, so
  // anyone can run it as often as they like.
  const paidCall = (session: SessionRow) =>
    session.is_demo === 0 &&
    sarvamMode() === "sarvam" &&
    spendSarvamCall(db, settings.dailySarvamCalls);

  // Seeded on first start and kept while a session points at it, so a missing version is a broken database.
  function procedureOf(session: SessionRow): Procedure {
    const content = loadVersion(db, session.procedure_version_id)?.content;
    if (!content)
      throw new Error(`Session ${session.id} has no procedure content`);
    return content;
  }

  function outcomeOf(part: Part, session: SessionRow) {
    const progress = partProgress(db, session.id, part.id);
    const ids = part.points.map((p) => p.id);
    return {
      tryNo: progress.tries,
      covered: ids.filter((id) => progress.covered.has(id)),
      missed: ids.filter((id) => !progress.covered.has(id)),
      done: isFinished(part, progress.covered, progress.tries),
    };
  }

  function summaryOf(session: SessionRow): Summary {
    const answers = sessionAnswers(db, session.id);
    const questions = sessionQuestions(db, session.id);
    const point = (p: Point) => ({ id: p.id, label: p.label });
    return {
      session: {
        id: session.id,
        patientName: session.patient_name,
        language: session.language,
        recordOk:
          session.record_ok === undefined ? undefined : session.record_ok === 1,
        demo: session.is_demo === 1,
        createdAt: session.created_at,
      },
      parts: procedureOf(session).parts.map((part) => {
        const mine = answers.filter((a) => a.part_id === part.id);
        const right = mine.filter((a) => a.heard_right === 1);
        const covered = new Set(right.flatMap((a) => a.covered));
        return {
          id: part.id,
          title: part.title,
          reached: mine.length > 0,
          finished: isFinished(part, covered, right.length),
          covered: part.points.filter((p) => covered.has(p.id)).map(point),
          toDiscuss: part.points.filter((p) => !covered.has(p.id)).map(point),
          questions: questions
            .filter((q) => q.part_id === part.id)
            .map((q) => q.text),
          answers: mine.map((a) => ({
            id: a.id,
            transcript: a.transcript,
            kept: a.heard_right === 1,
            clip: a.has_clip,
          })),
        };
      }),
    };
  }

  // Blank words cost nothing, so they spend no turn.
  function spendTurn(c: Context, session: SessionRow): Response | undefined {
    return countSpeechCall(db, session.id, SPEECH_CALLS_PER_SESSION)
      ? undefined
      : c.json(NO_TURNS, 429);
  }

  // The caller decides whether the recording is kept; here it only becomes words.
  async function hearAudio(
    c: Context,
    session: SessionRow,
  ): Promise<Words | Response> {
    if (sarvamMode() === "keyless")
      return c.json(
        { error: "Listening needs a Sarvam key. Send typed words instead." },
        400,
      );
    const mime = mediaType(c);
    const data = Buffer.from(await c.req.arrayBuffer());
    if (data.length === 0) return { text: "", source: "voice" };
    const refused = spendTurn(c, session);
    if (refused) return refused;
    if (!paidCall(session)) return c.json(KEYLESS_TODAY, 503);
    const heard = await stt(
      new Blob([data], { type: mime }),
      `answer.${AUDIO_TYPES.get(mime)}`,
      session.language,
    );
    if (heard.kind !== "ok")
      return c.json(
        { error: "Could not turn the recording into words. Try again." },
        502,
      );
    return {
      text: heard.transcript.trim(),
      source: "voice",
      audio: { mime, data },
    };
  }

  async function hearWords(
    c: Context,
    session: SessionRow,
    body: { text: string; source: "typed" | "browser" } | undefined,
  ): Promise<Words | Response> {
    if (!body) return hearAudio(c, session);
    if (body.text === "") return body;
    return spendTurn(c, session) ?? body;
  }

  api.get("/health", (c) => c.json({ ok: true }));

  api.get("/config", (c) => {
    const mode =
      sarvamMode() === "sarvam" &&
      sarvamCallsLeft(db, settings.dailySarvamCalls)
        ? "sarvam"
        : "keyless";
    const config: Config = { stt: mode, check: mode };
    return c.json(config);
  });

  api.post("/sessions", requireJson, jsonLimit, async (c) => {
    const parsed = CreateSessionBody.safeParse(await readBody(c));
    if (!parsed.success) {
      return c.json(
        {
          error:
            "Send patientName (plain text, up to 80 characters) and language (hi, te or en).",
        },
        400,
      );
    }
    const row = createSession(db, {
      ...parsed.data,
      ttlDays: settings.ttlDays,
      dailyCap: settings.dailySessionCap,
    });
    if (!row)
      return c.json({ error: "Too many sessions today. Try tomorrow." }, 429, {
        "Retry-After": String(secondsUntilUsageReset()),
      });
    return c.json(
      {
        id: row.id,
        patientToken: row.patient_token,
        summaryToken: row.summary_token,
        expiresAt: row.expires_at,
      },
      201,
    );
  });

  api.post("/demo", requireJson, jsonLimit, (c) => {
    const row = createSession(db, {
      patientName: demo.patientName,
      language: "hi",
      ttlDays: DEMO_TTL_DAYS,
      dailyCap: settings.dailySessionCap,
      isDemo: true,
    });
    if (!row)
      return c.json({ error: "Too many sessions today. Try tomorrow." }, 429, {
        "Retry-After": String(secondsUntilUsageReset()),
      });
    return c.json(
      {
        patientToken: row.patient_token,
        summaryToken: row.summary_token,
        replies: demo.replies,
      },
      201,
    );
  });

  api.get("/summary/:token", (c) => {
    const session = findBySummaryToken(db, c.req.param("token"));
    if (!session) return c.json(GONE, 404);
    return c.json(summaryOf(session));
  });

  api.get("/summary/:token/answers/:id/clip", (c) => {
    const session = findBySummaryToken(db, c.req.param("token"));
    if (!session) return c.json(GONE, 404);
    const audio = readAnswerAudio(db, session.id, Number(c.req.param("id")));
    if (!audio) return c.json({ error: "No recording for this answer." }, 404);
    return c.body(new Uint8Array(audio.data), 200, {
      "content-type": audio.mime,
      "cache-control": "private, max-age=3600",
    });
  });

  api.get("/s/:token", (c) => {
    const row = findByPatientToken(db, c.req.param("token"));
    if (!row) return c.json(GONE, 404);
    return c.json({
      session: {
        id: row.id,
        patientName: row.patient_name,
        language: row.language,
        voice: row.voice,
        procedureId: row.procedure_id,
        recordOk: row.record_ok === undefined ? undefined : row.record_ok === 1,
      },
      procedure: procedureOf(row),
      saathi,
    });
  });

  api.post("/s/:token/start", requireJson, jsonLimit, async (c) => {
    const parsed = StartBody.safeParse(await readBody(c));
    if (!parsed.success)
      return c.json(
        {
          error: "Send language (hi, te or en) and voice (ishita or ashutosh).",
        },
        400,
      );
    const token = c.req.param("token");
    const session = findByPatientToken(db, token);
    if (!session) return c.json(GONE, 404);
    const closed = sealed(c, session);
    if (closed) return closed;
    const version = liveVersion(db, session.procedure_id, parsed.data.language);
    if (!version)
      return c.json(
        { error: "This operation is not ready in that language yet." },
        409,
      );
    const choices = { ...parsed.data, procedureVersionId: version.id };
    const saved = db.transaction(() => {
      if (!setStartChoices(db, token, choices)) return false;
      appendEvent(db, session.id, "session.started", choices);
      return true;
    })();
    if (saved) return c.body(null, 204);
    return c.json({ error: "The conversation has already started." }, 409);
  });

  const ALREADY_CHOSEN = { error: "The recording choice is already saved." };

  function chooseRecording(
    session: SessionRow,
    recordOk: boolean,
    heard: { source: "tap" } | { source: AnswerSource; words: string },
  ): boolean {
    return db.transaction(() => {
      if (!setRecordOk(db, session.patient_token, recordOk)) return false;
      appendEvent(db, session.id, "recording.chosen", { recordOk, ...heard });
      return true;
    })();
  }

  // A tap sends recordOk and gets 204; spoken words get the reading back, or understood false when no yes or no was heard.
  api.post("/s/:token/consent", requireJsonOrAudio, speechLimit, async (c) => {
    const token = c.req.param("token");
    const session = findByPatientToken(db, token);
    if (!session) return c.json(GONE, 404);
    const closed = sealed(c, session);
    if (closed) return closed;
    if (session.record_ok !== undefined) return c.json(ALREADY_CHOSEN, 409);
    let spoken: { text: string; source: "typed" | "browser" } | undefined;
    if (!isAudio(c)) {
      const body = await readBody(c);
      const tap = ConsentBody.safeParse(body);
      if (tap.success)
        return chooseRecording(session, tap.data.recordOk, { source: "tap" })
          ? c.body(null, 204)
          : c.json(ALREADY_CHOSEN, 409);
      const parsed = SpokenBody.safeParse(body);
      if (!parsed.success)
        return c.json(
          { error: `Send recordOk (true or false), or ${SPOKEN_HELP}` },
          400,
        );
      spoken = parsed.data;
    }
    const heard = await hearWords(c, session, spoken);
    if (heard instanceof Response) return heard;
    const recordOk = yesOrNo(heard.text);
    if (recordOk === undefined) return c.json({ understood: false });
    const chosen = chooseRecording(session, recordOk, {
      source: heard.source,
      words: heard.text,
    });
    if (!chosen) return c.json(ALREADY_CHOSEN, 409);
    return c.json({ understood: true, recordOk });
  });

  api.post(
    "/s/:token/answers/:partId",
    requireJsonOrAudio,
    speechLimit,
    async (c) => {
      const session = findByPatientToken(db, c.req.param("token"));
      if (!session) return c.json(GONE, 404);
      const closed = sealed(c, session);
      if (closed) return closed;
      const part = procedureOf(session).parts.find(
        (p) => p.id === c.req.param("partId"),
      );
      if (!part) return c.json({ error: "No such part." }, 404);
      if (session.record_ok === undefined)
        return c.json({ error: "Answer the recording question first." }, 409);
      const progress = partProgress(db, session.id, part.id);
      if (isFinished(part, progress.covered, progress.tries))
        return c.json({ error: "This part is finished." }, 409);

      let spoken: { text: string; source: "typed" | "browser" } | undefined;
      if (!isAudio(c)) {
        const parsed = SpokenBody.safeParse(await readBody(c));
        if (!parsed.success) return c.json({ error: SPOKEN_HELP }, 400);
        spoken = parsed.data;
      }
      const words = await hearWords(c, session, spoken);
      if (words instanceof Response) return words;
      if (isUnheard(words.text, part.points)) return c.json({ heard: false });

      // The answer counts at once; "Not what I said" takes it back without using a try.
      const checked = await checkAnswer(part, words.text, paidCall(session));
      const answer = {
        partId: part.id,
        tryNo: progress.tries + 1,
        source: words.source,
        transcript: words.text,
        checkKind: checked.kind,
        covered: checked.covered,
        missed: part.points
          .map((p) => p.id)
          .filter((p) => !checked.covered.includes(p)),
        questions: checked.questions,
      };
      const id = db.transaction(() => {
        const answerId = saveAnswer(db, { sessionId: session.id, ...answer });
        const clip =
          session.record_ok === 1 && words.audio
            ? saveAudio(db, {
                sessionId: session.id,
                answerId,
                kind: "patient",
                ...words.audio,
              })
            : undefined;
        appendEvent(db, session.id, "answer.saved", {
          answerId,
          ...answer,
          clipSha256: clip?.sha256,
          english: checked.english,
        });
        return answerId;
      })();
      return c.json({
        heard: true,
        id,
        transcript: words.text,
        ...outcomeOf(part, session),
        questions: checked.questions.map((text) => ({
          text,
          topic: topicOf(part.points, text),
        })),
      });
    },
  );

  api.post("/s/:token/answers/:id/undo", requireJson, jsonLimit, (c) => {
    const session = findByPatientToken(db, c.req.param("token"));
    if (!session) return c.json(GONE, 404);
    const closed = sealed(c, session);
    if (closed) return closed;
    const answerId = Number(c.req.param("id"));
    const partId = db.transaction(() => {
      const taken = takeBack(db, session.id, answerId);
      if (taken)
        appendEvent(db, session.id, "answer.taken_back", {
          answerId,
          partId: taken,
        });
      return taken;
    })();
    const part = procedureOf(session).parts.find((p) => p.id === partId);
    if (!part)
      return c.json(
        { error: "Only the latest answer in a part can be taken back." },
        409,
      );
    const { covered, missed } = outcomeOf(part, session);
    return c.json({
      covered,
      missed,
      typing:
        takenBackAnswers(db, session.id, part.id) >= TAKEN_BACK_BEFORE_TYPING,
    });
  });

  for (const [method, path] of NOT_BUILT) {
    api.on(method, path, (c) => c.json({ error: "Not built yet." }, 501));
  }

  // notFound never fires on a sub-app mounted with app.route, so the 404 is the last route instead.
  api.all("*", (c) => c.json({ error: "Not found." }, 404));
  return api;
}
