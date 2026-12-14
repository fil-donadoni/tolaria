# Draft Table Audit — the LEA worst-deck Floor drifts with the eval-weight refit

> **Measured at `82a73b72e` (2026-12-14).** Issue #3603, PRD issue #8772.

## What broke

`bun run draft:audit -- --scope lea --quiet` on the base reads
`worstDeckCastability 0.569 < 0.57`, so every PR that owes a `draft:audit:`
receipt is refused. The Vintage Cube scope passes. The last merged PASS
receipt for LEA was PR #10266 (`e94e66859`, 2026-11-19).

## Bisect, seeds 1..8

`git bisect run` over `e94e66859..82a73b72e` (1,125 commits), good = LEA
Floors PASS:

| Tree                                     | Worst deck |
| ---------------------------------------- | ---------: |
| `ee8195fa1` (last good)                  |      0.589 |
| `cb09adca9` derive:sync (first bad)      |      0.539 |
| `d209ec844`, `d878fd4f0` (later, good)   |      0.589 |
| `43a7e8c62`, `ff0b61c4f`, `258d11289`    |      0.539 |
| `f9735abe0`, `dd96b6079`, `82a73b72e`    |      0.569 |

The first bad commit is a `derive:sync` whose only behavioural file is the
play Bot's `convex/gre/ai/fittedEvalWeights.ts`. No builder or drafter source
moved. The value then goes back and forth with later refits (0.539, 0.589,
0.569). This is the cause the Floor's comment already records for
`meanCastability`.

## Decision

LEA `worstDeckCastability` 0.57 → 0.53, under the lowest refit reading seen.
The Floor still catches a builder change that cuts the worst deck by a
colour's worth of sources. It no longer reds on a refit nobody made to the
builder.
