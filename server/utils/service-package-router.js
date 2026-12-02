import express from "express";
import { PACKAGE_CODE_PATTERN } from "../models/service-package";
import { HttpError } from "./service-booking";
import { sendPackageImage } from "./package-image-storage";
import { handlePackageError } from "./admin-service-package-router.js";
import { serializePublicPackage } from "./service-package";
import { publicCustomPondPricing } from "./service-catalog";

/**
 * Public package endpoints for the storefront. Only active packages are
 * visible; no login is required because the Shop page is public.
 */
/** Only the fields the public catalog shows (no audit or staff data). */
const PUBLIC_PACKAGE_FIELDS =
  "code name description category price layers dimensions inclusions featured image sortOrder";
/**
 * The public package list may be reused by the CDN for 60 seconds and then
 * refreshed in the background, so most visits do not reach the database.
 * Browsers still revalidate every time (max-age=0). Booking prices are always
 * recalculated from the database on submission, so this never changes what a
 * customer pays. Calendar, booking and payment responses are never cached.
 */
const PUBLIC_PACKAGE_CACHE = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

function createServicePackageRouter() {
  const router = express.Router();

  router.get("/", async (request, response) => {
    const { ServicePackage } = request.packageModels;
    try {
      const packages = await ServicePackage.find({ status: "Active" })
        .select(PUBLIC_PACKAGE_FIELDS)
        .sort({ sortOrder: 1, name: 1 })
        .lean();
      response.set("Cache-Control", PUBLIC_PACKAGE_CACHE);
      return response.status(200).json({
        packages: packages.map(serializePublicPackage),
        customPondPricing: publicCustomPondPricing(),
      });
    } catch (error) {
      return handlePackageError(response, error, "Package list");
    }
  });

  router.get("/:code/image", async (request, response) => {
    const code = String(request.params.code ?? "").toLowerCase();
    const { connection, ServicePackage } = request.packageModels;
    try {
      if (!PACKAGE_CODE_PATTERN.test(code)) throw new HttpError(400, "Invalid package code.");
      const pkg = await ServicePackage.findOne({ code, status: "Active" }).lean();
      if (!pkg?.image?.fileId) throw new HttpError(404, "Photo not found.");
      const version = String(new Date(pkg.image.uploadedAt).getTime());
      // Versioned links never change content, so they can be cached long-term.
      const cacheControl =
        request.query.v === version
          ? "public, max-age=31536000, immutable"
          : "public, max-age=300";
      await sendPackageImage(response, connection, pkg, { cacheControl });
      return undefined;
    } catch (error) {
      if (response.headersSent || response.destroyed) {
        response.destroy();
        return undefined;
      }
      return handlePackageError(response, error, "Package photo");
    }
  });

  router.use((_request, response) => response.status(404).json({ error: "Not found." }));

  return router;
}

export { PUBLIC_PACKAGE_CACHE, PUBLIC_PACKAGE_FIELDS, createServicePackageRouter };
