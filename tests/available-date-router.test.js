const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");
const request = require("supertest");
const test = require("node:test");
const { createJiti } = require("jiti");
const { createFakeAvailableDates } = require("./fake-available-dates");

const jiti = createJiti(__filename);
const {
  createAdminAvailableDateRouter,
  createAvailableDateRouter,
  validateAvailabilityInput,
} = jiti("../server/utils/available-date-router.js");

const adminId = "111111111111111111111111";
// Far enough ahead to always be a future date. 2030-01-05 is a Saturday.
const SATURDAY = "2030-01-05";
const MONDAY = "2030-01-07";

function fakeBookings(rows) {
  return {
    find: (filter) => ({
      lean: async () =>
        rows.filter((row) => filter._id.$in.some((id) => String(id) === String(row._id))),
    }),
  };
}

function createApp({ records = [], role = "admin", services = [], visits = [] } = {}) {
  const token = crypto.randomBytes(32).toString("base64url");
  const session = {
    _id: "session-1",
    userId: adminId,
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
  };
  const AvailableDate = createFakeAvailableDates(records);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.availabilityModels = {
      AvailableDate,
      ServiceBooking: fakeBookings(services),
      VisitationBooking: fakeBookings(visits),
    };
    req.authCollections = {
      sessions: { findOne: async () => session },
      users: {
        findOne: async () => ({
          _id: adminId,
          firstName: "Farm",
          lastName: "Owner",
          role,
          isActive: true,
        }),
      },
    };
    next();
  });
  app.use("/api/available-dates", createAvailableDateRouter());
  app.use("/api/admin/available-dates", createAdminAvailableDateRouter());
  const admin = (method, path) =>
    request(app)[method](`/api/admin/available-dates${path}`).set("Cookie", `bossgudo_session=${token}`);
  const publicGet = () => request(app).get("/api/available-dates");
  return { admin, publicGet, AvailableDate };
}

test("validateAvailabilityInput accepts a future weekend and rejects the rest", () => {
  assert.deepEqual(
    validateAvailabilityInput({ kind: "service", date: SATURDAY }, { status: "Closed", reason: " Away " }).value,
    { bookingKind: "service", date: new Date(`${SATURDAY}T00:00:00.000Z`), status: "Closed", reason: "Away" },
  );
  const error = (params, body) => validateAvailabilityInput(params, body).error;
  assert.match(error({ kind: "pond", date: SATURDAY }, { status: "Open" }), /service or visit/);
  assert.match(error({ kind: "visit", date: "2020-01-04" }, { status: "Open" }), /future date/);
  assert.match(error({ kind: "visit", date: MONDAY }, { status: "Open" }), /Saturdays and Sundays/);
  assert.match(error({ kind: "visit", date: SATURDAY }, { status: "Booked" }), /Open or Closed/);
  assert.match(error({ kind: "visit", date: SATURDAY }, { status: "Closed", reason: "x".repeat(301) }), /at most 300/);
});

test("admin closes a date and the public calendar shows it as closed", async () => {
  const { admin, publicGet, AvailableDate } = createApp();

  const closed = await admin("put", `/service/${SATURDAY}`)
    .send({ status: "Closed", reason: "Owner away" })
    .expect(200);
  assert.deepEqual(closed.body.date, {
    bookingKind: "service",
    date: SATURDAY,
    status: "Closed",
    reason: "Owner away",
  });
  assert.equal(String(AvailableDate.records[0].updatedBy), adminId);

  const calendar = await publicGet().expect(200);
  assert.deepEqual(calendar.body, { service: [{ date: SATURDAY, status: "Closed" }], visit: [] });
  assert.equal(calendar.headers["cache-control"], "no-store");
});

test("admin reopens a closed date and it disappears from the closed list", async () => {
  const { admin, publicGet } = createApp({
    records: [{ date: new Date(`${SATURDAY}T00:00:00.000Z`), bookingKind: "visit", status: "Closed", reason: "" }],
  });
  const opened = await admin("put", `/visit/${SATURDAY}`).send({ status: "Open" }).expect(200);
  assert.equal(opened.body.date.status, "Open");
  const calendar = await publicGet().expect(200);
  assert.deepEqual(calendar.body.visit, []);
});

test("admin cannot reopen or close a booked date", async () => {
  const bookingId = new mongoose.Types.ObjectId();
  const { admin, AvailableDate } = createApp({
    records: [{ date: new Date(`${SATURDAY}T00:00:00.000Z`), bookingKind: "service", status: "Booked", bookingId, reason: "" }],
  });
  const reopen = await admin("put", `/service/${SATURDAY}`).send({ status: "Open" }).expect(409);
  assert.match(reopen.body.error, /cannot be reopened/);
  await admin("put", `/service/${SATURDAY}`).send({ status: "Closed" }).expect(409);
  assert.equal(AvailableDate.records[0].status, "Booked");
});

test("admin list shows who booked each date; the public list does not", async () => {
  const bookingId = new mongoose.Types.ObjectId();
  const { admin, publicGet } = createApp({
    records: [
      { date: new Date(`${SATURDAY}T00:00:00.000Z`), bookingKind: "visit", status: "Booked", bookingId, reason: "" },
      { date: new Date("2030-01-06T00:00:00.000Z"), bookingKind: "visit", status: "Closed", reason: "Family event" },
    ],
    visits: [{ _id: bookingId, reference: "VS-20300101-ABCDEF", customerName: "Ana Cruz" }],
  });

  const adminView = await admin("get", "/").expect(200);
  assert.deepEqual(adminView.body.visit, [
    { date: SATURDAY, status: "Booked", reason: "", booking: { reference: "VS-20300101-ABCDEF", customerName: "Ana Cruz" } },
    { date: "2030-01-06", status: "Closed", reason: "Family event", booking: null },
  ]);

  const publicView = await publicGet().expect(200);
  assert.deepEqual(publicView.body.visit, [
    { date: SATURDAY, status: "Booked" },
    { date: "2030-01-06", status: "Closed" },
  ]);
});

test("past dates are left out of the calendar lists", async () => {
  const { publicGet } = createApp({
    records: [{ date: new Date("2020-01-04T00:00:00.000Z"), bookingKind: "service", status: "Closed", reason: "" }],
  });
  const calendar = await publicGet().expect(200);
  assert.deepEqual(calendar.body.service, []);
});

test("only admins can use the calendar controls", async () => {
  const { admin } = createApp({ role: "customer" });
  await admin("get", "/").expect(403);
  await admin("put", `/service/${SATURDAY}`).send({ status: "Closed" }).expect(403);
});

test("bad admin requests are rejected with 400", async () => {
  const { admin } = createApp();
  await admin("put", `/service/${MONDAY}`).send({ status: "Closed" }).expect(400);
  await admin("put", `/pond/${SATURDAY}`).send({ status: "Closed" }).expect(400);
  await admin("put", `/service/${SATURDAY}`).send({ status: "Booked" }).expect(400);
});
