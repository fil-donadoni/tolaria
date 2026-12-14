# The first mulligan round on Amulet Titan, and its keep rules measured (issue #12024)

> **Dated:** 2026-12-14, Rome. The hands were dealt and rendered on
> 2026-12-10 for issue #12192 (run `amulet-hands-1`, seed 11346). Both arms
> measured here were judged on 2026-12-14 at `25e15ed49`, prompt `judge-5`,
> model `claude-opus-5-5`, effort high. The run directories are private and
> live on the owner's MacBook (`~/playbook-runs/hands-12024-*`). Only
> aggregates appear here.

**Question.** The Mono-Green Amulet Titan Deck Primer (issue #11987) carries
keep rules. Do they make the model's mulligan answers better? How far is the
Bot's present mulligan from the model's? And does the Playbook's mulligan
proposal get weight? The pass rule was confirmed by the owner before any
model call (issue #12024, comment of 2026-12-14).

**Verdict up front.**

- **The keep rules are kept.** On the 24 hands where they change the model's
  answer, the owner ruled the model with them right on **23** and the model
  without them right on **0**.
- Almost all of that is in **bottoming**. On the keep-or-mulligan question
  they change one answer in 40.
- **The Bot agrees with the model on 44 of 120 hands (36.7%)**: 38 of the 40
  keep-or-mulligan questions, and 6 of the 80 bottoming questions. On the 38
  hands the owner ruled, the Bot is right on 4 and the model on 37.
- **The mulligan proposal stays at weight 0.** The pass rule needs a passing
  reading of the Playbook on the exam, and there is none: the freeze of ADR
  0187 Amendment III stands until PRD issue #11330 closes. No mulligan Minimal
  Pair is offered for Admission. The entries stay in the store.

## The round

- **Hands.** `plan --deck mono-green-amulet-titan` dealt 120 hands for issue
  #12192: hand sizes 7, 6 and 5, 20 each on the play and on the draw. Hand
  size 7 asks keep or mulligan (2 candidates). Size 6 asks which card goes to
  the bottom (median 6 candidates), size 5 which two (median 16).
- **Store.** That round's answers (prompt `judge-4`) are the 119 mulligan
  entries in the Playbook service's store since issue #12192. The separability
  gate refused one hand. No entry was added or replaced by this issue.
- **Approval.** None was owed: this is a hole round (ADR 0187 Amendment IV,
  point 3).

## The arms

Both arms were judged on the same day, on the same 120 rendered positions,
with the same model, effort and prompt.

- **A′, with the keep rules:** the full Deck Primer.
- **B, without them:** the Primer without its § "Mulligans and keeps" and
  without the "Keeping a hand…" line of its Classic mistakes. The matchup
  sections still say "mulligan slow hands hard" and "mulligan aggressively for
  fast-kill hands". A dealt hand names no opponent, so those lines do not
  apply to it.

A third set of answers was already there: **A**, the store's own, judged
with the full Primer on 2026-12-10 under `judge-4`. That prompt differs from
`judge-5` only in how a floating mana pool is written (issue #12382), and an
opening hand has no pool. A against A′ is the same question asked twice. It
measures how far the model's answer moves on a re-ask.

| hand size, side | hands | the Bot = A | the Bot = A′ | the Bot = B | A′ ≠ B | A ≠ A′ |
| --------------- | ----- | ----------- | ------------ | ----------- | ------ | ------ |
| 7, play         | 20    | 17          | 19           | 19          | 0      | 2      |
| 7, draw         | 20    | 18          | 19           | 20          | 1      | 1      |
| 6, play         | 20    | 1           | 1            | 1           | 5      | 3      |
| 6, draw         | 20    | 4           | 3            | 2           | 3      | 4      |
| 5, play         | 20    | 2           | 1            | 1           | 9      | 9      |
| 5, draw         | 20    | 1           | 1            | 1           | 6      | 2      |
| **total**       | 120   | **43**      | **44**       | **44**      | **24** | **21** |

## The owner's sample

The owner ruled 38 hands on the admin board, as one file:

- **all 24 hands where A′ and B answer differently**, as the pass rule asks
  (23 bottoming, 1 keep-or-mulligan);
- the round's stratified owner sample, split over the two hole kinds. It holds
  the disagreements with the Bot and a few agreements as a spot check. 5 of
  its 19 hands are also among the 24, which leaves 14 more.

The board marked A′'s answer as the model's and the Bot's own move. B's
answer was not shown: the owner ruled which move is right, and B was scored
against that ruling. The same protocol was used in issue #12192.

The rulings: the model was right on 36, both moves stand on 1, another move
is right on 1.

## The keep rules' measured delta

| on the 24 hands where the arms differ | right, by the owner |
| ------------------------------------- | ------------------- |
| A′: with the keep rules               | **23/24**           |
| B: without them                       | **0/24**            |
| A: the store's answers (with them)    | 11/24               |

**+96 points.** Under the pass rule (A′ right strictly more often than B),
the keep rules are kept.

The third row is a caution. On 12 of these 24 hands, A's answer is
not A′'s, although both read the same text. On 10 of those 12, A gave B's
answer, and the owner ruled it wrong. Bottoming answers are unstable on a
re-ask (21 of 120 hands move, 18 of them bottoming). The keep rules pull
the answer the right way more often than not, but not every time. On 13 of
these 24 hands, the store holds an answer the owner ruled wrong.

## The Bot against the model

| question             | the Bot = A′ | owner-ruled hands | the Bot right | the model right |
| -------------------- | ------------ | ----------------- | ------------- | --------------- |
| keep or mulligan (7) | 38/40        | 4                 | 2             | 4               |
| bottoming (6 and 5)  | 6/80         | 34                | 2             | 33              |

The Bot keeps all 40 seven-card hands. Its rule mulligans only a hand with no
lands or no spells. The model mulligans 2 of the 40, and the owner agreed on
both. Bottoming is where the Bot is furthest away. It bottoms by a fixed land
share, and Amulet bottoms by what the hand does. The owner sided with the
model on 33 of the 34 bottoming hands ruled. The one exception is a 5-card
hand where the owner kept Arboreal Grazer as an early blocker and ramp.

## What this does not change

- **The weight.** `playbookRootWeight` stays 0. The mulligan proposal is
  weighed only with the rest of the Playbook, after a reading that passes
  (ADR 0187 Amendment III point 6).
- **The store.** It keeps the 119 hands judged under `judge-4`. Swapping in
  this issue's owner-ruled answers would correct the store's answer on 13 of
  the 24 hands measured here. That is an export decision for
  the next store build, not part of this measurement.
