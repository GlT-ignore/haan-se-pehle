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
    you: { hi: "आप", te: "మీరు", en: "You" },
    youInitial: { hi: "आप", te: "మీ", en: "You" },
    listeningTo: {
      hi: "साथी सुन रही है",
      hiMale: "साथी सुन रहा है",
      te: "సాథీ వింటోంది",
      en: "Saathi is listening",
    },
    listening: {
      hi: "सुन रही है",
      hiMale: "सुन रहा है",
      te: "వింటోంది",
      en: "Listening",
    },
    readingBack: {
      hi: "दोहरा रही है",
      hiMale: "दोहरा रहा है",
      te: "మళ్ళీ చెబుతోంది",
      en: "Reading back",
    },
    explainingAgain: {
      hi: "दोबारा समझा रही है",
      hiMale: "दोबारा समझा रहा है",
      te: "మళ్ళీ వివరిస్తోంది",
      en: "Explaining again",
    },
    checking: { hi: "एक सेकंड", te: "ఒక్క సెకను", en: "One moment" },
    speakNow: {
      hi: "अब अपने शब्दों में बोलिए...",
      te: "ఇప్పుడు మీ మాటల్లో చెప్పండి...",
      en: "Go ahead, say it in your own words...",
    },
    repeatQuestion: {
      hi: "सवाल दोहराएँ",
      te: "ప్రశ్న మళ్ళీ",
      en: "Repeat question",
    },
    imDone: { hi: "बस, हो गया", te: "అయిపోయింది", en: "I'm done" },
    rightYes: {
      hi: "हाँ, सही है",
      te: "అవును, సరిగ్గా ఉంది",
      en: "Yes, that's right",
    },
    wrongAgain: { hi: "नहीं, फिर से", te: "లేదు, మళ్ళీ", en: "No, again" },
    rightYesShort: { hi: "हाँ, सही है", te: "అవును", en: "Yes, right" },
    typing: { hi: "लिख रहे हैं", te: "రాస్తున్నారు", en: "Typing" },
    noVoice: {
      hi: "आवाज़ नहीं मिली, लिखकर बताइए",
      te: "గొంతు వినపడలేదు, రాసి చెప్పండి",
      en: "No voice heard. Please type.",
    },
    noMic: {
      hi: "माइक नहीं खुला, लिखकर बताइए",
      te: "మైక్ తెరుచుకోలేదు, రాసి చెప్పండి",
      en: "The microphone did not open. Please type.",
    },
    surgeonView: {
      hi: "सर्जन का पेज",
      te: "సర్జన్ పేజీ",
      en: "Surgeon view",
    },
    misheard: {
      hi: "कई बार ठीक से नहीं सुन पाए, लिखकर बताइए",
      te: "చాలాసార్లు సరిగ్గా వినపడలేదు, రాసి చెప్పండి",
      en: "We misheard you a few times. Please type.",
    },
    notSent: {
      hi: "जवाब नहीं पहुँचा, लिखकर भेजिए",
      te: "జవాబు చేరలేదు, రాసి పంపండి",
      en: "Your answer did not go through. Please type it.",
    },
    typeHint: {
      hi: "हिंदी, अंग्रेज़ी या दोनों में लिखें।",
      te: "తెలుగు, ఇంగ్లీష్ లేదా రెండూ కలిపి రాయండి.",
      en: "Type in your own words.",
    },
    yourAnswer: { hi: "आपका जवाब", te: "మీ జవాబు", en: "Your answer" },
    speakAgain: { hi: "फिर से बोलें", te: "మళ్ళీ చెప్పండి", en: "Speak again" },
    send: { hi: "भेजें", te: "పంపండి", en: "Send" },
    basicCheck: { hi: "बेसिक जाँच", te: "బేసిక్ చెక్", en: "Basic check" },
    turnsUsed: {
      hi: "इस बातचीत के सारे मौके पूरे हो गए। अपने काउंसलर से बात करें।",
      te: "ఈ సంభాషణలో అవకాశాలు అయిపోయాయి. మీ కౌన్సెలర్‌తో మాట్లాడండి.",
      en: "This conversation has used all its turns. Please talk to your counselor.",
    },
    forSurgeon: {
      hi: "आपके सर्जन के लिए",
      te: "మీ సర్జన్ కోసం",
      en: "For your surgeon",
    },
    savedNote: {
      hi: "सर्जन से बात के लिए सेव है। साथी मेडिकल सवालों के जवाब नहीं देता।",
      te: "సర్జన్‌తో మాట్లాడటానికి సేవ్ అయింది. సాథీ వైద్య ప్రశ్నలకు జవాబులు ఇవ్వదు.",
      en: "Saved for your talk with your surgeon. Saathi does not answer medical questions.",
    },
    states: {
      coming: { hi: "आगे आएगा", te: "రాబోతోంది", en: "Coming up" },
      now: {
        hi: "अभी बता रही है",
        hiMale: "अभी बता रहा है",
        te: "ఇప్పుడు చెబుతోంది",
        en: "Explaining now",
      },
      explained: { hi: "बताया गया", te: "చెప్పబడింది", en: "Explained" },
      covered: { hi: "बात हो गई", te: "మాట్లాడాం", en: "Covered" },
      again: {
        hi: "दोबारा बता रही है",
        hiMale: "दोबारा बता रहा है",
        te: "మళ్ళీ చెబుతోంది",
        en: "Explaining again",
      },
      discuss: { hi: "सर्जन से बात", te: "సర్జన్‌తో మాట్లాడాలి", en: "With surgeon" },
    },
    statesShort: {
      coming: { hi: "आगे", te: "తర్వాత", en: "Coming up" },
      now: { hi: "अभी", te: "ఇప్పుడు", en: "Now" },
      explained: { hi: "बताया", te: "చెప్పింది", en: "Explained" },
      covered: { hi: "हो गई", te: "అయింది", en: "Covered" },
      again: { hi: "दोबारा", te: "మళ్ళీ", en: "Again" },
      discuss: { hi: "सर्जन", te: "సర్జన్", en: "Surgeon" },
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
  demo: {
    starting: "Starting the demo...",
    banner:
      "Play demo: Ramesh's replies are scripted and shown as he speaks. No microphone or key is used. Tap Start to begin.",
    error: "Could not start the demo. Reload to try again.",
  },
  surgeon: {
    context: "Surgeon view",
    loading: "Loading the summary...",
    gone: "This link is not valid or has expired.",
    loadError: "Could not load the summary. Reload to try again.",
    title: "Before your consent talk",
    demoChip: "Demo session",
    recorded: "Voice kept",
    notRecorded: "Text only, no recording",
    goOver: "Go over first",
    goOverNote: "Points the patient has not yet said back in their own words.",
    nothingOpen: "No open points from Saathi's parts.",
    questions: "The patient's questions",
    questionsNote: "In the patient's own words. Saathi did not answer them.",
    noQuestions: "No questions asked.",
    saidBack: "Said back in their own words",
    notReached: "Not reached yet",
    inProgress: "In progress",
    whatTheySaid: "What they said",
    readBack: {
      right: "Read back, patient said it was right",
      again: "Read back, patient asked to say it again",
      waiting: "Read back, no reply yet",
    },
    refresh: "Refresh",
    notConsent:
      "This prepares the consent conversation. It is not consent. The surgeon takes consent in person.",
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
    surgeonLink: "Surgeon view · सर्जन का पेज",
    surgeonLinkNote:
      "Open this before the consent talk. It shows what to go over first.",
    start: "Start the conversation on this device",
    startShort: "Start on this device",
    again: "New conversation",
  },
} as const;
