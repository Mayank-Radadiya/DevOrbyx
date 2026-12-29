# Design system

Aim: a calm, precise product tool. It feels premium because it is consistent, fast and clear, not because it is decorated. If the product already has a logo or brand colour, keep it, derive the accent from it and record that in `docs/agent/DECISIONS.md`.

## Colour tokens

Use tokens only. No raw hex values in components.

| Token                     | Light     | Dark      |
| ------------------------- | --------- | --------- |
| `bg`                      | `#FFFFFF` | `#0F1217` |
| `surface`                 | `#F6F7F9` | `#171B23` |
| `border` (dividers)       | `#E3E6EB` | `#2A303C` |
| `border-control` (inputs) | `#868E9C` | `#697283` |
| `text`                    | `#161A22` | `#E9ECF2` |
| `text-muted`              | `#586173` | `#9AA4B5` |
| `accent`                  | `#3451D1` | `#8B9DFF` |
| `on-accent`               | `#FFFFFF` | `#0F1217` |
| `success`                 | `#0F7A55` | `#4CC38A` |
| `warning`                 | `#8F5400` | `#E5A84B` |
| `danger`                  | `#C22F45` | `#F2778A` |

The accent marks the primary action, selection and focus. Nothing else.

## Type

- Interface: Geist Sans. Code, IDs and terminal output only: Geist Mono. Self-host both.
- Sizes: 12, 13, 14 (default), 16, 20, 24, 32. Marketing pages may go to 56.
- Weights: 400, 500, 600. Sentence case everywhere.
- Body text stays under 75 characters per line. Numbers in tables use tabular figures.

## Space and shape

- 4px grid: 4, 8, 12, 16, 24, 32, 48, 64.
- Radius by size: controls 6px, panels 10px, dialogs 14px.
- Separate with space first, then a border. Shadows only on things that float (menus, dialogs, toasts).
- Do not put every block in a card. Lists and tables are usually better for dense data.

## Motion

- Hover and press 120ms; menus and popovers 160ms; dialogs and drawers 220ms.
- Enter `cubic-bezier(0.2, 0, 0, 1)`, exit `cubic-bezier(0.4, 0, 1, 1)`.
- Animate only `transform` and `opacity`.
- Motion answers a user action or shows what changed. No decorative loops, no entrance animation on every section.
- Honour `prefers-reduced-motion`.

## Components

Build shared primitives once (button, input, select, dialog, menu, table, tabs, toast, tooltip, skeleton, empty state) on the library the repo already uses. Screens compose them and do not restyle them.

## Every screen has

- Loading: a skeleton shaped like the final layout, so nothing jumps.
- Empty: what belongs here and the one action that creates it.
- Error: what failed and how to retry.
- Success: visible confirmation, using the same verb as the button ("Save" then "Saved").

## Checklist

- [ ] Works at 375, 768, 1280 and 1440px with no horizontal scroll
- [ ] Light and dark both correct
- [ ] Full keyboard use with a visible focus ring
- [ ] Text contrast at least 4.5:1; icon-only buttons have labels
- [ ] All four states above exist
- [ ] No layout shift while loading
