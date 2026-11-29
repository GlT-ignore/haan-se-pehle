import demoScript from "../../content/demo-ramesh.json";
import gallbladder from "../../content/gallbladder.json";
import { copy } from "../copy.ts";
import { SpeakerCard, SpeakerState, SpokenLine } from "./Saathi.tsx";
import { TopicCard, TopicState } from "./Topics.tsx";

// The landing page visual is the real patient screen's speaker card and topic list, filled with the tour's own data:
// Ramesh's first say-back of the main risks, which leaves out the bigger cut.
const risks = gallbladder.parts.find((part) => part.id === "risks");
const said = demoScript.replies.hi.parts.risks[0];
const VISUAL_TOPICS = (risks?.points ?? []).map((point) => ({
  id: point.id,
  label: point.label,
  art: undefined,
  state: point.id === "open_cut" ? TopicState.discuss : TopicState.covered,
}));

// Decorative: the same words are in the hero and the role cards, so a screen reader skips it.
export function LandingVisual() {
  return (
    <figure aria-hidden="true" className="flex flex-col gap-3">
      <div className="pointer-events-none flex flex-col gap-4 rounded-[36px] bg-bezel p-3 lg:p-4">
        <SpeakerCard
          language="hi"
          voice="ishita"
          state={SpeakerState.listening}
          patientName="Ramesh"
        >
          <SpokenLine
            language="hi"
            voice="ishita"
            line={copy.patient.speakNow}
            words={said?.said}
            gloss={said?.en}
            state={SpeakerState.listening}
            art={undefined}
          />
        </SpeakerCard>
        {risks && (
          <TopicCard
            title={risks.title}
            language="hi"
            voice="ishita"
            topics={VISUAL_TOPICS}
          />
        )}
      </div>
      <figcaption className="px-2 text-ink-3">
        {copy.landing.visualNote}
      </figcaption>
    </figure>
  );
}
