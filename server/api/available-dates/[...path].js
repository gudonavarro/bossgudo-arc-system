import { defineEventHandler, setResponseStatus } from "h3";
import express from "express";
import { getAvailableDateModel } from "../../models/available-date";
import { connectMongoose } from "../../utils/mongoose";
import { createAvailableDateRouter } from "../../utils/available-date-router.js";

const router = createAvailableDateRouter();
const app = express();
app.disable("x-powered-by");
app.use(router);

export default defineEventHandler(async (event) => {
  let availabilityModels;
  try {
    const connection = await connectMongoose(useRuntimeConfig(event));
    availabilityModels = { AvailableDate: getAvailableDateModel(connection) };
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("Calendar database unavailable:", errorName);
    setResponseStatus(event, 503);
    return { error: "The booking calendar is temporarily unavailable." };
  }

  const request = Object.assign(event.node.req, {
    availabilityModels,
    get(name) {
      const value = event.node.req.headers[name.toLowerCase()];
      return Array.isArray(value) ? value.join(", ") : value;
    },
  });
  const routerUrl = (request.url ?? "/").replace(/^\/api\/available-dates/, "");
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
