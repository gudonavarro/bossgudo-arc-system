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
  OBJECT_ID_PATTERN,
  handleRouteError,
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

/** Reads the list query: page, limit, search text and filter. */
function parseCustomerListQuery(query) {
  const pagination = parsePagination(query);
  if (pagination.error) return pagination;
  const search = typeof query.search === "string" ? query.search : "";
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
      return handleRouteError(response, error, "Admin customer list");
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
      return handleRouteError(response, error, "Admin customer lookup");
    }
  });

  router.use((_request, response) => response.status(404).json({ error: "Not found." }));
  return router;
}

export { createAdminCustomerRouter, parseCustomerListQuery };
