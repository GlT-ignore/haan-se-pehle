// Makes Saathi's clips, and Ramesh's for the demo tour, with Sarvam: node --env-file=.env scripts/generate-audio.ts [--dry-run]
// A manifest of text hashes means a reviewed line regenerates only its own clips.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tts } from "../server/sarvam.ts";
import { RAMESH_SPEAKER, rameshLines } from "../shared/ramesh.ts";
import {
  DemoSchema,
  forVoice,
  ProcedureSchema,
  SaathiSchema,
  type Language,
  type SpokenLine,
  type Voice,
} from "../shared/schema.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const AUDIO = join(ROOT, "public", "audio");
const MANIFEST = join(AUDIO, "manifest.json");
const VOICES: Voice[] = ["ishita", "ashutosh"];
const LANGUAGES: Language[] = ["hi", "te", "en"];
// docs.sarvam.ai/api-reference-docs/getting-started/pricing: bulbul:v3 pay as you go, before GST.
const RUPEES_PER_1000_CHARS = 3;
// Must change when the tts() settings change, so every clip regenerates.
const SETTINGS = "bulbul:v3 mp3 pace 1";

const readJson = (file: string): unknown =>
  JSON.parse(readFileSync(join(ROOT, "content", file), "utf8"));

function spokenLines(): SpokenLine[] {
  const saathi = SaathiSchema.parse(readJson("saathi.json"));
  const procedure = ProcedureSchema.parse(readJson("gallbladder.json"));
  return [
    ...Object.values(saathi),
    ...procedure.parts.flatMap((part) => [
      ...part.lines,
      part.ask,
      ...part.points.map((point) => point.reexplain),
    ]),
  ];
}

type Clip = {
  key: string;
  voice: string;
  language: Language;
  file: string;
  text: string;
  hash: string;
};

function clip(voice: string, language: Language, name: string, text: string) {
  const key = [
    voice === RAMESH_SPEAKER ? "ramesh" : voice,
    language,
    name,
  ].join("/");
  return {
    key,
    voice,
    language,
    file: join(AUDIO, key + ".mp3"),
    text,
    hash: createHash("sha256")
      .update([SETTINGS, key, text].join("\n"))
      .digest("hex"),
  };
}

// Ramesh's replies in the demo tour, in his own voice, under public/audio/ramesh.
function rameshClips(): Clip[] {
  const demo = DemoSchema.parse(readJson("demo-ramesh.json"));
  return LANGUAGES.flatMap((language) =>
    [...rameshLines(demo.replies[language])].map(([name, text]) =>
      clip(RAMESH_SPEAKER, language, name, text),
    ),
  );
}

function plannedClips(): Clip[] {
  const lines = spokenLines();
  const saathi = VOICES.flatMap((voice: Voice) =>
    LANGUAGES.flatMap((language) =>
      lines.map((line) =>
        clip(voice, language, line.audio, forVoice(line, voice)[language]),
      ),
    ),
  );
  return [...saathi, ...rameshClips()];
}

function saveManifest(manifest: Record<string, string>) {
  mkdirSync(AUDIO, { recursive: true });
  writeFileSync(MANIFEST, JSON.stringify(manifest, undefined, 2) + "\n");
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const manifest: Record<string, string> = existsSync(MANIFEST)
    ? (JSON.parse(readFileSync(MANIFEST, "utf8")) as Record<string, string>)
    : {};
  const clips = plannedClips();
  const todo = clips.filter(
    (clip) => manifest[clip.key] !== clip.hash || !existsSync(clip.file),
  );
  const chars = todo.reduce((sum, clip) => sum + clip.text.length, 0);
  console.log(
    `Clips to make: ${todo.length} (all clips: ${clips.length}), ${chars} characters, about Rs ${((chars / 1000) * RUPEES_PER_1000_CHARS).toFixed(2)} before GST`,
  );
  if (dryRun) return;

  const current = new Set(clips.map((clip) => clip.key));
  for (const key of Object.keys(manifest)) {
    if (current.has(key)) continue;
    rmSync(join(AUDIO, key + ".mp3"), { force: true });
    delete manifest[key];
  }

  for (const [index, clip] of todo.entries()) {
    const result = await tts(clip.text, {
      language: clip.language,
      voice: clip.voice,
    });
    if (result.kind !== "ok")
      throw new Error(
        result.kind === "keyless"
          ? "SARVAM_API_KEY is not set. Run with --env-file=.env."
          : `Stopped at ${clip.key}: ${result.message}`,
      );
    mkdirSync(dirname(clip.file), { recursive: true });
    writeFileSync(clip.file, result.audio);
    manifest[clip.key] = clip.hash;
    saveManifest(manifest);
    console.log(`${index + 1}. ${clip.key}`);
  }
  saveManifest(manifest);
}

await main();
