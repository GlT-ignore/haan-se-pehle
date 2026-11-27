export const copy = {
  productName: "Haan Se Pehle",
  tagline:
    "Saathi explains a planned surgery in Hindi and asks the patient to say it back, so the surgeon knows what to go over before consent.",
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
} as const;
