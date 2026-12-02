const assert = require("node:assert/strict");
const test = require("node:test");
const { MongoClient } = require("mongodb");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const { MONGO_CLIENT_OPTIONS } = jiti("../server/utils/mongodb");

test("the database client fails fast and keeps a small pool for serverless hosting", () => {
  assert.equal(MONGO_CLIENT_OPTIONS.serverSelectionTimeoutMS, 8000);
  assert.equal(MONGO_CLIENT_OPTIONS.maxPoolSize, 10);
  assert.ok(Object.isFrozen(MONGO_CLIENT_OPTIONS));
  // The driver accepts these settings (creating a client does not connect).
  const client = new MongoClient("mongodb://127.0.0.1:1", { ...MONGO_CLIENT_OPTIONS });
  assert.equal(client.options.serverSelectionTimeoutMS, 8000);
  assert.equal(client.options.maxPoolSize, 10);
});

test("an unreachable database fails within the timeout instead of hanging", async () => {
  const client = new MongoClient("mongodb://127.0.0.1:1", { ...MONGO_CLIENT_OPTIONS, serverSelectionTimeoutMS: 300 });
  const started = Date.now();
  await assert.rejects(client.connect());
  assert.ok(Date.now() - started < 5000);
  await client.close();
});
