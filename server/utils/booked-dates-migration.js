import { reserveDate } from "./date-availability";
import { HttpError } from "./service-booking";

/**
 * Backfills Booked availability records for bookings made before dates were
 * reserved automatically. Only active bookings from today onward are
 * included. When several existing bookings share a date, the earliest one
 * keeps it and the others are reported for the admin to review.
 */

const ACTIVE_SERVICE_STATUSES = ["Pending", "Approved", "Confirmed", "Ongoing"];
const ACTIVE_VISIT_STATUSES = ["Booked", "Approved", "Confirmed"];

function todayInManila(now = new Date()) {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${iso}T00:00:00.000Z`);
}

async function backfillKind(AvailableDate, bookings, bookingKind, { dryRun, report }) {
  const claimedInRun = new Map();
  for (const booking of bookings) {
    const { _id: bookingId, reference, date } = booking;
    const key = date.toISOString().slice(0, 10);
    const existing = await AvailableDate.findOne({ date, bookingKind }).lean(); // NOSONAR: bookings are processed in order
    const heldBy = existing?.status === "Booked" ? String(existing.bookingId) : claimedInRun.get(key);

    if (heldBy === String(bookingId)) {
      report.alreadyReserved += 1;
      continue;
    }
    if (heldBy || existing?.status === "Closed") {
      report.conflicts.push({
        bookingKind,
        reference,
        date: key,
        reason: heldBy ? "date already held by another booking" : "date is closed",
      });
      continue;
    }

    claimedInRun.set(key, String(bookingId));
    if (dryRun) {
      report.reserved.push({ bookingKind, reference, date: key });
      continue;
    }
    try {
      await reserveDate(AvailableDate, { bookingKind, date, bookingId }); // NOSONAR
      report.reserved.push({ bookingKind, reference, date: key });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      report.conflicts.push({ bookingKind, reference, date: key, reason: error.message });
    }
  }
}

/**
 * @param {{ AvailableDate, ServiceBooking, VisitationBooking }} models
 * @param {{ dryRun?: boolean, now?: Date }} options
 */
async function backfillBookedDates(models, { dryRun = false, now = new Date() } = {}) {
  const { AvailableDate, ServiceBooking, VisitationBooking } = models;
  const from = todayInManila(now);
  const report = { reserved: [], alreadyReserved: 0, conflicts: [] };

  const services = await ServiceBooking.find(
    { bookingStatus: { $in: ACTIVE_SERVICE_STATUSES }, serviceDate: { $gte: from } },
    { reference: 1, serviceDate: 1 },
  )
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  await backfillKind(
    AvailableDate,
    services.map((b) => ({ _id: b._id, reference: b.reference, date: b.serviceDate })),
    "service",
    { dryRun, report },
  );

  const visits = await VisitationBooking.find(
    { status: { $in: ACTIVE_VISIT_STATUSES }, visitDate: { $gte: from } },
    { reference: 1, visitDate: 1 },
  )
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  await backfillKind(
    AvailableDate,
    visits.map((v) => ({ _id: v._id, reference: v.reference, date: v.visitDate })),
    "visit",
    { dryRun, report },
  );

  return report;
}

export { ACTIVE_SERVICE_STATUSES, ACTIVE_VISIT_STATUSES, backfillBookedDates };
