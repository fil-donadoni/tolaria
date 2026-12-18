# Arm Census — trial run (issue #11173)

> **Dated:** 2026-12-18, base `b03c0795a`, experiment branch
> `exp/arm-census-trial` at `7da168bf6` (harness `c9190a8c8`, never
> merged). Run on the development MacBook (Apple M1 Pro, 8 cores, 16 GB,
> Bun 1.3.9), three games in parallel, while the machine also served other
> sessions: load average 15–22 throughout. **Every number below is as of
> those commits, that machine and that day.** Slice of PRD issue #11172.

**Question.** Before anything lands on base: does the Arm Census produce a
reading at all, what does its noise floor look like, what does it cost, and
how large must the deciding run be?

**Verdict: FEASIBLE** — the Placebo flip rate (15.9%) sizes the deciding run
at about 41 games, 1.7 seatings per deck, inside the two-seating limit. Two
things for the owner to weigh before confirming (§ 7): the Placebo interval
reaches 2.4 seatings at its upper end, and a search costs about 30 s on this
machine, so the deciding run is roughly 150 search-hours and has to be
sharded.

## 1. The instrument

- **Harness.** `scripts/exp/arm-census-trial.ts` wraps `runHeadlessGame` at
  its injectable search seam. At every decision the deciding seat's
  position is projected (`projectPublicState`) and rehydrated
  (`projectedToGameState`), with both decklists as Deck Knowledge (the
  `expert` informed knobs, `useVsAiDriver`). The base arm searches it. On
  one real root decision in three, the same root is searched again under
  every arm. The game always continues with the base arm's move.
- **Arms.** All arms use the base seed except Placebo and the judge:
  - base;
  - null: base config, same seed;
  - Placebo: seed XOR `0x5a5a5a5`;
  - Clairvoyant: the opponent's true Hand in every world;
  - Dose: the true Hand in exactly 25% and 50% of worlds;
  - judge: Clairvoyant with seed XOR `0x3c3c3c3`.

  The measuring arms are a new `OpponentModel` value
  (`{ kind: "true-hand", hands, share }`) carried by a `SearchVariant`. The
  harness supplies the true Hand out of band. `determinize` keeps the
  `knownTo` hand cards and fills the other hand slots from the true Hand.
  It samples the Library from the Unseen Remainder with that Hand struck,
  and it refuses to run without a supplied Hand.
- **Records.** Each arm's move is recorded by its canonical move key
  (`moveKey`). The record also holds the judge's mean reward per candidate
  for the regret. Root rules read the wire-viewpoint root in every arm.
- **Budget.** 1320 iterations (the `expert` Difficulty budget), never
  wall-clock. 11 of 185 base searches stopped earlier on the
  deterministic `"settled"` rule (the leader's visit lead could not be
  caught). No timer stopped any search.
- **ADR 0186 freeze.** The run added no weight, preference, root rule or
  dominance prune, and ran no Verdict promotion. The arms are measurement
  variants on `exp/`.

## 2. Population, seeds, pairings

The pairing seed is `11173 + format index` and the game seed is
`111730 + format index`. Each pairing was drawn from the format's playable
lists. Seat A is on the play.

| Format       | Pool                                                                                 | Pairing (A vs B)                            |
| ------------ | ------------------------------------------------------------------------------------ | ------------------------------------------- |
| Premodern    | 25 (`data/premodern-metagame-decks.json`)                                            | The Rock vs Terrageddon                     |
| Modern       | 13: 9 metagame lists + Living End, Merfolk, Neobrand, Tron                           | Esper Blink vs Tron                         |
| Vintage Cube | 9 `[VC]` lists, frozen from the PRD comment into `scripts/exp/vintage-cube-lists.json` | Caleb RG Aggro vs Caleb UG Artifacts        |

The Modern pool has 13 lists, not the PRD's 14:
`data/modern-metagame-decks.json` carries 9 metagame lists today, not 10.
Every name in the three pools resolves in the card registry.

## 3. How each game ended

All three games reached a decided result, with no guard stop and no arm
error.

| Game         | Result                | Turns | Real root decisions (A / B) | Sampled |
| ------------ | --------------------- | ----: | --------------------------- | ------: |
| Premodern    | B wins (life)         |    12 | 61 (6 / 55)                 |      21 |
| Modern       | A wins (life)         |    15 | 85 (78 / 7)                 |      29 |
| Vintage Cube | A wins (life)         |     9 | 39 (22 / 17)                |      13 |

Two games were lopsided: The Rock (6 decisions) and Tron (7) were stuck on
two lands, with no land in hand. A replay of each game from its recorded
moves (`scripts/exp/replay-move-parity.ts`) ruled out the harness. At
every decision, the full state and the wire viewpoint offered the same
legal move kinds. These were mana screws, not a harness fault. They
matter for sizing all the same: a game yields 39–85 real decisions, mean
61.7, not the 72 the PRD assumed.

## 4. The base arm searched the wire viewpoint

The harness checked every one of the 814 decisions before searching. It
looked at each opponent hidden-zone card in the state the arms searched,
and flagged any card that was neither a placeholder nor `knownTo` the
searcher.

- **Hand:** 0 cards in all three games.
- **Opponent instance ids:** none of the opponent's real hand instance ids
  appeared in the searched state (0 in all three games).
- **Library:** 0 named cards in Premodern and Cube. Modern had named
  Library cards between turns 3 and 6. In those positions Esper Blink had
  seen Tron's whole hand (every card `knownTo` A, none hidden on the wire),
  so the adapter rebuilt Tron's Library from the Deck Knowledge remainder
  (`makeRealLibrary`). That is what production grants. The replay check
  (`scripts/exp/replay-leak-check.ts`) splits hand from Library and
  confirms 0 violations: no named Library card while any opponent hand
  card was hidden on the wire. In 6 of Modern's 29 sampled positions the
  base arm therefore already knew the true Hand, as the production client
  would.

## 5. The readings (63 sampled positions)

Rates are flips against the base arm's move. The intervals are 95%: Wilson
over decisions, and a bootstrap that resamples the 3 games. With three
clusters the game interval is coarse.

| Arm         | Flips / n | Rate  | Wilson 95%    | Game-bootstrap 95% |
| ----------- | --------- | ----- | ------------- | ------------------ |
| null        | 0 / 63    | 0.0%  | 0.0 – 5.7%    | 0 – 0              |
| Placebo     | 10 / 63   | 15.9% | 8.9 – 26.8%   | 4.8 – 30.8%        |
| Clairvoyant | 10 / 63   | 15.9% | 8.9 – 26.8%   | 9.5 – 30.8%        |
| Dose 25%    | 9 / 63    | 14.3% | 7.7 – 25.0%   | 4.8 – 30.8%        |
| Dose 50%    | 8 / 63    | 12.7% | 6.6 – 23.1%   | 4.8 – 23.1%        |

Flips by format:

| Format    | Sampled | Placebo | Clairvoyant | Dose 25% | Dose 50% |
| --------- | ------: | ------: | ----------: | -------: | -------: |
| Premodern |      21 |       1 |           2 |        1 |        1 |
| Modern    |      29 |       5 |           4 |        4 |        4 |
| Cube      |      13 |       4 |           4 |        4 |        3 |

What the table says:

- **Null run.** Two identically configured arms flipped 0 of 63 times: the
  instrument manufactures no signal.
- **Noise floor.** A new seed alone changes about one root decision in six.
- **Signal, indicative only.** Clairvoyant − Placebo is +0.0 points (game
  bootstrap −3.4 to +4.8). The Dose-50% capture is undefined with a zero
  signal. Of the Dose flips, 6 of 9 (25%) and 6 of 8 (50%) landed on the
  Clairvoyant arm's move. Sixty-three positions cannot read a 3-point
  effect. This is not the exit-rule reading.
- **Regret.** Judged by the independently seeded Clairvoyant judge, the
  mean regret is 0.0073 reward for the base arm and 0.0068 for the Placebo
  arm (n = 63 each). The flips this sample saw are mostly between
  near-equal moves.

## 6. Cost

All figures are wall clock on a loaded machine, so they are upper-side for
an unloaded core. The three processes shared 8 cores with other sessions
at load average 15–22, about 0.75 core each.

- **One search at 1320 iterations:** median 29–30 s per game, p90
  44–69 s, max 93 s (base arm, real decisions). The per-arm means range
  from 21 to 38 s. Clairvoyant and judge are the cheapest: a world with
  the true Hand ends sooner.
- **Searches per position:** a sampled position costs 7 searches (base,
  null, Placebo, Clairvoyant, two Doses, judge), about 3.5 minutes.
- **Root decisions per seat per game:** Premodern 6 / 55, Modern 78 / 7,
  Cube 22 / 17.
- **Trial wall clock:** 1 h 08 m (Cube), 1 h 21 m (Premodern) and 2 h 12 m
  (Modern), run in parallel from 09:09 to 11:21 (Rome).

## 7. Sizing the deciding run

The PRD § Staging formula needs 7.84 · (p₀(1−p₀) + p₁(1−p₁)) / 0.03²
decisions, for 80% power at two-sided 5% to tell p₁ = p₀ + 3 points from
p₀. It reproduces the PRD table (10% → 1769, 15% → 2396, 30% → 3755). Like
the table, it assumes independent decisions, so it is optimistic.

The numbers below use 61.7 real decisions per game and 48 decks.

| Placebo rate       | Decisions | Games | Seatings per deck |
| ------------------ | --------: | ----: | ----------------: |
| 8.9% (Wilson low)  |      1614 |    27 |              1.13 |
| **15.9% (point)**  |  **2498** |    41 |          **1.71** |
| 26.8% (Wilson high) |     3533 |    58 |              2.42 |

**At the point estimate, the deciding run is 41 games and about 2500
positions, each deck seated 1.7 times: FEASIBLE under the two-seating
rule.** The upper end of the Placebo interval would cross two seatings. The
deciding run's own Placebo rate settles that, and the "more than two →
back to the owner" stop still applies if it does.

At this machine's rate, the deciding run measures every position: 41
games, about 2500 positions, 6 measuring searches on top of the base's,
about 30 s each. That is roughly 150 search-hours. On hosted runners
(6-hour job cap) it is some 25–30 position shards, plus the base games
that produce the positions. This is the PRD's planned shape: play once,
save positions, shard, merge.

## 8. For the owner to decide

The verdict is FEASIBLE on the rule. Confirming it is the owner's judgment
on two numbers:

1. **Noise floor:** 15.9% (8.9–26.8%). It makes the deciding run about 41
   games, against the 25 the PRD hoped for.
2. **Cost:** about 30 s per search at 1320 iterations, about 150
   search-hours for the deciding run, sharded on hosted runners.

If both are acceptable, the durable slices proceed as the PRD stages them.
If not, nothing has landed: the harness lives only on
`exp/arm-census-trial`.
