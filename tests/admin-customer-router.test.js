const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");
const request = require("supertest");
const test = require("node:test");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const { createAdminCustomerRouter, parseCustomerListQuery } = jiti(
  "../server/utils/admin-customer-router.js",
);

const adminId = "111111111111111111111111";
const customerId = new mongoose.Types.ObjectId();

const customerRow = {
  _id: customerId,
  firstName: "Ana",
  lastName: "Cruz",
  email: "ana@example.com",
  phoneNumber: "09171234567",
  isActive: true,
  createdAt: new Date("2026-10-01T00:00:00Z"),
  // Never selected by the real query; present here to prove it is dropped.
  password: "$2b$12$should-never-be-sent",
  stats: {
    serviceBookings: 2,
    completedBookings: 2,
    activeBookings: 0,
    visits: 1,
    completedVisits: 1,
    activeVisits: 0,
    totalPaid: mongoose.Types.Decimal128.fromString("13000.00"),
    lastBookingAt: new Date("2026-11-01T00:00:00Z"),
  },
};

/** Fake models: aggregate() answers the list, summary and detail queries. */
function fakeModels({ failWith } = {}) {
  const pipelines = [];
  const history = (rows) => ({
    find: () => {
      const query = { sort: () => query, limit: () => query, lean: async () => rows };
      return query;
    },
  });
  return {
    pipelines,
    User: {
      aggregate: async (stages) => {
        if (failWith) throw failWith;
        pipelines.push(stages);
        if (stages.at(-1).$facet) return [{ customers: [customerRow], total: [{ count: 1 }] }];
        if (stages.at(-1).$group) return [{ totalCustomers: 1, activeAccounts: 1, withBookings: 1, repeatCustomers: 1, newCustomers: 0 }];
        return String(stages[0].$match._id) === String(customerId) ? [customerRow] : [];
      },
    },
    ServiceBooking: history([{ reference: "SB-1", serviceType: "Pond Package", packageSnapshot: { name: "Pond Starter" }, serviceDate: new Date("2026-11-07"), bookingStatus: "Completed", paymentStatus: "Paid", totalAmount: 6500, paidAmount: 6500 }]),
    VisitationBooking: history([{ reference: "VS-1", visitDate: new Date("2026-11-08"), visitType: "Regular", visitorCount: 2, status: "Completed" }]),
  };
}

function createApp({ role = "admin", signedIn = true, models = fakeModels() } = {}) {
  const token = crypto.randomBytes(32).toString("base64url");
  const session = {
    _id: "session-1",
    userId: adminId,
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
  };
  const app = express();
  app.use((req, _res, next) => {
    req.customerModels = models;
    req.authCollections = {
      sessions: { findOne: async () => session },
      users: { findOne: async () => ({ _id: adminId, firstName: "Farm", lastName: "Owner", role, isActive: true }) },
    };
    next();
  });
  app.use("/api/admin/customers", createAdminCustomerRouter());
  const get = (path) => {
    const call = request(app).get(`/api/admin/customers${path}`);
    return signedIn ? call.set("Cookie", `bossgudo_session=${token}`) : call;
  };
  return { get, models };
}

test("requests without an admin session are rejected", async () => {
  await createApp({ signedIn: false }).get("/").expect(401);
  await createApp({ signedIn: false }).get(`/${customerId}`).expect(401);
  await createApp({ role: "customer" }).get("/").expect(403);
  await createApp({ role: "customer" }).get(`/${customerId}`).expect(403);
});

test("the list returns customers, summary and pagination without secrets", async () => {
  const { get } = createApp();
  const response = await get("/?page=1&limit=10").expect(200);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(response.body.customers[0].name, "Ana Cruz");
  assert.equal(response.body.customers[0].stats.totalPaid, 13000);
  assert.equal(response.body.customers[0].isRepeat, true);
  assert.equal(response.body.summary.totalCustomers, 1);
  assert.deepEqual(response.body.pagination, { page: 1, limit: 10, total: 1, totalPages: 1 });
  assert.doesNotMatch(JSON.stringify(response.body), /password|should-never-be-sent/);
});

test("search and filter reach the database query", async () => {
  const { get, models } = createApp();
  await get("/?search=ana%20cruz&filter=repeat&page=2&limit=5").expect(200);
  const list = models.pipelines.find((stages) => stages.at(-1).$facet);
  assert.equal(list[0].$match.$and.length, 2);
  assert.ok(list.some((stage) => stage.$match?.["stats.completedBookings"]));
  assert.deepEqual(list.at(-1).$facet.customers, [{ $skip: 5 }, { $limit: 5 }]);
});

test("invalid list queries are rejected with 400", async () => {
  const { get } = createApp();
  for (const query of [
    "?filter=everyone",
    "?filter=repeat&filter=inactive",
    "?search=a&search=b",
    `?search=${"a".repeat(101)}`,
    "?page=0",
    "?page=1001",
    "?limit=51",
    "?page=abc",
  ]) {
    const response = await get(`/${query}`);
    assert.equal(response.status, 400, query);
    assert.ok(response.body.error, query);
  }
});

test("bracket syntax cannot inject a query operator", async () => {
  const { get, models } = createApp();
  await get("/?search[$ne]=x&filter[$ne]=all").expect(200);
  const list = models.pipelines.find((stages) => stages.at(-1).$facet);
  assert.doesNotMatch(JSON.stringify(list), /$ne/);
});

test("parseCustomerListQuery trims search and defaults to all customers", () => {
  assert.deepEqual(parseCustomerListQuery({ search: "  ana  " }).value, {
    page: 1,
    limit: 10,
    skip: 0,
    search: "ana",
    filter: "all",
  });
});

test("customer details include the booking history", async () => {
  const { get } = createApp();
  const response = await get(`/${customerId}`).expect(200);
  assert.equal(response.body.customer.email, "ana@example.com");
  assert.equal(response.body.serviceBookings[0].reference, "SB-1");
  assert.equal(response.body.serviceBookings[0].packageName, "Pond Starter");
  assert.equal(response.body.visits[0].reference, "VS-1");
  assert.doesNotMatch(JSON.stringify(response.body), /password/);
});

test("unknown or invalid customer ids are handled", async () => {
  const { get } = createApp();
  await get("/not-an-id").expect(400);
  const missing = await get(`/${new mongoose.Types.ObjectId()}`).expect(404);
  assert.equal(missing.body.error, "Customer not found.");
});

test("database failures return a safe 503 message", async () => {
  const { get } = createApp({ models: fakeModels({ failWith: Object.assign(new Error("connection reset at 10.0.0.5"), { name: "MongoNetworkError" }) }) });
  const response = await get("/").expect(503);
  assert.equal(response.body.error, "Customer records are temporarily unavailable.");
  assert.doesNotMatch(JSON.stringify(response.body), /10\.0\.0\.5/);
});
