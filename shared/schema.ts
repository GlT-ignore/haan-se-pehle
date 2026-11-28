import { z } from "zod";

const LanguageSchema = z.enum(["hi", "te", "en"]);
const VoiceSchema = z.enum(["ishita", "ashutosh"]);
// Hindi verbs agree with the speaker: hi is Ishita's (female) form and hiMale is Ashutosh's, only where they differ.
const Text = z.object({
  hi: z.string().min(1),
  hiMale: z.string().min(1).optional(),
  te: z.string().min(1),
  en: z.string().min(1),
});
const SpokenText = Text.extend({ audio: z.string().min(1) });

const PointSchema = z.object({
  id: z.string().min(1),
  label: Text,
  words: z.array(z.string().min(1)).min(1),
  exclude: z.array(z.string().min(1)).default([]),
  reexplain: SpokenText,
});

const PartSchema = z.object({
  id: z.string().min(1),
  title: Text,
  lines: z.array(SpokenText.extend({ id: z.string().min(1) })).min(1),
  ask: SpokenText,
  points: z.array(PointSchema),
  review: z.enum(["needs hospital review", "reviewed"]),
});

export const ProcedureSchema = z.object({
  id: z.string().min(1),
  title: Text,
  parts: z.array(PartSchema).min(1),
});

export const SaathiSchema = z.object({
  voiceSample: SpokenText,
  intro: SpokenText,
  recordExplain: SpokenText,
  recordAsk: SpokenText,
  sorry: SpokenText,
  readbackPrefix: SpokenText,
  readbackSuffix: SpokenText,
  thinking: SpokenText,
  questionSaved: SpokenText,
  toDiscuss: SpokenText,
  end: SpokenText,
});

export const DemoSchema = z.object({
  patient: z.object({ name: z.string().min(1), age: z.number().int() }),
  procedureId: z.string().min(1),
  language: LanguageSchema,
  turns: z.array(
    z.object({
      partId: z.string().min(1),
      tryNo: z.number().int().min(1),
      transcript: z.string(),
      audio: z.string().min(1).optional(),
    }),
  ),
});

// Control and bidi override characters can hide or reorder a name on the surgeon's screen.
export const CreateSessionBody = z.object({
  patientName: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine(
      (name) => name.isWellFormed() && !/[\p{Cc}\p{Bidi_Control}]/u.test(name),
    ),
  language: LanguageSchema.default("hi"),
});

export const StartBody = z.object({
  language: LanguageSchema,
  voice: VoiceSchema,
});
export const ConsentBody = z.object({ recordOk: z.boolean() });

export const PatientViewSchema = z.object({
  session: z.object({
    id: z.string().min(1),
    patientName: z.string().min(1),
    language: LanguageSchema,
    voice: VoiceSchema,
    procedureId: z.string().min(1),
    recordOk: z.boolean().optional(),
  }),
  procedure: ProcedureSchema,
  saathi: SaathiSchema,
});

export const CreatedSessionSchema = z.object({
  id: z.string().min(1),
  patientToken: z.string().min(1),
  summaryToken: z.string().min(1),
  expiresAt: z.string().min(1),
});

const ModeSchema = z.enum(["sarvam", "keyless"]);
export const ConfigSchema = z.object({
  stt: ModeSchema,
  tts: ModeSchema,
  check: ModeSchema,
});

export type Point = z.infer<typeof PointSchema>;
export type PatientView = z.infer<typeof PatientViewSchema>;
export type SpokenLine = z.infer<typeof SpokenText>;
export type Part = z.infer<typeof PartSchema>;
export type Language = z.infer<typeof LanguageSchema>;
export type Voice = z.infer<typeof VoiceSchema>;
export type Mode = z.infer<typeof ModeSchema>;
export type Config = z.infer<typeof ConfigSchema>;
export type CreatedSession = z.infer<typeof CreatedSessionSchema>;

export function forVoice<T extends { hi: string; hiMale?: string }>(
  text: T,
  voice: Voice,
): T {
  return voice === "ashutosh" && text.hiMale !== undefined
    ? { ...text, hi: text.hiMale }
    : text;
}
