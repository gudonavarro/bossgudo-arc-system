import { defineEventHandler, getRequestIP, setResponseStatus } from "h3";
import express from "express";
import { getSessionModel } from "../../../models/session";
import { getUserModel } from "../../../models/user";
import { getFaqModel } from "../../../models/faq.js";
import { createAuthCollections } from "../../../utils/auth-collections";
import { connectMongoose } from "../../../utils/mongoose";
import { createFaqRouter } from "../../../utils/faq-router.js";

const router = createFaqRouter();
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
  let faqModel;
  try {
    const connection = await connectMongoose(useRuntimeConfig(event));
    authCollections = createAuthCollections(
      getUserModel(connection),
      getSessionModel(connection),
    );
    faqModel = getFaqModel(connection);
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("FAQ database unavailable:", errorName);
    setResponseStatus(event, 503);
    return { error: "FAQ data is temporarily unavailable." };
  }

  const request = Object.assign(event.node.req, {
    authCollections,
    faqModel,
    ip: getRequestIP(event) ?? "unknown",
    get(name) {
      const value = event.node.req.headers[name.toLowerCase()];
      return Array.isArray(value) ? value.join(", ") : value;
    },
  });
  // Keep the router path absolute, so "/api/admin/faqs?search=x" becomes
  // "/?search=x" rather than "?search=x", which no route would match.
  const routerUrl = (request.url ?? "/").replace(/^\/api\/admin\/faqs/, "");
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
