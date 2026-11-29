import { Placeholder } from "../components/Placeholder.tsx";
import { TopBar } from "../components/TopBar.tsx";
import { copy } from "../copy.ts";

export function Verify() {
  return (
    <Placeholder
      top={<TopBar language="en" context={copy.record.verifyContext} />}
      title={copy.record.verifyTitle}
    />
  );
}
