// Puts Syahi online. Run with: npm run deploy. The secrets go from the Keychain straight to Cloudflare
// through a pipe, so they are never in a file or on the screen.

import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NAMES = ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "KEY_SECRET", "LETTER_SECRET"];
const missing = NAMES.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Missing: ${missing.join(", ")}. Run "npm run setup" first.`);
  process.exit(1);
}
const secrets = JSON.stringify(Object.fromEntries(NAMES.map((name) => [name, process.env[name]])));
const env = { ...process.env, WRANGLER_HIDE_BANNER: "true" };
for (const name of [...NAMES, "CLOUDFLARE_INCLUDE_PROCESS_ENV"]) delete env[name];

const folder = mkdtempSync(join(tmpdir(), "syahi-deploy-"));
const pipe = join(folder, "secrets.json");
execFileSync("mkfifo", ["-m", "600", pipe]);
const finish = (code) => {
  rmSync(folder, { recursive: true, force: true });
  process.exit(code);
};
process.on("SIGINT", () => finish(1));
spawn("npx", ["wrangler", "deploy", "--secrets-file", pipe, ...process.argv.slice(2)], { stdio: "inherit", env })
  .on("exit", (code) => finish(code ?? 1));
writeFile(pipe, secrets).catch(() => {}); // waits until wrangler reads it
