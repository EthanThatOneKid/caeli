---
version: alpha
name: Caeli
description: The evening sky. A calm, personal place to keep your words and share them with the people you pick.
colors:
  vesper: "#FFB800"
  primary: "{colors.vesper}"
  vesper-deep: "#FF9900"
  on-vesper: "#141A2E"
  vesper-line: "#A86F00"
  error: "#B3261E"
  on-error: "#FFFFFF"
  light:
    page: "#F6F4EF"
    card: "#FFFFFF"
    text: "#141A2E"
    dusk: "#5C5F77"
    haze: "#D9D6CE"
  dark:
    page: "#141A2E"
    card: "#1C2238"
    text: "#F6F4EF"
    dusk: "#ABB2BF"
    haze: "#2E3550"
    error: "#FFB4AB"
    on-error: "#690005"
typography:
  thought-lg:
    fontFamily: Source Serif 4
    fontSize: 1.1875rem
    fontWeight: "400"
    lineHeight: 1.5
  thought-md:
    fontFamily: Source Serif 4
    fontSize: 1.0625rem
    fontWeight: "400"
    lineHeight: 1.5
  headline:
    fontFamily: system-ui
    fontSize: 1.5rem
    fontWeight: "600"
    lineHeight: 1.25
    letterSpacing: -0.01em
  subhead:
    fontFamily: system-ui
    fontSize: 1.125rem
    fontWeight: "600"
    lineHeight: 1.3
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
    fontSize: 0.8125rem
    fontWeight: "500"
    lineHeight: 1.4
    letterSpacing: 0.01em
rounded:
  sm: 4px
  md: 8px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 20px
  xl: 32px
components:
  button-primary:
    backgroundColor: "{colors.vesper}"
    textColor: "{colors.on-vesper}"
    typography: "{typography.label-md}"
    rounded: "{rounded.md}"
    padding: 6px 12px
  button-primary-hover:
    backgroundColor: "{colors.vesper-deep}"
    textColor: "{colors.on-vesper}"
  unread-marker:
    backgroundColor: "{colors.vesper}"
    rounded: "{rounded.full}"
    size: 8px
  unread-marker-edge:
    backgroundColor: "{colors.vesper-line}"
    rounded: "{rounded.full}"
    size: 1px
  page-light:
    backgroundColor: "{colors.light.page}"
    textColor: "{colors.light.text}"
    typography: "{typography.body-md}"
  thought-card-light:
    backgroundColor: "{colors.light.card}"
    textColor: "{colors.light.text}"
    typography: "{typography.thought-md}"
    rounded: "{rounded.md}"
    padding: 12px 16px
  thought-meta-light:
    textColor: "{colors.light.dusk}"
    typography: "{typography.label-sm}"
  audience-chip-light:
    backgroundColor: "{colors.light.page}"
    textColor: "{colors.light.dusk}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.full}"
    padding: 2px 8px
  button-secondary-light:
    backgroundColor: "{colors.light.card}"
    textColor: "{colors.light.text}"
    typography: "{typography.label-md}"
    rounded: "{rounded.md}"
    padding: 6px 12px
  reply-light:
    backgroundColor: "{colors.light.page}"
    textColor: "{colors.light.text}"
    typography: "{typography.thought-md}"
    padding: 8px 12px
  divider-light:
    backgroundColor: "{colors.light.haze}"
    height: 1px
  page-dark:
    backgroundColor: "{colors.dark.page}"
    textColor: "{colors.dark.text}"
    typography: "{typography.body-md}"
  thought-card-dark:
    backgroundColor: "{colors.dark.card}"
    textColor: "{colors.dark.text}"
    typography: "{typography.thought-md}"
    rounded: "{rounded.md}"
    padding: 12px 16px
  thought-meta-dark:
    textColor: "{colors.dark.dusk}"
    typography: "{typography.label-sm}"
  audience-chip-dark:
    backgroundColor: "{colors.dark.page}"
    textColor: "{colors.dark.dusk}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.full}"
    padding: 2px 8px
  button-secondary-dark:
    backgroundColor: "{colors.dark.card}"
    textColor: "{colors.dark.text}"
    typography: "{typography.label-md}"
    rounded: "{rounded.md}"
    padding: 6px 12px
  reply-dark:
    backgroundColor: "{colors.dark.page}"
    textColor: "{colors.dark.text}"
    typography: "{typography.thought-md}"
    padding: 8px 12px
  divider-dark:
    backgroundColor: "{colors.dark.haze}"
    height: 1px
  focus-ring-light:
    backgroundColor: "{colors.vesper-line}"
    height: 2px
  focus-ring-dark:
    backgroundColor: "{colors.vesper}"
    height: 2px
  error-light:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-error}"
    rounded: "{rounded.md}"
  error-dark:
    backgroundColor: "{colors.dark.error}"
    textColor: "{colors.dark.on-error}"
    rounded: "{rounded.md}"
---

## Overview

Caeli is the evening sky: the hour when people gather after the day. It
should feel calm and personal, closer to a letter than a feed. People's own
words are the center of every page, and the interface steps back.

Caeli is built with [Persei](https://github.com/tryandromeda/persei), from the
[Andromeda](https://tryandromeda.dev/) project, and has its own
mark, the **Constellation C**: four stars joined into a C, led by a fifth,
gold evening star. It stands for people connected into a pattern. Its dusk
colors come from the Andromeda site.

- `@public/assets/logo.svg`: night ink, for the light theme.
- `@public/assets/logo-dark.svg`: daylight ink, for the dark theme.
- `@public/assets/favicon.svg`: heavier lines and dots for 32 px and below, where
  the regular mark gets busy. It follows the system theme on its own.

The lead star is always vesper gold, in both themes. Never recolor it, rotate
the mark, or put it on a busy background.

## Colors

Caeli has a light theme and a dark theme, and neither comes first. Each
person's system setting (`prefers-color-scheme`) picks one, and a setting in
Caeli can override it. Every page and component must work in both.

The two themes mirror each other: light is daylight with night text, dark is
night with daylight text. Each theme defines the same five roles under
`colors.light` and `colors.dark`.

| Role | Light | Dark | Use |
| --- | --- | --- | --- |
| `page` | #F6F4EF daylight | #141A2E night | Page background |
| `card` | #FFFFFF | #1C2238 | Cards that hold a thought |
| `text` | #141A2E night | #F6F4EF daylight | All text, including every thought |
| `dusk` | #5C5F77 | #ABB2BF | Names, times, audiences, and other quiet details |
| `haze` | #D9D6CE | #2E3550 | Hairline borders and dividers |

Both dusks are the secondary text colors of tryandromeda.dev, from its light
and dark themes.

Shared by both themes:

- **Vesper (#FFB800):** the evening star. It is
  the only color that asks for action. Vesper deep (#FF9900) is its hover state. Night text (#141A2E) goes on vesper in
  both themes.
- **Error:** for failures only. In light it is #B3261E, with white text on
  it. In dark it is #FFB4AB, with #690005 text on it, because the light red
  is too dark to read on a night card.

Vesper is a fill, never a text color: gold text on the light page is too faint
to read. Keep the rule in dark too, so the two themes behave the same.

Link underlines and the focus ring use **vesper line**: #A86F00 in light, a
darker gold that keeps 3:1 against the page, and vesper itself in dark.

Components that change with the theme come in pairs, such as
`thought-card-light` and `thought-card-dark`. Components without a suffix,
such as `button-primary`, are the same in both.

## Typography

Two voices. People's thoughts and replies are set in **Source Serif 4**, so
they read like writing. Everything the interface says (buttons, names,
times, headings) uses the system sans, the same stack tryandromeda.dev uses.
Caeli serves Source Serif 4 itself (Latin, variable weight), so nobody falls
back to Georgia.

Page titles (headline, 1.5rem) and section headings (subhead, 1.125rem) sit
clearly above body text, so a page reads in order at a glance.

Thoughts get a comfortable line height (1.5). Keep lines between 50 and 75
characters. Headings balance their lines and paragraphs avoid a lone last word
(`text-wrap: balance` and `pretty`).

## Layout

A single centered column, at most 576px wide, holds the feed and every
thought, so lines of text stay near 70 characters. The layout is compact, so more thoughts fit on a screen. Spacing
follows a 4px grid: `sm` (8px) between cards and between elements inside a
card, `md` (12px) for card padding, `lg` (20px) between page sections.

## Elevation & Depth

Almost flat. Cards sit on the page with a `haze` hairline border and no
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

- **Page** (`page-*`): the theme's page color and text.
- **Thought card** (`thought-card-*`): a raised card with the thought in serif,
  with `thought-meta-*` (author, time) above and the audience below.
- **Audience chip** (`audience-chip-*`): a pill naming who can see a thought.
  Every thought shows one.
- **Buttons** (`button-primary`, `button-secondary-*`): one vesper button per
  view, for the main action, such as Share. Everything else is secondary.
- **Reply** (`reply-*`): a serif reply, indented under its thought.
- **Divider** (`divider-*`): a haze hairline between replies and sections.
- **Unread marker** (`unread-marker`): a small vesper dot beside anything new,
  with a 1px vesper-line edge so it keeps 3:1 on the light page. Screen
  readers hear "Waiting for you".

## Do's and Don'ts

- Do show who can see a thought, every time it appears.
- Do keep a person's words exactly as they wrote them.
- Do use vesper for one action per view.
- Do check every page in both themes.
- Don't show public likes, follower counts, or any other score.
- Don't use vesper for text, decoration, or status.
- Don't add a second accent color.
- Don't hard-code a theme's color; use the role from `colors.light` or
  `colors.dark`.
