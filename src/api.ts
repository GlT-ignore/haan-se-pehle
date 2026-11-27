import { ConfigSchema, type Config } from "../shared/schema.ts";

class ConfigError extends Error {
  name = "ConfigError";
}

export async function getConfig(signal: AbortSignal): Promise<Config> {
  try {
    const res = await fetch("/api/config", { signal });
    if (!res.ok) throw new Error(`GET /api/config returned ${res.status}`);
    return ConfigSchema.parse(await res.json());
  } catch (error) {
    throw new ConfigError("Could not read the setup", { cause: error });
  }
}
