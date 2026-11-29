# BOSSGUDO colour palette

This file records the colour audit of the customer website, the admin
dashboard and the authentication pages, and the palette that came out of it.
All colours live in `app/assets/css/main.css`.

## Audit findings

The system already used the daisyUI theme tokens (`primary`, `base-300`,
`success` and so on) for almost every component, so the green identity was
mostly consistent. These were the problems:

| # | Finding | Where |
|---|---------|-------|
| 1 | The brand colours were written out twice, once per theme. The copies had drifted: the admin theme had cooler greys and darker text (`base-200` `#f3f5f4` vs `#f4f6f1`, `base-300` `#dfe5e1` vs `#e2e8de`, `base-content` `#18241d` vs `#1b2a20`, `neutral` `#17221b` vs `#1e2b23`). | `main.css` theme blocks |
| 2 | `secondary` was red, but every place that used it meant "highlight": *Most popular* and *NEW* badges, freebie gift icons, the shrimp icon. There was no supporting green. | Shop, home, booking, admin packages |
| 3 | `accent` was a teal (`#2b7a80`) used only in one admin placeholder gradient. The customer theme already switched that gradient off, so admin and customer package placeholders looked different. | `.pkg-media`, `.pkg-placeholder` |
| 4 | `warning` (`#b7791f`) had a contrast of 3.6:1 against white, below the 4.5:1 needed for small text. This affected warning badges, buttons and `text-warning`. | Status badges, admin stat cards |
| 5 | Text used nine different opacities of the body colour (`/35` to `/80`). Levels `/60` and below fall under 4.5:1 on the page background. | Everywhere |
| 6 | `.muted` was `/65` in admin but overridden to `/70` on the customer site. | `main.css` |
| 7 | Hard-coded colours outside the theme: `#10261a` and `rgba(46,106,67,.45)` on the auth panels, `#e8a39d` on the home page, `#fff` and `rgb(255 255 255 / .7)` in the lightbox, `rgb(255 255 255 / …)` tints in the navbar. | `AuthLayout.vue`, `index.vue`, `main.css`, `SiteHeader.vue` |
| 8 | Tinted icon backgrounds mixed `/10` and `/15` for the same purpose. | Admin stat cards, success screen |
| 9 | Package cards lifted with a shadow on hover in admin, but used a green border on the customer site. | `.pkg-card` |
| 10 | `--color-earth` was defined but never used. | `main.css` |

## Palette

Both themes (`bossgudo` for customers, `bossgudo-admin` for the dashboard) now
read their colours from one set of `--brand-*` variables, so they cannot drift
apart again. The admin theme still has tighter corners; only the colours are
shared.

| Role | Token | Value | Used for |
|------|-------|-------|----------|
| Primary | `primary` | `#2e6a43` | Main buttons, links, active states, focus ring, navbar |
| Secondary | `secondary` | `#1f4d31` | Supporting dark green: secondary elements and featured dark sections (Red Claw section on the home page) |
| Accent | `accent` | `#b3322a` | Red Claw red for highlights: *Most popular*, *NEW*, freebies |
| Accent (on dark) | `accent-soft` | `#e8a39d` | Accent text on dark green or near-black sections |
| Background | `base-200` | `#f4f6f1` | Page background |
| Surface | `base-100` | `#ffffff` | Cards, panels, modals, inputs |
| Border | `base-300` | `#e2e8de` | Borders, dividers, table lines |
| Dark surface | `neutral` | `#1e2b23` | Footer, toast, lightbox backdrop |
| Text | `base-content` | `#1b2a20` | Body text and headings |
| Success | `success` | `#2f7d4c` | Paid, confirmed, available |
| Warning | `warning` | `#9a6614` | Pending, needs attention (darkened from `#b7791f`) |
| Error | `error` | `#b42318` | Rejected, cancelled, form errors |
| Info | `info` | `#2d6a99` | Ongoing, partially paid |

All coloured fills meet 4.5:1 with their white `*-content` text.

### Text levels

Use only these four levels of `text-base-content`:

| Level | Class | Contrast on page background | Use |
|-------|-------|------|-----|
| Primary | `text-base-content` | 13:1 | Headings, body text, values |
| Secondary | `text-base-content/75` (or `.muted`) | 6.3:1 | Descriptions, supporting copy |
| Muted | `text-base-content/65` | 4.7:1 | Hints, captions, labels in small print |
| Disabled | `text-base-content/40` | decorative only | Input icons, disabled items, empty placeholders |

On dark surfaces use the matching `*-content` colour:

- On `neutral` (near-black green) or `secondary` (dark green): full strength, `/90` or `/75`.
- On `primary` (brand green): full strength or `/90`. At `/75` it drops to
  4.4:1, which is too low for small text.

### Tints and states

- Page sections sit on `base-200`. To set a section apart, tint it with
  `bg-primary/5` instead of white. Keep white (`base-100`) for cards and panels.
- Tinted backgrounds for icons use `/10` of the colour. Large soft panels,
  such as the freebie list, use `/5`.
- Overlays on coloured surfaces (hover on the navbar, footer buttons, chat
  header) use the surface's `*-content` colour at `/10` or `/15`, never a raw
  white.
- Hover borders on cards use `border-primary/40`.
- Focus uses the global `primary` outline.
- Disabled controls use daisyUI's built-in disabled styles.
