# Quality gates — why each tier is shaped the way it is

Companion to `CLAUDE.md` § Quality gates, which carries the **norms**: what to
run, when, and what may never be skipped. This file carries the **reasoning and
the measurements** — the material that explains a rule but does not need to be
re-read on every request of every agent.

The split follows the residency finding in `context-residency-audit.md`:
CLAUDE.md is resident in every session and every subagent, so a token there is
paid a few thousand times; a token here is paid when someone asks why.

**The stack today (ADR 0191, in effect since the cut, issue #12433).** What
runs is in `docs/guides/github-pipeline.md`; the section right below says why
it is shaped that way. Everything after it — `check:pr`, the lanes, the
batch cadence, the RED ladder, `check:ui`'s receipt, `land`'s preflight, the
latency and budget baselines — is the record of the pipeline ADR 0191
replaced: the measurements that shaped the old rules, kept because the same
numbers argue for the new ones. Read it as history, never as an instruction.
`check:lane`, `check:pr`, `check:all` and `bun run test` remain runnable
commands; no merge waits on them.

## The pipeline since the cut — a gate of minutes, the rest on a schedule

**What a merge waits on is a Blocking Break, and nothing else** (ADR 0191
§0): the app does not compile or deploy, a user cannot log in or reach the
board, a game hangs. The old model asked every landing to prove the base
stayed whole, and paid for it on every PR: a lane of tens of minutes on one
self-hosted machine, one PR per draft, a RED that held the queue for the hours
a revert-and-repair took. The measurements under § Latency per issue and
§ The batch cadence are that cost. The owner's ruling (grill of 2026-12-11) is
that the base may be red for hours: a card that crashes its own game, a
layout regression, a ratchet, a census are found after the merge and
repaired forward.

**The Batch Gate** (`gate.yml`, planner `scripts/lib/gate-plan.ts`, `bun run
batch:gate --plan`). Four things in parallel, on GitHub-hosted runners:

| Job             | What it runs                                                                         | Why it is in the gate                                                           |
| --------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `types`         | `tsc` on product code, the guards the diff admits                                    | a tree that does not compile is a Blocking Break by definition                  |
| `tests`         | the tests one import hop from the diff, plus the lane sentinels                      | the cheapest evidence that the diff did not break what it touches               |
| `bot`           | only on a Bot diff: refit, re-recorded pins, the reached Bot tests under a budget    | a Bot diff with a stale fit reds tests it did not break; the refit removes that |
| `engine-smoke`  | a scripted game: no throw, priority advances, the state reloads                      | "a game hangs", caught without a browser                                        |
| `browser-smoke` | batch drafts only: log in, start a match, reach the board, one move, the Bot answers | "cannot log in", "cannot reach the board" — once per batch, not per PR          |

One hop, not the whole import closure: ADR 0154's reach ran everything a
diff could touch, which on `convex/gre/**` was most of the suite. The tests
beyond one hop are Scheduled Health's — the planner prints them as `left to
Scheduled Health`, and the §4 reviewer is asked which of them the diff can
break.

**A test already red on the base is forgiven.** The gate downloads the
`red-tests` artifact of the last Scheduled Health run; a test listed there
does not count against a PR. Without this, one red test on the base would
block every PR that reaches it — the hold the cut removes, coming back
through the gate. A PR declares `Repairs: <test>` to be held to it.

**Batches.** Mergify takes up to ten green PRs, rebases them into one draft
and runs the gate once. A red batch is split until the culprit is alone; the
rest merge. At the ~15 % red rate that made `batch_size: 1` right before the
cut, batching was a loss because the check cost tens of minutes; with a gate
of minutes, and every PR already green on its own head, a split is cheap and
rare.

**Scheduled Health** (`scheduled-health.yml`). Every three hours, only when
the base moved, after a refit: the full vitest suite in four shards, each
file retried once. It opens one issue per failure family, comments while it
stays red, closes it when green, and uploads the red-test list. It holds
nothing: `queue:plan` and the dispatcher no longer read a verdict (the RED
refusal and the `Contained RED` distinction of ADR 0163 have no reader). No
revert, no bisect — the issue carries the commits since the last green run,
and its repair is an ordinary pick at the top band.

**What a session owes** (ADR 0191 §5): the test first and seen failing; a
mutation run on each new test (`bun run proof`, as a tool — its receipt is
read by nothing); the targeted tests green; `tsc` green locally (`land:ready`
runs `batch:gate --job=types`); a short PR; the wait for `gate` on its head
(`bun run gate:wait`). Gone: the `check:ui` walk and its receipt, the
`proof-receipt` lines, the `## Preset scenario` block, `check:lane`'s plan
as the arbiter of the debt, the `ui-owed` label. `pr:body-check` asks for the
`review:` line, the `Docs:` line, the `Convex I/O:` line and the
`draft:audit:` lines, and nothing else.

**Derived state.** The lockfile header and `data/catalogue/*` never ride a PR
(ADR 0157). The gate regenerates them in its own tree without committing;
`post-merge`'s `housekeeping`, on a hosted runner, commits them once on the
base after each batch.

**Not yet moved** (each a ticket of PRD issue #12421): release as a deploy
(issue #12434 — `release.yml` still runs the full gate on the `lane` runner);
the nightly UI walk (issue #12435); where each guard outside vitest runs
(issue #12436); the repairs-only threshold (issue #12437); formatting out of
the gates (issue #12438); the Bot's scheduled work (issue #12439); deleting
the switched-off workflows (issue #12440).

## Why `check:pr` may never be hand-picked

`check:pr` = format + lint + type-check + `check:index` + `check:stubs` +
`check:guards`. Omitting `check:index` once broke **every card-shipping PR at
the merge-train** — the failure is not local to the branch that skipped it.

**The `full` lane is `check:pr` verbatim** (ADR 0154 §14, issue #6989): it
runs `check:pr:app` — `check:pr` with `check:guards`' bot fast lane cut out,
pinned to `check:pr` text-for-text by `check-guards-scope.test.ts` — and then
`vitest(bot)`, the bot fast lane WHOLE. Only a path that forces `full` on its
own reaches it (lockfile, dependency set, test/type/build config, anything
unrecognised), and no walk sees such a path's reach. ADR 0154 §11 (issue
#6149) scoped that bot half for the `src/**` + `convex/**` mix; the mix is the
`engine` lane now (below), so `check:lane --plan` prints the forcing path
(`bot:   387/387 bot fast lane files (whole: bun.lock forces the full gate …)`).

**The scoped code lanes tier bot files by measured cost** (ADR 0154 §13,
issue #6943): `engine`, `skin` and `cards` run, as one `vitest(bot)` step, the
bot files the diff reaches whose cost in `data/bot-test-costs.json` is at most
`laneBotBudget.perFileS`, cheapest first, up to `laneBotBudget.totalS`
(`tolaria.config.json`; 5 s / 10 s). Each reached file left out is named in a
`vitest(bot):over-file-budget`, `:over-lane-budget` or `:unmeasured` skip line
with its cost; health's `test:bot` still runs the suite whole. The table is
regenerated by `bun run bot:costs` from health's per-file walls (median of the
newest `laneBotBudget.medianOfRuns` runs) and shipped as a data PR. Measured
on three real diffs: 53–295 files admitted, 8.5–9.5 s step wall (MacBook, load
4–5).

## What `check:guards` actually runs, and why its scope is pinned

Three lanes:

1. **The bot suite's fast lane** (#1912) — `TOLARIA_BOT_FAST=1`, deny-list in
   `vitest.config.ts`, ~60-75s. Home of the catalogue-wide bot guards:
   `aiEffectsGuard`, `pickRatings`, `opValuerCoverage`, the censuses. The
   deny-list has been EMPTY since issue #2436 took the AI-diagnosis ladder
   episodes out of the gate: the lane and `test:bot` now run the same files,
   and the mechanism survives only for the next file that earns an exception.
2. **The whole application suite — node AND dom, both WHOLE** —
   `vitest run --project node-engine --project node-tooling --project dom --project dom-shared`.
   The node half — two fixed partitions since ADR 0136 §5 — is `convex/**` +
   `scripts/**` + every DOM-free `src` test (~30s at the light tier's 2
   workers: no dom env init and `isolate: false`, so the card registry is
   imported once per worker); `dom` (#2655) is every `src/**/*.test.{ts,tsx}`
   that genuinely needs one — component renders, layout guards, census tests
   like `shell-height-claims.guard.test.tsx`.
3. **`bun run cr:lint`** (#2429), ~1s — offline, reads only the vendored CR, so
   the gate's no-network contract holds.

**Lane 2's node half used to be filtered to `scripts/__tests__`.** That left
every backend catalogue guard outside the light gate — `effects/validate`'s
Op-registry/executor/schema coverage, `mechanicsRegistry`, `divergenceMarkers`,
`serialize`'s drift check. A branch reached review with `validate.test.ts` red
and a `check:pr` that exited 0. Fixed in #2431; scope now pinned by
`scripts/__tests__/check-guards-scope.test.ts`, and bot deny-list drift by
`bot-fast-lane.test.ts`. Widening or narrowing a lane means changing that
guard, which is the point.

**Lane 2 had no dom half at all until #2655.** `dom` ran only inside
`bun run test:app` (heavy tier), which `scripts/gate.ts` blocks by design
inside an issue worktree — so a `src/` component/layout guard was invisible
to an implement-subagent's `check:pr` and surfaced for the first time at the
merge-train, on the rebased tree, after review had already been paid for.
Issue #2584 died exactly there on a shell-height CENSUS guard the failing
diff never touched — a diff-derived subset would not have caught it, which is
why the fix runs the dom project WHOLE (same reasoning as the node half
above), not a changed-files filter. It costs nothing extra in tier: `dom`
joins the SAME `vitest run` invocation as `node`, inside the SAME
`check:guards` command `check:pr` already runs under `gate.ts light` — no
mutex, no worker-count change, no full-suite escape hatch. Scope pinned by the
same `check-guards-scope.test.ts` (a parallel describe block for `dom`).

## The dom project is need-classified, not directory-classified

`scripts/test-env-split.ts`, computed at config load: a `src/**/*.test.ts` with
no DOM global, no testing-library import, no jest-dom matcher and no
`vi.mock`/spy/fake-timer runs in the **node** project instead — 110 files
today, and a file that grows a DOM dependency moves back by itself (#2433).
`bun run test:app` went 190s → 108s at the heavy tier.

### `dom-shared`: the marker-free DOM files share one module registry (#10106)

The same classifier (`splitDomSharedTests`) sends every `src/**/*.test.{ts,tsx}`
that needs a DOM but carries no isolation marker (`vi.mock`, `vi.doMock`,
`vi.hoisted`, `vi.spyOn`, fake timers, `vi.stubGlobal`/`stubEnv`,
`vi.resetModules`, `vi.setSystemTime`) to **`dom-shared`**: happy-dom,
`isolate: false`, the frozen catalogue (`vitest.setup.node.ts`) and a leak
detector (`vitest.setup.dom-leaks.ts`) that asserts after every file that
`document.body`/`head`, the window/document listeners, `setInterval` timers,
`globalThis` and `process.env` are back at their defaults — a leak reds AT the
leaking file; `localStorage`/`sessionStorage` are cleared at every file's start
instead (a persisted preference is how an app remembers, not a leak). A file that grows a marker returns to `dom` by itself. Measured at
sha 713841e9d on 166 files, 2 workers: 216 CPU-s isolated, 35 CPU-s shared
(without the frozen catalogue one file went red). The `isolate: false` mock
guard (`isolation-off-mock-boundary.test.ts`, #5020) covers the project;
the lane's `dom` step names both projects (`projectFlag` in `check-lane.ts`).
Green on two `--sequence.shuffle` seeds before landing.

The partition is pinned by `scripts/__tests__/src-test-env-split.test.ts`. The
failure it exists to prevent is subtle: a file selected by **no** project runs
nowhere and the gate stays green.

### What genuinely needs a DOM — outside `check:all:inner`, inside `check:pr` since #2655

Issue #2435 swapped the environment to `happy-dom`, measured back-to-back on
the same tree with `TOLARIA_VITEST_WORKERS=2 bunx vitest run --project dom`
(252 files then, 2207 passed both ways):

| environment | wall    | `environment` phase |
| ----------- | ------- | ------------------- |
| happy-dom   | 119.35s | 44.33s              |
| jsdom       | 180.05s | 113.03s             |

~34% off wall, ~61% off the `environment` phase. Per-file environment init
still dominates, so no deny-list helps and `--pool=threads` measured identical.

**Still outside `check:all:inner`/`check:all`** — the heavy static-only gate
never ran any test project, `dom` included, and that is unchanged by #2655.
**No longer outside `check:pr`** — `check:guards`'s lane 2 now runs `dom`
whole, in the same `vitest run` invocation as `node`, on the light tier (no
mutex, no worker-count change, no `TOLARIA_ALLOW_FULL_SUITE`); before/after
wall-clock is in the issue's PR. Iterating still uses targeted runs
(`bunx vitest run <path>`) — `check:pr` is the whole-project backstop before a
PR opens, the same relationship the node project already had.

**Its one known cross-boundary breakage class** is caught statically instead of
by running it: a `vi.mock("@convex/cards")` factory going stale when a name
becomes barrel-internal (#2339 — 102 tests across 12 files, seen first at the
merge-train). `scripts/__tests__/convex-cards-barrel-mock.test.ts` runs in the
node lane and catches it at light-gate speed.

## The lane after ADR 0154 — scoped by the import graph, placed never by fallback

**ADR 0154 (2026-10-11, PRD #5454) overturns ADR 0104.** The rule "no lane
scopes a project's tests to the diff — whole or not at all" cost ~5 of the
7 minutes `land` held the heavy mutex per PR, on every PR, paid by every
session queued behind it; what it bought was a census red surfacing at `land`
instead of at the next health run. The owner's target — 10 issues/h over two
machines, 5/h each — leaves a 3-minute budget per PR under the mutex (rebase

- resolver ≤ 0.5, lane ≤ 2, merge ≤ 0.5), and no cut but this one reaches it.

What a lane runs now (issue #5464, `scripts/check-lane.ts` citing ADR 0154
§2–3): the vitest tests **reachable from the diff through the import graph**
for `engine` and `skin`, as ONE `vitest(related)` run naming only the projects
that hold a related file — exactly the reached files however many, split into
`vitest(related) 1/N` runs only past the argument limit, never the bare
project (ADR 0154 §15, issue #6992) — plus `tsc`, diff-scoped prettier/oxlint, `cr:lint`,
the cached drift guards (`check:index`, `check:stubs`, `check:oracle`),
`check:convex-bundle` and the cheap guards (≤ 10 s, issue #4963). A test the
diff cannot reach is health's job; the full suite stays in batch health as
the safety net, on a schedule (`health.yml`, § The batch cadence). `cards` keeps
its fixed subsets — `node[cards]` and `bot[cards]` — because every catalogue
test imports the set barrel, and the drift guards stay its data-side net.
`full` is `check:pr` verbatim except its bot half, which the same walk scopes
(ADR 0154 §11, § Why `check:pr` may never be hand-picked).

**The graph is a static walk, not vitest's `--changed`**
(`scripts/lib/test-reach.ts`). vitest answers `--changed` by transforming
every module every spec reaches: `vitest list --changed HEAD~1` took 5 min
37 s on a three-file diff (load ~14, 2026-10-12), and a second measurement put
the graph alone at 102 s — as slow as `node-engine` whole, inside the mutex.
The walk takes its edges from `scripts/lib/import-graph.ts`, the repo's one
import-graph authority (`./x.js` → `x.ts`, `index.*`, `?url` dropped,
`import type` erased as vitest erases it), with vitest's aliases pinned to
`vitest.config.ts`; it builds once in ~1 s and answers each diff in ms. It
adds three over-approximating edges: `vi.mock(...)`; an unresolvable local
specifier keyed by its extension-less location (a deleted module); and a
**file-name literal** in code — `"card-index.json"` in a `scripts/lib` reader,
`"gate.ts"` in a tooling test that spawns it — so a reader that opens its input
through `fs` and a CLI test that spawns its subject are related. Literals are
narrowed so a hub cannot drag the suite in: comments stripped, test-file names
never an input, module names only inside a test file. What it still cannot see
is a census that walks a DIRECTORY or pattern-matches source text: a tooling
path that is not a module (`.claude/hooks/*.sh`, `settings.json`,
`package.json`, `tolaria.config.json`, a `scripts/**/*.json`, a
`.github/{workflows,actions}/**` YAML) still admits
`node-tooling` **whole**, prose still appends `node[docs]`, and the rest — a
source-scanning census like `branches.test.ts` or `perf-test-boundary.test.ts`
— reds at the next health run, the residual risk ADR 0154 accepts. A hub
edit's reach runs file by file too: past `FILTER_BYTES_PER_RUN` (64 KiB of
filters, half Linux's 128 KiB per-argument cap) the filters split into
consecutive runs, never the bare project (ADR 0154 §15). `test-reach.test.ts` pins the mirror of project
membership against `vitest.config.ts` file by file, so a misplaced filter can
neither match nothing nor silently skip.

**The decision gate** (issue #5464: adopt the graph for a lane only if the
median related set is ≤ 25 % of its suite), last 20 landed PRs, the walker
against vitest's own `getTestDependencies` graph over the same trees:

| lane              |  median related set | suite | share | against vitest's graph                             |
| ----------------- | ------------------: | ----: | ----: | -------------------------------------------------- |
| `engine` (11 PRs) |       42 node files |  1342 | 3.1 % | walker ≥ vitest on every row it did not force      |
| `skin` (4 PRs)    | 27 node + dom files |  1781 | 1.5 % | equal on 2 of 4, walker +2 / +2 on the others      |
| `full` (kept)     |                   — |     — |     — | the widest row, PR #5483, relates 339 (vitest 336) |

vitest forced the whole suite on 3 of 11 `engine` rows because `package.json`
is in its `forceRerunTriggers`; the walker relates 67–82 files there. The
largest single module, `src/lib/card-utils.ts`, relates 263 — under the
whole-project threshold of the time (retired by ADR 0154 §15).

**Measured cost, one real `land` log against the same tree** (PR #5510, 3
files under `scripts/**`, `engine`):

| check                 | before (`land-5510`, ADR 0136 lane) |                    after (this lane, load 5–7) |
| --------------------- | ----------------------------------: | ---------------------------------------------: |
| `tsc[all]`            |                   0.3 s (cache hit) |                                         20.5 s |
| `bundle`              |                              11.6 s |                                    health-only |
| `check:convex-bundle` |                                   — |                                          1.2 s |
| `bot fast lane`       |                              88.4 s |                                    health-only |
| `node-engine`         |                              97.1 s | `vitest(related)`: 13 files, 375 tests, 67.9 s |
| `node-tooling`        |                              66.1 s |                                     (included) |
| everything else       |                               8.6 s |                                         16.7 s |
| **total**             |                         **272.1 s** |                                    **106.2 s** |

The `before` receipt, verbatim from
`~/.cache/tolaria/gate-runs/land-140933708219/log`:

```
  ✓ bundle              11.6s
  ✓ bot fast lane       88.4s
  ✓ node-engine         97.1s
  ✓ node-tooling        66.1s
PASS  272.1s total
```

The vitest share fell from 251.6 s to 67.9 s on a diff to the health
runner — a CLI whose tests spawn it, which the file-name edge now relates on
purpose. The acceptance number was the land mutex p50 ≤ 3 min after one week (read
from `telemetry:latency`, removed in issue #12424).

`HEALTH_ONLY_GUARDS` (`scripts/lib/health-step.ts`) gains two rows with their
measured costs: **`test:bot`** — the bot fast lane, 99.6–176.2 s in `land`
logs, whose byte-identity pins were 29 of 34 vitest reds at `land`, every one
base drift — and **`check:bundle`** (12–24 s). (`test:bot` WHOLE stays
health's; since issue #6943 the scoped lanes admit the reached bot FILES
under `laneBotBudget`, ADR 0154 §13.) **`check:convex-bundle` is not
health-only**: ADR 0154 §3 named it, but its own esbuild pass measured 2–4 s,
inside the ≤ 10 s budget the same section leaves unchanged, so it rides the
`engine` and `cards` lanes. The census in `check-lane.test.ts` asks "does a
lane run it" of the SCOPED lanes only: `full` is `check:pr` verbatim (bot half
scoped, ADR 0154 §11) and composes every guard.

What ADR 0104 §3 keeps: **admission is fail-closed** — a path no rule places
still forces `full`. But `full` is a PLACEMENT, not a fallback (issue #5456):
`package.json` is `full` only when `dependencies` / `devDependencies` /
`engines` / `packageManager` change, a scripts-only edit is `engine`;
`.claude/**` non-prose (hooks, settings, skill scripts) is `engine` with the
tooling test project; `tolaria.config.json`, `.nvmrc`, `.prettierignore`,
`.gitattributes` are `engine`; so are `.github/workflows/**` and
`.github/actions/**` (issue #6146) — CI YAML read through `fs` by the
`scripts/__tests__` drift guards, so it admits `node-tooling` whole and runs no
`dom` and no bot suite (the rest of `.github/` stays `full`). The lane fallback
rate row of `telemetry:latency` (removed, issue #12424) was the acceptance metric: 22 of 168 landings
(13 %) on 2026-10-11, every one a path in that list.

**`check-lane.ts` is the authority on what runs today**; the sections below are the history of the lanes it replaces and the
measurements that justified them — kept because the residual risk ADR 0154
accepts (a census guard the diff cannot reach reds the base tip ≤ 20 landings
later, fixed forward) is exactly the risk they priced.

## `check:lane` before ADR 0154 — measured lane costs, what each lane skipped, and why #2431/#2655 stood

`bun run check:lane` (PRD #2738: #2739 tsconfig cache → #2740 classifier landed
inert → #2741 wiring/execution → #2743 batch homogeneity + this section) picks
a lane from the diff — `skin` (`src/**`/`public/**`/`index.html` only),
`engine` (`convex/**`, `scripts/**`, `data/**`; beside `src/**` it is the
mixed case, which adds the `dom` tests the walk reaches — issue #6989), `cards`
(`convex/cards/sets/**` plus `data/**`, at least one card path; ADR 0136 §4),
`docs` (prose only — markdown under `docs/**`, a root-level or nested
`CLAUDE.md`/`AGENTS.md`, and `.claude/skills/**/*.md` + `.claude/rules/*.md`;
§ `.claude/**` is split, below) or `full` (a `FULL_PATTERNS` path — the
dependency set, a lockfile, build/test/type/lint config — or anything
unrecognised, fail-closed) — and
runs exactly that lane's checks. Prose beside code does not change the lane: the code decides
it and the plan ends with `node[docs]`, the `check:docs` test list (ADR 0136
§3, below). It is the lane gate `land` pays once on the
rebased tip (CLAUDE.md § Quality gates, ADR 0136 §1); `check:pr` is the fallback the classifier itself
runs verbatim on a `full` diff.

**The axis it operates on is only partly the axis #2431/#2655 fixed — see
ADR 0104 for the full argument, including which of the two is narrowed
here.** In one sentence: no lane scopes a `--project` invocation to a
**diff-derived** subset of tests, which is the property #2431 established;
where a lane's `--project` command carries a path argument at all it is a
fixed literal written into the lane definition (`skin`'s
`node[src,scripts]` = `bunx vitest run --project node-engine --project
node-tooling src/ scripts/`), with
a paired skip entry recording what that excludes. The only diff-derived
commands are `format(diff)` / `lint(diff)`, which are prettier and oxlint,
not vitest projects. What a lane otherwise decides is whether a project runs
**at all**: `skin` never runs the node project's `convex/**` half and admits
each bot project only when the diff contains a path one of its tests can
reach (see § The skin lane and the bot projects below); `engine` runs
`node-engine` and admits `node-tooling` only
for a `scripts/**` diff (see § Node partitions below); `engine` never runs
`dom` — and that last one **is** a
deliberate narrowing of #2655's admission decision, not a preservation of
it (ADR 0104 § Decision, with the three backstops that make it acceptable).

### Measurements — the like-for-like run, and why the first round was voided

**All three figures below were taken in one window on the same machine
(2026-08-24, 18:32–18:44, load average 4–11 and falling, no `ladder.ts` job
running), each exiting 0.** That is what makes them comparable; the first
round was not.

| lane                  | measured, like-for-like | PRD #2738 projection |     vs baseline |
| --------------------- | ----------------------: | -------------------: | --------------: |
| `check:pr` (baseline) |                    305s |                 330s |               — |
| `skin`                |                    222s |                ~188s |  **−83s (27%)** |
| `engine`              |                    175s |                ~175s | **−130s (43%)** |

**`engine` hit its projection exactly. `skin` did not** — 222s against ~188s,
a real 27% saving but 34s short. Recorded as measured rather than rounded
toward the projection. Two candidate explanations, neither yet separated: the
`skin` run happened at the highest load of the three (≈10 vs ≈4 for the
baseline), and `dom` is the single most expensive thing in that lane, so the
projection may simply have been optimistic about it. Anyone re-measuring
should run `skin` last, when the machine is quietest, before concluding the
projection was wrong.

**Why the first round was voided.** The lane costs recorded when #2741
shipped (`skin` 343.3s, `engine` 275.2s / reviewer re-run 264.9s) were
measured while a heavy 7-worker `ladder.ts` job saturated the machine, and
the 330s `check:pr` baseline they were compared against was measured on a
quiet one — so that comparison mixed a contended number against a quiet one
and proved nothing. A quiet re-run was then attempted for #2743 and blocked
again: a _second_ `ladder.ts --tier decision --variant placebo` job ran
continuously through the implementer's 35-minute window (evidence trail in
`docs/findings/2743-recurring-ladder-contention-during-measurement.md`).
Rather than relabel a second contended window "quiet", the figures stayed
marked unverified until the measurement above finally landed on an idle
machine.

**The load multiplier, established during that voided round and still
useful:** re-measuring two of this PRD's own baseline rows under the
contended load gave `node[src]` 24s vs 8s quiet (3.0x) and `node[scripts]`
72s vs 33s quiet (2.2x); 2.26x applied to `dom`'s 109s quiet baseline
reproduces the 246.2s `dom` figure inside the contended `skin` run almost
exactly. Contention, not lane content — as the like-for-like numbers above
now confirm.

### What each lane skips, and why each skip is safe

| check                 | skin                       | engine      | cards                |
| --------------------- | -------------------------- | ----------- | -------------------- |
| format + lint         | diff-scoped                | diff-scoped | diff-scoped          |
| `check:ts`            | `app` + `scripts` projects | whole       | `convex` project     |
| `check:bundle`        | yes                        | yes         | yes                  |
| `check:index`/`stubs` | no                         | yes         | yes                  |
| `check:oracle`        | no                         | yes         | yes                  |
| `cr:lint`             | yes                        | yes         | yes                  |
| `bot-dom`             | if the diff reaches one    | yes         | no                   |
| `bot-node`            | if the diff reaches one    | yes         | `convex/cards/` only |
| `node` — `convex/**`  | no                         | yes         | `convex/cards/` only |
| `node` — `scripts/**` | yes                        | yes         | no                   |
| `node` — `src/**`     | yes                        | no          | no                   |
| `node[docs]`          | if prose in the diff       | same        | same                 |
| `dom`                 | whole                      | no          | no                   |

Three rows are decisions, not oversights (PRD #2738 § Implementation
Decisions has the full reasoning; summarised here):

- **The `scripts/` project stays in BOTH lanes** — it is where
  `src-test-env-split.test.ts` lives, the guard against a new `src` test file
  landing in neither vitest project, and `skin` is precisely the lane that
  adds `src` test files.
- **`engine` keeps the WHOLE type-check** — `src/**` imports `convex/gre`
  (ADR 0074, the client-side Brain and the Draft Lab), so an engine diff can
  still break the app project; that type-check is one of three backstops (with
  `convex-cards-barrel-mock.test.ts` and the full gate at the merge-train)
  that make dropping `dom` safe for this lane.
- **`skin` keeps `check:bundle`** — 12s, and the only check that catches the
  duplicate-import class that crashes the app on cold load.

**The `cards` lane (ADR 0136 §4, issue #3778)** is for the single most
common diff in the repo: a card definition plus the artefacts it regenerates.
A card on already-exercised Ops is data in a `.ts` file (ADR 0045's per-Op
regime), so it cannot reach an engine test, a tooling test, the app
type-check or the DOM; a card that needs a new Op touches `convex/gre/**`,
and that one path makes the diff `engine`. `data/**` alone stays `engine` —
a `cr:sync` or a pick-ratings refresh is read by `scripts/__tests__` and
`convex/limited` guards this lane does not run — so `data` is a path class
that rides with its code, never a lane of its own. Two choices depart from
the ADR's wording, both on the safe side:

- **The test selection is `convex/cards/` whole, not "the touched set's own
  `__tests__`".** The latter is a subset computed from the changed files,
  which ADR 0104 forbids and ADR 0136 §5 itself keeps forbidden; a card used
  by another set's test file would go unproven. The whole directory is a
  fixed partition (pinned by `check-guards-scope.test.ts`) and costs little:
  425 `node` files in 18s and the 16 `bot-node` files — the three censuses
  plus the sets' own bot tests — in 8s, at load 25.
- **`check:bundle` stays.** The card registry is imported by the client, and
  the duplicate-import class that crashes the app on cold load is caught by
  the bundle alone.

What it knowingly skips: the `scripts/__tests__` and `convex/limited` files
that read a regenerated artefact (`catalogue-artifact*`, `oracle-compile`,
`pickRatings.bot`, …). Those run in the per-batch health gate (ADR 0136 §6).

Two rules were loosened by ADR 0136 §3, on the 300 PRs of 2026-09-03 → 09-17
(224 fell to `full`; 40 only for `data/**`, 75 only for prose in a mix, 31
both; 109 classify as `engine` after the change, against 34 before):

- **The `data/` tree is engine, not full.** It used to sit in
  `FULL_PATTERNS`, so the two artefacts every card PR regenerates
  (`data/card-index.json`, `data/cr/citations-ledger.json`) sent the whole PR
  to `check:pr`. What lives there is generated or vendored engine input, and
  the guards that read it — `check:index`, `check:oracle`, `cr:lint` — are all
  in the engine lane (`check:oracle` was added to it in the same change: its
  offline tier is header hashes). A `data/` path beside `src/` is the mixed
  case, `engine` plus its reached `dom` tests (issue #6989).
- **Prose rides with the code.** "Prose mixes with nothing" forced `full` on
  any docs path in a non-pure diff. Now the code paths alone decide the lane
  and the plan's run list ENDS with `node[docs]` — `DOC_GATE_TESTS`, the same
  fixed list `check:docs` runs (`scripts/lib/doc-gate-tests.ts`, one list,
  two consumers). The other two things `check:docs` owes are already in every
  code lane: `format(diff)` carries the `.md` paths and `cr:lint` is a fixed
  entry of both. `skin`'s `node[src,scripts]` already selects those files;
  `engine` runs `node-engine` and admits `node-tooling` only for a
  `scripts/**` diff, so for a `convex/**` + prose diff this entry is what runs
  the prose guards living in `node-tooling`. A FIXED list, never a
  diff-derived one — ADR 0104's admission rule is untouched. The
  receipt's skip reasons say "no changed **code** under X" for exactly this
  reason: a nested `CLAUDE.md` sits under the directory they name, and the
  truth test in `check-lane.test.ts` checks the claim against the code paths.

### The skin lane and the bot projects — a computed reach, not a fourth list (issue #3435)

_Superseded by issue #5464: no scoped lane ran a bot project (issue #6943
since admits the reached bot files by measured cost, ADR 0154 §13), and
`botSubjects` was deleted with its last consumer. Kept as the record of why
a list-shaped reach was wrong — the reason `lib/test-reach.ts` is a computed
walk too._

`skin` used to skip both bot projects with one entry whose reason read "no
changed code under `convex/**` or `scripts/**` — the bot suites cannot go
red". That reason was false. `vitest.config.ts` routes
`src/**/*.bot.test.{ts,tsx}` to `bot-dom` and EXCLUDES those files from `dom`,
and `bot-dom` is selected only by the `engine` lane and `test:bot` — so no
lane a `src/**`-only diff can land in ran a `src` bot test, **including the
bot tests of the very modules the diff changed**. Observed on the issue #3404
PR: three bot modules changed, two new `src` bot tests shipped, `skip: bot
fast lane`. `bun run release` caught it later, on the base tip, against
whoever landed next.

`scripts/__tests__/ladder-worker-boundary.bot.test.ts` imports
`src/lib/ai/selfplay/ladder.ts`, so the same hole existed for `bot-node`.

**The predicate is computed, never declared.** `botSubjects`
(`scripts/test-env-split.ts`) walks the transitive local import closure of
every `*.bot.test.{ts,tsx}` and keeps its `src/**` half, once per bot project;
the `skin` lane runs a project when the diff contains one of those paths.
Measured 150 of 1449 `src` code files in 0.3s — so the ~90% of skin diffs that
cannot reach a bot test keep their cost, and the ones that can pay the project
**whole** (ADR 0104: admission, never a diff-derived subset).

A hand-maintained list was the wrong shape and the repo already had two
overlapping ones — `BOT_GLOBS` (`scripts/lib/bot-globs.ts`) and the
bot-suite boundary guard's exact-module list. Neither names the DecisionTrace
debug components under `src/components/debug/`, which
`ai-decision-trace-box.bot.test.tsx` renders, so a list-shaped fix would have
closed the hole for `src/lib/ai/**` and left it open there. `BOT_GLOBS` is
unchanged and unions in as `bot-dom`'s net for the one shape an import walk
structurally cannot see: `brain-client.ts` spawns the Brain worker through
`new Worker(new URL("./brain.worker.ts", import.meta.url))`, a specifier no
import graph contains.

### `.claude/**` is split: skills and rules are prose, hooks are programs (issue #4376)

`^\.claude/` sat in `FULL_PATTERNS` whole. That was right while the tree held
hooks and rule indexes: a hook or a nested rule file can change anything, so
forcing the full gate is the fail-closed answer. Issues #4087/#4090 then moved
every WORKFLOW SKILL in there — `/next-ticket`, `/grammar-rule`, `/to-prd`,
`/to-tickets`, … — and a one-line `SKILL.md` edit started paying `check:pr`
verbatim (~440 s) instead of a lane (~190 s, or seconds for `check:docs`).
Measured over the last 100 landings before the change: **23 of 100 landings
were `full` by fallback, 9 of them on a `.claude/**` prose path.\*\*

`classifyPath` now tests ONE carve-out ahead of `FULL_PATTERNS`
(`CLAUDE_PROSE_PATTERNS`):

| path                                                                   | lane   |
| ---------------------------------------------------------------------- | ------ |
| `.claude/skills/<skill>/**/*.md`                                       | `docs` |
| `.claude/rules/*.md`                                                   | `docs` |
| `.claude/hooks/**`, `.claude/settings*.json`                           | `full` |
| a `*.ts` / `*.sh` / `*.json` under a skill                             | `full` |
| `.claude/agents/*.md`, `.claude/CLAUDE.md`, `.claude/rules/<dir>/*.md` | `full` |

**What makes it safe is not that the file is markdown** — it is that what a
skill or a rule index can break is a CLOSED SET of guards, and every one of
them is already in `DOC_GATE_TESTS`, which is exactly what the `docs` lane
runs (and what `appendDocsGuards` appends to every code lane):
`project-skills.test.ts` (drift to the user-level skills directory, and the
frontmatter shape), `resident-context-budget.test.ts` (the resident byte
budget over `.claude/rules/**`), `agents-md-drift.test.ts` (the generated
`AGENTS.md` mirror), `bot-globs.test.ts` (`bot-development.md`'s `globs:`
feeds `scripts/lib/bot-globs.ts`), `destructive-data-recipes.test.ts` (scans
`.claude/skills/**/*.md`), `gate-rule-parity.test.ts` (the gate rule held in
both `deny-guard.sh` and the `/next-ticket` skill), `action-space.test.ts`,
`cr-citation-ledger.test.ts` (a `CR` line in a skill owes a ledger entry) and
`cr-source.test.ts` (ADR 0098's no-third-party-mirror sweep reads the
instruction files themselves, and asserts the rules-check skill still points
at the vendored document). `format:check`'s `**/*.{…,md}` glob already reaches
these files, and `.claude/**` is not in `.prettierignore` apart from
`settings.local.json`.

**That set is pinned, not asserted.** `docs-lane.test.ts` sweeps every
`scripts/__tests__/*.test.ts` whose source contains the fixed string
`.claude/` — the same sweep `git grep -l '\.claude/' scripts/__tests__` does —
and refuses any file that is neither in `DOC_GATE_TESTS` nor in
`DOC_GATE_TESTS_EXCLUDED` with a recorded reason. Widening the sweep from
`.claude/skills` to the whole tree pulled in twelve files that name a RUNTIME
directory (`.claude/telemetry/`, `.claude/receipts/`, `~/.claude/projects`) or
cite a rule file in a header comment; each carries its own row. No guard
outside `scripts/__tests__` reads `.claude/**` — the mentions under `convex/`
and `src/` are all CR-style citations in comments.

**The census's own blind spot, and the second guard that closes it.** An
exclusion row is a claim about the WHOLE test, written once — and widening
what the lane CARRIES can falsify a row nobody touched. `cr-source.test.ts`
was excluded as "guards `data/cr/`, the vendored rules document — not repo
prose", which was true of half the file: its other half is ADR 0098's
no-third-party-mirror sweep, which reads
`.claude/skills/<skill>/SKILL.md` and `.claude/rules/gre-development.md` and
asserts the rules-check skill still names the vendored document. Harmless
while every `.claude/**` edit forced the full gate (`check:guards` runs the
whole node projects); a hole the moment a `SKILL.md` took the cheap lane. It
is now a `DOC_GATE_TESTS` row. The guard against the next one: an excluded
test that names a `.claude/{skills,rules}` path AS A WHOLE STRING, outside a
comment, must say in its reason that the path is a FIXTURE — a test that
really reads one cannot honestly write that word, and has to earn a
`DOC_GATE_TESTS` row instead. Comments are stripped first, because a header
citing a rule file is prose about the rule, not a use of it, and every
rule-mechanising guard in this repo carries one.

**The other half does not move.** The carve-out is anchored to `.md` inside
two named directories, for the same reason `DOCS_PATTERNS` is anchored to
`.md` under `docs/`: a directory must never promote a non-prose file into the
prose lane. A skill that ships a script is the sharp case — the script runs.

### Node partitions — `node-engine` / `node-tooling` (ADR 0136 §5, issue #3774)

The `node` project is two fixed partitions. `node-engine` is `convex/**`, the
DOM-free `src` tests and every `scripts` test that reaches `convex/` or
`data/`; `node-tooling` is the rest of `scripts/**` — gate, land, hooks, loop,
telemetry, mostly subprocess-heavy. `test:app`, `check:guards` (so `check:pr`)
and the `skin` lane run both; the `engine` lane runs `node-engine` and admits
`node-tooling` whole when the diff touches `scripts/**`.

Membership is a predicate, not a list (`splitScriptsTests` in
`scripts/test-env-split.ts`, computed at config load beside the node/dom
split). A scripts test is `engine` when its transitive local imports reach
`convex/` or `data/`, OR when it — or any local module it reaches — names
either tree as a path literal: the census shape that reads the engine through
`fs` and imports none of it (the CR sweeps read `data/cr/` through a
`scripts/lib` helper). It
leans toward `engine` on purpose: a false `engine` costs seconds, a false
`tooling` is a guard a `convex/**` diff stops running until the next health
run. The one blind spot is a subprocess (a tooling test spawning a script that
imports `convex/`); none exists today, and health is the backstop.

`src-test-env-split.test.ts` resolves the real config against every test file
in `convex/`, `scripts/` and `src/` and reds on a file selected
by no project or by two; `check-guards-scope.test.ts` pins which lane names
which partition and reds on any script or lane plan still naming
`--project node`.

`ladder.bot.test.ts` left `test:bot` and the bot fast lane the same way
`*.perf.test.ts` left the general projects: a declared `LADDER_GLOB`, excluded
from every general project and selected by its own `ladder` project, which
`bun run test:perf` runs. It is a harness smoke for a strength instrument
(ADR 0124), not a per-landing correctness guard.

Measured on the same tree, `TOLARIA_VITEST_WORKERS=4`, with `uptime` beside
each figure because this machine's load swings the wall more than the change
does (2026-09-17):

| Run                                 | Before                      | After                               | Load avg (1m) |
| ----------------------------------- | --------------------------- | ----------------------------------- | ------------- |
| `bot-node` + `bot-dom` (`test:bot`) | 222.7 s, 248 files          | 85.0 s, 247 files                   | 32 → 8        |
| `node` / `node-engine`              | 89.9 s, 1063 files (`node`) | 111.7 s, 1016 files (`node-engine`) | 30 → 21       |
| `node-tooling`                      | —                           | 82.4 s, 47 files                    | 21            |
| `ladder` alone (2 workers)          | inside `test:bot`           | 122.8 s, 11 tests                   | ~30           |

The bot row is the ladder leaving (its one file was the suite's tail). The
node rows do NOT show `node-engine` slower than `node`: the before run was at
load 30 on a different moment, and the two partitions' test time (211 s +
175 s) sums past the whole project's 266 s the same way — contention, not
content. The node rows predate the review fix that follows path literals
through reached modules: the split is now 97 `scripts` tests in `node-engine`
and 34 in `node-tooling` (was 84 / 47). Re-derive at a quiet moment before quoting a speed-up; the split's
counts (predicate-fixed at config load) are the stable part.

### File order — longest project first, contiguous, longest file first (issue #4483)

One vitest invocation feeds every project's files into ONE worker pool, in
the order its sequencer returns. Vitest's `BaseSequencer` orders projects by
NAME, so the longest could start last: measured 2026-09-24, `loop-drain`
(59 s, `node-tooling`) started at +55 s and ended exactly at the 114 s node
wall, because `node-engine` sorts first; `bot-node` started at +36 s behind
`bot-dom`. `LongestFirstSequencer` (`scripts/lib/vitest-sequencer.ts`,
registered as `sequence.sequencer`) orders by `groupOrder`, then project by the
SUM of its cached file durations descending, each project's files contiguous (a
non-isolated worker is reused only while the next queued file is the same
project's — interleaving would re-import the catalogue per switch), then
never-seen files first and longest first. The only input is vitest's own
results cache — how long a file took, never whether it changed (ADR 0104); it
reorders and never filters. `vitest-sequencer.test.ts` pins the rule on a fake
cache.

The cache is gitignored (`node_modules/.vite/vitest/`), so a gate worktree
starts without it and the order would silently fall back to names;
`worktree:init` seeds it from the primary (`scripts/lib/worktree-seed.ts`),
keyed by relative path, so a byte copy hits. A stale seed costs wall time,
never a test. The primary's copy refreshes only when vitest runs there.

Measured 2026-09-24, fresh detached worktrees on the same base (`origin/staging`
7b05fb01f; after = + this change), `TOLARIA_VITEST_WORKERS=4` via the heavy
tier. The machine was at load 20–59 throughout, which swings the wall more
than the targets (−35–45 s `test:app`, −20–25 s `test:bot`), so read the rows
as direction, not size:

| Run                               | Before              | After               | Load avg (1m)     |
| --------------------------------- | ------------------- | ------------------- | ----------------- |
| `test:app`                        | 237.1 s, 1587 files | 306.4 s, 1588 files | 8 → 21 / 14 → 28  |
| `test:bot`                        | 134.1 s, 259 files  | 108.9 s, 259 files  | 25 → 59 / 59 → 41 |
| `check:lane` engine (total)       | 347.1 s / 291.5 s   | 301.2 s             | 39 → 36 / 43 → 49 |
| — `node-engine` inside the lane   | 128.1 s / 148.9 s   | 106.1 s             | same              |
| — `bot fast lane` inside the lane | 126.7 s / 122.2 s   | 171.0 s             | same              |

Test counts are identical but for this change's own file (+1 file, +9 tests:
25870 → 25879 in `test:app`, 21153 → 21162 in `node-engine`); every project
still ran whole. The `test:app` after-run sat at load 28 against the before's
21 and is not evidence of a regression — an earlier after-run one base commit
behind measured 219.6 s at load 21 → 12. The lane's `node-engine` step, where
the reorder acts inside one project, is the cleanest signal (−22 to −43 s).
Re-derive at a quiet moment before quoting a speed-up.

### Filesystem module cache — on for targeted runs, off in gates (issues #4488, #4614)

Vitest 4's `experimental.fsModuleCache` writes every transformed module to
disk and serves it back to a later invocation. **Verdict: ON for a bare
`bunx vitest run <path>` (both configs), OFF in every gate.** The switch is
`fsModuleCacheOptions` (`scripts/lib/vitest-fs-cache.ts`):
`TOLARIA_VITEST_FS_CACHE` unset → on, at vitest's default location
(`node_modules/.experimental-vitest-cache`, inside the worktree — `land`
deletes it with the worktree, nothing to prune); `0` → off; a directory → on,
cached there (the knob a re-measurement would use). `scripts/gate.ts` exports
`0` to every command it fronts on every tier (`gateChildEnv`), and every gate
— `check:pr`, `check:all`, `test`, `test:app`, `test:bot`, `test:blade`,
`check:lane`, `land`, `health`, `release` — reaches `gate.ts`;
`vitest-fs-cache.test.ts` asserts both halves.

**Targeted runs (issue #4614).** An issue worktree re-runs the same file
again and again, from one directory — exactly the shape the cache keys on.
Every node test file pays the catalogue transform (the node setup file
imports the card catalogue to freeze it, ~1 350 modules), so even a tooling
test gains. Measured 2026-09-24 in a throwaway worktree, interleaved off/on,
load 14 → 28, wall clock per run:

| File                         | off                         | on, cold | on, warm          |
| ---------------------------- | --------------------------- | -------- | ----------------- |
| `combat` (GRE)               | 11.8 / 16.0 / 17.1 / 16.9 s | 9.5 s    | 8.1 / 7.3 / 9.5 s |
| `vitest-sequencer` (scripts) | 31.7 / 32.8 / 12.3 s        | 17.3 s   | 6.8 / 10.0 s      |

Warm beats off in 7 pairs of 7, about −50 % wall; `transform` 10–11 s →
3–4 s. The cold write costs nothing visible. The catalogue graph's cache is
~75 MB, 1 362 entries — per worktree, gone at `land`.

**`health` (issue #4488): measured, dropped.** The question was whether it
cuts the `transform` phase (≈176 s summed across the four vitest runs the
issue measured on 2026-09-24 — node, dom, bot, blade) on `health`. It does
not, and the gates stay off for the reasons below.

Why it cannot pay on `health` as built: vitest hashes the module's ABSOLUTE
id and the config `root` into every cache key, and `health` gates each tip in
a fresh `tolaria-health-<pid>` worktree. Every cycle is therefore a cold
cycle — no key written by one is ever read by the next — and a cold cycle
pays the write (8 181 files, 384 MB) for a hit only inside itself: `test:bot`
reading what `test:app` transformed. The blade config's key differs from the
root config's, so `test:blade` does not even get that. A persistent cache
directory would also grow by ~384 MB per cycle with nothing to prune it.

Measured on detached worktrees at the same commit, `bun run test` through
the heavy tier (`TOLARIA_VITEST_WORKERS=4`), vitest's own `Duration`
(transform phase in parentheses, summed across workers):

| Run                                 | `test:app`      | `test:bot`     | `test:blade`   | Total   | Transform | Load avg (1m) |
| ----------------------------------- | --------------- | -------------- | -------------- | ------- | --------- | ------------- |
| A — off                             | 381.9 s (144.7) | 113.1 s (66.1) | 112.0 s (22.0) | 607.0 s | 232.8 s   | 25 → 72       |
| A2 — off                            | 256.6 s (103.1) | 93.2 s (56.7)  | 112.1 s (20.4) | 461.9 s | 180.2 s   | 7.5 → 7.9     |
| B — on, empty cache (cycle 1)       | 288.3 s (116.3) | 83.7 s (23.9)  | 137.2 s (24.5) | 509.2 s | 164.7 s   | 22 → 17       |
| D — on, NEW worktree path (cycle 2) | 286.4 s (109.6) | 72.7 s (24.2)  | 130.9 s (22.4) | 490.0 s | 156.2 s   | 6.0 → 8.0     |
| C2 — on, SAME worktree path (warm)  | 222.9 s (32.5)  | 64.2 s (19.2)  | 107.3 s (7.7)  | 394.4 s | 59.4 s    | 28 → 5.9      |

B and D are the two health cycles in `health`'s real shape: D's `test:app`
transform (109.6 s) is B's cold figure, and the cache doubled to 16 362
files instead of hitting. Against the quiet baseline A2, D is **+28 s** wall:
`test:app` +30 s (it pays the cold write and
reads nothing back), `test:bot` −21 s (the one in-cycle hit, reading
`test:app`'s transforms), `test:blade` +19 s (keyed apart, it only writes). A is voided as a comparison — it ran
at load 40–72. C2 is the ceiling a stable path would reach: **−67 s (−15 %)**
against A2, transform 180 → 59 s.

Correctness: no stale module was served. The key covers source content,
`NODE_ENV`, the config file's bytes and plugin names — not plugin OPTIONS —
and that is enough, `define` included: vitest strips `define` from the Vite
config and assigns the values on `globalThis` at runtime, so a transform
never contains a define value and a new commit's `__BUILD_COMMIT__` is always
fresh. The define cache-key plugin issue #4488 shipped guarded a hole vitest does not
have and was removed by issue #4614. `vitest-fs-cache-invalidation.test.ts` pins
the four cases against a warm cache, in a child vitest: an edit to a directly
imported lib, to a module reached only transitively (setup → mid → deep, as
setup → catalogue → constants), to the test file itself, and a new commit.
The one red seen (C, load 61), a CONTROL test of the since-deleted health
cadence spawn, was a process-group timing race, green 3/3 re-run with the
cache on — it transforms nothing.

What would reopen it: a stable gate-worktree path — `health` reusing one
directory per checkout, with the concurrency that implies — plus a pruning
rule for the cache directory. Re-measure C2 against A2 at a quiet moment
before adopting; nothing else in this section changes.

### Batch homogeneity and the batch-level `check:ui`

`scripts/lib/queue-plan.ts`'s `planBatch` (issue #2743) computes each
candidate issue's `lane` from its own declared/inferred `targetFiles`, with
the identical `classifyPath`/`laneFor` predicate `check:lane` runs against a
real diff — never from the issue's `area:*` label, which is a hypothesis a
human wrote before the code existed. A batch is admitted lane-homogeneous
(all `skin`, all `engine`, all `docs`, or all `full`); a candidate whose real lane
disagrees with the batch's is deferred as a lane mismatch, the same way an
overlapping target file is deferred today. `/next-ticket` lands one issue at a
time, so a `skin` PR carries its own `check:ui` receipt and `land` re-derives
it (ADR 0110 §4); the batch-level `check:ui` of the retired fan-out is gone
with it. What stood in its place (issue #4913), the full `check:ui --all` walk
as a health and then a RELEASE step (issue #5378), is retired too (issue
#6143): a PR walks the surfaces its diff can reach, and no automated run —
batch health, `bun run release` — walks them all; `--all` is run by hand.

An owed walk is batched (issue #9122): the PR wears `ui-owed` (`land:ready`
refuses it) and `bun run check:ui:batch` walks all of them in ONE `--batch` run,
then lands the clean, labels a red one `land-failed`, and leaves DROPPED /
UNPROVEN PRs `ui-owed` with a comment (a DROPPED one's names the logged reason).
A surface red in the batch and reached by several PRs is re-walked on each
alone; only a measured `FAIL` there blames a PR — an `UNWALKED` / `INFRA` solo
row leaves it UNPROVEN, never `land-failed` (issue #9210). A surface ONE PR
reaches whose non-`PASS` rows are all `UNWALKED` / `INFRA` measured nothing
and reds nobody straight from the batch (issue #9549): those cells only are
re-walked on that PR alone (`--surface=` + `--viewport=`, one batch of one PR
included) — `PASS` on every cell clears the surface (the PR lands if the rest
of its scope passed, a comment naming the re-walked cells), a measured `FAIL`
is `land-failed`, `UNWALKED` / `INFRA` again leaves it UNPROVEN, `ui-owed` with
a comment. A surface with a measured `FAIL` row keeps direct attribution. A
surface still
owned by no single PR — green on every candidate alone, or reached by no PR's
scope — is settled on merge-order prefixes (issue #9265): the base alone, then
base + head₁, base + head₁ + head₂, … , every open orphan in one `--surface=`
DIAGNOSTIC walk per prefix (linear, at most heads + 1 walks of the orphan
surfaces only). The first prefix that measures `FAIL` blames its last head:
`land-failed`, its comment naming the surface, viewports, red lines and the
heads merged before it ("in combination with #…"); those earlier heads are
cleared of the surface (they land if the rest of their scope passed, the
surface in their receipt), the heads after it stay `ui-owed` for the next
batch. A `FAIL` on the base alone is the base's; an `UNWALKED` / `INFRA`
prefix row settles nothing; an orphan green on every prefix, the full set
included, stays UNPROVEN, reported non-reproducible. It needs the local Convex deployment and
the lane slot (ADR 0156). Trigger (issue #9264): the `ui-batch` workflow every
30 min and on dispatch — a GitHub-hosted probe counts the owed PRs (the probe
itself ~1.4 s, its hosted job ≈ 30 s, the `lane` runner untouched), and only
when one is owed does the collector run on the `lane` runner, serialised with
the other lane jobs by the runner label; one batch costs one SCOPED walk, at
most the full walk's ~15 min (not separately measured: the first scheduled
runs' job time is the measurement). A held PR is not re-walked on the same
facts: the head's own hold (not open, FULL / undecided scope) waits for a new
push, any other (a sibling conflict, a fetch error, UNPROVEN) for a new base; an infra exit (3, 4, 77) touches no PR and exits
0 as INFRA. By hand: `bun run check:ui:batch [PR#…]`.

### Guard tier is measured cost, not phase — cheap guards ride the lane (issue #4963)

**A guard whose measured cost is ≤ 10 s on the heavy tier belongs in the lane;
health-only is for guards that cost more.** A new guard states its measured
cost in its PR.

The rule it replaced — "a new guard goes on `health`, never on a PR-phase
gate" (issue #4490) — protected PRs from COST. Applied to guards that cost
nothing, it only moved their failure to the most expensive place. Measured
from `.claude/telemetry/health/detach.log` over the 14 days to 2026-10-02:

| Guard                | Cost in health (median) | RED tips caused |
| -------------------- | ----------------------- | --------------- |
| `check:test-hygiene` | 2–3 s                   | 16              |
| `check:gaps`         | <1 s                    | 3               |
| `check:targets`      | ~1 s                    | 0               |

19 of 40 RED tips were violations a 3-second check would have refused at
`land`. Post-merge each became a standing RED, a stopped queue, a `/health-fix`
session and a full health run per further landing.

`check:lane` now runs the three as `CHEAP_GUARDS` (`scripts/check-lane.ts`),
each **admitted** by a changed path that is one of its inputs (ADR 0104 — whole
or not at all, never a slice): `check:test-hygiene` by a test file,
`__tests__/` support, `convex/**` / `data/**` (the card registry) or
`scripts/lib/**` (classifier and allow-list); `check:gaps` / `check:targets` by
`data/**`, `convex/**` (registry, `convex/oracle/**`, the Bot sources
`botHash` keys the verdict merge on), `scripts/lib/**` or `scripts/oracle-*.ts`.
Wide on purpose — each costs seconds, and a missed input is a violation that
slips back to health. In practice every `engine`/`cards` landing admits all
three; a `skin` one admits only `check:test-hygiene`, and only with a test file. The `full` lane runs all three after `check:pr`
unconditionally — the fallback cannot say what moved. `check:derived-in-diff`
(ADR 0157, issue #6248) is a `diffOnly` row beside them: admitted by the
lockfile or a `data/catalogue/*` path, ~0.3 s, it reds a PR diff that still
carries a header hash or a catalogue file the base writes after the merge —
no health step, the base tip has no diff. They run after
`check:oracle`, so lockfile drift is the error seen first. They stay in
`HEALTH_SCRIPTS`: health is the full gate.

A fourth row, `blade-index` (issue #5940), is a vitest file, not a script: the
blade card index drift test (`blade-card-index-drift.bot.test.ts`), a
`bot-node` file no scoped lane related before issue #6943 (ADR 0154 §3; the
cost admission of §13 leaves it to this row). It is admitted by
`convex/gre/ai/blade/**`, `data/blade-card-index.json`,
`data/blade-reproducers.json`, its builder `scripts/lib/blade-card-index.ts`
or the test itself, and runs with its own command
(`bunx vitest run --project bot-node <file>`). Health covers it through
`test:bot`. Its red is what `pr-fixup`'s `blade-index` row regenerates
(`docs/guides/github-pipeline.md` § pr-fixup). Without it, PR #5868 landed a
blade entry with a stale index and the base went RED.

A row of the same shape, `blade-noise-notes` (issue #8459), refuses a `must`
blade entry whose note admits it is green by noise unless a baseline row names
the issue fixing it. It reads the registry and runs no search: 6.7 s to 9.9 s wall
(`convex/gre/ai/blade/__tests__/noiseNotes.bot.test.ts`, 2026-11-06), admitted by
`convex/gre/ai/blade/**`. It is no substitute for the robustness audit, which
finds the entries no note admits.

A fifth, `search-cost` (issue #6545), is the same shape: the ISMCTS
cost-counter pin (`searchCost.bot.test.ts`), exact clone / SBA-sweep /
layer-7-walk counts that any change to what a search iteration runs moves.
Admitted by `convex/{gre,cards,oracle}/**` and `convex/debugScenarioSpec.ts`
(the scenario builder's spec types, which lay out the blade positions) — wide
on purpose — with its own
`bunx vitest run --project bot-node <file>` command; health covers it
through `test:bot`. Without it, PR #6509 changed the rollout's land play,
left the pins stale, and the base went RED.

The Weight Fit has no guard in the lane or in the suite (ADR 0191 §3, issue
#12431): `eval-weights-fit` and the locked-corpus test blocks are gone, so
`bun run test:bot` needs no Verdict Store credential. `bot:refit` is the only
reader of the private pack and fails loudly when it is unreadable.

One row is a vitest file in `node-engine`, `bundle-budget` (issue #10048): the
`card-set-` bundle budget's model test (`scripts/__tests__/bundle-budget.test.ts`).
`check:bundle` measures the Set chunks and is health-only by cost; the budget
it applies scales with the hand-written card count and is sound only within a
re-anchor horizon on each side of its anchor (`scripts/lib/bundle-budget.ts`).
The test counts the cards through `fs`, so no `cards` diff ran it, and 259
retirements turned base tip `7700f6300f9d` RED. It is admitted by
`convex/cards/sets/**` and `data/card-index.json`; a landing that carries the
corpus outside a horizon is refused, and the fix is a re-anchor in the same
PR: `bun run check:bundle` prints the sum. Health covers it through
`test:app`. 1.9 s (4.1 s wall) warm, 6.4 s (10.2 s wall) on a fresh worktree's
cold transform cache, load ~5 on the MacBook (2026-11-16).

Added lane cost, measured with the guard cache off at load 141 (2026-10-02):
`check:gaps` 1.0 s, `check:targets` 2.0 s, `check:test-hygiene` 5.0 s — at
most 8 s on a landing that admits all three, nothing on one that admits none.
`blade-index`: 1.9 s at load ~2, 4.5–9.2 s wall at load 33–35 (2026-10-18).
`search-cost`: 4.4 s wall at load ~6–8 on the MacBook (2026-10-23; 12.7 s on a
fresh worktree's cold transform cache at load ~17), ~22 s wall warm on the
Huawei — over the budget there by the owner's explicit exception (ADR 0154
§12).

**Repo-wide scan guards** (issue #7012): a `*.guard.test.ts(x)` file is a
census that reads its corpus through `fs` — `no-bare-100vh.guard.test.ts`
greps `src/**` and `index.html` — so no import edge reaches it and the scoped
`vitest(related)` run never selects it. PR #6973 landed a bare `100vh` past
it; health found the RED 34 minutes later. Each such file now declares, in two
header lines the planner reads as text (`scripts/lib/scan-guards.ts`):

```ts
// lane-scans: src/** index.html
// lane-cost: 7 s (how it was measured)
```

A `skin` or `engine` diff with a path matching one glob (or the guard file
itself) admits the guard whole into ONE `guards(diff)` step
(`bunx vitest run` over the node and `dom` projects), and the plan names each
with its seconds (`guards:` line in `--plan`, `guards` in the JSON); a
guard the import graph also reaches is dropped from `vitest(related)` so it
runs once. Nothing matched → a `guards(diff)` skip line. The files are
discovered by name (`git ls-files '*.guard.test.ts*'`), never a hand-kept
list; an undeclared one refuses the plan. A declared cost over
`LANE_COST_BUDGET_S` stays health's and must hold a `HEALTH_ONLY_GUARDS` row
keyed by its path, or the plan refuses. The `full` lane needs no entry:
`check:guards:app` runs the node and `dom` projects whole. Cost of today's
three (`no-bare-100vh`, `modal-scrim`, `shell-height-claims`): 4.9 s wall
together, warm, at load ~26 (2026-10-26).

**The census** (`check-lane.test.ts`): every `check:*` package script is either
reached by some lane's plan (directly or through the scripts it composes) or
listed in `HEALTH_ONLY_GUARDS` (`scripts/lib/health-step.ts`) with a measured
cost over `LANE_COST_BUDGET_S`. The list started as `check:ui` alone (its
`--all` walk: 14m39s green, 45m37s red), which issue #6143 moved to a fourth
place, `PR_RECEIPT_GUARDS`: a PR runs it by hand and pastes the receipt `land`
re-derives, and no health or `release` run composes it. Issue #8895 adds `draft:audit`
(the Draft Table Audit, 9 s + 5 s for its two scopes, 14 s measured 2026-11-10: the pair is over the 10 s
ceiling) to the same place: a diff touching the Bot Drafter, Auto-Build, the Card Profile
layers or seeds, the Archetype Catalogue or the Capability registry
(`owesDraftAuditReceipt`, `scripts/lib/draft-audit-receipt.ts`) pastes one
`draft:audit: <scope> seeds 1..8 floors: PASS sha256:<hex>` line per scope; `pr:checks
draft-audit` re-derives it and refuses a missing, mismatched or Floor-broken one.
Any other diff owes nothing. ADR 0154 §3 adds the bot fast lane
(`test:bot`) and `check:bundle` with their costs (issue #5464; ADR 0154 named
`check:convex-bundle` too, but at 2–4 s it rides the lane), and
moves `check:convex-heap` (9–17 min per health run) out of `HEALTH_SCRIPTS`
altogether, to a by-hand `maintenance` script (issue #5458). Issue #5618 adds
`check:game-download` (a production build, then a Solo and a Bot game in
Chromium), a browser step (`isBrowserStep`, `check:ui`'s exit contract) after
the offline gates — so it runs on `release` (`health-main --release`), never in
batch health. Issue #12426 folds it into `smoke:browser`, the browser smoke of
ADR 0191 §2: the same two games, plus one move and the Bot's answer, every step
timed. A guard in no place reds the census.

### No pre-PR gate — `land` pays the lane once (ADR 0136 §1–2)

Issue #3286 gave `check:lane` a preflight that refused a tree behind the base
tip or a RED base, so a hand-run PRE-PR lane gate was not paid twice (`land`
was exempt through `TOLARIA_LAND_GATE=1`). Both are retired, with the pre-PR
gate they protected: at 2.5 PR/h the base moved during that gate, so it
certified a tree that never landed, and `land` paid the lane again on the
rebased tip — 2 `check:lane` + 1.35 `land` per issue, ≈ 17 min of gate
(ADR 0136 § Context).

The lane is now paid once, in `land`'s locked command, after the rebase and
the artefact regeneration. It is skipped when the rebased tip and the base
tip both equal a pair recorded green: `gate-run.sh` writes `head`, `base`
(`origin/<base>` at start), `command` and — on a zero exit — `green` into
each run dir, and `land` writes the same record after its own green lane.
Only a record whose command is exactly `check:lane` counts; the receipt says
`lane: ran` or `lane: skipped (gated <sha> against <base>)`. A hand-run
`check:lane` gates whatever HEAD is, stale or not.

### The PR body is checked before the PR exists (issue #10394)

What a PR body owes — a `proof-receipt` block or `proof: none owed (<why>)`
on a code lane, the `Docs:` line, the `Convex I/O:` line on a diff that
reaches Convex data (ADR 0188), the `## Preset scenario` block, the
`check:ui` line, the `pr-checks` body refusals — used to be prose in
`/next-ticket` §5, and `land:ready` refused a miss only after its pre-queue
steps. PR #10392 lost a full `land:ready` run to the `proof: none owed`
form, which no prose named. `bun run pr:body-check --body-file <path>`
(`scripts/pr-body-check.ts`) asks the body the same questions from the same
code (`proofReceiptRefusal`, `runPrCheck`, `safeSkinReceiptInvalid`, the lane
as `land:ready` plans it) in 2–3 s and names every missing line at once;
`deny-guard.sh` § 9 runs it on `gh pr create` / `gh pr edit --body-file` and
denies a body it cannot read (inline, stdin, `$VAR` path). An owed `check:ui`
walk passes with a note: it is batched after the PR (`ui-owed`). Exit 2 =
refuse, any other exit fails open; owner hatch
`TOLARIA_ALLOW_UNCHECKED_PR_BODY=1`.

### `land`'s preflight — the deterministic failures, before the queue (issue #4967)

**Retired by ADR 0154 §5 (issue #5457).** Every recent `land` log printed
`preflight skipped (the heavy mutex is free …)`; its 15-minute timeout and
its admission wait were dead weight on the one path a session waits for, and
the lane under the mutex is the one gate. The same ticket moves `land`'s
GitHub-bound post-merge steps — `gaps:sync`, grammar residue, release claim,
umbrella detach — to an hourly `housekeeping` cron, so a GitHub 502 costs the
cron a retry and never the session. What follows is the record of what the
preflight did and measured while it existed.

Before `land` registers as a waiter on the mutex it runs
`check:lane --preflight` on the PR's **un-rebased** head, at the light tier,
after machine admission (issue #4966 — the light tier does not ask on its
own; beside a running heavy gate that gate's load is not waited on, issue
#4988). The plan is `preflightPlan`: the
lane's own plan filtered to its static half — `format(diff)`, `lint(diff)`, the lane's type-check, `check:index`,
`check:stubs`, `check:oracle`, `cr:lint`, the cheap census guards — plus the
`node-tooling` vitest project when the diff touches `scripts/**` or
`.claude/**`. `full` spells the same static half out (its lane is `check:pr`,
opaque); `docs` runs its lane whole. A red preflight exits before queuing,
with the lane's own output shape. It proves nothing about the rebased tip and
skips nothing: the lane inside the mutex is unchanged. `--no-preflight` is for
the retry after a merge-only failure.

**The preflight does not cost the land its place** (issue #4988). The waiter
entry is written only once the preflight has passed, so `land` hands its gate
the time it was ISSUED (`TOLARIA_GATE_WAITER_SINCE`, clamped to the past by
`waiterSince`) and the entry's `since` is that: among queued lands it orders
by issue time, whichever registered first. What it does not do is reserve the
mutex — a land is in nobody's view while its preflight runs (115 s on PR
#4986; 106–235 s below), and a mutex released in that window goes to the head
of whoever IS queued. Before, that window was the preflight plus up to 900 s
of waiting beside the holder. Holding the place for it would mean a head that
cannot take a free mutex, and every waiter idle behind it.

**Replay** of the non-green `land` runs in `~/.cache/tolaria/gate-runs`, 14
days to 2026-10-02 (445 runs, 185 PRs, 73 not green): **20 caught for
certain** (`cr:lint` 10, type-check 7, lint 2, oracle drift 1), **7 more if
they red on the head** (`node-tooling`, every one on a `scripts/**` or
`.claude/**` diff), and 46 the preflight does not reach — 22 vitest failures in
`node-engine` / bot projects (minutes each, left in the mutex), 14 rebase
conflicts, 3 tree-moved refusals, 1 `check:convex-bundle`, 6 refusals,
merge-only failures and killed runs.

**Cost**, measured on this change's own `engine` + `scripts/**` diff at load
9–23 on 8 cores: 235 s cold (`tsc` 92 s, `node-tooling` 128 s) and 106 s warm
(`node-tooling` 100 s, the rest 7 s, guard caches hit). Zero mutex time. A
diff without `scripts/**` or `.claude/**` pays the static half alone — ~107 s
cold, seconds warm. `bundle` and every vitest project but `node-tooling` stay
in the mutex only. A failed `git fetch` or a run past 15 min reaches no verdict
and is skipped as INFRA — the lane still runs.

**No preflight on a free mutex with an empty queue** (issue #4992). The
preflight keeps a deterministic failure out of a queue and out of a mutex;
with **no live heavy holder and no live waiter** there is neither, and the
lane runs the same checks again on the rebased tip anyway. So `land`, in
full mode, reads the lock root once when issued (`heavyQueueIdle`) and, when
both are empty, prints `land: preflight skipped (the heavy mutex is free and
nobody is queued …)` and goes straight to the gate. "Live" is the gate's own
reading, under its own threshold overrides: a dead holder, one silent past
`TOLARIA_GATE_STALE_MS` or stalled past the short reclaim holds nothing; a
holder still waiting for the machine under its hold is live, and so is a
lock younger than the ownerless grace that has no owner stamp yet (a gate
mid-acquire); a waiter entry is one only while `waiterLive` says so. The read prunes and writes nothing —
pruning is the queue members' business. The decision is not revisited: a
holder or waiter that appears after it finds the land queued as
`--no-preflight` would queue it. **The accepted cost**: a lane that reds on
what the preflight would have caught holds the mutex for that run, and a land
issued DURING it waits behind a failed run — nobody was waiting when it
started.

**Measured** over every `land` run with a preflight on record
(`~/.cache/tolaria/gate-runs`, 2026-10-02, 12 runs, 10 PRs). The logs carry
no queue state at issue time, so it is inferred: a land counts as issued on a
free mutex when its gate took the lock with no `waiting` line, or when the
holder it then waited on had acquired after the land was issued. **4 of 12**,
each the seconds its preflight would not have run: PR #4987 180.4 s, PR
#4991's first attempt 131.5 s, PR #4996 221.6 s, PR #4995's retry 159.9 s
(its holder had held 21 s at the end of a 165 s preflight) — 694 s in all.
7 were issued beside a holder or behind a waiter (PR #4986, #4990, #4991's
retry, #4993, #4994 twice, #4997) and 1 is unknown (PR #4995's first attempt,
refused by a tree-moved preflight). From this change on the skip line makes
the count exact: `grep -l 'preflight skipped (the heavy mutex is free'`.

## The base branch, the batch, and `release` — where the full gate went (ADR 0116, re-cadenced by ADR 0136 §6)

Under ADR 0110 every landing detached `health:main` after the merge: the full
offline gate, ~13 min with 7 workers, queued on the same machine mutex as the
lane gate. Measured over the 14 days to 2026-09-07: 16.4 landings a day,
~213 min of mutex on health alone, 122 health runs of which 23 were RED and
at least 10 of those were pure timeouts (`Test timed out in 5000ms` on
tree-scanning or subprocess-spawning tests at load 21 on 8 cores — GREEN on
the same sha at load 3). The gate's own contention manufactured ~1.4 false
REDs a day, each one a rerun plus a fix-forward session plus every landing
queued behind it.

So the full gate moved. `tolaria.config.json` names a **base** branch
(`staging`) and a **release** branch (`main`):

| Step              | Runs                                                                  | Where (ADR 0160)  | Cost                    |
| ----------------- | --------------------------------------------------------------------- | ----------------- | ----------------------- |
| merge queue       | rebase onto `origin/<base>` in a draft → scoped `check:lane` → merge  | the `lane` runner | ≤ 3 min budget          |
| batch health      | `health` on the CURRENT `origin/<base>` tip, per batch (`health.yml`) | the `lane` runner | ~13 min                 |
| `bun run release` | `health` + `smoke:browser` on the `origin/<base>` tip → fast-fwd      | the `lane` runner | ~13 min + 2.5 min, once |
| `bun run health`  | the same full gate, by hand, on the base tip                          | either machine    | ~13 min                 |

A PR whose base is not the base branch is refused (the API merge lands
wherever the PR points). `release` moves the release branch only on a record
about exactly the tip it gated, by plain-refspec push: GREEN, or INFRA at a
browser step, with a warning (issue #8760). A RED blocks the release, not
development.

### The batch cadence (ADR 0136 §6)

Moving the full gate to `release` fixed the mutex cost and created a second
problem the same measurement shows: between releases — 1–2 days observed — a
red base tip stands, and every worktree born in that window branches from it,
so each of those sessions debugs a failure that is not theirs. Bisecting at
release time (⌈log₂ N⌉ health runs for N landings) pays for the diagnosis, not
for the exposure.

So the full gate keeps its home at `release` and gains a CADENCE between
releases: `land` appended the merged tip to a landings ledger and detached a
pure decision (fire on the Nth landing since the last GREEN, or an age after
the first un-healthed one; dedup by sha; gate the tip current at its start; the
counter not reset on RED, so the fix-forward was gated at once).

**Replaced by a schedule (ADR 0156 §4, issue #5655).** The ledger
(`cadence.json`), the cadence script and its pure module,
`LANDINGS_PER_BATCH` / `MAX_BATCH_AGE_MS`, the health runner and the stale-verdict fallback were
deleted. The batch gate is `.github/workflows/health.yml` (`bun run health
--scheduled --retry-infra`), and `land` records no landing and detaches
nothing. The measurements below are the record of why the thresholds were
what they were.

Amortised: ~10 min of full gate per 10 landings, against the ~17 min per landing
ADR 0136 measured before it, and an exposure window of ≤ 10 landings or 4 h
instead of ≤ 2 days.

**Retuned 5 → 10 landings, 2 h → 4 h (issue #5235).** Two machines drain the queue
in parallel (3 sessions each), roughly doubling the landing rate; at 5 / 2 h the
batch gate would fire about twice as often and each run holds a machine's heavy
mutex ~10 min. Doubling both thresholds keeps the runs per hour near the
single-machine figure, at the price of a wider exposure window
(≤ 10 landings or 4 h). `FIRE_DEDUP_MS` and `MAX_PENDING_MS` are unchanged.

**Retuned 10 → 20 landings, 4 h → 8 h, and moved off the MacBook (ADR 0154,
issue #5458).** Measured over the 14 days to 2026-10-11 (`health_detach`,
`detach.log`): health held the mutex 17–32 min per run and 1–4 h per day —
252 min on 2026-10-04 — fired mostly by AGE, for batches of 1–4 landings;
`check:convex-heap` alone was 9–17 min of each run. At the target of 10
landings/h, 20 / 8 h is one full suite per ~2 h; and the run no longer holds
the MacBook's mutex at all under topology B': the Huawei's systemd timer
polled `origin/<base>`, applied the same pure cadence plan
and ran health against its own self-hosted Convex
deployment (issues #5467, #5468). The bot refresh steps (`bot:reach`,
`seed:bot-findings`, `gaps:sync`) leave health for a nightly cron and the
robustness audit runs weekly, on the same machine (held-out pick agreement
is run by hand after `verdicts:promote` or `verdicts:exam`, issue #8698). A failed
vitest project is re-run once before RED (issue #5461): 11 % of health reds
were flaky.

**Moved to Actions (ADR 0156, ADR 0159; issues #5645, #5655, #6990).** The
Huawei's timer and its age threshold are gone: `health-early` dispatches
`health.yml`'s `gate` at the 20th landing since the newest verdict
(`health:batch-due`), with a 2-hourly cron and the heartbeat as the fallback, on
the MacBook's one `lane` runner (ADR 0160).

**What a health run is, after the diet (issue #5458).** Only the steps that
prove the tree. Step costs are the MacBook's `detach.log` over the same 14
days (green runs, range):

| Step                      | Measured                        | Where now                                                       |
| ------------------------- | ------------------------------- | --------------------------------------------------------------- |
| `worktree:init`           | 1–2 s                           | health, offline                                                 |
| `check:all`               | 1 m 40 s – 2 m 08 s             | health, offline                                                 |
| `check:gaps`              | < 1 s                           | health, offline (and the lane)                                  |
| `check:targets`           | ~1 s                            | health, offline (and the lane)                                  |
| `check:test-hygiene`      | 2–3 s                           | health, offline (and the lane)                                  |
| `test`                    | 6 m 19 s – 18 m 47 s            | health, offline                                                 |
| `smoke:browser`           | 149 s at load ~29               | `release` only (`--release`, issue #6143)                       |
| `check:ui --all`          | 14 m 39 s green                 | by hand only — no automated run (issue #6143)                   |
| `check:convex-heap`       | 4 m 45 s – 17 m 45 s            | `bun run maintenance`, by hand — never gated                    |
| `bot:reach`               | 3 m 10 s – 4 m 40 s             | `bun run health:nightly`, when the Bot moved                    |
| `seed:bot-findings`       | ~1 s                            | `bun run health:nightly`, after `bot:reach`                     |
| `gaps:sync`               | 1 m 27 s – 3 m 57 s             | `bun run health:nightly`, primary at the tip                    |
| `derive:sync`             | 4.6 s (+ push); `--fresh` 0.8 s | `bun run housekeeping`, every run; `post-merge sync` (ADR 0157) |
| robustness audit          | 13 m 30 s – 18 m 51 s           | `bun run health:nightly`, weekly (Sunday night)                 |
| `verdicts:pick-agreement` | ≈ 400 s                         | by hand, after `verdicts:promote` / `verdicts:exam` (#8698)     |

The offline phase is ~10–15 min. `check:convex-heap` is the first member of a
third guard tier, `MAINTENANCE_SCRIPTS` (`scripts/lib/health-step.ts`): a
diagnostic report no gate waits for — a capacity analysis at 35k cards is a
planning input, not a broken tip. `check-lane.test.ts`'s census places every
`check:*` script in a lane, in `HEALTH_ONLY_GUARDS` (by measured cost),
there, or in `PR_RECEIPT_GUARDS` (`check:ui`, by hand, issue #6143). `health:nightly` refreshes the Bot Findings only when `origin/<base>`
moved the Bot's globs since its last refresh (`nightly.json` beside
`last.json`), and runs the audits on the weekly night — or on any night once
the last audit is over eight days old — on the tip the last GREEN or RED
verdict is about. Neither can red a tip. Both are jobs of `post-merge.yml` on
any `lane` runner, their state shared through `refs/tolaria/state` (issue
#5873); topology B' makes the Huawei the usual taker, never a dependency
(issues #5467, #5468, #5873).

**The verdict is shared state (issue #5462).** A health verdict on one machine
was a local file (`last.json`, a `RED` marker), so
the other machine's `queue:plan` kept picking from a tip it could not know was
red. The verdict (GREEN / RED / infra, sha, step, machine, log pointer) now
goes through a store — a GitHub commit
status on the gated sha (`context=health`; the advisory Linux walk's
`context=ui-walk`, its `ui-walk.gating` flag and `bun run ui:calibrate` went
with the automated walk, issue #6143). `queue:plan`, `base-health`
and `health:fix` read through the store on both machines.
Last writer per sha wins; `infra` never
overwrites `RED`; `release` on the MacBook re-proves the exact tip and is the
final authority (ADR 0116 unchanged). RED on tip T blocks NEW picks on both
machines and holds every non-repair PR in the queue (issue #4964); a second RED
on the same lineage goes to the RED ladder's revert. (The stale-verdict fallback, a local health run when the
Huawei's runner went silent, was deleted with the runner, issue #5655.)

**Health judges the tree, not the replay (ADR 0159, issue #6990).** Before
any gate, a batch run asks `derive:sync --settled` two questions and treats
them differently. The derived files (the lockfile header's compiler, registry
and pool hashes, `data/catalogue/*`) against what the tree generates: stale
is `pending` for one housekeeping period and RED at step `derive:sync` past
it (ADR 0157) — the tree disagrees with itself. The Bot-play state (a
`ready` row with no verdict for the definition the tip compiles, the
header's Bot hash not the tree's): LATE, never stale — `--settled` exits 0
with a `derived state is late — stale since <t>: <why>` line that rides onto
the GREEN record (`last.json`'s `derivedLate`, `health-main: derived: …`),
and past the same grace it files an `area:workflow` issue once (by title,
naming the Bot-hash commit range and the latest `post-merge` runs). On
2026-10-25 the old `pending`/RED on a stale Bot hash held the queue three
hours behind a 75-min replay whose push timed out twice. The replay now runs
on the fast host (`post-merge.yml#bot-replay`, `HOST_PINNED_JOBS`), its push
retries a transient refusal with backoff (`PUSH_RETRY_BACKOFF_MS`), a sweep
whose push still fails is the run's `bot-replay-lockfile` artifact, and
`health-early`'s `classify` dispatches the batch gate when 20 landings
separate the tip from the newest verdict (`health:batch-due`) — the cron is
the fallback.

The store is ONLY the commit status `context=health` (issue #5655 deleted the
local-file backend, the `health.verdictStore` key, the verdict-store env override and
the local `RED` / `AMBER` marker files; `last.json` stays as `health-main`'s own
run record): success / failure / error / pending for
GREEN / RED / infra / AMBER; description `STATUS · step · machine` plus the
failing test files while they fit 140 characters; target URL the log when it
is one). `scripts/lib/health-verdict-store.ts` is the only reader. `bun run
health:status --json` prints the lineage as one line. **AMBER**: `pr-check`'s `repair-proof` refuses a PR closing the
`/health-fix` issue whose failing tests all stay red; on its merge,
`health-early`'s `amber` job runs the failing test files the RED verdict names
on the merged tip (`repairAmberDecision`, issue #7990, ADR 0156 Amendment VIII).
All green turns the lineage AMBER at that tip, and picks and non-repair landings
resume without waiting for the confirming health run. The next GREEN clears
it; a RED on an AMBER lineage is the SECOND RED, which the
[RED ladder](../guides/github-pipeline.md#g-red-ladder) reverts. A RED verdict that names no test file, or one naming a corpus test the
hosted job cannot judge, earns no AMBER: the RED stands until health.

**Branch names are not literals.** `scripts/lib/branches.ts` is the one
reader; `deny-guard.sh` reads the same JSON with `jq`;
`scripts/__tests__/branches.test.ts` reds on `origin/<name>` written anywhere
else under `scripts/` or `.claude/hooks/`. Worktrees come from
`bun run wt:new <N>`, which branches from `origin/<base>` — the primary
checkout keeps the release branch checked out, so branching from its HEAD
would start every issue a release behind.

## Why `check:all` verifies formatting instead of repairing it

`format:check`, not `format`. #1807: a gate that repairs what it checks can
never fail. On drift, run `bun run format` and re-run.

## The guard cache — a pure guard does not re-prove an unchanged input set (issue #3646)

Four drift guards are pure functions of files in the tree: `check:index`,
`check:stubs`, `check:oracle` and `cr:lint`. All four run inside every `check:pr`
(`check:oracle` is not in any lane plan; `cr:lint` is in both, `check:index` /
`check:stubs` in `engine`), and each was re-proving a tree it had already
proved an hour earlier. So each one now **declares its inputs** as globs
(`GuardInputs`, `scripts/lib/guard-cache.ts`) and, before doing any work,
hashes them and prints one line:

```
✓ cr:lint: cached PASS (3f9c0a1b2c4d) — inputs unchanged since a green run
▶ cr:lint: ran (3f9c0a1b2c4d) — no green record for these inputs
```

- **The hash** is the git index blob sha of every tracked input plus the
  content of every input the index cannot vouch for (modified, deleted,
  untracked-not-ignored), plus any gitignored file a guard consults
  (`check:oracle`'s corpus cache) and any non-file key (`check:oracle`'s
  merge-base with the base branch). `guard-cache.ts` itself is an input of
  every guard. Hashing through the index measured 70–190ms; re-reading the
  ~5,000 files `cr:lint` scans measured 350–500ms.
- **Only a green exit is recorded.** A red, a miss or an unhashable tree (no
  git) runs the guard. Records are one file per green hash under the gitignored
  `.claude/telemetry/guard-cache/<guard>/`, 64 kept per guard.
- **The declaration is the risk.** An input a guard reads but does not declare
  is a stale PASS that nobody sees, so declarations are deliberately wide
  (`convex/**`, `data/**`, `scripts/lib/**` for anything that loads the card
  registry). A new input to one of these guards — a new data file, a new
  imported module outside the globs — owes its glob in the same change.
- **The bypass.** `TOLARIA_GUARD_CACHE=off` reads no record (it still records a
  green run). `health-main.ts` sets it through `healthGateEnv`, so
  `bun run release` and `bun run health` prove every guard from scratch on the
  tip they gate; the lane gates are what the cache speeds up. Set it by hand to
  force a run.

`format` and `format:check` pass prettier's own `--cache --cache-strategy
content`, which keys each file by content and prettier's resolved options. The
cache lives in `node_modules/.cache/prettier/`, so it is per worktree: a fresh
worktree pays the first run cold. Measured on this machine (2026-09-15):
`format:check` 76.9s cold (load 23.8) → 14.9s warm (load 25.9). The four
guards measured 0.19s (`check:index`), 0.20s (`check:stubs`), 0.51s
(`check:oracle`) and 2.86s (`cr:lint`) uncached at load 68.7 — the prettier
cache is the larger saving, and it lands only where the whole-tree
`format:check` runs (`check:pr`, `check:all`, `check:docs`); the lanes'
diff-scoped `format(diff)` was already small.

`lint` is Oxlint over the whole tree (issue #12423, ADR 0191 §7): it keeps no
cache because it needs none. tsc's `node_modules/.tmp/*.tsbuildinfo` does NOT
stay cold per worktree: `bun run worktree:init` seeds it from the primary
checkout (issue #3776, ADR 0136 §9, `scripts/lib/worktree-seed.ts`). It
validates by content, so a stale seed is safe — tsc stores paths relative to
the buildinfo file and re-checks only the files whose hash moved. Measured
2026-09-17 in a fresh worktree on TypeScript 5.9: `tsc -b --noEmit` 113.8s cold
(load 12.3) → 66.0s seeded with a week-old primary file (load 15.7) → 0.2s
warm. Type-checking now runs on TypeScript 7 through `bun run tsc` — never a
bare `bunx tsc`, which resolves to the TypeScript 6 binary that
`@typescript/typescript6` (the compiler API the AST-walking scripts and tests
import) hoists into `node_modules/.bin`. Prettier's cache was tried the same way and gained
nothing (46.8s seeded vs 46.4s cold), so it is not seeded.

## Why the suites are three separate invocations

`bun run test` = `test:app` (everything not `*.bot.test.ts`, ~580 files) →
`test:bot` (ISMCTS/eval/driver/self-play) → `test:blade` (must tier, own
config, sharded over four spec files `blade.shard-N.spec.ts`, issue #4482: 334 s
serial in one file → 127 s on 4 workers, both at load ≈ 15, 2026-09-24, same 164
tests green; the old "~42 s" was stale). The blade config reads
`TOLARIA_VITEST_WORKERS`, so the RAM cap holds. `test:bot` is a separate
invocation so heavy episodes get an uncontended run. Blade's stretch tier stays report-only and manual
(`bun run test:blade:stretch`).

### Timeouts are hang guards; perf assertions live in the `perf` project

Two separate lessons from the same failure, both issue #3123.

**Per-test timeouts are hang guards, not measurements.** Vitest's 5s default is
sized for a solo machine. This one is not: health runs measured a load average
of 21 on 8 cores, and at that contention the default reds CORRECT code — it did
so in at least 10 of 23 RED health runs. The `node` and `dom` projects therefore
carry `testTimeout: 30_000`, which is far beyond anything a unit test here
legitimately takes and still tight enough to catch a genuine hang. (`bot-node` /
`bot-dom` already had 60s, for the same reason. A blade entry has no timeout at
all, issue #6567: its search is synchronous, so vitest cannot interrupt it and
only fails the finished verdict afterwards. Its project's 120s is the budget of
the headroom advisory.)

**A wall-clock assertion is a measurement of the machine**, so it may not run in
a gate at all. `*.perf.test.ts` is its own vitest project, `perf`, excluded from
all four general projects and run only by `bun run test:perf` — on demand, solo,
when someone actually wants the number. `bun run test` is unchanged
(`test:app` → `test:bot` → `test:blade`); `test:perf` is a fourth suite no gate
invokes. `scripts/__tests__/perf-test-boundary.test.ts` enforces both halves: it
reds when a gated test asserts on a clock delta, and it reds when the config
stops excluding the suffix — a config edit cannot silently fold perf tests back
into the gate while the first half passes vacuously. Its allowlist is for the
one legitimate shape: elapsed time as the only observable separating two
BEHAVIOURS, with an order-of-magnitude margin (a stop-file aborting a 30s
backoff in under 10s says nothing about how fast the machine is).

### The heavy tier's worker count is RAM-bound, not CPU-bound

`ncpu - 1` is a CPU answer to a memory question. Measured 2026-09-07 on this
machine (16 GB, 8 cores, ~11 GB baseline from editor + browser + agent
sessions): 7 vitest workers at ~0.9 GB resident each, plus `tsc -b` at ~2 GB,
is ~8 GB of demand on top of that baseline — **5.5 GB of swap and 1.2M
pageouts**. Paging, not scheduling, was the wall: workers stall on faults, tests
blow their ceilings, and the run reds on correct code.

So `scripts/gate.ts` computes
`HEAVY_WORKERS = max(2, min(ncpu - 1, HEAVY_WORKERS_CAP))` with the cap
defaulting to **4**. At 4 workers the same suites peak around 5 GB with no swap
and `test:app` wall time rises only ~25% — a cheap price for a result that is
not a coin flip. `TOLARIA_HEAVY_WORKERS_CAP=7` raises it on a machine with the
RAM to spend.

## Why there was no CI

**Superseded by ADR 0156**: with a public repository and a required status, jobs
now run on the owner's self-hosted runners (`docs/guides/github-pipeline.md`), and
a ruleset guards the base. What follows is the 2026-08 reasoning, which still
holds the one lesson: a workflow without branch protection gates nothing.

The three GitHub Actions workflows (`lint`, `test`, `blade`) were deleted
2026-08-08 (#2407). The plan's Actions minutes ran out, and with no branch
protection on this repo (`/branches/main/protection` → 403, needs Pro) they
gated nothing — every job duplicated a command the local gate already runs.

Consequences then: nothing could be left to CI, and the merge-train always took
Lane B (local full gate on the rebased tree).
**Re-adding a workflow only makes sense together with branch protection** —
otherwise it is a report nobody blocks on.

## `check:ui` — the headless browser lane, and why it stands outside `check:all`

`bun run check:ui` (issue #2580, base slice #2512) is the only check in this
repo that looks at pixels. It starts its own Vite on `127.0.0.1`, signs in
as the run's own throwaway account, walks the runbook surfaces at the five ADR
0101 viewports, runs the occlusion probe plus axe-core, and holds ten Floors
at zero (`scripts/ui-gate/floors.ts`, ADR 0132).

**A PR owes a walk only when its diff can move a layout (ADR 0154 §7, issue
#5459).** Measured over the 14 days to 2026-10-11: a scoped per-PR walk cost
6.8 min and came back red 57 % of the time, mostly for a button or a label
that no viewport could reflow. So the scope module gains an OWED predicate
beside the scoper: a `src/**` diff owes a walk only if it touches a
stylesheet, a layout, an overlay/portal, a z-index or a scroll-container file
(a tested list, one fixture per glob and one negative in `ui-scope.test.ts`);
otherwise the PR body says `no walk owed` and `land` accepts that line on the
same terms as a receipt. What an OWED walk covers is ADR 0131's scoper,
unchanged; `check:ui --all` is run by hand only, on neither machine by any
automated run (issue #6143).

**An undecided scope walks nothing by default (issue #6144).** The scoper's
fail-closed FULL conflated certainty (a global input) with doubt (a path it
cannot place). Doubt is now `undecided`, with reasons; `check:ui` on `undecided`
or on a certain `full` scope prints the unplaced paths / the impact (cells ≈
surfaces × viewports, minutes estimated at 11 s per cell), starts no browser and
exits 5 (`UI_SCOPE_UNDECIDED_EXIT`). No path produces `--all` automatically. An
attended session asks the owner and encodes the answer as a scoper rule; an AFK
pass states `check:ui: scope undecided, not walked (<reasons>)`, which `land` and
the PR check accept only against a re-derived scope that is not `scoped`.

**What the lane WALKS is itself gated, offline** (issue #3420). `check:ui`'s
coverage was asserted only between hand-written lists, so a new screen or
dialog entered no list and reddened nothing. `scripts/lib/ui-census.ts`
enumerates the app's routes and overlay components from the source tree and
resolves each against what the lane measures — a walked surface's `mounts`
claim or a live `/admin/design-system` specimen. An element covered by
neither, and carrying no reviewed exemption or recorded debt row, reds
`scripts/__tests__/ui-census.test.ts` inside `check:all`. It is a pure scan, so
it costs the offline gate nothing a browser would. Rules:
`docs/guides/browser-verification.md` § The coverage census.

**It is deliberately NOT in `check:all` or `check:pr`.** Three reasons, in
order of weight:

1. `check:all` is offline by contract; this lane needs a live Convex
   deployment and a browser binary. A gate that can go red because a backend
   is not running is a gate people learn to route around.
2. `check:all` is the heavy tier. A browser boot taxes every
   session that never touches the DOM, and it holds a browser rather than
   `ncpu - 1` vitest workers, so neither tier fits it.
3. It is slower than the whole static gate — measured ~4 min for eight
   surfaces × five viewports on this machine, most of it axe.

**No automated run walks every surface** (issue #6143, ADR 0131 amendment).
The full walk was a batch-health step (issue #4913), then a `release` step
(issue #5378, after 30 batch walks in a week came out full, 9.2 h, no defect).
Over the retained health logs, 2026-09-30 → 10-20, it ran 52 times: 39 green
(mean ~17 min), 10 exit 2 (deployment down ×7, sign-in refused ×3), 3 exit 1
on the environment or another branch's functions — **zero tree defects**; the
one UI defect of the period (issue #4122) was caught by its PR's own scoped
walk. So `bun run check:ui --all` is a command run by hand (the owner, e.g.
before a UI revamp), and `release` releases on the GREEN of the exact tip. A
PR's receipt is `SCOPED` to what its diff can reach — a specimen row of
`/admin/design-system` by its section and its mount, a route surface by its
route closure, a type-only import counting as no edge. What the scoper accepts
not to see (a mount a section renders unconditionally, a sibling section's
frame under an open layer, the Tailwind class scan, base-branch graph drift)
now has **no automated backstop**: it sits until a later PR's scoped walk
reaches the surface, or the owner walks in full by hand. A walk checks the
tip's frontend against whatever Convex functions the shared local deployment
serves, since `check:ui` pushes none (ADR 0131 § Amendment).

**The deployment serves the primary checkout, so the primary stays on the
base branch** (issues #6132, #6133). `convex dev --local` runs in the primary
checkout and pushes its `convex/` tree; on 2026-10-20 a primary switched to
the release branch served functions 144+ commits old, every `/game` cell went
`UNWALKED`, and health wrote a RED on a green tip. Now a walk whose deployment
serves other code is INFRA, never RED, and never a PASS
(`scripts/lib/deployment-skew.ts`): the primary must be on base, clean under
`convex/` (codegen excluded), and contain the walked tree's base point (a
primary AHEAD on base is newer base code, not a skew), or differ only in the
tree's own `convex/` diff. `check:ui` checks it before the first cell and on
every deployment-watch tick, exiting `4` (`DEPLOYMENT_SKEW_EXIT`); `release`
refuses in seconds with the primary off base, and its browser step is
preflighted (`preflight:deployment-skew`, cause `deployment-skew`, issue
#6143); and `deny-guard` § 4b refuses a `git checkout` / `git switch` of the
primary to anything but base (escape: `TOLARIA_PRIMARY_OFF_BASE=1`).

**`release`'s one browser step runs apart from the offline gates, and the
environment never makes it RED** (issues #4962, #6143). Of the walk's first ten verdicts
inside batch health, nine were RED and none was a product defect — a down
backend, a sign-in the auth backend refused, rows that said `INFRA` at load
7–12.5 — and every one raised the marker that stops the queue. The rules
survive for `smoke:browser`, which speaks `check:ui`'s exit contract:

1. **After the offline gates.** `health-main --release` runs the offline gates,
   then the browser step in its own worktree with any hold scrubbed. A tip whose
   offline half already stands GREEN (batch health's record, or the store's)
   runs only the browser step (`browserStepsOwed`); `--release` is refused
   under `--under-lock`, and the retired `--ui-all` / `--phase=` are refused
   outright. The verdict is ONE `last.json` record per tip: offline green +
   browser green = `GREEN`, and it names the two halves (`offline`,
   `browser`), which `health:status` prints.
2. **An environment failure is `infra`, never `RED`.** Exit 2 (a fatal before
   anything was measured), exit 3 (deployment down), and an exit 1 whose
   failing rows are ALL `INFRA` (`walkRunVerdict`,
   `scripts/ui-gate/infra-verdict.ts`) record `infra` (`browser-step`): no
   marker, and the store keeps the batch GREEN under it (infra never
   overwrites). Anything else is the tree's: `RED`. `bun run release` promotes
   on `GREEN`, or on an `infra` at the browser step with a warning: that step
   measured nothing, and the offline gates had passed (issue #8760, ADR 0116's
   amendment).
3. **Offline gates that passed stay good until the tip changes** (issue #8752).
   However the browser step ended — `RED`, `infra`, or a run killed inside it —
   the next `release` on that sha runs the step alone, and batch health's
   `--retry-infra` has nothing to re-run. A moved tip is a different sha, gated
   whole.
4. **The offline half is durable before the browser step** (issue #12398).
   A release-mode run publishes its offline GREEN to the store — marked
   `browser: owed`, never a release verdict (`releaseDecision` refuses a
   GREEN whose browser steps are not `green`) — before the browser step
   starts, and the step's own verdict lands over it (`browser: green`; an
   INFRA never overwrites it, so the store keeps the offline half and the next
   release runs the step alone). A live `--release` record (`release: true`
   in `last.json`, younger than the stale threshold) is not replaced by a
   scheduled or by-hand run on another sha: it skips with a printed
   reason (`releaseInFlightSkip`).
5. **`release --sha=<sha>` promotes an already-proven sha** behind the tip: it
   must be on `origin/<base>`'s history and descend from the release branch's
   tip (`promotableShaRefusal`). Its offline half comes from the store's GREEN,
   else it is gated whole; the browser step runs on that sha and the push moves
   the release branch to it. The deployment-skew preflight already accepts it:
   it only requires the primary to contain the walked sha, and an older sha
   meets newer base code, as a tip does during a 40-minute gate. No fixer runs
   for a `--sha` release.

So `check:ui` is a standalone command, and **its output is the receipt a UI PR
pastes**. The enforcement is the same as it was for the manual browser check
(`.claude/rules/chrome-debug.md`): a UI diff with no receipt and no "cannot
reach the DOM" line is not done. What changed is that the receipt is now
mechanical, reproducible, and available to a headless agent, which the manual
CDP procedure never was.

**One walk for several PRs (issue #9106, ADR 0131 § Amendment).**
`bun run check:ui -- --batch=<PR#,…> [--write-receipts]` merges the PRs'
heads onto the base tip in a detached worktree and walks the union scope once;
its `BATCH` receipt names the base and every head with a content digest of
its DOM-reachable files (`scripts/ui-gate/batch-receipt.ts`). `land:ready` and
the `pr-check` `ui-receipt` job accept it for a PR whose own scope it covers
and whose landing tree matches one named head by that digest — so the
preflight rebase and the runner's merge ref verify, a later change to those
files does not. A red surface is attributed to the PR whose scope holds it; a
surface several PRs reach is re-walked on each alone; the PRs no red touches
get their receipt from the same walk. The single-PR walk stays the default.

**An invariant gate, not a budget (ADR 0132).** Nine **Floors** —
`cardsZero`, `cardsStranded`, `cardsSquare`, `cardsSoft`, `ctrlsZero`,
`ctrlsStranded`, `axeSerious`, `axeCritical`, `hOverflow` — are constants in
the lane, held at zero on every walked surface and viewport with no
per-surface exception. Four **Shape Readings** — `cardsOcc`, `ctrlsOcc`,
`small`, `starved` — describe the screen as designed, so they are printed and
compared against nothing. There is no number to record: the budget file,
`--record` and `--accept=` were retired in issue #3648, after a 27-day census
found over 20 false reds and churn incidents on them and no regression they
stopped (ADR 0132 § Context).

**Coverage is asserted, not assumed.** The lane exits non-zero for three
different reasons and never conflates them: `FAIL` (a Floor above zero),
`INFRA` (the machine cut the walk short, issue #3644) and `UNWALKED` (it could
not measure the surface at all — an absent debug-scenario row, a route blocked
by an active game). The pure evaluation lives in `scripts/ui-gate/receipt.ts`
and is unit tested in `scripts/__tests__/ui-gate-floors.test.ts`, because "a
screen we could not reach reported as green" is precisely the failure this
lane exists to make impossible. A surface may be skipped only by declaring it
in `UNWALKED_SURFACES` (`floors.ts`) with a reason and an open issue — it is
named on the coverage line of every receipt whose scope contains it.

**The receipt has two blocks.** The **verdict block** — banner, one
`PASS|FAIL|INFRA|UNWALKED` line per surface × viewport, coverage line — is a
function of the tree and the scope, so `land` re-derives it
(`scripts/ui-gate/verify-receipt.ts`: the all-`PASS` block of the diff's scope,
rendered by the real evaluator) and refuses on any mismatch or any line that is
not `PASS`. The **diagnostic block**, after a fixed separator — shape readings,
infra signatures with their load, console errors, wall time — differs between
two runs of one tree and is never read.

**A run walks only the surfaces its diff reaches — the one diff-derived lane
content (issue #3628, ADR 0131).** ADR 0104 §2 forbids diff-derived lane
content, and it stands whole for every vitest project. `check:ui` is exempt
because a surface's layout is a function of three inputs: its route's import
closure (scoped exactly by `scripts/lib/import-graph.ts`), the global styling
inputs (always force FULL) and deployment data (pinned by the per-run lane
account). The scoper (`scripts/lib/ui-scope.ts`) is fail-closed like
`classifyPath`: the lane itself, the build config's closure, a stylesheet
(unless every changed line sits in a class-only rule or adds a new `@theme`
colour token: then the surfaces whose closure holds a module writing those
classes or that token's utilities, issues #9295, #9874), a design token, the catalogue gate, the shell (minus its closed-by-default overlays, `SHELL_DEFERRED_OVERLAYS`, and its display tables, `SHELL_DISPLAY_TABLES`, issue #11858), the router, `index.html`,
`public/**` (minus a URL-owned asset, `PUBLIC_ASSET_OWNERS`: placed by the module naming its URL), or any path no closure contains forces FULL; a `src/components/ui/**` primitive is placed by its importers' closures like any module (issue #10230); tests, scripts and
markdown reach nothing. A no-flag run on a narrower scope prints `SCOPED`
naming the base and the surfaces; `land` re-derives the scope from the PR's
diff with the same function (`landingDiffScope`) and refuses a mismatch. A full
`RECEIPT` covers any diff; a `DIAGNOSTIC` covers none. The census failure
ADR 0104 defends against — a guard that must notice what the diff did not
touch — has no instance in this lane: every surface measures one route.

### Affordability — admission, scope, parallelism, timing (issue #4687)

Measured on issue #4422 (PR #4672), 2026-09-25: the code took ~1 h and the UI
receipt ~6 h — six full runs of 40–90 min plus four diagnostic runs before one
came back clean. Over 25 full runs on 2026-09-24/25 the uncontended floor was
1606–1686 s (~6 s per cell, load 5–7) and contended runs took 2760–5670 s. The
causes and the levers, in the order the phase timings ranked them:

| Cause                                                               | Lever                                                                                                                                                                    |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Runs overlapped on one backend; contention read as UI failures      | a machine-wide `check:ui` lane lock until PR #7519; now one `lane` runner, and by hand: one run at a time                                                                |
| A `surfaces.ts` edit forced the full lane                           | hunks inside `SURFACES` elements select those surfaces (`scripts/lib/ui-surface-edits.ts`); a hunk in shared machinery is still `full`; `land` re-derives it             |
| Every slice rewrote the census guard's pinned count                 | `DEBT_CEILING` is a set of files, never edited when debt is paid                                                                                                         |
| Parallelism sized from the load average ran 1 of 5 in 24 runs of 25 | sized from cores and total memory, floor 2 (`scripts/ui-gate/parallel.ts`); the lock makes the load the neighbours' problem, not this run's                              |
| ~300 navigations paid the dev server's per-request transform        | `--serve=build` (default): a development-mode `vite build` (~12 s) served by `vite preview`                                                                              |
| 31 rows reloaded `/admin/design-system`                             | one load per viewport; each row's `cleanup` closes its specimen through `data-specimen-close`; a layer still open forces a navigation (`scripts/ui-gate/census-page.ts`) |
| Every INFRA retry waited the full 90 s on a load that never fell    | wait continues only while the load is falling, 30 s at most (`retryStep`)                                                                                                |
| No per-phase timing: nothing above could be ranked                  | every cell line ends in its seven phase durations; the diagnostic block totals them (`scripts/ui-gate/phase-timing.ts`)                                                  |

**Measurements, same tree (this branch), same day, all five viewports, `--all`.**
The `uptime` 1-minute load is printed as the run saw it at its start and end;
other sessions' gates ran throughout, so none of these is the uncontended
figure — the closest the day offered is the last row.

| Run                                          | Wall        | Load start → end      | Measured | Notes                                                                                    |
| -------------------------------------------- | ----------- | --------------------- | -------- | ---------------------------------------------------------------------------------------- |
| issue #4687 baseline, uncontended (recorded) | 1606 s      | 5–7                   | 52–56    | before: parallelism 1 of 5, dev server, 90 s INFRA waits                                 |
| issue #4687 baseline, contended (recorded)   | 2760–5670 s | > 6                   | 40/56    | before: overlapping runs                                                                 |
| `--serve=dev`, parallel 5, census reuse      | 1130 s      | 10.4 → 11.7 (peak 43) | 59/68    | 5 assertion timeouts under load 43, 3 UNWALKED; walk 61 % of phase time, 9.1 s mean      |
| `--serve=build` (production), parallel 5     | 480 s       | 7.2 → 27.4            | 65/68    | `game-debug-sheet-ai` UNWALKED: its seam is `import.meta.env.DEV`-gated — build rejected |
| `--serve=build` (development-mode), default  | 567 s       | 4.9 → 10.7            | 66/68    | **PASS**; walk 58 % / 4.1 s mean; 60 of 155 census cells still re-navigated              |
| same, `data-specimen-close` reset            | 452 s       | 6.3 → 9.5             | 66/68    | **PASS**; 5 of 155 census cells navigated (the first row per viewport); the PR's receipt |

The dev-server vs bundle decision is the third and fourth rows: same tree,
same parallelism, same census reuse, 1130 s against 480 s, and the phase
totals name the difference — `walk` fell from 2987 s to 1227 s across 330
cells, `screenshot` from 560 s to 339 s, `assertions` from 398 s to 88 s.
Two limits of the scope rule, on the record. The per-surface narrowing holds
for plain `{ … }` elements of `SURFACES`; the `dlg-*` / `pick-*` rows come from
a `...SPECIMENS.map(...)` spread and a specimen edit still forces the full lane
(safe, and the usual census-debt slice). And a scoped `surfaces.ts` run walks
only the edited surfaces, so a `walk` or `cleanup` that leaves state behind for
a LATER row (a lane-account game, an open layer) is caught by the next full
run, not by the run that changed it.

The bundle is served in development mode because the production build lost a
surface (`game-debug-sheet-ai`) and the console warnings the Infra Verdict
classifies; a bundle the lane could not prove the same app on would be a
faster gate for a different program. `--serve=dev` stays as the escape.

What remains above the target: the acceptance asked ≤ 12 min uncontended for
the full lane, and 452 s under a 6–10 load clears it with room; a scoped run
for one or two surfaces costs the fixed floor (build, five sign-ins, the
settle self-check) plus a handful of cells and lands well under 5 min. The
`walk` phase still owns 58 % of cell time, most of it in the game surfaces'
navigation and scenario dealing — the next lever, if one is ever needed.

**The walk, split (issue #9268).** `walk` is no longer one number: every cell
line closes with ` [goto… pos… absent… act…]` — navigation + route ready,
declared-position / fixture load, waits on an element that never appeared (a
conditional `clickIfVisible` miss), and the rest — exclusive by nesting, so
the four sum to the cell's `walk`. The diagnostic block adds a sub-phase table
shaped like the phase table and a `fixed floor:` block whose steps (fleet
bootstrap, serve, browser launches, settle self-check, warm-up, the slowest
lane sign-in) are each measured where they run, never inferred as wall minus
phases (`scripts/ui-gate/phase-timing.ts`). Diagnostic only: `land` re-derives
none of it.

First measured `--all`, sha `937d1854e`, 2026-11-12, load 46.8 → 52.6 on
8 cpus (contended: backend function timeouts, 2 of 414 cells red — a timing
record, not a receipt). Wall 1682 s, 414 cells, `walk` 81 % of phase time:

| Sub-phase    | Total    | Share | Mean  | Worst cell                             |
| ------------ | -------- | ----- | ----- | -------------------------------------- |
| `goto`       | 2353.3 s | 46 %  | 5.7 s | 109.0 s design-system @ 844x390x3      |
| `position`   | 796.5 s  | 16 %  | 1.9 s | 39.1 s game-source-choice @ 390x844x3  |
| `absentWait` | 523.7 s  | 10 %  | 1.3 s | 39.7 s game-source-choice @ 820x1180x2 |
| `interact`   | 1411.9 s | 28 %  | 3.4 s | 94.1 s game-source-choice @ 820x1180x2 |

Fixed floor 124.2 s: fleet bootstrap 73.1 s, serve (`vite build` + preview)
36.6 s, sign-ins 7.6 s slowest of 6 (42.5 s summed), the other four steps
under 2.1 s each. Under that load navigation, not the declared position, is
the largest share; an uncontended run is owed before a lever is ranked on it.

## Hooks, and why they are tracked in git

`.husky/pre-commit` — lint-staged/prettier on staged files. A convenience;
skipped by merge/rebase/cherry-pick, so never rely on it.

`.husky/pre-push` — diff-scoped `prettier --check` on pushed commits. A push
updating the **default branch** also runs the full gate (#2203), skipped only
when the SHA is already in `.claude/telemetry/green-sha`, or explicitly via
`TOLARIA_SKIP_PUSH_GATE=1` (which prints a red banner).

Both are tracked in git and guarded by
`scripts/__tests__/worktree-bootstrap.test.ts`, because a missing husky hook is
silent — it vanished for six weeks once before anyone noticed.

## Worker caps — what is left of CPU admission

`scripts/gate.ts` is what every quality gate is wrapped in. It no longer rations
the machine; it gives a gate's command the contract it needs around it:

| Tier                    | Scripts                                                  | What the wrapper does                                                                                                             |
| ----------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `heavy`, `job`, `yield` | `test`, `test:app`, `test:bot`, `check:all`, a Bot sweep | raises `TOLARIA_VITEST_WORKERS` to `min(ncpu - 1, TOLARIA_HEAVY_WORKERS_CAP)` (default cap 4, RAM-bound) unless the caller set it |
| `light`                 | `check:pr`, `check:docs`, `test:blade`                   | leaves the `vitest.config.ts` default of 2 workers                                                                                |

On every tier: `TOLARIA_VITEST_FS_CACHE=0` (issue #4614), the command runs
detached and a signal takes its whole tree down, seen to be gone
(`lib/process-tree.ts`), and the command's real exit code is the wrapper's. The
`package.json` wrappers stay for exactly this contract (PR #7519).

The full gate is blocked inside an issue worktree (`feat/issue-N` /
`fix/issue-N` → exit 1): it is owed on the base tip, by health and by `release`,
not on a branch tree. `TOLARIA_ALLOW_FULL_SUITE=1` is the escape hatch. The `job`
tier is exempt: `bot:reach`, `verdicts:search`, `verdicts:pick-agreement` and the
Bot sweep are not the full gate.

**Nothing waits for the machine.** One [`lane` runner](../guides/github-pipeline.md#serialising-heavy-work)
runs one gate at a time (ADR 0156 Amendment I, ADR 0160) and its unit is
`ProcessType` Interactive, so health and the queue's lane take the cores they
need first (Amendment VII); `pass` runners are Background, so the owner's
hand-run sessions outrank AFK work (Amendment X). A load-induced timeout is classified
[INFRA](../guides/github-pipeline.md#g-infra), excused once. Exit 77 now means one
thing: a gate could not run at all (a failed dependency install,
`lib/infra-exit.ts`) — re-issue it. Two hand-run `check:ui` on one machine still
share one Convex backend and collide; nothing stops them, so don't.

**History.** Retired by PR #7519 (issue #7488): the machine-wide mutex
(`~/.cache/tolaria/gate.lock`), its waiters' queue and admission classes,
`gate:who`, the machine admission (`bun run machine`, `machine.*`,
`lib/machine-admission.ts`), `check:ui`'s lane lock (`lib/ui-admission.ts`). The
measurements that shaped them: `git show 92a7e4bbf:docs/agents/quality-gates.md`,
§ CPU admission control.

## Claims and admission — labels, the RED refusal, the queue's depth

**The claim is the label** (ADR 0156): `in-progress` + assignee, typed as one
`gh issue edit` by a session (`/next-ticket` § 2) or by the
[dispatcher](../guides/github-pipeline.md#afk-dispatch). `wt:new` and `land:ready`
refuse an issue without it (`claimRefusal`, `lib/claim-labels.ts`; the escape is
`TOLARIA_UNCLAIMED_OK=1`). A release removes label, `pr-open` and assignee in one
act. A dead claim is judged by `lib/claim-verdict.ts`: an ended `afk-pass` run is
the only death evidence; a claim with no run (an attended session's) reads
`suspect` / `live` up to 24 h, then `orphan`.

**RED is the one refusal.** When a RED stands on the latest gated tip,
`queue:plan` refuses the next pick and prints the sha, the failing step and
`bun run health:fix`, so no new worktree branches from a tip known red. The queue
holds every PR that is not a declared repair
([`base-health`](../guides/github-pipeline.md#g-base-health),
[a hold](../guides/github-pipeline.md#a-red-dequeue-is-a-hold)), never blaming it.

**The dispatcher admits by the queue's depth** (issue #6988): no new pick while
open `ready-to-land` PRs reach `afkDispatch.queueMax`; repairs only while open
`land-failed` PRs reach `afkDispatch.failedMax`; fresh picks only from `health-red`
issues while more than `afkDispatch.redMaxCount` tests are red or one is older than
`afkDispatch.redMaxAgeHours` (issue #12437). An attended session has no cap:
the `pass` runners bound the AFK sessions by their number, and the owner the rest.

**History.** Retired by PR #7503 (issue #7487) and PR #7519 (issue #7488):
`sessions.cap`, `--no-cap`, `TOLARIA_OVER_CAP`, the claims journal
(`claims.jsonl`), `queue:claim`, `queue:release`, the claim hooks. Issue #5655
removed process leases and the reaper. The derivations:
`git show 92a7e4bbf:docs/agents/quality-gates.md`, § Session admission.

## Worktree isolation, and the documentation lane

Measured over the 30 days to 2026-08-17: **~40 documentation-only commits
landed straight on `main`** — ADRs, PRDs, GLOSSARY.md entries, findings notes,
several with messages like `update context` or `findings allineati`. Two of
those days also carry a `Merge branch 'main' of …`: local `main` had diverged
from origin and was reconciled with a merge commit. Meanwhile 31 worktrees had
accumulated, several dirty, several on already-merged branches.

The cost is not tidiness. **Markdown is gated**: `format:check` covers
`**/*.md`, `cr:lint` reads CR citations out of prose, and `adr-index`,
`resident-context-budget`, `findings`, `project-skills` and `action-space` all
read documentation files. So an unfinished ADR sitting in the shared checkout
reds `check:all` for every OTHER session on this machine, on a file unrelated
to their work — which under the green-main invariant they must stop and deal
with. The user-visible symptom is "I launch three sessions and they fight".

The rule "never work in the shared main checkout" already existed, but it lived
inside the fan-out skill (`/process-gh-issues`, since retired) — so that loop
isolated every time and an ordinary discussion never did. It is now in
`CLAUDE.md`, and enforced:

- `deny-guard.sh` § 0 denies `Edit`/`Write`/`MultiEdit`/`NotebookEdit` on a
  **versioned** path in the main checkout. Gitignored paths (`.claude/telemetry`,
  `.claude/receipts`, `*.local`) stay writable — the loop writes `green-sha` and
  its receipts there by design. Linked worktrees are untouched. Per-session
  hatch: `TOLARIA_ALLOW_MAIN_EDIT=1 claude`.
- `deny-guard.sh` § 4 additionally denies `git add -A` / `git add .` there —
  `git commit -a` in two steps, and the same sweep of another session's work.
- Known hole, accepted: a `cat > file` heredoc in Bash still gets through.
  Matching redirections inside a command string is the false-denial shape § 4's
  header is about, and the authoring tools are what a model actually uses.
- `deny-guard.sh` § 1 denies `gh pr merge` **anywhere** (#2537), not just from
  an issue worktree: the queue gates the tree it merges, and a merge typed by
  hand skips that gate — three did on
  2026-08-18, two of them from the main checkout as recovery after `land`
  failed. `land`'s own merge is a child process, invisible to the hook by
  design. Per-command hatch, naming the one merge it authorises:
  `TOLARIA_ALLOW_MANUAL_MERGE=1 gh pr merge <PR#> --squash`.
- **Still open, and unclosable from a hook: the GitHub web UI.** No hook sees a
  merge clicked in a browser, so nothing stops `main` moving that way. The only
  defence is not doing it; `land` exists so there is no reason to.
- Heredoc BODIES are stripped before any rule reads the command
  (`.claude/hooks/lib/strip-heredoc-bodies.awk`): a commit message, a PR body
  or a `python3 - <<'PY'` patch is data the shell never executes, and a
  substring scanner cannot tell it from a command. Widening § 1 made this
  load-bearing — a patch script that merely MENTIONED the merge was denied.

**The documentation lane** is the door beside that wall. A prose change cannot
break the engine, so it does not owe the heavy suite:

```
bun run wt:docs <slug>     # worktree + docs/<slug> branch off origin/<base>
… write the document …
bun run docs:ship          # check:docs → commit → rebase → push → PR → merge → teardown
bun run docs:ship --no-merge   # …but leave the PR open
```

`check:docs` = `format:check` + `cr:lint` + the guards that read prose
(`DOC_GATE_TESTS` in `scripts/lib/doc-gate-tests.ts`). Seconds, `light` tier,
no machine-wide lock — which is what makes a PR per discussion affordable
instead of a tax people route around.

**Its MERGE, however, takes the lock** (#2537). Gating and merging are separate
acts: a docs merge moves the base exactly as much as any other, and the base
moving under a session mid-gate is what makes that session's verified tree
stop being the tree that lands. So `docs:ship` re-runs the rebase,
`check:docs` and the force-push _inside_ one `gate.ts heavy` invocation and
merges there. It pays the queue for the seconds it merges in — **and for the
whole wait behind whoever holds the mutex**: measured 2026-10-11, a
`docs:ship` queued 8+ min behind one `land`; on 2026-09-01 one waited 2h07m
behind a stalled health (§ A waiter says who is blocking it). CLAUDE.md used to
say "seconds, no lock"; it then said the merge queued on the heavy mutex
(ADR 0154 §10). Issue #5469 made the lock-free reading true: landing is
asynchronous — a session ends at push + `bun run land:ready <PR#>`
(`ready-to-land`), the merge queue merges (the land-runner before it,
deleted in issue #5654) — and `docs:ship` hands its PR to the same queue instead of merging inside `gate.ts heavy`.
No lock exists any more (PR #7519).

**The hand-off survives its caller** (issue #11700). `docs:ship` runs
`land:ready` through `bun run gate:run land:ready <PR#>`, detached and
re-attachable: killing `docs:ship` (a tool cap, a closed session) no longer
kills the pre-queue check. A still-running or red hand-off prints that exact
command; re-run it from the same worktree. A `land:ready` killed before its
`finally` leaves the Derived Paths (`DERIVED_PATHS`,
`scripts/lib/derive-sync.ts`) modified; the next run restores them to `HEAD`
and says so. Any other dirty path still refuses. A docs PR that never
reached the queue is listed by `queue:plan` as `unqueued`
(`docs/guides/github-pipeline.md`).

`docs:ship` refuses a changeset containing anything that is not `*.md` or under
`docs/`: a mixed change goes through the ordinary branch, where the code
decides the lane and the `check:docs` test list is appended to it (ADR 0136
§3, § What each lane skips above) — prose never narrows a code diff, and never
widens it to `full` either.

**The list is the lane's weak point, so it is guarded.** `docs-lane.test.ts`
runs a census: any test under `scripts/__tests__` whose source reads a
documentation path must be either in `DOC_GATE_TESTS` or in
`DOC_GATE_TESTS_EXCLUDED` with a recorded reason, and `check:docs:inner` in
`package.json` must run exactly the covered set. A new doc guard that nobody
adds to the lane fails the census rather than silently narrowing the gate.

## Context hygiene — the measurement, and why it is not a gate

ADR 0110 moved an issue from an orchestrator fanning out to subagents into ONE
main-thread context. Per issue that trade paid (median $59 → $42), but it also
retired the doctrine that had kept the orchestrator's context small — delegate
read-only search, pipe noisy stdout — and put nothing in its place. Nothing in
the pipeline caps or prunes what accumulates, and a prompt is re-read as
cache-read by every turn that follows it, so the cost of a session grows
super-linearly in its own length.

`telemetry:context` — Removed (issue #12424, ADR 0191 §9); the numbers below were measured while it existed.

### The committed baseline — 2026-08-28 → 2026-09-05, 121 sessions

This is the state the hygiene contract in `.claude/skills/next-ticket/SKILL.md`
was written against. Re-run the command over a later window to say whether it
held.

```
  decile   turns   mean $/turn   mean ctx
  0         1740       $0.0744        93k
  1         1680       $0.0834       140k
  2         1693       $0.0962       172k
  3         1686       $0.1094       200k
  4         1668       $0.1192       229k
  5         1702       $0.1308       253k
  6         1704       $0.1449       276k
  7         1675       $0.1612       303k
  8         1698       $0.1689       328k
  9         1635       $0.1855       353k

  last/first turn cost: 2.49x — back half = 62% of main-thread spend
  per API response (one response = one turn): $0.0744 → $0.1864 over 16868 turns

  bucket        calls   tok added   solo    tok/call     p90
  fs             7906     5158657    4707        960     2122
  other          5892     2983028    5074        551     1186
  gh              927      729439     702        919     2029
  git            1273      504301     864        512      846
  test            798      264235     608        386      676
  convex          345      213938     211        901     2573
  bun             451      206311     319        546     1277
  skill            36      134470      31       4058     5540
  gate            140       52822     112        449      769
  agent            95       22310      31        409      418
  task              6        6756       5       1220     1520

  untracked (Read/Edit/Grep/user text): 13111747 tok over 3247 intervals; 48 intervals dropped (context compacted)
```

**These are not the numbers issue #3078 quotes**, and the difference is not
noise. That issue was written against a store in which one API response was
billed once per content block, because `llm` was keyed on the transcript line
rather than on `message.id`; measuring the growth curve is what surfaced it, and
the same PR fixed the ingest and re-keyed the history. Reading the two side by
side:

|                          | as recorded before the fix |          after |
| ------------------------ | -------------------------: | -------------: |
| first decile             |              $0.0843 @ 88k |  $0.0744 @ 93k |
| last decile              |             $0.1989 @ 349k | $0.1855 @ 353k |
| last / first             |                      2.36x |          2.49x |
| back half's share        |                        62% |            62% |
| main-thread rows, window |                      24895 |          16452 |

The finding the contract rests on is **unchanged, and slightly stronger**: the
inflation was close to uniform across the deciles, so it moved the absolute
dollars and not the shape. Sessions whose transcripts are no longer on disk keep
their old keys — the response id cannot be recovered for them — so figures
reaching further back than the retained transcripts stay somewhat high.

### How to read it

The **decile table** is the headline: a turn in the last tenth of a session cost
2.49x one in the first, and the back half burned 62% of main-thread spend for
50% of the turns. Running the back half at the front half's context is worth
roughly a quarter of total spend.

The **bucket table** attributes context growth to the calls that caused it.
There is no record of how big any tool result was — the hook stores a command,
never its stdout — so growth is derived from the one thing that IS recorded,
each turn's prompt size: `added = ctx(i+1) - ctx(i) - out_tok(i)`, credited to
the spans whose pre-event falls between the two turns. `tokAdded` splits a
shared interval evenly; `tok/call` and `p90` are reported over SOLO intervals
only, where no split is needed and the number is a measurement rather than an
average of an average. The derivation, and the two things it deliberately
cannot see, are documented on `scripts/lib/telemetry-context.ts`.

`untracked` is the honest hole: the hook records spans for Bash, Agent, Skill
and Task only, so Read/Edit/Grep/Write and the user's own text have no span to
attribute to and are reported as a lump rather than folded into `other`. At 13.1M
tokens it is the largest single line in the table — worth naming, not hiding.

### Why prose and not a ratchet

Issue #3078 scoped enforcement out on purpose. A hook that refuses an unfielded
`gh` call, or a ratchet on tokens-per-issue, prices every legitimate exception
(an issue whose comments genuinely must be read in full) at the same rate as the
waste, and the pipeline already carries more mechanical gates than any single
session reads. The contract is three habits in the one document every
issue-closing session reads, and this command is how anyone checks, after the
fact, whether they took.

## `/next-ticket` — the incidents behind its rules

The `/next-ticket` skill states its rules as instructions and cites this
section for the history; it does not restate it (issue #5100). Rows whose
owner is elsewhere are pointers.

- **`gh` fields, not pages.** One unfielded `gh issue list` measured 7.6k
  tokens in a single call; the per-bucket cost (`gh` 919 tokens a call
  against `git` 512) is in the § Context hygiene baseline above.
- **Never poll.** 437 `sleep N; echo` round-trips were measured in one week
  of session telemetry.
- **A pass never ends its turn waiting** (issue #4763). Observed four times
  in two runs, twice leaving a `MERGEABLE` PR that nothing landed: under
  `claude -p` the end of the turn is the end of the process, claim held.
- **Commit before you break anything** (issue #2789). Both failure modes were
  observed the first time the single-session skill ran for real: reverting a
  proof-of-failure break with `git checkout` wiped the whole uncommitted
  implementation of the file, which then had to be rewritten from context;
  and a second revert left a later break's `perl` substitution matching
  nothing, so the test passed and a vacuous green nearly got recorded as a
  proof.
- **The `cards` short path** (ADR 0136 §8). Best observed: 24 minutes wall,
  ~4 of them implementing.
- **Model routing by label only.** A 2026-08 audit found area-based
  escalation had put half the queue on Opus for no measured quality gain, and
  that underpowered attempts on a labelled issue paid for themselves again in
  review rounds. Why the skill does not restate the criterion:
  `docs/agents/triage-labels.md` § Model-routing labels escalate by exception.
- **No pre-PR gate**: ADR 0136 §1 and § No pre-PR gate above (the base moved
  at 2.5 PR/h during a pre-PR lane run).
- **The preset scenario `land` seeds**: ADR 0044 (33 specs silently dropped
  between ADR 0110 and the wiring, recovered by `bun run seed:backlog`).
- **`seed:preset --all` after a merge that can move a list's 75/75 gate**
  (issue #3254; card set, compiled lockfile, card index or metagame list,
  issue #8453): the derivation is the header of `scripts/seed-preset-deck.ts`.

## Latency per issue — the measurement, and what it does to ADR 0110's target

ADR 0110 records a target it never checked: **"a median issue closes in 10-15
minutes"**. Nothing reported per-issue latency at all, so the figure survived as
folklore — and a session left open over lunch looked, in every existing view,
exactly like a session grinding the gate.

`telemetry:latency` — Removed (issue #12424, ADR 0191 §9); the numbers below were measured while it existed.

### The committed baseline — 2026-08-28 → 2026-09-05

```
latency per issue — 2026-08-28 → 2026-09-05 (sessions over 12h excluded)

  issue-closing sessions (landed ≥1 PR) — 72 sessions
  component                    median      p90     mean
  wall                          91.0m   504.4m   178.2m
  tool                          42.5m    90.6m    51.7m
    of which gate/test/build    27.3m    59.7m    29.7m
  model                         24.0m    45.2m    26.0m
  machine (tool + model)        70.0m   126.5m    77.7m
  idle                          22.8m   420.6m   100.5m

  /next-ticket sessions (the ADR 0110 pipeline) — 58 sessions
  component                    median      p90     mean
  wall                          85.4m   369.9m   159.4m
  tool                          40.8m    82.9m    48.6m
    of which gate/test/build    26.6m    51.8m    26.0m
  model                         24.0m    45.6m    27.0m
  machine (tool + model)        67.3m   126.0m    75.5m
  idle                          14.3m   299.7m    83.9m

  all sessions in window — 113 sessions
  component                    median      p90     mean
  wall                          64.7m   329.6m   130.0m
  tool                          27.0m    79.5m    33.7m
    of which gate/test/build    11.9m    48.0m    19.1m
  model                         17.6m    41.4m    19.7m
  machine (tool + model)        47.4m   118.1m    53.4m
  idle                          12.2m   280.5m    76.6m
```

**These are not the numbers issue #3079 quotes** (93 sessions, 80m median wall,
35m median tool), and the divergence is definitional, not noise. Three reasons,
all of which make the finding stronger rather than weaker:

- **"Issue-closing" is now a stated predicate.** A session counts when it
  emitted at least one `pr-link` event — the only observable in the store that
  says work landed. The issue's cohort was an ad-hoc query that cannot be
  recovered.
- **Tool time is a UNION, not a sum.** Three parallel Bash calls in one turn are
  70 seconds of wall clock, not 150. Summing would have overstated it; the
  figure went UP anyway, because of the third reason.
- **`check:lane` and `land` were not classified as gates.** Both were bucketed
  as plain `bun`, which put the two single largest commands by wall time in the
  window (`check:lane` 334m over 80 runs, `land` 270m over 37) outside the
  gate/test/build block entirely. Fixed in `telemetry-db.ts`; the report
  classifies from `spans.cmd` at query time, so the whole history is
  reclassified rather than only the rows ingested afterwards.

### How to read it

`wall` is first-to-last main-thread message. `tool` is the union of the recorded
tool spans, clipped to the session. `model` is generation: a gap that follows a
tool result is machine time whole (nothing can interject once the loop is
running), and a gap with no tool call in it is split against a fitted estimator,
with the remainder becoming `idle`. The estimator, the ceiling that catches an
interrupted session, and the three things the derivation deliberately cannot see
are documented on `scripts/lib/telemetry-latency.ts`.

**Each component is summarised independently, so the medians do not add up to
the median wall** — the session in the middle of the wall distribution is not
the one in the middle of the idle distribution. The `mean` column is the one
reading where the parts do sum.

`machine` is the row that settles the target: tool plus model is the floor a
session cannot go below whatever the human does.

### The target, restated against the measurement

**10-15 minutes is not reachable in this pipeline's shape, and no change named
so far gets close.** At the median `/next-ticket` session:

| Block                          | Median | Can it be cut?                                    |
| ------------------------------ | -----: | ------------------------------------------------- |
| gate / test / build            |  26.6m | Yes — the one real lever                          |
| tool, everything else          |  15.7m | Marginally: `gh`, `git`, greps, the worktree init |
| model generation               |  24.0m | Only by making the session shorter                |
| **machine floor (tool+model)** |  67.3m |                                                   |
| idle                           |  14.3m | Yes, but it is not the median session's problem   |
| **wall**                       |  85.4m |                                                   |

**Every row is its own median over the 58 sessions, so no row is any other row
minus a third.** "tool, everything else" is the median of each session's own
`tool − gate` — 15.7m, not the 14.2m that subtracting the two published medians
would give. Same reason the components never sum to `wall`: the session in the
middle of one distribution is not the session in the middle of another.

Delete the entire gate/test/build block — every check, every suite, `land`
included — and the median session still needs **40.4 minutes** of machine time
(again a per-session median of `machine − gate`, not 67.3 − 26.6). Model
generation alone is 24.0m and shrinks only if the session runs fewer turns,
which is the context-hygiene lever above, not a latency lever.

So the target recorded in ADR 0110 and repeated in
`.claude/skills/next-ticket/SKILL.md` is replaced by the measured-supported pair:

- **Today: 85 minutes median wall, 67 minutes median machine**, for a
  `/next-ticket` session.
- **Target: 60 minutes median wall**, which is what halving the gate/test/build
  block and removing the median session's idle would buy. Anything below ~40
  minutes needs a change to what a session does, not to how fast it does it.

Re-run the command over a later window to say whether that held. Note what the
`idle` column is NOT saying: its p90 of 300m is real, but it is the abandoned
long tail, not the median issue — which is exactly why this is reported as a
distribution and not as the mean the issue was first argued from.

**Re-read on 2026-10-11 (ADR 0154).** The 60-minute target held and then
some: the `/next-ticket` median is 35.4 min wall over 120 sessions
(2026-10-05 → 10-11), model 5.2 min, tool 25.4 min. The shape of the problem
changed with it — the session no longer waits on its OWN gate (gate/test/build
median 0.4 min; `land` pays the lane) but on the machine's mutex: `land` 6.8
min per PR, health 1–4 h a day, 42 % of PRs landing on the 2nd–6th attempt,
8–9 of the 35 minutes spent polling `land`. The target is now the owner's,
not a median: **10 issues an hour over two machines**, 5/h each, which means
≤ 3 min of mutex per PR (§ The lane after ADR 0154) and a session that ends
at push once landing is asynchronous (issue #5469: ~15 min — model 5, review
3, overhead). `telemetry:latency` (removed, issue #12424) gained PR/h per machine and the land mutex
p50/p90 (issue #5460); those two rows, not this prose, said whether the target
was met.

### ADR 0136's KPI rows — four from issue #3777, a fifth from issue #4376

ADR 0136 quoted four numbers that nothing re-derives on demand: PR throughput
by concurrency (the cap's own justification), a per-reviewer-model finding
rate, whether a red targeted test was the session's fault or an already-broken
baseline, and how the gate-run lane split actually looks. Issue #4376 added a
fifth, the **lane fallback rate** (below). `bun run
telemetry:latency` (removed, issue #12424) printed all of them after the existing cohorts, from the
same mirror, over the same `[from, to]` window (a PR's merge and a health
verdict are facts about the base branch rather than about one session, so rows
1 and 3 are not filtered through `SESSIONS_IN_WINDOW` the way `turns`/`spans`
are — see the comments on the CLI's queries).

Three new SQLite tables feed them, each populated at ingest: `pr_meta` (merged-
at, fetched from GitHub the way `issue_meta` fetches issue state — 60 PRs per
ingest, capped the same way), `gate_runs` (a durable mirror of `gate-run.sh`'s
cache dir, read before its own `TOLARIA_GATE_RUN_KEEP_DAYS` pruning drops it),
and `health_runs` (retired, issue #7068 — see below; every `health-main.ts` per-sha log parsed for a non-zero
step exit — the live RED only ever names the LATEST red sha, so this
is the only way to recover history). `spans.is_error` is a new column, fed by
`.claude/hooks/timing-log.sh` (removed, issue #12424) capturing `tool_response.is_error`; it did not
exist before this issue, so no span ingested before it ships carries a value.

### The committed baseline — 2026-09-03 → 2026-09-17

```
  PRs landed per hour, by active sessions that hour (ADR 0136)
  active sessions     hours     PR/h
  1                      22     0.68
  2                      17     0.76
  3                      24     1.33
  4                      36     1.47
  5                      29     1.52
  6                      26     1.65
  7                      21     1.81
  8                      12     2.00
  9                       8     1.88
  10                      5     3.20
  11                      2     2.50
  12                      2     1.50
  13                      1     3.00
  15                      2     4.00
  16                      1     4.00
  17                      1     4.00

  blocking-finding rate per reviewer model
  model                   reviews  blocking   rate  median after
  opus                        196       135    69%         14.3m
  sonnet                       99        52    53%          9.1m

  targeted-vitest reds on a base tip later marked RED by health
  0 / 0 red runs (0%) ran against a base health later reddened

  gate-run lane histogram
  lane         runs   green
  full            3       3
  engine          2       2
  docs            1       1
```

**These are not ADR 0136's own numbers** ("0.59 at one active session, 1.44 at
three, 1.19 at four, 2.48 at seven-plus"), and the gap is definitional, the
same way the latency baseline above diverges from issue #3079's: ADR 0136's
table came from a one-off SQL query in a single grill session, folded into a
"seven-plus" tail bucket; this table is the reproducible version, one row per
concurrency level actually observed, over a slightly different window edge.
Both agree on the shape — throughput per session falls off well before
concurrency does, which is the point ADR 0136 used it for.

**Blocking-finding rate is exactly the issue's own proxy**, not a refinement of
it: a commit in the session after its review span ends and before that
session's own PR merges counts as "the review found something." It cannot
distinguish a genuine fixup from an unrelated commit that happens to land in
the same window (a docs tweak, a second logical commit for the same change);
read it as an upper bound on the true finding rate, not a measured one.

**Red-on-red-baseline reads 0/0 — instrumentation, not absence of the
phenomenon.** `spans.is_error` is new in this change: no span ingested before
it shipped carries a value, so there is no historical red targeted-vitest run
to classify yet. Re-run the command after this has been live for a window —
the `health_runs` side is already populated (134 logs parsed, 24 red), so the
row will report real numbers as soon as red spans exist to join against.

**Row 3 and `health_runs` are retired (issue #7068).** The table parsed
per-sha `health-main.ts` logs for a non-zero step exit; once a step could exit
non-zero without reddening the tip (ADR 0159) and the verdict moved to the
commit status (issue #5462), the parse disagreed with the workflow verdicts in
both directions (2026-10-27: two GREEN tips read red, one RED read green), and
the `land <PR#>` gate-run leg that named each session's base stopped being
recorded once the Mergify queue took over landing. `telemetry:latency` (removed, issue #12424) no
longer printed the row; `openDb` drops the table.

**The lane histogram is thin for the same reason as row 3, one layer
up.** `gate_runs` is fed by parsing `gate-run.sh`'s own cache dir, but only
runs whose `command` file exists carry a lane — and that file is itself new
enough (ADR 0136 §2) that most of the ~100 gate-run directories on this
machine at the time this was written predate it. The three lanes shown are
real, from the handful of `land`/`check:lane` runs that ran under the updated
script; the histogram fills in as ordinary landings replace the older
directories (they are gitignored and machine-local, so this is a one-machine,
one-time bootstrap gap, not a recurring one).

### Row 5 — the lane fallback rate (issue #4376)

```
  lane fallback rate — landings that paid `full` for a path outside every lane rule
  4 / 30 landings (13%) fell back
  land 4391    dashboard/lib/actions.ts
  land 4382    .claude/hooks/claim-ledger.sh
  land 4380    .claude/hooks/deny-guard.sh
  land 4370    package.json
```

**Why it is not a slice of the histogram.** `full` had two causes that cost
the same and mean opposite things. A diff spanning `src/**` and `convex/**` was
`full` BY DESIGN — ADR 0136 §3 refused to narrow the mixed case, until issue
#6989 made it `engine` (receipts before it still carry it).
A diff stopped by a path outside every rule is `full` BY FALLBACK, and each one
is a question: should that path have a lane? Nothing measured the second kind,
which is how `.claude/**` went on charging `check:pr` for a one-line `SKILL.md`
for as long as it did.

**How it is read.** `check-lane.ts`'s own `full` rationale names the first
unrecognised path (`N files, M outside every lane rule (first: <path>)`);
`parseLaneForcingPath` takes it out of the same `lane:` line `parseLaneLine`
reads, at ingest, into `gate_runs.lane_forced_by`. The MIXED rationale carries
no such clause, so a null means "not a fallback", never "could not tell" — and
the parser is anchored to the lane line, because a gate-run log is the whole
gate's stdout and a bare `(first: …)` search reads a test's own failure message
as a forcing path.

Landings that paid NO lane are excluded from both sides: `land` writes no
`check:lane` line when it skips the lane on an already-gated tip (ADR 0136 §2),
and a skipped lane is not a `full` one.

**The committed baseline — the 100 landings to 2026-09-22.** Reconstructed from
each landing's merge commit rather than from the receipt's `first:` path alone,
because that path is only the FIRST unrecognised one and a diff can have
several:

| classifier              | full by fallback | share |
| ----------------------- | ---------------: | ----: |
| before issue #4376      |           23/100 |   23% |
| after (`.claude` split) |           14/100 |   14% |

Eight PRs change lane: #4344, #4162, #4103, #4089, #4050, #4046, #4038 go
`full` → `engine` (a `SKILL.md` riding with engine work), #3979 goes
`full` → `docs`. What still falls back is `package.json` and a lockfile (a
dependency change really can break anything), the hooks, `.gitattributes`, and
`dashboard/**` (removed, issue #12424) — a top-level directory no lane rule named at all, which is a
separate question this row now makes visible rather than answering.

## Budget share per issue — the measurement, and what it does to ADR 0110's target

ADR 0110 carries a second target nobody could check: **"an issue costs under
0.5% of the weekly budget"**. The latency half was measured in issue #3079. This
half had no denominator at all. Every figure the telemetry layer produced was an
API **list-price equivalent** — what the same tokens would have cost at
published rates — and the work is not bought that way, so "$140 for an issue"
said nothing about whether the issue ran away.

That is the same failure as the incident the target was written for. On
2026-08-25→27 roughly 91% of a weekly allowance went in 48 hours and nobody saw
it coming, because the driver's budget guard logged `pct=n/a` on every pass: no
budget was configured, so the percentage was missing (ADR 0109). A target with
no denominator is not a loose target; it is not a measurement.

`telemetry:budget` — Removed (issue #12424, ADR 0191 §9); the numbers below were measured while it existed.

### Two currencies, and why the report never blends them

| Figure              | Unit                                                       | Divides into an allowance?         |
| ------------------- | ---------------------------------------------------------- | ---------------------------------- |
| **list price**      | USD at published API rates (`costOf`)                      | No — nothing is denominated in USD |
| **allowance units** | weighted tokens, 1 unit = 1 Sonnet input token (`unitsOf`) | Yes                                |

On Claude rows the two are **proportional by construction**: the weight table in
`scripts/lib/usage-window.ts` is list price divided by three, anchored at Sonnet
input, so Opus output is 25/3 = 8.33 units — exactly its 25x dollar ratio.
Dividing either gives the same share. The complaint issue #3080 makes is not
that list price weights the models wrongly; it is that **it has no denominator.**

That proportionality is a property of today's table and not a guarantee, and the
store already breaks it: a DeepSeek row (the opencode harness contributes ~4.5k
of them) has real list-price dollars and **exactly zero** allowance units,
because it draws on no Claude allowance. So both are reported, every column is
labelled with its currency, and non-Claude volume is shown on its own line
rather than folded in or dropped.

### The allowance is declared, never read, and its absence is not a zero

There is no supported way to read the real Anthropic quota — no subcommand,
nothing in the config or cache files, `/usage` interactive-only (ADR 0097). So
the weekly allowance is a value the USER declares, in the same unit the AFK
driver's budget guard already uses:

```bash
export TOLARIA_WEEKLY_ALLOWANCE=1.08G     # or --allowance 1.08G
```

**Unset, every share reads `n/a` and the target reads `UNEVALUATED`.** Nothing
in the repo carries a default weekly figure, and nothing should: a committed
number that looks like a measurement and is a guess is this issue's own bug one
layer down. An unparsable value is refused with a message rather than silently
treated as absent — it is a typo in the only number every percentage divides by.

It shares the unit with `TOLARIA_LOOP_TOKEN_BUDGET` and is deliberately a
different value: that one budgets a rolling few-hour window, this one a week.
Sharing the unit is what lets the two be compared; sharing the value would be
wrong.

### The calibration — where 1.08G comes from

No allowance reading exists, so the denominator is calibrated from the one
event that recorded a percentage: the incident. ADR 0109 puts **~91% of the
weekly allowance in the 48h of 2026-08-25→27**. Measured over the same days,
this project consumed **981.7M units**, so:

| Reading of "91% in 48h"             | Consumption | ⇒ allowance |
| ----------------------------------- | ----------: | ----------: |
| A — the 48h itself was the 91%      |      981.7M |   **1.08G** |
| B — the rolling week it was read in |     1368.5M |   **1.50G** |

Both are lower bounds on the true allowance, and in the same direction: the
mirror covers THIS project only, so any work elsewhere on the account means the
measured burn was less than 91% and the allowance is larger. **A larger
allowance makes every share below smaller**, so the figures are upper bounds —
conservative in the alarming direction, which is the error worth making.

The account-wide reader is `bun run usage:window`, which walks every project's
transcripts and shares this unit. A real `/usage` reading, taken deliberately at
a known point, would replace this calibration outright — that is the right way
to improve this number, not a better-tuned guess.

### The committed baseline — 2026-08-28 → 2026-09-05, calibration A

```
budget share per issue — 2026-08-28 → 2026-09-05 (9d)

  weekly allowance 1.08G units, declared via --allowance
  (a USER-DECLARED figure, not a quota reading — no supported way to read the real one exists)

  window consumption
    allowance units               803.6M  = 74.48% of one week's allowance, over a 9d window
      attributed to an issue      629.2M  (78% of the window)
    list price                     $2408  API-equivalent — NOT a share of anything
    non-Claude models                $14  list price only — draws on no Claude allowance

  closed issues run by /next-ticket (the ADR 0110 target's population) — 49 issues
    per issue                     median       p90       max
    allowance units                10.6M     22.2M     31.1M
    share of weekly allowance      0.98%     2.06%     2.88%
    list price (not a share)         $32       $66       $93
    ADR 0110 target — under 0.5% of the week per issue: NOT MET (median 0.98%)

  all issues run by /next-ticket — 51 issues
    per issue                     median       p90       max
    allowance units                10.2M     21.5M     31.1M
    share of weekly allowance      0.95%     1.99%     2.88%
    list price (not a share)         $31       $64       $93
    ADR 0110 target — under 0.5% of the week per issue: NOT MET (median 0.95%)

  all attributed issues in window — 65 issues
    per issue                     median       p90       max
    allowance units                 8.0M     21.4M     31.1M
    share of weekly allowance      0.74%     1.98%     2.88%
    list price (not a share)         $24       $64       $93
    ADR 0110 target — under 0.5% of the week per issue: NOT MET (median 0.74%)
```

### How to read it

**Attribution runs at SESSION level, not from `agent_runs`.** Under ADR 0110 a
session IS an issue, and 87% of the cost is main-thread ($2093 main vs $314
subagent over this window). `agent_runs.issue` — what the dashboard's issue
table used — sees only the subagent remainder and would report an
eighth of an issue's cost as its cost. A session is attributed when its opening
slash command names exactly ONE issue; naming several is the legacy
`/process-gh-issues` batch shape, where no split between them is recoverable, so
those sessions stay unattributed rather than being charged whole to whichever
number came first. That reaches 78% of the window's units, and the report prints
the coverage so the gap is never invisible.

**median / p90 / max, and max rather than mean on purpose.** The failure mode is
the runaway tail — under the orchestrator a single issue reached $1095 against a
$59 median — and a mean both hides that and is dragged by it. Each row is its
own statistic over the cohort, so the rows do not add up, for the same reason
the latency components do not.

**`closed issues run by /next-ticket` is the cohort the target speaks about.**
The wider cohorts are printed so a reader can see whether the headline is an
artifact of the narrow one. Here it is not: all three land between 0.74% and
0.98%.

Issue state comes from `issue_meta`, which `telemetry:ingest` (removed, issue #12424) filled from
session commands as well as from subagent descriptions — before that widening
only 20 of 57 `/next-ticket` issues had a row at all, and the closed cohort was
14 issues instead of 49.

### The target, restated against the measurement

**0.5% is not met, by a factor of 1.4x to 2.0x, and it is not reachable by any
change named so far.** The median closed `/next-ticket` issue:

| Calibration                        | Median share | vs the 0.5% target |
| ---------------------------------- | -----------: | -----------------: |
| A — allowance 1.08G (conservative) |    **0.98%** |               2.0x |
| B — allowance 1.50G (generous)     |    **0.70%** |               1.4x |

Nothing in the range reaches it, and the range cannot be widened into it:
**a 0.5% median needs an allowance of at least 2.12G units, which would put the
incident's measured 48h at 46% of a week against the 91% on record.**

The lever the measurement names is not the gate. Per-issue consumption is
dominated by main-thread turns, and § Context hygiene above measures why they
cost what they do: a turn cost 2.5x more at 353k of context than at 93k, and the
back half of a session burned 62% of main-thread spend for 50% of its turns.
Flatten that premium entirely — every turn in the back half costing what a
front-half turn costs — and main-thread spend falls to 76% of today's, total
per-issue consumption to 79%:

- calibration A: 0.98% → **0.77%**
- calibration B: 0.70% → **0.55%**

So the target this ADR carries from now on is the measured-supported pair:

- **Today: 0.7-1.0% of the weekly allowance for a median closed `/next-ticket`
  issue**, p90 1.5-2.1%, max 2.1-2.9%.
- **Target: 0.75% median**, which flattening the context premium buys under the
  conservative calibration. Below that needs a change to what a session DOES —
  fewer turns, not cheaper ones — exactly as the latency finding concluded about
  the gate.

Re-running the budget report over a later window (`telemetry:budget`, removed in issue #12424) would have said
whether that held. Note what the window total is NOT saying: 803.6M is **nine**
days against a weekly allowance, so the comparable steady-state rate is the last
seven days — 58% of the allowance under calibration A, 42% under B. That is a
steady state, not an incident; the incident is the 981.7M in 48h this whole
denominator is derived from.
