/*
 * Runs the admin customer queries against a real MongoDB server.
 *
 * Skipped unless MONGODB_TEST_URI is set, for example:
 *   MONGODB_TEST_URI=mongodb://127.0.0.1:27017 npm test
 *
 * Each run creates its own database named bossgudo_test_customers_<random>
 * and drops only that database afterwards. Never point this at a server
 * whose data you cannot afford to have test records added to.
 */
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const mongoose = require("mongoose");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const {
  customerBookingHistory,
  customerSummary,
  findCustomer,
  listCustomers,
} = jiti("../server/utils/admin-customers");
const { getUserModel } = jiti("../server/models/user");
const { getServiceBookingModel } = jiti("../server/models/service-booking");
const { getVisitationBookingModel } = jiti("../server/models/visitation-booking");

const uri = process.env.MONGODB_TEST_URI;
const skip = uri ? false : "set MONGODB_TEST_URI to run against a real MongoDB";
const DAY = 24 * 60 * 60 * 1000;
const money = (text) => mongoose.Types.Decimal128.fromString(text);

let connection;
let User;
let ServiceBooking;
let VisitationBooking;
const ids = {};

async function seed() {
  const now = Date.now();
  const users = [
    { key: "ana", firstName: "Ana", lastName: "Cruz", email: "ana@example.com", phoneNumber: "+639171111111", createdAt: new Date(now - 90 * DAY) },
    { key: "ben", firstName: "Ben", lastName: "Reyes", email: "ben@example.com", phoneNumber: "09172222222", createdAt: new Date(now - 5 * DAY) },
    { key: "cara", firstName: "Cara", lastName: "Lim", email: "cara@example.com", phoneNumber: "09173333333", isActive: false, createdAt: new Date(now - 60 * DAY) },
    { key: "owner", firstName: "Farm", lastName: "Owner", email: "owner@example.com", phoneNumber: "09174444444", role: "admin", createdAt: new Date(now - 200 * DAY) },
  ];
  for (const { key, ...fields } of users) {
    const [created] = await User.collection.insertMany([
      { role: "customer", isActive: true, password: "$2b$12$" + "x".repeat(53), updatedAt: new Date(), ...fields },
    ]).then((result) => Object.values(result.insertedIds));
    ids[key] = created;
  }
  const service = (customer, reference, bookingStatus, paid, createdAt) => ({
    customer_id: ids[customer],
    reference,
    serviceType: "Pond Package",
    packageSnapshot: { code: "pond-starter", name: "Pond Starter", price: money("6500.00") },
    serviceDate: new Date(createdAt.getTime() + 14 * DAY),
    serviceLocation: "General Trias",
    customerName: "x",
    customerEmail: "x@example.com",
    customerPhone: "09170000000",
    bookingStatus,
    paymentStatus: paid === "6500.00" ? "Paid" : "Unpaid",
    totalAmount: money("6500.00"),
    depositAmount: money("3250.00"),
    paidAmount: money(paid),
    createdAt,
  });
  await ServiceBooking.collection.insertMany([
    service("ana", "SB-1", "Completed", "6500.00", new Date(now - 80 * DAY)),
    service("ana", "SB-2", "Completed", "6500.00", new Date(now - 40 * DAY)),
    service("ana", "SB-3", "Confirmed", "0.00", new Date(now - 2 * DAY)),
    service("ben", "SB-4", "Cancelled", "0.00", new Date(now - 1 * DAY)),
  ]);
  await VisitationBooking.collection.insertMany([
    { customer_id: ids.ana, reference: "VS-1", visitDate: new Date(now + 3 * DAY), visitType: "Regular", visitorCount: 2, status: "Confirmed", createdAt: new Date(now - 3 * DAY) },
    { customer_id: ids.cara, reference: "VS-2", visitDate: new Date(now - 10 * DAY), visitType: "Regular", visitorCount: 1, status: "Completed", createdAt: new Date(now - 20 * DAY) },
  ]);
}

test("admin customer queries against a real MongoDB", { skip }, async (t) => {
  const dbName = `bossgudo_test_customers_${crypto.randomBytes(4).toString("hex")}`;
  connection = await mongoose.createConnection(uri, { dbName, serverSelectionTimeoutMS: 5000 }).asPromise();
  assert.ok(connection.name.startsWith("bossgudo_test_customers_"));
  t.after(async () => {
    await connection.dropDatabase();
    await connection.close();
  });
  User = getUserModel(connection);
  ServiceBooking = getServiceBookingModel(connection);
  VisitationBooking = getVisitationBookingModel(connection);
  await seed();
  const page = (query = {}) => listCustomers(User, { search: "", filter: "all", skip: 0, limit: 10, ...query });

  await t.test("lists only customers, newest registration first, with real totals", async () => {
    const { customers, total } = await page();
    assert.equal(total, 3);
    assert.deepEqual(customers.map((c) => c.name), ["Ben Reyes", "Cara Lim", "Ana Cruz"]);
    const ana = customers.find((c) => c.name === "Ana Cruz");
    assert.deepEqual(
      { ...ana.stats, lastBookingAt: undefined },
      { serviceBookings: 3, completedBookings: 2, activeBookings: 1, visits: 1, completedVisits: 0, activeVisits: 1, totalPaid: 13000, lastBookingAt: undefined },
    );
    assert.equal(ana.isRepeat, true);
    assert.doesNotMatch(JSON.stringify(customers), /password|\$2b\$/);
  });

  await t.test("search matches name words, email and either phone format", async () => {
    assert.deepEqual((await page({ search: "ana cruz" })).customers.map((c) => c.name), ["Ana Cruz"]);
    assert.deepEqual((await page({ search: "BEN@example" })).customers.map((c) => c.name), ["Ben Reyes"]);
    assert.deepEqual((await page({ search: "09171111111" })).customers.map((c) => c.name), ["Ana Cruz"]);
    assert.deepEqual((await page({ search: "+639172222222" })).customers.map((c) => c.name), ["Ben Reyes"]);
    assert.equal((await page({ search: "owner" })).total, 0, "admins are never listed");
    assert.equal((await page({ search: ".*" })).total, 0, "regex characters are plain text");
  });

  await t.test("filters use the real booking records", async () => {
    const names = async (filter) => (await page({ filter })).customers.map((c) => c.name).sort();
    assert.deepEqual(await names("repeat"), ["Ana Cruz"]);
    assert.deepEqual(await names("with-bookings"), ["Ana Cruz", "Ben Reyes", "Cara Lim"]);
    assert.deepEqual(await names("inactive"), ["Cara Lim"]);
    await ServiceBooking.collection.deleteOne({ reference: "SB-4" });
    assert.deepEqual(await names("no-bookings"), ["Ben Reyes"]);
  });

  await t.test("pagination pages after filtering", async () => {
    const first = await page({ limit: 2 });
    const second = await page({ skip: 2, limit: 2 });
    assert.equal(first.total, 3);
    assert.equal(first.customers.length, 2);
    assert.equal(second.customers.length, 1);
  });

  await t.test("summary counts all customers", async () => {
    const summary = await customerSummary(User);
    assert.deepEqual(summary, {
      totalCustomers: 3,
      activeAccounts: 2,
      withBookings: 2,
      repeatCustomers: 1,
      newCustomers: 1,
      newCustomerDays: 30,
    });
  });

  await t.test("details and booking history for one customer", async () => {
    const ana = await findCustomer(User, String(ids.ana));
    assert.equal(ana.email, "ana@example.com");
    assert.equal(await findCustomer(User, String(ids.owner)), null, "an admin is not a customer");
    const history = await customerBookingHistory({ ServiceBooking, VisitationBooking }, String(ids.ana));
    assert.deepEqual(history.serviceBookings.map((b) => b.reference), ["SB-3", "SB-2", "SB-1"]);
    assert.equal(history.serviceBookings[0].packageName, "Pond Starter");
    assert.deepEqual(history.visits.map((v) => v.reference), ["VS-1"]);
  });
});
