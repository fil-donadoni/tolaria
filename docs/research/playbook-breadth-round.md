# The breadth round: every deck to 15 decided games (issue #13542)

> **Dated:** 2026-12-20, Rome. Games sampled and positions judged at
> `e77d34171` (seed 13542, 100 iterations), prompt `judge-5`, model
> `claude-opus-5-5`, effort high, Play Guidelines v6, no Primer. Store
> rebuilt and exported at `6c1c2f1ea`, catalogue `2ae8c7b155521166`. The run
> directories are private and live on the owner's MacBook
> (`~/playbook-runs/breadth-1*`, `~/playbook-runs/store-13542`). Only
> aggregates appear here.

**Question.** The store was deep on one deck and thin on the others, and the
Playbook Policy reads worse on a deck it never saw (issue #12507). Can one
round bring every playable deck to 15 decided games, and is the model's
answer good enough to store without a Primer?

**Verdict up front.**

- **70 of 71 playable decks hold 15 decided games or more in the store**, as
  the census counts them. One is under, by one game. The count includes the
  opening hands, 18 a deck: on games in play alone, 47 decks are still under
  15 (below).
- **The owner ruled the model right on 57 of 60 sampled positions** (95%),
  and on one more ruled that both moves stand.
- **The store goes from 3,391 to 5,840 entries**; 2,442 of the added ones are
  Synthetic Verdicts of this round.
- **Two holes of the Bot showed up in the sample itself**: it keeps every
  one-land hand (issue #13665), and half the games of the premodern loop
  decks never end (issue #13730).

## The games

`sample --top-up 15`, four top-up rounds (271, 17, 4 and 4 games).

| | |
| --- | --- |
| games written | 696 |
| on the exam side, never played | 83 |
| played | 613 |
| decided | 554 |
| undecided | 59 (9.6%): 52 `timeout`, 7 `resolution-error` |
| positions | 63,696 |

Three decks ended the sample under 15 decided games: `bant-scapeshift` (0),
the only fully playable `pioneer` deck, so it has no opponent in its pool;
`parallax-replenish` and `landstill` (14 each), where about half the games
time out (18 of 34 and 15 of 34). Of the 52 timeouts, 43 are premodern. A
killed game writes no position, so the round does not show the cause; the
owner's reading is loops the Bot does not recognise (issue #13730).

The plan left out 6,057 positions of stalled seats (9.5%); 4,859 of them are
seats that kept a one-land hand.

## The two rounds

| | class round | opening hands |
| --- | --- | --- |
| positions judged | 1,400 | 1,278 |
| without a usable answer, refused at `lower` | 0, 0 | 0, 0 |
| estimate, list-price equivalent | $42.70 | |
| usage, list-price equivalent | $90.98 | $53.50 |

The class round's usage is about twice its estimate. A fill of 13 positions
($0.54) was judged afterwards for four 40-card decks the first census left
under the floor.

Class round, entries per Decision Class and the Bot's own move against the
model's:

| Decision Class | entries | the Bot agrees |
| --- | --- | --- |
| pass | 523 | 40.5% |
| land-drop | 359 | 66.6% |
| declare-attackers | 230 | 69.1% |
| cast | 217 | 54.8% |
| activate | 71 | 53.5% |

The plan apportioned 284 positions to `activate`; most of them are decisions
where the right answer is to pass, and an entry takes the class of the
decision. Per Archetype the Bot agrees least on storm (37.8%) and reanimator
(44.1%), most on aggro (62.7%).

Opening hands: 426 keep-or-mulligan decisions and 852 bottoming ones. The Bot
agrees on 89% of the first and 9% of the second. By lands in the seven:

| lands | hands | the model mulligans | the Bot mulligans |
| --- | --- | --- | --- |
| 0 | 22 | 21 | 22 |
| 1 | 74 | 43 | 0 |
| 2 to 4 | 300 | 1 | 0 |
| 5 or 6 | 30 | 2 | 0 |

**Share per deck.** The largest deck held 74 of the 1,400 class positions
(5.3%); four were left out at export, so no deck is over 5% of the class
round, and over the whole round (2,678) the largest is at 3.4%.

## The owner's sample

30 positions per round, ruled on `/admin/verdicts`.

| | ruled | the model was right | both stand | another move |
| --- | --- | --- | --- | --- |
| class round | 30 | 28 | 1 | 1 |
| opening hands | 30 | 29 | 0 | 1 |
| both | 60 | 57 (95%) | 1 | 2 |

By stratum of the class sample: the 13 positions where the model passes on
the Bot's activation, 13 of 13; the other disagreements, 11 of 13; the
agreements with the Bot, 4 of 4.

Decks with three sampled positions or more: `sam-combo` 3 of 3 and
`mono-green-stompy` 2 of 3, both in the opening hands. The class sample
spreads its 30 positions over 24 decks; none has three.

The two positions ruled against the model were left out of the store. One is
a one-land hand of a deck of one-drops, which the model mulligans and the
owner keeps; the other is a hold where the owner acts in the opponent's end
step.

## Guidelines v6 against the widened draft

Before the round a widened draft of the Play Guidelines (v7) was measured on
the 177 exam Verdicts, three passes each.

| text | agreement with the exam |
| --- | --- |
| none | 81.9% |
| v6 (approved) | 86.1% |
| v7 draft | 84.0% |
| v7 draft, patched | 84.9% |

The draft does not beat v6, so it stays a draft and the round read v6
(issue #13675 carries its revision).

## The store

`playbook:rebuild` on the old store and on each round (0 refused), then
`playbook:export --variants none` over all of them.

| | |
| --- | --- |
| offered to the separability gate | 6,244 |
| kept | 5,840 |
| refused | 404 (382 judgements): must tier 147, owner 14, synthetic 243 |
| curve | 4,418 game questions, 1,898 right |

Entries added, 2,479: by source, synthetic 2,442, must tier 32, owner 5 (the
last two come from the Verdict pack and the Blade as they stand today, not
from this round). By Decision Class:

| Decision Class | added |
| --- | --- |
| mulligan | 1,034 |
| pass | 524 |
| land-drop | 362 |
| declare-attackers | 239 |
| cast | 237 |
| activate | 81 |
| declare-blockers | 2 |

The store now holds 4,355 synthetic entries, 1,422 of the must tier and 63
of the owner. It was loaded with `playbook-service load --replace`; the
service indexes 5,840 entries over 2,565 columns and holds the curve.

**The census** (`playbook:coverage --min-games 15`): 4,355 read decisions
from 1,811 games, 71 decks named, none under 10 decided games, one under 15.

- `mono-green-stompy`, 14 decided games. A 40-card deck of one-drops: most
  of its seats in the sample are stalled ones (a kept one-land hand) and are
  left out by the plan, and the fill found five more games, one short. The
  mulligan rule of issue #13665 is what gives it playable games.

`bant-scapeshift` is at the floor through its opening hands only; its
decisions in play wait for a second playable `pioneer` deck.

**What the floor counts.** The census counts an opening hand as a game of
its own, and this round dealt 18 to every deck. Leaving the hands out, 47 of
the 71 decks hold fewer than 15 games with a read decision in play (the
lowest, `bant-scapeshift` apart, hold 9). The sample did play them: 68 decks
have 15 decided games or more. But the class round chose 1,400 positions of
63,696, about 20 a deck, and the gate refused 243 synthetic entries. The
games left unread hold 90 more positions for those decks, one a game, which
does not close the gap: a floor of 15 games in play needs a larger class
plan on more games, not this sample read again.

## Limits

- The games are the Bot's against itself, so the positions carry its habits:
  one-land keeps (about 17% of the dealt sevens) and loops it does not leave.
- The sample is 30 positions per round; a per-deck agreement exists for two
  decks only.
- Whether the added entries move the Playbook Policy's reading on an unseen
  deck is not measured here: that is issue #13543.
