import { describe, expect, it } from "vitest";
import {
  confirmQuoted,
  isQuestion,
  match,
  topicOf,
} from "../shared/matcher.ts";
import { gallbladder, risks } from "./content.ts";

describe("match", () => {
  it("covers bleeding and infection from Ramesh's first answer", () => {
    expect(
      match(risks.points, "bleeding aur infection ho sakta hai").covered,
    ).toEqual(["bleeding", "infection"]);
  });

  it("covers two risks and saves the leave question", () => {
    expect(
      match(
        risks.points,
        "bleeding aur infection ho sakta hai. kitne din ki chhutti leni padegi",
      ),
    ).toEqual({
      covered: ["bleeding", "infection"],
      questions: ["kitne din ki chhutti leni padegi"],
    });
  });

  it("covers bile leak and the bigger cut from Ramesh's second answer", () => {
    expect(
      match(risks.points, "pitt leak ho sakta hai aur bada chira lag sakta hai")
        .covered,
    ).toEqual(["bile_leak", "open_cut"]);
  });

  it("matches Devanagari answers", () => {
    expect(
      match(risks.points, "खून बह सकता है और पित्त रिस सकता है").covered,
    ).toEqual(["bleeding", "bile_leak"]);
  });

  it("covers the bigger cut only from a cut phrase, not a stray bada", () => {
    expect(match(risks.points, "bada chira lag sakta hai").covered).toEqual([
      "open_cut",
    ]);
    expect(match(risks.points, "ye bada operation hai").covered).toEqual([]);
  });

  it("does not count a point that is only asked about", () => {
    const result = match(risks.points, "kya infection hoga");
    expect(result.covered).toEqual([]);
    expect(result.questions).toEqual(["kya infection hoga"]);
  });
});

describe("match: key words alone or as a list cover nothing", () => {
  const recovery = gallbladder.parts.find((p) => p.id === "recovery");
  if (!recovery) throw new Error("No recovery part");

  it("does not cover a point from a single key word", () => {
    expect(match(risks.points, "bile").covered).toEqual([]);
    expect(match(risks.points, "khoon").covered).toEqual([]);
    expect(match(recovery.points, "pain").covered).toEqual([]);
    expect(match(recovery.points, "yellow eyes").covered).toEqual([]);
  });

  it("does not cover points from a list of key words", () => {
    expect(
      match(recovery.points, "bile pain 2 weeks yellow eyes hospital").covered,
    ).toEqual([]);
    expect(
      match(risks.points, "bleeding, infection, bile leak.").covered,
    ).toEqual([]);
  });

  it("covers a point said in a sentence with a verb, in each language", () => {
    expect(match(risks.points, "bile can leak").covered).toEqual(["bile_leak"]);
    expect(
      match(gallbladder.parts[0].points, "they remove the gallbladder").covered,
    ).toEqual(["removal"]);
    expect(match(risks.points, "खून बह सकता है").covered).toEqual(["bleeding"]);
    expect(match(recovery.points, "రెండు వారాల్లో పనికి వెళ్తాను").covered).toEqual([
      "back_to_work",
    ]);
  });
});

describe("match: the verb rule, in each language", () => {
  const recovery = gallbladder.parts.find((p) => p.id === "recovery");
  if (!recovery) throw new Error("No recovery part");
  const about = gallbladder.parts[0];

  it.each([
    ["dard, do hafte, bukhar", recovery.points],
    ["bleeding aur infection", risks.points],
    ["operation bleeding infection", risks.points],
    ["it bleeding infection bile leak", risks.points],
    ["surgery camera", about.points],
    ["రక్తం, ఇన్ఫెక్షన్, రాయి", risks.points],
    ["thank you doctor, bleeding infection", risks.points],
  ])("finds no verb in %j", (text, points) => {
    expect(match(points, text).covered).toEqual([]);
  });

  it.each([
    ["Pain goes away in a week", recovery.points, "pain"],
    ["The operation uses keyhole surgery", about.points, "keyhole"],
    ["teen hafte baad kaam pe jaunga", recovery.points, "back_to_work"],
    ["मैं दो हफ्ते में काम पर जाता हूँ", recovery.points, "back_to_work"],
    ["రెండు వారాల్లో పనికి వెళ్తాం", recovery.points, "back_to_work"],
    ["కొంత నొప్పి ఉంటది", recovery.points, "pain"],
    ["బ్లీడింగ్, ఇన్ఫెక్షన్ లాంటి రిస్క్‌లు ఉన్నాయి.", risks.points, "bleeding"],
    ["జ్వరం వస్తే డాక్టర్‌కి ఫోన్ చేయండి.", recovery.points, "warning_signs"],
    ["ఇన్ఫెక్షన్ అవుతది", risks.points, "infection"],
    ["इन्फेक्शन का खतरा रहता", risks.points, "infection"],
    ["aaram karna chahiye, kuch din dard", recovery.points, "pain"],
  ])("finds the verb in %j", (text, points, point) => {
    expect(match(points, text).covered).toContain(point);
  });
});

describe("confirmQuoted: key words alone or as a list cover nothing", () => {
  it("covers nothing from a list the model quotes item by item", () => {
    expect(
      confirmQuoted(risks.points, "bleeding, infection, bile leak.", [
        { id: "bleeding", quote: "bleeding" },
        { id: "infection", quote: "infection" },
        { id: "bile_leak", quote: "bile leak" },
      ]).covered,
    ).toEqual([]);
    expect(
      confirmQuoted(risks.points, "khoon", [{ id: "bleeding", quote: "khoon" }])
        .covered,
    ).toEqual([]);
  });

  it("covers nothing from a list before a filler sentence", () => {
    expect(
      confirmQuoted(risks.points, "Khoon, infection, bile. Theek hai.", [
        { id: "bleeding", quote: "khoon" },
        { id: "infection", quote: "infection" },
      ]).covered,
    ).toEqual([]);
  });

  it("covers nothing from a list after a filler sentence", () => {
    expect(
      confirmQuoted(risks.points, "Theek hai. Khoon, infection, bile.", [
        { id: "bleeding", quote: "khoon" },
        { id: "infection", quote: "infection" },
      ]).covered,
    ).toEqual([]);
  });

  it("still covers a quote across a sentence end when the run has a verb", () => {
    expect(
      confirmQuoted(risks.points, "Bada. Chira lag sakta hai", [
        { id: "open_cut", quote: "bada chira" },
      ]).covered,
    ).toEqual(["open_cut"]);
  });
});

describe("match: a negator anywhere in the reply covers nothing", () => {
  it.each([
    "infection nahi hoga",
    "संक्रमण नहीं होगा",
    "no bleeding",
    "khoon nahi bahega",
    "मुझे खून नहीं बहेगा",
    "I don't think there will be any infection",
    "I don’t think there will be any infection",
    "open cut nahi lagega",
    "Bleeding won't happen",
    "There will not be any bleeding",
    "infection kabhi nahin hoga",
    "mujhe nahi lagta infection hoga",
    "khoon na bahe",
    "खून न बहे",
    "इन्फेक्शन न हो",
    "khoon nhi bahega",
    "infection nai hoga",
    "it heals without infection",
    "it is done through small holes without a big cut",
    "bina khoon ke ho jayega",
    "बिना खून के हो जाएगा",
    "nothing like bleeding will happen",
    "no bleeding or infection",
    "ख़ून नहीं बहेगा",
    "bleeding aur infection nahi hoga",
    "khoon, infection nahi hoga",
    "bleeding, infection, kuch nahi",
    "There won't be bleeding and infection",
    "no bleeding and infection",
    "खून और इन्फेक्शन नहीं होगा",
  ])("%s", (answer) => {
    expect(match(risks.points, answer).covered).toEqual([]);
  });

  it.each([
    "mujhe lagta hai khoon aur infection nahi hoga",
    "मुझे लगता है खून और इन्फेक्शन नहीं होगा",
    "doctor ne kaha hai ki khoon aur infection nahi hoga",
    "I was told bleeding and infection won't happen",
    "I am sure bleeding and infection won't happen",
  ])("a framing verb before a denied list: %s", (answer) => {
    expect(match(risks.points, answer).covered).toEqual([]);
  });

  it.each([
    "infection hoga, mujhe nahi lagta",
    "khoon bahega, aisa nahi hai",
    "खून बहेगा, मुझे नहीं लगता",
    "Bleeding will happen, I don't think so",
    "bleeding can happen, no wait, it can't",
    "Bleeding... no, it won't happen",
    "khoon. nahi bahega",
    "खून। नहीं बहेगा",
  ])("a denial after the point or in the next sentence: %s", (answer) => {
    expect(match(risks.points, answer).covered).toEqual([]);
  });

  it.each([
    "infection nahee hoga",
    "infection nahii hoga",
    "infection naheen hoga",
    "infection nhin hoga",
    "इन्फेक्शन नहीँ होगा",
    "इन्फेक्शन नहिं होगा",
    "bleeding and infection, neither will happen",
    "khoon aur infection bilkul na",
    "khoon na, infection na",
    "खून न, इन्फेक्शन न",
    "infection won‘t happen",
    "infection wonʼt happen",
    "infection won`t happen",
    "infection won＇t happen",
    "bleeding wo n't happen",
    "खून नहि बहेगा",
    "bleeding is unlikely",
    "bleeding is impossible",
    "there is zero chance of bleeding",
  ])("other spellings of a denial: %s", (answer) => {
    expect(match(risks.points, answer).covered).toEqual([]);
  });

  it.each([
    "pata nahi, khoon beh sakta hai",
    "No, bleeding can happen",
    "bleeding ho sakti hai na",
    "infection ho sakta hai ना",
    "khoon nahi bahega aur infection ho sakta hai",
    "Without care, infection can happen",
    "bleeding aur infection ho sakta hai, open cut nahi lagega",
  ])(
    "leaves a true point To discuss when the reply also denies: %s",
    (answer) => {
      expect(match(risks.points, answer).covered).toEqual([]);
    },
  );

  it.each([
    ["khoon beh sakta hai", ["bleeding"]],
    ["bleeding aur infection ho sakta hai", ["bleeding", "infection"]],
  ])("still covers %s", (answer, expected) => {
    expect(match(risks.points, answer).covered).toEqual(expected);
  });
});

describe("match: cues match whole words or listed stems", () => {
  it.each([
    "रिसेप्शन पर जाना है",
    "push karna padega",
    "blood test hoga",
    "blood tests are done before",
    "blood-test hoga",
    "blood check hoga",
    "blood ki jaanch hogi",
    "khoon ka test hoga",
    "खून का टेस्ट होगा",
    "रक्तचाप ठीक है",
    "khoon ki jaanch hogi",
    "पित्त की थैली निकालेंगे",
    "पित्त की थैलि निकालेंगे",
    "campus ke paas",
    "khoon patla karne wali dawai band karni hogi",
    "mujhe khoon ki kami hai",
    "blood ka sample lenge",
    "रक्त परीक्षण हुआ था",
    "उच्च रक्त चाप की दवा लेता हूँ",
    "pitt ki pathri ki wajah se operation hai",
    "bile duct ko chot lag sakti hai",
  ])("%s covers nothing", (answer) => {
    expect(match(risks.points, answer).covered).toEqual([]);
  });

  it.each([
    ["ख़ून बह सकता है", ["bleeding"]],
    ["ख़ून बह सकता है", ["bleeding"]],
    ["it can get infected", ["infection"]],
    ["pus ho sakta hai", ["infection"]],
    ["bile leaking can happen", ["bile_leak"]],
    ["पित्त का रिसाव हो सकता है", ["bile_leak"]],
    ["रक्तस्राव हो सकता है", ["bleeding"]],
    ["blood test ke baad bhi blood aa sakta hai", ["bleeding"]],
    ["open   cut lag sakta hai", ["open_cut"]],
    ["ब्लीडिंग हो सकती है", ["bleeding"]],
    ["There could be a haemorrhage", ["bleeding"]],
    ["इनफेक्शन हो सकता है", ["infection"]],
    ["taanke septic ho sakte hain", ["infection"]],
    ["बाइल लीक हो सकता है", ["bile_leak"]],
    ["pet kholna pad sakta hai", ["open_cut"]],
    ["they might need bigger cuts", ["open_cut"]],
    ["पित्त थैली में इन्फेक्शन हो सकता है", ["infection"]],
  ])("%s -> %j", (answer, expected) => {
    expect(match(risks.points, answer).covered).toEqual(expected);
  });
});

describe("match: questions", () => {
  it.each([
    "is there bleeding",
    "do I get infection",
    "Should I worry about infection",
    "Will it bleed a lot",
    "Bleeding how long does it last",
    "Bleeding can happen and what about infection",
    "If there is bleeding what happens",
    "infection what to do",
  ])("%s is saved as a question and covers nothing", (answer) => {
    expect(match(risks.points, answer)).toEqual({
      covered: [],
      questions: [answer],
    });
  });

  it("a question keeps its whole sentence from counting, not the sentence before", () => {
    expect(
      match(risks.points, "bleeding ho sakti hai, kya infection hoga"),
    ).toEqual({
      covered: [],
      questions: ["bleeding ho sakti hai, kya infection hoga"],
    });
    expect(
      match(risks.points, "bleeding ho sakti hai. kya infection hoga"),
    ).toEqual({ covered: ["bleeding"], questions: ["kya infection hoga"] });
  });

  it("keeps a question that runs over a comma together", () => {
    expect(match(risks.points, "Is it safe, doctor?").questions).toEqual([
      "Is it safe, doctor?",
    ]);
  });

  it.each([
    "Bleeding, how long does it last?",
    "khoon, kitna bahega?",
    "Infection, kya woh normal hai?",
    "Open cut, why would that be needed?",
    "Bleeding, infection, how long do they last?",
    "Bleeding... how long does it last?",
    "khoon. kitna bahega?",
    "खून। कितना बहेगा?",
    "Bleeding. Infection. How long do they last?",
  ])("a verbless topic joins the question after it: %s", (answer) => {
    expect(match(risks.points, answer)).toEqual({
      covered: [],
      questions: [answer],
    });
  });

  it("saves two questions in a row separately", () => {
    expect(
      match(risks.points, "kya infection hoga? kitne din lagenge?").questions,
    ).toEqual(["kya infection hoga?", "kitne din lagenge?"]);
  });

  it.each([
    [
      "infection nahi hoga. kitne din lagenge?",
      { covered: [], questions: ["kitne din lagenge?"] },
    ],
    [
      "kya infection nahi hoga?",
      { covered: [], questions: ["kya infection nahi hoga?"] },
    ],
    [
      "kya infection hoga? khoon beh sakta hai",
      { covered: ["bleeding"], questions: ["kya infection hoga?"] },
    ],
  ])(
    "a question blocks its own sentence, a negator the whole reply: %s",
    (answer, expected) => {
      expect(match(risks.points, answer)).toEqual(expected);
    },
  );

  it.each([
    ["Rarely, bile can leak from where the gallbladder was", ["bile_leak"]],
    ["there can be bleeding when they operate", ["bleeding"]],
    [
      "The small cuts, or the inside of the belly, can get an infection",
      ["infection"],
    ],
    ["That is what the doctor said, bleeding can happen", ["bleeding"]],
  ])(
    "a joining question word inside a clause is not a question: %s",
    (answer, covered) => {
      expect(match(risks.points, answer)).toEqual({ covered, questions: [] });
    },
  );

  it.each([
    "kahan se khoon aa sakta hai",
    "kis wajah se infection hota hai",
    "कहाँ से खून आ सकता है",
    "might there be bleeding",
    "has the bleeding stopped by then",
  ])("%s is saved as a question and covers nothing", (answer) => {
    expect(match(risks.points, answer)).toEqual({
      covered: [],
      questions: [answer],
    });
  });
});

describe("match: round 4 doubts, requests and questions cover nothing", () => {
  it.each([
    "Is bleeding common",
    "Does bleeding happen often",
    "Can bile leak after the operation",
    "Could infection spread",
    "Are infections common after this",
    "Do people get infections",
    "Does everyone bleed",
    "bleeding is it normal",
    "infection is that serious",
    "infection what are the chances",
    "bleeding why does it happen",
    "open cut when is it needed",
    "bleeding how bad can it get",
    "bile leak ke baare mein phir se batao",
    "infection ke baare mein samjhaiye",
    "mujhe infection ke baare mein poochna hai",
    "Tell me about bleeding again",
    "Please explain the bile leak once more",
    "I want to ask about infection",
    "I want to know about bleeding",
    "Any chance of infection",
    "kia infection hoga",
    "kyaa infection hoga",
    "infection kaisa hota hai",
    "kaunsi infection ho sakti hai",
    "खून क्यूं बहता है",
    "इन्फेक्शन कैसा होता है",
    "इन्फेक्शन किसको होता है",
    "I have a doubt about bleeding",
    "mera ek doubt hai infection ke baare mein",
  ])("%s is saved as a question", (answer) => {
    expect(match(risks.points, answer)).toEqual({
      covered: [],
      questions: [answer],
    });
  });

  it.each([
    "I doubt bleeding will happen",
    "Bleeding. I doubt it.",
    "नो ब्लीडिंग",
    "नो इन्फेक्शन होगा",
    "ब्लीडिंग नॉट होगा",
    "khoon thodi bahega",
    "खून थोड़ी बहेगा",
    "infection thodi hoga",
    "infection nehi hoga",
    "bagair khoon ke ho jayega",
    "bleeding nope",
    "infection is ruled out",
    "It will be an infection free operation",
    "I'm safe from infection",
    "mujhe blood ki kami hai",
    "blood patla karne wali dawai band karni hai",
    "ब्लड पतला करने की दवा",
    "blood thinning tablets band karni hai",
    "blood transfusion lag sakta hai",
    "पित्त में पथरी है",
    "पित्त की नली को चोट लग सकती है",
  ])("%s covers nothing", (answer) => {
    expect(match(risks.points, answer).covered).toEqual([]);
  });

  it.each([
    ["is operation mein bleeding ho sakti hai", ["bleeding"]],
    ["bleeding can happen and they will treat it", ["bleeding"]],
    ["they will do it and bleeding can happen", ["bleeding"]],
  ])("still covers the statement %s", (answer, covered) => {
    expect(match(risks.points, answer)).toEqual({ covered, questions: [] });
  });
});

describe("isQuestion", () => {
  it.each([
    ["Can I eat after the operation", true],
    ["can get an infection", false],
    ["leak from where the gallbladder was", false],
    ["How long will it hurt", true],
    ["Bleeding how long does it last", true],
    ["दर्द कब तक रहेगा", true],
    ["is there bleeding", true],
    ["do I get infection", true],
    ["Should I worry about infection", true],
    ["kitne din lagenge", true],
    ["kaun sa doctor karega", true],
    ["There can be bleeding", false],
    ["kabhi kabhi bile leak hota hai", false],
    ["is mein infection ho sakta hai", false],
    ["do din mein theek ho jayega", false],
    ["infection ho sakta hai?", true],
  ])("%s -> %s", (sentence, expected) => {
    expect(isQuestion(sentence, risks.points)).toBe(expected);
  });
});

describe("Telugu", () => {
  it.each([
    ["బ్లీడింగ్ అవ్వచ్చు, ఇన్ఫెక్షన్ రావచ్చు.", ["bleeding", "infection"]],
    ["బైల్ లీక్ అవ్వచ్చు. పెద్ద కట్ పెట్టొచ్చు.", ["bile_leak", "open_cut"]],
    ["రక్తం పోవచ్చు", ["bleeding"]],
    ["ఆపరేషన్ ముందు బ్లీడింగ్ అవ్వచ్చు", ["bleeding"]],
    ["ఇన్ఫెక్షన్ రాదు", []],
    ["బ్లీడింగ్ అవ్వదు", []],
    ["బ్లీడింగ్ కాదు, ఇన్ఫెక్షన్", []],
    ["bleeding ledu", []],
    ["బ్లడ్ టెస్ట్ చేస్తారు", []],
    ["బ్లీడింగ్ జరగదు", []],
    [
      "బ్లీడింగ్ అవ్వచ్చు, ఇన్ఫెక్షన్ రావచ్చు, బైల్ లీక్ అరుదు",
      ["bleeding", "infection", "bile_leak"],
    ],
    ["బ్లీడింగ్‌తో ఇబ్బంది అవ్వచ్చు", ["bleeding"]],
    ["బ్లీడింగ్ రిస్క్ ఉందా", []],
  ])("%s covers %j", (answer, covered) => {
    expect(match(risks.points, answer).covered).toEqual(covered);
  });

  it.each([
    ["బైల్ లీక్ అంటే ఏమిటి", true],
    ["ఇన్ఫెక్షన్ వస్తుందా", true],
    ["ఎన్ని రోజులు పడుతుంది", true],
    ["మళ్ళీ చెప్పండి", true],
    ["జ్వరం లేదా పసుపు రంగు", false],
    ["బ్లీడింగ్ అవ్వచ్చు", false],
    ["చాలా నొప్పి ఉంటే ఫోన్ చేయాలి", false],
    ["కెమెరా ద్వారా ఆపరేషన్ చేస్తారు", false],
    ["బ్లీడింగ్ రిస్క్ ఉందా", true],
  ])("%s -> question %s", (sentence, expected) => {
    expect(isQuestion(sentence, risks.points)).toBe(expected);
  });
});

it("keeps a Telugu statement that comes just before a question", () => {
  expect(match(risks.points, "ఇన్ఫెక్షన్ రావచ్చు. బైల్ లీక్ అంటే ఏమిటి?")).toEqual({
    covered: ["infection"],
    questions: ["బైల్ లీక్ అంటే ఏమిటి?"],
  });
});

const recovery = gallbladder.parts.find((p) => p.id === "recovery")!;

describe("Telugu questions, denials and topics", () => {
  it.each([
    "నేను వారం తర్వాత పనికి వెళ్ళవచ్చా",
    "పనికి వెళ్ళాలా",
    "నొప్పి వస్తే మందులు వేసుకోవాలా",
    "ఇన్ఫెక్షన్ వస్తే మళ్ళీ ఆపరేషన్ చేస్తారా",
    "బ్లీడింగ్ ఎక్కువ అవ్వదా",
    "బ్లీడింగ్ ప్రమాదమా",
    "బైల్ లీక్ అయితే ఏమవుతుంది",
    "జ్వరం వస్తే ఏం చేయాలి",
    "నేను పనికి వెళ్ళగలనా",
    "రక్తస్రావం ఇన్ఫెక్షన్ వస్తాయా",
    "ఎన్నిరోజులు నొప్పి ఉంటుంది",
    "ఎంతకాలం నొప్పి ఉంటుంది",
    "ఎంతసేపు పడుతుంది",
    "ఎందుకని బ్లీడింగ్ అవుతుంది",
    "ఎలాంటి నొప్పి ఉంటుంది",
  ])("%s asks without a question mark", (sentence) => {
    expect(isQuestion(sentence, recovery.points)).toBe(true);
  });

  it.each([
    "జ్వరం లేదా పసుపు రంగు ఉంటే ఫోన్ చేయాలి",
    "చాలా నొప్పి ఉంటే ఫోన్ చేయాలి",
    "కెమెరా ద్వారా ఆపరేషన్ చేస్తారు",
    "అమ్మా, నొప్పి ఉంటుంది",
  ])("%s stays a statement", (sentence) => {
    expect(isQuestion(sentence, recovery.points)).toBe(false);
  });

  it.each([
    ["నొప్పి తెలీదు", recovery.points],
    ["ఇన్ఫెక్షన్లు రావు", risks.points],
    ["బ్లీడింగ్, ఇన్ఫెక్షన్ ఉండవు", risks.points],
    ["బ్లీడింగ్ అవ్వవు", risks.points],
    ["బ్లీడింగ్ అవ్వకపోవచ్చు", risks.points],
    ["infection raavu", risks.points],
    ["ఇన్ఫెక్షన్ రాదండి", risks.points],
    ["బ్లీడింగ్ అవ్వదండి", risks.points],
    ["రక్తస్రావం ఉండదండీ", risks.points],
    ["బ్లీడింగ్ లేకుండా ఆపరేషన్ చేస్తారు", risks.points],
    ["ఇన్ఫెక్షన్ రాకుండా చూస్తారు", risks.points],
    ["ఇన్ఫెక్షన్ లేని ఆపరేషన్", risks.points],
    ["నొప్పి ఉండొద్దు", recovery.points],
    ["పనికి వెళ్ళొద్దు", recovery.points],
    ["పనికి వెళ్ళకండి", recovery.points],
  ])("%s covers nothing", (answer, points) => {
    expect(match(points, answer).covered).toEqual([]);
  });

  it("keeps a verbless medicine topic with the question after it", () => {
    expect(match(recovery.points, "నొప్పికి మందు. ఎన్ని రోజులు వేసుకోవాలి?")).toEqual({
      covered: [],
      questions: ["నొప్పికి మందు. ఎన్ని రోజులు వేసుకోవాలి?"],
    });
  });
});

it("does not take Hindi pani (water) as back to work", () => {
  expect(match(recovery.points, "zyada pani peena hai").covered).toEqual([]);
});

describe("topicOf", () => {
  it.each([
    ["bile leak kya hai", "bile_leak"],
    ["बड़ा चीरा क्यों लगता है?", "open_cut"],
    ["బైల్ లీక్ అంటే ఏమిటి", "bile_leak"],
    ["kitne din ki chhutti leni padegi", undefined],
    ["blood test kab hoga", undefined],
  ])("%s -> %s", (question, topic) => {
    expect(topicOf(risks.points, question)).toBe(topic);
  });
});

describe("confirmQuoted", () => {
  const points = [...risks.points, ...gallbladder.parts[0].points];
  it.each([
    ["a nukta letter written apart", "ख़ून बह सकता है", "bleeding", "खून बह"],
    ["a Telugu joiner", "గాల్‌బ్లాడర్ తీసేస్తారు", "removal", "గాల్బ్లాడర్ తీసేస్తారు"],
    ["a sentence end", "Khoon. Beh sakta hai.", "bleeding", "khoon beh"],
  ])("finds the quote across %s", (_label, said, id, quote) => {
    expect(confirmQuoted(points, said, [{ id, quote }]).covered).toEqual([id]);
  });
});

// Live, the model gave three points of the about part as the recovery part's points, and quoted "hai" for infection.
describe("confirmQuoted needs the point's own cue word in its quote", () => {
  const about = "गॉलब्लैडर निकाल देंगे, छोटे छेद करके, और मुझे बेहोश करेंगे।";
  const sugar = "Mujhe sugar ki dawai roz leni padti hai.";
  it.each([
    [
      "about words claimed as recovery",
      recovery.points,
      about,
      [
        ["pain", "गॉलब्लैडर निकाल देंगे"],
        ["back_to_work", "छोटे छेद करके"],
        ["warning_signs", "मुझे बेहोश करेंगे"],
      ],
    ],
    ["a lone pronoun", recovery.points, about, [["warning_signs", "मुझे"]]],
    [
      "a cue cut out of a blood test",
      risks.points,
      "Blood test hoga.",
      [["bleeding", "Blood"]],
    ],
    [
      "pain cut out of severe pain",
      recovery.points,
      "Tez dard ho sakta hai.",
      [["pain", "dard"]],
    ],
    [
      "a medicine sentence claimed as risks",
      risks.points,
      sugar,
      [
        ["bleeding", sugar],
        ["infection", "hai"],
      ],
    ],
  ])("refuses %s", (_label, points, said, claims) => {
    const covered = claims.map(([id, quote]) => ({ id, quote }));
    expect(confirmQuoted(points, said, covered).covered).toEqual([]);
  });
});

describe("confirmQuoted hints", () => {
  const about = gallbladder.parts[0];
  it("keeps a paraphrase as a hint, not as Covered", () => {
    expect(
      confirmQuoted(risks.points, "Ghaav pak sakta hai.", [
        { id: "infection", quote: "ghaav pak sakta hai" },
      ]),
    ).toEqual({
      covered: [],
      hints: [{ pointId: "infection", quote: "ghaav pak sakta hai" }],
    });
  });

  it.each([
    [
      "a quote the patient never said",
      "ghaav pak sakta hai",
      "the wound can fester",
    ],
    [
      "a quote in a question",
      "ghaav pak sakta hai kya?",
      "ghaav pak sakta hai",
    ],
    [
      "a denied quote",
      "ghaav pak sakta hai, mujhe nahi lagta",
      "ghaav pak sakta hai",
    ],
    [
      "a quote with another point's cue",
      "khoon beh sakta hai",
      "khoon beh sakta hai",
    ],
  ])("gives no hint for %s", (_label, said, quote) => {
    expect(
      confirmQuoted(risks.points, said, [{ id: "infection", quote }]).hints,
    ).toEqual([]);
  });

  it("gives no hint for a quote that holds one of the point's excluded phrases", () => {
    expect(
      confirmQuoted(risks.points, "Mera blood sugar zyada hai.", [
        { id: "bleeding", quote: "blood sugar zyada hai" },
      ]).hints,
    ).toEqual([]);
  });

  it.each([
    ["मुझे", "मुझे बेहोश करेंगे"],
    ["hai", "Ghaav pak sakta hai."],
  ])("gives no hint for the single word %s", (quote, said) => {
    expect(
      confirmQuoted(risks.points, said, [{ id: "infection", quote }]).hints,
    ).toEqual([]);
  });

  it("gives no hint for one quote given for two points", () => {
    const quote = "ghaav pak sakta hai";
    expect(
      confirmQuoted(risks.points, quote, [
        { id: "infection", quote },
        { id: "bile_leak", quote },
      ]).hints,
    ).toEqual([]);
  });

  it("gives no hint for words that state a point of another part", () => {
    const said = "गॉलब्लैडर निकाल देंगे, छोटे छेद करके, और मुझे बेहोश करेंगे।";
    const claims = [
      { id: "pain", quote: "गॉलब्लैडर निकाल देंगे" },
      { id: "back_to_work", quote: "छोटे छेद करके" },
      { id: "warning_signs", quote: "मुझे बेहोश करेंगे" },
    ];
    expect(
      confirmQuoted(recovery.points, said, claims, about.points).hints,
    ).toEqual([]);
  });
});
