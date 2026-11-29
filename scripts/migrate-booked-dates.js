import "dotenv/config";
import { getAvailableDateModel } from "../server/models/available-date";
import { getServiceBookingModel } from "../server/models/service-booking";
import { getVisitationBookingModel } from "../server/models/visitation-booking";
import { backfillBookedDates } from "../server/utils/booked-dates-migration.js";
import { closeMongo } from "../server/utils/mongodb";
import { connectMongoose } from "../server/utils/mongoose";

// Usage: npm run migrate:booked-dates [-- --dry-run]
async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const connection = await connectMongoose({
    mongodbUri: process.env.MONGODB_URI || "",
    mongodbDatabase: process.env.MONGODB_DATABASE || "bossgudo_arc",
  });
  const AvailableDate = getAvailableDateModel(connection);
  await AvailableDate.syncIndexes();
  console.log(
    `${dryRun ? "Dry run: checking" : "Reserving"} dates for existing bookings in database "${connection.name}".`,
  );
  const report = await backfillBookedDates(
    {
      AvailableDate,
      ServiceBooking: getServiceBookingModel(connection),
      VisitationBooking: getVisitationBookingModel(connection),
    },
    { dryRun },
  );

  for (const item of report.reserved) {
    console.log(`  ${dryRun ? "would reserve" : "reserved"} ${item.bookingKind} ${item.date} for ${item.reference}`);
  }
  console.log(`Already reserved: ${report.alreadyReserved}`);
  for (const item of report.conflicts) {
    console.log(`  NEEDS REVIEW ${item.reference} (${item.bookingKind} ${item.date}): ${item.reason}`);
  }
}

main()
  .catch((error) => {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("Booked dates migration failed:", errorName);
    process.exitCode = 1;
  })
  .finally(closeMongo);
