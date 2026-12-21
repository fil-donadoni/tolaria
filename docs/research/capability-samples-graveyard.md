# Capability Samples of the graveyard cluster (ADR 0192, second wave)

> **Measured at `ef8c9a2d7` (2026-12-17)**, with the rules of the PR that ships
> this note.

Six samples drawn with seed 11 and read once; four drawn again with seed 12 and
read on 2026-12-17. `discard`, both sides, and the `in-graveyard` payoff are
admitted; the `in-graveyard` and `cheat` enablers missed (issues #13235,
#13236); the `cheat` payoff, measured, waits for its enabler.

## The question

Which sides of the three graveyard families, `in-graveyard`, `cheat` and
`discard`, may enter the Generated Vector? The bar is the first wave's: at most
3 wrong of 30 tagged cards, at most 6 missed of 30 untagged ones, a smaller half
held to the same rate.

A sample covers a whole family (ADR 0192, Amendment I point 4). The editor shows
the variants the rule gave a card, and one wrong variant makes the answer no.

## The samples

| sample                 | tagged in the catalogue | precision | recall |
| ---------------------- | ----------------------: | --------: | -----: |
| `in-graveyard` enabler |                   2,097 |        30 |     30 |
| `in-graveyard` payoff  |                     517 |        30 |     30 |
| `cheat` enabler        |                     175 |        30 |     15 |
| `cheat` payoff         |                   9,295 |        30 |      4 |
| `discard` enabler      |                     683 |        30 |     16 |
| `discard` payoff       |                      44 |        30 |     30 |

**How the nominees were chosen.** From the Oracle text of every untagged card,
plus the cards where the unreviewed layer disagrees. They mix real misses, known
before the draw, with close calls a reader could take for one. `cheat` payoff
has four only: no nonland permanent is untagged, so what is left to ask about is
lands that become creatures or tokens.

**A limit of `discard` payoff.** The layer's row meant "wants cards in the
graveyard", so most of its disagreements are cards the family's question now
refuses. They are drawn all the same.

## What the rules learned before the draw

The first scan found mostly real misses, so the rules were widened first:

- `cheat` enabler: a card followed through exile (Living End), a walk, a mode, a
  reflexive trigger, a reveal.
- `in-graveyard` payoff: taking cards back, delve and its kin as costs,
  threshold and delirium as conditions, a spell made cheaper, a copy of a card
  there.
- `in-graveyard` enabler: surveil, explore, manifest dread, piles, the rest of a
  look or a dig.
- `discard` enabler: a kicker, a target player who loots, an ability the card
  grants, the Blood tokens it makes.
- `trigger`: undying and persist as deaths, training and annihilator as attacks.
- On every row: a split half, an Adventure, a prepared spell and a back face (not a
  meld face, which needs another card).

Six cards written as closures carry a sketch the rules can read: Dance of the
Dead, Dreams of the Dead, Occult Epiphany, Sevinne's
Reclamation, Songs of the Damned and Soul Exchange. Sin, Spira's Punishment had
one, now longer.

## What they still cannot read

Each is among the nominees unless marked.

- **A static ability that is a closure**: Lhurgoyf, Barrowgoyf, Pyrogoyf,
  Dragon's Rage Channeler, Gran-Gran, Dark Matter Manipulator.
- **A closure whose sketch would misprice the card for the Bot**: Recall (read
  since issue #13235), Mind Bomb, Transmute Artifact, Forgotten Lore. The sketch's value falls below the
  card's floor, and the guard on sketches refuses it.
- **Text taken from the top card of the graveyard**: Volrath's Shapeshifter
  (not nominated).
- **One of a kind**: Emperor of Bones, Flash, Gifts Ungiven, Enduring Renewal,
  Noxious Vapors, Mole Man, The Fantasticar, Wall of Tombstones, Fear of
  Missing Out, Seasoned Cryomancer.

## Rulings (2026-12-17)

- A chosen card put from library into graveyard (Entomb) is already an
  `in-graveyard` enabler; it gets no row of its own.
- The `cheat` payoff is judged in this wave.
- A card put onto the battlefield with its mana cost unpaid is a `cheat`
  enabler even when it is taken away again, at end of turn or at once:
  Sneak Attack, Through the Breach, Flash, Goryo's Vengeance, Shallow Grave,
  Corpse Dance. The rule used to ask that the card stay, a condition carried
  over from the old rows and never ruled on.
- A card of mana value up to the X paid for it is tutored, not cheated (Green
  Sun's Zenith, Chord of Calling, Wargate, Fiend Artisan): its controller pays
  about what the card costs.

The `cheat` enabler sample was drawn again with the same seed after both
rulings, and after a fix that reads "a basic land or a Planet" as lands only
(Genesis Device): 175 cards are tagged instead of 176.

## The first reading (2026-12-17)

The seed-11 samples, judged by the owner in the production editor, read with the
rules of `fcf009c29`:

| sample                 | precision (wrong / drawn) | recall (missed / drawn) | outcome    |
| ---------------------- | ------------------------: | ----------------------: | ---------- |
| `in-graveyard` enabler |                    1 / 30 |                 10 / 30 | miss       |
| `in-graveyard` payoff  |                    2 / 30 |                 14 / 30 | miss       |
| `cheat` enabler        |         2 / 12, 18 unread |                  3 / 15 | incomplete |
| `cheat` payoff         |                    0 / 30 |                   0 / 4 | pass       |
| `discard` enabler      |                    0 / 30 |                  7 / 16 | miss       |
| `discard` payoff       |                    1 / 30 |                  5 / 30 | pass       |

Almost nothing is tagged wrongly. What fails is recall: cards whose text does
the thing in less common words.

**Rulings** (ADR 0192, Amendment II): a capped cheat counts only above what its
controller could pay for by then; a `cheat` payoff has mana value 4 or more (replaced the
same day, below); a
trigger on cycling the card itself is a `discard` payoff; a card of one's own
graveyard put back into the library uses the graveyard.

**What the rules learned.**

- `cheat` enabler: 175 cards tagged to 139. 37 capped cheats leave (Goblin
  Engineer, the Rebel and Mercenary searchers, Sun Titan), and so does Gaea's
  Balance, which finds lands only. Emperor of Bones and Superior Spider-Man
  enter.
- `cheat` payoff: 9,295 to 3,639, then 5,280 under the strength bar below.
- `in-graveyard` payoff: 517 to 538. Seven static abilities written as closures are
  now data (Lhurgoyf, Barrowgoyf, Pyrogoyf, Nethergoyf, Dragon's Rage
  Channeler, Gran-Gran, Dark Matter Manipulator); delirium as a trigger's
  condition, creature cards above a card, a card exiled from a graveyard and
  then put into play.
- `in-graveyard` enabler: 2,097 to 2,126. The player whose upkeep it is (Oath
  of Druids), a token that mills or explores (Mole Man, a Map), cards found and
  split by an opponent (Gifts Ungiven), a hand swept (Noxious Vapors).
- `discard` enabler: 683 to 689.
- `discard` payoff: 44 to 73, the 29 cards with a cycling trigger.

Mishra's War Machine, Memory Jar, Barrowgoyf and Wall of
Tombstones carry a sketch. Oath of Lim-Dûl cannot: its sketch falls below the
card's floor, as Recall's, Mind Bomb's, Transmute Artifact's and Forgotten
Lore's do.

**The `cheat` payoff, redone (2026-12-17).** The floor on mana value left out
Barrowgoyf, which is cheap and strong. ADR 0192, Amendment III, measures what a
permanent does in play against a plain 3/3 instead, its abilities included, and
asks that it cost more than the cheapest cheat. In units of that 3/3, on
`993b0b6a5` plus this rule:

| card              | mana value | strength | payoff            |
| ----------------- | ---------: | -------: | ----------------- |
| Griselbrand       |          8 |     3.82 | yes               |
| Rotting Regisaur  |          3 |     1.55 | yes               |
| Serra Angel       |          5 |     1.41 | yes               |
| Barrowgoyf        |          3 |     1.24 | yes, size unread  |
| Tireless Tracker  |          3 |     1.24 | yes               |
| Ragavan           |          1 |     1.10 | no, it costs one  |
| Snapcaster Mage   |          2 |     1.01 | yes               |
| Mother of Runes   |          1 |     0.90 | no, it costs one  |
| Grizzly Bears     |          2 |     0.84 | no                |

5,549 cards are tagged, 1,190 of them only because they could not be read whole:
the weak ones are there, noncreature permanents above all. The other way round,
an engine is priced for one use (Mind Over Matter, Goblin Bombardment) and stays
out. Mother of Runes below a 3/3 is the Bot's own valuation, in a game too.

The owner does not judge this side: it is a calculation, checked on pairs they
state (`strength.bot.test.ts`). Its sample is withdrawn.

**Answers that turn.** Nine cards the owner answered yes for the `cheat` payoff
are no under this rule: Bloodlust Inciter, Civic Gardener, Dwarven Armory, Elven
Riders, Ghostly Wings, Golden-Tail Disciple, Hoar Shade, Kami of Ancient Law,
Nethergoyf. The seed carries them as no.

**Two answers to confirm.** Dryad's Revival and Grist, the Hunger Tide were
answered no for the `in-graveyard` payoff, though one returns a card from the
graveyard, as Regrowth does, and the other counts the creature cards there. They
stay as answered, each a line of `reviewedDisagreements.ts`.

## The second draw, seed 12

Four samples are drawn again, each after its rule changed. The `discard` payoff
is not: it passed, and the cards that entered since are the ones the owner ruled
on. Nor is the `cheat` payoff, which is measured.

| sample                 | tagged in the catalogue | precision | recall |
| ---------------------- | ----------------------: | --------: | -----: |
| `in-graveyard` enabler |                   2,126 |        30 |     21 |
| `in-graveyard` payoff  |                     538 |        30 |     28 |
| `cheat` enabler        |                     139 |        30 |     30 |
| `discard` enabler      |                     689 |        30 |     22 |

The nominees of the `cheat` enabler hold the capped cheats and the cards that
cast a spell for free.

## The seed-12 reading, the admission and the rebuild (2026-12-17)

Read against the owner's fifth export, at `50da0d139` with the admission of this
PR. The `discard` payoff is the seed-11 sample, read again with the same answers.

| sample                 | precision wrong | recall missed | outcome |
| ---------------------- | --------------: | ------------: | ------- |
| `in-graveyard` enabler |          1 / 30 |    **7 / 21** | miss    |
| `in-graveyard` payoff  |          0 / 30 |        1 / 28 | pass    |
| `cheat` enabler        |          0 / 30 |    **8 / 30** | miss    |
| `discard` enabler      |          0 / 30 |        0 / 22 | pass    |
| `discard` payoff       |          1 / 30 |        5 / 30 | pass    |

**What the misses ask.** The `in-graveyard` enabler loses a permanent of its
controller's to an upkeep drawback or a trigger (Lord of the Pit, Minion of
Leshrac, Yawgmoth Demon, Deep Spawn, Demonic Hordes), which Amendment I point 3
leaves out on purpose, and two closures no rule reads (Lich, Recall): issue
#13235. The `cheat` enabler does not read a card cast or played without paying
its mana cost (Etali, Urza, Shelldock Isle, Q, Wanda's Vision, Dauthi
Voidwalker, Crabomination, Ugin, Eye of the Storms): issue #13236. Every
disagreement is a line of `reviewedDisagreements.ts` naming its issue. The
`cheat` payoff, measured and not sampled, enters with its enabler, by the
owner's ruling.

**Admitted**: `discard` enabler and payoff, `in-graveyard.any` and
`in-graveyard.creature` payoff (`admitted.ts`).

**A count the service refused.** "Any number" (Scapeshift's lands, Genesis
Device, Iname) is written as `Number.MAX_SAFE_INTEGER`; the enabler rule read
it as a literal count, two such cards in one zone summed past the safe
integers, and `playbook-service load` refused the rebuilt store. It now counts
no card and is named unread, as X is.

**The stored vectors, rebuilt once** (`playbook:rebuild` over the store loaded
on 2026-12-11, 3,380 entries): 3,375 rebuilt, the same five refused as on
2026-12-16 (moves the engine no longer offers). 1,748 entries hold a new
column: `discard` 1,288, `in-graveyard.any` payoff 882,
`in-graveyard.creature` payoff 332. 1,923 also differ in the Lands columns,
the enabler rules changed since (surveil and its kin).

`playbook:export --store` over the rebuilt file, `--variants none`: 3,538
offered, 3,392 kept at ε = 14, 146 refused. The curve, on 1,972 game questions:
p = σ(1.668 + 0.166·ln(confidence) − 0.946·ln(candidates)), 936 right (920 on
2026-12-16). The local service loaded it: 3,392 entries, 1,657 columns (1,601
before), curve held.

**Deck fingerprints, exported again**: 71 decks, 295 columns, eleven of them
`deck.cap.*`. Living End: 20 `discard` enablers (its cyclers), 3 creature
payoffs. The Exhume / Reanimate list: 15 and 10. A Survival of the Fittest
list: 14 enablers, 6 `discard` payoffs.

## The second reading of the `in-graveyard` enabler, and seed 13 (issue #13235)

Read on the owner's export of 2026-12-17: precision 1 wrong of 30 (Dwarven
Landslide, a land sacrificed for kicker), recall 7 missed of 21: a miss. Five of
the seven pay a drawback with a card of their own (Lord of the Pit, Minion of
Leshrac, Yawgmoth Demon, Deep Spawn, Demonic Hordes); Lich and Recall were
closures. ADR 0192, Amendment IV, counts the drawback's price, a land an
opponent picks included; the six closures carry a sketch, and Lich and Recall
state their `base + MV` floor as `aiValue`, so the guard on sketches no longer
refuses Recall's.

Measured at `7a19ea182` (2026-12-17): 2,133 cards tagged, the seven among them.
Drawn again with seed 13: 30 precision, 14 recall, the recall half the seed-12
nominees the owner answered no. The seed-12 answers are not in the checked-in
layer yet.

## The reading of the `cheat` enabler, and seed 13 (issue #13236)

Read on the owner's export of 2026-12-17: precision 0 wrong of 30, recall 8
missed of 30: a miss. All eight cast or play a card without paying its mana
cost: Etali, Primal Conqueror; Q, Your Illustrious Host; Wanda's Vision; Urza,
Lord High Artificer; Shelldock Isle; Dauthi Voidwalker; Crabomination; Ugin,
Eye of the Storms. ADR 0192, Amendment V, reads a free cast as a cheat, its
variant from where the card was picked, an opponent's card and a hidden-away
card as one off a library. All eight are `cheat.permanent-from-library`.

Urza's `aiEffects` sketch now names the closure's Ops (the shuffle, the top
card exiled, the free play) in place of a look that keeps a card: the Bot's
worth of the card in hand moves from 276.5 to 280.7, its standing ability from
30 to 38.4.

Measured at `2d2f45f08` (2026-12-18): 149 cards tagged, 139 before. Beside the
eight, Malcolm, Alluring Scoundrel (the card it discarded from hand, cast for
free: `permanent-from-hand`) and Dracogenesis (a permission to cast Dragon
spells for free, read as any permanent from hand, as a pick by creature type
is). Aluren's free creatures of mana value 3 or less stay a tutor. Untagged and
left so: 38 cards, 31 that cast only themselves (suspend) and 7 that cast
instant and sorcery cards only, from a graveyard or exile.

The `cheat` strength is now rounded to whole reference bodies, one at least:
Ledger Shredder's 1.016 is 1, Griselbrand's 3.8 is 4.

Drawn again with seed 13: 30 precision, 22 recall, the recall half the seed-12
nominees still untagged. The seed-12 answers are not in the checked-in layer
yet: once they are (PR #13243), the eight cards' `cheat.enabler` lines are no
disagreement.

## The remaining rows, by the store entries they light

An entry lights a row when a card of its position, in any zone and on either
side, is tagged with it (3,392 entries). Rows not admitted, the families in
order of their widest row:

| row                                     | entries | cards |
| --------------------------------------- | ------: | ----: |
| `cheat.permanent-*` payoff              |   2,866 |   347 |
| `cheap-spell` enabler                   |   2,485 |   246 |
| `cheat.creature-*` payoff               |   2,460 |   247 |
| `in-graveyard.any` enabler              |   2,218 |   224 |
| `trigger.enters` payoff                 |   1,777 |   143 |
| `artifact-count` enabler                |   1,673 |   125 |
| `in-graveyard.creature` enabler         |   1,663 |   136 |
| `sacrifice-fodder` enabler              |   1,017 |    71 |
| `go-wide` enabler                       |     726 |    49 |
| `trigger.leaves` enabler                |     696 |    51 |
| `cheat.artifact-*` payoff               |     671 |    52 |
| `trigger.attacks` payoff                |     667 |    28 |
| `trigger.dies` enabler                  |     608 |    46 |
| `sacrifice-fodder` payoff               |     532 |    42 |
| `trigger.dies` payoff                   |     400 |    27 |
| `go-wide` payoff                        |     330 |    19 |
| `cheat.creature-from-graveyard` enabler |     286 |    15 |
| `trigger.leaves` payoff                 |     232 |     9 |
| `cheap-spell` payoff                    |     219 |    12 |
| `spells-cast` enabler                   |     201 |    11 |
| `trigger.enters` enabler                |     190 |     9 |
| `spells-cast` payoff                    |     182 |     8 |
| `cheat.creature-from-library` enabler   |     130 |     6 |
| `trigger.attacks` enabler               |     105 |     5 |
| `cheat.creature-from-hand` enabler      |     100 |     5 |
| `artifact-count` payoff                 |      82 |     4 |
| `cheat.permanent-*` enablers            |   79–4  |   5–1 |

The `cheat` and `in-graveyard` enablers come back with issues #13235 and
#13236. The next wave by this count: `cheap-spell` and `trigger.enters`, then
`artifact-count`.

## What is owed after the answers

Nothing for this wave: the samples are read, the sides that pass admitted, the
store rebuilt once and the fingerprints exported. The two enablers that missed
are issues #13235 and #13236, both landed since, each drawn again with seed 13
after its rule changed.

## The `discard` enabler drawn again, seed 12 (issue #13741)

The Tagger-nominated recall half (PR #13703) missed 14 of 30. The rule now reads
the discard that casts a card from its graveyard, retrace and jump-start, and a
trigger on every player's cast that makes the caster discard (Oppression).
Wrenn and Six's emblem grant of retrace is not read.

At `cdb381a99`, against the base `9c0ee1be9`: the
`discard` enabler goes from 706 to 723 cards (+17, −0); Oppression also enters
the `in-graveyard` enablers for any card, creature cards and land cards; no
other rule's tags move. The tagged population changed, so both halves are drawn
again with seed 12, `--tagger auto` (Tagger 2026-12-20T22:00:31Z), the model
nominees every earlier draw holds. Read against the checked-in seed:

| sample            | tagged in the catalogue |    precision wrong |      recall missed |
| ----------------- | ----------------------: | -----------------: | -----------------: |
| `discard` enabler |                     723 | 0 / 30 (2 judged) | 2 / 30 (27 judged) |

The two misses are Mind Bomb and Oath of Lim-Dûl, closures with no script.
Raven's Crime, judged no, is now tagged by its retrace: a line of
`reviewedDisagreements.ts` until the owner answers it again.
