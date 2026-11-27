import { z } from "zod";

const LanguageSchema = z.enum(["hi", "en"]);
const Text = z.object({ hi: z.string().min(1), en: z.string().min(1) });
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
  intro: SpokenText,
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

const ModeSchema = z.enum(["sarvam", "keyless"]);
export const ConfigSchema = z.object({
  stt: ModeSchema,
  tts: ModeSchema,
  check: ModeSchema,
});

export type Point = z.infer<typeof PointSchema>;
export type Part = z.infer<typeof PartSchema>;
export type Language = z.infer<typeof LanguageSchema>;
export type Mode = z.infer<typeof ModeSchema>;
export type Config = z.infer<typeof ConfigSchema>;
