import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { sha256Hex } from "./record.ts";

export const MAX_SHEET_BYTES = 5 * 1024 * 1024;
// A consent sheet is a few pages; past this the script and its cost stop being a short read.
export const MAX_SHEET_CHARS = 20_000;
const MIN_SHEET_CHARS = 200;
const KEEP_MS = 2 * 60 * 60 * 1000;
const KEEP_SHEETS = 20;

export type Sheet = {
  name: string;
  sha256: string;
  text: string;
  pages: number | undefined;
  words: number;
  characters: number;
};

export class SheetError extends Error {
  name = "SheetError";
}

const startsWith = (data: Uint8Array, magic: string) =>
  Buffer.from(data.subarray(0, magic.length)).toString("latin1") === magic;

async function pdfText(
  data: Uint8Array,
): Promise<{ text: string; pages: number }> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const { totalPages, text } = await extractText(pdf, { mergePages: true });
    return { text, pages: totalPages };
  } catch {
    throw new SheetError("This PDF could not be opened. Try another copy.");
  }
}

async function docxText(data: Uint8Array): Promise<string> {
  try {
    return (await mammoth.extractRawText({ buffer: Buffer.from(data) })).value;
  } catch {
    throw new SheetError("This .docx file could not be opened.");
  }
}

function plainText(data: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new SheetError(
      "Upload a PDF, a .docx or a .txt file saved as UTF-8 text.",
    );
  }
}

// The file kind comes from its first bytes, not its name or content-type, which the browser guesses from the name.
export async function readSheet(
  name: string,
  data: Uint8Array,
): Promise<Sheet> {
  let text: string;
  let pages: number | undefined;
  if (startsWith(data, "%PDF-")) ({ text, pages } = await pdfText(data));
  else if (startsWith(data, "PK\u0003\u0004") && /\.docx$/i.test(name))
    text = await docxText(data);
  else if (/\.txt$/i.test(name)) text = plainText(data);
  // A .pdf or .docx name with other bytes is a broken or renamed file, not the wrong kind.
  else if (/\.(pdf|docx)$/i.test(name))
    throw new SheetError("This file could not be read. Try another copy.");
  else throw new SheetError("Upload a PDF, a .docx or a .txt file.");
  const clean = text
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (clean.length < MIN_SHEET_CHARS)
    throw new SheetError(
      "This file has almost no text to read. A scanned PDF has none; upload a PDF with text, a .docx or a .txt.",
    );
  if (clean.length > MAX_SHEET_CHARS)
    throw new SheetError(
      `This sheet has ${clean.length.toLocaleString("en-US")} characters. Upload one operation's sheet, up to ${MAX_SHEET_CHARS.toLocaleString("en-US")}.`,
    );
  return {
    name,
    sha256: sha256Hex(data),
    text: clean,
    pages,
    words: clean.split(/\s+/).length,
    characters: clean.length,
  };
}

// Uploaded sheets wait here between the estimate and Generate, so the text is read once and never stored in the db.
const kept = new Map<string, { sheet: Sheet; at: number }>();

export function keepSheet(sheet: Sheet, now = Date.now()): void {
  for (const [sha, entry] of kept)
    if (now - entry.at > KEEP_MS) kept.delete(sha);
  kept.delete(sheet.sha256);
  kept.set(sheet.sha256, { sheet, at: now });
  while (kept.size > KEEP_SHEETS) {
    const oldest = kept.keys().next().value;
    if (oldest === undefined) break;
    kept.delete(oldest);
  }
}

export function keptSheet(sha256: string, now = Date.now()): Sheet | undefined {
  const entry = kept.get(sha256);
  return entry && now - entry.at <= KEEP_MS ? entry.sheet : undefined;
}
