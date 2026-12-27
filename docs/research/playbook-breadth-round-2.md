# The second breadth round: the store doubled, and the stop rule read (issue #13899)

> **Dated:** 2026-12-27, Rome. Games sampled, positions judged, store rebuilt
> and exported at `7cce82d43f` (seed 138990, 100 iterations), catalogue
> `35e45edffc88566d`, prompt `judge-10`, model `claude-opus-5-5`, effort high,
> the approved Play Guidelines (private `bb5b706`), no Primer. The run
> directories are private and live on the owner's MacBook
> (`~/playbook-runs/breadth-2*`, `~/playbook-runs/store-13899`). Only
> aggregates appear here.

**Question.** After the [first breadth round](playbook-breadth-round.md) the
leave-one-deck-out agreement rose by +3.2 / +4.0 points per doubling. Does a
second doubling still give 1.5 points or more, the owner's threshold for more
breadth?

**Verdict up front.**

- **Breadth goes on, by the rule written before any position was judged** (issue #14933):
  +4.3 points per doubling with the `must` tier, +3.5 without.
- **More than half of that is the mix of decisions, not a better model.** On
  the base store's own decisions the gain is +1.8 and +1.1 per doubling: the
  two fits fall on opposite sides of 1.5. The rule's number decides; this one
  says the next round has little room above the threshold.
- **The store is 2.26 times the base** (4,844 to 10,935 entries).
- **Every one of the 75 playable decks has 18 games or more with a read
  decision in play**; 47 were under 15.
- **The model's move stood on 52 of the owner's 60 sampled positions** (87%).

## The stop-rule reading

Leave one deck out and leave one plan out, seeds 12505, 1, 2, 3, 4, Capability
on; mean [lowest–highest seed], per cent. Both stores were exported on the same
tree, without Parallel Scenarios. The base is the store as it stood before this
round.

| | fit | base (4,355 read) | new (10,446 read) | gain | per doubling |
| --- | --- | --- | --- | --- | --- |
| **deck out** | with `must` | 65.7 [65.2–66.2] | 70.7 [70.6–70.8] | +5.0 | **+4.3** |
| **deck out** | without | 66.6 [66.3–66.8] | 70.7 [70.6–70.9] | +4.1 | **+3.5** |
| plan out | with `must` | 64.5 [63.9–64.9] | 70.1 [70.0–70.3] | +5.5 | +4.7 |
| plan out | without | 65.2 [64.5–65.9] | 70.4 [70.1–70.6] | +5.1 | +4.4 |
| deck seen | with `must` | 67.8 [67.6–68.2] | 72.4 [72.1–72.6] | | |
| deck seen | without | 67.8 [67.1–68.6] | 72.3 [72.2–72.6] | | |

Per doubling divides by log2(10,935 / 4,844) = 1.175. The Bot's own pick agrees
on 50.4% of the base's decisions and 53.0% of the new store's.

**Beside it: what is the mix.** The two stores read different decisions. The
hands, the hardest large class, went from 26% to 18% of the read decisions, and
`pass`, the easiest, from 26% to 30%. Reading both fits on the 4,301 decisions
of the base store that the new one still holds removes that:

| | fit | gain on the same decisions [95% interval] | per doubling |
| --- | --- | --- | --- |
| deck out | with `must` | +2.1 [+1.3, +2.9] | +1.8 [+1.1, +2.5] |
| deck out | without | +1.3 [+0.6, +2.0] | +1.1 [+0.5, +1.7] |
| plan out | with `must` | +2.7 [+2.0, +3.5] | +2.3 [+1.7, +3.0] |
| plan out | without | +2.1 [+1.4, +2.9] | +1.8 [+1.2, +2.4] |

The interval resamples games, 1,000 draws. The gain is real in every row; both
deck-out intervals contain 1.5. This comparison was announced beside the rule,
never in its place.

**Against store-13542** (65.2 / 66.3, the numbers the issue names): +5.5 /
+4.4. Its vectors were older and it held 1,422 `must`-tier entries where this
export writes the originals only, so the difference mixes other changes in.

By Decision Class, deck out, with the `must` tier:

| Decision Class | base | new | the same decisions, new − base | the Bot, new store |
| --- | --- | --- | --- | --- |
| pass | 85.8 | 90.1 | +3.2 | 42.5 |
| land-drop | 73.6 | 77.9 | +3.4 | 66.0 |
| declare-attackers | 78.9 | 82.7 | +3.5 | 71.8 |
| cast | 53.2 | 55.1 | +3.3 | 57.1 |
| mulligan | 48.3 | 47.4 | -0.3 | 37.7 |
| activate | 16.3 | 13.6 | -3.2 | 53.8 |

Two classes do not learn from breadth. `mulligan` does not move with 699 more
hands. On `activate` the Policy finds the move about one time in seven: when
activating is right, it mostly answers something else, and the Bot does better.

## The games

`sample --top-up 18`, four top-up rounds.

| | |
| --- | --- |
| games written | 897 |
| on the exam side, never played | 85 |
| played | 812 |
| decided | 716 |
| undecided | 96 (11.8%): 84 `timeout`, 12 `resolution-error` |
| positions | 83,591 |

Three decks ended under 18 decided games: `enchantress` (16), `mono-red-combo`
and `tron` (17 each). The timeouts are slow games, not loops. The resolution
errors are two faults: naming a land card (issue #14754, fixed after the
sample) and a category choice with no legal answer (issue #14890).

The plan left out 6,668 positions of stalled seats (8.0%).

## The two rounds

| | class round | opening hands |
| --- | --- | --- |
| positions planned | 5,400 | 900 |
| judged | 5,398 | 900 |
| refused at `lower` | 0 | 0 |
| estimate, list-price equivalent | $164.71 | about $27 |
| usage, list-price equivalent | $345.89 | $39.28 |

Two positions no longer rebuilt at `render`. The class round reached the usage
limit on the way: the failed answers were asked again, and entries were
lowered only once all 5,398 had one.

| Decision Class of the answer | entries | the Bot agrees |
| --- | --- | --- |
| pass | 1,974 | 42.2% |
| land-drop | 1,408 | 66.0% |
| declare-attackers | 889 | 73.7% |
| cast | 811 | 56.5% |
| activate | 316 | 54.7% |

**When the Bot activates, it is mostly wrong.** On the 1,096 positions where it
chose an activation, the model passes on 803 (73%), picks another move on 150
and agrees on 143 (13%). In its own upkeep the model passes on 158 of 173, in
its own draw step on 70 of 73. The owner ruled the model right on all 13 such
positions of the sample. The games are at 100 iterations; how often production
does this is not measured.

On the hands the Bot agrees on 390 of 900 (43.3%): 300 keep-or-mulligan
decisions and 600 bottoming ones.

**Share per deck.** The largest deck holds 2.1% of the round.

## The owner's sample

30 positions per round, ruled on `/admin/verdicts`. The rulings counted are the
first ones. Each disagreement was then discussed.

| | ruled | the model was right | both stand | another move | against the model after the discussion |
| --- | --- | --- | --- | --- | --- |
| class round | 30 | 23 | 3 | 4 | 3 |
| opening hands | 30 | 26 | 0 | 4 | 2 |
| both | 60 | 49 (82%) | 3 | 8 | 5 |

The model's move stands on 52 of 60 (87%), 55 of 60 after the discussion. The
first round's figure was 58 of 60. The class sample is drawn mostly from
disagreements with the Bot (26 of 30), so it does not estimate the store.

Decks with three sampled positions or more, first rulings:
`mono-green-amulet-titan` 5 of 5, `stiflenought` 3 of 3, `abzan-greasefang` 3 of
3, `stompy` 5 of 6, `vc-esper-artifacts` 2 of 3.

The five positions still ruled against the model were left out of the store.

## The store

`playbook:rebuild` on the old store and on the round (0 refused), then
`playbook:export --variants none`. The store that is loaded keeps the 574
Parallel Scenarios and so holds every `must` original out; the one that is read
has the `must` tier and no Parallel Scenario.

| | loaded | read |
| --- | --- | --- |
| offered to the separability gate | 11,299 | 11,269 |
| kept | 11,083 | 10,935 |
| refused | 216: synthetic 202, owner 14 | 334: synthetic 202, must tier 118, owner 14 |

Entries added to the loaded store, net: 6,091, all of them synthetic (4,992 to
11,083). By Decision Class:

| Decision Class | added |
| --- | --- |
| pass | 1,973 |
| land-drop | 1,406 |
| declare-attackers | 889 |
| cast | 809 |
| mulligan | 699 |
| activate | 315 |

The gate's refusals fall almost only on the hands: 199 of the 202.

It was loaded with `playbook-service load --replace`; the service indexes
11,083 entries over 2,914 columns and holds the curve. It holds no Policy, as
before: `policy.export` refuses a fit that gets a suite rule wrong, and this one
gets 251 of 690 wrong.

**The census** (`playbook:coverage --min-games 15`): 10,446 read decisions from
3,225 games, no playable deck under 15. **In play**, the opening hands left out,
none of the 75 is under 15 either; the lowest are `azorius-control` and
`bant-scapeshift` (18), `abzan-greasefang` and `izzet-phoenix` (19).
`eldrazi-ramp` has 4 and is retired.

## Inputs for issue #13544

Every deck over 100 read decisions, 58 of them (one in the base). Deck out, per
cent, five seeds; *left out − seen* and the Bot's column are of the fit with the
`must` tier. Most hold 100 to 200 decisions, so one deck's reading moves by
several points on its own.

| deck | plan | read | deck out, with `must` | deck out, without | left out − seen | the Bot |
| --- | --- | --- | --- | --- | --- | --- |
| `mono-green-amulet-titan` | ramp | 704 | 61.1 [59.8–63.1] | 61.3 [60.4–62.1] | -6.1 | 53.3 |
| `br-reanimator` | reanimator | 212 | 71.3 [64.2–73.6] | 71.7 [71.2–73.1] | -5.8 | 55.7 |
| `robots` | artifacts | 197 | 71.9 [69.0–73.1] | 72.3 [70.6–74.1] | -0.7 | 49.2 |
| `vc-lsv-combo` | storm | 197 | 58.3 [57.4–59.9] | 58.8 [57.9–59.9] | -1.3 | 47.7 |
| `the-rock` | midrange | 194 | 71.4 [70.6–72.7] | 70.3 [69.1–71.1] | -0.5 | 51.5 |
| `merfolk` | tempo | 189 | 72.0 [70.4–74.6] | 71.5 [70.9–72.0] | -1.2 | 54.5 |
| `living-end` | graveyard | 187 | 74.8 [73.3–75.9] | 75.2 [74.3–75.9] | -1.6 | 44.9 |
| `vc-esper-artifacts` | artifacts | 186 | 64.2 [62.4–65.6] | 65.6 [65.1–66.7] | -1.5 | 44.1 |
| `survival` | graveyard | 181 | 75.4 [74.0–76.2] | 75.8 [75.1–76.8] | -0.1 | 56.4 |
| `izzet-affinity` | artifacts | 177 | 74.5 [72.9–76.3] | 74.5 [72.9–75.7] | -3.2 | 52.0 |
| `bg-sacrifice` | midrange | 172 | 77.2 [75.6–79.7] | 75.1 [73.8–76.7] | +0.9 | 52.3 |
| `hardened-scales` | artifacts | 169 | 69.8 [68.6–71.0] | 68.8 [66.3–71.0] | -2.2 | 51.5 |
| `vc-caleb-ug-artifacts` | artifacts | 169 | 67.3 [66.3–69.8] | 66.5 [65.1–67.5] | +0.0 | 46.7 |
| `grow` | tempo | 166 | 77.6 [76.5–78.3] | 78.0 [77.1–78.9] | -1.1 | 53.0 |
| `zombie-infestation-aggro` | graveyard | 166 | 72.0 [69.9–72.9] | 71.6 [69.9–72.9] | -1.3 | 49.4 |
| `vc-lsv-uw-control` | control | 161 | 62.0 [60.9–62.7] | 62.7 [61.5–64.0] | -4.0 | 49.7 |
| `esper-blink` | midrange | 159 | 67.5 [66.7–68.6] | 68.7 [66.0–70.4] | +0.0 | 49.7 |
| `uw-flash` | tempo | 159 | 80.3 [79.9–81.1] | 80.4 [79.2–81.1] | +1.0 | 69.2 |
| `le-deck` | control | 158 | 66.2 [65.8–67.1] | 66.5 [65.2–67.7] | -9.7 | 68.4 |
| `madness-threshold` | graveyard | 156 | 73.7 [72.4–75.0] | 74.6 [71.8–76.9] | -0.9 | 55.8 |
| `w-u-b-g-goryo-s` | reanimator | 156 | 76.3 [74.4–78.2] | 76.5 [74.4–78.2] | -0.6 | 52.6 |
| `dimir-midrange` | midrange | 154 | 74.9 [74.0–76.6] | 73.8 [72.1–76.0] | +1.7 | 51.9 |
| `titan-shift` | ramp | 154 | 65.3 [63.6–67.5] | 65.7 [63.0–69.5] | -3.2 | 53.9 |
| `landstill` | control | 153 | 72.7 [71.2–73.2] | 71.5 [70.6–72.5] | +0.8 | 49.0 |
| `full-english-breakfast` | reanimator | 148 | 75.4 [74.3–77.0] | 76.1 [74.3–77.7] | +0.9 | 48.0 |
| `hammer-time` | artifacts | 148 | 60.9 [58.8–62.2] | 61.8 [59.5–63.5] | +0.9 | 48.6 |
| `mono-black-control` | control | 147 | 76.1 [74.8–77.6] | 76.3 [76.2–76.9] | -0.4 | 59.2 |
| `mono-u-tempo` | tempo | 147 | 88.8 [87.8–91.8] | 89.3 [88.4–90.5] | -0.1 | 71.4 |
| `oath-ponza` | combo | 147 | 67.2 [65.3–68.7] | 66.9 [66.0–68.0] | -0.5 | 45.6 |
| `vc-lsv-bw-midrange` | midrange | 147 | 76.5 [75.5–77.6] | 73.9 [71.4–75.5] | +0.5 | 56.5 |
| `tron` | ramp | 146 | 73.2 [71.9–74.7] | 77.0 [75.3–78.1] | -5.6 | 56.8 |
| `angry-ghoul` | reanimator | 143 | 63.5 [62.2–65.0] | 63.5 [62.2–65.0] | -2.0 | 58.7 |
| `psychatog` | control | 141 | 75.6 [73.8–78.0] | 75.5 [74.5–76.6] | -1.0 | 52.5 |
| `elves` | combo | 136 | 66.0 [64.7–67.6] | 64.9 [62.5–67.6] | +0.6 | 45.6 |
| `uw-control` | control | 136 | 84.7 [83.1–86.0] | 84.4 [83.8–85.3] | -0.4 | 65.4 |
| `indomitable-creativity` | combo | 135 | 65.5 [63.0–66.7] | 65.8 [63.0–67.4] | -4.7 | 51.1 |
| `stiflenought` | tempo | 135 | 79.4 [77.8–80.7] | 79.9 [78.5–80.7] | -0.6 | 60.7 |
| `vc-caleb-oath` | combo | 134 | 56.0 [53.0–59.0] | 56.0 [54.5–57.5] | -1.5 | 45.5 |
| `vc-caleb-ub-flash` | combo | 134 | 76.0 [74.6–77.6] | 76.3 [73.9–79.1] | -0.6 | 53.0 |
| `reanimator` | reanimator | 133 | 66.6 [63.9–69.9] | 65.6 [64.7–66.2] | -0.5 | 48.1 |
| `sam-combo` | combo | 133 | 66.2 [64.7–67.7] | 66.8 [65.4–67.7] | -1.1 | 39.8 |
| `enchantress` | control | 132 | 67.1 [65.2–69.7] | 67.4 [65.9–68.2] | -0.8 | 52.3 |
| `bant-scapeshift` | unassigned | 126 | 62.9 [60.3–65.9] | 59.8 [58.7–61.1] | -3.3 | 44.4 |
| `mono-black` | midrange | 126 | 84.8 [84.1–86.5] | 84.1 [82.5–86.5] | -1.4 | 66.7 |
| `neobrand` | combo | 118 | 72.5 [71.2–73.7] | 72.0 [70.3–72.9] | +0.7 | 46.6 |
| `mono-red-combo` | combo | 116 | 67.2 [66.4–68.1] | 66.2 [64.7–68.1] | -0.5 | 45.7 |
| `abzan-greasefang` | unassigned | 113 | 66.0 [65.5–66.4] | 65.0 [62.8–69.0] | -1.1 | 47.8 |
| `aluren` | combo | 112 | 69.3 [66.1–73.2] | 68.0 [67.9–68.8] | -0.7 | 50.9 |
| `parallax-replenish` | combo | 109 | 62.0 [60.6–64.2] | 61.8 [59.6–64.2] | +2.0 | 39.4 |
| `doomsday` | combo | 106 | 63.6 [62.3–66.0] | 64.7 [62.3–66.0] | -3.6 | 50.0 |
| `rakdos-aggro` | aggro | 106 | 65.7 [65.1–66.0] | 66.0 [64.2–67.0] | +0.2 | 50.9 |
| `stasis` | control | 106 | 69.4 [67.0–71.7] | 68.1 [65.1–70.8] | -3.0 | 61.3 |
| `vc-caleb-rg-aggro` | aggro | 105 | 60.0 [57.1–61.9] | 59.0 [56.2–61.0] | +0.0 | 47.6 |
| `vc-lsv-naya` | aggro | 104 | 66.7 [64.4–69.2] | 66.5 [64.4–68.3] | -1.7 | 51.0 |
| `domain-zoo` | aggro | 103 | 73.8 [70.9–75.7] | 74.4 [72.8–76.7] | -3.5 | 45.6 |
| `erhnamgeddon` | aggro | 103 | 72.4 [69.9–75.7] | 69.5 [68.9–69.9] | +1.0 | 52.4 |
| `terrageddon` | aggro | 102 | 66.3 [65.7–67.6] | 66.3 [63.7–68.6] | -1.0 | 45.1 |
| `temur-lessons` | unassigned | 101 | 77.2 [74.3–79.2] | 78.4 [76.2–81.2] | -0.2 | 57.4 |

Per plan. *Plan out − deck out* under 0 means the deck's own family helped.

| plan | read | plan out, with `must` | plan out − deck out | without `must` | plan out − deck out |
| --- | --- | --- | --- | --- | --- |
| reanimator | 792 | 68.3 [67.0–69.6] | -2.6 | 70.6 [69.1–71.8] | -0.4 |
| unassigned | 527 | 66.8 [66.2–67.9] | -1.7 | 67.7 [66.8–69.8] | -0.4 |
| control | 1134 | 70.7 [69.9–71.3] | -0.8 | 70.5 [70.1–70.9] | -0.9 |
| artifacts | 1046 | 67.6 [66.9–68.2] | -0.7 | 67.2 [66.7–68.2] | -1.2 |
| ramp | 1039 | 63.0 [62.2–64.1] | -0.7 | 63.5 [62.2–64.2] | -1.1 |
| aggro | 1727 | 72.3 [71.6–72.8] | -0.6 | 72.5 [71.9–73.1] | -0.2 |
| midrange | 1039 | 75.1 [73.9–75.8] | -0.1 | 75.3 [74.8–75.7] | +0.8 |
| combo | 1459 | 67.0 [66.3–67.8] | -0.1 | 67.2 [66.7–67.9] | +0.5 |
| storm | 197 | 58.3 [57.4–59.9] | +0.0 | 58.8 [57.9–59.9] | +0.0 |
| tempo | 796 | 79.4 [78.4–80.2] | +0.2 | 78.7 [78.1–79.1] | -0.6 |
| graveyard | 690 | 74.2 [73.8–75.4] | +0.2 | 74.4 [73.5–74.9] | +0.1 |

## Limits

- **The Bot that played is weaker than production's**: 100 iterations, where
  production has a ceiling of 1,320. That changes which positions are reached,
  not the model's answers to them. Issue #14776 measures what the iterations
  buy.
- The undecided games are not random: they are the slow ones.
- The rule reads agreement with the model's answers, not strength in games.
