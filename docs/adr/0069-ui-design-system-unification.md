# UI design system unification: one button, one banner, one modal, signal tokens

**Values superseded by ADR 0103 (2026-11-08, issue #8725):** the hex token values are dead; the token roles and components stand.

**Status:** Accepted (2026-07-20)

Phase 3 of the UI/UX revamp (spec `docs/superpowers/specs/2026-07-20-ui-ux-revamp-design.md`) collapses the drift the ADR-0007 system accumulated back into its single-palette / single-frame guarantees, and adds the missing token families the audit found hard-coded across 71 files.

Amended by ADR 0101, ADR 0103 (index Status, issue #8699; see `docs/research/adr-audit-2026-11-07.md`).

**Amended 2026-12-16 (issue #11648, PRD issue #11621 § B): the unit of coherence is the surface FORM, not "one modal".** "One modal language" below gave every question the same frame and left its shape free, so each picker grew its own size, footer and way to step aside. A surface now declares exactly one of four forms, and coherence is judged within the form:

1. **Card Menu**: a question about ONE card, anchored to it, opened by a left click.
2. **Board Guidance**: a question answered by acting on the board; the request lives in the controller, nothing covers the board.
3. **Focused Choice**: a question that needs its own space. One container, `FocusedChoice` (`src/components/ui/focused-choice.tsx`): no frame — title, body and footer sit straight on the blurred board (owner ruling on issue #11648) — over one fixed invisible layout box per viewport, a title and subtitle, a free body within the design system, and one fixed footer ("Look at the board" on the left; Cancel, the counter and Confirm on the right). It collapses into the controller, which offers "Back to the choice" on an amber plate (the `pending` button tone, the colour of "the game waits for you"); open or collapsed, the board is look-only.
4. **Dialog outside the game**: `GameDialog`, as decided below.

All four keep the Panel frame, the scrim token and the one Button. Terms: GLOSSARY.md. Which surface takes which form: `docs/guides/design-system-catalogue.md`. Scry and its siblings on the library-order strip are the first choices on the container; the rest migrate under their own issues.

## Decisions

- **Contrast fixes are token edits, verified numerically.** `text-disabled` `#6f6244 → #968a68` (2.78–3.28:1 → ≥4.5:1 on every surface); `danger` as text → existing `danger-strong` (7.99:1) everywhere; new `--color-border-strong: #7d6b42` for control edges (≥3:1, WCAG 1.4.11); input focus is an accent border + ring (8.2:1, was 1.41:1); the dialog scrim went `bg-black/10` → the single `--color-scrim` (black/50); the shadcn popup edge `ring-foreground/10` (1.27:1) → `ring-border-accent/40`. A guard test (`src/__tests__/design-tokens.test.ts`) parses `index.css` and re-derives every ratio so the values can't silently regress.
- **One Button.** `ui/Button` is the single component: cva variants map onto the forged-plate `.btn-tone-*` classes (primary/secondary/destructive/ghost/link). The three retired systems collapse in: raw `.btn-tone-*` buttons (42 uses), shadcn-variant names (`default → primary`, `outline → secondary`), and the board's ad-hoc "Beleren plates" (→ primary/destructive `sm`). Board `ActionButton` is now a thin wrapper. Card-overlay buttons and circle numeral pickers stay bespoke (positioned overlays / card numerals, not standard controls). Disabled state is owned by the component.
- **One inline notice.** `ui/Banner` (tones danger / info / prominent / success / neutral) replaces the 13 copy-pasted banner recipes — including the error banner that existed verbatim in 6 files.
- **One modal language** (as the unit of coherence, superseded by the four surface forms above). Everything converges on the Panel frame (ADR 0007): bug-report moved off plain shadcn onto `GameDialog`; the black-glass pickers (mana/alt-cost/mode/phyrexian, combat panels) and the 15 floating board prompts (60 hand-drawn corner brackets) now render the shared `Panel` frame; scrims use `--color-scrim`; ActionSheet stays as the mobile touch pattern (ADR 0009). GameDialog additionally emulates overlay-click dismissal itself: its popup spans ~90vw/80vh so the backdrop was unreachable and pile browse dialogs (graveyard/library/hand/exile) never closed on overlay click (QA) — a click landing on the popup container now closes it.
- **Signal hues are tokens.** `--color-signal-self(-strong)` (turn/priority/selection), `--color-signal-opponent(-strong)`, `--color-signal-pending(-strong)`, `--color-signal-target(-strong)`, and `--color-combat-1..4` replace the raw emerald/rose/amber/violet/combat-group utilities (ADR 0007's no-chromatic rule; the combat-group hues were removed by issue #11688). Buff/debuff/damage map onto the existing success/danger families. The priority indicator's inline `rgba()` edge glows are now `color-mix` off the tokens.
- **Named z layers.** `--z-hud/sheet/arrows/modal/modal-top/modal-peak` (40/50/60/100/110/120) with matching utility classes replace the flat ladder where `z-100` served 35 consumers and `z-[110]`/`z-[120]` existed only to beat it. Card-internal stacking (0–30) stays bare — it never escapes a card.
- **Dead layer verdicts.** `TitleTreatment` ADOPTED (headlines the game-over dialog, its #597 purpose); `OrnamentalDivider` kept; keyrune kept (user call: the set glyph in `set-filter`); `StatChip` PRUNED (component, `.stat-chip` CSS, tests — the `GameDialog.stats` slot still accepts any node). `bg-surface-2`/`bg-surface-muted` were deleted, never defined: their 6 consumers moved to `surface-elevated`.
- **`/design-system` is a permanent page.** The census (every token with live WCAG ratios, chrome atoms, component variants, retired-vs-current recipes) is kept as the living reference — unlike `/prototype/*` spikes — and is lint-clean production code. Update it when the system changes.

## Considered options

- **Define `bg-surface-2`/`bg-surface-muted` tokens** — rejected: six consumers, all better served by the existing `surface-elevated`; fewer near-duplicate surfaces.
- **Keep two button systems (plate for lobby, shadcn for dialogs)** — rejected: the triplication was the drift; one cva API over the plate classes keeps base-ui behaviour AND one visual language.
- **Migrate all 107 bare z-index values** — rejected: the card-internal band (0–30) is scoped inside cards and never collides; only the board-and-above layers moved to names.
- **Full re-skin of debug tooling** — rejected: `debug/*` is dev tooling, explicitly out of the visual pass.

## Consequences

- New chromatic classes are a code smell the same way ad-hoc hexes were: signal/state colour comes from `signal-*`/`combat-*`/semantic tokens.
- `design-tokens.test.ts` fails CI if a token value drops below its WCAG rung.
- The `/design-system` page must be updated when tokens, chrome, or variants change (AGENTS.md).
- QA follow-ups shipped in the same pass: pile browse dialogs close on overlay click; counter chips use the plate language; declare-attackers draws one gold arrow per attacker to its target (player nameplate or planeswalker, CR 508.1a) with an info banner, and the solo viewer-swap stale-anchor bug (arrows landing on the wrong nameplate) is fixed by bumping the DOM publisher's revision with the seat assignment.
