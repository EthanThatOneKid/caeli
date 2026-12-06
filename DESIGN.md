---
version: alpha
name: Caeli
description: The evening sky. A calm, personal place to keep your words and share them with the people you pick.
colors:
  daylight: "#F6F4EF"
  daylight-raised: "#FFFFFF"
  night: "#141A2E"
  dusk: "#5C5F77"
  haze: "#D9D6CE"
  vesper: "#FFB800"
  primary: "{colors.vesper}"
  vesper-deep: "#FF9900"
  on-vesper: "#141A2E"
  error: "#B3261E"
  on-error: "#FFFFFF"
typography:
  thought-lg:
    fontFamily: Source Serif 4
    fontSize: 1.375rem
    fontWeight: "400"
    lineHeight: 1.6
  thought-md:
    fontFamily: Source Serif 4
    fontSize: 1.125rem
    fontWeight: "400"
    lineHeight: 1.6
  headline:
    fontFamily: system-ui
    fontSize: 1.5rem
    fontWeight: "600"
    lineHeight: 1.3
    letterSpacing: -0.01em
  body-md:
    fontFamily: system-ui
    fontSize: 1rem
    fontWeight: "400"
    lineHeight: 1.5
  label-md:
    fontFamily: system-ui
    fontSize: 0.875rem
    fontWeight: "500"
    lineHeight: 1.4
  label-sm:
    fontFamily: system-ui
    fontSize: 0.75rem
    fontWeight: "500"
    lineHeight: 1.4
    letterSpacing: 0.02em
rounded:
  sm: 4px
  md: 8px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 40px
components:
  page:
    backgroundColor: "{colors.daylight}"
    textColor: "{colors.night}"
    typography: "{typography.body-md}"
  thought-card:
    backgroundColor: "{colors.daylight-raised}"
    textColor: "{colors.night}"
    typography: "{typography.thought-md}"
    rounded: "{rounded.md}"
    padding: 24px
  thought-meta:
    textColor: "{colors.dusk}"
    typography: "{typography.label-sm}"
  audience-chip:
    backgroundColor: "{colors.daylight}"
    textColor: "{colors.dusk}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: 4px 12px
  button-primary:
    backgroundColor: "{colors.vesper}"
    textColor: "{colors.on-vesper}"
    typography: "{typography.label-md}"
    rounded: "{rounded.md}"
    padding: 8px 16px
  button-primary-hover:
    backgroundColor: "{colors.vesper-deep}"
    textColor: "{colors.on-vesper}"
  button-secondary:
    backgroundColor: "{colors.daylight-raised}"
    textColor: "{colors.night}"
    typography: "{typography.label-md}"
    rounded: "{rounded.md}"
    padding: 8px 16px
  reply:
    backgroundColor: "{colors.daylight}"
    textColor: "{colors.night}"
    typography: "{typography.thought-md}"
    padding: 16px
  divider:
    backgroundColor: "{colors.haze}"
    height: 1px
  unread-marker:
    backgroundColor: "{colors.vesper}"
    rounded: "{rounded.full}"
    size: 8px
---

## Overview

Caeli is the evening sky: the hour when people gather after the day. It
should feel calm and personal, closer to a letter than a feed. People's own
words are the center of every page, and the interface steps back.

Caeli belongs to the [Andromeda](https://tryandromeda.dev/) family and shares
its logo, [`logo.svg`](https://tryandromeda.dev/logo.svg): a gold star on a
dark circle. The palette takes its gold from that star and its dusk from the
Andromeda site.

## Colors

Daylight comes first. A dark theme can follow later by swapping `daylight`
and `night`; vesper stays the accent in both.

- **Daylight (#F6F4EF):** the warm page background, softer than white.
- **Daylight raised (#FFFFFF):** cards that hold a thought.
- **Night (#141A2E):** deep indigo for text, including every thought.
- **Dusk (#5C5F77):** names, times, audiences, and other quiet details. It is
  the secondary text color of tryandromeda.dev.
- **Haze (#D9D6CE):** hairline borders and dividers.
- **Vesper (#FFB800):** the evening star, gold from the Andromeda logo. It is
  the only color that asks for action. Vesper deep (#FF9900), the logo's
  second gold, is its hover state.

Vesper is a fill, never a text color: gold text on daylight is too faint to
read. Put night text on vesper.

## Typography

Two voices. People's thoughts and replies are set in **Source Serif 4**, so
they read like writing. Everything the interface says (buttons, names,
times, headings) uses the system sans, the same stack tryandromeda.dev uses.

Thoughts get generous line height (1.6). Keep lines between 50 and 75
characters.

## Layout

A single centered column, at most 640px wide, holds the feed and every
thought. Spacing follows a 4px grid: `md` (16px) between elements inside a
card, `lg` (24px) between cards, `xl` (40px) between page sections.

## Elevation & Depth

Almost flat. Cards sit on daylight with a `haze` hairline border and no
shadow. Only menus and dialogs get a soft shadow, because they float above
the page.

## Shapes

Soft 8px corners on cards and buttons, 4px on small inputs, and full pills
for audience chips and the unread dot.

## Motion & Micro-interaction

Quiet. Hover and press changes take 120ms, ease-out. A new thought or reply
that arrives live fades in over 240ms, ease-out. Nothing bounces or slides
across the page, and everything respects `prefers-reduced-motion`.

## Voice & Content Strategy

Quote people exactly, never reworded. The interface speaks plainly and
briefly: "Shared with Mia and Sam," not "Your post has been successfully
delivered!" It never speaks for a person, and it never invents words on
their behalf.

## Components

- **Page** (`page`): daylight background, night text.
- **Thought card** (`thought-card`): a raised card with the thought in serif,
  with `thought-meta` (author, time) above and the audience below.
- **Audience chip** (`audience-chip`): a pill naming who can see a thought.
  Every thought shows one.
- **Buttons** (`button-primary`, `button-secondary`): one vesper button per
  view, for the main action, such as Share. Everything else is secondary.
- **Reply** (`reply`): a serif reply, indented under its thought.
- **Divider** (`divider`): a haze hairline between replies and sections.
- **Unread marker** (`unread-marker`): a small vesper dot beside anything new.

## Do's and Don'ts

- Do show who can see a thought, every time it appears.
- Do keep a person's words exactly as they wrote them.
- Do use vesper for one action per view.
- Don't show public likes, follower counts, or any other score.
- Don't use vesper for text, decoration, or status.
- Don't add a second accent color.
