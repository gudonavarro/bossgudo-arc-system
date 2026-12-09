import tailwindcss from "@tailwindcss/vite";
import { minifyLegacyScript } from "./build/minify-legacy-script";

export default defineNuxtConfig({
  compatibilityDate: "2026-11-11",
  devtools: { enabled: true },
  css: ["~/assets/css/main.css"],
  devServer: {
    port: 3001,
  },
  vite: {
    plugins: [tailwindcss(), minifyLegacyScript()],
    optimizeDeps: {
      include: ["@vue/devtools-core"],
    },
  },
  typescript: {
    strict: true,
    typeCheck: false,
  },
  nitro: {
    // Ships gzip and Brotli copies of the built JS, CSS and other static
    // files, so the Node server sends them compressed. (Vercel compresses on
    // its own as well; this keeps other hosts and local runs just as fast.)
    compressPublicAssets: true,
    // The end-to-end test build (tests/e2e/build.mjs) goes to its own folder so it
    // never replaces a normal build.
    ...(process.env.E2E_BUILD ? { output: { dir: ".output-e2e" } } : {}),
  },
  routeRules: {
    // Self-hosted fonts never change in place (a new version gets a new
    // file name), so browsers and the CDN may keep them for a year.
    "/fonts/**": {
      headers: { "cache-control": "public, max-age=31536000, immutable" },
    },
    // Site photos keep their names when replaced, so they are cached for a
    // day and then refreshed in the background (up to a week).
    "/images/**": {
      headers: {
        "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    },
  },
  runtimeConfig: {
    mongodbUri: process.env.MONGODB_URI || "",
    mongodbDatabase:
      process.env.MONGODB_DATABASE || "bossgudo_arc",
    smtpHost: process.env.SMTP_HOST || "smtp.gmail.com",
    smtpPort: Number(process.env.SMTP_PORT || 587),
    smtpUser: process.env.SMTP_USER || "",
    smtpPass: process.env.SMTP_PASS || "",
    smtpFrom: process.env.SMTP_FROM || "",
    passwordResetSecret: process.env.PASSWORD_RESET_SECRET || "",
  },
  app: {
    head: {
      title: "BOSSGUDO A.R.C. AQUA FARM",
      htmlAttrs: { lang: "en", "data-theme": "bossgudo" },
      meta: [
        {
          name: "description",
          content: "Australian Red Claw crayfish services and farm visits.",
        },
        { name: "theme-color", content: "#2e6a43" },
      ],
      link: [
        { rel: "icon", type: "image/png", href: "/images/boss-gudo-logo.png" },
        // Inter is self-hosted (see main.css); start loading the main file
        // early so text switches to it quickly.
        {
          rel: "preload",
          href: "/fonts/inter-latin.woff2",
          as: "font",
          type: "font/woff2",
          crossorigin: "",
        },
      ],
    },
  },
});
