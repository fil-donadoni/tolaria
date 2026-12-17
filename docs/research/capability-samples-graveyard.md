# Capability Samples of the graveyard cluster (ADR 0192, second wave)

> **Measured at `ef8c9a2d7` (2026-12-17)**, with the rules of the PR that ships
> this note.

Six samples drawn with seed 11 and waiting for the owner, who answers them in
the Card Profile editor under the **Capability Sample** filter. Nothing is read
or admitted yet.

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
- **A closure whose sketch would misprice the card for the Bot**: Recall, Mind
  Bomb, Transmute Artifact, Forgotten Lore. The sketch's value falls below the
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

## What is owed after the answers

The reading of the six samples, the admission of the sides that pass, one rebuild
of the stored vectors and one export of the deck fingerprints, and the list of
the remaining rows by the store entries each one lights. The rebuild is owed
even if nothing passes: surveil and its kin now enable the admitted
`in-graveyard.land` column.
