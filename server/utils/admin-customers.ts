import { Types, type Model, type PipelineStage } from "mongoose";
import type { User } from "../models/user";
import { decimalToNumber } from "./money";
import { escapeRegExp } from "./service-booking";

/**
 * Customer queries for the admin dashboard. Customers are the `users`
 * records with role "customer"; their bookings are linked by `customer_id`,
 * so counts always come from the real service and visitation bookings.
 * Only contact and account fields are read; passwords and reset tokens are
 * never selected.
 */

const CUSTOMER_FILTERS = Object.freeze([
  "all",
  "repeat",
  "with-bookings",
  "no-bookings",
  "inactive",
] as const);
export type CustomerFilter = (typeof CUSTOMER_FILTERS)[number];

/** A repeat customer has at least this many completed service bookings. */
const REPEAT_CUSTOMER_COMPLETED = 2;
const ACTIVE_SERVICE_STATUSES = ["Pending", "Approved", "Confirmed", "Ongoing"];
const ACTIVE_VISIT_STATUSES = ["Confirmed", "Booked", "Pending Review", "Approved"];
const MAX_SEARCH_TERMS = 5;
const NEW_CUSTOMER_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Account fields that are safe to show in the dashboard. */
const CUSTOMER_FIELDS = {
  firstName: 1,
  lastName: 1,
  email: 1,
  phoneNumber: 1,
  isActive: 1,
  createdAt: 1,
} as const;

type CustomerModel = Pick<Model<User>, "aggregate">;

/**
 * Search matches every word against name, email or contact number, so
 * "ana cruz" finds Ana Cruz. A number typed as 09... also matches the
 * stored +639... form and the other way round.
 */
function buildCustomerSearchMatch(search: string): Record<string, unknown> {
  const terms = search.trim().split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_TERMS);
  if (terms.length === 0) return {};
  return {
    $and: terms.map((term) => {
      const variants = new Set([term]);
      if (/^09\d*$/.test(term)) variants.add(`+639${term.slice(2)}`);
      if (/^\+639\d*$/.test(term)) variants.add(`09${term.slice(4)}`);
      const patterns = [...variants].map((text) => new RegExp(escapeRegExp(text), "i"));
      return {
        $or: patterns.flatMap((pattern) => [
          { firstName: pattern },
          { lastName: pattern },
          { email: pattern },
          { phoneNumber: pattern },
        ]),
      };
    }),
  };
}

/** Adds booking and visit totals to each customer from the real records. */
function bookingStatsStages(): PipelineStage[] {
  return [
    {
      $lookup: {
        from: "service_bookings",
        localField: "_id",
        foreignField: "customer_id",
        as: "serviceStats",
        pipeline: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              completed: { $sum: { $cond: [{ $eq: ["$bookingStatus", "Completed"] }, 1, 0] } },
              active: { $sum: { $cond: [{ $in: ["$bookingStatus", ACTIVE_SERVICE_STATUSES] }, 1, 0] } },
              totalPaid: { $sum: "$paidAmount" },
              lastBookingAt: { $max: "$createdAt" },
            },
          },
        ],
      },
    },
    {
      $lookup: {
        from: "visitation_bookings",
        localField: "_id",
        foreignField: "customer_id",
        as: "visitStats",
        pipeline: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              completed: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
              active: { $sum: { $cond: [{ $in: ["$status", ACTIVE_VISIT_STATUSES] }, 1, 0] } },
              lastBookingAt: { $max: "$createdAt" },
            },
          },
        ],
      },
    },
    {
      $set: {
        serviceStats: { $ifNull: [{ $first: "$serviceStats" }, {}] },
        visitStats: { $ifNull: [{ $first: "$visitStats" }, {}] },
      },
    },
    {
      $set: {
        "stats.serviceBookings": { $ifNull: ["$serviceStats.total", 0] },
        "stats.completedBookings": { $ifNull: ["$serviceStats.completed", 0] },
        "stats.activeBookings": { $ifNull: ["$serviceStats.active", 0] },
        "stats.visits": { $ifNull: ["$visitStats.total", 0] },
        "stats.completedVisits": { $ifNull: ["$visitStats.completed", 0] },
        "stats.activeVisits": { $ifNull: ["$visitStats.active", 0] },
        "stats.totalPaid": { $ifNull: ["$serviceStats.totalPaid", 0] },
        "stats.lastBookingAt": {
          $max: [
            { $ifNull: ["$serviceStats.lastBookingAt", null] },
            { $ifNull: ["$visitStats.lastBookingAt", null] },
          ],
        },
      },
    },
    { $unset: ["serviceStats", "visitStats"] },
  ];
}

/** Narrows the list after booking totals are known. */
function buildCustomerFilterMatch(filter: CustomerFilter): Record<string, unknown> | null {
  switch (filter) {
    case "repeat":
      return { "stats.completedBookings": { $gte: REPEAT_CUSTOMER_COMPLETED } };
    case "with-bookings":
      return { $or: [{ "stats.serviceBookings": { $gt: 0 } }, { "stats.visits": { $gt: 0 } }] };
    case "no-bookings":
      return { "stats.serviceBookings": 0, "stats.visits": 0 };
    case "inactive":
      return { isActive: false };
    default:
      return null;
  }
}

export interface CustomerStats {
  serviceBookings: number;
  completedBookings: number;
  activeBookings: number;
  visits: number;
  completedVisits: number;
  activeVisits: number;
  totalPaid: number;
  lastBookingAt: Date | null;
}

export interface CustomerRow {
  _id: Types.ObjectId;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  isActive?: boolean;
  createdAt?: Date;
  stats: Omit<CustomerStats, "totalPaid"> & { totalPaid: unknown };
}

/** Shapes a customer for the admin API; only safe fields are included. */
function serializeCustomer(row: CustomerRow) {
  const stats = row.stats;
  return {
    _id: String(row._id),
    firstName: row.firstName,
    lastName: row.lastName,
    name: `${row.firstName} ${row.lastName}`.trim(),
    email: row.email,
    phoneNumber: row.phoneNumber,
    isActive: row.isActive !== false,
    createdAt: row.createdAt ?? null,
    stats: {
      serviceBookings: stats.serviceBookings,
      completedBookings: stats.completedBookings,
      activeBookings: stats.activeBookings,
      visits: stats.visits,
      completedVisits: stats.completedVisits,
      activeVisits: stats.activeVisits,
      totalPaid: decimalToNumber(stats.totalPaid as never) ?? 0,
      lastBookingAt: stats.lastBookingAt ?? null,
    },
    isRepeat: stats.completedBookings >= REPEAT_CUSTOMER_COMPLETED,
  };
}

export interface CustomerListQuery {
  search: string;
  filter: CustomerFilter;
  skip: number;
  limit: number;
}

/** One page of customers, newest registrations first, with the total count. */
async function listCustomers(User: CustomerModel, { search, filter, skip, limit }: CustomerListQuery) {
  const filterMatch = buildCustomerFilterMatch(filter);
  const [result] = await User.aggregate([
    { $match: { role: "customer", ...buildCustomerSearchMatch(search) } },
    { $project: CUSTOMER_FIELDS },
    ...bookingStatsStages(),
    ...(filterMatch ? [{ $match: filterMatch }] : []),
    { $sort: { createdAt: -1, _id: -1 } },
    {
      $facet: {
        customers: [{ $skip: skip }, { $limit: limit }],
        total: [{ $count: "count" }],
      },
    },
  ]);
  return {
    customers: (result?.customers ?? []).map(serializeCustomer),
    total: result?.total?.[0]?.count ?? 0,
  };
}

/** Totals for the stat cards, over all customers (not the current filter). */
async function customerSummary(User: CustomerModel, now = new Date()) {
  const since = new Date(now.getTime() - NEW_CUSTOMER_DAYS * DAY_MS);
  const [summary] = await User.aggregate([
    { $match: { role: "customer" } },
    { $project: CUSTOMER_FIELDS },
    ...bookingStatsStages(),
    {
      $group: {
        _id: null,
        totalCustomers: { $sum: 1 },
        activeAccounts: { $sum: { $cond: [{ $ne: ["$isActive", false] }, 1, 0] } },
        withBookings: {
          $sum: {
            $cond: [
              { $or: [{ $gt: ["$stats.serviceBookings", 0] }, { $gt: ["$stats.visits", 0] }] },
              1,
              0,
            ],
          },
        },
        repeatCustomers: {
          $sum: { $cond: [{ $gte: ["$stats.completedBookings", REPEAT_CUSTOMER_COMPLETED] }, 1, 0] },
        },
        newCustomers: { $sum: { $cond: [{ $gte: ["$createdAt", since] }, 1, 0] } },
      },
    },
  ]);
  return {
    totalCustomers: summary?.totalCustomers ?? 0,
    activeAccounts: summary?.activeAccounts ?? 0,
    withBookings: summary?.withBookings ?? 0,
    repeatCustomers: summary?.repeatCustomers ?? 0,
    newCustomers: summary?.newCustomers ?? 0,
    newCustomerDays: NEW_CUSTOMER_DAYS,
  };
}

/** The most bookings and visits returned in one customer's history. */
const HISTORY_LIMIT = 50;

type HistoryModel = { find: Model<unknown>["find"] };

/**
 * A customer's service bookings and farm visits, newest date first. Only
 * the fields the admin history needs are read.
 */
async function customerBookingHistory(
  { ServiceBooking, VisitationBooking }: { ServiceBooking: HistoryModel; VisitationBooking: HistoryModel },
  id: string,
) {
  const customerId = new Types.ObjectId(id);
  const [services, visits] = await Promise.all([
    ServiceBooking.find(
      { customer_id: customerId },
      {
        reference: 1,
        serviceType: 1,
        "packageSnapshot.name": 1,
        serviceDate: 1,
        bookingStatus: 1,
        paymentStatus: 1,
        totalAmount: 1,
        paidAmount: 1,
        createdAt: 1,
      },
    )
      .sort({ serviceDate: -1, _id: -1 })
      .limit(HISTORY_LIMIT)
      .lean(),
    VisitationBooking.find(
      { customer_id: customerId },
      { reference: 1, visitDate: 1, visitType: 1, visitorCount: 1, status: 1, createdAt: 1 },
    )
      .sort({ visitDate: -1, _id: -1 })
      .limit(HISTORY_LIMIT)
      .lean(),
  ]);
  return {
    serviceBookings: (services as Record<string, any>[]).map((booking) => ({
      reference: booking.reference,
      serviceType: booking.serviceType,
      packageName: booking.packageSnapshot?.name ?? booking.serviceType,
      serviceDate: booking.serviceDate,
      bookingStatus: booking.bookingStatus,
      paymentStatus: booking.paymentStatus,
      totalAmount: decimalToNumber(booking.totalAmount) ?? 0,
      paidAmount: decimalToNumber(booking.paidAmount) ?? 0,
      createdAt: booking.createdAt ?? null,
    })),
    visits: (visits as Record<string, any>[]).map((visit) => ({
      reference: visit.reference,
      visitDate: visit.visitDate,
      visitType: visit.visitType,
      visitorCount: visit.visitorCount,
      status: visit.status,
      createdAt: visit.createdAt ?? null,
    })),
  };
}

/** One customer with totals, or null when no customer has this id. */
async function findCustomer(User: CustomerModel, id: string) {
  const [row] = await User.aggregate([
    { $match: { _id: new Types.ObjectId(id), role: "customer" } },
    { $project: CUSTOMER_FIELDS },
    ...bookingStatsStages(),
  ]);
  return row ? serializeCustomer(row) : null;
}

export {
  CUSTOMER_FIELDS,
  CUSTOMER_FILTERS,
  HISTORY_LIMIT,
  REPEAT_CUSTOMER_COMPLETED,
  buildCustomerFilterMatch,
  buildCustomerSearchMatch,
  customerBookingHistory,
  customerSummary,
  findCustomer,
  listCustomers,
  serializeCustomer,
};
