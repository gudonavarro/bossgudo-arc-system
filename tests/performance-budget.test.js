/*
 * Performance budget: keeps the site's static files light. These checks run
 * with the normal test suite, so an oversized photo or a removed cache rule
 * is caught before it reaches the live site.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const imagesDir = path.join(root, "public", "images");
const MAX_IMAGE_BYTES = 400 * 1024;

/** Every "/images/..." path written in the app's pages, components and scripts. */
function referencedImages() {
  const files = [
    ...fs.readdirSync(path.join(root, "app", "pages")).map((f) => path.join(root, "app", "pages", f)),
    ...fs.readdirSync(path.join(root, "app", "components")).map((f) => path.join(root, "app", "components", f)),
    path.join(root, "app", "legacy", "script.js"),
    path.join(root, "nuxt.config.mts"),
  ].filter((file) => fs.statSync(file).isFile());
  const names = new Set();
  for (const file of files) {
    for (const match of fs.readFileSync(file, "utf8").matchAll(/\/images\/([A-Za-z0-9._-]+)/g)) {
      names.add(match[1]);
    }
  }
  return names;
}

test(`every site image is at most ${MAX_IMAGE_BYTES / 1024} KB`, () => {
  for (const name of fs.readdirSync(imagesDir)) {
    const size = fs.statSync(path.join(imagesDir, name)).size;
    assert.ok(size <= MAX_IMAGE_BYTES, `${name} is ${Math.round(size / 1024)} KB`);
  }
});

test("photos are WebP, apart from a few known files", () => {
  // The logo stays PNG (it is also the browser tab icon), the GCash QR code
  // stays JPEG (it must scan reliably), and the optional login background
  // photo is not shown on any page. Any new photo should be WebP.
  const allowed = new Set(["boss-gudo-logo.png", "boss-gudo-arc-payment-gcash-qr-code.jpeg", "aquaculture-ponds.jpg"]);
  for (const name of fs.readdirSync(imagesDir)) {
    assert.ok(name.endsWith(".webp") || allowed.has(name), `${name} should be WebP`);
  }
});

test("every image the pages use exists, and no image file is unused", () => {
  const used = referencedImages();
  const present = new Set(fs.readdirSync(imagesDir));
  for (const name of used) assert.ok(present.has(name), `missing image: ${name}`);
  for (const name of present) assert.ok(used.has(name), `unused image: ${name}`);
});

test("fonts are self-hosted and no outside font stylesheet blocks the page", () => {
  const config = fs.readFileSync(path.join(root, "nuxt.config.mts"), "utf8");
  const css = fs.readFileSync(path.join(root, "app", "assets", "css", "main.css"), "utf8");
  assert.doesNotMatch(config, /fonts\.googleapis\.com/);
  assert.match(config, /\/fonts\/inter-latin\.woff2/);
  for (const font of ["inter-latin.woff2", "inter-latin-ext.woff2"]) {
    assert.ok(fs.existsSync(path.join(root, "public", "fonts", font)), font);
    assert.match(css, new RegExp(font.replaceAll(".", "\\.")));
  }
  assert.match(css, /font-display:\s*swap/);
});

test("built files are compressed and static files are cached", () => {
  const config = fs.readFileSync(path.join(root, "nuxt.config.mts"), "utf8");
  assert.match(config, /compressPublicAssets:\s*true/);
  assert.match(config, /"\/fonts\/\*\*"[\s\S]*?max-age=31536000, immutable/);
  assert.match(config, /"\/images\/\*\*"[\s\S]*?max-age=86400/);
});
