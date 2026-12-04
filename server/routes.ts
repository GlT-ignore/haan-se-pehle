import { readFileSync } from "node:fs";
import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import type Database from "better-sqlite3";
import { confirmQuoted, match, topicOf } from "../shared/matcher.ts";
import {
  asksToStopRecording,
  digitsSaid,
  finalQuestion,
  isFinished,
  isUnheard,
  readYesNo,
  saidCode,
} from "../shared/rules.ts";
import {
  ConsentBody,
  OtpBody,
  SpokenBody,
  TappedBody,
  StartBody,
  SaathiSchema,
  type AnswerSource,
  type Config,
  type Language,
  type Part,
  type Procedure,
  type RealCheckState,
} from "../shared/schema.ts";
import {
  countSpeechCall,
  findByPatientToken,
  findPatientLink,
  markAnswer,
  partProgress,
  sarvamCallsLeft,
  saveAnswer,
  saveAudio,
  saveQuestion,
  sessionAnswers,
  sessionById,
  sessionQuestions,
  setStartChoices,
  setRecordOk,
  spendSarvamCall,
  takeBack,
  takenBackAnswers,
  type PaidUse,
  type SessionRow,
} from "./db.ts";
import {
  jsonLimit,
  limitBody,
  mediaType,
  readBody,
  requireJson,
} from "./http.ts";
import { versionClips } from "./generate.ts";
import { liveVersion, liveVersions, loadVersion } from "./procedures.ts";
import {
  codeEntered,
  gateOf,
  identityTries,
  partStates,
  partTapped,
  recapOf,
  setPass,
  stopRecording,
  takeCodeTry,
} from "./patient.ts";
import { appendEvent, closedRace, sealed } from "./record.ts";
import { pinMatches } from "./staff.ts";
import {
  ANSWER_TRANSLATE_MAX_CHARS,
  check,
  sarvamMode,
  stt,
  translateToEnglish,
} from "./sarvam.ts";

function readContent(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../content/${name}`, import.meta.url), "utf8"),
  );
}

const saathi = SaathiSchema.parse(readContent("saathi.json"));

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
const RECORD_FIRST = { error: "Answer the recording question first." };
const CODE_NEEDED = {
  error: "Enter the code your counselor gave you.",
  otp: "needed",
};
const CODE_LOCKED = {
  error: "This link is locked. Ask your counselor for a new code.",
  otp: "locked",
};
const STOPPED = { heard: false, stopped: true } as const;

const spokenJsonLimit = limitBody(MAX_SPOKEN_JSON_BYTES);
const audioLimit = limitBody(MAX_AUDIO_BYTES, "The recording is too large.");

export const speechLimit = createMiddleware(async (c, next) =>
  isAudio(c) ? audioLimit(c, next) : spokenJsonLimit(c, next),
);

function yesOrNo(text: string): boolean | undefined {
  const reply = readYesNo(text);
  return reply === undefined ? undefined : reply === "yes";
}

// The English line costs its own paid call; an English answer, or one with no call left or too long for one, has none.
async function englishOf(
  text: string,
  language: Language,
  paid: () => boolean,
): Promise<string | undefined> {
  if (language === "en" || text.length > ANSWER_TRANSLATE_MAX_CHARS || !paid())
    return undefined;
  const translated = await translateToEnglish(text, language);
  return translated.kind === "ok" ? translated.english : undefined;
}

// A failed, keyless or out-of-budget Sarvam check falls back to the keyword check, so an answer is never lost.
// The model can only add Covered points the keyword check missed; questions are always the patient's own sentences.
// paid spends one call from the day's budget each time it says yes. Hints are the model's quotes that are the
// patient's words but hold no cue word of the point: shown to the surgeon on an open point, never Covered.
export async function checkAnswer(
  part: Part,
  text: string,
  language: Language,
  paid: () => boolean,
  procedure: Procedure,
) {
  const keyword = match(part.points, text);
  if (!paid())
    return {
      kind: "keyword" as const,
      ...keyword,
      english: undefined,
      hints: [],
    };
  const [keyed, english] = await Promise.all([
    check(part, text),
    englishOf(text, language, paid),
  ]);
  if (keyed.kind !== "ok")
    return { kind: "keyword" as const, ...keyword, english, hints: [] };
  const quoted = confirmQuoted(
    part.points,
    text,
    keyed.covered,
    procedure.parts.flatMap((p) => (p.id === part.id ? [] : p.points)),
  );
  const covered = part.points
    .map((p) => p.id)
    .filter(
      (id) => keyword.covered.includes(id) || quoted.covered.includes(id),
    );
  return {
    kind: "sarvam" as const,
    covered,
    questions: keyword.questions,
    english,
    hints: quoted.hints.filter((h) => !covered.includes(h.pointId)),
  };
}

// Only a keyed server spends from the day's budget; keyless calls cost nothing.
export const paidCaller =
  (db: Database.Database, dailySarvamCalls: number) =>
  (session: SessionRow, use: PaidUse = "check") =>
    sarvamMode() === "sarvam" &&
    spendSarvamCall(db, dailySarvamCalls, session, use);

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
  api.onError(closedRace);

  const paidCall = paidCaller(db, settings.dailySarvamCalls);

  // A demo session's real check as the patient sees it: "used_up" once it was on and its calls ran out.
  function realCheckOf(session: SessionRow): RealCheckState | undefined {
    if (session.is_demo !== 1) return undefined;
    const open =
      sarvamMode() === "sarvam" &&
      sarvamCallsLeft(db, settings.dailySarvamCalls, session);
    if (session.real_check === 1) return open ? "on" : "used_up";
    return open ? "off" : "unavailable";
  }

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
      done:
        isFinished(part, progress.covered, progress.tries) ||
        partTapped(db, session.id, part.id),
    };
  }

  // S15: after a stop, no clip is kept again, though the earlier ones stay.
  const keepsVoice = (session: SessionRow) =>
    session.record_ok === 1 && session.recording_stopped_at === undefined;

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
    if (!paidCall(session, "listen")) return c.json(KEYLESS_TODAY, 503);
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

  // S4: the code is checked before the gate below, which every other patient route sits behind. It still works after
  // the close, so the patient can open the read-only summary on a new device, but the sealed record gets no event.
  api.post("/s/:token/otp", requireJson, jsonLimit, async (c) => {
    const session = findPatientLink(db, c.req.param("token"));
    if (!session) return c.json(GONE, 404);
    const parsed = OtpBody.safeParse(await readBody(c));
    if (!parsed.success)
      return c.json({ error: "Send the 6-digit code." }, 400);
    if (gateOf(c, session) !== "needed" && gateOf(c, session) !== "locked")
      return c.body(null, 204);
    const counted = takeCodeTry(db, session.id);
    if (counted.kind === "locked") return c.json(CODE_LOCKED, 423);
    if (
      session.otp_hash &&
      (await pinMatches(parsed.data.code, session.otp_hash))
    ) {
      codeEntered(db, session);
      setPass(c, session, "patient");
      return c.body(null, 204);
    }
    if (counted.left > 0)
      return c.json(
        {
          error: "That code does not match.",
          otp: "needed",
          triesLeft: counted.left,
        },
        401,
      );
    if (!session.closed_at) appendEvent(db, session.id, "otp.locked", {});
    return c.json(CODE_LOCKED, 423);
  });

  const gate = createMiddleware(async (c, next) => {
    const session = findPatientLink(db, c.req.param("token") ?? "");
    const pass = session && gateOf(c, session);
    // A closed session gets no new code, so the patient page shows that the talk is done instead of a dead end.
    const closed = session?.closed_at !== undefined;
    if (pass === "needed") return c.json({ ...CODE_NEEDED, closed }, 401);
    if (pass === "locked") return c.json({ ...CODE_LOCKED, closed }, 401);
    await next();
  });
  api.use("/s/:token", gate);
  api.use("/s/:token/*", gate);

  api.get("/s/:token", (c) => {
    const row = findPatientLink(db, c.req.param("token"));
    if (!row) return c.json(GONE, 404);
    const procedure = procedureOf(row);
    return c.json({
      session: {
        id: row.id,
        patientName: row.patient_name,
        language: row.language,
        voice: row.voice,
        procedureId: row.procedure_id,
        recordOk: row.record_ok === undefined ? undefined : row.record_ok === 1,
        consentPath: row.consent_path,
        guardianName: row.guardian_name,
        guardianRelation: row.guardian_relation,
        recordingStopped: row.recording_stopped_at !== undefined,
        idCode: row.id_code ?? "",
        identityDone: !row.id_code || identityTries(db, row.id).done,
        ended: partStates(db, row, procedure).every((p) => p.finished),
        closedAt: row.closed_at,
        demoSummaryToken: row.is_demo === 1 ? row.summary_token : undefined,
        realCheck: realCheckOf(row),
      },
      procedure,
      // The session's own language stays even when its version is no longer live; the start route has the last word.
      languages: [
        ...new Set([
          row.language,
          ...liveVersions(db)
            .filter((v) => v.slug === row.procedure_id)
            .map((v) => v.language),
        ]),
      ],
      clips: versionClips(db, procedure),
      saathi,
      said: sessionAnswers(db, row.id)
        .filter((a) => a.heard_right === 1 && a.transcript !== "")
        .map((a) => ({ id: a.id, words: a.transcript })),
      questions: sessionQuestions(db, row.id).map((q) => q.text),
    });
  });

  api.get("/s/:token/recap", (c) => {
    const row = findPatientLink(db, c.req.param("token"));
    if (!row) return c.json(GONE, 404);
    return c.json(recapOf(db, row, procedureOf(row)));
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
    const { language } = parsed.data;
    const own = loadVersion(db, session.procedure_version_id);
    // A session made on a version that is no longer live (the example goes back to review on every start) still
    // starts on its own version in its own language.
    const version =
      liveVersion(db, session.procedure_id, language) ??
      (own?.language === language ? own : undefined);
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

  // A demo session starts on the free keyword check; "Use the real check" turns the model on while calls are left.
  api.post("/s/:token/real-check", requireJson, jsonLimit, (c) => {
    const session = findByPatientToken(db, c.req.param("token"));
    if (!session) return c.json(GONE, 404);
    if (session.is_demo !== 1)
      return c.json(
        { error: "Only a demo conversation can change its check." },
        409,
      );
    const closed = sealed(c, session);
    if (closed) return closed;
    const state = realCheckOf(session);
    if (state === "unavailable" || state === "used_up")
      return c.json(
        { error: "The real check is not available right now.", keyless: true },
        503,
      );
    // The record shows from which answer on the model checked.
    db.transaction(() => {
      const turned = db
        .prepare(
          "UPDATE sessions SET real_check = 1 WHERE id = ? AND real_check = 0",
        )
        .run(session.id);
      if (turned.changes === 1)
        appendEvent(db, session.id, "real_check.on", {
          answersBefore: sessionAnswers(db, session.id).length,
        });
    })();
    return c.body(null, 204);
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
      const procedure = procedureOf(session);
      const part = procedure.parts.find((p) => p.id === c.req.param("partId"));
      if (!part) return c.json({ error: "No such part." }, 404);
      if (session.record_ok === undefined) return c.json(RECORD_FIRST, 409);
      const progress = partProgress(db, session.id, part.id);
      if (
        isFinished(part, progress.covered, progress.tries) ||
        partTapped(db, session.id, part.id)
      )
        return c.json({ error: "This part is finished." }, 409);

      let spoken: { text: string; source: "typed" | "browser" } | undefined;
      if (!isAudio(c)) {
        const parsed = SpokenBody.safeParse(await readBody(c));
        if (!parsed.success) return c.json({ error: SPOKEN_HELP }, 400);
        spoken = parsed.data;
      }
      const words = await hearWords(c, session, spoken);
      if (words instanceof Response) return words;
      if (asksToStopRecording(words.text)) {
        stopRecording(db, session, { source: words.source, words: words.text });
        return c.json(STOPPED);
      }
      if (isUnheard(words.text, part.points)) return c.json({ heard: false });

      // The answer counts at once; "Not what I said" takes it back without using a try.
      const checked = await checkAnswer(
        part,
        words.text,
        session.language,
        () => paidCall(session),
        procedure,
      );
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
      const assistedBy =
        gateOf(c, session) === "assisted" ? session.assisted_by : undefined;
      const id = db.transaction(() => {
        const answerId = saveAnswer(db, { sessionId: session.id, ...answer });
        if (assistedBy) markAnswer(db, answerId, { assistedBy });
        const clip =
          keepsVoice(session) && words.audio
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
          // Every English line saved is the translate model's; a line saved before this flag has no flag at all.
          machineEnglish: checked.english !== undefined,
          hints: checked.hints.length > 0 ? checked.hints : undefined,
          assistedBy,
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
        // Read again: "Use the real check" may have been tapped while the answer was checked.
        realCheck: realCheckOf(sessionById(db, session.id) ?? session),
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

  async function spokenOf(c: Context, session: SessionRow) {
    let spoken: { text: string; source: "typed" | "browser" } | undefined;
    if (!isAudio(c)) {
      const parsed = SpokenBody.safeParse(await readBody(c));
      if (!parsed.success) return c.json({ error: SPOKEN_HELP }, 400);
      spoken = parsed.data;
    }
    return hearWords(c, session, spoken);
  }

  // S7: the patient says who they are and reads the code on the screen, so the record shows they were there, live.
  api.post("/s/:token/identity", requireJsonOrAudio, speechLimit, async (c) => {
    const session = findByPatientToken(db, c.req.param("token"));
    if (!session) return c.json(GONE, 404);
    const closed = sealed(c, session);
    if (closed) return closed;
    if (session.record_ok === undefined) return c.json(RECORD_FIRST, 409);
    if (!session.id_code || identityTries(db, session.id).done)
      return c.json({ error: "This step is already done." }, 409);
    const words = await spokenOf(c, session);
    if (words instanceof Response) return words;
    if (words.text === "") return c.json({ heard: false });
    if (asksToStopRecording(words.text)) {
      stopRecording(db, session, { source: words.source, words: words.text });
      return c.json(STOPPED);
    }
    const matched = saidCode(words.text, session.id_code);
    db.transaction(() => {
      const clip =
        keepsVoice(session) && words.audio
          ? saveAudio(db, {
              sessionId: session.id,
              kind: "identity",
              ...words.audio,
            })
          : undefined;
      appendEvent(db, session.id, "identity.checked", {
        words: words.text,
        codeShown: session.id_code,
        codeSaid: digitsSaid(words.text),
        matched,
        source: words.source,
        clipSha256: clip?.sha256,
      });
    })();
    return c.json({
      heard: true,
      matched,
      done: identityTries(db, session.id).done,
    });
  });

  api.post("/s/:token/stop-recording", requireJson, jsonLimit, (c) => {
    const session = findByPatientToken(db, c.req.param("token"));
    if (!session) return c.json(GONE, 404);
    const closed = sealed(c, session);
    if (closed) return closed;
    if (session.record_ok === undefined) return c.json(RECORD_FIRST, 409);
    stopRecording(db, session, { source: "tap" });
    return c.body(null, 204);
  });

  // S12: after two unheard answers the patient taps the points they remember. They are kept as tapped, never as
  // Covered, and the part ends.
  api.post(
    "/s/:token/answers/:partId/tapped",
    requireJson,
    jsonLimit,
    async (c) => {
      const session = findByPatientToken(db, c.req.param("token"));
      if (!session) return c.json(GONE, 404);
      const closed = sealed(c, session);
      if (closed) return closed;
      const part = procedureOf(session).parts.find(
        (p) => p.id === c.req.param("partId"),
      );
      if (!part) return c.json({ error: "No such part." }, 404);
      if (session.record_ok === undefined) return c.json(RECORD_FIRST, 409);
      const parsed = TappedBody.safeParse(await readBody(c));
      const progress = partProgress(db, session.id, part.id);
      const open = part.points
        .map((p) => p.id)
        .filter((id) => !progress.covered.has(id));
      if (
        !parsed.success ||
        parsed.data.pointIds.some((id) => !open.includes(id))
      )
        return c.json({ error: "Send pointIds from this part." }, 400);
      if (
        isFinished(part, progress.covered, progress.tries) ||
        partTapped(db, session.id, part.id)
      )
        return c.json({ error: "This part is finished." }, 409);
      const pointIds = open.filter((id) => parsed.data.pointIds.includes(id));
      const assistedBy =
        gateOf(c, session) === "assisted" ? session.assisted_by : undefined;
      db.transaction(() => {
        const answerId = saveAnswer(db, {
          sessionId: session.id,
          partId: part.id,
          tryNo: progress.tries + 1,
          source: "typed",
          transcript: "",
          checkKind: "keyword",
          covered: [],
          missed: open,
          questions: [],
        });
        markAnswer(db, answerId, { tapped: pointIds, assistedBy });
        appendEvent(db, session.id, "points.tapped", {
          answerId,
          partId: part.id,
          pointIds,
          assistedBy,
        });
      })();
      const { covered, missed } = outcomeOf(part, session);
      return c.json({ covered, missed });
    },
  );

  // The last question before the end: whatever the patient asks is kept for the surgeon, never answered.
  api.post(
    "/s/:token/questions",
    requireJsonOrAudio,
    speechLimit,
    async (c) => {
      const session = findByPatientToken(db, c.req.param("token"));
      if (!session) return c.json(GONE, 404);
      const closed = sealed(c, session);
      if (closed) return closed;
      if (session.record_ok === undefined) return c.json(RECORD_FIRST, 409);
      const words = await spokenOf(c, session);
      if (words instanceof Response) return words;
      if (words.text === "") return c.json({ heard: false });
      if (asksToStopRecording(words.text)) {
        stopRecording(db, session, { source: words.source, words: words.text });
        return c.json(STOPPED);
      }
      const text = finalQuestion(words.text);
      const lastPart = procedureOf(session).parts.at(-1);
      if (text && lastPart)
        db.transaction(() => {
          saveQuestion(db, {
            sessionId: session.id,
            partId: lastPart.id,
            text,
          });
          appendEvent(db, session.id, "question.saved", {
            partId: lastPart.id,
            text,
            source: words.source,
          });
        })();
      return c.json({ heard: true, saved: text !== undefined });
    },
  );

  // notFound never fires on a sub-app mounted with app.route, so the 404 is the last route instead.
  api.all("*", (c) => c.json({ error: "Not found." }, 404));
  return api;
}
