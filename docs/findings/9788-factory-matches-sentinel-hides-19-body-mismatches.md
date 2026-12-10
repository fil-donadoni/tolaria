---
title: A factory-built trigger's `matches` sentinel still makes 19 cards `incomparable` that differ from their twin outside any closure
discoveredBy: 9788
status: draft
confidence: high
---

**What is wrong.** `roundTripCard` (`convex/oracle/gold.ts`) calls a card
`incomparable` whenever the closure sentinel survives the body strip. Every
factory-built trigger projects its `matches` as that sentinel, so a card with
one is `incomparable` whatever ELSE differs — its effects, its targeting, a
static ability. Issue #9788 made a `factoryHead` difference decisive; a
difference anywhere else on such a card is still hidden.

**Evidence.** On the branch of issue #9788, dropping every function a factory
derived from its `factoryHead` (`matches`, the `condition` / `interveningIf`
wrappers, a `gate`'s `onSelf`) turns 19 cards from `incomparable` into
`mismatch`, and 6 lines of compiler-gap-marked cards into line mismatches. Some
are representational, some are rules differences in production:

- rules (each to confirm against the CR before fixing): Crypt Angel CHOOSES
  its graveyard card where the Oracle (and the twin) TARGETS it; Flickerwisp's
  delayed return reads `$bind1` instead of its captured `$c`; Aura Shards and Reya Dawnbringer take "up to one target"
  where the Oracle says "you may" (target, then may); Spellseeker, Quirion
  Trailblazer, Ranger-Captain of Eos and Stoneforge Mystic always shuffle
  where "you may search … then shuffle" shuffles only on a search; Harvester
  of Misery pumps itself +2/+2 instead of excluding itself ("other
  creatures"); Hunting Drake omits the "on top" position.
- representational: mode ids (Deceiver Exarch, The Mightstone and
  Weakstone), a mode label (Island Sanctuary), `$each.manaValue` vs
  `manaValue: { of }` (Powder Keg), `generic` vs `X` (Legion Extruder), a
  grant vs a host-scoped trigger (Farmstead), the untap restriction as a
  static effect vs a keyword (Goblin Sharpshooter), the shape of a colour
  choice (Quirion Sentinel), a redundant `source` (Sparkcaster), a choice kind
  (Fear of Missing Out), the damaged player named by another reference
  (Wanderlust, Insolence).

Reproduce: in `foldTriggerHeads`, skip every non-`resolve` function key of an
ability carrying `factoryHead`, and replace `gate` by its non-function keys.
Guard C (`compilerRoundTrip.test.ts`) then names the cards and the lines.

**Why it may not deserve its own issue.** Landing the stricter projection
needs every card above to round-trip first (Guard C refuses a new mismatch and
its baseline cannot grow), so the work is the card fixes, which might be
better cut per set beside the ADR 0182 migration that rewrites the same
triggers into descriptors anyway — a migrated card is compared by its head
and loses the sentinel without this change.
