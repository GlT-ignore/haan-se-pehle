import type { Doctor } from "../../shared/schema.ts";
import { copy } from "../copy.ts";
import { chip, focus } from "./styles.ts";

const text = copy.staff;

export function departmentsOf(doctors: (Doctor | undefined)[]): string[] {
  return [
    ...new Set(
      doctors.flatMap((doctor) =>
        doctor?.department === undefined ? [] : [doctor.department],
      ),
    ),
  ].sort();
}

export function inDepartment(
  doctor: Doctor | undefined,
  department: string | undefined,
): boolean {
  return department === undefined || doctor?.department === department;
}

export function DepartmentChips({
  departments,
  value,
  onChange,
}: {
  departments: string[];
  value: string | undefined;
  onChange: (department: string | undefined) => void;
}) {
  if (departments.length < 2) return null;
  const option = (label: string, department: string | undefined) => {
    const pressed = value === department;
    return (
      <button
        key={label}
        type="button"
        aria-pressed={pressed}
        onClick={() => onChange(department)}
        className={`${chip} cursor-pointer px-4 ${focus} ${pressed ? "border-saathi bg-saathi-tint text-saathi" : "text-ink-2"}`}
      >
        {label}
      </button>
    );
  };
  return (
    <div
      role="group"
      aria-label={text.departmentLabel}
      className="flex flex-wrap gap-2"
    >
      {option(text.allDepartments, undefined)}
      {departments.map((department) => option(department, department))}
    </div>
  );
}
