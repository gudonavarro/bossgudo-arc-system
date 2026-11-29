import { defineEventHandler, getRequestIP, setResponseStatus } from "h3";
import express from "express";
import { getAvailableDateModel } from "../../../models/available-date";
import { getServiceBookingModel } from "../../../models/service-booking";
import { getSessionModel } from "../../../models/session";
import { getUserModel } from "../../../models/user";
import { getVisitationBookingModel } from "../../../models/visitation-booking";
import { createAuthCollections } from "../../../utils/auth-collections";
import { connectMongoose } from "../../../utils/mongoose";
import { createAdminAvailableDateRouter } from "../../../utils/available-date-router.js";

const router = createAdminAvailableDateRouter();
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "20kb" }));
app.use((_request, response, next) => {
  response.set("Cache-Control", "no-store");
  next();
});
app.use(router);

export default defineEventHandler(async (event) => {
  let authCollections;
  let availabilityModels;
  try {
    const connection = await connectMongoose(useRuntimeConfig(event));
    authCollections = createAuthCollections(
      getUserModel(connection),
      getSessionModel(connection),
    );
    availabilityModels = {
      AvailableDate: getAvailableDateModel(connection),
      ServiceBooking: getServiceBookingModel(connection),
      VisitationBooking: getVisitationBookingModel(connection),
    };
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("Calendar database unavailable:", errorName);
    setResponseStatus(event, 503);
    return { error: "The booking calendar is temporarily unavailable." };
  }

  const request = Object.assign(event.node.req, {
    authCollections,
    availabilityModels,
    ip: getRequestIP(event) ?? "unknown",
    get(name) {
      const value = event.node.req.headers[name.toLowerCase()];
      return Array.isArray(value) ? value.join(", ") : value;
    },
  });
  const routerUrl = (request.url ?? "/").replace(/^\/api\/admin\/available-dates/, "");
  request.url = routerUrl.startsWith("/") ? routerUrl : `/${routerUrl}`;
  return new Promise((resolve, reject) => {
    app(request, event.node.res, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
});
