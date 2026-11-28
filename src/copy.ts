import type { Language, Voice } from "../shared/schema.ts";

export type Tri = Record<Language, string>;

// Patient text shows the session language first and English after it, as one label.
export function pair(text: Tri, language: Language): string {
  return language === "en" ? text.en : `${text[language]} · ${text.en}`;
}

export const copy = {
  productName: "Haan Se Pehle",
  productNameHi: "हाँ से पहले",
  mark: "हाँ",
  hospital: "City Hospital",
  tagline:
    "Saathi explains a planned surgery in the patient's language and asks them to say it back, so the surgeon knows what to go over before consent.",
  talk: "Talk to Saathi",
  playDemo: "Play demo",
  setupHeading: "Setup",
  setupLoading: "Checking setup...",
  setupError:
    "Could not read the setup. The server may still be starting. Reload to try again.",
  setup: {
    tts: {
      label: "Saathi's live voice",
      keyless: "key not set. Live voice is off.",
      sarvam: "on. Using Sarvam's voice.",
    },
    stt: {
      label: "Listening",
      keyless: "key not set. Sarvam speech recognition is off.",
      sarvam: "on. Using Sarvam speech recognition.",
    },
    check: {
      label: "Teach-back check",
      keyless: "key not set. Using a basic keyword check.",
      sarvam: "on. Using Sarvam's model.",
    },
  },
  soon: "This screen is being built.",
  notFound: "Page not found",
  notFoundText: "This address does not match any screen.",
  back: "Back to start",
  footer:
    "Demo data only. This prepares the consent conversation. It is not consent. Not for emergencies.",
  notConsent:
    "This prepares the consent conversation. It is not consent. Not for emergencies.",
  languages: [
    { id: "hi", name: "हिंदी", other: "Hindi" },
    { id: "te", name: "తెలుగు", other: "Telugu" },
    { id: "en", name: "English", other: "अंग्रेज़ी" },
  ],
  voices: [
    { id: "ishita", label: { hi: "महिला", te: "స్త్రీ", en: "Female voice" } },
    { id: "ashutosh", label: { hi: "पुरुष", te: "పురుషుడు", en: "Male voice" } },
  ] satisfies { id: Voice; label: Tri }[],
  help: {
    label: { hi: "मदद", te: "సహాయం", en: "Help" },
    lines: [
      {
        hi: "साथी अस्पताल की AI आवाज़ है, कोई इंसान नहीं। यह आपका ऑपरेशन समझाता है, डॉक्टरी सलाह नहीं देता।",
        te: "సాథీ ఆసుపత్రి AI గొంతు, మనిషి కాదు. ఇది మీ ఆపరేషన్‌ను వివరిస్తుంది, వైద్య సలహా ఇవ్వదు.",
        en: "Saathi is the hospital's AI voice, not a person. It explains your operation. It does not give medical advice.",
      },
      {
        hi: "Android: Chrome में वेब पते के बाईं ओर के निशान पर टैप करें, फिर माइक्रोफ़ोन की अनुमति दें।",
        te: "Android: Chromeలో వెబ్ అడ్రస్‌కు ఎడమ వైపు ఉన్న గుర్తును నొక్కి, మైక్రోఫోన్‌కు అనుమతి ఇవ్వండి.",
        en: "Android: in Chrome, tap the icon to the left of the web address, then allow the microphone.",
      },
      {
        hi: "iPhone: सेटिंग्स खोलें, फिर Safari, फिर माइक्रोफ़ोन, और अनुमति दें चुनें।",
        te: "iPhone: సెట్టింగ్స్ తెరిచి, Safari, ఆ తర్వాత మైక్రోఫోన్ తెరిచి, అనుమతించు ఎంచుకోండి.",
        en: "iPhone: open Settings, then Safari, then Microphone, and choose Allow.",
      },
      {
        hi: "कुछ समझ न आए तो अपने काउंसलर को फ़ोन करें।",
        te: "ఏదైనా అర్థం కాకపోతే, మీ కౌన్సెలర్‌కు ఫోన్ చేయండి.",
        en: "If something is not clear, call your counselor.",
      },
    ],
    close: { hi: "बंद करें", te: "మూసివేయండి", en: "Close" },
  },
  patient: {
    context: {
      hi: "ऑपरेशन से पहले की बातचीत",
      te: "ఆపరేషన్‌కు ముందు సంభాషణ",
      en: "Before-surgery conversation",
    },
    loading: {
      hi: "बातचीत खुल रही है...",
      te: "సంభాషణ తెరుచుకుంటోంది...",
      en: "Opening the conversation...",
    },
    loadError: {
      hi: "बातचीत नहीं खुल पाई। इंटरनेट चेक कीजिए, फिर पेज दोबारा खोलिए।",
      te: "సంభాషణ తెరవలేకపోయాం. ఇంటర్నెట్ చెక్ చేసి, పేజీని మళ్ళీ తెరవండి.",
      en: "Could not open the conversation. Check the internet, then reload the page.",
    },
    linkGone: {
      hi: "यह लिंक सही नहीं है या इसका समय खत्म हो गया है। अपने काउंसलर से नया लिंक माँगिए।",
      te: "ఈ లింక్ సరైనది కాదు, లేదా దాని గడువు ముగిసింది. మీ కౌన్సెలర్‌ని కొత్త లింక్ అడగండి.",
      en: "This link is not valid or has expired. Ask your counselor for a new link.",
    },
    saathi: { hi: "साथी", te: "సాథీ", en: "Saathi" },
    initial: { hi: "सा", te: "సా", en: "S" },
    role: {
      hi: "अस्पताल की AI आवाज़",
      te: "ఆసుపత్రి AI గొంతు",
      en: "Hospital's AI voice",
    },
    ready: { hi: "तैयार", te: "సిద్ధం", en: "Ready" },
    speaking: {
      hi: "बोल रही है",
      hiMale: "बोल रहा है",
      te: "మాట్లాడుతోంది",
      en: "Speaking",
    },
    voiceMissing: {
      hi: "साथी की आवाज़ लोड नहीं हुई",
      te: "సాథీ గొంతు లోడ్ కాలేదు",
      en: "Saathi's voice did not load",
    },
    greeting: (name: string) => ({
      hi: `नमस्ते ${name} जी`,
      te: `నమస్తే ${name} గారు`,
      en: `Namaste ${name} ji`,
    }),
    explain: {
      hi: "ऑपरेशन से पहले साथी आपको आपका ऑपरेशन छोटे हिस्सों में समझाएगी। हर हिस्से के बाद आप उसे अपने शब्दों में बताएँगे।",
      hiMale:
        "ऑपरेशन से पहले साथी आपको आपका ऑपरेशन छोटे हिस्सों में समझाएगा। हर हिस्से के बाद आप उसे अपने शब्दों में बताएँगे।",
      te: "ఆపరేషన్‌కు ముందు, సాథీ మీ ఆపరేషన్‌ను చిన్న భాగాలుగా వివరిస్తుంది. ప్రతి భాగం తర్వాత, మీరు దాన్ని మీ మాటల్లో తిరిగి చెబుతారు.",
      en: "Before your operation, Saathi explains it in short parts. After each part, you say it back in your own words.",
    },
    chooseLanguage: {
      hi: "भाषा चुनें",
      te: "భాష ఎంచుకోండి",
      en: "Choose your language",
    },
    tips: [
      {
        hi: "शांत जगह पर बैठें",
        te: "నిశ్శబ్దంగా ఉన్న చోట కూర్చోండి",
        en: "Sit somewhere quiet.",
      },
      {
        hi: "फ़ोन पास रखें, साथी बोलेगी",
        hiMale: "फ़ोन पास रखें, साथी बोलेगा",
        te: "ఫోన్ దగ్గరగా ఉంచుకోండి, సాథీ మాట్లాడుతుంది",
        en: "Keep the phone close. Saathi will speak.",
      },
    ],
    chooseVoice: { hi: "आवाज़ चुनें", te: "గొంతు ఎంచుకోండి", en: "Choose a voice" },
    listen: { hi: "सुनें", te: "వినండి", en: "Listen" },
    stop: { hi: "रोकें", te: "ఆపండి", en: "Stop" },
    beforeYouStart: {
      hi: "शुरू करने से पहले",
      te: "ప్రారంభించే ముందు",
      en: "Before you start",
    },
    start: { hi: "शुरू करें", te: "ప్రారంభించండి", en: "Start" },
    beforeWeStart: { hi: "शुरुआत", te: "ప్రారంభం", en: "Before we start" },
    inConversation: {
      hi: "इस बातचीत में",
      te: "ఈ సంభాషణలో",
      en: "In this conversation",
    },
    inPart: { hi: "इस हिस्से में", te: "ఈ భాగంలో", en: "In this part" },
    questionsTitle: {
      hi: "सर्जन के लिए सवाल",
      te: "సర్జన్ కోసం ప్రశ్నలు",
      en: "Questions for your surgeon",
    },
    questionsEmpty: {
      hi: "अभी कोई सवाल नहीं। आपका हर सवाल यहाँ सेव होगा।",
      te: "ఇంకా ప్రశ్నలు లేవు. మీరు అడిగే ప్రతి ప్రశ్న ఇక్కడ సేవ్ అవుతుంది.",
      en: "No questions yet. Anything you ask is saved here for your surgeon.",
    },
    recordingTitle: {
      hi: "रिकॉर्डिंग के बारे में",
      te: "రికార్డింగ్ గురించి",
      en: "About the recording",
    },
    recordYes: {
      hi: "हाँ: आपकी आवाज़ सर्जन के लिए रखी जाएगी।",
      te: "అవును: మీ గొంతు సర్జన్ కోసం ఉంచబడుతుంది.",
      en: "Yes: your recording is kept for your surgeon.",
    },
    recordNo: {
      hi: "नहीं: आवाज़ को लिखकर हटा दिया जाएगा। सिर्फ़ शब्द रहेंगे।",
      te: "వద్దు: మీ గొంతును అక్షరాలుగా మార్చి తొలగిస్తాము. మాటలు మాత్రమే ఉంటాయి.",
      en: "No: your voice is turned into text, then deleted. Only the words are kept.",
    },
    recordYesShort: {
      hi: "हाँ: आवाज़ सर्जन के लिए रखी जाएगी।",
      te: "అవును: గొంతు సర్జన్ కోసం ఉంచబడుతుంది.",
      en: "Yes: your recording is kept for your surgeon.",
    },
    recordNoShort: {
      hi: "नहीं: आवाज़ लिखकर हटा दी जाएगी।",
      te: "వద్దు: గొంతును అక్షరాలుగా మార్చి తొలగిస్తాము.",
      en: "No: turned into text, then deleted.",
    },
    yes: { hi: "हाँ", te: "అవును", en: "Yes" },
    no: { hi: "नहीं", te: "వద్దు", en: "No" },
    repeat: { hi: "दोहराएँ", te: "మళ్ళీ", en: "Repeat" },
    pause: { hi: "रोकें", te: "ఆపండి", en: "Pause" },
    play: { hi: "चलाएँ", te: "వినండి", en: "Play" },
    slower: { hi: "धीरे", te: "నెమ్మదిగా", en: "Slower" },
    nextPart: { hi: "अगला हिस्सा", te: "తర్వాతి భాగం", en: "Next part" },
    tryAgain: { hi: "फिर से कोशिश करें", te: "మళ్ళీ ప్రయత్నించండి", en: "Try again" },
    saveError: {
      hi: "आपका जवाब सेव नहीं हुआ।",
      te: "మీ జవాబు సేవ్ కాలేదు.",
      en: "Your answer was not saved.",
    },
    conversation: { hi: "बातचीत", te: "సంభాషణ", en: "Conversation" },
    states: {
      coming: { hi: "आगे आएगा", te: "రాబోతోంది", en: "Coming up" },
      now: {
        hi: "अभी बता रही है",
        hiMale: "अभी बता रहा है",
        te: "ఇప్పుడు చెబుతోంది",
        en: "Explaining now",
      },
      explained: { hi: "बताया गया", te: "చెప్పబడింది", en: "Explained" },
    },
    statesShort: {
      coming: { hi: "आगे", te: "తర్వాత", en: "Coming up" },
      now: { hi: "अभी", te: "ఇప్పుడు", en: "Now" },
      explained: { hi: "बताया", te: "చెప్పింది", en: "Explained" },
    },
    recording: { hi: "रिकॉर्डिंग", te: "రికార్డింగ్", en: "Recording" },
    recordingOn: { hi: "रिकॉर्डिंग चालू", te: "రికార్డింగ్ ఆన్", en: "Recording" },
    recordingOff: {
      hi: "रिकॉर्डिंग बंद",
      te: "రికార్డింగ్ ఆఫ్",
      en: "Not recording",
    },
    notConsent: {
      hi: "यह बातचीत सहमति नहीं है। सहमति आपके सर्जन लेंगे।",
      te: "ఈ సంభాషణ సమ్మతి కాదు. సమ్మతిని మీ సర్జన్ తీసుకుంటారు.",
      en: "This prepares the consent conversation. It is not consent.",
    },
  },
  counselor: {
    context: "Counselor desk",
    task: "New before-surgery conversation",
    title: "New conversation",
    titleHi: "नई बातचीत",
    nameLabel: "Patient name · मरीज़ का नाम",
    nameDefault: "Ramesh Kumar",
    nameHelp: "Demo data only. Do not type a real patient's name.",
    languageLabel: "Language · भाषा",
    languageHelp:
      "Saathi speaks and listens in this language. The patient can change it on the first screen.",
    procedureLabel: "Procedure · ऑपरेशन",
    procedure: "Laparoscopic gallbladder removal",
    procedureHi: "पित्त की थैली निकालने का ऑपरेशन (दूरबीन से)",
    procedureNote: "The only procedure in this demo.",
    whoLabel: "Who says it back",
    who: "The patient, for themselves",
    whoHi: "मरीज़ ख़ुद",
    whoNote: "Guardian and legal representative paths come later.",
    create: "Create the link",
    creating: "Creating the link...",
    createError:
      "Could not create the link. Check that the server is running, then try again.",
    howTitle: "How it works",
    howTitleHi: "यह कैसे चलता है",
    howSteps: [
      "The patient opens the link and picks a language.",
      "Saathi, the hospital's AI voice, explains the operation in short parts. The patient says each part back in their own words.",
      "The surgeon sees what to go over first, then takes consent in person.",
    ],
    ready: (name: string) => `Ready for ${name}`,
    readyHi: "लिंक तैयार है",
    patientLink: "Patient link · मरीज़ का लिंक",
    patientLinkNote: (name: string, until: string) =>
      `Send this to ${name}'s phone. It works until ${until}.`,
    copyLink: { hi: "कॉपी", en: "Copy" },
    copied: { hi: "कॉपी हो गया", en: "Copied" },
    start: "Start the conversation on this device",
    startShort: "Start on this device",
    again: "New conversation",
  },
} as const;
