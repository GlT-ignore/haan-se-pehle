import { describe, expect, it } from "vitest";
import {
  asksToStopRecording,
  digitsSaid,
  finalQuestion,
  saidCode,
} from "../shared/rules.ts";
import {
  CounselorSessionBody,
  DESK_FIELD_MESSAGES,
  deskProblems,
} from "../shared/schema.ts";

describe("asking to stop the recording", () => {
  it.each([
    "recording band karo",
    "Recording band kar do",
    "recording band karo na",
    "recording ko band kijiye",
    "recording mat karo",
    "mujhe recording nahi chahiye",
    "recording roko",
    "रिकॉर्डिंग बंद करो",
    "रिकॉर्डिंग को बंद कर दीजिए",
    "रिकॉर्डिंग मत करो",
    "रिकॉर्डिंग नहीं चाहिए",
    "stop recording",
    "Please stop the recording.",
    "don't record me",
    "do not record this",
    "turn off the recording",
    "no recording please",
    "రికార్డింగ్ ఆపండి",
    "రికార్డింగ్‌ని ఆపేయండి",
    "రికార్డింగ్ వద్దు",
    "రికార్డ్ చేయకండి",
    "recording aapandi",
    "రికార్డింగ్ ఆపండి, చాలా థాంక్స్",
  ])("stops for %j", (text) => {
    expect(asksToStopRecording(text)).toBe(true);
  });

  it.each([
    // Negations of the request.
    "recording band mat karo",
    "recording band nahi karna",
    "रिकॉर्डिंग बंद मत करो",
    "रिकॉर्डिंग बंद नहीं करनी",
    "don't stop recording",
    "do not stop the recording",
    "never stop the recording",
    "please don't stop recording",
    "రికార్డింగ్ ఆపకండి",
    "రికార్డింగ్ ఆపొద్దు",
    "రికార్డింగ్ వద్దు అనలేదు",
    // Question forms ask about it; the button stops it.
    "recording band karoon?",
    "kya recording band ho gayi",
    "kya aap recording band kar sakte hain",
    "क्या रिकॉर्डिंग बंद है?",
    "can you stop the recording",
    "should I stop recording?",
    "is the recording off?",
    "రికార్డింగ్ ఆపాలా?",
    "రికార్డింగ్ ఆపుతారా",
    // Not about the recording at all.
    "khoon beh sakta hai",
    "band ho jayega pet",
    "I don't mind the recording",
    "stop",
    "అరుదు, చాలా తక్కువ",
  ])("does not stop for %j", (text) => {
    expect(asksToStopRecording(text)).toBe(false);
  });
});

describe("reading the code on the screen", () => {
  it.each([
    ["4719", "4719"],
    ["code 4 7 1 9", "4719"],
    ["कोड ४७१९", "4719"],
    ["కోడ్ ౪౭౧౯", "4719"],
    ["four seven one nine", "4719"],
    ["chaar saat ek nau", "4719"],
    ["चार सात एक नौ", "4719"],
    ["నాలుగు ఏడు ఒకటి తొమ్మిది", "4719"],
  ])("reads %j as %s", (text, digits) => {
    expect(digitsSaid(text)).toBe(digits);
  });

  it("finds the code anywhere in the reply", () => {
    expect(
      saidCode("Mera naam Ramesh hai, janam 12 March 1968, code 4719", "4719"),
    ).toBe(true);
    expect(saidCode("code 4791", "4719")).toBe(false);
    expect(saidCode("anything", "")).toBe(false);
  });
});

describe("the last question for the surgeon", () => {
  it.each([
    ["", undefined],
    ["nahi", undefined],
    ["नहीं, बस इतना ही।", undefined],
    ["లేదు, అంతే.", undefined],
    ["No, that is all.", undefined],
    ["haan", undefined],
    [
      "kitne din hospital mein rehna hoga?",
      "kitne din hospital mein rehna hoga?",
    ],
    ["haan, kitne din rukna hoga?", "haan, kitne din rukna hoga?"],
    [
      "mujhe dawai ke baare mein poochna hai",
      "mujhe dawai ke baare mein poochna hai",
    ],
  ])("keeps %j as %j", (text, kept) => {
    expect(finalQuestion(text)).toBe(kept);
  });
});

describe("who says it back", () => {
  const body = {
    patientName: "Ramesh Kumar",
    phone: "+91 90000 12345",
    age: 58,
    sex: "male",
    surgeryDate: "2026-12-03",
    surgeonId: 2,
    language: "hi",
    procedure: "gallbladder",
    consentPath: "self",
  };

  it("takes an adult for themselves and reads the phone as 10 digits", () => {
    const parsed = CounselorSessionBody.parse(body);
    expect(parsed.phone).toBe("9000012345");
  });

  it.each([
    [{ age: 12 }, "A patient under 18 needs a guardian."],
    [
      {
        consentPath: "guardian",
        pathReason: "Minor",
        guardianName: "Sita",
        guardianRelation: "Mother",
      },
      "The guardian path is for a patient under 18.",
    ],
    [
      {
        age: 12,
        consentPath: "legal_rep",
        pathReason: "x",
        guardianName: "y",
        guardianRelation: "z",
      },
      "A legal representative is for an adult patient.",
    ],
    [{ consentPath: "legal_rep", guardianName: "Sita" }, "Add the reason."],
  ])("refuses %j", (change, message) => {
    const parsed = CounselorSessionBody.safeParse({ ...body, ...change });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((i) => i.message)).toContain(message);
  });

  it("takes a guardian for a minor and a legal representative for an adult", () => {
    const guardian = {
      pathReason: "Under 18",
      guardianName: "Sita Kumar",
      guardianRelation: "Mother",
    };
    expect(
      CounselorSessionBody.safeParse({
        ...body,
        ...guardian,
        age: 15,
        consentPath: "guardian",
      }).success,
    ).toBe(true);
    expect(
      CounselorSessionBody.safeParse({
        ...body,
        ...guardian,
        consentPath: "legal_rep",
        pathReason: "Lacks capacity after a stroke",
      }).success,
    ).toBe(true);
  });

  it.each(["12345", "5000012345", "90000123456", "abcdefghij"])(
    "refuses the phone %j",
    (phone) => {
      expect(CounselorSessionBody.safeParse({ ...body, phone }).success).toBe(
        false,
      );
    },
  );
});

describe("the new-conversation form's field messages", () => {
  const body = {
    patientName: "Ramesh Kumar",
    phone: "90000 12345",
    age: 58,
    sex: "male",
    surgeryDate: "2026-12-03",
    surgeonId: 2,
    language: "hi",
    procedure: "gallbladder",
    consentPath: "self",
  };
  const problems = (change: object) => {
    const parsed = CounselorSessionBody.safeParse({ ...body, ...change });
    return parsed.success ? {} : deskProblems(parsed.error);
  };

  it.each([
    [{ phone: "1234567890" }, "phone"],
    [{ phone: "98765432101" }, "phone"],
    [{ phone: "987654321" }, "phone"],
    [{ age: 150 }, "age"],
    [{ age: undefined }, "age"],
    [{ patientName: "   " }, "patientName"],
    [{ mrn: "CH	0412" }, "mrn"],
  ] as const)("names the field for %j", (change, field) => {
    expect(problems(change)).toEqual({ [field]: DESK_FIELD_MESSAGES[field] });
  });

  it.each([[[]], ["x"], [undefined]])("names no field for %j", (sent) => {
    const parsed = CounselorSessionBody.safeParse(sent);
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(deskProblems(parsed.error)).toStrictEqual({});
  });

  it("names each missing field of the guardian path", () => {
    expect(problems({ age: 15, consentPath: "guardian" })).toEqual({
      pathReason: DESK_FIELD_MESSAGES.pathReason,
      guardianName: DESK_FIELD_MESSAGES.guardianName,
      guardianRelation: DESK_FIELD_MESSAGES.guardianRelation,
    });
  });

  it("puts the who-says-it-back rule on that choice", () => {
    expect(problems({ age: 15 })).toEqual({
      consentPath: "A patient under 18 needs a guardian.",
    });
  });

  it("drops hidden direction marks from names instead of refusing them", () => {
    const parsed = CounselorSessionBody.parse({
      ...body,
      patientName: "‏Ramesh‎ Kumar‬",
    });
    expect(parsed.patientName).toBe("Ramesh Kumar");
  });
});
