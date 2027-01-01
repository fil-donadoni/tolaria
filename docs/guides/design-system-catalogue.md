# Design-system catalogue — surface forms, page models, entities

**Read this when the engagement guard reds** (`scripts/__tests__/ui-census.test.ts`,
describe `engagement guard`), or before you build a new surface, page or
control. It is the reference text the guard's failure lines point to: what the
app's UI is built from, and how the guard keeps it that way.

Source of the decisions: PRD issue #11621, sections B (the four forms), E (the
guard and the page models) and I (the entity catalogue). This guide states
them; the PRD argues them.

## The rule in one paragraph

Every UI element is built from the [entity catalogue](#g-entity-catalogue);
every surface that asks the player something declares one of four
[surface forms](#g-surface-form); every non-admin page renders through the
[page models](#g-page-model). The [engagement guard](#g-engagement-guard)
counts every [off-catalogue construct](#g-off-catalogue-construct) per entity
per file; any construct outside the [exception](#g-exception) list reds. The
migration is closed (issue #11634): the guard is a rule, not a ratchet.

## The four surface forms

A [surface](#g-surface) declares exactly one:

| Form               | Declared as      | What it is                                                                                                                                                                                                  |
| ------------------ | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Card Menu          | `card-menu`      | Anchored to the card it concerns; opens on LEFT click (right click is always the card preview); full ability text, never truncated; brace tokens drawn as symbols. Hand cards, pile verbs, modes, costs too |
| Board Guidance     | `board-guidance` | The request lives in the controller pod (with its progress, Done and Cancel); the board highlights what can be picked                                                                                       |
| Focused Choice     | `focused-choice` | One shared central container with no frame, on the blurred board: the ways out on top (Cancel and the Game menu left, "Look at the board `C`" right), title and subtitle right above a body within the design system, and at the bottom the counter over the answers: one or two centred plates, each with a line saying what it does (issue #15260). Space gives the primary one whatever has focus (issue #15417), `N` the other where declining costs nothing. Collapsible into the pod          |
| Out-of-game dialog | `dialog`         | The existing shared modal, outside a game                                                                                                                                                                   |

**How a surface declares its form.** One comment in its file:

```tsx
// surface-form: focused-choice
```

The [guard](#g-engagement-guard) reads it from the raw source and refuses a
declaration that names no known form, names two, or sits in a file that renders
no [surface](#g-surface). The declaration is a claim a reviewer checks against
the table above — it is not a licence: a scry dialog declared `card-menu` is a
wrong declaration, not a migrated surface.

**A pick of cards from a pile is a Focused Choice** (issue #11650): a library
search, the cards looked at or revealed, another player's hand, a graveyard or
exile pick. `CardsPile` takes a `choice` prop for it and renders the cards in
`PilePickChoice` (`src/components/board/pile-pick-choice.tsx`), which hands the
footer its Done / Skip / Shuffle (or Return / Decline for a may-pay's
graveyard leg) and its counter; the picks stay in the shared choice buffer.

**Cancel or the other answer?** (issue #15260) `cancel` takes the question back
with nothing answered and sits on top; what the game goes on from ("Mulligan",
"Decline", "Draw first", "Cast" without the kicker) is the `alternative`, a
plate beside the primary one. Anything else a choice offers belongs in its body.

**A target picked out of a graveyard is one too** (issue #12181):
`GraveyardTargetDialog`, with a tab per eligible graveyard. It has no Confirm
when the last pick is the answer, and an "up to N" trigger is declined only by
its "Choose no target" button.

## The five page models

1. **Page container** — ground, width (`narrow`, `wide` or `full`), padding, and one
   header (title, subtitle, back, actions): `PageContainer`
   (`src/components/ui/page-container.tsx`), whose props are the header's
   slots (`PageHeader`), so a page has exactly one. Its tag is
   `PAGE_MODEL_PRIMITIVES` in `scripts/lib/ui-census.ts`.
2. **Tabs** — the shared tabs for real tabs.
3. **Choice group** — the segmented control for filter pills.
4. **Card tile and deck tile** — one each, with declared size and context
   variants.
5. **Empty, loading and error states** — one form each: `EmptyState`,
   `LoadingState` (placeholders in the shape of what arrives, no text) and
   `ErrorState` (`src/components/ui/`). The empty state centres itself in its
   container: it grows into a flex or grid parent's free space.

A non-admin route module is inside the [page model](#g-page-model) when it, or
a module it imports directly, renders the page container. Admin pages are out
of scope by the PRD's own wording ("every non-admin page"); immersive routes
(the board, the draft room, the deckbuilders) are reasoned
[exceptions](#g-exception).

To see a change to a model, walk its specimen on `/admin/design-system` and
one page that renders it (`bun run check:ui --surface=design-system,<page>`);
the nightly walk covers every page.

## The entity catalogue

One form per entity, variants declared. The shadcn component (base-ui flavour)
wins for structure and behaviour, styled with the project's tokens.

| Entity           | The one form                                                                                                                                        | Declared variants                                                                                                                                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button           | `Button` (`src/components/ui/button.tsx`)                                                                                                           | tones primary, pending (amber: the way back to a collapsed choice), secondary, ghost, destructive; sizes regular (default), small, large; icon-only squares icon-small, icon-regular, icon-large; `keycap` option; on a light tile, `.ground-parchment` on the container |
| Close            | `CloseButton` (`src/components/ui/close-button.tsx`): X icon, ghost small square                                                                    | —                                                                                                                                                                                                                   |
| Text link        | `.text-link` on a real `<a>` / router `Link` (never a button tone)                                                                                  | —                                                                                                                                                                                                                   |
| Dialog           | the shared modal                                                                                                                                    | normal, wide; a full-size choice is not a dialog box: the frameless `FocusedChoice` (`src/components/ui/focused-choice.tsx`; a right click on any card inside it pins the preview in the left dock)                                                                                                                                                             |
| Confirm          | `AlertDialog` (`src/components/ui/alert-dialog.tsx`)                                                                                                | —                                                                                                                                                                                                                   |
| Sheet            | one sheet                                                                                                                                           | side, bottom                                                                                                                                                                                                        |
| Panel / frame    | `Panel` (`src/components/ui/panel.tsx`)                                                                                                             | tones neutral, accent; three densities                                                                                                                                                                              |
| Banner           | `Banner` (`src/components/ui/banner.tsx`)                                                                                                           | danger, info, prominent, success                                                                                                                                                                                    |
| Tooltip          | `Tooltip` (`src/components/ui/tooltip.tsx`)                                                                                                         | `ControlTooltip` for a control; no delay on icon-only, a short delay elsewhere; touch long press opens it                                                                                                           |
| Menu             | one menu row (`src/components/ui/menu-recipes.ts`): `DropdownMenu`, `ContextMenu`, the `Select` list                                                | the Card Menu is its own form: `card-menu.tsx`, opened by `useCardMenu`                                                                                                                                             |
| Popover          | one popover, free content                                                                                                                           | —                                                                                                                                                                                                                   |
| Form controls    | `Input`, `Textarea`, `Select` (`SelectField` for a flat list), `Checkbox`, `Switch`, `Slider`, `RadioGroup`, `NumberStepper` (`src/components/ui/`) | —                                                                                                                                                                                                                   |
| Tabs / segmented | `Tabs` for real tabs; `SegmentedControl` for pill choices                                                                                           | a segment may carry a `hint` (shared tooltip)                                                                                                                                                                       |
| Badge            | `Badge` (`src/components/ui/badge.tsx`)                                                                                                             | status (neutral, danger), count, on-card icon                                                                                                                                                                       |
| Text             | seven named steps, `type-*` (`src/index.css`)                                                                                                       | display, page title, section title, panel title, body, secondary, label                                                                                                                                             |
| Loading          | `Spinner`, `Skeleton`, `Progress` (`src/components/ui/`)                                                                                            | skeleton where the shape is known; spinner only for shapeless waits; spinner sizes `sm`, `default` and `large` (alone in the centre of a big box: a board on its way) |
| Divider          | `Separator` (`src/components/ui/separator.tsx`), on the hairline                                                                                    | the ornamental divider stays for panel titles                                                                                                                                                                       |
| Icons            | the icon library (lucide-react)                                                                                                                     | `size-3`, `size-3.5`, `size-4`, plus the pod's service-icon `size-5`                                                                                                                                                |
| Radius           | three tokens, `rounded-*`                                                                                                                           | control, panel, round                                                                                                                                                                                               |
| Shadow           | three levels, `shadow-*`, discreet intensity (ADR 0103 amendment)                                                                                   | resting, raised, floating                                                                                                                                                                                           |
| Bevel            | one top-lit edge, `inset-shadow-bevel`; composes with any `shadow-*`                                                                                | —                                                                                                                                                                                                                   |
| Motion           | `--motion-*` durations and easings (`src/index.css`)                                                                                                | fast, base, slow, sweep, light, ritual; loops breathe, ambient                                                                                                                                                      |
| Tile response    | `src/lib/surface-response.ts` for a hand-rolled tile or control (`Button` answers on its own)                                                       | press, tile (rest, lift, press)                                                                                                                                                                                     |
| Focus            | the one `:focus-visible` ring (`--focus-ring-*`)                                                                                                    | —                                                                                                                                                                                                                   |
| Disabled         | `control-disabled`, the button's opaque plate                                                                                                       | —                                                                                                                                                                                                                   |
| Card / deck tile | one each                                                                                                                                            | card: size and context; deck: row, shelf                                                                                                                                                                            |

The scale (issue #11625) — text steps, radii, shadows, `tracking-caps` (the one
uppercase letter-spacing), focus ring, disabled recipe — keeps today's values,
except the shadow levels, the bevel and the motion vocabulary, which carry the
style PRD's discreet intensity (issue #11671, ADR 0103 amendment): a one-shot
duration collapses to 1ms under reduced motion, a loop to 0s. Its specimens are
the design-system page's "Catalogue scale" section and its mirrors
`src/lib/catalogue-scale.ts` and `MOTION_TOKENS` (`src/lib/design-tokens.ts`). Nothing under 12 px but the uppercase
label at 11 px; the card corner is not a radius token (it stays
`--card-radius`).

The primitives the app lacked (select, switch, slider, radio, dropdown menu,
tabs, alert dialog, separator, skeleton, progress, spinner) shipped with issue
#11623, each with a specimen in the design-system page's sections 20 and 21;
a raw construct a caller hand-builds is an offender unless it is a listed
[exception](#g-exception).

## What the guard counts

Each entity's predicate, as `scripts/lib/ui-census.ts` states it. The census is
a source scan of `src/**/*.{ts,tsx}` (tests excluded) with comments stripped,
so prose describing a construct never counts as one. It is an approximation by
construction: what a predicate does not see is said beside it.

| Entity               | Counts                                                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `rawButton`          | every `<button` opening tag                                                                                                                  |
| `rawFormControl`     | every `<input`, `<select`, `<textarea` opening tag                                                                                           |
| `handRolledChoice`   | a literal `role="tab"`, `tablist`, `radio` or `radiogroup`, and every use of the `segment-pill` class                                        |
| `nativeTooltip`      | `title=` on an HTML element, or on a shared component that forwards it to the DOM (`Button`, `Badge`, `Input`, `Textarea`, `Link`, triggers) |
| `arbitraryTextSize`  | `text-[…]` holding a size (`10px`, `0.7rem`, `length:`, `clamp(`) — never an arbitrary colour                                                |
| `arbitraryRadius`    | `rounded-[…]` and its side/corner forms                                                                                                      |
| `arbitraryShadow`    | `shadow-[…]` (`drop-shadow-[…]` is a filter, not counted)                                                                                    |
| `glyphIcon`          | an icon glyph (`→ ✕ × ✓ ▾ ▸ ⋯ ↑ ↓ …`) alone in a JSX text node or string literal, or set apart by a space at its edge; `…` never counts      |
| `iconSize`           | a lucide icon sized by `h-*`/`w-*`, `size={…}` or any `size-*` off the one scale                                                             |
| `handRolledFrame`    | a block container whose own class list carries a full border, a radius and a fill — the `Panel`'s three ingredients by hand                  |
| `surfaceWithoutForm` | a [surface](#g-surface) file with no `surface-form:` declaration                                                                             |
| `focusedChoiceOffContainer` | a file declaring `surface-form: focused-choice` that does not render `FocusedChoice` |
| `pageOutsideModel`   | a non-admin route module reaching no page container                                                                                          |

## When the guard reds

Every failure line is the fix. Two cases:

- **An offender** — `src/x.tsx: rawButton 4 — use the shared Button …`. You
  added an [off-catalogue construct](#g-off-catalogue-construct). Use the
  catalogue entity named. Never grow the exception list for new code.
- **A stale or unreasoned [exception](#g-exception)** — remove the entry the
  line names, or give it its reason.

**A construct that must stay** takes an [exception](#g-exception): an entry in
the `exceptions` array of `scripts/lib/ui-catalogue-baseline.json` with
`entity`, `file` and a `reason` saying why this file may keep it (the shared
`Textarea` wraps the native element; an immersive route owns the viewport). An
exception excuses every construct of its entity in its file; one that excuses
nothing reds as stale.

## The final exceptions

The `exceptions` array of `scripts/lib/ui-catalogue-baseline.json` is the whole
list (each entry with its `reason`). They
fall in these families (a few lobby tiles, the auth text buttons and one
lobby `iconSize` are single reasoned entries):

| Family                | Entities                                                                                       | Why it may keep the construct                                                                                                    |
| --------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Shared primitives     | `rawButton`, `rawFormControl`, `arbitraryRadius`, `arbitraryTextSize`, `handRolledFrame`, …    | the module that wraps the native element or writes the raw value for every caller (`Panel`, `Textarea`, `SegmentedControl`, …)   |
| Design-system specimens | every entity                                                                                 | the page shows the off-catalogue recipe or raw value beside the entity on purpose                                                |
| Staff surfaces        | `rawButton`, `arbitraryTextSize`, `handRolledFrame`, `arbitraryRadius`                         | admin, debug, draft-lab and editing tools: dense, not player-facing, outside the page models; a row that is itself the hit target |
| Board chrome          | `rawButton`, `arbitraryTextSize`, `arbitraryRadius`, `arbitraryShadow`, `handRolledFrame`, `glyphIcon` | art tiles (the button is the card face), zone call-to-actions, the pod's own controls, whole-row targets (CR 601.2c)             |
| Immersive routes      | `pageOutsideModel`                                                              | the route owns the whole viewport (board, draft room, deckbuilders)                                                              |

An exception that stops excusing anything reds as stale: delete it. A new one
needs a reason an owner can argue with, never "legacy".

**Lane and cost.** The guard is a vitest file admitted by any `src/**` diff
(`scripts/lib/census-tests.ts`), so it runs in the cheap lane on the diff that
adds an offender; it never runs in `check:ui` and opens no browser.

## Glossary

### <a id="g-engagement-guard"></a>Engagement guard

The static, offline test that counts off-catalogue constructs and refuses any
construct outside an exception; the second half of the UI census
(`scripts/lib/ui-census.ts`).

### <a id="g-entity-catalogue"></a>Entity catalogue

The list of shared UI entities — button, panel, tooltip, form controls, text
steps, radii, shadows, icons, tiles — each with one form and its declared
variants.

### <a id="g-exception"></a>Exception

A reasoned entry excusing one file's constructs of one entity — for the module
that defines a primitive, or a route that owns the whole viewport.

### <a id="g-off-catalogue-construct"></a>Off-catalogue construct

A piece of UI built by hand where the catalogue offers an entity: a raw button,
a native tooltip, an arbitrary size, a hand-made frame.

### <a id="g-page-model"></a>Page model

One of the five shared page patterns (container and header, tabs, choice
group, tiles, states) every non-admin page is built from.

### <a id="g-surface"></a>Surface

A component that asks the player something in a layer of its own: a census
overlay (`GameDialog`, `DialogContent`, `SheetContent`, `ActionSheet`,
`AnchoredPicker`, `CommandDialog`), a `PopoverContent`, a
`ContextMenuContent`, a `CardMenuContent`, or a literal `role="dialog"` / `role="menu"`.

### <a id="g-surface-form"></a>Surface form

One of the four ways a surface may ask: Card Menu, Board Guidance, Focused
Choice, out-of-game dialog.
