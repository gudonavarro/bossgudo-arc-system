import express from "express";
import { createRequire } from "node:module";
import { BOOKING_KINDS } from "../models/available-date";
import {
  listUnavailableDates,
  setDateAvailability,
  startOfBusinessToday,
} from "./date-availability";
import {
  handleRouteError,
  isWeekendDate,
  parseFutureServiceDate,
} from "./service-booking";

const require = createRequire(import.meta.url);
const path = require("node:path");
const serverUtilsPath = (fileName) =>
  path.resolve(process.cwd(), "server", "utils", fileName);
const { createAuthenticationMiddleware } = require(
  serverUtilsPath("authenticate.js"),
);

const ADMIN_STATUSES = ["Open", "Closed"];
const MAX_REASON_LENGTH = 300;

/**
 * Validates an admin request to open or close one date. Only future
 * Saturdays and Sundays are on the booking calendars, so only those can be
 * changed.
 */
function validateAvailabilityInput(params, body) {
  if (!BOOKING_KINDS.includes(params.kind)) {
    return { error: "Calendar must be service or visit." };
  }
  const date = parseFutureServiceDate(params.date, { label: "Date" });
  if (date.error) return date;
  if (!isWeekendDate(date.value)) {
    return { error: "Only Saturdays and Sundays can be opened or closed." };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Provide the new date status." };
  }
  if (!ADMIN_STATUSES.includes(body.status)) {
    return { error: "Status must be Open or Closed." };
  }
  let reason = "";
  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== "string" || body.reason.trim().length > MAX_REASON_LENGTH) {
      return { error: `Reason must be text of at most ${MAX_REASON_LENGTH} characters.` };
    }
    reason = body.reason.trim();
  }
  return {
    value: { bookingKind: params.kind, date: date.value, status: body.status, reason },
  };
}

/** Closed and booked dates for both calendars, from today onward. */
async function unavailableByKind(AvailableDate) {
  const from = startOfBusinessToday();
  const [service, visit] = await Promise.all(
    BOOKING_KINDS.map((bookingKind) => listUnavailableDates(AvailableDate, { bookingKind, from })),
  );
  return { service, visit };
}

/**
 * Public calendar data. Customers only need to know which dates they cannot
 * pick, so booking ids and admin notes are left out.
 */
function createAvailableDateRouter() {
  const router = express.Router();

  router.get("/", async (request, response) => {
    const { AvailableDate } = request.availabilityModels;
    try {
      const dates = await unavailableByKind(AvailableDate);
      const strip = (list) => list.map(({ date, status }) => ({ date, status }));
      response.set("Cache-Control", "no-store");
      return response.status(200).json({
        service: strip(dates.service),
        visit: strip(dates.visit),
      });
    } catch (error) {
      return handleRouteError(response, error, "Calendar availability");
    }
  });

  router.use((_request, response) => response.status(404).json({ error: "Not found." }));
  return router;
}

/** Adds the booking reference and customer to each booked date. */
async function withBookingDetails(dates, Model) {
  const ids = dates.filter((d) => d.bookingId).map((d) => d.bookingId);
  const bookings = ids.length
    ? await Model.find({ _id: { $in: ids } }, { reference: 1, customerName: 1 }).lean()
    : [];
  const byId = new Map(bookings.map((b) => [String(b._id), b]));
  return dates.map(({ bookingId, ...rest }) => {
    const booking = bookingId ? byId.get(String(bookingId)) : null;
    return {
      ...rest,
      booking: booking ? { reference: booking.reference, customerName: booking.customerName } : null,
    };
  });
}

/** Admin calendar controls: view every closed or booked date, open or close dates. */
function createAdminAvailableDateRouter() {
  const router = express.Router();
  const authenticateAdmin = createAuthenticationMiddleware({ requiredRole: "admin" });

  router.use(authenticateAdmin);
  router.use((_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const { AvailableDate, ServiceBooking, VisitationBooking } = request.availabilityModels;
    try {
      const dates = await unavailableByKind(AvailableDate);
      const [service, visit] = await Promise.all([
        withBookingDetails(dates.service, ServiceBooking),
        withBookingDetails(dates.visit, VisitationBooking),
      ]);
      return response.status(200).json({ service, visit });
    } catch (error) {
      return handleRouteError(response, error, "Admin calendar availability");
    }
  });

  router.put("/:kind/:date", async (request, response) => {
    const validation = validateAvailabilityInput(request.params, request.body);
    if (validation.error) {
      return response.status(400).json({ error: validation.error });
    }
    const { AvailableDate } = request.availabilityModels;
    const { bookingKind, date, status, reason } = validation.value;
    try {
      const record = await setDateAvailability(AvailableDate, {
        bookingKind,
        date,
        status,
        reason,
        adminId: request.authUser.id,
      });
      return response.status(200).json({
        date: {
          bookingKind,
          date: record.date.toISOString().slice(0, 10),
          status: record.status,
          reason: record.reason ?? "",
        },
      });
    } catch (error) {
      return handleRouteError(response, error, "Calendar date update");
    }
  });

  router.use((_request, response) => response.status(404).json({ error: "Not found." }));
  return router;
}

export {
  createAdminAvailableDateRouter,
  createAvailableDateRouter,
  validateAvailabilityInput,
};
