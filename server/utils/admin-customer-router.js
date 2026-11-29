import express from "express";
import { createRequire } from "node:module";
import {
  CUSTOMER_FILTERS,
  customerBookingHistory,
  customerSummary,
  findCustomer,
  listCustomers,
} from "./admin-customers";
import {
  HttpError,
  OBJECT_ID_PATTERN,
  getErrorName,
  paginationMeta,
  parsePagination,
} from "./service-booking";

const require = createRequire(import.meta.url);
const path = require("node:path");
const serverUtilsPath = (fileName) =>
  path.resolve(process.cwd(), "server", "utils", fileName);
const { createAuthenticationMiddleware } = require(
  serverUtilsPath("authenticate.js"),
);

const MAX_SEARCH_LENGTH = 100;
const MAX_PAGE = 1000;
const LIST_PARAMS = ["page", "limit", "search", "filter"];

/**
 * Reads the list query: page, limit, search text and filter. Each value
 * must be given once as plain text (no arrays or objects), so a crafted
 * query string cannot change how the database is searched.
 */
function parseCustomerListQuery(query) {
  for (const key of LIST_PARAMS) {
    if (query[key] !== undefined && typeof query[key] !== "string") {
      return { error: `${key} must be a single value.` };
    }
  }
  const pagination = parsePagination(query);
  if (pagination.error) return pagination;
  if (pagination.value.page > MAX_PAGE) {
    return { error: `Page must be at most ${MAX_PAGE}.` };
  }
  const search = (query.search ?? "").trim();
  if (search.length > MAX_SEARCH_LENGTH) {
    return { error: `Search must be at most ${MAX_SEARCH_LENGTH} characters.` };
  }
  const filter = query.filter === undefined ? "all" : query.filter;
  if (!CUSTOMER_FILTERS.includes(filter)) {
    return { error: `Filter must be one of: ${CUSTOMER_FILTERS.join(", ")}.` };
  }
  return { value: { ...pagination.value, search, filter } };
}

/**
 * Admin customer endpoints. Customers are read from the users collection
 * (role "customer") with totals from their real bookings. Every route
 * requires an administrator session.
 */
/**
 * Error responses for the customer routes. Database details are only
 * logged by name; the admin sees a short, safe message.
 */
function handleCustomerError(response, error, context) {
  if (error instanceof HttpError) {
    return response.status(error.status).json({ error: error.message });
  }
  if (getErrorName(error) === "CastError") {
    return response.status(400).json({ error: "Invalid customer request." });
  }
  console.error(`${context} request failed:`, getErrorName(error));
  return response.status(503).json({ error: "Customer records are temporarily unavailable." });
}

function createAdminCustomerRouter() {
  const router = express.Router();
  const authenticateAdmin = createAuthenticationMiddleware({ requiredRole: "admin" });

  router.use(authenticateAdmin);
  router.use((_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const query = parseCustomerListQuery(request.query);
    if (query.error) {
      return response.status(400).json({ error: query.error });
    }
    const { User } = request.customerModels;
    try {
      const [page, summary] = await Promise.all([
        listCustomers(User, query.value),
        customerSummary(User),
      ]);
      return response.status(200).json({
        customers: page.customers,
        summary,
        pagination: paginationMeta(query.value, page.total),
      });
    } catch (error) {
      return handleCustomerError(response, error, "Admin customer list");
    }
  });

  router.get("/:id", async (request, response) => {
    if (!OBJECT_ID_PATTERN.test(request.params.id)) {
      return response.status(400).json({ error: "Invalid customer id." });
    }
    const { User, ServiceBooking, VisitationBooking } = request.customerModels;
    try {
      const customer = await findCustomer(User, request.params.id);
      if (!customer) {
        return response.status(404).json({ error: "Customer not found." });
      }
      // Booking history is only read for an existing customer account.
      const history = await customerBookingHistory(
        { ServiceBooking, VisitationBooking },
        request.params.id,
      );
      return response.status(200).json({ customer, ...history });
    } catch (error) {
      return handleCustomerError(response, error, "Admin customer lookup");
    }
  });

  router.use((_request, response) => response.status(404).json({ error: "Not found." }));
  return router;
}

export {
  MAX_SEARCH_LENGTH,
  createAdminCustomerRouter,
  handleCustomerError,
  parseCustomerListQuery,
};
