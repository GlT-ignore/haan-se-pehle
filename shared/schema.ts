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
  points: z.array(PointSchema).min(1),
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
  thinking: SpokenText,
  questionSaved: SpokenText,
  partDone: SpokenText,
  toDiscuss: SpokenText,
  end: SpokenText,
  identityAsk: SpokenText,
  identityAgain: SpokenText,
  guardianGreeting: SpokenText,
  stopConfirm: SpokenText,
  tapPrompt: SpokenText,
  finalQuestion: SpokenText,
});

// What Ramesh says in the demo tour, in each language, in the order Saathi asks. `heard` is a mishearing the tour
// shows before Ramesh taps "Not what I said"; his clip always says `said`. `en` is the English shown under his words.
const DemoReply = z.object({
  said: z.string().min(1),
  heard: z.string().min(1).optional(),
  en: z.string().min(1).optional(),
});
export const DemoRepliesSchema = z.object({
  consent: DemoReply,
  parts: z.record(z.string().min(1), z.array(DemoReply).min(1)),
  final: DemoReply,
  // What he says back on the surgeon's device when the open point is gone over in person.
  recheck: DemoReply,
});
const DemoRepliesByLanguage = z.object({
  hi: DemoRepliesSchema,
  te: DemoRepliesSchema,
  en: DemoRepliesSchema,
});

export const DemoSchema = z.object({
  patientName: z.string().min(1),
  details: z.object({
    phone: z.string().regex(/^\d{10}$/),
    age: z.number().int(),
    sex: z.enum(["female", "male", "other"]),
    mrn: z.string().min(1),
    surgeryInDays: z.number().int().min(1),
  }),
  recheck: z.object({ partId: z.string().min(1), pointId: z.string().min(1) }),
  replies: DemoRepliesByLanguage,
});

export const DemoBody = z.object({
  language: LanguageSchema.default("hi"),
});

export const DemoStartSchema = z.object({
  id: z.string().min(1),
  otp: z.string().regex(/^\d{6}$/),
  patientToken: z.string().min(1),
  summaryToken: z.string().min(1),
  recheck: z.object({ partId: z.string().min(1), pointId: z.string().min(1) }),
  replies: DemoRepliesByLanguage,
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

// Typed words, or words the browser heard when no Sarvam key is set.
export const SpokenBody = z.object({
  text: z.string().trim().max(2000),
  source: z.enum(["typed", "browser"]),
});
export type AnswerSource = "voice" | z.infer<typeof SpokenBody>["source"];

const OutcomeQuestion = z.object({
  text: z.string().min(1),
  topic: z.string().min(1).optional(),
});

// A demo session's real check: "unavailable" while off with no calls to give, "used_up" once on and out of calls.
export const RealCheckStateSchema = z.enum([
  "off",
  "on",
  "used_up",
  "unavailable",
]);

// A heard answer counts at once; covered and missed are for the whole part so far.
export const HeardSchema = z.discriminatedUnion("heard", [
  z.object({ heard: z.literal(false), stopped: z.literal(true).optional() }),
  z.object({
    heard: z.literal(true),
    id: z.number().int(),
    transcript: z.string(),
    tryNo: z.number().int().min(1),
    covered: z.array(z.string()),
    missed: z.array(z.string()),
    questions: z.array(OutcomeQuestion),
    done: z.boolean(),
    realCheck: RealCheckStateSchema.optional(),
  }),
]);

// After "Not what I said": the part as it stands without that answer.
export const UndoneSchema = z.object({
  covered: z.array(z.string()),
  missed: z.array(z.string()),
  typing: z.boolean(),
});

export const ConsentHeardSchema = z.discriminatedUnion("understood", [
  z.object({ understood: z.literal(false) }),
  z.object({ understood: z.literal(true), recordOk: z.boolean() }),
]);

export const PatientViewSchema = z.object({
  session: z.object({
    id: z.string().min(1),
    patientName: z.string().min(1),
    language: LanguageSchema,
    voice: VoiceSchema,
    procedureId: z.string().min(1),
    recordOk: z.boolean().optional(),
    consentPath: z.enum(["self", "guardian", "legal_rep"]),
    guardianName: z.string().optional(),
    guardianRelation: z.string().optional(),
    recordingStopped: z.boolean(),
    idCode: z.string(),
    identityDone: z.boolean(),
    ended: z.boolean(),
    closedAt: z.string().optional(),
    // Demo sessions only: they hold nothing real, so "Try it as a patient" can open what the surgeon sees.
    demoSummaryToken: z.string().optional(),
    // Demo sessions only.
    realCheck: RealCheckStateSchema.optional(),
  }),
  procedure: ProcedureSchema,
  // The languages this operation is live in, the only ones the start screen offers.
  languages: z.array(LanguageSchema).min(1),
  // The script version's own clips on disk per voice; any other v<id>/ line is shown as a caption.
  clips: z.object({
    ishita: z.array(z.string()),
    ashutosh: z.array(z.string()),
  }),
  saathi: SaathiSchema,
  // What the patient said that still counts, and the questions saved so far, so a reload mid-part shows them again.
  said: z.array(z.object({ id: z.number().int(), words: z.string() })),
  questions: z.array(z.string()),
});

const StaffRoleSchema = z.enum(["counselor", "surgeon"]);

export const SignInBody = z.object({
  staffId: z.number().int().positive(),
  pin: z.string().regex(/^\d{4,8}$/),
});

const StaffPersonSchema = z.object({
  id: z.number().int(),
  name: z.string().min(1),
  role: StaffRoleSchema,
  title: z.string().min(1),
});

// demoPin is sent only while the server still uses the demo PIN, so a hospital's own PIN is never shown.
export const StaffPeopleSchema = z.object({
  hospital: z.string().min(1),
  demoPin: z.string().optional(),
  people: z.array(StaffPersonSchema),
});

export const StaffMeSchema = StaffPersonSchema.extend({
  chip: z.string().min(1),
  hospital: z.string().min(1),
});

export const LiveProcedureSchema = z.object({
  versionId: z.number().int(),
  slug: z.string().min(1),
  nameEn: z.string().min(1),
  language: LanguageSchema,
  version: z.number().int(),
  title: Text,
});

const ModeSchema = z.enum(["sarvam", "keyless"]);
export const ConfigSchema = z.object({
  stt: ModeSchema,
  check: ModeSchema,
});

const ConsentPathSchema = z.enum(["self", "guardian", "legal_rep"]);
const SexSchema = z.enum(["female", "male", "other"]);
// Hidden direction marks come along when a name is pasted from a chat or a right-to-left text; they are dropped, not
// refused, as nobody can see them to remove them.
export const stripBidi = (text: string) =>
  text.replace(/\p{Bidi_Control}/gu, "");
const plainText = (max: number) =>
  z
    .string()
    .overwrite(stripBidi)
    .trim()
    .max(max)
    .refine((text) => text.isWellFormed() && !/\p{Cc}/u.test(text));
export const ADULT_AGE = 18;

// S2: a competent adult says it back for themselves; a minor needs a guardian, and an adult who lacks capacity a
// legal representative, each with a reason, the person's name and the relation.
export const CounselorSessionBody = z
  .object({
    patientName: plainText(80).pipe(z.string().min(1)),
    phone: z
      .string()
      .transform((phone) =>
        phone.replace(/[\s-]/g, "").replace(/^\+?91(?=\d{10}$)/, ""),
      )
      .pipe(z.string().regex(/^[6-9]\d{9}$/)),
    age: z.number().int().min(0).max(120),
    sex: SexSchema,
    mrn: plainText(40).optional(),
    surgeryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    surgeonId: z.number().int().positive(),
    language: LanguageSchema,
    procedure: z.string().min(1).max(80),
    procedureVersionId: z.number().int().positive().optional(),
    consentPath: ConsentPathSchema,
    pathReason: plainText(200).optional(),
    guardianName: plainText(80).optional(),
    guardianRelation: plainText(40).optional(),
  })
  .superRefine((body, ctx) => {
    const minor = body.age < ADULT_AGE;
    const refuse = (field: DeskField, message = deskFieldMessage(field)) =>
      ctx.addIssue({ code: "custom", message, path: [field] });
    if (body.consentPath === "self" && minor)
      refuse("consentPath", "A patient under 18 needs a guardian.");
    if (body.consentPath === "guardian" && !minor)
      refuse("consentPath", "The guardian path is for a patient under 18.");
    if (body.consentPath === "legal_rep" && minor)
      refuse("consentPath", "A legal representative is for an adult patient.");
    if (body.consentPath !== "self")
      for (const field of [
        "pathReason",
        "guardianName",
        "guardianRelation",
      ] as const)
        if (!body[field]) refuse(field);
  });

type DeskField = keyof z.input<typeof CounselorSessionBody>;

// One message per field, so the form and the server both say which field to fix. The who-says-it-back rules carry
// their own message on consentPath.
export const DESK_FIELD_MESSAGES = {
  patientName: "Enter the patient's name.",
  phone: "Enter a 10-digit mobile number that starts with 6, 7, 8 or 9.",
  age: "Enter the age in years, from 0 to 120.",
  sex: "Pick the patient's sex.",
  mrn: "Enter the MRN on one line, up to 40 characters.",
  surgeryDate: "Pick a surgery date from today to a year from now.",
  surgeonId: "Pick a surgeon from the list.",
  language: "Pick a language.",
  procedure: "Pick an operation.",
  procedureVersionId: "Pick an operation.",
  pathReason: "Add the reason.",
  guardianName: "Add the name of the person who says it back.",
  guardianRelation: "Add the relation.",
} satisfies Record<Exclude<DeskField, "consentPath">, string>;

function deskFieldMessage(field: DeskField): string {
  return field === "consentPath"
    ? "Pick who says it back."
    : DESK_FIELD_MESSAGES[field];
}

const isDeskField = (key: PropertyKey | undefined): key is DeskField =>
  key === "consentPath" || Object.hasOwn(DESK_FIELD_MESSAGES, key ?? "");

// The first message for each field the body gets wrong, in form order. A body that is not an object fails at the
// root, with no field to name.
export function deskProblems(
  error: z.ZodError,
): Partial<Record<DeskField, string>> {
  const problems: Partial<Record<DeskField, string>> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (!isDeskField(field)) continue;
    problems[field] ??=
      field === "consentPath" && issue.code === "custom"
        ? issue.message
        : deskFieldMessage(field);
  }
  return problems;
}

export const CounselorCreatedSchema = z.object({
  id: z.string().min(1),
  otp: z.string().regex(/^\d{6}$/),
});

export const SessionStatusSchema = z.enum([
  "not_started",
  "in_progress",
  "ready",
  "closed",
  "locked",
]);

export const CounselorSessionRowSchema = z.object({
  id: z.string().min(1),
  patientName: z.string().min(1),
  procedure: z.string().min(1),
  surgeryDate: z.string().optional(),
  status: SessionStatusSchema,
  createdAt: z.string().min(1),
});

export const CounselorSessionSchema = z.object({
  id: z.string().min(1),
  patientName: z.string().min(1),
  phone: z.string().optional(),
  age: z.number().int().optional(),
  sex: SexSchema.optional(),
  mrn: z.string().optional(),
  surgeryDate: z.string().optional(),
  surgeon: z.string().optional(),
  language: LanguageSchema,
  procedure: z.object({ nameEn: z.string().min(1), title: Text }),
  consentPath: ConsentPathSchema,
  pathReason: z.string().optional(),
  guardianName: z.string().optional(),
  guardianRelation: z.string().optional(),
  patientToken: z.string().min(1),
  summaryToken: z.string().min(1),
  expiresAt: z.string().min(1),
  status: SessionStatusSchema,
  codeLocked: z.boolean(),
  codeEnteredAt: z.string().optional(),
  assistedBy: z.string().optional(),
  recordingStopped: z.boolean(),
  parts: z.array(
    z.object({
      title: Text,
      state: z.enum(["not_reached", "in_progress", "done"]),
    }),
  ),
  closedAt: z.string().optional(),
  closedBy: z.string().optional(),
});

export const NewCodeSchema = z.object({ otp: z.string().regex(/^\d{6}$/) });
export const AssistBody = z.object({
  helperName: plainText(80).pipe(z.string().min(1)),
});
export const AssistedSchema = z.object({ patientToken: z.string().min(1) });
export const OtpBody = z.object({ code: z.string().regex(/^\d{6}$/) });
// The patient link answers 401 with this until the code is entered on this device.
export const OtpGateSchema = z.object({
  error: z.string().min(1),
  otp: z.enum(["needed", "locked"]),
  triesLeft: z.number().int().optional(),
  closed: z.boolean().optional(),
});

export const IdentityHeardSchema = z.discriminatedUnion("heard", [
  z.object({ heard: z.literal(false), stopped: z.literal(true).optional() }),
  z.object({ heard: z.literal(true), matched: z.boolean(), done: z.boolean() }),
]);

export const TappedBody = z.object({
  pointIds: z.array(z.string().min(1)).max(20),
});
export const TappedSchema = z.object({
  covered: z.array(z.string()),
  missed: z.array(z.string()),
});

export const FinalHeardSchema = z.discriminatedUnion("heard", [
  z.object({ heard: z.literal(false), stopped: z.literal(true).optional() }),
  z.object({ heard: z.literal(true), saved: z.boolean() }),
]);

// The patient's own end screen: what was gone over in each part, in plain words, and their questions.
export const PatientRecapSchema = z.object({
  id: z.string().min(1),
  procedure: Text,
  parts: z.array(
    z.object({
      id: z.string().min(1),
      title: Text,
      covered: z.array(Text),
      toDiscuss: z.array(Text),
    }),
  ),
  questions: z.array(z.string()),
  closedAt: z.string().optional(),
});

// The surgeon's record of one conversation. Covered comes only from the patient's own words: to Saathi, or said back
// in person after the surgeon's talk. "discussed" is the surgeon's note and never counts as Covered. machine marks an
// English line from the translate model, never one from Ramesh's written script.
const RecordPointSchema = z.object({
  id: z.string().min(1),
  label: Text,
  status: z.enum(["covered", "to_discuss", "said_back", "discussed"]),
  tapped: z.boolean(),
  words: z
    .object({
      text: z.string(),
      english: z.string().optional(),
      machine: z.boolean(),
      at: z.string(),
      clip: z.string().optional(),
      inPerson: z.boolean(),
      secondTry: z.boolean(),
    })
    .optional(),
  note: z.object({ at: z.string(), by: z.string() }).optional(),
  // An open point only: the model's quote of the patient's words that holds no cue word of the point.
  hint: z.string().optional(),
});

const TranscriptEntrySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("saathi"),
    text: z.string(),
    english: z.string(),
  }),
  z.object({
    kind: z.literal("patient"),
    at: z.string(),
    inPerson: z.boolean(),
    text: z.string(),
    english: z.string().optional(),
    machine: z.boolean(),
    clip: z.string().optional(),
    takenBack: z.boolean(),
    assistedBy: z.string().optional(),
  }),
  z.object({
    kind: z.literal("discussed"),
    at: z.string(),
    by: z.string(),
    label: Text,
  }),
  z.object({
    kind: z.literal("answered"),
    at: z.string(),
    by: z.string(),
    question: z.string(),
  }),
  z.object({
    kind: z.literal("identity"),
    at: z.string(),
    text: z.string(),
    codeShown: z.string(),
    matched: z.boolean(),
    clip: z.string().optional(),
  }),
  z.object({
    kind: z.literal("tapped"),
    at: z.string(),
    labels: z.array(Text),
    assistedBy: z.string().optional(),
  }),
  z.object({ kind: z.literal("stopped"), at: z.string() }),
]);

export const RecordViewSchema = z.object({
  hospital: z.string().min(1),
  canAct: z.boolean(),
  // Who saves a re-check or signs as the surgeon: the signed-in surgeon, or the seeded one on a demo session.
  actor: z.string().optional(),
  keyless: z.boolean(),
  session: z.object({
    id: z.string().min(1),
    patientName: z.string().min(1),
    age: z.number().int().optional(),
    sex: SexSchema.optional(),
    mrn: z.string().optional(),
    language: LanguageSchema,
    procedure: z.object({ nameEn: z.string().min(1), title: Text }),
    surgeryDate: z.string().optional(),
    surgeon: z.string().optional(),
    consentPath: ConsentPathSchema,
    guardianName: z.string().optional(),
    guardianRelation: z.string().optional(),
    pathReason: z.string().optional(),
    voiceKept: z.boolean(),
    recordingStoppedAt: z.string().optional(),
    assistedBy: z.string().optional(),
    // The last identity check (S7): whether the code read out matched the one on the screen.
    identity: z.object({ matched: z.boolean(), at: z.string() }).optional(),
    // Only after the close, for the surgeon's "Send confirmation on WhatsApp".
    confirm: z
      .object({ phone: z.string().optional(), patientToken: z.string() })
      .optional(),
    demo: z.boolean(),
    createdAt: z.string(),
    startedAt: z.string().optional(),
    finishedAt: z.string().optional(),
    closedAt: z.string().optional(),
    closedBy: z.string().optional(),
  }),
  parts: z.array(
    z.object({
      id: z.string().min(1),
      title: Text,
      reached: z.boolean(),
      finished: z.boolean(),
      points: z.array(RecordPointSchema),
    }),
  ),
  questions: z.array(
    z.object({
      id: z.number().int(),
      partId: z.string(),
      text: z.string(),
      english: z.string().optional(),
      machine: z.boolean(),
      at: z.string(),
      answeredAt: z.string().optional(),
      answeredBy: z.string().optional(),
    }),
  ),
  transcript: z.array(TranscriptEntrySchema),
  signatures: z.array(
    z.object({
      signer: z.enum(["patient", "surgeon"]),
      signerName: z.string(),
      image: z.string(),
      at: z.string(),
    }),
  ),
});

// After an in-person say-back: said_back is saved as Covered after the talk; ask_again keeps the attempt and the point
// stays open; unheard saves nothing.
export const RecheckHeardSchema = z.object({
  kind: z.enum(["said_back", "ask_again", "unheard"]),
  transcript: z.string(),
});

const SignatureImage = z
  .string()
  .max(200_000)
  .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/);
export const CloseBody = z.object({
  patient: SignatureImage,
  surgeon: SignatureImage,
});

export const VerifySchema = z.object({
  sessionId: z.string(),
  patientName: z.string(),
  demo: z.boolean(),
  closedAt: z.string().optional(),
  ok: z.boolean(),
  finalHash: z.string().optional(),
  steps: z.array(
    z.object({
      seq: z.number().int(),
      type: z.string(),
      detail: z.string().optional(),
      at: z.string(),
      hash: z.string(),
      changed: z.boolean(),
    }),
  ),
  files: z.array(
    z.object({
      kind: z.enum(["clip", "signature"]),
      detail: z.string(),
      at: z.string(),
      sha256: z.string(),
      changed: z.boolean(),
    }),
  ),
});

export const SurgeonSessionSchema = z.object({
  id: z.string(),
  patientName: z.string(),
  procedure: z.string(),
  surgeryDate: z.string().optional(),
  status: z.enum(["not_started", "in_progress", "ready", "closed"]),
  summaryToken: z.string(),
  createdAt: z.string(),
});

const VersionStatusSchema = z.enum(["generating", "review", "live", "retired"]);
const LineCheckSchema = z.enum(["match", "changed", "to_check"]);
const RunStatusSchema = z.enum(["running", "done", "stopped", "error"]);

export const OperationSchema = z.object({
  id: z.number().int(),
  nameEn: z.string().min(1),
  titleHi: z.string().optional(),
  liveAt: z.string().optional(),
  liveBy: z.string().optional(),
  masterVersion: z.number().int(),
  sourceName: z.string().optional(),
  masterAt: z.string().min(1),
  languages: z.array(
    z.object({
      language: LanguageSchema,
      versionId: z.number().int(),
      version: z.number().int(),
      status: VersionStatusSchema,
      liveVersion: z.number().int().optional(),
      withDoctor: z.number().int(),
    }),
  ),
  run: z
    .object({
      id: z.number().int(),
      status: RunStatusSchema,
      error: z.string().optional(),
      step: z.string().optional(),
    })
    .optional(),
});

export const SheetInfoSchema = z.object({
  name: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  pages: z.number().int().optional(),
  words: z.number().int(),
  characters: z.number().int(),
  existing: z
    .object({
      procedureId: z.number().int(),
      nameEn: z.string().min(1),
      masterVersion: z.number().int(),
    })
    .optional(),
});

const OperationName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine(
    (name) => name.isWellFormed() && !/[\p{Cc}\p{Bidi_Control}]/u.test(name),
  );

export const GenerateBody = z.object({
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  name: OperationName,
  languages: z
    .array(LanguageSchema)
    .min(1)
    .refine((list) => new Set(list).size === list.length),
  voices: z
    .array(VoiceSchema)
    .min(1)
    .refine((list) => new Set(list).size === list.length),
});

export const RunSchema = z.object({
  id: z.number().int(),
  procedureId: z.number().int(),
  status: RunStatusSchema,
  estimatePaise: z.number().int(),
  spentPaise: z.number().int(),
  capPaise: z.number().int(),
  error: z.string().optional(),
  step: z.string().optional(),
});

const ReviewLineSchema = z.object({
  id: z.number().int(),
  key: z.string().min(1),
  label: z.string().min(1),
  masterText: z.string().min(1),
  text: z.string().min(1),
  backText: z.string().optional(),
  check: LineCheckSchema,
  note: z.string().optional(),
  withDoctor: z.boolean(),
  editedBy: z.string().optional(),
  editedAt: z.string().optional(),
  spoken: z.boolean(),
  clip: z.string().optional(),
});

export const ReviewSchema = z.object({
  procedure: z.object({
    id: z.number().int(),
    nameEn: z.string().min(1),
    example: z.boolean(),
  }),
  version: z.object({
    id: z.number().int(),
    language: LanguageSchema,
    version: z.number().int(),
    masterVersion: z.number().int(),
    status: VersionStatusSchema,
    sourceName: z.string().optional(),
    madeBy: z.enum(["generated", "hand"]),
    createdAt: z.string().min(1),
    approvedBy: z.string().optional(),
    approvedAt: z.string().optional(),
  }),
  liveVersion: z.number().int().optional(),
  surgeons: z.array(z.string()),
  lines: z.array(ReviewLineSchema),
});

// A line sent to the doctor, as the surgeon's home lists it. Lines held before the sender was kept have none.
export const HeldLineSchema = z.object({
  lineId: z.number().int(),
  key: z.string().min(1),
  label: z.string().min(1),
  procedureId: z.number().int(),
  nameEn: z.string().min(1),
  language: LanguageSchema,
  version: z.number().int(),
  sentBy: z.string().optional(),
  sentAt: z.string().optional(),
});

export const EditLineBody = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .refine((text) => text.isWellFormed() && !/\p{Cc}/u.test(text)),
});

export type Point = z.infer<typeof PointSchema>;
export type Procedure = z.infer<typeof ProcedureSchema>;
// The demo tour's look at the hospital side: the seeded operations, the form lists and the hernia example's review.
export const TourHospitalSchema = z.object({
  hospital: z.string().min(1),
  operations: z.array(OperationSchema),
  surgeons: z.array(z.object({ id: z.number().int(), name: z.string() })),
  live: z.array(LiveProcedureSchema),
  exampleId: z.number().int(),
});

export type PatientView = z.infer<typeof PatientViewSchema>;
export type SpokenLine = z.infer<typeof SpokenText>;
export type Part = z.infer<typeof PartSchema>;
export type Language = z.infer<typeof LanguageSchema>;
export type Voice = z.infer<typeof VoiceSchema>;
export type Mode = z.infer<typeof ModeSchema>;
export type Config = z.infer<typeof ConfigSchema>;
export type Heard = z.infer<typeof HeardSchema>;
export type RealCheckState = z.infer<typeof RealCheckStateSchema>;
export type Undone = z.infer<typeof UndoneSchema>;
export type ConsentHeard = z.infer<typeof ConsentHeardSchema>;
export type Demo = z.infer<typeof DemoSchema>;
export type DemoStart = z.infer<typeof DemoStartSchema>;
export type DemoReply = z.infer<typeof DemoReply>;
export type DemoReplies = z.infer<typeof DemoRepliesSchema>;
export type StaffRole = z.infer<typeof StaffRoleSchema>;
export type StaffPeople = z.infer<typeof StaffPeopleSchema>;
export type StaffMe = z.infer<typeof StaffMeSchema>;
export type LiveProcedure = z.infer<typeof LiveProcedureSchema>;
export type ConsentPath = z.infer<typeof ConsentPathSchema>;
export type Sex = z.infer<typeof SexSchema>;
export type CounselorSessionInput = z.input<typeof CounselorSessionBody>;
export type CounselorCreated = z.infer<typeof CounselorCreatedSchema>;
export type SessionStatus = z.infer<typeof SessionStatusSchema>;
export type CounselorSessionRow = z.infer<typeof CounselorSessionRowSchema>;
export type CounselorSession = z.infer<typeof CounselorSessionSchema>;
export type IdentityHeard = z.infer<typeof IdentityHeardSchema>;
export type FinalHeard = z.infer<typeof FinalHeardSchema>;
export type PatientRecap = z.infer<typeof PatientRecapSchema>;
export type RecordView = z.infer<typeof RecordViewSchema>;
export type TranscriptEntry = z.infer<typeof TranscriptEntrySchema>;
export type RecheckHeard = z.infer<typeof RecheckHeardSchema>;
export type Verify = z.infer<typeof VerifySchema>;
export type SurgeonSession = z.infer<typeof SurgeonSessionSchema>;
export type VersionStatus = z.infer<typeof VersionStatusSchema>;
export type LineCheck = z.infer<typeof LineCheckSchema>;
export type Operation = z.infer<typeof OperationSchema>;
export type SheetInfo = z.infer<typeof SheetInfoSchema>;
export type Run = z.infer<typeof RunSchema>;
export type Review = z.infer<typeof ReviewSchema>;
export type ReviewLine = z.infer<typeof ReviewLineSchema>;
export type HeldLine = z.infer<typeof HeldLineSchema>;
export type TourHospital = z.infer<typeof TourHospitalSchema>;

export function forVoice<T extends { hi: string; hiMale?: string }>(
  text: T,
  voice: Voice,
): T {
  return voice === "ashutosh" && text.hiMale !== undefined
    ? { ...text, hi: text.hiMale }
    : text;
}
