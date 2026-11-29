import type { Model, Types } from "mongoose";
import type { AvailableDate, AvailableDateStatus, BookingKind } from "../models/available-date";
import { HttpError, getErrorName, isDuplicateKeyError } from "./service-booking";

/**
 * Date availability for the booking calendars.
 *
 * Every calendar date has at most one `available_dates` record per booking
 * kind (a unique index on date + bookingKind). A date without a record
 * follows the default schedule (weekends are open).
 *
 * All writes below are single atomic MongoDB operations, so they stay
 * correct when requests arrive at the same time and do not need a replica
 * set: a conditional update claims an existing record, and the unique index
 * guarantees that only one of several simultaneous inserts can succeed.
 */

type AvailableDateModel = Model<AvailableDate>;

const DATE_TAKEN_MESSAGES = Object.freeze({
  Booked: "That date has just been booked. Please choose another date.",
  Closed: "That date has been closed. Please choose another date.",
});

/** Two attempts cover a record being created between our update and insert. */
const RESERVE_ATTEMPTS = 2;

/** Today in the farm's time zone, as UTC midnight like stored dates. */
function startOfBusinessToday(now = new Date()): Date {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${iso}T00:00:00.000Z`);
}

/** Formats a stored UTC-midnight date as YYYY-MM-DD. */
function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Explains why a date could not be reserved, based on its current record. */
async function dateTakenError(
  AvailableDate: AvailableDateModel,
  bookingKind: BookingKind,
  date: Date,
): Promise<HttpError> {
  const current = await AvailableDate.findOne({ date, bookingKind }).lean();
  const status = current?.status === "Closed" ? "Closed" : "Booked";
  return new HttpError(409, DATE_TAKEN_MESSAGES[status]);
}

/**
 * Marks the date as Booked for one booking. Throws a 409 HttpError when the
 * date is already booked or closed, so two bookings can never hold the same
 * date. `allowClosed` lets an admin-approved special request take a closed
 * date; customer bookings never override a closed date.
 */
async function reserveDate(
  AvailableDate: AvailableDateModel,
  {
    bookingKind,
    date,
    bookingId,
    allowClosed = false,
  }: { bookingKind: BookingKind; date: Date; bookingId: Types.ObjectId; allowClosed?: boolean },
): Promise<void> {
  const claimable: AvailableDateStatus[] = allowClosed ? ["Open", "Closed"] : ["Open"];
  const booked = { status: "Booked" as const, bookingId, reason: "" };

  for (let attempt = 1; attempt <= RESERVE_ATTEMPTS; attempt += 1) {
    // 1. Claim an existing open record. Only one request can match it.
    const claimed = await AvailableDate.findOneAndUpdate( // NOSONAR: attempts must run in order
      { date, bookingKind, status: { $in: claimable } },
      { $set: booked },
      { returnDocument: "after" },
    ).lean();
    if (claimed) return;

    // 2. No claimable record: create one. The unique index rejects the
    //    insert if another request created a record for this date first.
    try {
      await AvailableDate.create({ date, bookingKind, ...booked }); // NOSONAR
      return;
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }
  throw await dateTakenError(AvailableDate, bookingKind, date);
}

/**
 * Frees a date held by the given booking (a failed save, a cancellation or
 * a rejection). Records held by other bookings are never touched.
 */
async function releaseDate(
  AvailableDate: AvailableDateModel,
  { bookingKind, date, bookingId }: { bookingKind: BookingKind; date: Date; bookingId: Types.ObjectId },
): Promise<void> {
  await AvailableDate.updateOne(
    { date, bookingKind, status: "Booked", bookingId },
    { $set: { status: "Open", reason: "" }, $unset: { bookingId: 1 } },
  );
}

/**
 * Reserves the date, then runs `save` to store the booking. If the booking
 * cannot be saved, the date is released again, so a failed submission never
 * leaves a date blocked. `bookingId` must be the _id the booking is saved with.
 */
async function saveWithReservedDate<T>(
  AvailableDate: AvailableDateModel,
  reservation: { bookingKind: BookingKind; date: Date; bookingId: Types.ObjectId; allowClosed?: boolean },
  save: () => Promise<T>,
): Promise<T> {
  await reserveDate(AvailableDate, reservation);
  try {
    return await save();
  } catch (error) {
    try {
      await releaseDate(AvailableDate, reservation);
    } catch (releaseError) {
      console.error("Releasing a date after a failed booking failed:", getErrorName(releaseError));
    }
    throw error;
  }
}

/**
 * Opens or closes a date for an admin. A booked date cannot be changed: the
 * filter skips Booked records, so the upsert's insert hits the unique index
 * and fails instead of overwriting the booking.
 */
async function setDateAvailability(
  AvailableDate: AvailableDateModel,
  {
    bookingKind,
    date,
    status,
    reason = "",
    adminId,
  }: {
    bookingKind: BookingKind;
    date: Date;
    status: "Open" | "Closed";
    reason?: string;
    adminId?: Types.ObjectId | string;
  },
) {
  const changes: Record<string, unknown> = {
    status,
    reason: status === "Closed" ? reason : "",
  };
  if (adminId) changes.updatedBy = adminId;
  try {
    return await AvailableDate.findOneAndUpdate(
      { date, bookingKind, status: { $ne: "Booked" } },
      { $set: changes, $unset: { bookingId: 1 } },
      { returnDocument: "after", upsert: true, runValidators: true },
    ).lean();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(
        409,
        status === "Open"
          ? "This date already has a confirmed booking and cannot be reopened."
          : "This date already has a confirmed booking.",
      );
    }
    throw error;
  }
}

export interface UnavailableDate {
  date: string;
  status: "Closed" | "Booked";
  reason: string;
  bookingId: Types.ObjectId | null;
}

/** Closed and booked dates of one kind from `from` onward, oldest first. */
async function listUnavailableDates(
  AvailableDate: AvailableDateModel,
  { bookingKind, from }: { bookingKind: BookingKind; from: Date },
): Promise<UnavailableDate[]> {
  const records = await AvailableDate.find({
    bookingKind,
    status: { $in: ["Closed", "Booked"] },
    date: { $gte: from },
  })
    .sort({ date: 1 })
    .lean();
  return records.map((record) => ({
    date: toIsoDate(record.date),
    status: record.status as "Closed" | "Booked",
    reason: record.reason ?? "",
    bookingId: record.bookingId ?? null,
  }));
}

export {
  DATE_TAKEN_MESSAGES,
  listUnavailableDates,
  releaseDate,
  reserveDate,
  saveWithReservedDate,
  setDateAvailability,
  startOfBusinessToday,
  toIsoDate,
};
