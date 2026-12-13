# The lane gate is paid once, at `land`, on the rebased tip; the full gate runs per batch of landings; a lane may run a fixed, content-classified partition of a project

**Amended by ADR 0154 and ADR 0156 (2026-11-08, issue #8726):** 0154 §§5, 6, 7; 0156 makes the queue lane the payer and deletes the mutex and §7.

_Dated (2026-11-08, issue #8726): repo paths named below that no longer exist (path retired): `scripts/land.ts`._

## Status

accepted (retired names and §7 mapped in the 2026-11-04 amendment) — amends ADR 0104 §2 (partitions), ADR 0110 §5 (the pre-PR gate) and
ADR 0116 (health cadence); retires the `check:lane` preflight of issue #3286
together with the pre-PR gate it protected. Grilled 2026-09-17; the numbers
below are that session's, re-derivable with `bun run telemetry:latency` and
the SQL on `.claude/telemetry/telemetry.db` quoted in
`docs/agents/quality-gates.md`. The decided flow and the three land/health
scenarios are drawn in `docs/guides/next-ticket-flow.md`. **Amended by ADR
0154 (2026-10-11)**: §5's fixed partitions are no longer the limit of what a
lane may skip (the lane runs the tests reachable from the diff); §6's cadence
is 20 landings / 8 h and the verdict is shared across machines as a commit
status; §7's cap is 5 per machine; the health-only guard list grows by cost
(bot byte-identity pins, `check:bundle`, `check:convex-bundle`).

Superseded by ADR 0191 (2026-12-13, the cut, issue #12433): the landing, health and release model this record describes was replaced; it is kept as history.

## Context

The pipeline of ADR 0110 was measured again over 2026-09-03 → 2026-09-17
(272 `/next-ticket` sessions, 300 PRs merged into the base branch):

| Per `/next-ticket` session (median)            |                                                       Value |
| ---------------------------------------------- | ----------------------------------------------------------: |
| wall                                           |                                                        83 m |
| machine (tool + model)                         |                                                        65 m |
| gate / test / build                            |                                                        17 m |
| review subagent (the session waits)            |                                                       8.9 m |
| model generation (126 turns)                   |                                                        18 m |
| `check:lane` runs                              |                                                           2 |
| `land` runs                                    |                                                        1.35 |
| cards-only PR, best observed (Dwarven Soldier) | 24 m wall = ~4 m implementing + 14 m gate + 6 m review/land |

Three mechanisms explain the gate block, and none is a slow test:

1. **The lane is paid three times per issue.** `/next-ticket` §5 runs
   `check:lane` before the PR; the base branch receives 2.5 PR/h when seven
   sessions run, so the tip moves DURING that gate; the #3286 preflight then
   sends the session back — rebase, lane again — and `land` runs the same
   lane a third time after its own rebase, unconditionally
   (`buildLockedCommand`, `scripts/land.ts`). 2 × 309 s + 1.35 × 382 s ≈ 17
   min, exactly the measured gate block. `check:lane` went 273 s with no
   other session active to 500 s with four; `land` 296 → 507 s.
2. **224 of 300 PRs fell to the `full` lane** (`check:pr` whole): 40 only
   because `^data/` sits in `FULL_PATTERNS` and every card PR regenerates
   `data/card-index.json` and `data/cr/citations-ledger.json`; 75 only because
   an ADR or a guide travelled with code ("prose mixes with nothing", ADR 0104
   docs lane); 31 both. With those two rules changed, 109 PRs classify as
   `engine` instead of 34.
3. **The machine is RAM-bound, not core-bound.** M1 Pro, 8 cores, 16 GB:
   seven `claude` sessions (~1.6 GB), a browser at 5.2 GB, vitest workers at
   1.4 GB → swap 11 GB of 12, 77 M page-outs. Under that pressure a
   `git commit` through lint-staged exceeded 120 s 63 times (6.6 h), file
   edits hit the Bash tool's 600 s cap, and 204 gate spans in 126 sessions
   were promoted to the background at that cap. Throughput by concurrency,
   PRs merged per hour: 0.59 at one active session, 1.44 at three, 1.19 at
   four, 2.48 at seven-plus — parallelism still pays in aggregate, but the
   per-session yield halves past three.

The test processes themselves, from the last GREEN `health:main` (heavy tier,
4 workers): `test:app` 1459 files, 193 s wall, worker time **import 294 s ≈
tests 287 s**, environment (happy-dom, 410 files) 71 s, transform 66 s.
`test:bot` 106 s wall, bounded by ONE file — `ladder.bot.test.ts`, 92.5 s, a
full headless game, in the gated suite although the Bot rules reserve the
ladder for strength claims. 87 of the 134 `scripts/__tests__` files import
nothing from `convex/` and cost 179 s of the `node` project's 242 s of test
time; the `engine` lane paid them for diffs that cannot reach them.
`tsc -b --noEmit` averaged 56 s over 365 runs because its `incremental`
build info lives in `node_modules/.tmp/`, which a fresh worktree never has;
`eslint .` 69 s with no cache.

The user's stated risk posture: a defect that reaches the base branch is
acceptable — it is caught by the full gate before the release branch moves
(ADR 0116) — while a defect that reddens the base tip for every OTHER session
is not, because each of them then debugs a failure that is not theirs.

## Decision

1. **No pre-PR lane gate.** `/next-ticket` §5 no longer runs `check:lane`
   before opening the PR; the session's own signal is its targeted vitest
   runs and the review round. The #3286 preflight is retired with it: its
   whole purpose was to stop a hand-run pre-PR gate on a stale tree, and there
   is no such gate any more. A hand-run `check:lane` stays available and
   ungated.
2. **`land` pays the lane once, on the rebased tip, inside the mutex** —
   the sequence of ADR 0110 §3 unchanged — and **skips it when the rebased
   tip's sha equals the head of a gate run recorded green against the same
   base sha** (`~/.cache/tolaria/gate-runs/*/head`): the re-land after a
   red fix, or a `land` retried after a transient merge refusal, never pays
   a gate the tree has already passed.
3. **Lane classification.** `data/**` classifies as `engine`: those files
   are generated artefacts, regenerated by `resolve-generated-artifacts`
   before the lane runs, and the guards that read them (`check:index`,
   `check:oracle`, `cr:lint`) are in every non-docs lane. Prose in a mixed
   diff no longer forces `full`: the code decides the lane and the docs
   lane's test list (`check:docs`'s node files, seconds) is appended to it.
   **The `.claude/` tree is split** (issue #4376): a skill's markdown
   (`.claude/skills/<skill>/…md`) and a rule index (`.claude/rules/…md`)
   classify as `docs`, because what either can break is the closed set of
   guards `check:docs` already runs, pinned by the `.claude/` census in
   `docs-lane.test.ts`; hooks, settings and any non-prose file under a skill
   stay `full`, because a program can change anything.

4. **A `cards` lane**, for a diff entirely under `convex/cards/sets/**` plus
   `data/**`: `tsc -b convex`, `check:index`, `check:stubs`, `check:oracle`,
   `cr:lint`, `convex/cards/__tests__` (node) with its three bot censuses
   (`bot-node`), and the touched set's own `__tests__`. Measured 90 s at
   load average 122; ~45 s expected alone. It skips `node` whole, the bot
   fast lane whole, `tsc[app,scripts]` and `dom`. A card on already-exercised
   Ops cannot reach any of them (ADR 0045's per-Op regime); a card that
   introduces an Op touches `convex/gre/**` and lands in `engine`.
5. **ADR 0104 §2 is amended: a lane may run a FIXED partition of a project,
   classified by content, never by the diff.** The partition is a directory
   glob or an import predicate, pinned by `check-guards-scope.test.ts` the
   way `src-test-env-split.test.ts` pins node/dom, and a file selected by no
   partition still fails that guard. Concretely: `node` splits into
   `node-engine` (`convex/**`, the DOM-free `src` tests, the
   `scripts/__tests__` files that import from `convex/`) and `node-tooling`
   (the rest of `scripts/__tests__`); the `engine` lane runs `node-engine`;
   `ladder.bot.test.ts` leaves the gated bot suite for the perf/ladder lane.
   What ADR 0104 forbids stays forbidden: a subset computed from the changed
   files.
6. **The full gate runs per batch, not per release.** `health:main` starts
   after the 5th landing since the last GREEN, or 2 h after the first
   un-healthed landing, whichever comes first; deduplicated by sha; gating
   the base tip CURRENT at its start, so one run covers everything landed
   meanwhile; it takes the heavy mutex only when no `land` is queued —
   **bounded**, because at 2.5 PR/h with three sessions there is frequently
   SOME land queued and an unbounded yield would mean the tip is never gated
   at all; past the bound (30 min) it takes the mutex with lands still queued
   — and is never interrupted once running. `bun run release` is unchanged and still
   requires GREEN on the exact tip. A RED marker **refuses the next pick**
   in `queue:plan` and spawns `/health-fix`; `land` warns and proceeds, so a
   session already mid-issue finishes and the fix-forward has a way in.
7. **Session admission.** `queue:plan` refuses a pick while live claims are
   at the cap: 3 now, 4 once the PR/h-by-concurrency row of
   `telemetry:latency` shows the knee moved. The cap is a measured number
   with its derivation in `docs/agents/quality-gates.md`, never a label.
8. **A short path for the `cards` lane in `/next-ticket` §3**, decided by the
   diff's lane, not by the session: definition, scenario JSON, regenerated
   artefacts, `cr:ledger`; no hand-written test, no proof-of-failure, no bot
   or frontend walk. A session that finds itself writing a test for a
   `cards` diff has found an unexercised Op and stops. Review is unchanged on
   every lane (the user's call: it catches what tests cannot, and the price
   is accepted); its blocking-finding rate becomes a telemetry row derived
   from commits that follow the review span.
9. **Tooling.** `bootstrap-worktree` seeds `node_modules/.tmp/*.tsbuildinfo`
   from the primary checkout (tsc validates by hash, a stale file is safe);
   `lint` runs with `--cache`.

### Amendment — issue #4965 (2026-10-02): the bound becomes ageing

§6's "bounded yield" is replaced by an ORDERED queue. Measured the day it was
replaced: three health waiters past the 30 min bound each took the mutex for
a full gate in turn while two lands waited 25–35 min — past its bound a
yielding gate competed as an equal, and a polled lock has no order. Now only
the head of the queue may take the mutex; classes are `land` > `job` >
hand-run heavy > `health`, and a waiter rises one class per 30 min queued, so
health still cannot starve (a land's equal after 90 min, and the oldest).
Everything else in §6 stands: per batch, deduplicated by sha, gating the tip
current at its start, never interrupted once running.
`docs/agents/quality-gates.md` § The queue has an order.

### Amendment — issue #5302 (2026-10-09): the cap is per machine

§7's cap counted every live claim in the repository. Two machines now drain
the queue in parallel (issue #5235), and with three claims on one machine the
other was refused with no session running on it. What the cap guards is CPU
and RAM contention, and the PR/h knee it was set from was measured on ONE
machine, so it now counts the live claims held by THIS machine: an
`in-progress` label whose last row in this machine's claim journal is a
`claim`. A foreign claim holds no slot, but it still collides — no machine
claims an issue another one holds — and the liveness classifier never reads
it as dead, because no local owner was recorded for it. An unreadable journal
falls back to the repository-wide count, never to zero; an absent one holds
nothing. No repository-wide
ceiling sits above the per-machine one: each machine's own admission (process
census, RAM, load) already bounds what it runs, and a repository ceiling would
only stop a machine that has room. `docs/agents/quality-gates.md`
§ Session admission, The cap is per machine.

## Consequences

- Gate per landing: 19 min measured → ~6 min projected (`engine` 2.5–3 min at
  4 workers under `land`, `cards` ≤ 1 min, plus 10 min of health amortised
  over 5 landings). Worst-case wait for a `land` behind a running health:
  10 min + the lands queued ahead, ≤ 18 min at cap 3, at most once per 5
  landings.
- Exposure of a red base tip: from "until the next manual release" (1–2
  days observed) to ≤ 5 landings or 2 h, and no new worktree branches from
  a tip known red.
- Throughput target at cap 3: from 1.44 PR/h measured to ~3 PR/h, the gate
  no longer being the floor (model + non-gate tool ≈ 47 min/issue is).
  Judged by the same telemetry row that set the cap, not by feel.
- The `/next-ticket` skill, `check-lane.ts`, `land.ts`, `queue-plan.ts`,
  `health-main.ts`, `bootstrap-worktree.ts`, `vitest.config.ts` and
  `check-guards-scope.test.ts` all change; reversing any one item is a
  script change, reversing the shape is not.
- Unchanged on purpose: the `check:ui` receipt per `skin` PR (ADR 0131/0132),
  the content of the release gate, the review round.
- **The KPI table is five rows, not four** (issue #4376). `bun run
telemetry:latency` prints PR throughput by concurrency, the per-reviewer
  blocking-finding rate, red-on-a-red-baseline, the gate-run lane histogram
  and — new — the **lane fallback rate**: the landings that paid `full`
  because one path matched no lane rule at all, each named with its forcing
  path. The histogram alone cannot answer that, because its `full` bucket
  mixes the src-plus-engine diff that is `full` BY DESIGN (item 3 refuses to
  narrow it) with the unrecognised path that is `full` BY FALLBACK and is a
  question. Measured over the 100 landings to 2026-09-22: 23% fell back, 9
  points of it `.claude/**` prose, which item 3 now reclassifies — 14% after.
- Not decided here: the `dom` project's environment and transform cost and
  the catalogue import share. Both were tried before (issues #811, #2433,
  #2435/#2447, #2871); they get a measurement-first investigation of their
  own (issue #3770), not a lever in this record.

## Alternatives considered

- **No gate at `land` at all, release gate only.** Fastest; rejected because
  a broken type or a drifted card index on the base tip reds every worktree
  created from it, and the cost lands on sessions that did nothing wrong.
- **Health after every landing** (ADR 0110 §3). Rejected again by ADR 0116's
  own numbers: 213 mutex-minutes a day, 19% RED of which ≥ 40% were
  contention timeouts.
- **Keep the pre-PR gate, make `land` skip on an unchanged sha.** Rejected:
  at 2.5 PR/h the pre-PR tree is stale before its gate ends, so the skip
  would almost never fire and the third run would remain.
- **Non-blocking review, findings as later fixups.** Rejected by the user:
  code should reach its tests reviewed, and a review that does not block
  fills the queue the loop exists to drain.
- **RED blocks `land`.** Rejected: it walls off the fix-forward and discards
  finished work; blocking the pick costs one session's idle and nothing else.

## Amendment (2026-11-04, issue #5657) — the names above are retired; §7 is gone

**Stands**: the lane is paid once, on the rebased tip; the full gate runs per
batch. **Who pays changed** under ADR 0156: `queue-lane` in Mergify's draft, not
`land`, retired with its last caller, `/health-fix`'s RED repair (issue #7990). §2's
"inside the mutex" and §6's mutex and class queue are gone (PR #7519): one `lane`
runner serialises, `health.yml` gates per batch. **§7 is retired**: PR #7503 and
PR #7519 deleted the session cap, `queue:claim` and the claims journal. A claim is
a label, and `queue:plan`'s one refusal is a standing RED
(`docs/agents/quality-gates.md` § Claims and admission).
