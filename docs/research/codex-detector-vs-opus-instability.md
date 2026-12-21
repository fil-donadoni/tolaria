# A second model as a detector: Codex against Opus instability (issue #13798)

> **Dated:** 2026-12-21 (Rome). Exam positions rendered at `24cff3574`.
> The breadth positions come from the owner-ruled sample of issue #13542.
> Codex adapter at `02b21836b1`. Both models read the archived `judge-5`
> positions and the same approved v6 guidance per position within each set.

The exam uses the player's accepted candidates as ground truth. The breadth
round uses the owner's rulings on 30 class positions and 30 opening hands.
Most class positions were selected from Bot and Opus disagreements, so the
breadth rates describe that sample.

We used the first of three archived `claude-opus-5-5` passes as the reference
answer and asked `gpt-6.3-astra` once per position. Both models ran at high
effort. A Codex flag means its selected candidate differed from the reference.
An instability flag means the three Opus picks were non-unanimous. The catch
rate is the fraction flagged among reference errors, and the false alarm rate
is the fraction flagged among reference answers allowed by ground truth.
The last column counts Codex flags among stable reference errors. A denominator
of zero means there were no eligible positions. Classes with fewer than 10
positions show counts only. Per-position records are private.

## Exam

| Decision Class | n | Opus wrong | Codex catches | Instability catches | Opus right | Codex false alarms | Instability false alarms | Stable Opus errors Codex catches |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Overall | 177 | 29 | 16/29 (55%) | 18/29 (62%) | 148 | 21/148 (14%) | 8/148 (5%) | 5/11 (45%) |
| activate | 15 | 4 | 2/4 (50%) | 3/4 (75%) | 11 | 2/11 (18%) | 0/11 (0%) | 0/1 |
| cast | 34 | 7 | 5/7 (71%) | 5/7 (71%) | 27 | 7/27 (26%) | 2/27 (7%) | 2/2 |
| declare-attackers | 22 | 3 | 2/3 (67%) | 3/3 (100%) | 19 | 1/19 (5%) | 2/19 (11%) | 0/0 |
| declare-blockers | 10 | 1 | 1/1 | 0/1 | 9 | 1/9 (11%) | 0/9 (0%) | 1/1 |
| land-drop | 38 | 4 | 2/4 (50%) | 4/4 (100%) | 34 | 9/34 (26%) | 2/34 (6%) | 0/0 |
| optional-payment | 3 | 0 | 0/0 | 0/0 | 3 | 0/3 | 0/3 | 0/0 |
| pass | 48 | 7 | 3/7 (43%) | 3/7 (43%) | 41 | 1/41 (2%) | 2/41 (5%) | 1/4 (25%) |
| resolution-choice | 7 | 3 | 1/3 | 0/3 | 4 | 0/4 | 0/4 | 1/3 |

## Owner-ruled breadth round

| Decision Class | n | Opus wrong | Codex catches | Instability catches | Opus right | Codex false alarms | Instability false alarms | Stable Opus errors Codex catches |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Overall | 60 | 9 | 5/9 (56%) | 6/9 (67%) | 51 | 12/51 (24%) | 7/51 (14%) | 2/3 (67%) |
| activate | 16 | 1 | 0/1 | 1/1 | 15 | 1/15 (7%) | 1/15 (7%) | 0/0 |
| cast | 5 | 1 | 1/1 | 1/1 | 4 | 2/4 | 0/4 | 0/0 |
| declare-attackers | 2 | 0 | 0/0 | 0/0 | 2 | 0/2 | 0/2 | 0/0 |
| land-drop | 4 | 0 | 0/0 | 0/0 | 4 | 1/4 | 2/4 | 0/0 |
| mulligan | 30 | 6 | 3/6 (50%) | 4/6 (67%) | 24 | 8/24 (33%) | 3/24 (13%) | 1/2 (50%) |
| pass | 3 | 1 | 1/1 | 0/1 | 2 | 0/2 | 1/2 | 1/1 |

## Verdict

Codex flags five stable Opus errors on the exam across cast (two),
declare-blockers, pass, and resolution-choice, plus two in the breadth sample
across mulligan and pass. Across both comparisons, Opus instability catches
more errors and produces fewer false alarms. Pass shows an additional catch
in each sample, with a single stable error in the breadth pass row. The
class counts support keeping instability as the first screen and leave the
case for a store-wide Codex run unproven.
