const assert = require("node:assert/strict");
const express = require("express");
const mongoose = require("mongoose");
const request = require("supertest");
const test = require("node:test");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const {
  PUBLIC_PACKAGE_CACHE,
  PUBLIC_PACKAGE_FIELDS,
  createServicePackageRouter,
} = jiti("../server/utils/service-package-router.js");

function createApp({ fail = false } = {}) {
  const calls = [];
  const ServicePackage = {
    find(filter) {
      const call = { filter };
      calls.push(call);
      const query = {
        select(fields) { call.fields = fields; return query; },
        sort(order) { call.order = order; return query; },
        lean: async () => {
          if (fail) throw Object.assign(new Error("down"), { name: "MongoNetworkError" });
          return [{
            code: "basic",
            name: "Basic PVC Setup",
            description: "Pond setup with aerator.",
            category: "PVC Setup",
            price: mongoose.Types.Decimal128.fromString("3000.00"),
            layers: "1 layer",
            dimensions: "5x2x1ft",
            inclusions: ["FREE Feeds"],
            featured: true,
            image: null,
          }];
        },
      };
      return query;
    },
  };
  const app = express();
  app.use((req, _res, next) => {
    req.packageModels = { ServicePackage };
    next();
  });
  app.use("/api/service-packages", createServicePackageRouter());
  return { app, calls };
}

test("the public package list reads only the fields it shows", async () => {
  const { app, calls } = createApp();
  const response = await request(app).get("/api/service-packages").expect(200);
  assert.equal(response.body.packages[0].name, "Basic PVC Setup");
  assert.deepEqual(calls[0].filter, { status: "Active" });
  assert.equal(calls[0].fields, PUBLIC_PACKAGE_FIELDS);
  for (const field of ["createdBy", "updatedBy", "status", "createdAt"]) {
    assert.doesNotMatch(PUBLIC_PACKAGE_FIELDS, new RegExp(`\\b${field}\\b`), field);
  }
});

test("the public package list can be reused briefly by the CDN, never long by browsers", async () => {
  const { app } = createApp();
  const response = await request(app).get("/api/service-packages").expect(200);
  assert.equal(response.headers["cache-control"], PUBLIC_PACKAGE_CACHE);
  assert.match(PUBLIC_PACKAGE_CACHE, /\bmax-age=0\b/);
  assert.match(PUBLIC_PACKAGE_CACHE, /\bs-maxage=60\b/);
});

test("a failed package list is not cached", async () => {
  const { app } = createApp({ fail: true });
  const response = await request(app).get("/api/service-packages").expect(503);
  assert.doesNotMatch(response.headers["cache-control"] ?? "", /s-maxage/);
});
