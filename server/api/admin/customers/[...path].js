import { defineEventHandler, getRequestIP, setResponseStatus } from "h3";
import express from "express";
import { getServiceBookingModel } from "../../../models/service-booking";
import { getSessionModel } from "../../../models/session";
import { getUserModel } from "../../../models/user";
import { getVisitationBookingModel } from "../../../models/visitation-booking";
import { createAuthCollections } from "../../../utils/auth-collections";
import { connectMongoose } from "../../../utils/mongoose";
import { createAdminCustomerRouter } from "../../../utils/admin-customer-router.js";

const router = createAdminCustomerRouter();
const app = express();
app.disable("x-powered-by");
app.use((_request, response, next) => {
  response.set("Cache-Control", "no-store");
  next();
});
app.use(router);

export default defineEventHandler(async (event) => {
  let authCollections;
  let customerModels;
  try {
    const connection = await connectMongoose(useRuntimeConfig(event));
    const User = getUserModel(connection);
    authCollections = createAuthCollections(User, getSessionModel(connection));
    customerModels = {
      User,
      ServiceBooking: getServiceBookingModel(connection),
      VisitationBooking: getVisitationBookingModel(connection),
    };
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("Customer database unavailable:", errorName);
    setResponseStatus(event, 503);
    return { error: "Customer records are temporarily unavailable." };
  }

  const request = Object.assign(event.node.req, {
    authCollections,
    customerModels,
    ip: getRequestIP(event) ?? "unknown",
    get(name) {
      const value = event.node.req.headers[name.toLowerCase()];
      return Array.isArray(value) ? value.join(", ") : value;
    },
  });
  const routerUrl = (request.url ?? "/").replace(/^\/api\/admin\/customers/, "");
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
