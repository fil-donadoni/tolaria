# Workflow throughput reset: 10 issues an hour over two machines (topology B'); a PR owes at `land` only what it can break and what costs seconds; ADR 0104 overturned, ADR 0136 and ADR 0131 amended

**Amended by ADR 0156 and ADR 0160 (2026-11-08, issue #8726):** §9 (topology) is superseded and §8 retired; sections 11–15 were added in place.

_Dated (2026-11-08, issue #8726): §6 "20 landings or 8 h" is superseded in practice: health runs on the 2-hourly cron (`50 */2`) plus `health-early` at the 20th landing since the newest verdict (CLAUDE.md; ADR 0159 §4)._

## Status

accepted (retired names, §8 and §9 mapped in the 2026-11-04 amendment) — owner's decision of 2026-10-11, recorded by issue #5455 under
PRD #5454. **Overturns ADR 0104** (lane content is never diff-derived).
**Amends ADR 0136** §5 (partitions), §6 (cadence), §7 (cap) and the
`HEALTH_ONLY_GUARDS` rule of issue #4963. **Amends ADR 0131** (when a PR owes
a `check:ui` receipt). Leaves ADR 0116 (green-at-release) whole. **Amended
by issue #6149** (§ 11: the `full` lane's bot half is scoped by the walk) **and
by issue #6943** (§ 13: every scoped code lane admits the reached bot files by
measured cost) **and by issue #6989** (§ 14: the `full` lane is retired for the
`src/**` + `convex/**` mix, which is `engine` plus its reached `dom` tests)
**and by issue #6992** (§ 15: a scoped run never falls back to the bare
project; past the argument limit its filters split into runs). The rollout
is PRD #5454's tickets, issues #5456–#5471; until a ticket lands, the script
it names is the authority on what runs TODAY and this record on what a PR
OWES.
**Amended 2026-10-20 (ADR 0131's issue #6143 amendment)**: no automated run
walks `check:ui --all` — §7's release step, §9's Huawei release walk, its
`context=ui-walk` and the Linux walk calibration (§ Measured after Phase 1)
are retired; `release` runs the offline gates and `check:game-download`.

Amended by ADR 0156, ADR 0160 (index Status, issue #8699; see `docs/research/adr-audit-2026-11-07.md`).

Superseded by ADR 0191 (2026-12-13, the cut, issue #12433): the landing, health and release model this record describes was replaced; it is kept as history.

## Context

Tolaria is a study project with 0–5 users. Its verification apparatus was
sized for a bank, and the owner said so: "rilasci da applicazione bancaria per
un progetto di studio con 0–5 utenti". The target set that day is not up for
negotiation: **10 issues an hour landed over two machines running `loop:afk`**,
5/h per machine. The backlog is 431 `ready-for-agent` issues; at the measured
rate it drains in three weeks, at the target in 43 h.

### The measured state, 2026-10-11

Every figure below is re-derivable; the source is named beside it.

| Measurement                                        |                          Value | Source                                                        |
| -------------------------------------------------- | -----------------------------: | ------------------------------------------------------------- |
| PRs landed, 14 days                                |             ~18/day (0.8 PR/h) | `bun run telemetry:latency`, `gate_runs`                      |
| `/next-ticket` session, median wall                |                       35.4 min | `telemetry:latency` 2026-10-05 → 10-11, 120 sessions          |
| of which model                                     |                        5.2 min | same                                                          |
| of which tool                                      |                       25.4 min | same — almost all waiting on verification                     |
| `land` holding the heavy mutex, per PR             | 6.8 min (`check:pr` 378–525 s) | `gate_lock`, `~/.cache/tolaria/gate-runs`                     |
| batch health holding the mutex                     |       17–32 min/run, 1–4 h/day | `health_detach`, `.claude/telemetry/health/detach.log`        |
| health on 2026-10-04                               |   252 min, fired mostly by age | same — batches of 1–4 landings                                |
| PRs needing 2–6 `land` attempts                    |                           42 % | `gate_attempts`                                               |
| vitest reds at `land` that were bot-node byte pins |                       29 of 34 | `gate_runs` land logs — base drift, not the PR                |
| PR/h with 3 active sessions / with 5               |                    1.28 / 3.00 | `telemetry:latency` § PRs landed per hour, by active sessions |
| `check:ui` per PR                                  |      6.8 min, red 57 % of runs | `gate_runs`                                                   |
| `check:convex-heap` in health                      |                   9–17 min/run | `detach.log` — a 35k-card capacity question nobody asks today |
| lane fallback to `full`                            |      22 of 168 landings (13 %) | `telemetry:latency` § lane fallback rate                      |
| `docs:ship` behind a `land`                        |                         8+ min | observed 2026-10-11 — its merge queues on the heavy mutex     |

Two readings follow. **The model is not the bottleneck**: five minutes of a
thirty-five-minute session. **The heavy-gate mutex is the scarce resource**:
one machine's `land` holds it ~7 min per PR and health holds it for hours a
day, so the per-machine ceiling documented in ADR 0136 §7 (1.44 PR/h at cap 3)
is a property of the gates, not of the machine — the same report shows 3.0
PR/h in the hours five sessions were active. The per-machine health verdict is
a local file, so a second machine cannot read it.

### Topology B'

Two machines. The **MacBook** (M1 Pro, 8 cores, 16 GB) is the fast CPU people
wait on. The **Huawei** (Omarchy Linux, i7 4c/8t, 16 GiB, ~0.35× the MacBook
multi-thread) is a machine nobody waits on. The bench brief
`docs/research/huawei-gate-bench-2026-10-11.md` (PR #5448) decides how much of
health the Huawei carries; its § 5 table is binding (`test` ≤ 25 min → all of
health; 25–40 min → the `test` step only; > 40 min → crons alone).

## Decision

### 1. The principle

**A PR owes at `land` only what the PR itself can break and what costs
seconds.** Everything else is batch health's job, and batch health moves off
the machine where people wait. The budget per PR under the mutex: rebase +
resolver ≤ 0.5 min, lane ≤ 2 min, merge ≤ 0.5 min — ≤ 3 min, 20 landings/h of
capacity per machine.

### 2. The lane is scoped by the import graph — ADR 0104 overturned

`check:lane` runs the vitest tests **reachable from the diff through the
import graph** (vitest's changed-files mode against the base ref) for the
`engine`, `skin` and `cards` lanes, instead of whole projects or whole fixed
partitions. A lane still runs `tsc`, the diff-scoped prettier/eslint,
`cr:lint`, the cached drift guards (`check:index`, `check:stubs`,
`check:oracle`) and the cheap guards. **A test unreachable from the diff is
health's job**, and the full suite stays in batch health as the safety net.

ADR 0104's doctrine — "no lane scopes a project's tests to the diff: whole or
not at all" — is overturned, and this is why. The doctrine defended census
guards (a catalogue sweep notices what the diff did NOT touch). Its measured
cost was ~5 of the 7 mutex minutes per PR, on every PR, paid by every session
queued behind it; its benefit was a census red surfacing at `land` instead of
at the next health run, ≤ 2 h later at target cadence. The census guards do
not disappear: they run whole in health, every batch, and a census that costs
seconds rides the lane anyway (issue #4963). What ADR 0104 §3 keeps is
fail-closed admission: a path no rule places still forces `full`. ADR 0136 §5
(fixed partitions as the one permitted narrowing) is subsumed — partitions
remain how projects are organised, not the limit of what a lane may skip. ADR
0131's own exemption for `check:ui` becomes the general rule rather than the
exception.

**Amended by § 15 (issue #6992)**: the reached files are the run, however
many — no count switches it to the whole project.

### 3. Health-only guards grow by cost — ADR 0136 / issue #4963 amended

The ≤ 10 s lane budget is unchanged. Above it, three more guards join
`HEALTH_ONLY_GUARDS` with their measured costs: the **bot fast lane** (the
byte-identity pins that red on base drift, 29 of 34 lane reds), `check:bundle`
and `check:convex-bundle`. `check:convex-heap` leaves `HEALTH_SCRIPTS` for a
`maintenance` script run by hand.

**Amended by § 13 (issue #6943)**: the bot fast lane is tiered by the measured
cost of each FILE, like every other guard — not by suite membership.

### 4. `full` is a placement, not a fallback

A `package.json` diff is `full` only when `dependencies`, `devDependencies`,
`engines` or `packageManager` change; a scripts-only change is `engine`.
`.claude/**` non-prose (hooks, settings, skill scripts) is `engine` with the
tooling test project; `tolaria.config.json`, `.nvmrc`, `.prettierignore`,
`.gitattributes` are `engine`. The lane fallback rate in `telemetry:latency`
is the acceptance metric (13 % on 2026-10-11, every row a path above).

### 5. `land` sheds what nobody in the session waits for

The pre-lock preflight (issue #4967 / #4992) is removed: every recent run
printed `preflight skipped`, and the lane under the mutex is the one gate. The
GitHub-bound post-merge steps — `gaps:sync`, grammar residue, release claim,
umbrella detach — leave `land` for an hourly `housekeeping` cron that walks
the PRs merged since its last run. `land` keeps the landing record, the
primary fast-forward, the scenario seed, telemetry ingest and the health
detach. `land` and `release` stay on the MacBook in every bench outcome.

### 6. Cadence — ADR 0136 §6 amended

Batch health fires at the **20th landing since the last GREEN, or 8 h after
the first un-healthed landing** (was 10 / 4 h, issue #5235; before that 5 /
2 h). At target throughput that is one full suite per ~2 h, instead of runs
fired by age for batches of 1–4 landings. A failed vitest project is re-run
once before RED (11 % of reds were flaky). The bot refresh (`bot:reach`,
`seed:bot-findings`, `gaps:sync`) leaves health for a nightly cron; the
robustness and pick-agreement audits run weekly.

### 7. `check:ui` owed by glob — ADR 0131 amended

A `src/**` diff owes a walk only when it touches a stylesheet, a layout, an
overlay/portal, a z-index or a scroll-container file (a tested list in the
scope module). Otherwise the PR body says `no walk owed` and `land` accepts it.
What a walk covers when owed is ADR 0131's scoper, unchanged; `check:ui --all`
stays a release step (ADR 0131 amendment of issue #5378).

### 8. Session admission — ADR 0136 §7 amended

`sessions.cap` is **5 per machine**: the measured 3.0 PR/h at five sessions is
the default, not an escape hatch. The LLM cost per session is ingested into
telemetry so the API rate limit becomes a measured risk, not a surprise
`rate-limit` stop; `telemetry:latency` gains PR/h per machine and the land
mutex p50/p90.

### 9. Topology B' and the shared verdict

The MacBook keeps LLM sessions, `land` and `release`. The Huawei takes
everything nobody waits on: batch health, the nightly crons, the audits, the
`check:ui --all` release walk, against a self-hosted Convex deployment of its
own (ADR 0139's self-hosted path; scenario seeds stay on the MacBook's
deployment). The health verdict (GREEN / RED / infra, sha, step, machine, log
pointer) goes through a **verdict store** with two backends — the local file
of today and a **GitHub commit status on the gated sha** (`context=health`,
`context=ui-walk` for the advisory walk). `queue:plan`, `land`'s RED gate, the
loop's stop and `health:fix` read through the store on both machines; the
backend is configuration in `tolaria.config.json`. The Huawei runs a systemd
timer that polls `origin/<base>`, applies the cadence rule (the same pure plan
function) and writes the verdict; it never claims, lands or seeds.

The Huawei also owns the two crons: `tolaria-housekeeping.timer` (hourly,
`bun run housekeeping`) and `tolaria-nightly.timer` (nightly,
`bun run health:nightly`), units in `scripts/runner-units/` and install steps in
`docs/guides/huawei-runner.md` § The crons (issue #5592).

**RED across machines.** A RED on tip T blocks new picks on both machines and
refuses non-repair landings (`--red-ok` stands, issue #4964); in-flight PRs
land. A second RED on the same lineage stops the loop and notifies the owner.
A stale verdict (no verdict on any tip gated within `MAX_PENDING`) makes the
MacBook run one local health and notify. The Linux walk is advisory until a
calibration run reports identical Floors cell by cell. `release` re-proves the
exact tip on the MacBook as today — ADR 0116 is unchanged.

### 10. `docs:ship` pays the heavy mutex

CLAUDE.md said "seconds, no lock". `check:docs` is seconds and takes no lock;
the MERGE `docs:ship` performs runs inside `gate.ts heavy` (issue #2537) and
queues behind every `land` and health run — 8+ min on 2026-10-11. The
resident line now says so. The ticket that makes the lock-free reading true is
issue #5469: landing becomes asynchronous, one `land-runner` on the MacBook
merges, and `docs:ship` goes through the same runner.

### 11. The `full` lane's bot half is scoped by the import graph — amendment of issue #6149

`full` stays `check:pr` verbatim EXCEPT its bot half. Before, every `full`
diff paid the whole bot fast lane (352 files, ~122 s median at `land`) inside
`check:guards`, whatever it touched, while `engine` and `skin` ran none. The
reach of one changed file over the bot tests is lopsided: core engine modules
(state, card types, the interpreter, SBA, combat, the registry, any card set)
reach 94–95 %, `evaluate` 75 %, `search` 60 %, `game.ts` 7 %, a `src/`
component 0 %; over 328 non-docs commits from 2026-10-06, ~64 % reach under
10 % of the bot tests and 33 % nearly all.

So the lane runs `check:pr:app` — `check:pr` with `check:guards:app` in
`check:guards`' place, both pinned text-for-text to the scripts they cut — and
then ONE `vitest(bot)` step over the `bot-node` / `bot-dom` files the §2 walk
reaches (`botTests` mirrors the two projects, pinned file by file), with the
same `CENSUS_TESTS` admission for a bot test that reads its corpus through
`fs`. It runs the bot fast lane **whole** when a path is a Bot input — under
`BOT_GLOBS` or in the Bot hash, where the Bot doctrine owes the whole lane and
a budget or a term moves pins no import edge points at — or forces `full` on
its own (dependencies, test/type/build configuration, the vitest setup files
the walk never enters, an unrecognised path). Nothing reached is a skip line
naming health. The walk costs ~1.5 s, and only a `full` diff that touches no
Bot input pays it.

§3 held for `engine` and `skin` when this was written: their bot half was
health's, because the byte-identity pins red on base drift there. § 13
replaces that with admission by measured cost. A `full` diff already owed the
bot lane; this amendment narrows what it owes to what it can break, which is
§1's rule. What would change the answer: health REDs on bot tests the scoped
half skipped, landing after landing — the fix is a `CENSUS_TESTS` row or a
wider force-whole predicate, never the whole lane back on every `full` diff.

### 12. A single bot pin may ride `engine` as a cheap guard — amendment of issue #6545

§3 sends the bot fast lane to health; it does not send every bot FILE there.
A `bot-node` file that pins what an `engine` diff moves, and that only that
diff can move, is admitted ONE file at a time as a `CHEAP_GUARDS` row with its
own command: `blade-index` (issue #5940) and `search-cost`, the ISMCTS
cost-counter pin. PR #6509 changed the rollout's land play under
`convex/gre/**`, its `engine` lane never ran the pin, and the base went RED.
The pin is not base-drift-prone in §3's sense: every `convex/{gre,cards,oracle}/**`
landing runs it, so the base cannot drift under it unseen.

Its cost is the owner's explicit exception to the ≤ 10 s budget (2026-10-23):
4.4 s wall at load ~6–8 on the MacBook, ~22 s wall warm on the Huawei, where
`blade-index` measured ~18 s against its recorded 1.9 s. What would change the
answer: lane wall time on the Huawei that this row visibly lengthens across
landings — then the fix is a cheaper pin (fewer positions, a smaller budget),
never dropping it back to health alone.

**Follow-up, issue #6559 (owner, 2026-10-24): the Weight Fit guard rides too,
as one test.** The same PR #6509 moved the verdict features, so the committed
`DEFAULT_EVAL_WEIGHTS` stopped being the fit of the registry plus the Verdict
Lock; that `bot-node` guard ran nowhere before health, and the hosted
advisory run skips it (`CORPUS_EXCLUDED`), so it surfaced as a second RED
(issue #6558). Of the two placements — a `CHEAP_GUARDS` row, or health-only
with `health-early` running it — the owner chose the row: `eval-weights-fit`,
admitted by every fit input (`search-cost`'s trees, `convex/verdictStore*.ts`,
`data/verdicts.lock.json`, `scripts/lib/{verdict-pack-cache,verdict-store,corpus-exclusion}.ts`;
`data/catalogue/*` is base-written, never in a PR diff, ADR 0157), running ONLY
the reproducibility test by `-t` filter, never the file's contract half. Cost:
9.8 s wall at load ~11 on the MacBook (the fit itself 4.1 s; the whole file
12.4–16.2 s), at the ≤ 10 s budget's edge; the Huawei figure is owed. It is
self-hosted only by nature — the pack cache lives on the gating machines.
What would change the answer: the same as `search-cost`'s, and a refit
(`verdicts:promote` or by hand) still owes the whole bot suite, since other
pins snapshot evaluation values this guard does not see (issue #6564).

### 13. Every scoped code lane admits the reached bot files by measured cost — amendment of issue #6943

§3 tiered the bot fast lane by SUITE: no `engine`, `skin` or `cards` lane ran
a `bot-node` / `bot-dom` file the §2 walk reached, whatever it cost. The tier
rule this record states everywhere else is COST (§1, issue #4963), and the
mismatch kept landing on the base: PR #6849 changed `mechanicsRegistry.ts`,
which `creatureKeywordBonus.bot.test.ts` imports; the walk reached it and
`pickRatings.bot.test.ts`, two table censuses of milliseconds, the suite rule
excluded both, and the base stood RED for 2 h+ with 30 PRs `queue:held`
(2026-10-25). Each earlier RED of the class was closed by admitting ONE file
(§12, the `ui-census` row of PR #6074); the next came from its neighbour.

**The rule.** Every scoped code lane runs the bot files the diff reaches
(`botRelatedTests`: §2's walk and `CENSUS_TESTS` admission, as §11's bot half)
whose measured cost is at most `laneBotBudget.perFileS`, CHEAPEST FIRST, until
the admitted sum would pass `laneBotBudget.totalS` (`tolaria.config.json`,
config, not literals: 5 s and 10 s — the guard budget of issue #4963). A
reached file over its budget, past the lane's, or with no measurement yet is
NAMED in a skip line with its cost — never dropped silently. A hub edit
(`mechanicsRegistry.ts`, `cards/types.ts`, `gre/state.ts`) reaching most of
the suite has no `WHOLE_PROJECT_AT` switch: the budget decides, and the
censuses, being the cheapest files, always make it in. The files a §12 cheap
guard runs whole, and the `cards` lane's `bot[cards]` partition, are left to
those steps.

**The measurement.** Health's duration reporter (issue #5484) also writes,
for every bot file, its wall — environment, prepare, collect, setup and tests
summed, since a census's cost is its import. `bun run bot:costs` derives
`data/bot-test-costs.json` from the newest `laneBotBudget.medianOfRuns` sealed
health runs: per file, the median of its passed walls. Committed, so the lane
reads it offline and the plan stays a pure function of the tree; refreshing
it is a data PR. Seeded 2026-10-26 from one bot fast lane run on the MacBook
(387 files, 179 s, load 8→29): median file 17 ms, 345 files ≤ 2 s, 24 files
over 5 s (the blade, the sweeps, the ISMCTS searches) — health's, now by
their measured cost, declared.

**Measured** (MacBook, load 4–5, the lane's `vitest(bot)` step alone):
PR #6849's diff 295 files admitted, 8.5 s wall; PR #6562's 291 files, 8.6 s;
PR #5868's 53 files, 9.5 s. The per-file walls are amortised (the bot
projects run `isolate: false`), so the step's wall is the import of the first
file per worker plus the sum — inside the 10 s budget on all three. So
`totalS` bounds a sum of WARM marginal costs, not the step's wall; the wall
is what the three measurements above show. A bot file the PR itself adds has
no row until the next refresh — see the amendment below (issue #6999). Replay:
PR #6849's two censuses are planned; PR #5868's red file runs as §12's
`blade-index`; PR #6562's `botReachLibraryPut.bot.test.ts` (2.3 s) is named
past the lane budget with its cost.

**What would change the answer**: a lane red on an admitted bot file that the
base reds too (a byte pin drifting under the base, §3's original concern) —
then the fix is that file's own cost tier (a `CHEAP_GUARDS` exclusion), never
the suite back to health; or lane wall time this step visibly lengthens on the
Huawei — then a smaller `totalS`, measured.

**Amendment (issue #6999): presumed cost and a daily refresh.** The table was
refreshed by hand and seeded once (2026-10-26), while 41 new `*.bot.test.ts`
files landed in 7 days (59 in 14, 121 in 30): every one was `unmeasured` and
ran only in health — the class behind PR #6849's RED, back at ~6 files a day.
Two changes. (a) _Presumed cost_: a reached file with no row is admitted AFTER
every measured file that fits, at a presumed cost of `laneBotBudget.perFileS`,
by path, while `totalS` has room; the plan's `bot:` line marks the admitted
ones ("presumed 5.0 s, no row yet"), and one that does not fit stays named in
the `:unmeasured` skip line. (b) _Refresh_: `bot-costs-refresh.yml` runs
`bun run bot:costs:refresh` DAILY (04:30 UTC): `bot:costs --refresh` over the
newest `medianOfRuns` sealed health runs, a data PR handed to the queue only
when a row changed, quiet while an earlier `chore/bot-costs-refresh-*` PR is
open. It runs on `host:macbook`: health's gate runs on the `lane` runner, the
MacBook's (ADR 0160), and the reporter writes its walls to that machine's
primary checkout (`.claude/telemetry/health/durations/`, issue #5484) — the
job's worktree reaches them through `primaryCheckout()`. Any other host finds
no sealed run and stops quietly.

### 14. The mixed diff is scoped; `full` is `check:pr` verbatim — amendment of issue #6989

ADR 0136 §3 kept a diff spanning `src/**` and `convex|scripts|data/**` in
`full`: `check:pr` verbatim, i.e. whole-repo `format:check` (55 s cold),
whole-tree `cr:lint`, both bundle builds and every app vitest project. Over
the 50 green queue lanes whose `lane.json` was still downloadable on
2026-10-26 (2026-10-25 → 26) that was 17 lanes, all of them the mixed case,
`check:pr:app` alone 639–2206 s — health under another name, run
again by health minutes later.

**The rule.** The mix is the `engine` lane (`laneFor`): the whole type-check,
every guard reading `data/**`, `check:convex-bundle`, `cr:lint`, the cheap
guards, the bot files admitted by cost (§13), and ONE `vitest(related)` run
over the `node-engine`, `node-tooling` AND `dom` tests the §2 walk reaches. An
engine diff with no `src/**` path still leaves its reached `dom` tests to
health. What no import edge reaches is health's (§2). `full` is left to the
paths that force it on their own — `FULL_PATTERNS` (the dependency set, a
lockfile, build/test/type/lint configuration) and anything unrecognised — and
is `check:pr` verbatim again: §11's scoped bot half had only the mix to scope,
so its bot step runs the bot fast lane whole. A diff that can move a bundle
budget (`package.json` dependencies, a lockfile, `vite.config.*`) is one of
those paths, so it still runs `check:bundle` and `check:convex-bundle` inside
`check:pr:app`; a scripts-only `package.json` is `engine` and moves no budget.
The `check:ui` receipt is untouched: `land` owes it by the `src/**` paths
whatever the lane (§7, issue #5459). A card definition in the mix is proven
by the walk, as beside any engine path, not by the `cards` lane's fixed
partitions.

**Measured.** Before: the queue lane's own `lane.json` (artifact
`queue-lane-json`, 2026-10-25). After: the new plan run on the MacBook
(2026-10-26, load 14–24, higher than the runner's), on the PR's own file set
over today's tree — #6874 as the revert of its merge reapplied, #6876 and
#6827 as a one-line touch of each of their files (their reverts conflict).

| PR    | files | before (`full`) | of which `check:pr:app` | after (`engine`) | `vitest(related)` |
| ----- | ----: | --------------: | ----------------------: | ---------------: | ----------------: |
| #6827 |     8 |           749 s |                   690 s |            119 s |              69 s |
| #6876 |     8 |           685 s |                   639 s |            226 s |             195 s |
| #6874 |    14 |           834 s |                   656 s |           694 s¹ |             549 s |

¹ #6874 edits `convex/gre/state.ts` and `cards/types.ts`, hubs past
`WHOLE_PROJECT_AT`: `vitest(related)` runs `node-engine` and `dom` whole —
issue #6992's shape, not this lane's. The run ended on a red
`check:issue-log-comments` (this PR's own comment, fixed before landing), one
~5 s step short of the plan.

The other 14 `full` lanes of the window (all of them the mix) paid
`check:pr:app` 659–2206 s.

**Order.** It landed after health stopped waiting on the derived-state replay
(issue #6990, ADR 0159) and after §13 (issue #6943), so the window between a
landing and health finding what the lane no longer runs is one batch, and the
RED ladder's revert-first (ADR 0158 §3) closes it.

**What would change the answer**: health REDs, landing after landing, on a
test a mixed diff's walk did not reach — the fix is the walk (a
`CENSUS_TESTS` row, an edge `lib/test-reach.ts` misses), never `full` back on
the mix.

### 15. A scoped run is the reached files, never the bare project — amendment of issue #6992

Until issue #6992, `pushRelated` (`scripts/check-lane.ts`) ran the named
projects WHOLE past `WHOLE_PROJECT_AT` = 400 reached files. The constant
guarded an argument length — the run is one `sh -c` string, and Linux caps
one argument at 128 KiB (`MAX_ARG_STRLEN`) — not cost, yet past it every file
of `node-engine` and `node-tooling` ran, reached or not. Over the 14 `engine`
lanes of 2026-10-24 → 25, 10 ran whole (349–557 s) and 4 scoped (132–211 s).

**The rule.** `vitest(related)` runs exactly the files the §2 walk reaches.
The one limit is the command's length: past `FILTER_BYTES_PER_RUN` (64 KiB of
quoted filters, half the argument cap) the files split into consecutive runs,
`vitest(related) 1/N` … `N/N`, each naming only the projects its own files
belong to. No reach, however large, plans a bare `--project` command; the
`node-tooling` admission (a non-module tooling path, §2's one whole
exception) is unchanged. `land:ready`'s pre-queue keeps what the bare
command used to tell it: a reach past `PRE_QUEUE_RELATED_MAX` = 400 files is
minutes, so every chunk is skipped there as the runner's to pay
(`scripts/lib/pre-queue-steps.ts`). Tiering the reached node files by
measured cost is §13's rule over §13's table, a later step.

**Measured.** Before: the queue lane's `lane.json` (artifact
`queue-lane-json`, 2026-10-25). After: the new plan's `vitest(related)` on
the PR's file set over today's tree, through `gate.ts light` as the lane runs
it, on the MacBook (2026-10-26, load 3–13).

| PR                               | reached |                    before |         after |
| -------------------------------- | ------: | ------------------------: | ------------: |
| #6982 (`data/**` re-pin)         |     505 | 355 s (whole, 2 projects) | 244 s (1 run) |
| #6868 (hub: `convex/gre`, cards) |   1,324 | 349 s (whole, 2 projects) | 293 s (1 run) |
| #6899 (ordinary `convex/gre`)    |     329 |            211 s (scoped) | 222 s (1 run) |

The hub's reach is the suite itself, so its gain is load, not scope; the
ordinary diff's plan did not change (noise). The re-pin is the shape the
issue named: 505 files instead of every file of two projects.

### 16. A guard above seconds may gate landing off the owner's machines — amendment of issue #9361

§1's "a PR owes at landing only what costs seconds" kept the blade robustness
audit (`blade:robustness`, issue #4875, ~16 min of search over every `must`
entry) in the health batch. A search change that left a `must` entry
noise-pinned landed green and reddened the base at the next batch (revert
first); on PR #9172 the audit was run by hand after hand-off and the PR had to
leave the queue meanwhile.

**The rule.** A guard above seconds MAY gate landing when all three hold: it
runs off the owner's machines (GitHub-hosted, no secret, read-only token,
`persist-credentials: false`, so a fork PR never reaches them), it runs in
parallel with hand-off (no pass waits on it, hand-off still ends at
`ready-to-land`) and only on the diffs its predicate selects (a diff the
predicate rejects reports the check green without running the work, so the
queue condition is uniform).

**First user.** `.github/workflows/blade-robustness.yml`: `plan` reads the
health trigger (`scripts/lib/health-robustness-trigger.ts`, one predicate) on
the PR's merge ref — FULL, INCREMENTAL or NONE; four `shard` jobs run the
audit's own `robustness.shard-N.spec.ts` files (same scope as health would run
for the diff); `verdict` is the check `blade-robustness`, a `queue_conditions`
entry of `.mergify.yml`. A finding reds the check and the run summary names
the entry and leg. The queue's draft reports green at once: the audit was
proven on the PR's own head. The audit stays in health too (the engine
residual of the trigger, tips merged without a PR). The `lane` runner is never
loaded; the lane (§1's seconds budget) is unchanged.

**Cost.** Hosted, 4 shards in parallel, billed to nobody (public repository);
the machine-seconds the owner's runners pay are zero. A FULL audit's wall time
is the slowest shard of the ~16 min serial total; the first runs' measured
wall time is not recorded here yet.

## Consequences

- **Overturned / amended records.** ADR 0104 carries a superseded-by note;
  ADR 0136 and ADR 0131 carry an amendment pointer to this record. ADR 0136's
  numbers (cap 3, 10 landings / 4 h, `node-engine` whole in the `engine`
  lane) are history, not norms.
- **CLAUDE.md § Quality gates and `docs/agents/quality-gates.md`** are
  rewritten to the scoped lane, the 20 / 8 h cadence, the health-only guards
  by cost, the shared verdict and topology B'; the "knee at 3" derivation is
  replaced by the per-machine PR/h row.
- **Residual risk, stated plainly.** A census guard the diff cannot reach
  (a catalogue sweep, a barrel-mock drift, a `dom` layout guard) reds the base
  tip at the next health run instead of refusing the PR — ≤ 20 landings or 8 h
  later, fixed forward under ADR 0116's RED marker. At 10/h that can be a
  handful of landings on a red tip before the verdict arrives; the owner
  accepts it (user story 20 of PRD #5454): block new picks, let in-flight
  landings finish, repair fix-forward, never revert seven PRs.
- **Tests pin plans and verdicts, never timings**: the lane plan per diff
  (`check-lane.test.ts`), the cadence decision (`health-cadence.test.ts`), the
  store round-trip (`health-verdict.test.ts`), the owed-by-glob predicate
  (`ui-scope.test.ts`). Wall-clock claims go to `telemetry:latency`.
- **Acceptance is measured**: land mutex p50 ≤ 3 min and ≥ 4 PR/h on the
  MacBook after Phase 0 (issues #5456–#5460, #5464); ≥ 5 PR/h per machine over
  a 24 h window after Phase 1 (issues #5461–#5471). The API budget is the
  binding constraint behind the machines — a `/next-ticket` session measured
  ≈ 12.8 M cache-read tokens on 2026-10-11 — and asynchronous landing (issue
  #5469) is the first lever on it.

## Measured after Phase 1

Issue #5471 closes the rollout. Each row is filled when it is measured.

### Walk calibration, 2026-10-14

Both machines ran `check:ui --all` on the same tip, `aa0a38197638`, which the
Huawei's health runner had gated GREEN.

| Machine          | Result                                                     | `verdict-sha256` |
| ---------------- | ---------------------------------------------------------- | ---------------- |
| MacBook (darwin) | PASS, 68/70 surfaces measured, 2 declared unwalked (#3506) | `0e5ba6d8a77d…`  |
| Huawei (linux)   | PASS, 68/70 surfaces measured, 2 declared unwalked (#3506) | `0e5ba6d8a77d…`  |

`bun run ui:calibrate <macbook> <linux>` reported
`identical — 340 cell(s), 0 divergent` and exited 0, so `ui-walk.gating` is
now `true` and a Linux walk gates the health verdict (§ 9).

There are two caveats. The MacBook backend served the primary checkout's
functions at `00aebfc4`, not the tip's; the Huawei served the tip. The Huawei
walk needed `--parallel=2`, because at the default five lanes the lane
account's sign-in fails under load (auth backend, not a Floor). The run took
1637 s.

### Throughput, 24 h window

Still owed (issue #5471, step 4): PR/h per machine, land mutex p50/p90, health
mutex min/day and attempts/PR from `bun run telemetry:latency` after 24 h of
`loop:afk` on both machines.

## Alternatives considered

- **Topology B — every gate on the Huawei.** Rejected: at ~0.35× multi-thread
  a lane is 7–9 min and the whole pipeline lands ~5/h; `land` stays on the
  fast CPU in every bench outcome.
- **A paid remote runner** (GitHub Actions minutes, a VPS). Rejected: the same
  Convex reachability problem as the Huawei, €30–170/month; revisit only if
  the Huawei saturates.
- **Keep ADR 0104, cut elsewhere.** Rejected by the numbers: the whole-project
  doctrine was ~5 of the 7 mutex minutes per PR, and no other cut reaches the
  3-minute budget.
- **Health after every landing / a heavier `land`.** Rejected again — ADR 0116
  and ADR 0136 already measured it (213 mutex-minutes a day, 19 % RED mostly
  from contention).
- **Changing what `release` proves, the review round, proof-of-failure or the
  preset-scenario prose.** Out of scope: model time is 5 min median and not
  the bottleneck; green-at-release stays whole.

## What would change the answer

A health RED rate that climbs because the scoped lane misses what whole
projects caught, measured as REDs per landing over a window, would argue for
widening ONE guard's lane admission (issue #4963's rule: if it costs seconds,
it rides) — not for restoring whole projects. A Huawei `test` step over 40 min
on the bench leaves health on the MacBook and sends only the crons away (§ 5
of the bench brief). An API rate limit hit at the target cadence changes the
session, not the gates: asynchronous landing, context diet, a second account.

## Amendment (2026-11-04, issue #5657) — the names above are retired; §8 is gone, §9 is superseded

**Stands**: the throughput target and "a PR owes at landing only what it can break
and what costs seconds", with the lane scoped by the import graph. **§8 is retired**:
`sessions.cap` and `--no-cap` were deleted (PR #7503, PR #7519); see ADR 0136's
amendment. **§9's topology is superseded** by ADR 0156 and ADR 0160: both machines
run `pass` and `maint` runners, the one `lane` runner (`queue-lane`, health's
`gate`, `release`) is the MacBook's, and health no longer runs on the Huawei's
timer. **§10**: `docs:ship` hands its PR to the queue; no mutex remains to pay.
`land`, in this text the merger, is now `queue-lane` and Mergify.
