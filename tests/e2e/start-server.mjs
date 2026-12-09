/*
 * Starts the app for the end-to-end tests against a throwaway database.
 *
 * 1. Starts an in-memory MongoDB (a one-node replica set, because bookings
 *    and payments use transactions). It lives only while this process runs.
 * 2. Seeds it with an admin account, one pond package, and a payment FAQ.
 * 3. Starts the built app (.output-e2e) pointed at that database.
 *
 * The real database is never used: the app gets only the in-memory address,
 * and this script stops if that address is not on this computer.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createJiti } from "jiti";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { ADMIN, E2E_DATABASE, E2E_PORT, PAYMENT_FAQ, POND_PACKAGE } from "./fixtures.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const serverEntry = path.join(root, ".output-e2e", "server", "index.mjs");
if (!existsSync(serverEntry)) {
  console.error("The test build is missing. Run `npm run test:e2e` (it builds first).");
  process.exit(1);
}

const jiti = createJiti(import.meta.url);
const { getUserModel } = await jiti.import("../../server/models/user.ts");
const { getServicePackageModel } = await jiti.import("../../server/models/service-package.ts");
const { getFaqModel } = await jiti.import("../../server/models/faq.js");

const replSet = await MongoMemoryReplSet.create({
  // 7.0 matches MongoDB Atlas and runs on Windows 10; newer test binaries
  // may not start there.
  binary: { version: "7.0.14" },
  replSet: { count: 1, storageEngine: "wiredTiger" },
});
const uri = replSet.getUri();
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) {
  await replSet.stop();
  throw new Error("Refusing to run: the test database is not on this computer.");
}

const connection = await mongoose.createConnection(uri, { dbName: E2E_DATABASE }).asPromise();
await getUserModel(connection).create({ ...ADMIN, role: "admin", isActive: true });
await getServicePackageModel(connection).create({
  code: POND_PACKAGE.code,
  name: POND_PACKAGE.name,
  description: POND_PACKAGE.description,
  price: POND_PACKAGE.price.toFixed(2),
  layers: POND_PACKAGE.layers,
  dimensions: POND_PACKAGE.dimensions,
  inclusions: [POND_PACKAGE.freebie],
  featured: true,
  sortOrder: 0,
});
await getFaqModel(connection).create(PAYMENT_FAQ);
await connection.close();

const env = { ...process.env };
// Only the throwaway database is passed on, under every name the app reads.
for (const name of Object.keys(env)) {
  if (/MONGO|SMTP|PASSWORD_RESET/i.test(name)) delete env[name];
}
Object.assign(env, {
  NODE_ENV: "production",
  HOST: "localhost",
  PORT: String(E2E_PORT),
  NUXT_MONGODB_URI: uri,
  NUXT_MONGODB_DATABASE: E2E_DATABASE,
  NUXT_SMTP_USER: "",
  NUXT_SMTP_PASS: "",
  NUXT_PASSWORD_RESET_SECRET: "e2e-only-secret-not-used-anywhere-else-0123456789",
});

const app = spawn(process.execPath, [serverEntry], { cwd: root, env, stdio: "inherit" });

let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  app.kill();
  await replSet.stop();
  process.exit(code);
}
app.on("exit", (code) => void stop(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => void stop(0));
}
