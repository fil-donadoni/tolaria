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
| 3   | `check:ui --all` completes on Linux Chromium                                    | **Yes, in 21–22 min.** Two Floors differ from macOS, both explained; one more not measured on macOS (§ 3)        |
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

| Surface               | Linux (hosted)                                               | macOS                                                                                                                                                                                 | Cause                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deck-detail`         | UNWALKED: no deck heading                                    | PASS, 6 viewports (`ui-batch` [48779567671](https://github.com/fil-donadoni/tolaria/actions/runs/48779567671), `macbook-lane-1`)                                                      | **Data, not the platform.** The walk opens `/decks/mono-red-burn`, a `presetDecks` row the long-lived deployments carry; no seed writes it on a fresh one |
| `deck-builder-basics` | UNWALKED: no basic-lands sheet                               | UNWALKED, same run                                                                                                                                                                    | **Not Linux:** unreachable on macOS too                                                                                                                   |
| `dlg-card-search`     | FAIL, 5 viewports: `axeCritical 1` (`aria-valid-attr-value`) | **Not measured.** No `ui-batch` walk of the last 60 reached it; two hand walks on the MacBook failed before the first cell (load average 42–65, account creation past its 10 s limit) | An attribute value in the DOM, read by the same Playwright Chromium build on both platforms: most likely not the platform, unconfirmed                    |

So no Floor is shown to differ because of Linux. Two findings for **issue
#12435** (nightly walk): the walk's fresh deployment must seed what the
surfaces open (`mono-red-burn`, or the surface moves to a slug `seed:preset`
writes), and `dlg-card-search`'s axe finding is a real defect or a Linux one,
to settle with `bun run check:ui --surface=dlg-card-search` on an idle
MacBook.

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
