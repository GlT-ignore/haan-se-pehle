import type { StaffMe } from "../../../shared/schema.ts";
import { CounselorHome } from "./CounselorHome.tsx";
import { SurgeonHome } from "./SurgeonHome.tsx";

export function StaffHome({ me }: { me: StaffMe }) {
  return me.role === "counselor" ? (
    <CounselorHome me={me} />
  ) : (
    <SurgeonHome me={me} />
  );
}
