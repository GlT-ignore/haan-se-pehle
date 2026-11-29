import type { Language, Voice } from "../../shared/schema.ts";
import { copy, pair } from "../copy.ts";
import { Icon } from "./Icon.tsx";
import { chip, focus } from "./styles.ts";

const text = copy.patient;

const cardFrame =
  "group flex flex-1 items-center rounded-2xl border-[1.5px] border-hairline bg-surface has-checked:border-2 has-checked:border-saathi has-checked:bg-saathi-tint has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-saathi";
const row = "flex flex-col gap-2 lg:flex-row lg:gap-4";

function Marker() {
  return (
    <span className="grid size-6 shrink-0 place-items-center rounded-full border-2 border-ink-3 group-has-checked:border-saathi">
      <span className="hidden size-3 rounded-full bg-saathi group-has-checked:block" />
    </span>
  );
}

export function LanguageChoice({
  value,
  onChange,
  only,
}: {
  value: Language;
  onChange: (language: Language) => void;
  only?: Language[];
}) {
  return (
    <div className={row}>
      {copy.languages
        .filter((option) => !only || only.includes(option.id))
        .map((option) => (
          <label
            key={option.id}
            className={`${cardFrame} cursor-pointer gap-3 py-4 pr-5 pl-4`}
          >
            <input
              type="radio"
              name="language"
              value={option.id}
              checked={value === option.id}
              onChange={() => onChange(option.id)}
              className="sr-only"
            />
            <Marker />
            <span>
              <span className="block text-xl leading-[30px] font-medium">
                {option.name}
              </span>
              <span className="block text-ink-2">{option.other}</span>
            </span>
          </label>
        ))}
    </div>
  );
}

// Listen sits beside the label, not inside it: a button inside a label is invalid and steals the label's tap target.
export function VoiceChoice({
  language,
  value,
  playing,
  onChange,
  onListen,
}: {
  language: Language;
  value: Voice;
  playing: Voice | undefined;
  onChange: (voice: Voice) => void;
  onListen: (voice: Voice) => void;
}) {
  return (
    <div className={row}>
      {copy.voices.map((option) => {
        const words = playing === option.id ? text.stop : text.listen;
        return (
          <div key={option.id} className={`${cardFrame} gap-3 pr-5`}>
            <label className="flex flex-1 cursor-pointer items-center gap-3 py-4 pl-4">
              <input
                type="radio"
                name="patient-voice"
                value={option.id}
                checked={value === option.id}
                onChange={() => onChange(option.id)}
                className="sr-only"
              />
              <Marker />
              <span>
                <span
                  lang={language}
                  className="block text-xl leading-[30px] font-medium"
                >
                  {option.label[language]}
                </span>
                {language !== "en" && (
                  <span lang="en" className="block text-ink-2">
                    {option.label.en}
                  </span>
                )}
              </span>
            </label>
            <button
              type="button"
              onClick={() => onListen(option.id)}
              className={`${chip} min-h-11 shrink-0 cursor-pointer pr-4 pl-3 ${focus}`}
            >
              <Icon name={playing === option.id ? "pause" : "play"} />
              <span className="lg:hidden">{words[language]}</span>
              <span className="hidden lg:inline">{pair(words, language)}</span>
              <span className="sr-only">{option.label.en}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
