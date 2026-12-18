# Capabilities: `removal`, `ramp` and the hate role, first reading

Issue #13075, ADR 0192 Amendment I, points 4, 5 and 9. Read on the
catalogue at `2e2575725` with the rules of this change (12,599 playable
cards), by `bun run capabilities:derive`. None of these rows is admitted:
they are derived and listed, and counted in no column.

## How many cards each rule tags

| Rule                        | Cards |
| --------------------------- | ----: |
| `ramp.enabler`              |   522 |
| `ramp.payoff`               | 7,330 |
| `removal.creature.enabler`  | 1,162 |
| `removal.land.enabler`      |    83 |
| `removal.permanent.enabler` |   604 |
| `removal.spell.enabler`     |   175 |
| `removal.hand.enabler`      |   139 |
| `in-graveyard.any.hate`     |   100 |
| `in-graveyard.land.hate`    |   100 |
| `in-graveyard.creature.hate` |  103 |
| `ramp.hate`                 |    86 |
| `go-wide.hate`              |   181 |

`ramp.payoff` holds 58% of the catalogue: like the `cheat` payoff, it is a
property of the card's cost under another name (every nonland card of mana
value 3 or more), and its magnitude, the mana value, carries what a payoff
is worth more. The reading on real lists
(`docs/research/capability-goals-real-lists.md`) is owed before the family is
admitted.

## Unread hate shapes

Each is named in the generated file under `<family>.hate`, never guessed
into a tag.

| Family         | Cards | Shape                                                        | Among them                                                 |
| -------------- | ----: | ------------------------------------------------------------ | ---------------------------------------------------------- |
| `in-graveyard` |    18 | a cast restriction: the zone it forbids is a closure         | Grafdigger's Cage, Gaddock Teeg, Arcane Laboratory          |
| `in-graveyard` |    11 | a replacement on cards bound for a graveyard                 | Rest in Peace, Dauthi Voidwalker, Darksteel Colossus        |
| `go-wide`      |     8 | an attack restriction on every creature                      | Moat, Ensnaring Bridge, Glacial Chasm, Elephant Grass       |
| `go-wide`      |     2 | an attack paid for by a sacrifice                            | Flooded Woodlands, Reclamation                              |
| `ramp`         |    16 | an untap restriction                                         | Winter Orb, Choke, Blizzard                                 |
| `ramp`         |    16 | a land type change that does not read the basic supertype    | Conversion, Evil Presence, Gaea's Liege                     |
| `ramp`         |     4 | permanents made to enter tapped                              | Kismet, Root Maze, Orb of Dreams                            |

The cast-restriction and graveyard-replacement rows mix hate with cards that
are not hate (Gaddock Teeg, Darksteel Colossus): the closure does not say
which zone or whose cards. Ensnaring Bridge lands in the `go-wide` attack
restriction row, which is where the owner's open question sits: what denies
large attackers has no goal of its own.
