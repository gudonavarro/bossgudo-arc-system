const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");
const request = require("supertest");
const test = require("node:test");
const { createJiti } = require("jiti");
const { createFakeAvailableDates } = require("./fake-available-dates");

const jiti = createJiti(__filename);
const { getServiceBookingModel } = jiti("../server/models/service-booking");
const { getVisitationBookingModel } = jiti("../server/models/visitation-booking");
const { createServiceBookingRouter } = jiti("../server/utils/service-booking-router.js");
const { createVisitationBookingRouter } = jiti("../server/utils/visitation-booking-router.js");
const { createAdminServiceBookingRouter } = jiti("../server/utils/admin-service-booking-router.js");
const { createAdminVisitationBookingRouter } = jiti("../server/utils/admin-visitation-booking-router.js");

// 2030-01-05 is a Saturday, 2030-01-06 a Sunday, 2030-01-08 a Tuesday.
const SATURDAY = "2030-01-05";
const SUNDAY = "2030-01-06";
const TUESDAY = "2030-01-08";
const asDate = (iso) => new Date(`${iso}T00:00:00.000Z`);

const fieldValue = (doc, key) => (typeof doc.get === "function" ? doc.get(key) : doc[key]);
function matches(doc, filter) {
  return Object.entries(filter).every(([key, condition]) => {
    const value = fieldValue(doc, key);
    const same = (a, b) => (a instanceof Date ? a.getTime() === new Date(b).getTime() : String(a) === String(b));
    if (condition && typeof condition === "object" && "$in" in condition) {
      return condition.$in.some((item) => same(value, item));
    }
    return same(value, condition);
  });
}

/** A real Mongoose model (validation runs) whose saves go to an array. */
function inMemoryModel(Model, { failSave = () => false } = {}) {
  const store = [];
  Model.exists = async (filter) => (store.some((doc) => matches(doc, filter)) ? { _id: 1 } : null);
  Model.prototype.save = async function save() {
    await this.validate();
    if (failSave(this)) throw Object.assign(new Error("write failed"), { name: "MongoNetworkError" });
    if (!store.includes(this)) store.push(this);
    return this;
  };
  return store;
}

const pondPackage = {
  code: "pond-starter",
  name: "Pond Starter",
  description: "A starter pond.",
  category: "Pond Package",
  layers: "1 layer",
  dimensions: "2 m × 2 m",
  inclusions: [],
  price: mongoose.Types.Decimal128.fromString("6500.00"),
};

function createApp({ records = [], failServiceSave = () => false } = {}) {
  const connection = mongoose.createConnection();
  const ServiceBooking = getServiceBookingModel(connection);
  const VisitationBooking = getVisitationBookingModel(connection);
  const services = inMemoryModel(ServiceBooking, { failSave: failServiceSave });
  const visits = inMemoryModel(VisitationBooking);
  const AvailableDate = createFakeAvailableDates(records);
  const ServicePackage = { findOne: () => ({ lean: async () => pondPackage }) };

  // Each cookie maps to a different signed-in user.
  const users = new Map();
  const signIn = (role, id = new mongoose.Types.ObjectId().toString()) => {
    const token = crypto.randomBytes(32).toString("base64url");
    users.set(crypto.createHash("sha256").update(token).digest("hex"), {
      _id: id,
      firstName: "Ana",
      lastName: "Cruz",
      email: `${id}@example.com`,
      phoneNumber: "09171234567",
      role,
      isActive: true,
    });
    return `bossgudo_session=${token}`;
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.bookingModels = { connection, ServiceBooking, AvailableDate, ServicePackage };
    req.visitationModels = { VisitationBooking, AvailableDate };
    req.authCollections = {
      sessions: {
        findOne: async ({ tokenHash }) =>
          users.has(tokenHash)
            ? { _id: "s", userId: users.get(tokenHash)._id, tokenHash, expiresAt: new Date(Date.now() + 60_000), createdAt: new Date() }
            : null,
      },
      users: { findOne: async ({ _id }) => [...users.values()].find((u) => String(u._id) === String(_id)) ?? null },
    };
    next();
  });
  app.use("/api/service-bookings", createServiceBookingRouter());
  app.use("/api/visitation-bookings", createVisitationBookingRouter());
  app.use("/api/admin/service-bookings", createAdminServiceBookingRouter());
  app.use("/api/admin/visitation-bookings", createAdminVisitationBookingRouter());

  const bookService = (cookie, serviceDate = SATURDAY) =>
    request(app)
      .post("/api/service-bookings")
      .set("Cookie", cookie)
      .send({ serviceType: "Pond Package", packageId: "pond-starter", serviceDate, serviceLocation: "General Trias, Cavite" });
  const bookVisit = (cookie, visitDate = SATURDAY, extra = {}) =>
    request(app)
      .post("/api/visitation-bookings")
      .set("Cookie", cookie)
      .send({ visitType: "Regular", visitDate, visitorCount: 2, customerEmail: "ana@example.com", ...extra });

  return { app, services, visits, AvailableDate, ServiceBooking, VisitationBooking, signIn, bookService, bookVisit };
}

const recordFor = (AvailableDate, kind, iso) =>
  AvailableDate.records.find((r) => r.bookingKind === kind && r.date.getTime() === asDate(iso).getTime());

test("a service booking is confirmed on submission and reserves its date", async () => {
  const { services, AvailableDate, signIn, bookService } = createApp();
  const response = await bookService(signIn("customer")).expect(201);

  assert.equal(response.body.booking.bookingStatus, "Confirmed");
  assert.equal(response.body.booking.paymentStatus, "Unpaid");
  assert.deepEqual(
    services[0].statusHistory.map((entry) => entry.status),
    ["Pending", "Confirmed"],
  );
  const record = recordFor(AvailableDate, "service", SATURDAY);
  assert.equal(record.status, "Booked");
  assert.equal(String(record.bookingId), String(services[0]._id));
});

test("another customer cannot book a service date that is already booked", async () => {
  const { services, signIn, bookService } = createApp();
  await bookService(signIn("customer")).expect(201);
  const second = await bookService(signIn("customer")).expect(409);
  assert.match(second.body.error, /booked/);
  assert.equal(services.length, 1);
});

test("a service booking cannot take a date the admin closed", async () => {
  const { services, AvailableDate, signIn, bookService } = createApp({
    records: [{ date: asDate(SATURDAY), bookingKind: "service", status: "Closed", reason: "" }],
  });
  const response = await bookService(signIn("customer")).expect(409);
  assert.match(response.body.error, /closed/);
  assert.equal(services.length, 0);
  assert.equal(recordFor(AvailableDate, "service", SATURDAY).status, "Closed");
});

test("a failed booking save leaves the date available", async () => {
  let fail = true;
  const { services, AvailableDate, signIn, bookService } = createApp({ failServiceSave: () => fail });
  await bookService(signIn("customer")).expect(503);
  assert.equal(services.length, 0);
  assert.notEqual(recordFor(AvailableDate, "service", SATURDAY)?.status, "Booked");

  fail = false;
  await bookService(signIn("customer")).expect(201);
  assert.equal(recordFor(AvailableDate, "service", SATURDAY).status, "Booked");
});

test("simultaneous service bookings for one date: only one succeeds", async () => {
  const { services, signIn, bookService } = createApp();
  const responses = await Promise.all(
    Array.from({ length: 4 }, () => bookService(signIn("customer"))),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409, 409, 409]);
  assert.equal(services.length, 1);
});

test("a deposit can be paid on a booking confirmed at submission", async () => {
  const { app, signIn, bookService } = createApp();
  const cookie = signIn("customer");
  const created = await bookService(cookie).expect(201);
  // The route reaches the receipt check, which means the booking status was
  // accepted for a deposit payment.
  const payment = await request(app)
    .post(`/api/service-bookings/${created.body.booking.reference}/payments`)
    .set("Cookie", cookie)
    .send({ paymentTarget: "deposit", amount: "3250.00", gcashReference: "ABC123" });
  assert.equal(payment.status, 400);
  assert.match(payment.body.error, /receipt/i);
});

test("a regular visit is confirmed on submission and reserves its date", async () => {
  const { visits, AvailableDate, signIn, bookVisit } = createApp();
  const response = await bookVisit(signIn("customer")).expect(201);
  assert.equal(response.body.visit.status, "Confirmed");
  const record = recordFor(AvailableDate, "visit", SATURDAY);
  assert.equal(record.status, "Booked");
  assert.equal(String(record.bookingId), String(visits[0]._id));
});

test("visits follow the same rules: booked and closed dates are refused", async () => {
  const { visits, signIn, bookVisit } = createApp({
    records: [{ date: asDate(SUNDAY), bookingKind: "visit", status: "Closed", reason: "" }],
  });
  await bookVisit(signIn("customer")).expect(201);
  const taken = await bookVisit(signIn("customer")).expect(409);
  assert.match(taken.body.error, /booked/);
  const closed = await bookVisit(signIn("customer"), SUNDAY).expect(409);
  assert.match(closed.body.error, /closed/);
  assert.equal(visits.length, 1);
});

test("simultaneous visits for one date: only one succeeds", async () => {
  const { visits, signIn, bookVisit } = createApp();
  const responses = await Promise.all([1, 2, 3].map(() => bookVisit(signIn("customer"))));
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409, 409]);
  assert.equal(visits.length, 1);
});

test("a service booking and a visit on the same date do not block each other", async () => {
  const { signIn, bookService, bookVisit } = createApp();
  await bookService(signIn("customer")).expect(201);
  await bookVisit(signIn("customer")).expect(201);
});

test("a special-date request waits for review and does not reserve the date", async () => {
  const { AvailableDate, signIn, bookVisit } = createApp();
  const response = await bookVisit(signIn("customer"), TUESDAY, {
    visitType: "Special",
    specialRequestReason: "Weekday visit for a school group",
  }).expect(201);
  assert.equal(response.body.visit.status, "Pending Review");
  assert.equal(AvailableDate.records.length, 0);
});

test("cancelling a service booking frees its date for other customers", async () => {
  const { app, services, AvailableDate, ServiceBooking, signIn, bookService } = createApp();
  await bookService(signIn("customer")).expect(201);
  ServiceBooking.findOne = async (filter) => services.find((doc) => matches(doc, filter)) ?? null;

  const adminCookie = signIn("admin");
  await request(app)
    .patch(`/api/admin/service-bookings/${services[0].reference}/status`)
    .set("Cookie", adminCookie)
    .send({ status: "Cancelled" })
    .expect(200);
  assert.equal(recordFor(AvailableDate, "service", SATURDAY).status, "Open");
  await bookService(signIn("customer")).expect(201);
});

test("the admin cannot start a confirmed service before the deposit is verified", async () => {
  const { app, services, ServiceBooking, signIn, bookService } = createApp();
  await bookService(signIn("customer")).expect(201);
  ServiceBooking.findOne = async (filter) => services.find((doc) => matches(doc, filter)) ?? null;
  const response = await request(app)
    .patch(`/api/admin/service-bookings/${services[0].reference}/status`)
    .set("Cookie", signIn("admin"))
    .send({ status: "Ongoing" })
    .expect(409);
  assert.match(response.body.error, /deposit/);
});

/** Lets the admin visitation routes run their chained queries on the store. */
function enableAdminVisitQueries(VisitationBooking, visits) {
  const chain = (resolve) => {
    const query = { select: () => query, populate: () => query, lean: async () => resolve() };
    return query;
  };
  VisitationBooking.findOne = (filter) =>
    chain(() => visits.find((doc) => matches(doc, filter))?.toObject() ?? null);
  VisitationBooking.findOneAndUpdate = (filter, update) =>
    chain(() => {
      const doc = visits.find((item) => matches(item, filter));
      if (!doc) return null;
      doc.set(update.$set);
      doc.statusHistory.push(update.$push.statusHistory);
      return doc.toObject();
    });
}

test("cancelling a visit frees its date", async () => {
  const { app, visits, AvailableDate, VisitationBooking, signIn, bookVisit } = createApp();
  await bookVisit(signIn("customer")).expect(201);
  enableAdminVisitQueries(VisitationBooking, visits);
  await request(app)
    .patch(`/api/admin/visitation-bookings/${visits[0].reference}/status`)
    .set("Cookie", signIn("admin"))
    .send({ status: "Cancelled" })
    .expect(200);
  assert.equal(recordFor(AvailableDate, "visit", SATURDAY).status, "Open");
});

test("approving a special-date request reserves the date, even a closed one", async () => {
  const { app, visits, AvailableDate, VisitationBooking, signIn, bookVisit } = createApp({
    records: [{ date: asDate(SUNDAY), bookingKind: "visit", status: "Closed", reason: "" }],
  });
  await bookVisit(signIn("customer"), SUNDAY, {
    visitType: "Special",
    specialRequestReason: "Only free on this Sunday",
  }).expect(201);
  enableAdminVisitQueries(VisitationBooking, visits);
  await request(app)
    .patch(`/api/admin/visitation-bookings/${visits[0].reference}/status`)
    .set("Cookie", signIn("admin"))
    .send({ status: "Approved" })
    .expect(200);
  const record = recordFor(AvailableDate, "visit", SUNDAY);
  assert.equal(record.status, "Booked");
  assert.equal(String(record.bookingId), String(visits[0]._id));
});

test("a special-date request cannot be approved for a date already booked", async () => {
  const otherBooking = new mongoose.Types.ObjectId();
  const { app, visits, AvailableDate, VisitationBooking, signIn, bookVisit } = createApp({
    records: [{ date: asDate(TUESDAY), bookingKind: "visit", status: "Booked", bookingId: otherBooking, reason: "" }],
  });
  await bookVisit(signIn("customer"), TUESDAY, {
    visitType: "Special",
    specialRequestReason: "Weekday visit",
  }).expect(201);
  enableAdminVisitQueries(VisitationBooking, visits);
  const response = await request(app)
    .patch(`/api/admin/visitation-bookings/${visits[0].reference}/status`)
    .set("Cookie", signIn("admin"))
    .send({ status: "Approved" })
    .expect(409);
  assert.match(response.body.error, /booked/);
  assert.equal(visits[0].status, "Pending Review");
  assert.equal(String(recordFor(AvailableDate, "visit", TUESDAY).bookingId), String(otherBooking));
});
