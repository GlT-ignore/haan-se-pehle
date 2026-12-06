import type { Language, Voice } from "../shared/schema.ts";

export type Tri = Record<Language, string>;

export function pair(text: Tri, language: Language): string {
  return language === "en" ? text.en : `${text[language]} · ${text.en}`;
}

export const copy = {
  productName: "Haan Se Pehle",
  productNameHi: "हाँ से पहले",
  mark: "हाँ",
  hospital: "City Hospital",
  setupHeading: "Setup",
  setupLoading: "Checking setup...",
  setupError:
    "Could not read the setup. The server may still be starting. Reload to try again.",
  setup: {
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
  notFoundText: "This address does not match any screen in Haan Se Pehle.",
  home: "Go to the home page",
  noticeHelp: [
    "Check that the address is exactly the one you were sent.",
    "A patient link stops working after the surgery day. Ask the hospital for a new link.",
  ],
  badLink: "This link does not open",
  opening: "Opening the page...",
  titles: {
    patient: "Your conversation",
    demo: "3-step demo",
    surgeon: "Surgeon view",
    verify: "Verify the record",
    print: "Print the record",
    signIn: "Staff sign in",
    staff: "Staff",
    newSession: "New conversation",
    session: "Conversation",
    operations: "Operations",
    addOperation: "Add an operation",
    review: "Review an operation",
    notFound: "Page not found",
  },
  notConsent:
    "Recorded e-consent. In the patient's language, Saathi explains lines the surgeon's team reviewed and records the patient saying them back. Then the surgeon goes over the open points and takes consent in person, and the patient and surgeon sign. Not for emergencies.",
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
        hi: "साथी अस्पताल की AI आवाज़ है, कोई इंसान नहीं। यह आपका ऑपरेशन समझाती है, डॉक्टरी सलाह नहीं देती।",
        hiMale:
          "साथी अस्पताल की AI आवाज़ है, कोई इंसान नहीं। यह आपका ऑपरेशन समझाता है, डॉक्टरी सलाह नहीं देता।",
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
    saathiSaid: {
      hi: "साथी ने क्या कहा",
      te: "సాథీ ఏం చెప్పింది",
      en: "What Saathi said",
    },
    sayInOwnWords: {
      hi: "ये बातें अपने शब्दों में बताइए",
      te: "ఈ విషయాలు మీ మాటల్లో చెప్పండి",
      en: "Say these in your own words",
    },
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
      hi: "आपकी आवाज़ रिकॉर्ड होती है और आपके डॉक्टर के लिए रखी जाती है, ताकि डॉक्टर जानें कि आपसे किस बारे में बात करनी है।",
      te: "మీ గొంతు రికార్డ్ అవుతుంది, మీతో ఏమి మాట్లాడాలో మీ డాక్టర్‌కి తెలిసేలా ఉంచబడుతుంది.",
      en: "Your voice is recorded and kept for your doctor, so your doctor knows what to go over with you.",
    },
    recordNo: {
      hi: "आप कभी भी रोक सकते हैं। तब यह बातचीत ख़त्म हो जाती है, और आप अपने काउंसलर के साथ फिर से शुरू करते हैं।",
      te: "మీరు ఎప్పుడైనా ఆపవచ్చు. అప్పుడు ఈ సంభాషణ ముగుస్తుంది, మీ కౌన్సెలర్‌తో మళ్ళీ మొదలుపెడతారు.",
      en: "You can stop at any time. Then this talk ends, and you start again with your counselor.",
    },
    recordYesShort: {
      hi: "आपकी आवाज़ डॉक्टर के पास रहती है, ताकि वे जानें किस बारे में बात करनी है।",
      te: "మీతో ఏమి మాట్లాడాలో తెలియడానికి గొంతు డాక్టర్ దగ్గర ఉంటుంది.",
      en: "Your voice is kept for your doctor, to know what to go over.",
    },
    recordNoShort: {
      hi: "आप कभी भी रोक सकते हैं।",
      te: "మీరు ఎప్పుడైనా ఆపవచ్చు.",
      en: "You can stop at any time.",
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
    listening: {
      hi: "सुन रही है",
      hiMale: "सुन रहा है",
      te: "వింటోంది",
      en: "Listening",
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
      en: "Now say it in your own words...",
    },
    repeatQuestion: {
      hi: "सवाल दोहराएँ",
      te: "ప్రశ్న మళ్ళీ",
      en: "Repeat question",
    },
    imDone: { hi: "बस, हो गया", te: "అయిపోయింది", en: "I'm done" },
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
    notWhatISaid: {
      hi: "मैंने यह नहीं कहा",
      te: "నేను ఇది చెప్పలేదు",
      en: "Not what I said",
    },
    surgeonView: {
      hi: "देखें सर्जन क्या देखते हैं",
      te: "సర్జన్ ఏం చూస్తారో చూడండి",
      en: "See what the surgeon sees",
    },
    home: { hi: "होम", te: "హోమ్", en: "Home" },
    misheard: {
      hi: "कई बार ठीक से नहीं सुन पाए, लिखकर बताइए",
      te: "చాలాసార్లు సరిగ్గా వినపడలేదు, రాసి చెప్పండి",
      en: "We misheard you a few times. Please type.",
    },
    notSent: {
      hi: "जवाब नहीं पहुँचा, लिखकर भेजिए",
      te: "జవాబు చేరలేదు, రాసి పంపండి",
      en: "Your answer did not reach us. Please type it.",
    },
    typeHint: {
      hi: "हिंदी, अंग्रेज़ी या दोनों में लिखें।",
      te: "తెలుగు, ఇంగ్లీష్ లేదా రెండూ కలిపి రాయండి.",
      en: "Type in your own words.",
    },
    yourAnswer: { hi: "आपका जवाब", te: "మీ జవాబు", en: "Your answer" },
    speakAgain: { hi: "फिर से बोलें", te: "మళ్ళీ చెప్పండి", en: "Speak again" },
    send: { hi: "भेजें", te: "పంపండి", en: "Send" },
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
      hi: "डॉक्टर से बात करने से पहले साथी आपको आपका ऑपरेशन समझने में मदद करता है। आप उसे अपने शब्दों में बताते हैं, और यह रिकॉर्ड होता है। फिर आपके डॉक्टर आपसे इस पर बात करते हैं और आपकी सहमति लेते हैं। अगर आप सहमत हैं, तो आप और आपके डॉक्टर साइन करते हैं।",
      te: "మీ డాక్టర్‌తో మాట్లాడే ముందు, సాథీ మీ ఆపరేషన్ అర్థం చేసుకోవడానికి సహాయం చేస్తుంది. మీరు మీ మాటల్లో చెప్పింది రికార్డ్ అవుతుంది. తర్వాత మీ డాక్టర్ మీతో దీని గురించి మాట్లాడి, మీ సమ్మతి తీసుకుంటారు. మీకు సమ్మతమైతే, మీరు, మీ డాక్టర్ సంతకం చేస్తారు.",
      en: "Saathi helps you understand your operation before you talk to your doctor. You say it back in your own words, and it is recorded. Then your doctor goes over it with you and takes your consent. If you agree, you and your doctor sign.",
    },
    notConsentShort: {
      hi: "डॉक्टर से बात करने से पहले साथी आपको आपका ऑपरेशन समझने में मदद करता है। आप उसे अपने शब्दों में बताते हैं, और यह रिकॉर्ड होता है। फिर आपके डॉक्टर आपसे इस पर बात करते हैं और आपकी सहमति लेते हैं। अगर आप सहमत हैं, तो आप और आपके डॉक्टर साइन करते हैं।",
      te: "మీ డాక్టర్‌తో మాట్లాడే ముందు, సాథీ మీ ఆపరేషన్ అర్థం చేసుకోవడానికి సహాయం చేస్తుంది. మీరు మీ మాటల్లో చెప్పింది రికార్డ్ అవుతుంది. తర్వాత మీ డాక్టర్ మీతో దీని గురించి మాట్లాడి, మీ సమ్మతి తీసుకుంటారు. మీకు సమ్మతమైతే, మీరు, మీ డాక్టర్ సంతకం చేస్తారు.",
      en: "Saathi helps you understand your operation before you talk to your doctor. You say it back in your own words, and it is recorded. Then your doctor goes over it with you and takes your consent. If you agree, you and your doctor sign.",
    },
    codeTitle: { hi: "कोड डालें", te: "కోడ్ ఎంటర్ చేయండి", en: "Enter your code" },
    codeLead: {
      hi: "आपके काउंसलर ने आपको 6 अंकों का कोड बताया है। उसे यहाँ लिखें।",
      te: "మీ కౌన్సెలర్ మీకు 6 అంకెల కోడ్ చెప్పారు. దాన్ని ఇక్కడ రాయండి.",
      en: "Your counselor read you a 6-digit code. Type it here.",
    },
    codeLabel: { hi: "6 अंकों का कोड", te: "6 అంకెల కోడ్", en: "6-digit code" },
    codeOpen: { hi: "खोलें", te: "తెరవండి", en: "Open" },
    codeChecking: { hi: "देख रहे हैं...", te: "చూస్తున్నాం...", en: "Checking..." },
    codeWrong: (left: number) => ({
      hi: `यह कोड मेल नहीं खाया। आप ${left} बार और कोशिश कर सकते हैं।`,
      te: `ఈ కోడ్ సరిపోలలేదు. మీరు ఇంకా ${left} సార్లు ప్రయత్నించవచ్చు.`,
      en: `That code does not match. You can try ${left} more ${left === 1 ? "time" : "times"}.`,
    }),
    codeLocked: {
      hi: "यह लिंक लॉक हो गया है। अपने काउंसलर से नया कोड माँगिए।",
      te: "ఈ లింక్ లాక్ అయింది. మీ కౌన్సెలర్‌ని కొత్త కోడ్ అడగండి.",
      en: "This link is locked. Ask your counselor for a new code.",
    },
    codeLockedAsk: (name: string) => ({
      hi: `यह लिंक लॉक हो गया है। काउंसलिंग डेस्क पर ${name} जी से नया कोड माँगिए।`,
      te: `ఈ లింక్ లాక్ అయింది. కౌన్సెలింగ్ డెస్క్ దగ్గర ${name} గారిని కొత్త కోడ్ అడగండి.`,
      en: `This link is locked. Ask ${name} at the counseling desk for a new code.`,
    }),
    thanks: { hi: "धन्यवाद।", te: "ధన్యవాదాలు.", en: "Thank you." },
    closedHaveCode: {
      hi: "कोड से आप देख सकते हैं कि आपने किन बातों पर बात की।",
      te: "కోడ్‌తో మీరు ఏ విషయాలు మాట్లాడారో చూడవచ్చు.",
      en: "With your code, you can see what you talked about.",
    },
    codeError: {
      hi: "कोड नहीं देख पाए। इंटरनेट चेक करके फिर कोशिश कीजिए।",
      te: "కోడ్ చూడలేకపోయాం. ఇంటర్నెట్ చెక్ చేసి మళ్ళీ ప్రయత్నించండి.",
      en: "Could not check the code. Check the internet and try again.",
    },
    identityTitle: { hi: "आप कौन हैं", te: "మీరు ఎవరు", en: "Who you are" },
    yourCode: {
      hi: "स्क्रीन पर कोड",
      te: "స్క్రీన్ మీద కోడ్",
      en: "Code on your screen",
    },
    identityNote: {
      hi: "अपना नाम, जन्म की तारीख और यह कोड बोलिए। इससे पता चलता है कि आप ख़ुद यहाँ थे।",
      te: "మీ పేరు, పుట్టిన తేదీ, ఈ కోడ్ చెప్పండి. మీరే ఇక్కడ ఉన్నారని ఇది చూపిస్తుంది.",
      en: "Say your name, your date of birth and this code. It shows you were here yourself.",
    },
    guardianFor: (patient: string) => ({
      hi: `${patient} के ऑपरेशन के लिए`,
      te: `${patient} ఆపరేషన్ కోసం`,
      en: `For ${patient}'s operation`,
    }),
    stopRecording: {
      hi: "रिकॉर्डिंग बंद करें",
      te: "రికార్డింగ్ ఆపండి",
      en: "Stop recording",
    },
    textOnly: { hi: "सिर्फ़ टेक्स्ट", te: "టెక్స్ట్ మాత్రమే", en: "Text only" },
    tapTitle: {
      hi: "जो याद है, उस पर टैप करें",
      te: "గుర్తున్నవాటిని నొక్కండి",
      en: "Tap what you remember",
    },
    tapNote: {
      hi: "आप जिन बातों पर टैप करेंगे, उन पर आपके सर्जन आपसे बात करेंगे।",
      te: "మీరు నొక్కిన విషయాల గురించి మీ సర్జన్ మీతో మాట్లాడతారు.",
      en: "Your surgeon will talk with you about the points you tap.",
    },
    tapSave: {
      hi: "सेव करके आगे बढ़ें",
      te: "సేవ్ చేసి ముందుకు వెళ్ళండి",
      en: "Save and go on",
    },
    answerRemoved: {
      hi: "जवाब हटा दिया। प्लीज़ फिर से बताइए।",
      te: "జవాబు తీసేశాం. దయచేసి మళ్ళీ చెప్పండి.",
      en: "Answer removed. Please say it again.",
    },
    tapYesNo: {
      hi: "शुरू करने के लिए हाँ दबाइए",
      te: "మొదలుపెట్టడానికి అవును నొక్కండి",
      en: "Tap Yes to begin",
    },
    stopYes: { hi: "हाँ, रोकें", te: "అవును, ఆపండి", en: "Yes, stop" },
    stopNo: {
      hi: "नहीं, जारी रखें",
      te: "వద్దు, కొనసాగించండి",
      en: "No, go on",
    },
    declinedTitle: {
      hi: "यह बातचीत ख़त्म हो गई है",
      te: "ఈ సంభాషణ ముగిసింది",
      en: "This talk has ended",
    },
    declinedBody: {
      hi: "आपने रिकॉर्ड हो रही बातचीत रोक दी है। फिर से करने के लिए अपने काउंसलर से नई बातचीत शुरू करने को कहिए।",
      te: "మీరు రికార్డ్ అవుతున్న సంభాషణను ఆపారు. మళ్ళీ చేయాలంటే, కొత్త సంభాషణ మొదలుపెట్టమని మీ కౌన్సెలర్‌ని అడగండి.",
      en: "You stopped the recorded talk. To do it again, ask your counselor to start a new one.",
    },
    finish: { hi: "ख़त्म करें", te: "ముగించు", en: "Finish" },
    endTitle: (name: string) => ({
      hi: `धन्यवाद, ${name} जी`,
      te: `ధన్యవాదాలు, ${name} గారు`,
      en: `Thank you, ${name} ji`,
    }),
    endLead: {
      hi: "आपके जवाब आपके सर्जन तक पहुँच गए हैं।",
      te: "మీ జవాబులు మీ సర్జన్‌కి చేరాయి.",
      en: "Your answers have reached your surgeon.",
    },
    goneOver: {
      hi: "इन पर बात हो गई",
      te: "వీటి గురించి మాట్లాడాం",
      en: "Gone over",
    },
    surgeonGoesOver: {
      hi: "आपके सर्जन इन पर बात करेंगे",
      te: "మీ సర్జన్ వీటి గురించి మాట్లాడతారు",
      en: "Your surgeon will go over",
    },
    yourQuestions: { hi: "आपके सवाल", te: "మీ ప్రశ్నలు", en: "Your questions" },
    sendWhatsApp: {
      hi: "मेरे WhatsApp पर भेजें",
      te: "నా WhatsAppకి పంపండి",
      en: "Send to my WhatsApp",
    },
    completeTitle: {
      hi: "आपकी बातचीत पूरी हो गई है",
      te: "మీ సంభాషణ పూర్తయింది",
      en: "Your conversation is complete",
    },
    completeAt: (time: string) => ({
      hi: `आपके डॉक्टर ने ${time} पर इसे पूरा किया।`,
      te: `మీ డాక్టర్ ${time}కి దీన్ని పూర్తి చేశారు.`,
      en: `Your doctor completed it on ${time}.`,
    }),
    formSigned: {
      hi: "आपने और आपके डॉक्टर ने आपकी सहमति पर साइन कर दिए हैं।",
      te: "మీరు, మీ డాక్టర్ మీ సమ్మతిపై సంతకం చేశారు.",
      en: "You and your doctor have signed your consent.",
    },
    formSignedTalk: {
      hi: "अस्पताल का सहमति फ़ॉर्म हमेशा की तरह अलग से साइन होता है।",
      te: "ఆసుపత్రి సమ్మతి ఫారం ఎప్పటిలాగే విడిగా సంతకం చేస్తారు.",
      en: "The hospital consent form is signed separately, as usual.",
    },
    recapLoading: {
      hi: "सारांश खुल रहा है...",
      te: "సారాంశం తెరుచుకుంటోంది...",
      en: "Opening the summary...",
    },
    recapError: {
      hi: "सारांश नहीं खुल पाया। पेज दोबारा खोलिए।",
      te: "సారాంశం తెరవలేకపోయాం. పేజీని మళ్ళీ తెరవండి.",
      en: "Could not open the summary. Reload the page.",
    },
    // The questions come in already ending with a full stop or a question mark.
    endMessage: (p: {
      hospital: string;
      procedure: string;
      goneOver: string;
      goOver: string;
      questions: string;
      link: string;
    }) => ({
      hi: `हाँ से पहले, ${p.hospital}. ${p.procedure}. बात हो गई: ${p.goneOver}. डॉक्टर बात करेंगे: ${p.goOver}. मेरे सवाल: ${p.questions} ${p.link} डॉक्टर से बात से पहले साथी मरीज़ को ऑपरेशन समझने में मदद करता है। मरीज़ उसे अपने शब्दों में बताते हैं, और यह रिकॉर्ड होता है। फिर डॉक्टर इस पर बात करते हैं और सहमति लेते हैं। अगर मरीज़ सहमत हैं, तो मरीज़ और डॉक्टर साइन करते हैं।`,
      te: `హాన్ సే పెహలే, ${p.hospital}. ${p.procedure}. మాట్లాడాం: ${p.goneOver}. డాక్టర్ మాట్లాడతారు: ${p.goOver}. నా ప్రశ్నలు: ${p.questions} ${p.link} డాక్టర్‌తో మాట్లాడే ముందు, సాథీ రోగికి ఆపరేషన్ అర్థం చేసుకోవడానికి సహాయం చేస్తుంది. రోగి తన మాటల్లో చెప్పింది రికార్డ్ అవుతుంది. తర్వాత డాక్టర్ దీని గురించి మాట్లాడి, సమ్మతి తీసుకుంటారు. రోగికి సమ్మతమైతే, రోగి, డాక్టర్ సంతకం చేస్తారు.`,
      en: `Haan Se Pehle, ${p.hospital}. ${p.procedure}. Gone over: ${p.goneOver}. My doctor will go over: ${p.goOver}. My questions: ${p.questions} ${p.link} Saathi helps the patient understand the operation before the doctor's talk. The patient says it back in their own words, and it is recorded. Then the doctor goes over it and takes consent. If the patient agrees, the patient and doctor sign.`,
    }),
    none: { hi: "कुछ नहीं", te: "ఏమీ లేదు", en: "none" },
    realCheck: {
      basic: {
        hi: "यह डेमो सादा शब्द-चेक इस्तेमाल करता है, इसलिए यह मुफ़्त है और हमेशा चलता है।",
        te: "ఈ డెమో సాధారణ పదాల చెక్ వాడుతుంది, అందుకే ఇది ఉచితం, ఎప్పుడూ పనిచేస్తుంది.",
        en: "This demo uses the basic word check, so it is free and always works.",
      },
      why: { hi: "क्यों?", te: "ఎందుకు?", en: "Why?" },
      whyText: {
        hi: "आपकी आवाज़ को Sarvam शब्दों में बदलता है। असली चेक उन शब्दों को Sarvam के AI मॉडल को भी भेजता है। हर जवाब पर थोड़ा खर्च आता है, इसलिए डेमो सादे चेक से शुरू होता है।",
        te: "మీ గొంతును Sarvam మాటలుగా మారుస్తుంది. అసలు చెక్ ఆ మాటలను Sarvam AI మోడల్‌కి కూడా పంపుతుంది. ప్రతి జవాబుకు కొంచెం ఖర్చవుతుంది, అందుకే డెమో సాధారణ చెక్‌తో మొదలవుతుంది.",
        en: "Sarvam turns your voice into words. The real check also sends those words to Sarvam's AI model. It costs a little per answer, so the demo starts with the basic check.",
      },
      use: {
        hi: "असली चेक चालू करें",
        te: "అసలు చెక్ వాడండి",
        en: "Use the real check",
      },
      turning: {
        hi: "चालू हो रहा है...",
        te: "ఆన్ చేస్తున్నాం...",
        en: "Turning it on...",
      },
      on: {
        hi: "असली चेक चालू है। आपके अगले जवाब Sarvam के AI मॉडल से चेक होंगे।",
        te: "అసలు చెక్ ఆన్ అయింది. మీ తర్వాతి జవాబులను Sarvam AI మోడల్ చెక్ చేస్తుంది.",
        en: "The real check is on. Sarvam's AI model checks your next answers.",
      },
      unavailable: {
        hi: "असली चेक अभी उपलब्ध नहीं है। सादा चेक चलता रहेगा।",
        te: "అసలు చెక్ ఇప్పుడు అందుబాటులో లేదు. సాధారణ చెక్ పనిచేస్తూనే ఉంటుంది.",
        en: "The real check is not available right now. The basic check keeps working.",
      },
      usedUp: {
        hi: "इस डेमो के असली चेक की सीमा पूरी हो गई। सादा चेक चलता रहेगा।",
        te: "ఈ డెమో అసలు చెక్ పరిమితి అయిపోయింది. సాధారణ చెక్ పనిచేస్తూనే ఉంటుంది.",
        en: "The real check limit for this demo is used up. The basic check continues.",
      },
      error: {
        hi: "असली चेक चालू नहीं हो पाया। फिर कोशिश कीजिए।",
        te: "అసలు చెక్ ఆన్ చేయలేకపోయాం. మళ్ళీ ప్రయత్నించండి.",
        en: "Could not turn on the real check. Try again.",
      },
    },
  },
  landing: {
    eyebrow: "Recorded e-consent for hospitals in India",
    title: "The patient says it back, in their own voice, before they sign.",
    lead: "Saathi, the hospital's AI voice, explains a planned operation in Hindi, Telugu or English. The patient says each part back in their own words. Saathi explains again only the points that the patient missed. Saathi saves every question for the surgeon. The surgeon goes over the rest in person, and both sign. The recording is kept with the signed consent.",
    watch: "Watch the 3-step demo",
    watchNote:
      "About 5 minutes, with sound. Scripted, so no microphone or key is needed.",
    staff: "Staff sign in",
    staffNote:
      "Sign in as Sunita, the counselor, or Dr. Mehta, the surgeon. Demo PIN 2026.",
    patient: "Try it as a patient",
    patientNote:
      "Opens a demo conversation with Saathi. Speak, or type if listening is off.",
    patientStarting: "Opening a demo conversation...",
    patientError: "Could not open a demo conversation. Try again.",
    rolesTitle: "Three people, one record",
    roles: [
      {
        title: "Hospital",
        who: "Counselor",
        text: "Adds each operation once. Every line is translated, turned back into English and reviewed before it goes live. The counselor sends the patient a link and a code.",
      },
      {
        title: "Patient",
        who: "At home, on a phone",
        text: "Listens to Saathi in their own language and says each part back. Saathi explains a missed point again. Saathi saves each question for the surgeon and never answers it.",
      },
      {
        title: "Surgeon",
        who: "In person",
        text: "Sees what to go over first, re-checks it with the patient, answers the questions, and both sign. The closed record can be verified step by step.",
      },
    ],
    visualTitle: "What the surgeon learns before the talk",
    visualPart: "Main risks",
    visualNote: "Ramesh's say-back, checked against the key points",
    demoData:
      "Demo data only. City Hospital, Sunita R., Dr. Mehta and Ramesh Kumar are fictional.",
  },
  surgeon: {
    context: "Surgeon view",
    contextNote: "Recorded e-consent",
    loading: "Loading the record...",
    gone: "This link is not valid or has expired.",
    goneLead:
      "This record link is not valid or has expired. Open the conversation from the staff desk, or ask the counselor for the surgeon link.",
    loadError: "Could not load the record. Reload to try again.",
    refresh: "Refresh",
    demoChip: "Demo session",
    voiceKept: "Voice kept",
    textOnly: "Text only",
    voiceUntil: (time: string) => `Voice kept until ${time}`,
    sex: { female: "Female", male: "Male", other: "Other" },
    speaker: {
      hi: "Hindi speaker",
      te: "Telugu speaker",
      en: "English speaker",
    },
    mrn: (mrn: string) => `MRN ${mrn}`,
    surgery: (date: string) => `Surgery ${date}`,
    started: (time: string) => `Started ${time}`,
    finished: (time: string, minutes: number) =>
      `Finished ${time}, ${minutes} min`,
    path: {
      guardian: "Guardian of a minor says it back",
      legal_rep: "Legal representative says it back",
    },
    signInToAct:
      "Sign in as the surgeon to re-check points, answer questions and close the conversation.",
    signIn: "Staff sign in",
    toDiscussFirst: "To discuss first",
    allTalkedThrough: "All talked through",
    notReached: "Not reached yet",
    inProgress: "In progress",
    status: {
      covered: { hi: "बात हो गई", te: "మాట్లాడాం", en: "Covered" },
      to_discuss: { hi: "चर्चा करें", te: "చర్చించాలి", en: "To discuss" },
      said_back: {
        hi: "आपसे बात के बाद",
        te: "మీతో మాట్లాడిన తర్వాత",
        en: "Covered after your talk",
      },
      discussed: {
        hi: "आमने-सामने बात हुई",
        te: "ముఖాముఖి మాట్లాడారు",
        en: "Discussed in person",
      },
      saying: { hi: "बता रहे हैं", te: "చెబుతున్నారు", en: "Saying it back" },
    },
    firstTry: (time: string) =>
      `Said back after the first explanation, at ${time}:`,
    secondTry: (time: string) =>
      `Needed a second explanation. Then said back, at ${time}:`,
    afterTalk: (time: string) => `Said back after your talk, ${time}:`,
    yourNote: (time: string, by: string, name: string) =>
      `Note by ${by}, ${time}: talked through in person. ${name} did not say it back.`,
    tapped: "Tapped on the screen, not said. Still to discuss.",
    englishKeyless: "English not available without a key.",
    englishMissing: "English not available.",
    machineEnglish: "Machine translation. The patient's own words are above.",
    aiHint: "AI heard this in other words:",
    play: { hi: "सुनें", te: "వినండి", en: "Play" },
    stop: { hi: "रोकें", te: "ఆపండి", en: "Stop" },
    playAll: {
      hi: "पूरी बातचीत सुनें",
      te: "మొత్తం సంభాషణ వినండి",
      en: "Play all",
    },
    recheck: "Re-check in person",
    recheckLead: (name: string) =>
      `Explain it in person. Then tap Record and let ${name} say it back in their own words.`,
    recheckLeadKeyless: (name: string) =>
      `Explain it in person. Then type what ${name} says back. Listening needs a key, so the keyword check is used.`,
    speakingInFront: "Speaking in front of you",
    record: { hi: "रिकॉर्ड करें", te: "రికార్డ్ చేయండి", en: "Record" },
    recording: {
      hi: "रिकॉर्ड हो रहा है",
      te: "రికార్డ్ అవుతోంది",
      en: "Recording",
    },
    done: { hi: "बस, हो गया", te: "అయిపోయింది", en: "Done" },
    discussedButton: {
      hi: "आमने-सामने बात हुई",
      te: "ముఖాముఖి మాట్లాడారు",
      en: "Discussed in person",
    },
    askAgain: { hi: "फिर से पूछें", te: "మళ్ళీ అడగండి", en: "Ask again" },
    cancel: "Cancel",
    checking: "Checking the words...",
    typeLabel: (name: string) => `What ${name} says back`,
    recheckNote:
      "Tap Done to save the words. If the check hears the point, it shows as Covered after your talk. Discussed in person saves your note. It does not count as Covered.",
    notHeardPoint: (name: string) =>
      `The check did not hear this point in the words of ${name}. The words are kept in the record. Ask again, or mark it Discussed in person.`,
    unheard: "No words heard. Ask again.",
    micBlocked: "The microphone did not open. Type the words instead.",
    keylessToday: "Listening is off for today. Type the words instead.",
    noTurns: "This conversation has used all its listening turns.",
    saveError: "Could not save. Check the connection, then try again.",
    questions: {
      hi: "मरीज़ के सवाल",
      te: "రోగి ప్రశ్నలు",
      en: "Questions for you",
    },
    noQuestions: "No questions asked.",
    notAnswered: (time: string) =>
      `Saathi did not answer it. Asked at ${time}.`,
    answeredButton: "Answered in person",
    answeredBy: (by: string, time: string) =>
      `Answered in person by ${by}, ${time}.`,
    transcript: { hi: "बातचीत", te: "సంభాషణ", en: "Transcript" },
    withSaathi: { hi: "साथी के साथ", te: "సాథీతో", en: "With Saathi" },
    inPerson: { hi: "आमने-सामने", te: "ముఖాముఖి", en: "In person" },
    saathi: { hi: "साथी", te: "సాథీ", en: "Saathi" },
    takenBack: "Tapped Not what I said. Not counted.",
    assisted: (name: string) => `Assisted by ${name}`,
    discussedLine: {
      hi: "आमने-सामने बात हुई",
      te: "ముఖాముఖి మాట్లాడారు",
      en: "discussed in person",
    },
    answeredLine: "Answered in person:",
    noTranscript: "Nothing said yet.",
    closeTitle: {
      hi: "बातचीत पूरी करें",
      te: "సంభాషణ ముగించండి",
      en: "Close the conversation",
    },
    bothSign: "Both sign below",
    statement: {
      hi: "यह ऑपरेशन और इसके रिस्क मुझे समझा दिए गए हैं, और मैं इसके लिए सहमत हूँ।",
      te: "ఈ ఆపరేషన్, దాని రిస్క్‌లు నాకు వివరించారు. దీనికి నా సమ్మతి ఉంది.",
      en: "This operation and its risks were explained to me, and I agree to it.",
    },
    statementTalk: {
      hi: "यह बातचीत हुई और ऊपर का सार सही है।",
      te: "ఈ సంభాషణ జరిగింది, పైన ఉన్న సారాంశం సరైనది.",
      en: "This conversation took place and the summary above is right.",
    },
    signOrder: (patient: string, surgeon: string) =>
      `${patient} signs first, then ${surgeon}.`,
    signHere: {
      hi: "यहाँ साइन करें",
      te: "ఇక్కడ సంతకం చేయండి",
      en: "Sign here",
    },
    padLabel: (name: string) => `Signature of ${name}`,
    clear: { hi: "फिर से", te: "మళ్ళీ", en: "Clear" },
    signedAt: (time: string) => `Signed ${time}`,
    waitingFor: (name: string) => `Waiting for ${name}`,
    closeButton: {
      hi: "बातचीत पूरी करें",
      te: "సంభాషణ ముగించండి",
      en: "Close conversation",
    },
    closing: "Closing...",
    formSeparately:
      "Both signatures make this the patient's consent, kept with the recording.",
    openFirst: "Go over every open point and question before closing.",
    bothSignFirst: "Both sign to close.",
    patientCodeLead: {
      hi: "साइन करने से पहले, काउंसलर का दिया 6 अंकों का कोड लिखिए।",
      te: "సంతకం చేసే ముందు, కౌన్సెలర్ ఇచ్చిన 6 అంకెల కోడ్ రాయండి.",
      en: "Before you sign, type the 6-digit code your counselor gave you.",
    },
    patientCodeUnlock: { hi: "खोलें", te: "తెరవండి", en: "Unlock" },
    patientCodeOk: (name: string) => `Code matched. ${name} can sign now.`,
    demoCode: (code: string) => `Demo code: ${code}`,
    codeFirst: "The patient types their code to unlock their pad.",
    identityCheck:
      "The spoken identity code did not match. I checked the patient's identity in person.",
    identityFirst: "Tick the identity check before closing.",
    closedTitle: {
      hi: "बातचीत पूरी हुई",
      te: "సంభాషణ ముగిసింది",
      en: "Conversation closed",
    },
    readOnly: "Read only",
    closedBy: (name: string, time: string) =>
      `Closed by ${name}, ${time}. Saved to the record. It can no longer be changed.`,
    downloadPdf: {
      hi: "PDF डाउनलोड करें",
      te: "PDF డౌన్‌లోడ్",
      en: "Download PDF",
    },
    print: { hi: "प्रिंट करें", te: "ప్రింట్", en: "Print" },
    verify: "Verify the record",
    notConsent:
      "Saathi explains the lines the surgeon's team reviewed and records the patient saying them back; then the surgeon takes consent in person, and the patient and surgeon both sign.",
    home: "Home",
    homeTitle: "Your patients",
    homeLead: "Open a conversation to review it and sign the consent.",
    homeLoading: "Loading your patients...",
    homeEmpty: "No conversations yet. The counselor creates them.",
    homeLoadError: "Could not load the conversations. Reload to try again.",
    homeStatus: {
      not_started: "Not started",
      in_progress: "In progress",
      ready: "Ready for you",
      closed: "Closed",
      declined: "Declined recorded e-consent",
    },
    open: "Open",
    heldTitle: "Lines waiting for you",
    heldCount: (count: number) => `${count} ${count === 1 ? "line" : "lines"}`,
    heldLead:
      "A counselor sent you these script lines. Keep the words or edit the line to send it back. The counselor makes the version live once no line is blocked.",
    heldSent: (name: string, at: string) => `Sent by ${name}, ${at}`,
    heldOpen: (operation: string, language: string, line: string) =>
      `${operation}, ${language}, ${line}`,
    heldShowAll: (count: number) => `Show all ${count}`,
    heldShowFewer: "Show fewer",
    heldLoadError:
      "Could not load the lines waiting for you. Reload to try again.",
    tappedEarlier: "Tapped on the screen earlier, not said.",
    tappedLine: (count: number) =>
      count === 0
        ? "Tapped no points on the screen. Nothing said."
        : "Tapped these points on the screen, not said:",
    identityLine: (code: string, matched: boolean) =>
      matched
        ? `Identity: read out the code ${code} on the screen. It matched.`
        : `Identity: the code on the screen was ${code}. What was heard did not match it.`,
    identityChip: (matched: boolean) =>
      matched ? "Identity code matched" : "Identity code did not match",
    stoppedLine: (time: string) =>
      `Recording stopped at ${time}. Answers after this are text only.`,
    stoppedChip: (time: string) => `Recording stopped ${time}`,
    declinedLine: (time: string) =>
      `The patient stopped the recorded consent at ${time}. Take consent in person.`,
    declinedChip: (time: string) => `Declined recorded e-consent ${time}`,
    assistedStart: (name: string) =>
      `Started on the counselor's device with ${name}`,
    help: [
      "Open a conversation that is ready. Go over each To discuss point with the patient in person.",
      "Only the patient's own words make a point Covered: their answers to Saathi, or what they say back to you after your talk.",
      "When everything is gone over, the patient signs, then you sign and close. A closed record cannot change.",
      "Lines waiting for you are script lines a counselor sent you. Open one, then keep the words or edit the line.",
      "Use demo data only. Saathi explains the lines the surgeon's team reviewed and records the patient saying them back; then the surgeon takes consent in person, and the patient and surgeon both sign.",
    ],
  },
  counselor: {
    context: "Counselor desk",
    task: "New before-surgery conversation",
    deskTitle: "Conversations",
    deskTitleHi: "बातचीत",
    deskEmpty: "No conversations yet. Make the first one.",
    columns: {
      patient: "Patient",
      procedure: "Operation",
      surgeryDate: "Surgery date",
      status: "Status",
    },
    open: "Open",
    statuses: {
      not_started: "Not started",
      in_progress: "In progress",
      ready: "Ready for surgeon",
      closed: "Closed",
      locked: "Locked",
      declined: "Declined recorded e-consent",
    },
    loading: "Loading the conversations...",
    loadError: "Could not load the conversations. Reload to try again.",
    title: "New conversation",
    titleHi: "नई बातचीत",
    nameLabel: "Patient name · मरीज़ का नाम",
    nameDefault: "Ramesh Kumar",
    nameHelp: "Demo data only. Do not type a real patient's name.",
    phoneLabel: "Phone · फ़ोन",
    phoneHelp: "10 digits. The patient link goes to this number on WhatsApp.",
    ageLabel: "Age · उम्र",
    sexLabel: "Sex",
    sexes: { female: "Female", male: "Male", other: "Other" },
    mrnLabel: "MRN",
    mrnHelp: "Hospital record number, if there is one.",
    dateLabel: "Surgery date",
    dateHelp: "The patient link works until the end of this day.",
    surgeonLabel: "Surgeon",
    surgeonFromOperation: "The operation sets the surgeon.",
    languageLabel: "Language · भाषा",
    languageHelp:
      "Saathi speaks and listens in this language. The patient can change it on the first screen.",
    procedureLabel: "Operation · ऑपरेशन",
    procedureMissing: "This operation is not ready in this language yet.",
    whoLabel: "Who says it back",
    whoOptions: {
      self: "The patient, for themselves",
      guardian: "A guardian, for a patient under 18",
      legal_rep: "A legal representative, for an adult who cannot decide",
    },
    whoNote:
      "An adult who can decide always says it back for themselves. Family can listen in.",
    minorNote: "A patient under 18 needs a guardian. Pick the guardian path.",
    reasonLabel: "Reason",
    reasonDefault: "The patient is under 18.",
    reasonHelp: "Kept in the record the surgeon reads.",
    guardianNameLabel: "Their name",
    relationLabel: "Relation to the patient",
    create: "Create the link",
    creating: "Creating the link...",
    createError:
      "Could not create the link. Check that the server is running, then try again.",
    howTitle: "How it works",
    howTitleHi: "यह कैसे चलता है",
    howSteps: [
      "You read the code to the patient and send the link on WhatsApp.",
      "Saathi, the hospital's AI voice, explains the operation in short parts. The patient says each part back in their own words.",
      "The surgeon goes over what was missed, then the patient and surgeon sign the consent.",
    ],
    sessionLabel: "Session",
    surgeryOn: (date: string) => `Surgery ${date}`,
    codeTitle: "Code for the patient",
    readThis: "Read this to the patient. Do not send it on WhatsApp.",
    codeHidden:
      "The code shows only when it is made. Make a new one to read it out again.",
    codeEntered: (time: string) => `The patient entered the code, ${time}.`,
    newCode: "Make a new code",
    makingCode: "Making a code...",
    codeError: "Could not make a code. Try again.",
    lockedTitle: "Locked after 5 codes that did not match",
    lockedNote: "The patient link stays closed until you make a new code.",
    unlock: "Unlock and make a new code",
    patientLink: "Patient link · मरीज़ का लिंक",
    patientLinkNote: (name: string, until: string) =>
      `For ${name}'s phone. It works until ${until}.`,
    surgeonLink: "Surgeon view · सर्जन का पेज",
    surgeonLinkNote:
      "Open this to review the talk. It shows what to go over before the patient and surgeon sign.",
    copyLink: "Copy",
    copied: "Copied",
    copyPatient: "Copy patient link",
    copySurgeon: "Copy surgeon view link",
    openShort: "Open",
    openPatient: "Open patient link",
    openSurgeon: "Open surgeon view",
    sendWhatsApp: "Send on WhatsApp",
    assist: "Start on this device (assisted)",
    assistShort: "Start here (assisted)",
    assistTitle: "Who is helping?",
    assistLead:
      "The patient answers on this device. Every answer is marked as assisted, with this name.",
    helperLabel: "Helper's name",
    assistGo: "Open the patient screen",
    cancel: "Cancel",
    assistOpened:
      "The patient screen opened in a new tab. This page stays here.",
    assistError: "Could not start. Try again.",
    progressTitle: "Progress",
    partStates: {
      not_reached: "Not reached",
      in_progress: "In progress",
      done: "Gone over",
    },
    whoTitle: "Who says it back",
    pathLine: (who: string, relation: string) => `${who}, ${relation}`,
    recordingStopped:
      "The patient stopped the recording. Answers after that are kept as text only.",
    declined:
      "The patient stopped the recorded consent. The surgeon takes consent in person.",
    assistedBy: (name: string) =>
      `Started on the counselor's device with ${name}.`,
    closedNote: (by: string, time: string) => `Closed by ${by}, ${time}.`,
    sendConfirmation: "Send confirmation on WhatsApp",
    loadSessionError: "Could not load this conversation. Reload to try again.",
    noSession: "No such conversation.",
    back: "All conversations",
    linkMessage: (p: {
      name: string;
      hospital: string;
      link: string;
    }): Record<"hi" | "te" | "en", string> => ({
      hi: `नमस्ते ${p.name} जी। ${p.hospital} से आपके ऑपरेशन से पहले की बातचीत का लिंक: ${p.link} आपके काउंसलर आपको 6 अंकों का कोड बताएँगे। डॉक्टर से बात करने से पहले साथी आपको आपका ऑपरेशन समझने में मदद करता है। आप उसे अपने शब्दों में बताते हैं, और यह रिकॉर्ड होता है। फिर आपके डॉक्टर आपसे इस पर बात करते हैं और आपकी सहमति लेते हैं। अगर आप सहमत हैं, तो आप और आपके डॉक्टर साइन करते हैं।`,
      te: `నమస్తే ${p.name} గారు. ${p.hospital} నుండి మీ ఆపరేషన్‌కు ముందు సంభాషణ లింక్: ${p.link} మీ కౌన్సెలర్ మీకు 6 అంకెల కోడ్ చెబుతారు. మీ డాక్టర్‌తో మాట్లాడే ముందు, సాథీ మీ ఆపరేషన్ అర్థం చేసుకోవడానికి సహాయం చేస్తుంది. మీరు మీ మాటల్లో చెప్పింది రికార్డ్ అవుతుంది. తర్వాత మీ డాక్టర్ మీతో దీని గురించి మాట్లాడి, మీ సమ్మతి తీసుకుంటారు. మీకు సమ్మతమైతే, మీరు, మీ డాక్టర్ సంతకం చేస్తారు.`,
      en: `Namaste ${p.name} ji. Your before-surgery conversation from ${p.hospital}: ${p.link} Your counselor will read you a 6-digit code. Saathi helps you understand your operation before you talk to your doctor. You say it back in your own words, and it is recorded. Then your doctor goes over it with you and takes your consent. If you agree, you and your doctor sign.`,
    }),
    confirmationMessage: (p: {
      name: string;
      hospital: string;
      surgeon: string;
      time: string;
      id: string;
      link: string;
    }): Record<"hi" | "te" | "en", string> => ({
      hi: `नमस्ते ${p.name} जी। ${p.hospital} में ${p.surgeon} के साथ आपकी सहमति पर साइन हो गए हैं (${p.time})। रिकॉर्ड ${p.id}। आपने किन बातों पर बात की, यहाँ देखें: ${p.link}`,
      te: `నమస్తే ${p.name} గారు. ${p.hospital}లో ${p.surgeon}తో మీ సమ్మతిపై సంతకాలు అయ్యాయి (${p.time}). రికార్డ్ ${p.id}. మీరు ఏ విషయాలు మాట్లాడారో ఇక్కడ చూడండి: ${p.link}`,
      en: `Namaste ${p.name} ji. You and ${p.surgeon} signed your consent at ${p.hospital} (${p.time}). Record ${p.id}. See what you talked about: ${p.link}`,
    }),
    help: [
      "Fill in the form, then read the 6-digit code to the patient and send the link on WhatsApp.",
      "A patient who cannot use the phone can start on this device with you. Their answers are marked as assisted.",
      "Five codes that do not match lock the link. Open the conversation and make a new code.",
      "Use demo data only. Saathi explains the lines the surgeon's team reviewed and records the patient saying them back; then the surgeon takes consent in person, and the patient and surgeon both sign.",
    ],
    operations: "Operations",
  },
  staff: {
    context: "Staff",
    signInTask: "Staff sign in",
    signInTitle: "Staff sign in",
    signInLead: "Pick your name, then enter your PIN.",
    backHome: "Back to home",
    signedInAs: (chip: string) => `You are signed in as ${chip}.`,
    whoLabel: "Who is signing in",
    departmentLabel: "Department",
    allDepartments: "All",
    pinLabel: "PIN",
    pinHelp: "4 to 8 digits.",
    signIn: "Sign in",
    signingIn: "Signing in...",
    signOut: "Sign out",
    demoNote: (pin: string) => `Demo staff. PIN ${pin}.`,
    triesLeft: (left: number) =>
      `${left} ${left === 1 ? "try" : "tries"} left.`,
    loading: "Loading the staff list...",
    loadError: "Could not load the staff list. Reload to try again.",
    signInError:
      "Could not sign in. Check that the server is running, then try again.",
    checking: "Checking your sign-in...",
    checkError: "Could not check your sign-in. Reload to try again.",
    otherRole: (role: string, chip: string) =>
      `This screen is for the ${role}. You are signed in as ${chip}.`,
    notBuilt: "This screen is not built yet.",
    refreshError: "Could not check for changes. This shows what loaded last.",
    home: "Staff home",
    help: [
      "Sign out when you leave this device.",
      "Use demo data only. Saathi explains the lines the surgeon's team reviewed and records the patient saying them back; then the surgeon takes consent in person, and the patient and surgeon both sign.",
    ],
  },
  record: {
    verifyContext: "Verify the record",
    verifyTitle: "Verify the record",
    printTitle: "Conversation record",
    loading: "Checking every step...",
    loadError: "Could not check the record. Reload to try again.",
    verifyLead: (name: string, id: string) =>
      `${name} · ${id}. Every saved step is hashed and linked to the step before it. This page recomputes each hash now.`,
    allUnchanged: "Every step is unchanged since it was saved.",
    someChanged: (step: string, time: string) =>
      `Changed after saving: ${step}, ${time}.`,
    unchanged: "Unchanged",
    changed: "Changed after saving",
    honest:
      "Verify finds edits made outside the app. The storage is not tamper-proof.",
    stepsTitle: "Every step, in order",
    filesTitle: "Clips and signatures",
    noFiles: "No clips or signatures saved.",
    files: {
      patient: "Patient answer clip",
      identity: "Identity clip",
      recheck: "In-person clip",
      surgeon: "Surgeon signature",
    } as Record<string, string>,
    patientSignature: "Patient signature",
    finalHash: "Final chain hash",
    simulate: "Simulate tamper",
    simulateNote:
      "Demo session only. Changes one stored letter in a saved answer, the way an edit outside the app would.",
    undo: "Undo the tamper",
    actionError: "Could not do that. Reload to try again.",
    backToRecord: "Back to the record",
    exportJson: "Download the record as JSON",
    steps: {
      "session.created": "Conversation created",
      "session.started": "Patient started",
      "recording.chosen": "Patient said yes to recording",
      "answer.saved": "Answer saved",
      "answer.taken_back": "Answer taken back (Not what I said)",
      "otp.verified": "Code entered",
      "otp.locked": "Link locked after too many codes",
      "otp.reset": "New code made",
      "identity.checked": "Identity check",
      "recording.stopped": "Recording stopped",
      "points.tapped": "Points tapped",
      "assist.started": "Assisted start",
      "recheck.saved": "In-person re-check",
      "question.answered": "Question answered in person",
      "signature.saved": "Signature saved",
      "session.closed": "Conversation closed",
      "question.saved": "Question saved",
      "real_check.on": "Real check turned on",
      "patient.code_entered": "Patient's code entered at signing",
      "identity.confirmed": "Surgeon checked identity in person",
      "econsent.declined": "Patient stopped the recorded consent",
    } as Record<string, string>,
    printNow: "Print or save as PDF",
    pdfHint: "In the print window, choose Save as PDF.",
    unsigned:
      "Unsigned draft. Not a consent until the patient and surgeon both sign.",
    openState: "Open. Not closed yet.",
    closedState: (name: string, time: string) => `Closed by ${name}, ${time}.`,
    sessionLine: (id: string) => `Record ${id}`,
    partsTitle: "What was covered",
    questionsTitle: "Questions",
    transcriptTitle: "Transcript",
    signaturesTitle: "Signatures",
    eventsTitle: "Every step with its hash",
  },
  procedures: {
    context: "Counselor desk · Operations",
    listTitle: "Operations",
    listTitleHi: "ऑपरेशन",
    add: "Add an operation",
    loading: "Loading the operations...",
    loadError: "Could not load the operations. Reload to try again.",
    master: (version: number) => `English master v${version}`,
    open: "Open",
    review: "Review",
    tryAgain: "Try again",
    live: (version: number) => `Live v${version}`,
    needsReview: (version: number) =>
      version === 1 ? "Needs review" : `v${version} needs review`,
    generating: "Generating",
    generatingNow: "Making the script now",
    howTitle: "How a script goes live",
    howTitleHi: "स्क्रिप्ट कैसे लाइव होती है",
    howSteps: [
      "Upload the hospital's English consent sheet. It becomes the master, locked as v1.",
      "See the cost, then Generate. Saathi's lines and voice clips are made in each language.",
      "Check each language line by line, for meaning, and approve it with your name.",
      "Patients hear only approved versions. A new consent sheet is checked and approved again.",
    ],
    newTitle: "Add an operation",
    newTitleHi: "नया ऑपरेशन",
    nameLabel: "Operation name",
    nameHelp: "As it appears on the consent sheet.",
    doctorLabel: "Doctor",
    doctorPick: "Pick the doctor",
    doctorHelp:
      "Lines you send to the doctor go to this doctor. The doctor cannot be changed later.",
    needDoctor: "Pick the operation's doctor.",
    sheetLabel: "Consent sheet (English)",
    choose: "Choose a file",
    chooseHelp: "PDF, .docx or .txt, up to 5 MB.",
    example: "Download the example sheet (hernia)",
    reading: "Reading the sheet...",
    replace: "Replace",
    pages: (pages: number) => `${pages} ${pages === 1 ? "page" : "pages"}`,
    words: (words: number) => `${words.toLocaleString("en-US")} words`,
    justNow: "uploaded just now",
    sameFile: (version: number) => `same file as version ${version}`,
    sheetNote:
      "This sheet becomes the English master. Saathi only says what is in it.",
    languagesLabel: "Languages for patients",
    languagesHelp: "From your hospital settings.",
    voicesLabel: "Saathi's voices",
    voicesHelp: "The patient picks one on the first screen.",
    voiceNames: { ishita: "Ishita (female)", ashutosh: "Ashutosh (male)" },
    generate: (rupees: number) => `Generate · ₹${rupees}`,
    starting: "Starting...",
    generateNote:
      "Takes about 5 minutes. You can leave this page. The operation shows “Needs review” when it is ready.",
    keyNotSet:
      "Key not set. Generate needs a Sarvam key on the server. The hernia example shows the review without one.",
    overCap: (cap: number) =>
      `Over the ₹${cap} cap for one run. Pick fewer languages or voices.`,
    needName: "Type the operation name.",
    useVersion: (version: number) => `Use version ${version} · ₹0`,
    useNote: "Nothing is made again and nothing is charged.",
    costTitle: "Cost to generate",
    costTitleHi: "खर्च",
    scriptRow: (languages: string) => `Saathi's script in ${languages}`,
    checkRow: "Meaning check (back to English)",
    clipsRow: "Voice clips",
    characters: (chars: number) =>
      `${chars.toLocaleString("en-US")} characters`,
    clipsDetail: (voices: number, languages: number, chars: number) =>
      `${voices} ${voices === 1 ? "voice" : "voices"} × ${languages} ${languages === 1 ? "language" : "languages"} · ${chars.toLocaleString("en-US")} characters`,
    englishOnly: "English master only, no translation",
    total: "Total",
    gst: "incl. 18% GST",
    costNote:
      "You pay only for lines that change. Uploading the same sheet again costs ₹0.",
    capNote: (cap: number) =>
      `An estimate before anything is spent. The run stops before it goes over the ₹${cap} cap.`,
    waitSheet: "Upload the sheet to see the cost.",
    alreadyScript: (version: number) => `Already made for version ${version}`,
    alreadyCheck: "Already checked",
    alreadyClips: "Clips already made",
    sameTotal: (version: number) => `Nothing changed since version ${version}`,
    alreadyNote: (name: string, version: number) =>
      `Already generated. This sheet matches ${name} version ${version}, so nothing is charged.`,
    reviewTitle: (language: string) => `Review ${language}`,
    versionTitle: (language: string, version: number) =>
      `${language} version ${version}`,
    fromMaster: (language: string, version: number, master: number) =>
      `${language} v${version} from English master v${master}`,
    aiDraft: "AI wrote this draft",
    aiDraftApproved: "AI draft, approved by a counselor",
    handDraft: "Written by hand, needs hospital review",
    masterColumn: "English master",
    generatedColumn: (language: string) => `${language} · generated`,
    backColumn: "Back to English · check",
    listen: "Listen",
    noClip: "No clip yet",
    match: "Meaning matches",
    edited: "edited",
    changed: "Blocked: meaning changed",
    toCheck: "To check",
    withDoctor: "With the doctor",
    withDoctorCount: (language: string, lines: number) =>
      `${language} · ${lines} with the doctor`,
    editLine: "Edit line",
    editLabel: (language: string) => `New ${language} words`,
    saveCheck: "Save and check",
    checking: "Checking the meaning...",
    cancel: "Cancel",
    sendDoctor: "Send to doctor",
    doctorWaiting: (surgeons: string[]) =>
      `Sent to ${surgeons.length === 1 ? surgeons[0] : "the surgeon"}. It shows on their home page. This version can go live after they keep the words or edit the line.`,
    takeBack: "Take back",
    sentDone: (line: string) => `${line} is with the doctor now.`,
    takenBackDone: (line: string) =>
      `${line} is back with you. You can edit it now.`,
    keptDone: (line: string) => `You kept the words of ${line}.`,
    keepWords: "Keep these words",
    onlyDoctor: (doctor: string) =>
      `Only ${doctor} can keep or edit these lines.`,
    approve: (language: string, version: number) =>
      `Approve ${language} version ${version}`,
    makingLive: "Making it live...",
    counts: (c: {
      match: number;
      blocked: number;
      check: number;
      doctor: number;
    }) =>
      [
        `${c.match} lines match`,
        c.blocked > 0 && `${c.blocked} blocked`,
        c.check > 0 && `${c.check} to check`,
        c.doctor > 0 && `${c.doctor} with the doctor`,
      ]
        .filter(Boolean)
        .join(" · ") + ".",
    opensWhen: "Approve opens when nothing is blocked or with the doctor.",
    exampleStays:
      "This is the example. It stays in review so everyone can try it.",
    approvedBy: (name: string, at: string) => `Approved by ${name} · ${at}`,
    approvedDetail: (
      from: string,
      file: string,
      lines: number,
      edited: number,
    ) =>
      `${from} (${file}). ${lines} lines checked, ${edited} edited by hand. This version can no longer change.`,
    checkingTitle: "What you are checking",
    checkingTitleHi: "आप क्या जाँचते हैं",
    checkingPoints: (language: string, sample: string) => [
      `Meaning only: the ${language} says what the English master says, no more, no less.`,
      `Medical words may stay English, in ${language} letters (${sample}).`,
      "Anything new, like a number, a risk, a medicine or a promise, cannot be approved here. Send it to the doctor.",
      "Play each line. AI wrote the first draft. You are the human check.",
    ],
    medicalSample: { hi: "बाइल, गॉलब्लैडर", te: "బైల్, గాల్‌బ్లాడర్", en: "bile" },
    versionCard: "Version",
    versionLine: (language: string, version: number, master: number) =>
      `${language} v${version} · from English master v${master}`,
    madeAt: (at: string, byHand: boolean) =>
      `${byHand ? "Written by hand" : "Generated"} ${at} · not approved yet`,
    stillHear: (language: string, live: number, version: number) =>
      `Patients still hear ${language} v${live} until v${version} is approved.`,
    noneYet: (language: string) =>
      `No patient hears ${language} until a version is approved.`,
    liveAt: (at: string) => `Approved ${at} · live for new patients`,
    liveSince: (at: string) => `Live since ${at}`,
    noBack: "Not checked yet",
    liveNote:
      "Each conversation records the version the patient heard. The surgeon sees the same script.",
    retired:
      "A newer version replaced this one. Conversations that used it keep it.",
    languagesNav: "Languages",
    notFound: "This version was not found.",
    allOperations: "All operations",
    saveError:
      "Could not save. Check that the server is running, then try again.",
    desk: "Conversations",
    help: [
      "Upload the hospital's English consent sheet. The cost shows before anything is spent.",
      "Read every line against the master. A line marked changed stays blocked until it is edited or a doctor keeps it.",
      "A line sent to the doctor shows on the surgeon's home page. Take back brings it back to you to edit.",
      "A version goes live for new conversations only. Conversations that started keep the version they heard.",
      "Use demo data only. Saathi explains the lines the surgeon's team reviewed and records the patient saying them back; then the surgeon takes consent in person, and the patient and surgeon both sign.",
    ],
  },
  tour: {
    title: "The 3-step demo",
    steps: ["Hospital", "Patient", "Surgeon"],
    stepLeads: ["Sets it up once", "Talks it through", "Closes it in person"],
    stepLabel: (n: number, name: string) => `Step ${n} · ${name}`,
    starting: "Setting up the demo...",
    error: "Could not start the demo. Reload to try again.",
    beginTitle: "The 3-step demo",
    beginLead:
      "About 5 minutes, with sound. You see the real screens: the hospital, the patient and the surgeon. Ramesh's replies are scripted, so no microphone or key is used.",
    begin: (language: string) => `Play the tour in ${language}`,
    pause: "Pause",
    play: "Play",
    back: "Back",
    skip: "Skip step",
    replay: "Replay",
    language: "Language",
    paused: "Paused",
    timeLeft: (time: string) => `${time} left`,
    scripted: "Scripted demo. Nothing here is real patient data.",
    captions: {
      operations:
        "City Hospital adds each operation once. Gallbladder removal is live. Hernia repair waits for review.",
      review:
        "Each line is turned back into English, so staff check the meaning first.",
      desk: "Sunita, the counselor, makes Ramesh's session.",
      session:
        "Ramesh gets his link on WhatsApp, with a 6-digit code Sunita reads him.",
      start: "Ramesh opens his link. No app, no sign-in.",
      record:
        "Saathi tells Ramesh the talk is recorded for his doctor. He says yes to begin.",
      about:
        "Saathi explains a part, then asks Ramesh to say it back in his own words. His words are checked against the key points.",
      risks:
        "Ramesh leaves out the bigger cut, so Saathi explains only that point again.",
      question:
        "Ramesh asks about his sugar medicine. Saathi saves the question for the surgeon. Saathi never answers a medical question.",
      discuss:
        "After three tries the bigger cut is still missing, so it is left for the surgeon to go over in person.",
      recovery:
        "Speech to text mishears one word, so Ramesh taps Not what I said and says it again.",
      end: "At the end Ramesh sees what was covered, what the surgeon will go over, and his saved question.",
      record3: "Dr. Mehta opens the record: the bigger cut is To discuss.",
      recheck:
        "He explains it in person. Ramesh says it back, and it is saved as covered after the talk.",
      answered: "He answers the sugar medicine question in person.",
      sign: "Ramesh types the code Sunita read him to unlock his pad. Then both sign.",
      closed: "The record is closed. Ramesh gets a WhatsApp confirmation.",
      verify: "Verify recomputes the hash of every saved step: all unchanged.",
      tamper:
        "Simulate tamper changes one byte, and Verify shows which step. Undo puts it back.",
    },
    endTitle: "That is the whole loop.",
    endLead:
      "The hospital sets up a script once. The patient talks it through in their own language. The surgeon goes over what was missed in person, both sign, and anyone can check the record.",
    endSteps: [
      "Operations are translated, checked back in English and reviewed before they go live.",
      "Saathi explains again only the points that the patient missed. Saathi saves every question for the surgeon.",
      "The surgeon re-checks in person, both sign, and Verify shows any change to the record.",
    ],
    endReplay: (language: string) => `Replay the tour in ${language}`,
    endStaff: "Try it yourself as staff",
    endStaffNote:
      "Staff sign in: pick Sunita, the counselor, or Dr. Mehta, the surgeon. The demo PIN is 2026.",
    endHome: "Home",
  },
} as const;
