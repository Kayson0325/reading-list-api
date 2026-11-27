import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export function loadDevVars(cwd = process.cwd()): Record<string, string> {
  const path = join(cwd, ".dev.vars");
  if (!existsSync(path)) return {};

  const values: Record<string, string> = {};
  for (const raw of readFileSync(path, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index === -1) continue;
    values[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
  return values;
}

export function databaseUrl(): string {
  const fromEnv = process.env.DATABASE_URL;
  if (fromEnv) return fromEnv;

  const devVars = loadDevVars();
  const fromVars = devVars.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE;
  if (fromVars) return fromVars;

  throw new Error(
    "No database URL. Set DATABASE_URL, or put " +
      "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE in .dev.vars (see .dev.vars.example)."
  );
}
