import { defineNitroPlugin } from "nitropack/runtime";
import { getUserModel } from "../models/user";
import { getAvailableDateModel } from "../models/available-date";
import { getPaymentModel } from "../models/payment";
import { getServiceBookingModel } from "../models/service-booking";
import {
  getServicePackageModel,
  migrateLegacyPackageCategories,
  removeLegacyPackageNameUniqueness,
} from "../models/service-package";
import { getVisitationBookingModel } from "../models/visitation-booking";
import { closeMongo } from "../utils/mongodb";
import { connectMongoose } from "../utils/mongoose";

/**
 * Builds the available_dates indexes and waits for them. Date reservations
 * depend on the unique (date, bookingKind) index to stop two customers from
 * booking the same date, so a failure is reported loudly instead of being
 * left to Mongoose's silent background index build.
 */
async function ensureAvailableDateIndexes(AvailableDate: ReturnType<typeof getAvailableDateModel>) {
  try {
    await AvailableDate.createIndexes();
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error(
      "available_dates unique index could not be created; double bookings are not prevented until it exists. Check the collection for duplicate date records.",
      errorName,
    );
  }
}

export default defineNitroPlugin(async (nitroApp) => {
  const { mongodbUri, mongodbDatabase } = useRuntimeConfig();
  if (!mongodbUri) {
    return;
  }

  try {
    const connection = await connectMongoose({ mongodbUri, mongodbDatabase });
    getUserModel(connection);
    // Registering the models builds their collections' indexes at startup.
    getServiceBookingModel(connection);
    getPaymentModel(connection);
    getVisitationBookingModel(connection);
    await ensureAvailableDateIndexes(getAvailableDateModel(connection));
    const ServicePackage = getServicePackageModel(connection);
    await removeLegacyPackageNameUniqueness(ServicePackage);
    // Older packages were saved as "Pond Package"; they are PVC setups.
    await migrateLegacyPackageCategories(ServicePackage);
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("MongoDB connection failed:", errorName);
  }

  nitroApp.hooks.hook("close", closeMongo);
});
