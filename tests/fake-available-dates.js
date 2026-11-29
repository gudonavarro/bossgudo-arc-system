const mongoose = require("mongoose");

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
    async exists(filter) {
      await tick();
      const found = records.find((r) => matches(r, filter));
      return found ? { _id: found._id ?? 1 } : null;
    },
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

module.exports = { createFakeAvailableDates };
