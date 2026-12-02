# Web performance

This page records what was slow on the site, what was changed, and how much it helped.

## How it was measured

- **Tool:** Lighthouse 12.6 in headless Edge, using the default mobile (slow 4G, 4× CPU slowdown) and desktop settings.
- **Server:** the production build (`npm run build`) run locally with `node .output/server/index.mjs`.
- **Data:** a throwaway test database, never the real one.
- **Pages:** Home, About, Shop and Login. Booking, My Bookings and Admin need a signed-in user, so they were checked by hand in the browser instead.

## Issues found

1. **Large photos.**
   - The About page loaded six full-size PNG photos, 13.4 MB in total.
   - The logo was a 500 px PNG of 239 KB, used at 40–64 px.
2. **Outside fonts.**
   - Inter and Fraunces were loaded from Google Fonts, which blocked the first paint while another server was contacted.
   - Fraunces was barely used.
3. **One big page script on every page.**
   - The 250 KB customer and admin page script was part of the main bundle, so even Home and Login downloaded and parsed it.
   - It was not minified.
4. **Layout shift.**
   - Shop and About start empty and are filled in by the page script, so the footer jumped down when they rendered.
   - CLS was up to 0.32.
5. **Late main photo.**
   - The About page photo was only discovered once the page script ran.
6. **No compression or caching rules for static files.**
   - Fonts and photos had no long cache headers.
   - The Node server sent JS and CSS uncompressed.
7. **Package list.**
   - The public package list was read from MongoDB on every visit, including fields the page never shows.
8. **Database client.**
   - The client used default timeouts, so an unreachable database made requests hang for 30 s on Vercel.

## Changes

| Area | Change |
|---|---|
| Images | About photos and the main photos converted to WebP (13.4 MB → 1.3 MB). Logo resized to 256 px (239 KB → 20 KB). Unused `home-hero-bg.jpg` removed. |
| Fonts | Inter self-hosted as two WOFF2 files with `font-display: swap`, and the main file preloaded. Fraunces removed. |
| Page script | Loaded only on pages that need it (About, Shop, Booking, My Bookings, Admin), and minified at build time. Function names are kept, so the buttons that call them still work. |
| Layout shift | Space is reserved for pages drawn by the page script. |
| About page | Main photo preloaded with high priority. |
| Static files | Brotli/gzip copies of built files. Fonts cached for 1 year, photos for 1 day with background refresh. |
| Package list | Reads only the shown fields. Shared at the edge for 60 s (`s-maxage=60`) and never kept by the browser. Errors are not cached. |
| Database | 8 s server-selection timeout and a pool of 10 connections, suited to serverless functions. |

**What is never cached:**
- Booking availability, bookings, payments and account data still send `no-store`.
- Only the public package list, fonts, photos and built JS/CSS are cached.

## Results

### Mobile

| Page | Score | FCP | LCP | CLS | TBT | Page weight |
|---|---|---|---|---|---|---|
| Home | 56 → **62** | 5.5 s → 2.2 s | 7.5 s → 3.8 s | 0.00 → 0.00 | 297 → 1206 ms | 1387 → 535 KB |
| About | 59 → **68** | 5.2 s → 2.2 s | 11.9 s → 5.1 s | 0.00 → 0.00 | 204 → 427 ms | 9425 → 1292 KB |
| Shop | 44 → **74** | 5.2 s → 2.0 s | 7.2 s → 3.4 s | 0.31 → 0.00 | 210 → 653 ms | 1094 → 334 KB |
| Login | 63 → **88** | 5.2 s → 2.0 s | 6.0 s → 2.7 s | 0.00 → 0.00 | 161 → 307 ms | 1030 → 257 KB |

### Desktop

| Page | Score | FCP | LCP | CLS | TBT | Page weight |
|---|---|---|---|---|---|---|
| Home | 92 → **96** | 1.1 s → 0.7 s | 1.7 s → 1.0 s | 0.01 → 0.00 | 43 → 124 ms | 1902 → 822 KB |
| About | 60 → **97** | 1.0 s → 0.6 s | 4.7 s → 1.2 s | 0.32 → 0.00 | 33 → 44 ms | 14651 → 1737 KB |
| Shop | 93 → **99** | 1.0 s → 0.6 s | 1.2 s → 0.8 s | 0.10 → 0.00 | 24 → 48 ms | 1107 → 342 KB |
| Login | 96 → **100** | 1.0 s → 0.6 s | 1.2 s → 0.7 s | 0.00 → 0.00 | 6 → 60 ms | 1035 → 261 KB |

### Why Total Blocking Time went up

The total amount of script work did not grow. When the old and new builds were compared side by side:
- Home: script time was 840 vs 842 ms, and total main-thread work 4.06 s vs 3.86 s.
- Home: the page became interactive at 4.0 s instead of 8.8 s.
- Shop: the page became interactive at 3.4 s instead of 7.3 s.

TBT only counts work done after the first paint. The page now paints about 3 s sooner, so the same script work now happens after the first paint and is counted. Before, it was hidden behind the slow first paint.

## Guarding the gains

`tests/performance-budget.test.js` runs with `npm test` and fails if:
- a site photo is over 400 KB;
- a new photo is not WebP;
- an image is missing or unused;
- fonts are loaded from Google again;
- compression or the cache rules are removed.

Other tests cover:
- the page script minifier (`tests/legacy-script-minify.test.mjs`);
- the database client options (`tests/mongodb-client.test.js`);
- the package list fields and cache header (`tests/service-package-router.test.js`).

## Remaining work

- **Page script.** The customer and admin page script still builds pages in the browser. On a slow phone that is about 0.7 s of script time plus layout. Rendering these pages as Vue components would be the biggest remaining gain.
- **INP.** Lighthouse lab runs cannot measure Interaction to Next Paint. Check it in Vercel Speed Insights or Chrome UX Report once there is real traffic.
- **Extended Latin font.** This 83 KB font file is needed mainly for the peso sign (₱). Subsetting it to the characters in use would save most of it.
- **Package list delay.** Edits to the package list can take up to about a minute to show on the public Shop page because of the edge cache. Admin pages always read fresh data.
- **Remaining JPEGs.** `aquaculture-ponds.jpg` and the GCash QR code are still JPEG. The QR code is kept as-is so it scans reliably.
