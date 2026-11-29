const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const {
  CUSTOMER_FIELDS,
  CUSTOMER_FILTERS,
  buildCustomerFilterMatch,
  buildCustomerSearchMatch,
  customerBookingHistory,
  customerSummary,
  findCustomer,
  listCustomers,
  serializeCustomer,
} = jiti("../server/utils/admin-customers");

const stats = (overrides = {}) => ({
  serviceBookings: 0,
  completedBookings: 0,
  activeBookings: 0,
  visits: 0,
  completedVisits: 0,
  activeVisits: 0,
  totalPaid: 0,
  lastBookingAt: null,
  ...overrides,
});

test("search matches every word against name, email or contact number", () => {
  const match = buildCustomerSearchMatch("  ana   Cruz ");
  assert.equal(match.$and.length, 2);
  const fields = match.$and[0].$or.map((condition) => Object.keys(condition)[0]);
  assert.deepEqual(fields, ["firstName", "lastName", "email", "phoneNumber"]);
  assert.ok(match.$and[0].$or[0].firstName.test("ANA"));
  assert.deepEqual(buildCustomerSearchMatch("   "), {});
});

test("search treats regex characters as plain text", () => {
  const pattern = buildCustomerSearchMatch("a.b+(c)").$and[0].$or[0].firstName;
  assert.ok(pattern.test("a.b+(c)"));
  assert.ok(!pattern.test("axbb(c)"));
});

test("a contact number typed as 09 also matches the stored +639 form", () => {
  const patterns = buildCustomerSearchMatch("0917123").$and[0].$or
    .filter((condition) => condition.phoneNumber)
    .map((condition) => condition.phoneNumber);
  assert.ok(patterns.some((pattern) => pattern.test("+639171234567")));
  const reverse = buildCustomerSearchMatch("+63917").$and[0].$or
    .filter((condition) => condition.phoneNumber)
    .map((condition) => condition.phoneNumber);
  assert.ok(reverse.some((pattern) => pattern.test("09171234567")));
});

test("search is limited to a few words", () => {
  assert.equal(buildCustomerSearchMatch("a b c d e f g h").$and.length, 5);
});

test("filters narrow by bookings, repeat customers or inactive accounts", () => {
  assert.deepEqual([...CUSTOMER_FILTERS], ["all", "repeat", "with-bookings", "no-bookings", "inactive"]);
  assert.equal(buildCustomerFilterMatch("all"), null);
  assert.deepEqual(buildCustomerFilterMatch("repeat"), { "stats.completedBookings": { $gte: 2 } });
  assert.deepEqual(buildCustomerFilterMatch("no-bookings"), { "stats.serviceBookings": 0, "stats.visits": 0 });
  assert.deepEqual(buildCustomerFilterMatch("inactive"), { isActive: false });
  assert.ok(buildCustomerFilterMatch("with-bookings").$or);
});

test("serializeCustomer exposes only safe account fields and totals", () => {
  const id = new mongoose.Types.ObjectId();
  const customer = serializeCustomer({
    _id: id,
    firstName: "Ana",
    lastName: "Cruz",
    email: "ana@example.com",
    phoneNumber: "09171234567",
    createdAt: new Date("2026-10-01T00:00:00Z"),
    password: "$2b$12$secret",
    resetTokenHash: "secret",
    stats: stats({ serviceBookings: 3, completedBookings: 2, totalPaid: mongoose.Types.Decimal128.fromString("9500.50") }),
  });
  assert.equal(customer._id, String(id));
  assert.equal(customer.name, "Ana Cruz");
  assert.equal(customer.isActive, true);
  assert.equal(customer.isRepeat, true);
  assert.equal(customer.stats.totalPaid, 9500.5);
  assert.equal("password" in customer, false);
  assert.equal("resetTokenHash" in customer, false);
  assert.deepEqual(Object.keys(CUSTOMER_FIELDS).sort(), ["createdAt", "email", "firstName", "isActive", "lastName", "phoneNumber"]);
});

test("listCustomers only reads customers and pages after filtering", async () => {
  let pipeline;
  const User = {
    aggregate: async (stages) => {
      pipeline = stages;
      return [{ customers: [{ _id: new mongoose.Types.ObjectId(), firstName: "Ana", lastName: "Cruz", email: "a@x.co", phoneNumber: "09171234567", stats: stats() }], total: [{ count: 41 }] }];
    },
  };
  const result = await listCustomers(User, { search: "ana", filter: "repeat", skip: 20, limit: 10 });
  assert.equal(result.total, 41);
  assert.equal(result.customers[0].name, "Ana Cruz");
  assert.equal(pipeline[0].$match.role, "customer");
  assert.deepEqual(pipeline[1], { $project: CUSTOMER_FIELDS });
  const lookups = pipeline.filter((stage) => stage.$lookup).map((stage) => stage.$lookup.from);
  assert.deepEqual(lookups, ["service_bookings", "visitation_bookings"]);
  const facet = pipeline.at(-1).$facet;
  assert.deepEqual(facet.customers, [{ $skip: 20 }, { $limit: 10 }]);
  const filterIndex = pipeline.findIndex((stage) => stage.$match?.["stats.completedBookings"]);
  assert.ok(filterIndex > pipeline.findIndex((stage) => stage.$lookup), "filter runs after the totals are added");
});

test("listCustomers handles an empty collection", async () => {
  const result = await listCustomers({ aggregate: async () => [{ customers: [], total: [] }] }, { search: "", filter: "all", skip: 0, limit: 10 });
  assert.deepEqual(result, { customers: [], total: 0 });
});

test("customerSummary counts over all customers and defaults to zero", async () => {
  const empty = await customerSummary({ aggregate: async () => [] });
  assert.deepEqual(empty, { totalCustomers: 0, activeAccounts: 0, withBookings: 0, repeatCustomers: 0, newCustomers: 0, newCustomerDays: 30 });
  let pipeline;
  const summary = await customerSummary({
    aggregate: async (stages) => {
      pipeline = stages;
      return [{ totalCustomers: 5, activeAccounts: 4, withBookings: 3, repeatCustomers: 1, newCustomers: 2 }];
    },
  });
  assert.equal(summary.totalCustomers, 5);
  assert.deepEqual(pipeline[0].$match, { role: "customer" });
});

test("findCustomer looks up a customer by id and never an admin", async () => {
  const id = new mongoose.Types.ObjectId();
  let match;
  const missing = await findCustomer({ aggregate: async (stages) => { match = stages[0].$match; return []; } }, String(id));
  assert.equal(missing, null);
  assert.equal(String(match._id), String(id));
  assert.equal(match.role, "customer");
});

test("customerBookingHistory returns a customer's bookings and visits, newest first", async () => {
  const id = new mongoose.Types.ObjectId();
  const calls = [];
  const model = (rows) => ({
    find: (filter, projection) => {
      const query = { sort: (order) => { calls.push({ filter, projection, order }); return query; }, limit: (n) => { calls.at(-1).limit = n; return query; }, lean: async () => rows };
      return query;
    },
  });
  const history = await customerBookingHistory(
    {
      ServiceBooking: model([{ reference: "SB-1", serviceType: "Pond Package", packageSnapshot: { name: "Pond Starter" }, serviceDate: new Date("2027-01-02"), bookingStatus: "Confirmed", paymentStatus: "Unpaid", totalAmount: mongoose.Types.Decimal128.fromString("6500.00"), paidAmount: mongoose.Types.Decimal128.fromString("0.00") }]),
      VisitationBooking: model([{ reference: "VS-1", visitDate: new Date("2027-01-03"), visitType: "Regular", visitorCount: 2, status: "Confirmed" }]),
    },
    String(id),
  );
  assert.equal(history.serviceBookings[0].packageName, "Pond Starter");
  assert.equal(history.serviceBookings[0].totalAmount, 6500);
  assert.equal(history.visits[0].visitorCount, 2);
  for (const call of calls) {
    assert.equal(String(call.filter.customer_id), String(id));
    assert.equal(call.limit, 50);
    assert.equal(Object.values(call.order)[0], -1);
  }
  assert.equal("customerEmail" in calls[0].projection, false, "history does not re-read contact details");
});
