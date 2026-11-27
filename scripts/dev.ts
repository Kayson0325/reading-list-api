import { spawn } from "node:child_process";
import { loadDevVars } from "./env.ts";

const devVars = loadDevVars();

const child = spawn("bunx", ["wrangler", "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, ...devVars },
});

child.on("exit", (code) => process.exit(code ?? 0));
