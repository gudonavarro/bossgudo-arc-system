import tailwindcss from "@tailwindcss/vite";

export default defineNuxtConfig({
  compatibilityDate: "2026-11-11",
  devtools: { enabled: true },
  css: ["~/assets/css/main.css"],
  devServer: {
    port: 3001,
  },
  vite: {
    plugins: [tailwindcss()],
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
