# Arm Census — run it

The Arm Census (PRD issue #11172, `GLOSSARY.md` § Arm Census) re-searches the
same root positions under several arms — base, Placebo, Clairvoyant, Dose
25% and 50% — and an independently seeded Clairvoyant judge, then reads the
flips against the exit rule. What the arms are: [Bot glossary § True
hand](bot-glossary.md). This guide is how to RUN it.

A run has three steps, so no single job has to hold a long game:

1. **play** — each base game of the plan is played once, the base arm
   deciding every root; every root an arm would measure is saved through the
   state serialization (`compactState`), one `game-<id>.json` per game;
2. **shard** — slice `i/n` re-searches the saved positions whose global order
   `k` (games by id, positions in play order) has `k mod n = i − 1`, under
   every arm: disjoint slices, their union every position;
3. **merge** — the shards are joined, refused when one is missing or held
   twice, and the reading is printed with its verdict.

## Locally, on a small slice

```bash
bun run arm-census local --out /tmp/arm-census --only s1-vintage-cube-01 --iterations 20
```

`local` runs play, shard `1/1` and merge in one process and writes
`game-*.json`, `shard-1.json` and `arm-census.json` (the merged census with
its reading) under `--out`. One game reads `Verdict: not enough games`: the
interval resamples over games.

| Flag               | Meaning                                                              | Default                |
| ------------------ | -------------------------------------------------------------------- | ---------------------- |
| `--seed <n>`       | population seed; seating N draws its pairing on `seed + N − 1`        | `11172`                |
| `--seatings <n>`   | times the whole population is seated                                 | `1`                    |
| `--iterations <n>` | search budget, fixed iterations (never wall-clock); the hosted workflow passes its own default, `1320` | `400` (`expert`)       |
| `--only <id,…>`    | only these games of the plan, by id (`s<seating>-<format>-<nn>`)     | every game             |
| `--games <n>`      | only the first `n` games left                                        | `local` 1, `play` all  |

The plan's game ids are `s<seating>-<format>-<nn>`: the `nn`-th pairing of
that format in plan order. `bun run arm-census:population --seatings` prints
the first seating's pairings in that order (on the default seed), so the
third Modern row is `s1-modern-03`. A game cut out by `--only` or `--games`
is the same game, on the same seed, the whole plan plays.

The steps one by one (what the hosted run does):

```bash
bun run arm-census play  --out pos --slice 1/2        # and 2/2
bun run arm-census shard --positions pos --slice 1/3 --out s1.json   # 2/3, 3/3
bun run arm-census merge --out arm-census.json s1.json s2.json s3.json
```

`shard` refuses game files that are not exactly the plan's games under the
config they were played with.

## On GitHub-hosted runners

```bash
gh workflow run arm-census.yml -f ref=<branch> -f seatings=2
gh workflow run arm-census.yml -f ref=<branch> -f only=s1-vintage-cube-01 -f iterations=20   # a tiny run
```

Dispatched by hand only: no schedule, no PR or push trigger, no gate reads
it, it files nothing. Inputs: `ref`, `population_seed`, `seatings`,
`iterations`, `only`, `games` — the flags above. Eight `play` jobs run four
processes each (play slices of 32), sixteen `shard` jobs four each (shard
slices of 64), and `merge` prints the reading in the run summary and uploads
the `arm-census` artifact (`arm-census.json`, `reading.txt`):
`gh run download <id> -n arm-census`. Workflow notes:
[GitHub pipeline § arm-census](github-pipeline.md#arm-census).

**Cost.** The repository is public: hosted minutes cost no money; the
budget is waiting time. A hosted job is capped at six hours, hence positions,
not games, are sharded. The trial run's figures (`docs/research/arm-census-trial-run.md`
§ 6–7) size the deciding run.
