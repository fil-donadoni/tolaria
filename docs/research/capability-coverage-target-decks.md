# Capability coverage on the ranked Target decks (ADR 0192, Decision 9)

Measured at 24db508c1 (2026-12-15), with the script this note ships.

## The question

ADR 0192 Decision 9 closes the derived-Capability work when every uncovered
requirement on the `vintage-cube` (P1) and `modern-metagame` (P2) Target decks
(ADR 0175) has a named cause. Which requirements does no card of a deck
provide, and why: a requirement no registry row names, a shape the readers
could not read, a trigger with no head, or a deck that simply does not supply
it?

## Method

`bun run capability:coverage` (`scripts/lib/capability-coverage.ts`). It reads
the Targets from `data/targets.json` (every Target ranked 1 or 2), each
`modern-metagame` deck on its main deck, and the `vintage-cube` name list as
one pool: a cube has no fixed deck, so a requirement the pool cannot supply is
uncovered in every deck drafted from it.

A requirement comes from two readers: the Capability derivator (every rule,
admitted or not — none is admitted yet) and the Deck Needs census
(`requirementShapes`). The cause, exactly one per requirement:

| cause                | when                                                                                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `missing-row`        | a Deck Needs shape that is read (a cast condition, a count of the controller's battlefield, a board-conditional mana ability) — no row names it    |
| `unmigrated-trigger` | a card of the deck has a hand-written trigger with no Trigger Head (and no declared `headless` escape) where a rule looked for the provider or ask |
| `unread-shape`       | any other unread shape there, a body no rule reads (a closure with no script), a card outside the catalogue, or a Deck Needs shape behind a closure |
| `uncovered`          | every card of the deck was read, and none provides it                                                                                              |

A body no rule reads (an imperative closure with no Effect Script) can hide
any Capability, so one such card in a deck turns EVERY unmet Capability of that
deck into `unread-shape`: `uncovered` is a lower bound, claimed only where the
whole deck was read.

No sample has been judged (ADR 0192 Decision 6), so a requirement the
derivator reads is the rule's word, not a certified fact: an `uncovered` line
can be a rule's misreading as well as a deck's real gap.

## Result

| Target            | decks           | missing row | unmigrated trigger | unread shape | uncovered |
| ----------------- | --------------- | ----------: | -----------------: | -----------: | --------: |
| `vintage-cube`    | 1 (pool of 540) |           1 |                  0 |           38 |         0 |
| `modern-metagame` | 9               |           1 |                  0 |           16 |         3 |

Every requirement carries a cause; no card of either Target is outside the
catalogue.

1. **The Capability rows are covered almost everywhere.** The cube pool
   supplies every Capability any of its cards requires. On the Modern decks,
   seven Capability requirements go unmet: three are `uncovered` (Stubborn
   Denial `go-wide` in Domain Zoo; Seasoned Pyromancer `self-mills` and Goblin
   Bombardment `value-on-death` in Boros Energy), four are `unread-shape`
   because a card of the deck has a body no rule reads (Expressive Iteration
   and Mishra's Bauble in Izzet Prowess and Izzet Affinity, Solitude in
   Goryo's). None is judged: a Stubborn Denial that "requires `go-wide`"
   reads its ferocious check as a count of bodies, which is the `go-wide`
   requires rule's precision for its Capability Sample to settle, not a gap
   of the deck.
2. **No unmigrated trigger is left on these decks.** Where a rule looks for a
   provider or an ask, every trigger of every card carries a Trigger Head or
   the declared `headless` escape.
3. **The unread mass is the Deck Needs census, not the derivator.** 50 of the
   54 `unread-shape` lines are a Deck Needs shape behind a closure, by shape:
   intervening `if` 19, static-effect condition 7, a count of another zone 7,
   alternative-cost condition 6, `canActivate` 5, `entersTappedUnless` 4,
   mode-count condition 1, an unread `manaAmount` 1. A requirement behind one
   of them is invisible to the vector until the predicate is data (PRD issue
   #9771).
4. **Candidate rows.** One shape is read but named by no row: a count of the
   controller's battlefield (`read.scriptCount`), on Fabled Passage (four
   lands) and Stubborn Denial (a creature with power 4 or more). It meets the
   requirer half of the promotion bar (two requirers, ADR 0192 Decision 8) by
   shape only: the two count different things, so neither is a row yet, and
   no second requirer of either count appears on these decks.

## The report, verbatim

#### vintage-cube

| deck | cards | outside | missing-row | unmigrated-trigger | unread-shape | uncovered |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| vintage-cube | 540 | 0 | 1 | 0 | 38 | 0 |
| **all 1** | | | 1 | 0 | 38 | 0 |

- **vintage-cube**
  - Ocelot Pride — `unread.interveningIf` — unread-shape
    - Ocelot Pride: unread.interveningIf
  - Jacked Rabbit — `unread.interveningIf` — unread-shape
    - Jacked Rabbit: unread.interveningIf
  - Enduring Innocence — `unread.interveningIf` — unread-shape
    - Enduring Innocence: unread.interveningIf
  - Sage of the Skies — `unread.interveningIf` — unread-shape
    - Sage of the Skies: unread.interveningIf
  - Overlord of the Mistmoors — `unread.interveningIf` — unread-shape
    - Overlord of the Mistmoors: unread.interveningIf
  - Jace, Vryn's Prodigy — `unread.scriptCountOtherZone` — unread-shape
    - Jace, Vryn's Prodigy: unread.scriptCountOtherZone
  - Seasoned Cryomancer — `unread.scriptCountOtherZone` — unread-shape
    - Seasoned Cryomancer: unread.scriptCountOtherZone
  - Force of Negation — `unread.alternativeCostCondition` — unread-shape
    - Force of Negation: unread.alternativeCostCondition
  - Overlord of the Balemurk — `unread.interveningIf` — unread-shape
    - Overlord of the Balemurk: unread.interveningIf
  - Cabal Ritual — `unread.scriptCountOtherZone` — unread-shape
    - Cabal Ritual: unread.scriptCountOtherZone
  - Snuff Out — `unread.alternativeCostCondition` — unread-shape
    - Snuff Out: unread.alternativeCostCondition
  - Necromancy — `unread.interveningIf` — unread-shape
    - Necromancy: unread.interveningIf
  - Dragon's Rage Channeler — `unread.staticCondition` — unread-shape
    - Dragon's Rage Channeler: unread.staticCondition
  - Fear of Missing Out — `unread.interveningIf` — unread-shape
    - Fear of Missing Out: unread.interveningIf
  - Unholy Heat — `unread.scriptCountOtherZone` — unread-shape
    - Unholy Heat: unread.scriptCountOtherZone
  - Mine Collapse — `unread.alternativeCostCondition` — unread-shape
    - Mine Collapse: unread.alternativeCostCondition
  - Arena of Glory — `unread.entersTappedUnless` — unread-shape
    - Arena of Glory: unread.entersTappedUnless
  - Elvish Reclaimer — `unread.staticCondition` — unread-shape
    - Elvish Reclaimer: unread.staticCondition
  - Fanatic of Rhonas — `unread.canActivate` — unread-shape
    - Fanatic of Rhonas: unread.canActivate
  - Keen-Eyed Curator — `unread.staticCondition` — unread-shape
    - Keen-Eyed Curator: unread.staticCondition
  - Emeritus of Abundance — `unread.interveningIf` — unread-shape
    - Emeritus of Abundance: unread.interveningIf
  - Once Upon a Time — `unread.alternativeCostCondition` — unread-shape
    - Once Upon a Time: unread.alternativeCostCondition
  - Force of Vigor — `unread.alternativeCostCondition` — unread-shape
    - Force of Vigor: unread.alternativeCostCondition
  - Fastbond — `unread.interveningIf` — unread-shape
    - Fastbond: unread.interveningIf
  - Ginger, Queen of Sweets — `unread.interveningIf` — unread-shape
    - Ginger, Queen of Sweets: unread.interveningIf
  - Chrome Mox — `unread.canActivate` — unread-shape
    - Chrome Mox: unread.canActivate
  - Everflowing Chalice — `unread.manaAmount` — unread-shape
    - Everflowing Chalice: unread.manaAmount
  - Mox Opal — `unread.canActivate` — unread-shape
    - Mox Opal: unread.canActivate
  - Mana Vault — `unread.interveningIf` — unread-shape
    - Mana Vault: unread.interveningIf
  - The One Ring — `unread.interveningIf` — unread-shape
    - The One Ring: unread.interveningIf
  - Kaito, Bane of Nightmares — `unread.staticCondition` — unread-shape
    - Kaito, Bane of Nightmares: unread.staticCondition
  - Carnage Interpreter — `unread.staticCondition` — unread-shape
    - Carnage Interpreter: unread.staticCondition
  - Cloak and Dagger, Entwined — `unread.scriptCountOtherZone` — unread-shape
    - Cloak and Dagger, Entwined: unread.scriptCountOtherZone
  - Flame of Anor — `unread.modeCountCondition` — unread-shape
    - Flame of Anor: unread.modeCountCondition
  - Lutri, the Spellchaser — `unread.interveningIf` — unread-shape
    - Lutri, the Spellchaser: unread.interveningIf
  - Dark Depths — `unread.interveningIf` — unread-shape
    - Dark Depths: unread.interveningIf
  - Fabled Passage — `read.scriptCount` — missing-row
    - Fabled Passage: read.scriptCount — no Capability Registry row names it
  - Library of Alexandria — `unread.canActivate` — unread-shape
    - Library of Alexandria: unread.canActivate
  - Starting Town — `unread.entersTappedUnless` — unread-shape
    - Starting Town: unread.entersTappedUnless

#### modern-metagame

| deck | cards | outside | missing-row | unmigrated-trigger | unread-shape | uncovered |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| modern-metagame/izzet-prowess | 21 | 0 | 0 | 0 | 4 | 0 |
| modern-metagame/izzet-affinity | 21 | 0 | 0 | 0 | 2 | 0 |
| modern-metagame/domain-zoo | 23 | 0 | 1 | 0 | 2 | 1 |
| modern-metagame/boros-energy | 21 | 0 | 0 | 0 | 2 | 2 |
| modern-metagame/esper-blink | 24 | 0 | 0 | 0 | 1 | 0 |
| modern-metagame/rakdos-aggro | 22 | 0 | 0 | 0 | 2 | 0 |
| modern-metagame/mono-green-amulet-titan | 26 | 0 | 0 | 0 | 1 | 0 |
| modern-metagame/w-u-b-g-goryo-s | 28 | 0 | 0 | 0 | 2 | 0 |
| modern-metagame/mono-red-combo | 21 | 0 | 0 | 0 | 0 | 0 |
| **all 9** | | | 1 | 0 | 16 | 3 |

- **modern-metagame/izzet-prowess**
  - Dragon's Rage Channeler — `unread.staticCondition` — unread-shape
    - Dragon's Rage Channeler: unread.staticCondition
  - Violent Urge — `self-mills` — unread-shape
    - Expressive Iteration spell: an imperative body with no Effect Script: what it does is a closure
    - Mishra's Bauble activatedAbilities[0]: an imperative body with no Effect Script: what it does is a closure
  - Violent Urge — `discard-outlet` — unread-shape
    - Expressive Iteration spell: an imperative body with no Effect Script: what it does is a closure
    - Mishra's Bauble activatedAbilities[0]: an imperative body with no Effect Script: what it does is a closure
  - Violent Urge — `unread.scriptCountOtherZone` — unread-shape
    - Violent Urge: unread.scriptCountOtherZone
- **modern-metagame/izzet-affinity**
  - Mox Opal — `unread.canActivate` — unread-shape
    - Mox Opal: unread.canActivate
  - Claws of Gix — `value-on-death` — unread-shape
    - Mishra's Bauble activatedAbilities[0]: an imperative body with no Effect Script: what it does is a closure
- **modern-metagame/domain-zoo**
  - Wild Nacatl — `unread.staticCondition` — unread-shape
    - Wild Nacatl: unread.staticCondition
  - Stubborn Denial — `go-wide` — uncovered
  - Stubborn Denial — `read.scriptCount` — missing-row
    - Stubborn Denial: read.scriptCount — no Capability Registry row names it
  - Arena of Glory — `unread.entersTappedUnless` — unread-shape
    - Arena of Glory: unread.entersTappedUnless
- **modern-metagame/boros-energy**
  - Seasoned Pyromancer — `self-mills` — uncovered
  - Arena of Glory — `unread.entersTappedUnless` — unread-shape
    - Arena of Glory: unread.entersTappedUnless
  - Goblin Bombardment — `value-on-death` — uncovered
  - Ocelot Pride — `unread.interveningIf` — unread-shape
    - Ocelot Pride: unread.interveningIf
- **modern-metagame/esper-blink**
  - Overlord of the Balemurk — `unread.interveningIf` — unread-shape
    - Overlord of the Balemurk: unread.interveningIf
- **modern-metagame/rakdos-aggro**
  - Fear of Missing Out — `unread.interveningIf` — unread-shape
    - Fear of Missing Out: unread.interveningIf
  - Unholy Heat — `unread.scriptCountOtherZone` — unread-shape
    - Unholy Heat: unread.scriptCountOtherZone
- **modern-metagame/mono-green-amulet-titan**
  - Roiling Canopy — `unread.interveningIf` — unread-shape
    - Roiling Canopy: unread.interveningIf
- **modern-metagame/w-u-b-g-goryo-s**
  - Force of Negation — `unread.alternativeCostCondition` — unread-shape
    - Force of Negation: unread.alternativeCostCondition
  - Psychic Frog — `self-mills` — unread-shape
    - Solitude triggeredAbilities[0]: an imperative body with no Effect Script: what it does is a closure

#### Candidate rows

- `read.scriptCount` — 2 requirer(s) (requirer half of the bar met): Fabled Passage, Stubborn Denial
