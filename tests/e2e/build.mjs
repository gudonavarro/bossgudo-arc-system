/*
 * Builds the app for the end-to-end tests into .output-e2e.
 *
 * It loads tests/e2e/e2e.env instead of the project's .env, and removes database,
 * email and reset settings from the environment, so no real credentials end
 * up in the test build. The database address is given only when the test
 * server starts (see tests/e2e/start-server.mjs).
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const env = { ...process.env, E2E_BUILD: "1" };
for (const name of Object.keys(env)) {
  if (/MONGO|SMTP|PASSWORD_RESET/i.test(name)) delete env[name];
}

const nuxi = path.join(root, "node_modules", "@nuxt", "cli", "bin", "nuxi.mjs");
const result = spawnSync(process.execPath, [nuxi, "build", "--dotenv", "tests/e2e/e2e.env"], {
  cwd: root,
  env,
  stdio: "inherit",
});
process.exit(result.status ?? 1);
