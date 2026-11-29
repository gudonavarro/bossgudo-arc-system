const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const {
  listUnavailableDates,
  releaseDate,
  reserveDate,
  setDateAvailability,
} = jiti("../server/utils/date-availability");
const { HttpError } = jiti("../server/utils/service-booking");
const { backfillBookedDates } = jiti("../server/utils/booked-dates-migration.js");
const { getAvailableDateModel } = jiti("../server/models/available-date");

const SATURDAY = new Date("2030-01-05T00:00:00.000Z");
const SUNDAY = new Date("2030-01-06T00:00:00.000Z");
const objectId = () => new mongoose.Types.ObjectId();

/** Lets other pending operations run, so simultaneous calls interleave. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

function matches(record, filter) {
  return Object.entries(filter).every(([key, condition]) => {
    const value = record[key];
    const same = (a, b) =>
      a instanceof Date ? a.getTime() === b?.getTime?.() : String(a) === String(b);
    if (condition && typeof condition === "object" && !(condition instanceof Date) && !mongoose.isValidObjectId(condition)) {
      if ("$in" in condition) return condition.$in.some((item) => same(item, value));
      if ("$ne" in condition) return !same(condition.$ne, value);
      if ("$gte" in condition) return value >= condition.$gte;
    }
    return value !== undefined && same(condition, value);
  });
}

function duplicateKeyError() {
  return Object.assign(new Error("E11000 duplicate key"), {
    code: 11000,
    keyPattern: { date: 1, bookingKind: 1 },
  });
}

/**
 * In-memory stand-in for the AvailableDate model. Each operation is atomic
 * like a single MongoDB write, and the unique (date, bookingKind) index is
 * enforced, so simultaneous requests behave as they would on the database.
 */
function createFakeAvailableDates(initial = []) {
  const records = initial.map((record) => ({ ...record }));
  const lean = (value) => ({ lean: async () => (value ? { ...value } : null) });
  const exists = (date, bookingKind) =>
    records.some((r) => r.date.getTime() === date.getTime() && r.bookingKind === bookingKind);
  const apply = (record, update) => {
    Object.assign(record, update.$set ?? {});
    for (const key of Object.keys(update.$unset ?? {})) delete record[key];
  };

  return {
    records,
    async create(doc) {
      await tick();
      if (exists(doc.date, doc.bookingKind)) throw duplicateKeyError();
      records.push({ ...doc });
      return doc;
    },
    findOne(filter) {
      return { lean: async () => {
        await tick();
        const found = records.find((r) => matches(r, filter));
        return found ? { ...found } : null;
      } };
    },
    find(filter) {
      const result = records.filter((r) => matches(r, filter));
      return {
        sort: () => ({ lean: async () => result.sort((a, b) => a.date - b.date).map((r) => ({ ...r })) }),
      };
    },
    findOneAndUpdate(filter, update, options = {}) {
      return { lean: async () => {
        await tick();
        const found = records.find((r) => matches(r, filter));
        if (found) {
          apply(found, update);
          return { ...found };
        }
        if (!options.upsert) return null;
        if (exists(filter.date, filter.bookingKind)) throw duplicateKeyError();
        const created = { date: filter.date, bookingKind: filter.bookingKind };
        apply(created, update);
        records.push(created);
        return { ...created };
      } };
    },
    async updateOne(filter, update) {
      await tick();
      const found = records.find((r) => matches(r, filter));
      if (found) apply(found, update);
      return { matchedCount: found ? 1 : 0 };
    },
  };
}

test("reserveDate books a free date and records the booking", async () => {
  const AvailableDate = createFakeAvailableDates();
  const bookingId = objectId();
  await reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId });
  assert.equal(AvailableDate.records.length, 1);
  assert.equal(AvailableDate.records[0].status, "Booked");
  assert.equal(String(AvailableDate.records[0].bookingId), String(bookingId));
});

test("reserveDate claims a date the admin explicitly opened", async () => {
  const AvailableDate = createFakeAvailableDates([
    { date: SATURDAY, bookingKind: "visit", status: "Open", reason: "" },
  ]);
  await reserveDate(AvailableDate, { bookingKind: "visit", date: SATURDAY, bookingId: objectId() });
  assert.equal(AvailableDate.records.length, 1);
  assert.equal(AvailableDate.records[0].status, "Booked");
});

test("reserveDate rejects a booked date", async () => {
  const AvailableDate = createFakeAvailableDates();
  await reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: objectId() });
  await assert.rejects(
    reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: objectId() }),
    (error) => error instanceof HttpError && error.status === 409 && /just been booked/.test(error.message),
  );
});

test("reserveDate never overrides a date the admin closed", async () => {
  const AvailableDate = createFakeAvailableDates([
    { date: SATURDAY, bookingKind: "service", status: "Closed", reason: "Owner away" },
  ]);
  await assert.rejects(
    reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: objectId() }),
    (error) => error.status === 409 && /closed/.test(error.message),
  );
  assert.equal(AvailableDate.records[0].status, "Closed");
});

test("reserveDate can take a closed date for an admin-approved request", async () => {
  const AvailableDate = createFakeAvailableDates([
    { date: SATURDAY, bookingKind: "visit", status: "Closed", reason: "" },
  ]);
  await reserveDate(AvailableDate, {
    bookingKind: "visit",
    date: SATURDAY,
    bookingId: objectId(),
    allowClosed: true,
  });
  assert.equal(AvailableDate.records[0].status, "Booked");
});

test("only one of several simultaneous bookings gets the same date", async () => {
  const AvailableDate = createFakeAvailableDates();
  const attempts = Array.from({ length: 5 }, () =>
    reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: objectId() }),
  );
  const results = await Promise.allSettled(attempts);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected" && r.reason.status === 409).length, 4);
  assert.equal(AvailableDate.records.length, 1);
});

test("simultaneous bookings for an admin-opened date still give it to one", async () => {
  const AvailableDate = createFakeAvailableDates([
    { date: SATURDAY, bookingKind: "visit", status: "Open", reason: "" },
  ]);
  const results = await Promise.allSettled([1, 2, 3].map(() =>
    reserveDate(AvailableDate, { bookingKind: "visit", date: SATURDAY, bookingId: objectId() }),
  ));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
});

test("service and visit calendars are reserved separately", async () => {
  const AvailableDate = createFakeAvailableDates();
  await reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: objectId() });
  await reserveDate(AvailableDate, { bookingKind: "visit", date: SATURDAY, bookingId: objectId() });
  assert.equal(AvailableDate.records.length, 2);
});

test("releaseDate frees only the date held by that booking", async () => {
  const AvailableDate = createFakeAvailableDates();
  const owner = objectId();
  await reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: owner });

  await releaseDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: objectId() });
  assert.equal(AvailableDate.records[0].status, "Booked");

  await releaseDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: owner });
  assert.equal(AvailableDate.records[0].status, "Open");
  assert.equal(AvailableDate.records[0].bookingId, undefined);

  // The released date can be booked again.
  await reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: objectId() });
  assert.equal(AvailableDate.records[0].status, "Booked");
});

test("setDateAvailability closes and reopens a date", async () => {
  const AvailableDate = createFakeAvailableDates();
  const adminId = objectId();
  const closed = await setDateAvailability(AvailableDate, {
    bookingKind: "visit",
    date: SUNDAY,
    status: "Closed",
    reason: "Family event",
    adminId,
  });
  assert.equal(closed.status, "Closed");
  assert.equal(closed.reason, "Family event");
  assert.equal(String(closed.updatedBy), String(adminId));

  const opened = await setDateAvailability(AvailableDate, {
    bookingKind: "visit",
    date: SUNDAY,
    status: "Open",
    adminId,
  });
  assert.equal(opened.status, "Open");
  assert.equal(opened.reason, "");
  assert.equal(AvailableDate.records.length, 1);
});

test("setDateAvailability refuses to reopen or close a booked date", async () => {
  const AvailableDate = createFakeAvailableDates();
  await reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: objectId() });
  for (const status of ["Open", "Closed"]) {
    await assert.rejects(
      setDateAvailability(AvailableDate, { bookingKind: "service", date: SATURDAY, status }),
      (error) => error instanceof HttpError && error.status === 409 && /confirmed booking/.test(error.message),
    );
  }
  assert.equal(AvailableDate.records[0].status, "Booked");
});

test("a booking and an admin closing the same date cannot both win", async () => {
  const AvailableDate = createFakeAvailableDates();
  const results = await Promise.allSettled([
    reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId: objectId() }),
    setDateAvailability(AvailableDate, { bookingKind: "service", date: SATURDAY, status: "Closed" }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(AvailableDate.records.length, 1);
});

test("listUnavailableDates returns closed and booked dates as YYYY-MM-DD", async () => {
  const AvailableDate = createFakeAvailableDates([
    { date: SUNDAY, bookingKind: "service", status: "Closed", reason: "Holiday" },
    { date: SATURDAY, bookingKind: "service", status: "Open", reason: "" },
    { date: SATURDAY, bookingKind: "visit", status: "Closed", reason: "" },
  ]);
  const bookingId = objectId();
  await reserveDate(AvailableDate, { bookingKind: "service", date: SATURDAY, bookingId });

  const dates = await listUnavailableDates(AvailableDate, {
    bookingKind: "service",
    from: new Date("2030-01-01T00:00:00.000Z"),
  });
  assert.deepEqual(dates, [
    { date: "2030-01-05", status: "Booked", reason: "", bookingId },
    { date: "2030-01-06", status: "Closed", reason: "Holiday", bookingId: null },
  ]);
});

test("backfillBookedDates reserves existing bookings and reports clashes", async () => {
  const AvailableDate = createFakeAvailableDates();
  const first = { _id: objectId(), reference: "SB-1", serviceDate: SATURDAY };
  const second = { _id: objectId(), reference: "SB-2", serviceDate: SATURDAY };
  const visit = { _id: objectId(), reference: "VS-1", visitDate: SUNDAY };
  const model = (rows) => ({ find: () => ({ sort: () => ({ lean: async () => rows }) }) });

  const report = await backfillBookedDates(
    { AvailableDate, ServiceBooking: model([first, second]), VisitationBooking: model([visit]) },
    { now: new Date("2029-12-01T00:00:00.000Z") },
  );
  assert.deepEqual(report.reserved.map((r) => r.reference), ["SB-1", "VS-1"]);
  assert.equal(report.conflicts.length, 1);
  assert.equal(report.conflicts[0].reference, "SB-2");

  // Running it again changes nothing.
  const again = await backfillBookedDates(
    { AvailableDate, ServiceBooking: model([first]), VisitationBooking: model([visit]) },
    { now: new Date("2029-12-01T00:00:00.000Z") },
  );
  assert.equal(again.reserved.length, 0);
  assert.equal(again.alreadyReserved, 2);
});

test("AvailableDate model accepts Booked only with a booking id", async () => {
  const connection = mongoose.createConnection();
  const AvailableDate = getAvailableDateModel(connection);
  const missing = new AvailableDate({ date: SATURDAY, bookingKind: "service", status: "Booked" });
  assert.ok(missing.validateSync()?.errors.bookingId);
  const valid = new AvailableDate({
    date: SATURDAY,
    bookingKind: "service",
    status: "Booked",
    bookingId: objectId(),
  });
  assert.equal(valid.validateSync(), undefined);
  const closed = new AvailableDate({ date: SATURDAY, bookingKind: "visit", status: "Closed" });
  assert.equal(closed.validateSync(), undefined);
  await connection.close();
});
