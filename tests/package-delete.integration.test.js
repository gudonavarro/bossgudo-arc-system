/*
 * Deleting packages and their photos, against a real MongoDB server.
 *
 * Skipped unless MONGODB_TEST_URI is set, for example:
 *   MONGODB_TEST_URI=mongodb://127.0.0.1:27017 npm test
 *
 * Each run creates its own database named bossgudo_test_packages_<random>
 * and drops only that database afterwards.
 */
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");
const request = require("supertest");
const test = require("node:test");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const { getServicePackageModel } = jiti("../server/models/service-package");
const { createAdminServicePackageRouter } = jiti("../server/utils/admin-service-package-router.js");
const { storePackageImage } = jiti("../server/utils/package-image-storage");

const uri = process.env.MONGODB_TEST_URI;
const skip = uri ? false : "set MONGODB_TEST_URI to run against a real MongoDB";
const adminId = new mongoose.Types.ObjectId().toString();
// A valid 1×1 PNG.
const PNG = Buffer.from(
  "89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8FFFF3F0005FE02FEA7D6A0A50000000049454E44AE426082",
  "hex",
);

test("deleting packages removes them and their unused photos", { skip }, async (t) => {
  const dbName = `bossgudo_test_packages_${crypto.randomBytes(4).toString("hex")}`;
  const connection = await mongoose.createConnection(uri, { dbName, serverSelectionTimeoutMS: 5000 }).asPromise();
  assert.ok(connection.name.startsWith("bossgudo_test_packages_"));
  t.after(async () => {
    await connection.dropDatabase();
    await connection.close();
  });
  const ServicePackage = getServicePackageModel(connection);
  await ServicePackage.init();

  const token = crypto.randomBytes(32).toString("base64url");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.packageModels = { connection, ServicePackage };
    req.authCollections = {
      sessions: { findOne: async () => ({ _id: "s", userId: adminId, expiresAt: new Date(Date.now() + 60_000), createdAt: new Date() }) },
      users: { findOne: async () => ({ _id: adminId, firstName: "Farm", lastName: "Owner", role: "admin", isActive: true }) },
    };
    next();
  });
  app.use("/api/admin/service-packages", createAdminServicePackageRouter());
  const admin = (method, path) =>
    request(app)[method](`/api/admin/service-packages${path}`).set("Cookie", `bossgudo_session=${token}`);

  const files = () => connection.db.collection("package_images.files").countDocuments({});
  const make = (code, fileId) =>
    ServicePackage.create({
      code,
      name: code,
      description: "Test package",
      category: "PVC Setup",
      price: mongoose.Types.Decimal128.fromString("3000.00"),
      layers: "1 layer",
      dimensions: "5x2x1ft",
      inclusions: ["Free feeds"],
      status: "Active",
      sortOrder: 1,
      image: fileId ? { fileId, contentType: "image/png", size: PNG.length, uploadedAt: new Date() } : null,
    });

  await t.test("a package without a photo is deleted", async () => {
    await make("plain", null);
    await admin("delete", "/plain").expect(200, { deleted: "plain" });
    assert.equal(await ServicePackage.countDocuments({ code: "plain" }), 0);
  });

  await t.test("a shared photo is kept until no package uses it", async () => {
    const fileId = await storePackageImage(connection, PNG, { contentType: "image/png", code: "shared" });
    await make("first", fileId);
    await make("second", fileId);
    assert.equal(await files(), 1);

    await admin("delete", "/first").expect(200);
    assert.equal(await files(), 1, "still used by the second package");

    await admin("delete", "/second").expect(200);
    assert.equal(await files(), 0, "removed with the last package using it");
    assert.equal(await ServicePackage.countDocuments({}), 0);
  });

  await t.test("a package whose photo file is already gone is still deleted", async () => {
    await make("orphan", new mongoose.Types.ObjectId());
    await admin("delete", "/orphan").expect(200);
    assert.equal(await ServicePackage.countDocuments({ code: "orphan" }), 0);
  });

  await t.test("unknown packages return 404", async () => {
    await admin("delete", "/does-not-exist").expect(404);
  });
});
