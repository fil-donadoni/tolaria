# Pipeline reset: the four unmeasured assumptions (issue #12422)

> **Measured at `e5b580bff` (2026-12-11).** The tree measured is the base
> tip `e5b580bff` plus `.github/workflows/pipeline-probe.yml` alone (probe
> heads `58fb19d5d`, `b423d0a81`, `35caec93d`), on GitHub-hosted
> `ubuntu-24.04` runners (4 vCPU, 16 GB). No job ran on a self-hosted runner.
> **Every number below is as of that tree, those runners and that day.**
> Slice of PRD issue #12421, ADR 0191 § 10 ("before the cut one ticket
> verifies what was never measured").

The runs, all from `.github/workflows/pipeline-probe.yml`, started by hand
(a push to `probe/pipeline-probe`; a dispatch needs the file on the default
branch, so the first runs could not be dispatches):

| Run                                                                             | Head        | What it adds                                                  |
| ------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------- |
| [48821216496](https://github.com/fil-donadoni/tolaria/actions/runs/48821216496) | `58fb19d5d` | first run; `check:ui` refused (branch name, § 3), suite timed |
| [48822276834](https://github.com/fil-donadoni/tolaria/actions/runs/48822276834) | `b423d0a81` | checkout on the base branch's name: both walks ran            |
| [48825922238](https://github.com/fil-donadoni/tolaria/actions/runs/48825922238) | `35caec93d` | suite with the whole history: no red test left (§ 4)          |

## Verdict up front

| #   | Assumption (ADR 0191)                                                           | Answer                                                                                                           |
| --- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1   | Local Convex backend with seeded data on a hosted Linux runner, browser logs in | **Yes.** Functions live **12–18 s** after `convex dev --local` starts; sign-in, lobby and board walked green 2/2 |
| 2   | Mergify batches on the current plan                                             | **Yes, by the owner's reading of the plan page; not yet proven by Mergify** (§ 2)                                |
| 3   | `check:ui --all` completes on Linux Chromium                                    | **Yes, in 21–22 min.** No Floor differs because of Linux; one real defect found (§ 3)                            |
| 4   | Full suite after a refit, sharded, on hosted runners                            | **Yes, all green.** Wall **25–39 min at 4 shards**; 8 shards is no faster (§ 4)                                  |

## 1. A local Convex backend with seeded data on a hosted runner

**Yes.** `CONVEX_AGENT_MODE=anonymous bunx convex dev --local --typecheck
disable` needs no Convex login and no cloud project: it downloads the
backend binary, writes `.env.local` and pushes the functions.

- **Start-up: functions ready 12.3–18.0 s** after the command starts (six
  starts across the three runs: 12.3, 13.5, 13.8, 13.9, 17.5, 18.0 s). The
  step that waits for it took 16–23 s.
- **Auth:** a fresh deployment has no session keys; a throwaway RSA pair set
  with `convex env set JWT_PRIVATE_KEY / JWKS / SITE_URL` takes 1–2 s.
- **Seed:** `seed:preset --all` 27–41 s, **45 of 50 lists** (5 not yet
  playable, the same filter as production).
- **Browser:** `check:ui --surface=auth-sign-in,lobby,game-board` signed up
  and in its own accounts, seeded its scenarios and walked **16 of 16 cells
  green** twice, 122 s and 167 s wall (about 30 s of it a `vite build`). Playwright's
  Chromium with its Linux dependencies installs in 21–41 s.
- **Whole job, checkout to verdict: 5.3–6.6 min.**

One console error on one run: `decks:list` hit the 1 s query limit once
(`Function execution timed out (maximum duration: 1s)`) while six viewports
loaded at once. The walk retried and passed; a browser smoke that fails on the
first console error would have been red. **Issue #12426** (browser smoke) owes
a tolerance or a retry for that class.

## 2. Mergify batch mode on the current plan

The owner read the plan page (2026-12-11): the organisation is on Mergify's
**free plan**; the upgrade page lists Merge Queue among the paid plan's
additions, and batch mode has no line of its own. The queue already runs on
this plan, so the owner concludes batches are included. Mergify's own pages
say it is free for open-source projects, without a feature table for that
case.

**Not yet proven.** The proof is Mergify's configuration check accepting a
`batch_size` above 1 with `batch_max_wait_time` on a PR that changes
`.mergify.yml`, which is the cut's own change (**issue #12433**). Fallback if
it is refused: Mergify stays at `batch_size: 1` and the Batch Gate runs on
every PR as its merge check (the PR-head gate alone, a few minutes each,
serial); issue #12433 then drops the batch job and keeps the browser smoke on
each PR, or the owner buys the plan that has batches.

## 3. `check:ui --all` on Linux Chromium

**Yes: it completes, 456 cells in 1,333 s and 1,259 s** (two runs,
identical verdict), at 2 of 6 viewports in parallel on 4 vCPU (the walker
sizes itself), machine load 2.0–2.9. Fixed floor 46 s (`vite build` 27–31 s).
Whole job, checkout to verdict: 24–26 min.

Verdict: 439 PASS, 5 FAIL, 2 UNWALKED, 2 surfaces declared unwalked (issue
#3506). Against the macOS walks of the same day:

| Surface               | Linux (hosted)                                               | macOS                                                                                                                            | Cause                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deck-detail`         | UNWALKED: no deck heading                                    | PASS, 6 viewports (`ui-batch` [48779567671](https://github.com/fil-donadoni/tolaria/actions/runs/48779567671), `macbook-lane-1`) | **Data, not the platform.** The walk opens `/decks/mono-red-burn`, a `presetDecks` row the long-lived deployments carry; no seed writes it on a fresh one |
| `deck-builder-basics` | UNWALKED: no basic-lands sheet                               | UNWALKED, same run                                                                                                               | **Not Linux:** unreachable on macOS too                                                                                                                   |
| `dlg-card-search`     | FAIL, 5 viewports: `axeCritical 1` (`aria-valid-attr-value`) | FAIL, same 5 viewports, same rule (hand walk on the MacBook at `b0118693c`, 2026-12-12, load 3.2)                                | **A real defect, not the platform:** the search input's `aria-controls` names a list the overlay renders only with rows (issue #12459)                    |

So no Floor differs because of Linux. One finding for **issue #12435**
(nightly walk): the walk's fresh deployment must seed what the surfaces open
(`mono-red-burn`, or the surface moves to a slug `seed:preset` writes).
`dlg-card-search` fails on macOS too, a defect of the overlay filed as issue
#12459.

## 4. The full suite on hosted runners, sharded

**Yes.** `test:app`, `test:bot`, `test:blade` (`BLADE_TIER=must`), each with
`--shard=i/N`, under `scripts/gate.ts`'s worker caps, after one
`bot:refit --derive`. Totals at N=1: **app 2,982 files / 43,477 tests, bot
699 / 7,525, blade 24 / 789**. Run 3 (whole history) is green in every shard.
Runs 1–2 checked out one commit, and `cr-citation-ledger.test.ts` failed there
asserting nothing: it reads the merge-base tree out of the object store. A
hosted health job owes `fetch-depth: 0`.

The wall of N shards is the refit job (42–49 s) plus the slowest of the N
jobs after it (each from checkout to last step), to the nearest minute:

| Shards | Run 1  | Run 2  | Run 3  |
| ------ | ------ | ------ | ------ |
| 1      | 88 min | 60 min | 61 min |
| 2      | 52 min | 42 min | 64 min |
| 4      | 39 min | 29 min | 25 min |
| 8      | 34 min | 33 min | 26 min |

- **The blade sets the floor.** `blade.shard-0…3.spec.ts` are four files of
  ~180 tests each, and each runs 17–28 min alone on a hosted runner
  (`blade.shard-1` 1,027 s, `blade.shard-2` 1,661 s in run 1). At N=4 two of
  the jobs hold two blade files each, and `test:blade`'s `light` cap (two
  vitest workers) runs them side by side, so those jobs already take as long
  as their slowest file, the same as at N=8. At N=8 the four jobs holding a
  blade file take 21–33 min and the other four 4–7 min. A shorter wall needs
  the blade split finer (more `blade.shard-*` files), not more runners.
- **Hosted runners vary by up to 1.5×** for the same shard: N=1 took 88 min
  in run 1 and 60 in run 2 (blade 3,449 s against 2,306 s), and N=2 took
  longer than N=1 in run 3.
- **The refit measured is the pins only.** No secret holds the Verdict pack's
  read key yet, so `bot:refit --derive` with the corpus excluded re-recorded
  the four pin files over the committed weights (13 s of vitest) and did not
  re-fit the weights. The fit's time on a hosted runner is not measured; the
  Bot job of the gate and Scheduled Health need that secret first (**issue
  #12433**, **issue #12431**).

For Scheduled Health every three hours (**issue #12428**): 4 shards, 25–39
min per run, well inside the interval.

### Scheduled Health's first run, and the blade split (issue #12635)

> **Measured at `5045a7a51` (2026-12-14)**, run 49241608112, the first
> `scheduled-health` run after the cut, four `suite` jobs on hosted
> `ubuntu-24.04`. The projection below is computed from that run's per-test
> times, not measured on a run of its own.

| shard | `test:app` | `test:bot` | `test:blade` | job wall |
| ----- | ---------- | ---------- | ------------ | -------- |
| 1/4   | 224 s      | 414 s      | 1,700 s      | 41 min   |
| 2/4   | 238 s      | 248 s      | 1,544 s      | 36 min   |
| 3/4   | 156 s      | 149 s      | 28 s         | 8 min    |
| 4/4   | 161 s      | 224 s      | 8 s          | 8 min    |

`--shard` put all four `blade.shard-N.spec.ts` on shards 1 and 2, two per
runner, run side by side by the `light` cap's two workers: 1,431–1,683 s
each. Everything else in the blade config took 30 s together.

The split that replaced it (issue #12635): twelve shard files
(`BLADE_SHARDS`), six `blade` jobs of two shard files each, the same two
workers. Summing that run's per-test times over the twelve index-modulo
slices gives 407–734 s of search per file, and a job's wall is its slower
file: 7–12 min of tests per `blade` job, plus ~2.5 min of setup (the 8-min
jobs above ran 5.5 min of tests). Eight files over four jobs would leave
the slowest at ~17 min of tests, ~20 min with setup. Splitting by the
entries' declared cost (iterations × seeds) instead of by index balances no
better: the declared cost correlates 0.29 with the measured time, and the
heaviest single entry is 289 s. The `suite` jobs keep 5–11 min of tests.
