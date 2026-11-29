import { Schema, type Connection, type Model, type Types } from "mongoose";

const BOOKING_KINDS = Object.freeze(["service", "visit"] as const);
/**
 * Availability of one calendar date for one booking kind:
 * - Open: the admin opened the date (weekend dates are open by default).
 * - Closed: the admin closed the date; customers cannot book it.
 * - Booked: a booking holds the date; it cannot be reopened or closed.
 * A date with no record follows the default schedule.
 */
const AVAILABLE_DATE_STATUSES = Object.freeze(["Open", "Closed", "Booked"] as const);

export type BookingKind = (typeof BOOKING_KINDS)[number];
export type AvailableDateStatus = (typeof AVAILABLE_DATE_STATUSES)[number];

export interface AvailableDate {
  date: Date;
  bookingKind: BookingKind;
  status: AvailableDateStatus;
  reason: string;
  /** The service or visitation booking holding the date (Booked only). */
  bookingId?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const availableDateSchema = new Schema<AvailableDate>(
  {
    date: { type: Date, required: true },
    bookingKind: { type: String, enum: BOOKING_KINDS, required: true },
    status: { type: String, enum: AVAILABLE_DATE_STATUSES, required: true },
    reason: { type: String, trim: true, maxlength: 300, default: "" },
    bookingId: {
      type: Schema.Types.ObjectId,
      required(this: AvailableDate) {
        return this.status === "Booked";
      },
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

// One record per date and kind. Reservations rely on this index: when two
// bookings race for the same free date, only one insert can succeed.
availableDateSchema.index({ date: 1, bookingKind: 1 }, { unique: true });
availableDateSchema.index({ bookingKind: 1, status: 1, date: 1 });

function getAvailableDateModel(connection: Connection): Model<AvailableDate> {
  return (
    (connection.models.AvailableDate as Model<AvailableDate> | undefined) ??
    connection.model<AvailableDate>("AvailableDate", availableDateSchema, "available_dates")
  );
}

export { AVAILABLE_DATE_STATUSES, BOOKING_KINDS, getAvailableDateModel };
