import type { DemoStart, Language } from "../../shared/schema.ts";
import {
  getPatientView,
  hearConsent,
  saveStartChoices,
  sendAnswer,
  REQUEST_TIMEOUT_MS,
  sendIdentity,
  undoAnswer,
} from "../api.ts";
import type { Stroke } from "../components/surgeon/Signing.tsx";

// Ramesh says who he is the way a patient reads the code off the screen, digit by digit.
export const identityReply = (name: string, code: string) =>
  `${name}, ${[...code].join(" ")}`;

// Step 3 needs a finished conversation. When step 2 was skipped, Ramesh's replies go through the same patient routes
// the screen uses, with "Not what I said" after the mishearing, so the record is the one step 2 would leave.
export async function talkThrough(demo: DemoStart, language: Language) {
  const token = demo.patientToken;
  const replies = demo.replies[language];
  await saveStartChoices(token, { language, voice: "ishita" });
  await hearConsent(token, {
    kind: "text",
    text: replies.consent.said,
    source: "browser",
  });
  const { session } = await getPatientView(
    token,
    AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  );
  await sendIdentity(token, {
    kind: "text",
    text: identityReply(session.patientName, session.idCode),
    source: "browser",
  });
  for (const [partId, lines] of Object.entries(replies.parts))
    for (const line of lines) {
      const heard = await sendAnswer(token, partId, {
        kind: "text",
        text: line.heard ?? line.said,
        source: "browser",
      });
      if (line.heard && heard.heard) await undoAnswer(token, heard.id);
    }
}

// A handwritten-looking signature on the 600 by 200 pad: a tall capital, a slanted run of humps, an underline.
function signature(from: number, heights: number[], hump: number): Stroke[] {
  const base = 125;
  const slant = (x: number, y: number): [number, number] => [
    x + (base - y) * 0.32,
    y,
  ];
  const word: Stroke = [];
  for (let i = 0; i <= 24; i += 1) {
    const turn = (i / 24) * Math.PI * 2;
    word.push(
      slant(from + 7 * Math.sin(turn), base - 46 * (1 - Math.cos(turn))),
    );
  }
  let x = from + 14;
  for (const height of heights) {
    for (let i = 1; i <= 10; i += 1)
      word.push(
        slant(
          x + (i / 10) * hump,
          base - height * Math.sin((i / 10) * Math.PI),
        ),
      );
    x += hump;
  }
  const line: Stroke = [];
  for (let i = 0; i <= 20; i += 1) {
    const t = i / 20;
    line.push([
      x + 20 - t * (x - from + 30),
      base + 16 + 9 * Math.sin(t * Math.PI),
    ]);
  }
  return [word, line];
}

export const AUTOGRAPHS = {
  patient: signature(80, [22, 34, 18, 28, 14, 30, 20], 32),
  surgeon: signature(110, [40, 18, 30, 16, 26], 36),
};
