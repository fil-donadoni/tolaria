# Draft Table Audit — the Vintage Cube Floors after fetch lands × scope-relative plan

> **Measured at `32b043e06` (2026-11-13).** Issue #9369, PRD #8772.

## What broke

Once PR #9345 (fetch lands are sources, issue #9334) and PR #9320 (the plan
read against its scope, issue #9298) were both on the base, the Vintage Cube
audit failed two Floors on seeds 1..8:
`worstDeckCastability 0.762 < 0.77` and `meanPlanShare 0.482 < 0.50`. Each PR
had passed on its own, but each was measured on a different tree.

## Bisect, seeds 1..8

| Tree                                      | Worst deck | Plan share |
| ----------------------------------------- | ---------: | ---------: |
| Base `85cd2a059` (neither)                |      0.772 |      0.526 |
| + PR #9345 only (`276fdea1f`)             |      0.761 |      0.538 |
| + PR #9320 only (tip, PR #9345 reverted)  |      0.772 |      0.505 |
| Both (`aa64e94dc`, still the case on tip) |      0.762 |      0.482 |

PR #9345 alone already breaks the worst-deck Floor on these profiles. Its own
receipt was taken on the census profiles that PR #9343 later reverted.

## 64 seeds, eight blocks of eight

```bash
bun run draft:audit -- --scope vintage-cube --seeds 64 --json
```

| Tree       | Mean cast (64) | Plan share (64) | Worst deck per block (median)                   | Plan share per block (median)                   |
| ---------- | -------------: | --------------: | ----------------------------------------------- | ----------------------------------------------- |
| Base       |          0.864 |           0.543 | .772 .683 .718 .742 .746 .764 .712 .712 (0.730) | .526 .544 .554 .550 .560 .548 .535 .526 (0.546) |
| PR #9345   |          0.865 |           0.545 | .761 .659 .759 .794 .640 .664 .720 .757 (0.738) | .538 .544 .552 .551 .568 .548 .535 .526 (0.546) |
| PR #9320   |          0.863 |           0.512 | .772 .683 .718 .742 .619 .651 .712 .576 (0.697) | .505 .525 .510 .522 .517 .524 .496 .502 (0.513) |
| Both (tip) |          0.865 |           0.513 | .762 .659 .678 .629 .761 .664 .643 .745 (0.671) | .482 .512 .520 .527 .526 .518 .510 .508 (0.515) |

## Reading

- **No build regression.** Over 64 seeds, mean castability does not move
  (0.864 → 0.865), and fetch lands leave plan share unchanged (0.512 → 0.513
  with PR #9320 under both).
- **The worst deck is one seat's draw.** Across blocks it spans 0.58–0.77 on
  PR #9320 alone and 0.64–0.79 on PR #9345 alone. On the base, seeds 1..8
  happened to be its best block. Fetch lands change Fixing Value, so every
  pick changes and every table is drafted again. That is enough to lose a
  lucky block.
- **The tail, all 512 decks.** Fetch lands do not hurt it. PR #9320 thickens
  only its last percent; p5 and above do not move.

    | Tree     |   p1 |   p5 |  p10 | Decks < 0.77 |
    | -------- | ---: | ---: | ---: | -----------: |
    | Base     | .734 | .782 | .806 |           16 |
    | PR #9345 | .751 | .786 | .811 |           14 |
    | PR #9320 | .712 | .778 | .806 |           21 |
    | Both     | .703 | .781 | .811 |           20 |

- **Plan share falls because of PR #9320**, as that PR measured. On the tip,
  seeds 1..8 are the lowest block (0.482).
- **Floors moved** in `scripts/lib/draft-audit.ts`, rounded down from the
  seeds 1..8 run as the table requires: `worstDeckCastability` 0.77 → 0.76,
  `meanPlanShare` 0.50 → 0.48. The reasons sit beside each value.
- **What follows for the next red.** The worst-deck Floor sits inside its own
  block-to-block noise. Before reading a broken Floor as a regression, run the
  same 64-seed comparison.

## Issue #9323: the `sacrifice-fodder` Capability

> **Measured at `19c92bf15` (2026-11-13)**, base against the branch.

The new Capability breaks `worstDeckCastability` on seeds 1..8 (0.795 →
0.728). The 64-seed comparison this section asks for:

| Tree   | Mean cast (64) | Plan share (64) | Worst deck per block (median)                   |   p1 |   p5 |  p10 | Decks < 0.76 |
| ------ | -------------: | --------------: | ----------------------------------------------- | ---: | ---: | ---: | -----------: |
| Base   |          0.865 |           0.513 | .795 .727 .760 .781 .739 .567 .723 .584 (0.733) | .723 | .784 | .803 |           17 |
| Branch |          0.866 |           0.514 | .728 .727 .760 .781 .739 .567 .723 .584 (0.728) | .723 | .780 | .804 |           19 |

- **No build regression.** Only block 1 (seeds 1..8) changes its worst
  deck. It falls from the base's best block to the base's median. The mean
  and p1 hold.
- **The worst deck is the same class on both trees.** Seed 1 seat 6 drafts
  RWB with a splash on the base. On the branch it is built straight RW, yet
  it keeps Liliana of the Veil, Grist and Ancestral Recall in the main (p
  0.12, 0.12, 0). The base's worst decks (seed 43 and seed 58, seat 6, both
  RW) are the same shape: two colours, no splash, near-uncastable off-colour
  cards. That is the colour-set choice of issue #9336, not this Capability.
- **The Floor moved** 0.76 → 0.72, rounded down from the seeds 1..8 run.

## Issue #9321: the `big-artifact` Capability

> **Measured at `32fc2d721` (2026-11-13)**, base against the branch rebased
> on it.

The base tip already fails `p5DeckCastability` on seeds 1..8 (0.769 < 0.77).
PR #9357 set that Floor from 0.777. PR #9516 (the bounded
`cheap-artifact-mv-1` Capability) landed next and moved it: 0.777 at
`0dbe4d904`, 0.769 at `df5a243bf`. The branch also breaks
`meanPlanShare` (0.482 → 0.479 < 0.48). The p5 and plan share of each block
of eight seeds, out of 64:

| Tree   | p5 (64) | Plan share (64) | p5 per block (median)                           | Plan share per block (median)                   |
| ------ | ------: | --------------: | ----------------------------------------------- | ----------------------------------------------- |
| Base   |   0.783 |           0.509 | .769 .799 .797 .806 .762 .784 .783 .792 (0.788) | .482 .513 .528 .504 .521 .514 .506 .500 (0.510) |
| Branch |   0.784 |           0.509 | .769 .796 .804 .806 .762 .784 .749 .792 (0.788) | .479 .512 .526 .504 .521 .515 .512 .500 (0.512) |

- **No build regression.** Over 64 seeds neither metric moves on the
  branch, and both block medians hold or rise. One block's p5 does fall
  (seeds 49..56, 0.783 → 0.749): the new pairs redraft every table, and the
  whole-run p5 absorbs it.
- **Seeds 1..8 are a low block.** For plan share they are the lowest block on
  both trees. For p5 they are the base's lowest block but one, and they do not
  move on the branch.
- **The Floors moved**, rounded down from the seeds 1..8 run:
  `p5DeckCastability` 0.77 → 0.76, `meanPlanShare` 0.48 → 0.47.

## Issue #9322: the `lands-in-graveyard` Capability

> **Measured at `25ea326af` (2026-11-14)**, base `309ea073c` against the
> branch on it.

The branch breaks `meanPlanShare` on seeds 1..8 (0.707 → 0.699 < 0.70).
PR #9566 (issue #9356) set that Floor from the base's 0.707, a 0.007 margin.
The plan share and Capability pairs of each block of eight seeds, out of 64:

| Tree   | Plan share (64) | Pairs (64) | Plan share per block (median)                   |
| ------ | --------------: | ---------: | ----------------------------------------------- |
| Base   |           0.725 |      24.03 | .707 .755 .699 .726 .738 .738 .720 .714 (0.723) |
| Branch |           0.728 |      24.88 | .699 .742 .724 .724 .760 .731 .734 .711 (0.728) |

- **No build regression.** Over 64 seeds the share rises (0.725 → 0.728) and
  so does the block median (0.723 → 0.728). The new pairs (24.03 → 24.88)
  redraft every table, and seeds 1..8 happen to fall while seeds 17..24 and
  33..40 rise.
- **The base sits under the Floor in one block too** (seeds 17..24, 0.699):
  0.70 was a run's own value rounded down, with no room for a redraft.
- **The Floor moved** 0.70 → 0.69, rounded down from the seeds 1..8 run.

## The owner's judged Lands rows (2026-12-16, issue #12725)

Measured at e96177940 against the base at 5546e8287. The Card Capabilities layer
gains the owner's answers on the two Lands provides samples: 81 new rows, and
`land-enters` on 16 cards that lacked it. The branch breaks `meanPlanShare` on
seeds 1..8 (0.705 → 0.687 < 0.69).

| Tree   | Plan share (1..8) | Plan share (64) | Pairs (64) |
| ------ | ----------------: | --------------: | ---------: |
| Base   |             0.705 |           0.734 |      26.20 |
| Branch |             0.687 |           0.731 |      26.11 |

- **No build regression.** Over 64 seeds the share moves by 0.003 and the pairs
  by 0.09: the new rows redraft every table, and seeds 1..8 happen to fall.
- **Floor moved**: `meanPlanShare` 0.69 → 0.68, the seeds 1..8 run rounded down.
