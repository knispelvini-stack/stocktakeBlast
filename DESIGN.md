# Design — stocktakeBlast

Plan written with the `frontend-design` skill (`.claude/skills/frontend-design`). Read this before
changing how the app looks, and keep it current.

## Brief

- **Subject:** the warehouse and vans of an inflatable-hire company (Blast Entertainment): themed
  banners, jumping castles, blowers, vans going out to parties and coming back.
- **Audience:** warehouse staff and drivers with a handheld scanner, mostly on a phone, often
  in a hurry, in a noisy shed or next to a van; the owner on a laptop checking what's out.
- **Primary job:** scan a van label, then each item, and know at a glance — from arm's length —
  whether it worked. Second: the weekly stocktake. Everything else is records.

## Direction: loading-bay signage

The vocabulary of the subject is road and depot signage: condensed sans-serif lettering,
black-on-hi-vis, green go / amber caution / red stop, ruled forms on clipboards. The app borrows
that, and nothing else: no party balloons, no gradients, no illustration.

### Colour (`:root` in `src/styles.css`)

| Name | Hex | Use |
|---|---|---|
| Concrete | `#E7EAEC` | page background (the shed floor) |
| Paper | `#FFFFFF` | sheets: lists, tables, forms |
| Asphalt | `#1E2327` | text, the idle scan sign, selected states |
| Graphite | `#5A646D` | secondary text |
| Hi-vis | `#FF6A13` | the one accent: primary action fill (with asphalt text), active nav, focus |
| Go / Caution / Stop | `#1A7F37` / `#F2B705` / `#CF2E2E` | scan results and statuses only |

Hi-vis is never used for text on white (fails contrast); it is a fill with asphalt on top, like a
safety vest or a depot sign.

### Type

- **Barlow** for everything people read and click: body, navigation, buttons, section headings
  (400/500/600). **Barlow Semi Condensed 600** only for page titles, the big numbers and the scan
  sign. One family; Barlow was drawn from California highway signs — the subject's own lettering.
- **Restraint (Dec 2026 feedback: "too aggressive, everything bold"):** no 700 weights outside the
  scan sign's moment; condensed type is an accent, not the default. If a screen starts to shout,
  drop a weight before adding anything.
- **JetBrains Mono** only for item codes (`BAN-PAW45-01`): people read them character by character
  and must not confuse 0/O, 1/I. Never for labels or decoration.
- Scale: 15px body (read in a shed), 13px small, 18px section heads, 28px page titles, 34–52px scan
  sign. Sentence case everywhere; no all-caps labels, no tracked-out eyebrows.

### Layout

- **Sheets on concrete, not a card per thing.** A section is a heading on the concrete followed by
  one white sheet with ruled rows. Corners 6px, no drop shadows; separation comes from the
  concrete/paper contrast and 1px rules.
- **Numbers as a board:** the overview counts sit in one ruled strip, not four boxes.
- **Navigation:** a light rail on desktop (paper, rule on the right, hi-vis bar on the active item);
  a bottom bar on phones. The phone top bar is paper, not a dark slab.
- Left-aligned everything except the scan sign, which is centred like a sign.

### Where the boldness goes

One element: **the scan sign** on Load & return. Idle it is an asphalt panel with white condensed
lettering ("Ready to load Van 2") and a thin hi-vis/asphalt hazard edge; after a scan it floods
green, amber or red with a 44–52px condensed result. Everything around it stays quiet.

### Usability rules

- The van being loaded is shown as a context bar ("Loading Van 2 · ABC123"), not buried in a form.
- Long lists are cut to the first few with "Show all N".
- Actions keep one name through a flow: *Load* → "Loaded on Van 2", *Return* → "Returned".
- Errors say what happened and what to do; empty screens say what to do next.

## Review against the generic defaults

- Dropped the navy sidebar + blue accent + identical shadowed cards (the SaaS kit the app had).
- Avoided cream + terracotta, black + acid green and the newspaper look.
- Monospace is kept only where it is functional (codes), not as a "data" decoration.
- Hi-vis orange is justified by the subject (depot safety colour) and used as a fill, not text.
