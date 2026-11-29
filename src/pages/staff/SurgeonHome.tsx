import type { StaffMe } from "../../../shared/schema.ts";
import { Placeholder } from "../../components/Placeholder.tsx";
import { StaffTopBar } from "../../components/RequireStaff.tsx";
import { copy } from "../../copy.ts";

export function SurgeonHome({ me }: { me: StaffMe }) {
  return (
    <Placeholder
      top={<StaffTopBar me={me} context={copy.surgeon.context} />}
      title={copy.staff.home}
    />
  );
}
