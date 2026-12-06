import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type {
  Doctor,
  LiveProcedure,
  Operation,
  StaffMe,
  StaffPeople,
} from "../shared/schema.ts";
import {
  DepartmentChips,
  departmentsOf,
  inDepartment,
} from "../src/components/DepartmentChips.tsx";
import { copy } from "../src/copy.ts";
import { CounselorNew } from "../src/pages/staff/CounselorNew.tsx";
import { DoctorSelect } from "../src/pages/staff/ProceduresNew.tsx";
import { ProceduresList } from "../src/pages/staff/ProceduresList.tsx";
import { groupByDepartment } from "../src/pages/staff/SignIn.tsx";

const mehta: Doctor = {
  id: 2,
  name: "Dr. Mehta",
  department: "General surgery",
};
const iyer: Doctor = { id: 3, name: "Dr. Iyer", department: "Cardiac" };
const khan: Doctor = { id: 5, name: "Dr. Khan", department: "Orthopedics" };

const sunita: StaffMe = {
  id: 1,
  name: "Sunita R.",
  role: "counselor",
  title: "Counselor",
  chip: "Sunita · Counselor",
  hospital: "City Hospital",
};

const inRouter = (element: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, element));

const live = (
  slug: string,
  nameEn: string,
  doctor?: Doctor,
): LiveProcedure => ({
  versionId: slug.length,
  slug,
  nameEn,
  language: "hi",
  version: 1,
  title: { hi: nameEn, te: nameEn, en: nameEn },
  doctor,
});

const operation = (id: number, nameEn: string, doctor?: Doctor): Operation => ({
  id,
  nameEn,
  masterVersion: 1,
  masterAt: "2026-12-06T00:00:00.000Z",
  languages: [],
  doctor,
});

describe("departments", () => {
  it("lists each department once, in alphabetical order, skipping rows with none", () => {
    expect(departmentsOf([khan, mehta, undefined, iyer, mehta])).toEqual([
      "Cardiac",
      "General surgery",
      "Orthopedics",
    ]);
  });

  it("keeps every row for All and only matching rows for a department", () => {
    expect(inDepartment(iyer, undefined)).toBe(true);
    expect(inDepartment(undefined, undefined)).toBe(true);
    expect(inDepartment(iyer, "Cardiac")).toBe(true);
    expect(inDepartment(mehta, "Cardiac")).toBe(false);
    expect(inDepartment(undefined, "Cardiac")).toBe(false);
  });

  it("marks the chosen chip pressed and shows nothing for one department", () => {
    const render = (departments: string[], value?: string) =>
      renderToStaticMarkup(
        createElement(DepartmentChips, {
          departments,
          value,
          onChange: () => {},
        }),
      );
    const html = render(["Cardiac", "Orthopedics"], "Cardiac");
    expect(html).toContain(`aria-label="${copy.staff.departmentLabel}"`);
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html).toMatch(
      new RegExp(`aria-pressed="false"[^>]*>${copy.staff.allDepartments}<`),
    );
    expect(html).toMatch(/aria-pressed="true"[^>]*>Cardiac</);
    expect(render(["Cardiac"])).toBe("");
  });
});

describe("sign-in by department", () => {
  it("puts people with no department first, then one group per department in staff order", () => {
    const people: StaffPeople["people"] = [
      { ...mehta, role: "surgeon", title: "Surgeon" },
      { ...iyer, role: "surgeon", title: "Surgeon" },
      {
        id: 1,
        name: "Sunita R.",
        role: "counselor",
        title: "Counselor",
      },
      {
        id: 6,
        name: "Dr. Shah",
        role: "surgeon",
        title: "Surgeon",
        department: "Cardiac",
      },
    ];
    expect(
      groupByDepartment(people).map((group) => ({
        department: group.department,
        names: group.people.map((p) => p.name),
      })),
    ).toEqual([
      { department: undefined, names: ["Sunita R."] },
      { department: "General surgery", names: ["Dr. Mehta"] },
      { department: "Cardiac", names: ["Dr. Iyer", "Dr. Shah"] },
    ]);
  });
});

describe("new conversation doctor", () => {
  const form = (procedures: LiveProcedure[]) =>
    inRouter(
      createElement(CounselorNew, {
        me: sunita,
        tour: {
          surgeons: [mehta, iyer],
          procedures,
          create: async () => {},
        },
      }),
    );

  it("shows the operation's doctor read-only, after the operation", () => {
    const html = form([live("gallbladder", "Gallbladder removal", mehta)]);
    expect(html).not.toContain('<select id="surgeon"');
    expect(html).toMatch(
      /<output[^>]*id="surgeon"[^>]*>Dr\. Mehta · General surgery<\/output>/,
    );
    expect(html).toContain(copy.counselor.surgeonFromOperation);
    expect(html.indexOf('id="procedure"')).toBeLessThan(
      html.indexOf('id="surgeon"'),
    );
  });

  it("keeps the surgeon list for an operation that has no doctor", () => {
    const html = form([live("gallbladder", "Gallbladder removal")]);
    expect(html).toContain('<select id="surgeon"');
    expect(html).not.toContain(copy.counselor.surgeonFromOperation);
  });
});

describe("new operation doctor", () => {
  it("offers every surgeon with their department and starts with none picked", () => {
    const html = renderToStaticMarkup(
      createElement(DoctorSelect, {
        id: "doctor",
        surgeons: [mehta, iyer],
        value: undefined,
        disabled: false,
        onChange: () => {},
      }),
    );
    expect(html).toContain(copy.procedures.doctorLabel);
    expect(html).toMatch(
      new RegExp(
        `<option value="" selected="">${copy.procedures.doctorPick}</option>`,
      ),
    );
    expect(html).toContain(
      '<option value="2">Dr. Mehta · General surgery</option>',
    );
    expect(html).toContain('<option value="3">Dr. Iyer · Cardiac</option>');
  });
});

describe("operations by department", () => {
  const list = (operations: Operation[]) =>
    inRouter(createElement(ProceduresList, { me: sunita, given: operations }));

  it("shows department chips once two departments have operations, with every operation listed", () => {
    const html = list([
      operation(1, "Gallbladder removal", mehta),
      operation(2, "Knee replacement", khan),
    ]);
    expect(html).toContain(`aria-label="${copy.staff.departmentLabel}"`);
    expect(html).toContain("Gallbladder removal");
    expect(html).toContain("Knee replacement");
  });

  it("shows no chips while every operation is in one department", () => {
    const html = list([
      operation(1, "Gallbladder removal", mehta),
      operation(2, "Hernia repair", mehta),
    ]);
    expect(html).not.toContain(`aria-label="${copy.staff.departmentLabel}"`);
  });
});
