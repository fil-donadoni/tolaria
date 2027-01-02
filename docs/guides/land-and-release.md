# Land and release

**The whole delivery path, in order: a worktree off the [base branch](#g-base-branch),
a short PR, the gate on its head, and Mergify merging it in a batch (or the
owner's `bun run merge:manual` for a PR the queue would refuse, issue #5952)
— and, when a human decides, `release`.** Seven commands.

```bash
cd "$(bun run --silent wt:new <N>)"   # 1. worktree off origin/<base>   (--fix for a bug)
…                                      # 2. the test first, seen failing; bun run proof on each new test
git add -A && git commit               # 3. commit
git push -u origin feat/issue-<N>      # 4. push
bun run pr:body-check --body-file /abs/body.md   # 5. every owed body line, in seconds
gh pr create --body-file /abs/body.md  #    base = the base branch (GitHub default), no --base
bun run land:ready <PR#>               # 6. hand off: derived state back, tsc, cr:lint --mine, ready-to-land
bun run gate:wait <PR#>                # 7. the gate on your head: 0 green, 1 red, 75 still running
```

A session ends at step 7, on the gate's green (ADR 0191 §5,
[GitHub pipeline](github-pipeline.md#gate)). The **Mergify queue** then takes
the PR into a batch, runs the same gate on the batch's draft and merges. A red
gate relabels the PR `land-failed`; `queue:plan` makes it a repair pick.

> **Since the cut (ADR 0191, issue #12433)** the full suite is not a
> landing's or a release's business: Scheduled Health runs it every three
> hours, files `health-red` issues and never holds
> ([github-pipeline.md](github-pipeline.md#scheduled-health)), and `release`
> is a fast-forward, a deploy and one check (issue #12434, [Releasing the
> base branch](#releasing-the-base-branch-to-production)).

```bash
cd /Users/filippo/code/mtg/tolaria     # the primary checkout, on the release branch
bun run release --dry-run              # what would move, nothing moves
bun run release                        # main fast-forwards to the base tip, the deploy, one check
bun run release --pick <sha>           # ship ONE base commit alone
bun run release --deploy-only          # push nothing: settle the deploy of main's tip, check the app
```

Branch names are not in this guide because they are not in the scripts either:
`tolaria.config.json` names the [base branch](#g-base-branch) (`staging` today)
and the [release branch](#g-release-branch) (`main`). Only
`scripts/lib/branches.ts`, `deny-guard.sh` and `gate-run.sh` read that file
(ADR 0116).

## Landing a change on the base branch

### 1. `bun run wt:new <N>`

Fetches `origin/<base>`, creates `../tolaria-issue-N` on `feat/issue-N`
(`--fix` → `fix/issue-N`), runs `bun run worktree:init` (node_modules,
`convex/_generated`, `.env.local`, the merge driver), prints the path on its
last line so `cd "$(…)"` works.

Why not `git worktree add` by hand: the primary checkout keeps the
[release branch](#g-release-branch) checked out, so a branch off its HEAD
starts every issue a release behind the [base branch](#g-base-branch) — and a
rebase conflict gets manufactured out of nothing.

Never write a versioned file in the primary checkout (`deny-guard.sh` § 0):
markdown included.

### 2. Implement

The test first, and seen failing (ADR 0191 §5). Then `bun run proof --break
<file>:<pattern> --test <path>` on each new test: it breaks the subject, sees
red, reverts. It is a tool — nothing reads its output. Targeted runs only:
`bunx vitest run <path>`; the full suites are blocked inside an issue
worktree by design.

### 3. Commit

`land:ready` refuses a dirty tree: a tree that is not committed is not a tree
the gate will see.

### 4. No pre-PR gate

Nothing runs between the commit and the PR. `bun run batch:gate --plan`
prints what the gate will run for the diff (`tsc`, the admitted guards, the
tests one import hop away, the Bot job when owed) and runs nothing;
`--job=types` runs the compile share locally, which `land:ready` does for
you. Formatting is never a gate: Prettier formats code and CSS at
commit (lint-staged), and nothing checks it (ADR 0191 §7).

No PR owes a browser walk: `bun run check:ui --surface=<ids>` is a tool for
looking at a change ([Browser verification](browser-verification.md)).

### 5. The PR

`gh pr create` targets the [base branch](#g-base-branch) because it is the
repository's default branch — no `--base`. The body is short — what changed
and why — and is a file at a literal path: `bun run pr:body-check --body-file
<path>` names every line it still owes, and `deny-guard.sh` § 9 re-runs that
check on `gh pr create` and denies an inline, stdin or unchecked body (issue
#10394). It owes: the `review:` line on a code PR, `Docs: <files>` / `Docs:
none (<why>)`, a `Convex I/O:` line when the diff reaches Convex data (ADR
0188), a `Lowering:` line when it adds a state field or a stack-object key
(ADR 0189), `draft:audit:` lines on a drafter diff, and — when the PR repairs a
test already red on the base — `Repairs: <test file> [> suite > test]`.

### 6. `land:ready <PR#>` — the hand-off

Rebases a branch the base outran, restores the derived state the base owns
(ADR 0157), runs the refusals still owed (`LAND_CHECK_NAMES`,
`scripts/pr-checks.ts`) and `bun run batch:gate --job=types` on the worktree,
refuses a head whose gate already concluded red, labels the PR
`ready-to-land` and moves the claim to `pr-open`. Red → nothing queued; fix it
in the session.

### 7. `gate:wait <PR#>` — the gate on your head

Polls the `gate` check of the PR's head for up to 480 s: exit 0 green, 1 red
(the red jobs named), 75 still running — re-run the identical command. Green
is the end of the session. The queue then admits the PR into a batch, runs
the gate on the batch's draft and merges
([github-pipeline.md § The merge queue](github-pipeline.md#the-merge-queue)).
A PR the queue refuses (one touching `.github/` or `.mergify.yml`) is merged
by the owner with `bun run merge:manual <PR#>`, which itself refuses a red or
missing gate. `deny-guard.sh` § 1 denies a hand-typed `gh pr merge`
everywhere; `TOLARIA_ALLOW_MANUAL_MERGE=1` is the per-command hatch for a real
recovery.

### The `housekeeping` cron — the GitHub-bound post-merge steps

`bun run housekeeping` (`scripts/housekeeping.ts`, ADR 0154 §5, issue #5457)
walks the PRs merged into the base branch since its watermark and runs the
GitHub-bound steps a merge owes:

1. `git fetch` + fast-forward of the primary checkout — refused (nothing
   processed) when it is not on the base branch, since `gaps:sync` pushes its
   allowlist write from there. A local `gaps:sync` commit whose push lost a
   race is dropped (`reset --keep`); the next sync re-derives it;
2. `gaps:sync` once for the batch, never `--band` (retired: a gap files under
   its kind's umbrella, issue #13737); if it fails — an allowlist write-back
   that did not reach the base branch included — the steps below still run
   and every PR of the batch is retried;
3. per PR, oldest merge first, for a branch naming issue N:
   `grammar:residue N --pr <PR#>` (holes it cannot file are logged for a
   human, never retried), the `in-progress` claim release on N,
   `umbrella:detach N`;
4. `umbrella:detach --sweep` once.

Merged PRs are listed by last update, newest first, until one older than the
watermark — a merge updates a PR, so none is missed however long it was open.
Every step is idempotent, so a second run with nothing new merged is a no-op.

`gaps:sync` now pushes to the base branch outside `land`, often from
the other machine. `land`'s merged-tip check (step 7 above) does not count
that one commit — the `gaps:sync` subject on a diff of `data/grammar-gaps.json`
alone — and still refuses any other foreign push.
Its state — the watermark, plus the PRs whose steps failed (retried each
run, given up loudly after 24 attempts) — is shared between the machines
(issue #5873): the `housekeeping` key of the git ref `refs/tolaria/state` on
origin, written with a compare-and-swap. The log, `housekeeping.log` under
the primary checkout's `.claude/telemetry/housekeeping/`, is this machine's.
The work happens in a throwaway worktree of `origin/<base>`, never in the
primary checkout. No shared state yet looks back 24 h (or reads the
machine's old `state.json` once); `--since <ISO>` moves the watermark back
for a backfill, `--dry-run` prints the plan and writes nothing. Exit 0 =
nothing to do or all done, 1 = something left to retry — and the owner is
notified, once per distinct failure.

It runs as the `housekeeping` job of `post-merge.yml` on a GitHub-hosted
runner, on every push to the base and hourly
([github-pipeline.md § post-merge](github-pipeline.md#post-merge)).

Until a PR's steps have run, its issue may still carry `in-progress`: that is
harmless, since the session cap counts OPEN claimed issues only.

## Releasing the base branch to production

`bun run release` — the `release` workflow's dispatch, or by hand with
`PRODUCTION_URL` and `PRODUCTION_CONVEX_URL` set (ADR 0191 §4, issue #12434). Vercel deploys the
[release branch](#g-release-branch) and only it, so this is the production
deploy. It runs no suite, no repair rounds and no health proof.

1. Fetches both branches. `--dry-run` prints the tip and the commit count and
   stops.
2. `git push origin <sha>:refs/heads/<release>` — a plain refspec, so git
   itself refuses a non-fast-forward. Never `--force` (`deny-guard.sh` § 2
   denies it for both configured branches). Same tip, or `--deploy-only`:
   nothing is pushed.
3. Waits for production (issue #11476): the `Vercel` commit status on the
   sha. `failure`/`error`, or 30 minutes without a terminal state, fails the
   run naming the deploy URL. A build that already failed is redeployed once
   through the Deploy Hook in `VERCEL_DEPLOY_HOOK_URL` (never printed).
4. Makes ONE request to `PRODUCTION_URL`: it must answer HTTP 200 with the
   app's page (`id="root"`).
5. Calls the public, unauthenticated `decks:list` on the production Convex
   deployment named by `PRODUCTION_CONVEX_URL` (issue #15504; one query, no
   write, no subscription). An error, a 30-second timeout or an empty list is
   red; a dropped or slow answer is retried twice, 5 s apart, before it
   counts. `--deploy-only` runs it too. Then `release: complete — production
   serves <sha>, the app answers and the lobby loads`.

A failure at step 3, 4 or 5 does not roll back. It opens ONE issue titled
`Release <sha8> failed its post-deploy check` (`bug`, `ready-for-agent`,
`area:workflow`, Priority P0; a re-run on the same sha files no second one) and
exits non-zero.

### Releasing one fix alone

`bun run release --pick <sha>`, or the workflow's `pick` input, ships one
commit of the base branch without the rest (ADR 0191 §4 amendment, issue
#15700). It is for a production bug that should not wait for, or carry,
everything else on the base. `/sentry` uses it.

```bash
gh workflow run release.yml --ref staging -f pick=<sha> -f dry_run=true    # does it apply?
gh workflow run release.yml --ref staging -f pick=<sha> -f dry_run=false   # ship it
```

1. `<sha>` is the commit as it landed on the base (the PR's merge commit).
2. If it sits directly on the released content, the release branch
   fast-forwards to it.
3. Otherwise it is cherry-picked onto the release tip in a throwaway worktree,
   and the gate's product type check runs there: no gate saw the fix without the commits it
   landed on. No test runs.
4. One `git push --atomic` moves both branches: the release branch to the
   pick, the base branch to a merge commit with an unchanged tree. That merge
   is what keeps the next `release` a fast-forward.
5. The deploy wait and the checks of an ordinary release follow.

It refuses, with nothing pushed, a commit that conflicts, does not compile
alone, is already released or is not on the base. A regenerated file
(`.gitattributes`, `merge=regenerated`) changed on both sides counts as a
conflict. It cannot see a fix that needs derived data (`data/catalogue/*`)
written by a later commit: release the whole base for a grammar or card change.

### The production build

The push of the release branch starts Vercel's build, whose `buildCommand`
(`vercel.json`) does only what a deploy needs (issue #12432, ADR 0191 § 4):

1. `convex codegen --typecheck disable`.
2. `convex deploy --typecheck disable --cmd 'bun run build:deploy'` — pushes
   the Convex functions and schema, then bundles the SPA against the
   production URL. `build:deploy` is `catalogue:ensure` + `vite build`: no
   `tsc`, on `convex/` or on the app, because the gate type-checked the same
   tree before it landed. `bun run build` (with `tsc -b`) stays the local
   command.
3. `bun run seed:preset:deploy` (`--all --deploy --if-changed`) — digests the
   set of Preset Decks the sweep would write (slug + payload, after every
   offline check) and reads the digest the last sweep recorded on the
   deployment (`decks:presetSeedDigest`, the one-row `presetSeedState`
   table). Equal: `preset set unchanged … no seed mutation`, and the step ends.
   Different, absent or unreadable: the sweep writes every seedable list, then
   records the new digest (`decks:recordPresetSeed`) — only when no write
   failed, so a half-written set is swept again on the next deploy. What the
   digest cannot see is a change on the deployment's side (its live banlist,
   an Admin edit to a canonical slug): `bun run seed:preset:prod` sweeps by
   hand.

A tab open across the release still runs the old build, whose hashed files are
gone. A missing `/assets/` file answers 404 (the SPA rewrite skips that
folder), and the app then compares the entry script the server serves with its
own: another build shows a notice with a Reload button
(`src/lib/stale-build.ts`, issue #15646). A page already
open never reloads by itself; navigating to a route whose chunk is gone does,
once (TanStack Router's `lazyRouteComponent`).

`prints:sync` is no longer part of the build: the
[`prints-sync`](github-pipeline.md#prints-sync) workflow runs it.

### Card Prints tables: where `prints:sync` runs (issue #5414, issue #7690)

Token art resolves from the `cardPrints` and `definitionTokenPrints` tables
(ADR 0140 §4); a card with no rows there renders its tokens as the
placeholder, with no error. Every automatic LOCAL run uses `--if-stale`: it skips
only when both tables have rows AND the `printsSyncState` row holds the digest
of the CURRENT definition set (`data/card-index.json` Card IDs + rarity
overrides). A landed card changes the digest, so the next run syncs. (Before
issue #7690 the flag was `--if-empty`, which skipped once the tables held any
row: 64 definitions had lost their Token Prints.) A run that does sync is
incremental (issue #10901): it cuts each table's rows into 256 buckets by a
hash of `printId` (`cardId` for `definitionTokenPrints`), compares each
bucket's content digest with the one stored in `printsSyncBuckets`, and
upserts only the buckets that differ, recording a bucket's digest after its
batch lands (an interrupted run resumes the rest). An empty table, no stored
digests or an edited rarity override owe every bucket. Three places run it, all
through `bun scripts/prints-sync.ts`:

- **Local deployment, at start**: `bun run dev` runs `bun run prints:ensure`
  (`--if-stale --warn-only`) after `catalogue:ensure`. A stale or empty
  deployment downloads the Scryfall bulk and syncs; a fresh one costs one
  query. A failure prints `prints-sync: FAILED` and `dev` continues.
- **Production**: the [`prints-sync`](github-pipeline.md#prints-sync)
  workflow, daily at 03:17 UTC and on a dispatch, on a GitHub-hosted runner
  (issue #12432, ADR 0191 § 4). It checks out the release branch and runs
  `bun run prints:sync:deploy` (`--deploy`, no `--if-stale`), so every run
  reports its row counts in the run summary and picks up new Scryfall
  printings too. `--deploy` writes to the deployment `CONVEX_DEPLOY_KEY`
  selects (a repository secret); with no key it is an error, never a local
  write, and a failure reds the run. A card released today gets its Token
  Prints at the next run — dispatch the workflow to have them sooner. Until
  issue #12432 this step ended the Vercel build.
- **By hand**: `bun run prints:sync` (local) or
  `bun scripts/prints-sync.ts --prod` (production through your Convex CLI
  login; refuses when a deploy key is in the shell). Both skip the
  `--if-stale` check, sync the owed buckets and record the digest; `--full`
  also ignores the stored bucket digests and upserts every row.
- `--dry-run` builds the rows and writes nothing.

### When release refuses

- **Non-fast-forward.** The release branch has a commit the base branch lacks
  (someone pushed to it directly). In a detached worktree at `origin/<base>`:
  `git merge origin/<release>`, `git push origin HEAD:refs/heads/<base>`, then
  `release`. Do not rebase or force anything.

## Glossary

### <a id="g-base-branch"></a>Base branch

The integration branch every PR targets and `land` merges into —
`branches.base` in `tolaria.config.json`, `staging` today. May be red between
releases; never deployed.

### <a id="g-release-branch"></a>Release branch

The production branch — `branches.release`, `main` today. Moves only by a
fast-forward from the base tip, or by one picked fix (`release --pick`), only
through `release`. The
primary checkout keeps it checked out.

### <a id="g-heavy-tier"></a>Heavy tier

What `scripts/gate.ts` wraps the full suites and `land`'s one command in: the
`min(ncpu - 1, 4)` worker cap and the issue-worktree guard. The light tier
(`check:pr`, `batch:gate`, targeted vitest) keeps 2 workers. It holds no lock: the
machine-wide mutex it once took was retired by PR #7519, and since the cut
(ADR 0191) every gate runs on GitHub-hosted runners.
