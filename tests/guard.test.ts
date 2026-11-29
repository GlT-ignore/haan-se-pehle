import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkCommits, checkFile, checkPaths } from "../scripts/guard.ts";

const FIXTURES = new URL("./fixtures/", import.meta.url);

function fixture(path: string): string {
  return readFileSync(new URL(path, FIXTURES), "utf8");
}

function rulesByLine(file: string, path: string) {
  return checkFile(file, fixture(path)).map((f) => [f.line, f.rule]);
}

describe("guard", () => {
  it("flags every banned word family and x of y form in content", () => {
    expect(
      rulesByLine("content/bad.json", "guard-bad/content/bad.json"),
    ).toEqual([
      [2, "product-word"],
      [3, "x-of-y"],
      [4, "x-of-y"],
      [7, "product-word"],
      [8, "product-word"],
      [9, "product-word"],
      [10, "product-word"],
      [11, "product-word"],
      [12, "product-word"],
      [13, "product-word"],
      [14, "product-word"],
      [15, "x-of-y"],
      [16, "x-of-y"],
      [17, "x-of-y"],
      [18, "x-of-y"],
      [19, "x-of-y"],
      [20, "x-of-y"],
      [21, "x-of-y"],
      [22, "x-of-y"],
      [23, "x-of-y"],
      [24, "product-word"],
      [25, "product-word"],
      [26, "product-word"],
      [27, "product-word"],
      [28, "product-word"],
      [29, "product-word"],
      [30, "product-word"],
      [31, "product-word"],
      [32, "product-word"],
      [33, "product-word"],
      [34, "product-word"],
      [35, "x-of-y"],
    ]);
  });

  it("flags JSX text, wrapped JSX text and counters built in code", () => {
    expect(
      rulesByLine("src/pages/Bad.tsx", "guard-bad/src/pages/Bad.tsx"),
    ).toEqual([
      [4, "product-word"],
      [6, "x-of-y"],
      [8, "x-of-y"],
      [10, "product-word"],
    ]);
  });

  it("scans string literals and every counter form built in server code", () => {
    expect(rulesByLine("server/bad.ts", "guard-bad/server/bad.ts")).toEqual([
      [1, "product-word"],
      [5, "x-of-y"],
      [6, "x-of-y"],
      [7, "x-of-y"],
      [8, "x-of-y"],
      [9, "x-of-y"],
    ]);
  });

  it("leaves class names, URLs, versions, dates and medical pass alone", () => {
    expect(
      checkFile("src/pages/Clean.tsx", fixture("guard-clean/Clean.tsx")),
    ).toEqual([]);
  });

  describe("approve in Procedures", () => {
    const COPY = [
      "export const copy = {",
      '  productName: "Approve",',
      "  counselor: {",
      '    approve: "Approve",',
      "  },",
      "  procedures: {",
      '    approve: "Approve",',
      "    approvedBy: (name: string) => `Approved by ${name}`,",
      '    nested: { label: "Approved" },',
      '    approval: "Waiting for approval",',
      '    approving: "Approving",',
      '    verdict: "This passed",',
      "  },",
      "  surgeon: {",
      '    approved: "Approved",',
      "  },",
      "} as const;",
    ].join("\n");

    it("allows approve and approved only inside the procedures copy namespace", () => {
      expect(
        checkFile("src/copy.ts", COPY).map((f) => [f.line, f.rule]),
      ).toEqual([
        [2, "product-word"],
        [4, "product-word"],
        [10, "product-word"],
        [11, "product-word"],
        [12, "product-word"],
        [15, "product-word"],
      ]);
    });

    it("allows them in the staff Procedures screens", () => {
      for (const file of [
        "src/pages/staff/ProceduresReview.tsx",
        "src/pages/staff/ProceduresList.tsx",
      ])
        expect(checkFile(file, '<button>Approve</button> "Approved"')).toEqual(
          [],
        );
    });

    it.each([
      "src/pages/staff/CounselorHome.tsx",
      "src/pages/Summary.tsx",
      "src/pages/staff/procedures/Review.tsx",
      "server/procedures-routes.ts",
      "content/hernia.json",
    ])("still flags them in %s", (file) => {
      expect(checkFile(file, '"Approved"').map((f) => f.rule)).toEqual([
        "product-word",
      ]);
    });

    it("keeps the procedures namespace in copy.ts only", () => {
      const other = checkFile("src/pages/Other.ts", COPY).map((f) => f.line);
      expect(other).toEqual([2, 4, 7, 8, 9, 10, 11, 12, 15]);
    });
  });

  it("leaves the same text alone outside product files", () => {
    expect(
      checkFile("docs/bad.json", fixture("guard-bad/content/bad.json")),
    ).toEqual([]);
  });

  it("flags AI traces anywhere in the tree, inside identifiers too", () => {
    for (const word of [
      "Cla" + "ude",
      "Anthro" + "pic",
      "Gener" + "ated  with x",
      "process.env.ANTHRO" + "PIC_API_KEY",
      "cla" + "udeHelper()",
    ]) {
      expect(checkFile("notes.md", `note: ${word}`).map((f) => f.rule)).toEqual(
        ["ai-trace"],
      );
    }
  });

  it("flags workflow names and co-author lines in commit messages", () => {
    const log = `${fixture("guard-bad/commits.txt").trimEnd()}\n${"Co-Auth" + "ored-By"}: Someone`;
    expect(checkCommits(log).map((f) => f.line)).toEqual([4, 5, 6]);
  });

  it("flags secrets", () => {
    const samples = [
      `const key = "sk-${"a".repeat(24)}";`,
      `curl -H "api-subscription-key: ${"b".repeat(20)}"`,
      `SARVAM_API_KEY=${"c".repeat(20)}`,
      `-----BEGIN ${"RSA PRIVATE"} KEY-----`,
    ];
    for (const sample of samples) {
      expect(checkFile("server/x.ts", sample).map((f) => f.rule)).toEqual([
        "secret",
      ]);
    }
  });

  it("allows a blank key and header names read from variables", () => {
    const fine = [
      "SARVAM_API_KEY=",
      `headers: { "api-subscription-key": key }`,
    ];
    for (const sample of fine)
      expect(checkFile("server/x.ts", sample)).toEqual([]);
  });

  it("flags env files but not env templates", () => {
    expect(
      checkPaths([
        ".env",
        "deploy/.env.local",
        ".env.production",
        ".env.example",
        ".env.sample",
        ".env.example.bak",
        ".envrc",
      ]),
    ).toEqual([
      expect.objectContaining({ file: ".env", rule: "env-file" }),
      expect.objectContaining({ file: "deploy/.env.local", rule: "env-file" }),
      expect.objectContaining({ file: ".env.production", rule: "env-file" }),
    ]);
  });

  it("finds nothing in the real content and copy", () => {
    for (const file of [
      "content/gallbladder.json",
      "content/saathi.json",
      "content/demo-ramesh.json",
      "src/copy.ts",
    ]) {
      const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      expect(checkFile(file, text)).toEqual([]);
    }
  });
});
