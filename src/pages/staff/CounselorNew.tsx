import type { StaffMe } from "../../../shared/schema.ts";
import { NewSession } from "../NewSession.tsx";

export function CounselorNew({ me }: { me: StaffMe }) {
  return <NewSession me={me} />;
}
