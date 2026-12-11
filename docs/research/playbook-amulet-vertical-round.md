# The Amulet Titan vertical round, and its Deck Primer measured (issue #12192)

> **Dated:** 2026-12-10/11, Rome. The games, the selection and the rendering
> ran at `8553ffaa6` (PR #12268, the vertical round's tooling). The answers
> are prompt `judge-5`: every position with a floating pool was re-judged
> after the fix at `723dac4d6` (PR #12384, issue #12382,
> `judge-mana-pool-rejudge.md`). The model is `claude-opus-5-5`, effort high.
> The run directories are private and live on the owner's MacBook
> (`~/playbook-runs/amulet-*`). Only aggregates appear here.

**Question.** The Mono-Green Amulet Titan Deck Primer was written from expert
sources and approved by the owner (issue #11987). Does reading it make the
model's answers better on Amulet's own decisions? And how far is the Bot's own
Amulet play from the model's?

**Verdict up front.**

- **The Primer is kept, at +80 points.** On 30 owner-ruled positions where
  the Primer changes the model's answer, the model with the Primer is right on
  **27**. Without it, it is right on **3**.
- The Primer changes the answer on **47 of 400** positions (12%). Most of
  those are in activate, cast and land-drop.
- **The Bot agrees with the model on 57% of Amulet's game decisions.** On its
  opening hands it agrees on **36%**.

## The round

- **Games.** `sample --focus mono-green-amulet-titan` played Amulet against
  the whole Modern field: 20 lists, the mirror included. It played 80 games:
    - 17 fell on the exam side of the split and were never played.
    - 8 were killed at the 1,200-second limit.
    - **55 were decided**, with at least 1 and at most 4 against each opponent.

    A first pass was run with the laptop sleeping and timed out on most of its
    games. Those games were deleted and replayed on the same seeds with the
    machine kept awake (`caffeinate -dims`, lid open).

- **Positions.** The games held 3,582 positions, and Amulet decided 1,935 of
  them. `plan --focus` chose **400** by Decision Class: activate 65, cast 91,
  declare-attackers 59, land-drop 102, pass 83. Each was mapped to the Deck
  Primer.
- **Texts.** The approved Play Guidelines are land-drop, declare-blockers,
  pass (v6) and cast. They sit in open private PRs, so they were read from the
  synthetic-1-v6 snapshot. **Arm A** read them plus the Amulet Deck Primer.
  **Arm B** read the Guidelines only: Amulet's plan, ramp, has no approved
  Archetype Primer, so B is the clean "without".
- **Opening hands.** `plan --deck` dealt 120 hands: 7, 6 and 5 cards, 20 each
  on the play and on the draw. They were judged with the Deck Primer.

## The Bot against the model (arm A)

| Decision Class                          | the Bot's own move agrees with the model |
| --------------------------------------- | ---------------------------------------- |
| activate                                | 16/38 (42.1%)                            |
| cast                                    | 57/99 (57.6%)                            |
| declare-attackers                       | 44/59 (74.6%)                            |
| land-drop                               | 51/87 (58.6%)                            |
| pass                                    | 61/117 (52.1%)                           |
| **all**                                 | **229/400 (57.3%)**                      |
| opening hands: keep / mulligan / bottom | **43/120 (35.8%)**                       |

The classes here are those of the move the model chose. The selection's
strata are the classes of the move the Bot played.

The opening hand is where the Bot is furthest from the model. Its rule today
mulligans only a hand with no lands or no spells, and bottoms by a fixed land
share. Amulet keeps and bottoms by what the hand does.

## The Deck Primer's measured delta

Amulet has 2 exam Verdicts, under the 10 the rule needs. So the measure is an
owner-ruled sample of the round, drawn where the measure can tell the two
arms apart: the positions where A and B answer differently. There are 47 of
400; there were 45 before the re-judging. The other 353 answers are the same
with or without the Primer. The owner ruled 30 of the positions on the
admin board. Each position showed arm A's answer and the Bot's own move,
never arm B's.

|                             | right, per the owner |
| --------------------------- | -------------------- |
| A: Guidelines + Deck Primer | **27/30**            |
| B: Guidelines only          | 3/30                 |

Before the re-judging of issue #12382, the split was 29/30 against 0/30. Of
the 4 rulings the re-judging moved:

- 2 changed in arm B only.
- 1 swapped between the arms.
- 1 became "pass" in both arms, against the owner's ruling.

The Primer's header records **+80 points** (tolaria-playbook PR #15). The
owner's overall reading: high quality from the model.

## The store

The round's entries were exported with the store's (`playbook-export
--store`, at `48ebd6be4`) and loaded with `playbook-service load --replace`
into the service's local database. The service is not deployed (PRD issue
#11330). At its next start it indexed **3,380 entries** and held the curve.

|                                       | the last store (issue #12172) | this store                                        |
| ------------------------------------- | ----------------------------- | ------------------------------------------------- |
| entries kept by the separability gate | 2,851 of 3,384                | **3,380 of 3,920**                                |
| synthetic                             | 1,400                         | 1,919: 1,400 + 400 Amulet game + 119 Amulet hands |
| `must` tier, owner                    | 1,393, 58                     | 1,403, 58                                         |
| curve: slope on `ln(confidence)`      | 0.330                         | **0.165**                                         |
| synthetic questions right when asked  | 667/1,400 (47.6%)             | 894/1,919 (46.6%)                                 |

- The gate refused 1 of the 520 new synthetic entries: an opening hand.
- The synthetic entries also carry the floating-pool re-judging of issue
  #12382.
- The store now holds 119 **mulligan** entries, its first.

The curve's confidence slope halved. On this store, a proposal's
pull depends on its confidence even less than before. This round does not
say why. Issue #12396 measures that pull in games.

## What this does not measure

Nothing here says what the Playbook does to the Bot in a game. The store is
asked once per real decision, at the root. Its pull weight ships at 0 under
the freeze of PRD issue #11330. Issue #12396 measures it: paired Amulet games
with and without the Playbook, the moves it changes, and whether those
changes are right.
