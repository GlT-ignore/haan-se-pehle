import type { Language } from "../../shared/schema.ts";
import type { Tri } from "../copy.ts";

// pair() as one label that may break only between the two languages, never inside one ("Stop / recording").
export function PairText({
  text,
  language,
}: {
  text: Tri;
  language: Language;
}) {
  if (language === "en") return <span>{text.en}</span>;
  return (
    <span>
      <span className="whitespace-nowrap">{text[language]} ·</span>{" "}
      <span className="whitespace-nowrap">{text.en}</span>
    </span>
  );
}
