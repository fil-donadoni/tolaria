# How many enablers have a count a rule can read (ADR 0192, Amendment I)

> **Measured at `5e4a5848f` (2026-12-17)**, with the script this note ships.

## The question

Amendment I, point 6: an enabler carries how much beside its tag — how many
cards, chosen or not, once or repeatable — read from its structure. A count
computed in play is reported unread. Before that is promised for a family,
issue #13074 asks how many enablers of each family have a count that can be
read at all.

## Method

`bun run capability:counts` (`scripts/lib/capability-counts.ts`) reads every
playable catalogue card. An enabler is a card on a family's enabler side. Its
count is read one of three ways:

- **quantities**: the family's enabler rule reads how much each card gives.
  Only `in-graveyard` does so in this change. The count is readable when the
  rule reports none of the card's means unread.
- **magnitude**: the family's enabler already carries the tokens it makes
  (`go-wide`, `sacrifice-fodder`). Same test.
- **proxy**: no rule reads the count yet. The proxy asks whether every amount
  on the card's scripts is a literal. It reads the whole card, not only the
  means that enables the goal, so it can err either way: a damage X elsewhere
  makes a card unreadable, and an enabler that moves only itself reads as
  readable.

A card with a body no rule can read (an imperative closure with no script)
never has a readable count.

## Result

| family | count read by | enablers | readable count | share |
| --- | --- | ---: | ---: | ---: |
| `in-graveyard` | quantities | 1917 | 1856 | 97% |
| `cheat` | proxy | 150 | 144 | 96% |
| `trigger` | proxy | 441 | 419 | 95% |
| `discard` | proxy | 660 | 639 | 97% |
| `land-enters` | proxy | 217 | 207 | 95% |
| `spells-cast` | proxy | 62 | 60 | 97% |
| `artifact-count` | proxy | 1453 | 1343 | 92% |
| `cheap-spell` | proxy | 2576 | 2329 | 90% |
| `go-wide` | magnitude | 610 | 584 | 96% |
| `sacrifice-fodder` | magnitude | 870 | 841 | 97% |

**Nine enablers in ten or more have a readable count, in every family.** The
lowest share is a proxy's: `cheap-spell`, 90%. A family's own rule will read
only the means that enables, so these shares are a first bound, not a
promise.

**`in-graveyard`, the family read here, is readable on 97% of its enablers.**
The 39 cards whose rule reports a count computed in play hold the counts no
card can state: a whole hand (Wheel of Fortune, Lion's Eye Diamond), every
land (Armageddon, Jokulhaups), what is left after a keep (Balance,
Cataclysm), a cumulative upkeep (Polar Kraken), X (Sickening Dreams), a reveal
until a card is found (Hermit Druid). The 22 more counted unreadable above
have a body no rule can read. The derived file lists each of the 39 among its
`unread` rows.

Per goal of `in-graveyard`:

| goal | enablers | literal count | chosen | repeatable |
| --- | ---: | ---: | ---: | ---: |
| `in-graveyard.any` | 1917 | 1856 | 1739 | 685 |
| `in-graveyard.land` | 885 | 844 | 694 | 400 |
| `in-graveyard.creature` | 1185 | 1147 | 1003 | 538 |

Most enablers choose the cards they put there (78% of the land variant's). The
unchosen ones are mills, random discards and sweeps. Fewer than half repeat.

## What this changes

- The three quantities are read for `in-graveyard` only. They are items of the
  admitted `in-graveyard.land.enabler` side in the `cap` family:
  `cap.in-graveyard.land.enabler.{cards,chosen,repeatable}.<zone>.<seat>`.
- Another family gets its quantities when its own rule reads them. These
  shares say that rule will find most counts written down.
- What an unchosen mill is worth in land cards depends on the list. That
  product is the Deck Needs' to compute (`deckNeeds.ts`), and it is not built
  here.
