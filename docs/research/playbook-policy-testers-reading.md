# The Bot with the Playbook Policy, read before opening it to testers (issue #13714)

> **Dated:** 2026-12-28, Rome. Tolaria `0fdddc4050`. MacBook, in process, no
> service. Aggregates only. The rule was posted on issue #13714 before any
> result.

**Short answer.** Neither way of listening to the Policy is offered to testers.
Both hold on the exam, and both break `must` positions the Bot alone plays
right: 2 as a **suggestion**, 91 when the confidence enters the final score
(**scored**). The suggestion cannot be told from a change of seeds.

## What was read

- **Policy**: `activate` weighted twice (issue #13936), on the store after the
  second breadth round (11,083 entries, `playbook-breadth-round-2.md`). Three
  fits: 12505, 12506, 12507.
- **Modes**: `playbook-policy-weight-1` and `playbook-policy-weight-1-scored`,
  κ 0.17 as set on the earlier Policy (`playbook-policy-root-score.md`).
- **Exam**: 177 graded Verdicts, 5 seeds, 400 iterations. The Bot alone is also
  read on a second seed set (101 to 105).
- **`must` tier**: 817 tests at each entry's own budget, the Bot alone and both
  modes, fit 12505.

## The rule and the outcome

| Condition | Suggestion | Scored |
| --- | --- | --- |
| 1. Exam: lower end of the interval above −4 | **holds**: +0.6 (−1.4 to +2.7) | **holds**: +12.2 (+6.0 to +18.5) |
| 2. `must`: no red the Bot alone does not have | **does not hold**: 2 | **does not hold**: 91 |

The Bot alone has no red. Exam holds with new reds: not offered, the reds are
named on issue #13714 and the owner decides.

## Exam

Single-seed agreement; difference from the Bot alone, 95% bootstrap over whole
Verdicts.

| Arm | Agreement | Difference |
| --- | ---: | --- |
| Bot alone | 51.9% | |
| Bot alone, second seed set | 54.2% | +2.4 (+0.8 to +4.2) |
| Suggestion, three fits | 52.5% | +0.6 (−1.4 to +2.7) |
| Suggestion, by fit | 52.2, 52.8, 52.5% | +0.3, +0.9, +0.7 |
| Scored, three fits | 64.1% | +12.2 (+6.0 to +18.5) |
| Scored, by fit | 66.1, 63.8, 62.4% | +14.2, +12.0, +10.5 |

The interval resamples Verdicts, not seeds: another seed set alone moves the
Bot by 2.4 points. Read after the result and outside the rule, the difference
from the second seed set is −1.7 (−3.9 to +0.2) for suggestion and +9.9 (+3.7
to +16.1) for scored: the reading of both modes stays the same.

The Policy alone, with no search, is right on 112, 109 and 108 of 177.

### By Decision Class

| Class | n | Bot alone | Second seeds | Suggestion | Scored |
| --- | ---: | ---: | ---: | --- | --- |
| activate | 15 | 40.0% | 42.7% | +3.1 (+0.0 to +9.4) | −6.7 (−23.9 to +6.0) |
| cast | 34 | 50.0% | 52.4% | +1.2 (−1.5 to +4.1) | +10.0 (−6.4 to +26.0) |
| declare-attackers | 22 | 72.7% | 73.6% | +2.7 (−1.3 to +9.2) | +0.9 (−15.3 to +17.5) |
| land-drop | 38 | 50.5% | 56.3% | −1.8 (−10.0 to +6.3) | +24.7 (+10.6 to +39.5) |
| pass | 48 | 56.7% | 57.1% | +0.7 (−1.1 to +2.9) | +20.1 (+7.7 to +33.0) |

Blocks (10), resolution choices (7) and optional payments (3) do not move in
either mode.

### How often the pick becomes the proposal

Where the Bot alone does not play it: 1,093 cells, 87 Verdicts.

| | Second seeds | Suggestion | Scored |
| --- | ---: | ---: | ---: |
| all | 9.4% | 9.7% | 64.8% |
| proposal right | 9.9% | 9.9% | 68.9% |
| proposal wrong | 8.5% | 9.3% | 57.5% |

## The `must` tier

- **Suggestion, 2 reds**: Sneak Attack at the beginning of combat (3 seeds of
  5, issue #13935) and the lethal Lava Axe (5 of 5, issue #13936). Both pass
  where the entry asks for an activation, and both are red under scored too.
- **Scored, 91 reds**: 62 end in a pass, 20 in a cast, 5 in an attack, 2 in an
  activation, 1 in a land drop, 1 in a foretell. In 61 the entry asks for an
  action and the Bot passes: 40 activations and 21 casts.

## What these numbers do not say

- Nothing about winning: no paired games were played.
- Nothing about the doubling by itself. The earlier reading
  (`playbook-policy-root-score.md`: 1 and 84 reds) differs also in iterations
  and code.
- The exam has been read before, and "holds" means no large loss.
- The `must` positions are built by hand and often hard: 91 of 817 is not a
  rate of errors in a game.
- Times are not comparable: the machine was loaded.
