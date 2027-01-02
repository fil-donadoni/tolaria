# The pipeline gates Blocking Breaks in minutes and finds the rest on a schedule

## Status

accepted (2026-12-11, owner grill), **in effect since the cut of 2026-12-13**
(issue #12433). It replaces the landing, health and release model of
[ADR 0116][adr-0116], [ADR 0136][adr-0136], [ADR 0154][adr-0154],
[ADR 0156][adr-0156], [ADR 0158][adr-0158] and [ADR 0163][adr-0163], and
changes who regenerates derived state in [ADR 0157][adr-0157].

**What the cut put in place:** the Batch Gate on GitHub-hosted runners
(`gate.yml`), Mergify in batches, Scheduled Health with issues
(`scheduled-health.yml`), the derived-state commit and the refresh of queued
PRs on hosted runners, the RED hold off, the slimmed hand-off and
`/next-ticket`. The old workflows, switched off at the cut, were deleted a
week later with no rollback used (§ 9, issue #12440, 2026-12-21): the
health verdict and its readers, the RED ladder, bisect and auto-revert, the
per-PR lane, the queue's fixup, the post-merge seed, Bot replay and nightly
jobs. **What still follows as tickets:** release as a deploy (§ 4,
issue #12434), the guard table
(issue #12436), the repairs-only threshold (issue #12437), the Bot's scheduled
work (issue #12439). Until each lands, the tool it replaces keeps running as
it was. **Landed since:** the nightly UI walk (§ 6, issue #12435,
`ui-nightly.yml`), which deleted the scoper, `ui-batch.yml` and the receipt
parser outright; formatting out of the gates (§ 7, issue #12438): no gate,
hook or workflow runs `format:check`, which is deleted, and Prettier's scope
is code and CSS.

## Context

The owner's complaint, in his words: the workflow is a pachyderm, an order of
magnitude heavier than any web project he has run. The project is not and will
never be enterprise. It must protect two things, the consistency of the engine
and the quality of the Bot. Everything else was built to a standard nobody
asked for.

Measured on 2026-12-11 over the previous 30 days:

- **Release** took 60 to 78 minutes, after every merged PR had already been
  gated.
- **The queue lane** ran 1,000 times, median 10.9 minutes, 90th percentile
  38.7. Its fixed cost alone, before one test of the diff ran, had a median of
  5.4 minutes: `tsc -b` 174 s, derived-state regeneration 75 s, guards 75 s.
  A PR waited a median of 43 minutes from hand-off to merge, 198 at the 90th
  percentile.
- **The lane failed 4.9% of the time.** Of 42 failures read, about 25 were
  harness guards, ratchets and censuses, 8 were real behaviour, 9 were
  infrastructure.
- **Health** ran 500 times, median 31 minutes, and was RED 58 times. It
  reverted 25 PRs out of 1,058 merged. None of the reverted PRs made the app
  unusable; 16 of the last 20 were Bot changes.
- **The self-hosted runners spent about 1,050 hours on pipeline jobs**, most of
  them on the owner's MacBook (8 cores, 16 GB), which sat at a load average of
  28 to 46 while he tried to work on it.
- **The UI gate** walked surfaces on PRs, kept receipts, and still let a
  flickering equipment row and a looping card zoom reach production.
- The repository is public, so GitHub-hosted runner minutes cost nothing. The
  hosted lane measured the same speed as the MacBook.

Three beliefs held the old design up, and the data does not support them.

1. _Staging must never be red._ It was red 58 times anyway, and each time the
   queue, the dispatcher and the release stopped for everyone.
2. _A release must re-prove the tip._ It re-ran checks on code the release did
   not touch, for an hour, on a project whose production may be broken for a
   few hours without harm.
3. _Every check that can run before a merge should._ Most lane failures were
   the harness policing itself.

## Decision

### 1. What blocks: a Blocking Break, and nothing else

A **Blocking Break** is a change that stops the app being used on the common
path: it does not compile or deploy, a user cannot log in, cannot reach the
board, or a game hangs. Only a check that catches a Blocking Break may stop a
merge or a release.

Everything else is found after the merge and repaired forward: a single card
that crashes its own game, a layout regression, a ratchet, a census, a Bot
preference. Staging and production may carry such a failure for hours.

### 2. The gate: minutes, on GitHub runners, once per batch

- **Mergify merges in batches** of up to about ten PRs after a short fill
  wait. The gate runs once on each PR head, so the session sees its own result,
  and once on the batch.
- **Every pipeline job runs on GitHub-hosted runners.** The MacBook and the
  second machine run agent passes only.
- **The gate runs in parallel:** `tsc` on product code, the tests one import
  hop from the diff, an engine smoke, and on the batch a browser smoke (log in,
  start a match, reach the board, make one move, see the Bot answer).
- **A PR that touches the Bot adds one job:** refit in the tree, re-record the
  pins, run the reached Bot tests under their budget. It reads the private
  Verdict pack with a read-only secret, which GitHub withholds from fork PRs.
- **The cheap part of derived-state regeneration stays in the gate** so the
  tree it tests is consistent. It commits nothing; one commit regenerates
  derived state on staging after the batch.
- **A test already red on staging does not count against a PR**, except a PR
  that declares it repairs that test. Without this rule one unrepaired failure
  blocks every PR that touches the same file, which is the queue hold this
  record removes.
- **A guard enters the gate only if it meets all three conditions:** it costs
  seconds, it reads only what the diff touches, and it protects the product
  rather than the harness. Ratchets and censuses move to scheduled health.
  Harness tests run when `scripts/` is touched. A guard for a process this
  record removes is deleted.
- **Test files leave the gate's type-check.** Health type-checks them.
- **The engine smoke on a PR is a poor one:** one or two short games, moves
  picked cheaply, stopped at a turn cap. It proves the engine runs, not that
  it plays well. If it costs more than a minute of CPU it moves to the batch.
  The full Bot-against-Bot smoke runs in health.

No time target is written here. The fixed cost measured today is 5.4 minutes;
the target of a few minutes depends on the native toolchain in § 7 and is to be
measured, not promised.

### 3. Health: every three hours, reports, never blocks

- The full suite runs every three hours on GitHub-hosted runners, only when
  staging has moved, and is judged after the refit.
- It never holds the queue, the dispatcher or a release. It does not revert
  and does not bisect.
- **Each failure family opens one issue**, found again by fingerprint: a
  failure that persists adds a "still red" comment instead of a second issue.
  The issue is `ready-for-agent` at high priority, and GitHub's own
  notifications mail the admins.
- **Red must not pile up.** The report carries the count and the age of red
  tests. Above a threshold the dispatcher picks repairs only.
- The three `describeLockedCorpus` blocks leave the suite. Only the refit job
  reads the private pack. The Bot in production may therefore run weights one
  batch old, which is accepted: stale weights are weaker, never broken.

### 4. Release: a deploy

A release fast-forwards the release branch to the staging tip and lets Vercel
deploy. It runs no suite. After the deploy one request checks the app answers,
and a Sentry alert watches the new release.

The Vercel build drops `tsc`, seeds presets only when they changed, and leaves
`prints:sync` to a scheduled job.

_Amended (issue #15700, owner decision 2027-01-02):_ a release may also ship
ONE base commit alone (`release --pick <sha>`), for a production bug that
should not carry the rest of the base. The commit is cherry-picked onto the
release branch and type-checked there; the same atomic push gives the base a
merge commit with an unchanged tree, so the release branch stays an ancestor
of the base and the next release is a fast-forward. Still no suite.

### 5. What a session owes

A session owes: the test written first and seen failing, a mutation run on each
new test (`bun run proof`, used as a tool), the targeted tests green, `tsc`
green locally, and a short PR. It waits for the gate on its PR head.

_Amended (issue #13680):_ `land:ready` also runs `cr:lint --mine` and refuses
a branch that leaves a CR citation open. The gate still runs no `cr:lint`.

It no longer owes a UI walk, a verified receipt of any kind, or a preset
scenario. `seed:scenario` stays as a manual command.

**Review stays as it is for now:** one reviewer on every PR that changes code.
Each review adds one structured line, `review: <level> · <model> · blocking N
· minor M`. After a month of those lines the owner decides whether small diffs
can skip it.

### 6. The UI walk: nightly, with issues

`check:ui` walks every surface once a night, opens issues for what it finds,
and attaches a visual diff against the previous night. No PR owes a walk. The
scoper, the batch workflow and the receipts are removed. The walk never blocks
or delays a release.

### 7. One native toolchain

TypeScript 7 (the native compiler) replaces TypeScript 5 for type-checking, and
Oxlint replaces ESLint and typescript-eslint, whose current line does not
support TypeScript 7. The first step is a rule-parity proof for the two custom
restrictions (`no-restricted-imports`, `no-restricted-syntax`).

Prettier stays only as formatting at commit time on code and CSS. No gate
verifies formatting; markdown and data JSON are out of its scope.

### 8. Capacity is a schedule the owner can override

The MacBook runs one agent pass by day and three at night; the second machine
runs three always. `bun run afk:slots <host> <n>` overrides a machine's count
for a duration, stored as a repository variable, and expires by itself.
Running passes drain by default.

### 9. What is deleted

- Auto-revert, the bisect, the RED ladder, Contained RED and the RED hold in
  `queue:plan` and the dispatcher.
- `health-early` and the per-landing counter that fires health.
- The post-merge seed job.
- The local telemetry chain: the per-call timing hook, `telemetry.db`, its
  ingest, the cockpit, `dashboard/` and the weekly report. Per-session cost is
  extracted once before the deletion.
- `format:check` as a gate and as a pre-push check.

### 10. Order of work

One day of clean cut on the core, with the owner present because pushes to
`.github/` need him: the new gate workflow, Mergify in batch mode, scheduled
health with issues, the slimmed `/next-ticket` and `land:ready`, branch
protection, `CLAUDE.md` and the resident rules. The old workflows are disabled,
not deleted, until the new ones have run for a week. Everything else in this
record lands afterwards as tickets on the new pipeline.

Before the cut one ticket verifies what was never measured: a local Convex
backend with seeded data on a Linux runner, batches on the current Mergify
plan, `check:ui` on Linux Chromium, and how long health takes on hosted
runners.

## Consequences

**What gets cheaper.** The MacBook runs no pipeline job. A release takes the
length of a deploy. A PR stops waiting behind a serial queue, and stops paying
for guards that police the harness.

**What gets riskier, accepted by the owner.**

- Two PRs green alone can be red together inside one batch. Mergify splits the
  batch to find the culprit; the cost is a slower batch, not a broken staging.
- A ratchet, a census or a type error in a test is seen up to three hours
  late.
- Staging can be red for hours, and a release can ship a tip the full suite
  has not judged. The batch smoke is the only thing standing between such a
  tip and production.
- A layout regression can be live for a day.
- A PR that breaks an already-red test in a second way is not seen until the
  first repair fails to turn it green.
- A card that crashes only when played passes the gate unless it sits in one
  of the smoke's two decks.

**What this record does not decide.** Moving Verdicts into the Playbook's
Postgres is a later issue under the Playbook PRD (issue #11330). Review tiers
wait for a month of review lines. Type declarations between TypeScript
projects wait for a measurement after TypeScript 7.

[adr-0116]: 0116-base-branch-and-release-gate.md
[adr-0136]: 0136-lane-gate-once-at-land-health-per-batch.md
[adr-0154]: 0154-workflow-throughput-reset-ten-issues-an-hour-topology-b-prime.md
[adr-0156]: 0156-adopt-the-github-native-pipeline-for-the-afk-workflow.md
[adr-0157]: 0157-derived-whole-file-state-leaves-the-pr.md
[adr-0158]: 0158-the-bot-play-sweep-leaves-the-pr-and-a-red-is-reverted-first.md
[adr-0163]: 0163-a-contained-red-stops-the-release-not-the-queue.md
