import { readFileSync } from "node:fs";
import { ProcedureSchema } from "../shared/schema.ts";

export function readJson(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../content/${name}`, import.meta.url), "utf8"),
  );
}

export const gallbladder = ProcedureSchema.parse(readJson("gallbladder.json"));

const found = gallbladder.parts.find((p) => p.id === "risks");
if (!found) throw new Error("content/gallbladder.json has no risks part");
export const risks = found;
