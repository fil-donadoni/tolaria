# How many cards of a real list enable each goal (ADR 0192, Amendment I)

> **Measured at `a8ec4b4f8` (2026-12-17)**, with the script this note ships.

## The question

Amendment I turned the Capability rows into families of goals. Before any
family is admitted into the Generated Vector, it asks for a reading on real
lists, Amulet Titan among them: how many cards of each list enable each goal?
A goal nearly every card enables says nothing.

## Method

`bun run capability:goals` (`scripts/lib/capability-goals.ts`). It reads every
deck-list Target of `data/targets.json`, 56 main decks: 31 Premodern, 20
Modern, 5 Pioneer. It counts copies, not distinct cards, because a `cap`
column counts the cards in a zone; lands are in the total. Both sides are
read, because the side that can saturate is the one that meets the goal, and
on `cheat` and `trigger` that is the payoff (any creature card is what Animate
Dead asks for).

A count is a lower bound where a card could not be read. The report names those
cards. The Pioneer lists suffer most: several of their cards are outside the
catalogue.

## Result

**No goal is enabled by nearly every card of any list.** The widest enabler
share is 63% (`cheap-spell`, in Stiflenought); among the families of issue
#13073 it is 60% (`in-graveyard.any`, in Samwise Combo). The median list puts
22% of its cards on that side. So no enabler side is ruled out by this
reading.

**The `cheat` payoffs mostly repeat what the vector already knows.** They are
the card types under another name: every creature card, every artifact card,
every nonland permanent card. `cheat.permanent-from-*.payoff` is in all 56
lists and reaches 77%, and the three zones of one kind give the same count in
all but six lists. `artifact-count.enabler` is the same count as
`cheat.artifact-from-hand.payoff`. The vector already counts cards by type
(the `type` columns) in hand, on the battlefield and in the graveyard, so there
these sides add only the mana value beside them. The library and the seat's
exile are different: the `type` columns do not read them and the `cap` columns
do. How many creature cards are left to find is exactly what a Natural Order
depends on, and no other column says it.

**Amulet Titan** stands out on land arrivals, and is an ordinary deck on the
broad graveyard goals:

| goal side                    | Amulet Titan | median list | widest list      |
| ---------------------------- | -----------: | ----------: | ---------------- |
| `land-enters.enabler`        |     22 (37%) |          7% | 40% Titan Shift  |
| `trigger.enters.payoff`      |     26 (43%) |          7% | 57% Scapeshift   |
| `in-graveyard.any.enabler`   |     11 (18%) |         22% | 60% Samwise      |
| `in-graveyard.land.enabler`  |     11 (18%) |         18% | 45% Scapeshift   |
| `discard.enabler`            |       4 (7%) |          7% | 33% Living End   |
| `trigger.dies.enabler`       |            0 |          0% | 38% Samwise      |
| `spells-cast.enabler`        |            0 |          0% | 13% Living End   |

Of its 26 `trigger.enters.payoff` cards, 11 are bounce lands and Crumbling
Vestiges, whose arrival trigger is hardly a reward: the rule reads the event,
not how much it pays. The other 15 (Primeval Titan, Arboreal Grazer, Spelunking
and their kin) are still 25% of the deck.

### Family by family

"Both sides" is how many of the 56 lists hold an enabler and a payoff of the
same goal. In the others the goal can never be met and paid in one deck.

| family           | widest enabler share | lists with both sides | reading                                                                                                                            |
| ---------------- | -------------------: | --------------------: | ---------------------------------------------------------------------------------------------------------------------------------- |
| `in-graveyard`   |           60% (any)  | any 17, land 9, creature 0 | `land` admitted. Broad, not saturated. `any` is enabled in all 56 lists, so its presence says nothing and its count does. No list holds a `creature` payoff |
| `cheat`          |                  17% |  0 to 5 per variant   | the enablers are rare and tell decks apart; the payoffs are card types. `artifact-from-hand` and `artifact-from-graveyard` have no enabler here |
| `trigger`        |   38% (leaves, dies) | enters 2, attacks 0, leaves 2, dies 4 | informative on both sides. `leaves` and `dies` enablers are the same cards in all but two of the lists (Esper Blink, Goryo's)               |
| `discard`        |                  33% |                     3 | enabled in 46 lists, paid in 3                                                                                                      |
| `spells-cast`    |                  13% |                     1 | narrowed as intended: 2 lists                                                                                                       |
| `artifact-count` |                  58% |                     2 | the enabler is the artifact count; outside the library only the payoff adds something                                                                   |
| `land-enters`    |                  40% |                     3 | admitted; not saturated                                                                                                             |

## What the next admission should take from it

1. **Sample the `cheat` enablers first.** They are what tells decks apart, and
   the admission is per side. The payoff columns would add two things only: the
   count in the library and in exile, and the mana value. The same holds for
   `artifact-count`, whose payoff is the side to sample first.
2. **`in-graveyard.creature` has no payoff on any list.** The variant is not
   empty (30 payoffs in the catalogue), but these lists cannot show what its
   columns are worth.
3. **Two gaps, both silent.** The derivator neither tags these cards nor
   reports them unread, so they belong in the recall half of the second wave
   (issue #12726):
    - **Living End** is no `cheat` enabler. It exiles the creature cards, then
      puts onto the battlefield what it exiled; the rule looks for a card put in
      from hand, library or graveyard and never follows it through exile. It is
      the namesake of that wave's deck, which therefore reads zero
      `cheat` enablers.
    - **Undying and persist** make no `trigger.dies` payoff: Young Wolf is
      missed, and Kitchen Finks is tagged for its arrival only. Both keywords are
      death triggers (CR 702.93a, CR 702.79a), and the rule reads only written
      triggers and, for attacks, annihilator.

## After the second wave's rules (2026-12-17, issue #12726)

Read again with the rules the second wave is sampled on. Both gaps of point 3
are closed: Living End is a `cheat` enabler, undying and persist are death
triggers. The rows that moved most:

| goal side                               | lists holding it | widest share before | widest share after |
| --------------------------------------- | ---------------: | ------------------: | -----------------: |
| `in-graveyard.any.enabler`              |         56 to 56 |                 60% |                62% |
| `in-graveyard.any.payoff`               |         17 to 34 |                 17% |                18% |
| `in-graveyard.land.enabler`             |         54 to 54 |                 45% |                60% |
| `in-graveyard.creature.enabler`         |         46 to 52 |                 42% |                43% |
| `in-graveyard.creature.payoff`          |          0 to 11 |                   — |                17% |
| `cheat.creature-from-library.enabler`   |           4 to 5 |                 13% |                13% |
| `cheat.creature-from-graveyard.enabler` |           4 to 6 |                 17% |                17% |
| `cheat.permanent-from-graveyard.enabler` |          1 to 3 |                  3% |                 7% |

The two `cheat` creature rows are read again under the owner's rulings of the
same day (a cheat that takes its card away again counts, a tutor bounded by the
X paid does not): Goryo's Vengeance adds a list to the graveyard row, Green
Sun's Zenith leaves the library row.

Point 2 no longer holds: a card that takes creature cards back from its
graveyard pays `in-graveyard.creature`, and eleven lists hold one. No enabler
side is saturated. The sections above and the spread below are the first
reading, kept as measured.

## The spread, verbatim

| goal side | lists holding it | lists holding both sides | median share | widest share |
| --- | ---: | ---: | ---: | --- |
| `in-graveyard.any.enabler` | 56 | 17 | 22% | 60% modern-sam-combo/sam-combo |
| `in-graveyard.any.payoff` | 17 | 17 | 0% | 17% tier1-psychatog/psychatog |
| `in-graveyard.land.enabler` | 54 | 9 | 18% | 45% pioneer-bant-scapeshift/bant-scapeshift |
| `in-graveyard.land.payoff` | 9 | 9 | 0% | 13% pioneer-bant-scapeshift/bant-scapeshift |
| `in-graveyard.creature.enabler` | 46 | 0 | 8% | 42% modern-sam-combo/sam-combo |
| `in-graveyard.creature.payoff` | 0 | 0 | 0% | — |
| `cheat.creature-from-hand.enabler` | 2 | 2 | 0% | 7% modern-merfolk/merfolk |
| `cheat.creature-from-hand.payoff` | 49 | 2 | 20% | 60% premodern-metagame/goblin |
| `cheat.creature-from-library.enabler` | 4 | 4 | 0% | 13% modern-sam-combo/sam-combo |
| `cheat.creature-from-library.payoff` | 49 | 4 | 20% | 60% premodern-metagame/goblin |
| `cheat.creature-from-graveyard.enabler` | 4 | 4 | 0% | 17% premodern-metagame/reanimator |
| `cheat.creature-from-graveyard.payoff` | 49 | 4 | 20% | 60% premodern-metagame/goblin |
| `cheat.artifact-from-hand.enabler` | 0 | 0 | 0% | — |
| `cheat.artifact-from-hand.payoff` | 35 | 0 | 3% | 58% modern-hardened-scales/hardened-scales |
| `cheat.artifact-from-library.enabler` | 4 | 4 | 0% | 7% modern-hammer-time/hammer-time |
| `cheat.artifact-from-library.payoff` | 35 | 4 | 3% | 58% modern-hardened-scales/hardened-scales |
| `cheat.artifact-from-graveyard.enabler` | 0 | 0 | 0% | — |
| `cheat.artifact-from-graveyard.payoff` | 35 | 0 | 3% | 58% modern-hardened-scales/hardened-scales |
| `cheat.permanent-from-hand.enabler` | 5 | 5 | 0% | 7% tier1-goblin/goblin |
| `cheat.permanent-from-hand.payoff` | 56 | 5 | 32% | 77% modern-hardened-scales/hardened-scales |
| `cheat.permanent-from-library.enabler` | 3 | 3 | 0% | 3% pioneer-bant-scapeshift/bant-scapeshift |
| `cheat.permanent-from-library.payoff` | 56 | 3 | 32% | 77% modern-hardened-scales/hardened-scales |
| `cheat.permanent-from-graveyard.enabler` | 1 | 1 | 0% | 3% modern-hardened-scales/hardened-scales |
| `cheat.permanent-from-graveyard.payoff` | 56 | 1 | 32% | 77% modern-hardened-scales/hardened-scales |
| `trigger.enters.enabler` | 2 | 2 | 0% | 13% modern-metagame/w-u-b-g-goryo-s |
| `trigger.enters.payoff` | 41 | 2 | 7% | 57% pioneer-bant-scapeshift/bant-scapeshift |
| `trigger.attacks.enabler` | 1 | 0 | 0% | 7% modern-metagame/w-u-b-g-goryo-s |
| `trigger.attacks.payoff` | 15 | 0 | 0% | 13% modern-metagame/esper-blink |
| `trigger.leaves.enabler` | 21 | 2 | 0% | 38% modern-sam-combo/sam-combo |
| `trigger.leaves.payoff` | 7 | 2 | 0% | 7% tier1-parallax-replenish/parallax-replenish |
| `trigger.dies.enabler` | 19 | 4 | 0% | 38% modern-sam-combo/sam-combo |
| `trigger.dies.payoff` | 11 | 4 | 0% | 20% modern-hardened-scales/hardened-scales |
| `discard.enabler` | 46 | 3 | 7% | 33% modern-living-end/living-end |
| `discard.payoff` | 3 | 3 | 0% | 10% premodern-metagame/zombie-infestation-aggro |
| `land-enters.enabler` | 38 | 3 | 7% | 40% modern-titan-shift/titan-shift |
| `land-enters.payoff` | 4 | 3 | 0% | 10% modern-titan-shift/titan-shift |
| `spells-cast.enabler` | 2 | 1 | 0% | 13% modern-living-end/living-end |
| `spells-cast.payoff` | 7 | 1 | 0% | 13% premodern-metagame/enchantress |
| `artifact-count.enabler` | 35 | 2 | 3% | 58% modern-hardened-scales/hardened-scales |
| `artifact-count.payoff` | 2 | 2 | 0% | 8% modern-metagame/izzet-affinity |
| `cheap-spell.enabler` | 54 | 5 | 25% | 63% premodern-metagame/stiflenought |
| `cheap-spell.payoff` | 5 | 5 | 0% | 20% modern-metagame/izzet-prowess |
| `go-wide.enabler` | 25 | 8 | 0% | 28% modern-metagame/boros-energy |
| `go-wide.payoff` | 11 | 8 | 0% | 7% modern-sam-combo/sam-combo |
| `sacrifice-fodder.enabler` | 30 | 12 | 2% | 35% modern-metagame/boros-energy |
| `sacrifice-fodder.payoff` | 19 | 12 | 0% | 38% modern-sam-combo/sam-combo |

