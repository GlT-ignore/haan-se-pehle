import { Placeholder } from "../components/Placeholder.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { copy } from "../copy.ts";

export function RecordPrint() {
  return (
    <Placeholder
      top={<TopBar language="en" context={copy.record.printTitle} />}
      title={copy.record.printTitle}
    />
  );
}
