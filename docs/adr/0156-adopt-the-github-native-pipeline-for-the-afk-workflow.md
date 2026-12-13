# Adopt the GitHub-native pipeline for the AFK workflow: self-hosted Actions runners verify, a merge queue lands, scheduled workflows gate health and release; the home-built orchestration is retired and the whole shape becomes a template portable to any project

**Amended by ADR 0158, 0160 and 0163 (2026-11-08, issue #8726):** 0158 (rungs 4–5), 0160 (§3, §7), 0163 (Contained RED). The status below says "amended seven times"; the body carries nine amendments, I–IX (2026-10-14 to 2026-11-04).

## Status

accepted, amended ten times (Amendment I, the gap review, same day; Amendment II, the revert's receipt, 2026-10-21; Amendment III, a PR's own red under a RED, 2026-10-27; Amendment IV, the heartbeat, 2026-10-29; Amendment V, a declared repair's tip is GREEN on the RED's evidence, 2026-10-31; Amendment VI, a pure revert's lane and a repair's queue priority, 2026-10-31; Amendment VII, the lane runner outranks the machine, 2026-11-03; Amendment VIII, the fixer hands off, 2026-11-03; Amendment IX, the template is a kernel, 2026-11-04; Amendment X, the owner's sessions outrank AFK work and the dispatcher admits by host load, 2026-12-08) — owner's decision of 2026-10-14 ("ok, repo personale con Mergify.
accetta l'ADR e apri il PRD"), written at the owner's request as the LAST
iteration of the workflow discussion ("arrivare a una soluzione che mi
permetta di concentrarmi sul prodotto"). The repository stays **personal and
public**; the queue is **Mergify on its Open Source plan**; **Docker is ruled
out**. Supersedes ADR 0154 §9 (topology B': fixed machine roles, the shared
verdict store, `landRunner.platform` / `healthRunner.platform`) and the
crons of ADR 0154 §5–6, which become workflows (§4). Supersedes the grill of
the same day (PRD A "loop never stops", PRD B "cockpit"): every decision
reached there — Hold, mail via Resend, the driver as a service, an always-on
dashboard, a Tailscale heartbeat — dissolves into GitHub's own scheduling,
notifications and runner status. Where this record and ADR
0110 / 0116 / 0136 / 0154 name a script, the script stays the authority on
what runs TODAY until the migration phase that retires it lands.

Amended by ADR 0158, ADR 0160, ADR 0163 (index Status, issue #8699; see `docs/research/adr-audit-2026-11-07.md`).

Superseded by ADR 0191 (2026-12-13, the cut, issue #12433): the landing, health and release model this record describes was replaced; it is kept as history.

## Context

### The ask

AFK flows that create and resolve issues, verify by scripts rather than by
prose, release without a hand, and are observable — fast, reliable, and
**portable to other projects of other sizes and stacks**. Budget unchanged:
the $100/month Claude Code Max subscription; $200 only to multiply throughput
on an infrastructure that already works.

### The measured state, 2026-10-14

Every figure is re-derivable; the source is named beside it.

- **Throughput and share of workflow work.** Since 2026-08-01: 1,656 issues
  closed, 1,523 PRs merged (`gh api search/issues`). 357 of the closed issues
  — 22% — carry `area:workflow`, `area:infra` or `area:monitoring`. The open
  backlog is 599 issues, 441 of them `ready-for-agent`.
- **Size of the home-built workflow.** Scripts whose name says workflow
  (land, loop, queue, gate, health, telemetry, housekeeping, reaper, claim,
  machine, verdict, worktree, release, runner, admission, board, …): **~60k
  lines, plus ~53k lines of their tests** (`find scripts … | xargs wc -l`);
  the telemetry dashboard 17k; skills, hooks and rules 6.8k; `docs/agents` +
  `docs/guides` 8.8k; 132 `package.json` scripts; 155 ADRs, a large share
  about the workflow. The product — `convex/` + `src/` without tests and card
  sets — is 448k lines, the card sets 291k.
- **What that code re-implements.** A CI runner with concurrency control
  (`gate.ts`, `gate-run.sh`, `machine-admission.ts`), a merge queue
  (`land.ts`, `land-runner.ts`, the gate mutex), scheduled jobs (health
  cadence, `runner-units/`, the crons of ADR 0154 §5–6, which ran nowhere
  until issue #5592 put them on Huawei systemd timers the same day), commit statuses (the verdict store),
  notifications (`notify-owner.ts`), runner liveness (the heartbeat PRD B
  was about to add), dashboards (`dashboard/`), and job orchestration
  (`loop-drain.sh`, 1,600 lines of shell).
- **Reliability of the orchestration.** `loop-afk.log`, 2026-09-27 →
  10-14: the loop exited on its own 13 times for a RED base, 5 for "no
  eligible head", 7 for the session cap, and once each for a rate limit,
  three Claude crashes, and a dead Convex backend. On 2026-10-14 four PRs went
  `land-failed` inside ten minutes because the land-runner's launchd agent had
  no `node` on its `PATH` (issue #5598) — a defect class that a job declaring
  its own toolchain cannot have.
- **Where the time goes.** `bun run telemetry:latency`, 2026-10-08 → 10-14,
  133 `/next-ticket` sessions: wall median 24.9 min, p90 115 min; gate, test
  and build median **0.4 min**, p90 9.5 min; idle p90 31 min. The gate is
  not the bottleneck; the pass and its waiting are.

### Verified constraints, 2026-10-14

- **The repository is public and user-owned** (`gh repo view`:
  `private=false`, `org=false`). Consequences: GitHub Actions minutes are free
  on public repositories, with or without self-hosted runners; branch
  protection and rulesets are free; Mergify is free for open source.
- **GitHub's native merge queue is for organization-owned repositories**
  (any plan when public, Enterprise Cloud when private); a user-owned
  repository cannot have one on any plan. Reaching it means transferring the
  repository to a free organization — a move that keeps issues, PRs and
  redirects, and costs the user-level Project board (it must be recreated as
  an organization project) and every `fil-donadoni/tolaria` literal in
  scripts.
- **The self-hosted runner fee** ($0.002/min, announced December 2025 for
  March 2026) was postponed by GitHub with no new date; public repositories
  were never in its scope.
- **A Claude subscription in automation.** Claude Code's own GitHub Actions
  documentation supports a subscription token (`claude setup-token`, Pro and
  Max) for its action. The loop today runs `claude -p` on the owner's
  machines under the Max subscription; a self-hosted runner on the same
  machines runs the same binary with the same credentials. No change of
  footing.
- **What only our machines can run.** The local Convex backend, the browser
  walk (`check:ui`), the full suite in RAM, and the Claude subscription — so
  every job runs on **self-hosted runners**; GitHub-hosted runners are not in
  the design at all.

## Decision

**Adopt the GitHub-native pipeline. Keep home-built only what verifies
Tolaria.** The line is: a check script is ours (`check:lane`, `check:all`,
`cr:lint`, `check:ui`, the blade, the oracle gates); everything that
schedules, serialises, supervises, records or displays is GitHub's.

### 1. The producer stays Claude Code on our machines

One pass = one job, `afk-pass.yml`, triggered by `issues: labeled` with
`ready-for-agent` and by a 30-minute `schedule` sweep that picks the oldest
unclaimed one (the backlog is 441 deep). Steps: claim by label, a worktree off
the base branch, `claude -p "/next-ticket N"`, push, PR. Parallelism is **the
number of `pass` runners registered** — on BOTH machines, sized by the Max
subscription's usage limits (the two machines share one account) rather than
by RAM — not a cap computed per pick. The machines have no fixed roles (§7). A pass that cannot act (usage limit, RED base, nothing to pick) exits 0
with "nothing to do"; the next event or sweep fires again. This is the whole
of PRD A's Hold: **a job that skips, re-fired by the scheduler**, with nothing
long-running left to supervise but the runner service, whose liveness GitHub
shows as online/offline.

### 2. Verification is a required check

`pr-check.yml` on `pull_request`: `bun run check:lane` on the merge ref (the
PR merged into the current base — what would land), on a self-hosted runner,
with the toolchain **declared in the job** (`oven-sh/setup-bun`,
`actions/setup-node`). A ruleset makes it required. The lane stays exactly
what ADR 0154 §8 says a PR owes.

### 3. Landing is a merge queue

Mergify (`.mergify.yml`, Open Source plan) queues a PR when it carries
`ready-to-land` and `pr-check` is green: oldest first, rebase onto the tip,
re-check, merge, with **two parallel (speculative) checks**, one per machine.
The plan matrix on mergify.com/pricing, read 2026-10-14: the Open Source plan
(public repositories) includes Merge Queue, Parallel Checks, Stacked PRs and
PR Dependencies; it does NOT include Batch, PR Priorities, Pause, Two-Steps CI
or Job Auto-Retry (the private-repo Free plan, ≤ 5 users, includes them all).
A simulation fed by the measured lanes (142 lanes 2026-10-06 → 14: PASS mean
5.4 min, FAIL mean 3.6 min, 14.8 % red; 1 min of job overhead per check)
puts the ceiling at 7.4 merged PR/h for today's serial `land`, 8.3 for a
serial queue, **16.0 with two parallel checks** and 22.9 with three; at
10 PR/h arriving, two parallel checks hold the queue-to-merge wait at
9.6 min p50 / 17 min p90, where today's serial land grows without bound.
Batches add nothing at a 15 % red rate (a batch of 3 holds a bad PR 38 % of
the time and is split), so the repository stays public and the plan Open
Source. Without priorities a repair re-enters at the back of the queue. A PR the queue
rejects is labelled `land-failed` with the reason as a comment; that label
event re-fires `afk-pass` on its issue as the repair pick. The GitHub native
queue replaces Mergify the day the repository moves to an organization, if
it ever does; nothing above depends on which queue runs.

Two pieces of `land` have no Mergify equivalent and become workflows of our
own, reusing the code that exists:

- **`pr-refresh.yml` — a PR in conflict on generated files.** Mergify updates
  a PR through GitHub and drops it on a conflict; `land` today rebases and
  regenerates (`REGENERATED_ARTIFACTS`, `resolve-generated-artifacts`) —
  16 of the 311 recorded landings did. On every `push` to the base branch, on
  a `lane` runner, the workflow lists the `ready-to-land` PRs GitHub reports
  `CONFLICTING`, rebases each with that resolver, regenerates and pushes; the
  PR passes the gates again and re-enters the queue. A conflict in real code
  gets `land-failed` with the reason, i.e. a repair pick.
- **`pr-gate.yml` — the gates Mergify requires.** On `pull_request_target`,
  on a GitHub-hosted runner, with the BASE's code and no checkout of the PR,
  it posts two commit statuses: `trusted-author` (§8) and `base-health` —
  green when the latest health verdict on the base tip is GREEN or AMBER, or
  when the PR closes a declared repair issue: the RED gate `land` applies
  today (issue #4964). `health.yml` re-dispatches it over the queued PRs when
  it writes a verdict, so a RED stops the queue except for repairs and a
  GREEN reopens it — the Open Source plan's missing Pause and Priorities.

The rest of `land` moves without loss: the `check:ui` receipt and the
`## Preset scenario` refusal become checks of `pr-check.yml`; seed, telemetry
ingest and teardown go to `post-merge.yml`.

Retired by this section: `land.ts` (but its resolver and RED rule, above),
`land-runner.ts`, `land-ready.ts`, the gate mutex and `gate-run.sh`,
`machine-admission.ts`, the verdict store, the claims journal, the reaper,
`runner-units/`.

### 4. Post-merge, health, release are scheduled workflows

- `post-merge.yml` on `push` to the base branch, one concurrency group:
  scenario seed (`seed` runner: the machine holding the Convex deployment the
  owner plays on, the MacBook today), `gaps:sync`, grammar residue,
  umbrella detach, and `health:nightly` on a nightly schedule — the `housekeeping` and nightly crons issue #5592 put on Huawei systemd timers.
- `health.yml` on a 2-hour `schedule` and on dispatch, any `lane` runner:
  `check:all` + `test` on the base tip; the result is a native commit status
  and a native failure email. `afk-pass` reads the status before picking;
  the repair is `/health-fix` as a job, dispatched once per RED tip.
- `release.yml` on dispatch: the full gate including `check:ui --all` on a
  `lane` runner with a Convex deployment, then fast-forward of the release branch, under a GitHub
  Environment. ADR 0116's green-at-release holds unchanged.

### 5. Observability is the Actions UI

Runs, logs, durations and the queue per workflow (the Actions tab, filtered
by workflow, status, branch, actor); the runners page for which machine is
idle, busy or offline; native email and web notifications on a failed run
(to the actor; for a scheduled workflow, to its creator; failed-only
selectable); Mergify's queue page; checks on every PR. Each `afk-pass` writes
issue, PR, outcome, duration, tokens and cost (from `claude -p
--output-format json`) to `$GITHUB_STEP_SUMMARY` — shown on the run's
Summary page; 1 MiB per step, immutable once uploaded, no documented API —
and uploads the same as a small JSON artifact, which a weekly workflow
aggregates into PR/h, failure share and wait times in its own summary.
GitHub's Actions performance metrics (run and queue times, failure rates,
one year back) are GA on all cloud plans for repositories (changelog
2025-03-14); whether a personal repository shows them is read off its
Insights tab once workflows run. The telemetry
dashboard, `telemetry.db` and the transcript ingest leave the critical path
(kept as an optional local tool until nobody opens it, then deleted).
PRD B's cockpit, Tailscale heartbeat and mutual surveillance are not built:
the phone opens github.com.

### 6. Portability is a template

What a new project copies: `.github/workflows/{afk-pass,pr-check,post-merge,
health,release}.yml`, `.mergify.yml`, the `/next-ticket` skill family, and
one config block naming the project's own scripts (`check`, `test`,
`release`, `seed`) and runner labels. What it brings: those scripts and one
runner per machine. Nothing Tolaria-shaped — Convex, the browser walk, the
blade — leaks into the template; it is named in the config and nowhere else.

### 7. Two machines, one runner pool

Topology B' (ADR 0154 §9) gave each machine a role because the
orchestration was ours. With GitHub dispatching, both machines register the
same runners and a job goes to the first free one; differences survive only
where state lives, as runner labels: `pass` (a Claude session, both
machines), `lane` (queue checks, health, release; both — they are the two
parallel checks), `seed` (the machine holding the owner's Convex
deployment). The owner stops the MacBook's runners while working on it and
the Huawei carries the queue; the Huawei, always on, keeps it alive at night.
`landRunner.platform`, `healthRunner.platform` and the shared verdict store
retire with it.

### 8. Only trusted authors reach the runners and the queue

The repository is public, and GitHub recommends self-hosted runners only for
private repositories: a fork's PR could run code on them. The owner's rule:
the loop accepts PRs and issues only from a list only the owner can change;
everything else waits for a human. The list is the Actions repository
variable `TRUSTED_AUTHORS` (admin-only, out of any PR's reach), seeded with
the owner's account, which also authors the loop's PRs. Five barriers:

1. **"Require approval for all external contributors"** (repository Actions
   settings): a fork PR's workflows wait for the owner's approval — the
   barrier that matters, because a PR can rewrite any check written in its
   own workflow files.
2. **`trusted-author`**, posted by `pr-gate.yml` from the base's code (§3).
3. **The queue admits** only PRs with `trusted-author` and `base-health`
   green and the `ready-to-land` label (an outsider cannot label); Mergify
   reads its configuration from the base branch.
4. **A PR touching `.github/` or `.mergify.yml` never enters the queue**; the
   owner merges it by hand, so no pass can loosen its own gates.
5. **`afk-pass` picks only issues opened by a trusted author or labelled
   `ready-for-agent` by the owner**: an outsider's issue body may carry
   instructions aimed at Claude.

Claude's and `gh`'s credentials stay on the machines, under a dedicated
system user that runs the runners; no PR job receives a secret. Moving to an
organization adds nothing here on the Free plan: one default runner group,
additional groups on Team, and no documented per-workflow restriction.

### 9. The board stays; the picker loses its machinery

Priority, `blocked by` dependencies and sub-issues are native GitHub data and
are untouched. GitHub does not pick the next issue — the project's built-in
automations only set Status and add or archive items — so `queue:plan`'s
ordering (band, standalone before slice, priority, bugs, age; blocked and HITL
skipped) stays, as the first step of `afk-pass`. Its cap, admission, claims
journal and foreign-machine logic go: the cap is the runner count, the claim
a label both machines read on GitHub.

### 10. GitHub-hosted runners, where they fit

Standard GitHub-hosted runners are free and unmetered on public repositories
(4 CPU, 16 GB, x64 or arm64; 20 concurrent jobs on the Free plan; 6 h per
job). `pr-gate.yml` always runs there. Queue lanes and health MAY run there —
the queue then survives both machines being off — at a cost of a cold start
per job, measured in phase 0. Passes, preset seeding and the browser walk
stay on our machines (the subscription's token, the owner's Convex
deployment, the browser). Under the $100 plan they add reliability, not
drain speed.

### Budget

| Item                               | Today        | After                      |
| ---------------------------------- | ------------ | -------------------------- |
| Claude Code Max                    | $100/month   | $100/month (unchanged)     |
| GitHub                             | Free, public | Free, public               |
| Actions minutes (self-hosted only) | —            | $0 (public; fee postponed) |
| Merge queue                        | home-built   | Mergify $0 (open source)   |
| Tailscale, Resend                  | planned      | not needed                 |

Hedge: should a per-minute fee ever reach public repositories (not
announced), the same YAML runs on Gitea/Forgejo Actions or Woodpecker on the
Huawei; the cut is a remote URL, not a rewrite.

### Drain forecast

Backlog 441 `ready-for-agent` (2026-10-14), new issues excluded. October
1–13 closed 28 issues a day — and opened 27, which is why the queue holds
near 440. The binding limit is the subscription, not machines or queue: the
5-hour window was hit on October 5, 11, 12 and 14 with 3–4 sessions on the
MacBook alone, and the loop measured rate-limit at 20–40 sessions/day on
October 11 (both machines share one account). Forecast: **≈ 16 days at
$100** (14–28), with or without the second machine; **≈ 5 days at $200**
(3.5–7, four times the limits), where the serial `land` (≈ 178 PR/day) would
have become the next limit — so the $200 plan pays only after this migration,
as the owner stated.

## Consequences

- **Deleted, not maintained:** roughly 110k lines of scripts and their tests,
  the 17k-line dashboard, ~60 package scripts, the runner units, and the
  ADR/guide prose that explains them. The migration below is the last
  workflow work; it is mostly deletion.
- **Lost:** RAM-aware session admission (replaced by a static runner count,
  re-measured when a machine changes), the claims journal (labels and job
  assignment carry the same fact), the transcript-level telemetry (the job
  summary carries tokens and cost per pass), the dashboard's history views.
- **Gained:** zero-ops supervision, failure visible within minutes from any
  device, a toolchain declared per job (the #5598 class is gone), one YAML
  per concern, and a workflow another project adopts in an afternoon.
- **Unchanged:** what a PR owes (ADR 0154 §8), green-at-release (ADR 0116),
  the DSL-first and proof-of-failure norms, the `/next-ticket` pass itself.
- **Risks and their answers.** `schedule` events can be late — the triggers
  are events, the sweep is the fallback. A GitHub outage stops everything —
  it does today too (`gh` is in every script). Shared subscription limits
  across runners — the pass skips and the sweep retries. The migration is
  itself workflow work — bounded by the phases below, the old stack frozen
  from phase 0.

## Migration

Each phase is one or two PRs; the old stack is **frozen** from phase 0 (no
PRD A, no PRD B, no new workflow feature). Each phase names what proves it.

- **Phase 0 — freeze, runners, the missing crons.** Register `pass`, `lane`
  and `seed` runners on both machines under a dedicated system user, as user
  services; repository settings of §8; `TRUSTED_AUTHORS`; `pr-check.yml` as an
  advisory check. Measure a lane on a GitHub-hosted runner. Proof: every open PR shows the check; one deliberate red is red.
- **Phase 1 — the queue.** `pr-gate.yml` (`trusted-author`, `base-health`),
  `pr-refresh.yml`, the `check:ui` receipt and preset-scenario checks in
  `pr-check.yml`; `.mergify.yml` with two parallel checks, in shadow (acts
  only on a `queue:shadow` label — inverted and renamed `merge:manual` by issue #6213), then cut-over: `land:ready` becomes the
  label, the land-runner stops, with its launchd agent and failure notification (issues #5598, #5599). Proof:
  20 PRs merged by the queue; failed-land share ≤ today's; a rejected PR
  carries `land-failed` and re-fires its pass; a conflicting generated file
  is regenerated without a pass; a RED base holds a non-repair PR.
- **Phase 2 — the schedules.** `post-merge.yml` (seed, ingest, `housekeeping` on every push; `health:nightly` on a nightly schedule — replacing the Huawei timers of issue #5592), `health.yml`, `release.yml`; retire runner units, crons, verdict store, health cadence, `release.ts`. Proof: one RED
  tip visible as a status and an email, and the queue held by it; one release
  through the workflow.
- **Phase 3 — the pass.** `afk-pass.yml`; retire `loop-drain.sh`,
  `loop-handoff.sh`, `queue-plan`'s cap and claims, the reaper, machine
  admission, the dashboard. Proof: 24 h unattended on both machines, PR/h per
  machine ≥ today's, owner interventions counted and ≤ 1/day.
- **Phase 4 — deletion and the template.** Delete the retired code and its
  docs; amend ADR 0110/0116/0136/0154 where they name a retired script;
  extract the template to its own repository. Proof: `package.json` scripts
  and LOC deltas in the PR; a second project bootstrapped from the template.

Exit metrics, read monthly: PR/h per machine, failed-land %, owner
interventions per day, time-to-notice a failure (target ≤ 5 min, by email),
cost per month (target $100).

## Alternatives considered

- **Keep building (PRD A + PRD B).** Hold with grace periods and quiet hours,
  mail via Resend, the driver and the dashboard as supervised services, a
  Tailscale heartbeat with mutual surveillance. Rejected: five more slices of
  re-implementation, nothing portable, and the next incident class unknown —
  this record exists because the owner asked whether that was the only road.
- **Cloud coding agents as the producer** (Copilot coding agent, Codex cloud,
  Devin). Rejected: budget (Devin is ~$500/month; the others bill outside the
  subscription) and environment (no local Convex, browser or full suite).
  The producer stays Claude Code on our machines; what is adopted is
  everything after the PR.
- **Self-hosted CI** (Woodpecker, Gitea/Forgejo Actions, Jenkins) on the
  Huawei. The fallback if GitHub's terms move; more operations, less UI, no
  phone view out of the box.
- **GitHub native merge queue via an organization transfer.** Free for a
  public organization repository (per 2026 reports; the current docs carry no
  availability line), no third-party app, Actions metrics at organization
  level. Costs a controlled copy of the user Project board — GitHub copies
  views, fields and workflows, not items, so every Priority value is exported
  before and re-applied after (`backlog:triage --write` alone would not
  restore the hand-set `P0`s), then a dry `backlog:triage` must show no diff.
  It adds no security on the Free plan (§8) and the native queue lacks entry
  conditions and PR dependencies. Rejected for now by the owner; nothing above
  depends on which queue runs.
- **Stop the AFK loop and work attended.** Rejected: the 441-issue backlog
  and the owner's stated goal.

### Ralph — Huntley's loop, Pocock's Docker variant

Ralph (Geoffrey Huntley, 2025) is `while :; do cat PROMPT.md | claude -p;
done`: a fresh context per iteration, one task from a plan on disk,
implement, test, commit, exit; the plan file is the shared state. Matt
Pocock's variant (`aihero.dev`, "Getting Started With Ralph", the Day 5
workshop): a human-in-the-loop `ralph-once.sh` for tuning the prompt, then
`afk-ralph.sh <iterations>` — a `for` loop over `docker sandbox run claude
-p` (Docker Desktop's sandbox: the working directory mounted at the same
path, credentials in a volume, so `--dangerously-skip-permissions` cannot
touch the host), stopping on a `<promise>COMPLETE</promise>` sigil or the
iteration cap. Task source a `PRD.md` + `progress.txt`, or GitHub Issues
tagged AFK; TDD and "feedback loops" (tests, type checks) per task — in his
words the feedback loop quality "sets the ceiling on output quality"; an
automated review in a cleared context (Sonnet implements, Opus reviews);
parallelism and merging via his Sand Castle library (one worktree per agent,
a merger agent). No merge queue, no CI, no health or release gate, no
notifications, no second machine; progress is stdout, commits and
`progress.txt`; cost control is the iteration cap. Before the loop the human
grills, reviews the PRD and the vertical slices, then "leaves the loop";
after it, QA and review.

What the comparison says:

- **Tolaria's `/next-ticket` pass IS a Ralph iteration** — fresh context, one
  issue, tests, proof-of-failure, one review round, a PR — and its intake
  (`/grill` → `/to-prd` → `/to-tickets`) is Pocock's HITL phase to the
  letter. The producer is not what differs.
- **Everything Ralph deliberately lacks is what Tolaria built**: the ~110k
  lines are the queue, the gate, the health cadence, the orchestration and
  the telemetry around the loop. Ralph is portable because it has none of
  it; Pocock needs none of it because one agent commits to one branch and a
  human merges. Tolaria needs a subset — two machines, PRs instead of
  commits to the base, scripted verification before a merge, a release
  gate — and this record's answer is to take that subset from GitHub, not to
  write it: `afk-pass.yml` is a Ralph iteration whose `for` loop is the
  event scheduler, and the queue, the checks and the schedules are
  commodity.
- **Two ideas Ralph has and this design adopts, without its Docker.**
  Isolation: every runner runs as a dedicated system user, and every job
  declares its toolchain (bun, node, pinned) — the answer to the #5598
  class. Docker is ruled out by the owner (2026-10-14): on the MacBook its VM
  takes half the RAM by default (8 of 16 GB, on a machine already
  RAM-bound) and slows small-file I/O through VirtioFS; on the Huawei nothing
  is installed — one moving part fewer. The **sigil and the
  cap** as the pass contract: a pass exits 0 with "nothing to do" (the sigil)
  and the cap is runner count × subscription window, never a count inside a
  driver.
- **One thing Ralph does with an LLM that this design does with a script.**
  Sand Castle's merger agent reconciles branches by judgment; the merge
  queue reconciles by rebase and a re-run lane. For "verify by scripts, not
  prose" the queue wins, and it is what Pocock's own ceiling rule
  recommends.
- **Anthropic's `ralph-wiggum` plugin** (a Stop hook that keeps one session
  going until a completion promise) is a single-session loop; it has no place
  in a multi-issue AFK pipeline and is not adopted.

## Amendment I (2026-10-14) — the gap review: what the cut-over must not drop

Before the tickets were cut, the owner asked for a review of everything the
old stack does that the new flow might silently drop, and of every metric it
might worsen. Two inventories of the current machinery (about 160 duties of
`land`, the land-runner, `land:ready`, health, release, housekeeping, the loop
driver, the planner and claims, the hooks and the telemetry) were crossed with
this record, and the owner ruled on each open point the same day. Where this
section and the body above disagree, this section wins.

### Design corrections

- **Runners run as the owner's user, and every job works in a git worktree of
  its machine's primary checkout** — never in an `actions/checkout` clone and
  never under a dedicated system user (§8's dedicated user is withdrawn).
  Thirty-two scripts resolve `primaryCheckout()` for the local Convex
  deployment (`.convex`, 6.5 GB), `.env.local`, `convex/_generated`, the
  telemetry, the merge drivers and the markers; a clone or another user breaks
  all of them, plus Claude's login, `gh`'s auth, the passes' memory and the
  browsers `check:ui` needs. The barriers of §8 are unchanged; the old loop
  already ran as the owner with `--dangerously-skip-permissions`.
- **Kept, because they protect rather than orchestrate:** `health-main` (one
  re-run of a failed vitest project, INFRA classification, the evidence the
  fixer reads); the verdict store's GitHub backend and the pivot; the
  token-budget guard (`usage:window`), moved into the dispatcher, since the
  subscription is the binding limit; the planner's admission stage (blocked,
  HITL, lint actions, and the `Target files` overlap that keeps parallel PRs
  apart — rebase conflicts are 12 of the 41 red landings measured
  2026-10-06 → 14); the generated-artefact resolver and merge drivers; the
  telemetry collection (hooks, ingest, `telemetry:budget`,
  `telemetry:latency`), because GitHub sees runs and failures but not tokens,
  allowance share or where a session's time goes.
- **Retired after measurement:** the gate mutex and its waiters, and session
  admission — 0 exit-77 INFRA results in 7,201 gate runs in 14 days, and one
  `lane` runner per machine serialises heavy jobs by construction (vitest
  worker caps stay as configuration; the shadow phase measures red lanes under
  load and reinstates a load wait only if they appear); the reaper — 16
  processes reaped in its life, all on its install day, and the runner kills a
  job's processes at the job's end.
- **The dashboard is simplified, not removed:** one page of trends —
  throughput, failed landings by cause, RED episodes and time to green, flaky
  tests, cost per issue from the passes' JSON (both machines), pass and queue
  latency, runners — opened by `bun run cockpit` (ingest, serve, open the
  browser). The "Now" view, its action buttons and `workflow:kpi` go: the
  Actions tab is the "now".

### The pass is dispatched, not just triggered

A single `afk-dispatch` job (one at a time, so two machines never claim the
same issue) runs on label events, a 30-minute sweep and every pass's end. It
picks as many issues as there are free `pass` runners, claims each by label,
and dispatches `afk-pass` with the issue and its model tier. It owns what the
loop driver owned: the budget guard; a hold until the usage limit resets; a
pause after three consecutive failed passes (one failure email, not fifty);
no new pass while the base is RED except the fixer; resuming a dead pass — a
claim with no live `afk-pass` run — from its pushed branch, and releasing an
orphan. The kill switch is GitHub's own: disable the workflow from the Actions
tab (any browser) or `gh workflow disable`. Every pass commits and pushes its
work in progress and has an explicit timeout, so a killed job can be resumed.

### Public logs

On a public repository every signed-in GitHub user can read workflow logs and
download artifacts. No job writes Claude's raw output to its log — transcripts
stay on the machine; the job summary and the JSON artifact carry numbers only.
Every job masks the `gh` token at its start. Third-party actions are pinned by
full SHA and allow-listed in the repository settings; the structure guard
fails on an unpinned `uses:` and on any self-hosted job reachable from an
event an outsider can trigger.

### Duties the new flow must carry

- **Checks of the PR**, ported from `land`: the `check:ui` receipt, the
  `## Preset scenario` refusal, the `## Retired rows` refusal, the robustness
  baseline refusal, and the repair proof (a repair PR re-runs the RED
  verdict's failing tests). The full lane also runs when the PR opens, on a
  free GitHub-hosted runner, so a defect is found before the queue; the queue's
  lane re-runs a failed vitest project once and records the flake.
- **A fixup job** regenerates and pushes when a red lane's only cause is a
  stale generated artefact (`check:oracle`, the blade card index, format) — no
  tokens spent. `pr-refresh` also refreshes a queued PR as soon as the base
  touches its files, not only once GitHub reports a conflict (GitHub and
  Mergify do not run our merge drivers; 37 % of PRs touch a driven file).
- **Post-merge, on every machine:** fast-forward the primary checkout (on the
  MacBook `convex dev` serves the deployment from it, so a preset seed before
  the fast-forward fails), remove the merged PR's worktree (the MacBook disk is
  at 93 %), ingest telemetry; on the `seed` machine, seed the PR's preset
  scenario after the fast-forward and `seed:preset --all` when the card sets
  changed; on one machine, `housekeeping`. `gaps:sync` keeps pushing straight
  to the base under a ruleset bypass for the owner; `deny-guard` forbids a
  session to push to the base or release branch directly.
- **Machine services on the MacBook:** `convex dev` as a launchd service (a
  job's processes die with the job) and the runners under `caffeinate` (a
  sleeping MacBook loses its jobs).
- **Mergify's own queue PRs** are exempt from `trusted-author`: the gates are
  queue-entry conditions on the original PR; the merge conditions require only
  the lane.
- **`/next-ticket` and its documents** are rewritten for the job context —
  the claim is a label, the worktree is given, a repair reads the failed run's
  log — and keep working in an attended terminal.

### A RED base is repaired by a bounded ladder

History, 2026-08-30 → 10-14: 24 RED episodes, median 2.5 h to green, five over
12 h (60.7, 52.6, 33.0, 23.6, 14.6 h) — almost all of it waiting for the owner,
because the old loop stopped on RED. Zero reverts. The ladder:

1. **Detect early:** health also runs after merge batches on free
   GitHub-hosted runners (offline part), so fewer PRs separate the last GREEN
   from the RED.
2. **Separate flaky from broken:** a RED that a fresh health run does not
   reproduce closes as GREEN and files the flaky test.
3. **Find the culprit without a model:** a bisect script runs the failing
   tests between the last GREEN and the RED tip and names the PR.
4. **Fix forward:** the headless fixer (issue #5589) runs on the machine that
   saw the RED, with the failing tests, the culprit and the run's log; at most
   two attempts of three hours; its PR must carry the repair proof and is the
   only PR the queue admits.
5. **Revert as the last resort — owner's decision of 2026-10-14:** when both
   attempts fail or a second RED follows a repair, a revert PR of the culprit's
   commit goes through the queue as a repair, and the culprit's issue reopens
   with the evidence for a fresh pass. This amends CLAUDE.md's "fix-forward
   FIRST": fix-forward stays first; an automated revert is admitted after it.
6. **Stop:** a revert that cannot land (a later PR depends on the culprit) or
   an unisolable failure stops the flow — one email, one `ready-for-human`
   issue with the evidence, the queue held, no new passes.

_Rungs 4–5 are reordered by [ADR 0158](0158-the-bot-play-sweep-leaves-the-pr-and-a-red-is-reverted-first.md) § 3: a named culprit is reverted first, fix-forward is the reopened issue's pass. A declared repair's tip is proven by the RED's own evidence, not by a full gate — Amendment V below._

Target, read on the cockpit: at least 80 % of RED episodes back to green
without the owner, p90 under 6 h.

### Failed landings: what moves the number

The 152 landings with logs since 2026-10-06 failed 41 times (27 %): 12 rebase
conflicts, 10 refusals of a RED base, 20 red lanes (about 13 real defects, 4
stale generated artefacts, about 3 environment or flaky), 2 other. Under the
new flow a RED base holds a PR instead of failing it; the full lane at PR open
catches the real defects before the queue; the fixup job absorbs the stale
artefacts; the pinned toolchain and the one-time re-run absorb the
environment and flaky class; overlap-aware picking and early refresh shrink the
conflicts. Expected: from 27 % toward 5–10 %, nearly all real defects found
before the queue — an estimate the shadow phase measures with the same
taxonomy, which the weekly report and the cockpit then track.

### Certain costs, accepted

About one minute more per PR (job start); a new dependency (a Mergify outage
stops landing — `land` stays in the tree for two weeks after the cut-over as
the fallback); GitHub's failure emails carry no digest and no quiet hours
(the dispatcher's pause bounds the burst); a fixed runner count replaces
RAM-aware admission. The deletion shrinks accordingly: what stays is listed
above, so the estimate drops from ~110k lines to ~60k, to be measured in
phase 4.

## Amendment II (2026-10-21) — a ladder revert's `check:ui` receipt, and its branch

Issue #6071. The first rung-5 revert (PR #6067, for the RED of issue #6066)
was refused by `land` at once: its body claimed `check:ui: no walk owed`, but
the diff deleted an overlay, so `uiWalkOwed` owed a walk and the line was
refused. The claim behind it — "an automated revert restores the tree the last
GREEN walked" — was false anyway: the base had moved 31 commits since that
GREEN, and batch health never walks. And its branch, `revert/<sha12>`, named
no issue, so the runner handed the `land-failed` PR to a human.

**Receipt policy — a verified exemption, not a walk.** The ladder runs where
no deployment and no browser are guaranteed, so it does not run `check:ui`.
Its PR body carries instead
`check:ui: revert of <full sha> restores its parent on every DOM path`, and
`land` (and the `ui-receipt` check, the same function) accepts it only when
the reverted commit is in the landing tree's history AND every DOM-reachable
changed path (the paths `uiWalkOwed` reads) is one that commit touched and is byte-identical at HEAD to
that commit's parent — absent on both sides counting as identical. Those
files then return to content that already landed through the gate; nothing
else is claimed. A revert that does not restore them exactly (a later commit
touched the same file, a hand edit on the branch) loses the exemption and
owes a receipt like any PR. Accepted cost: restored files can still meet
newer neighbours they never rendered beside; the next hand-run full walk
(issue #6143) is where that shows.

**Branch — the repair issue's.** The revert is pushed on
`fix/issue-<repair issue>`, the shape `queue:plan`'s repair pick and
`wt:new --resume` read, so a `land-failed` revert is routed to a pass like any
other repair. The rung's worktree is detached; the branch is named only once
the repair issue exists, and pushed from HEAD.

## Amendment III (2026-10-27, issue #6652) — a PR's own red under a RED, and its repair

A base RED held every PR (`queue:held`) and every dispatcher pass, repairs
included: a PR whose own `check:lane (advisory)` went red learned it only when
the hold lifted (PR #6562: 51 min to the label, then 5.1 h to its repair).

**Rule.** While the base is RED, `pr-gate` reads the advisory lane's failing
test files (its log) and compares them with the standing RED's (the verdict's
`tests`, the health evidence's `files`):

- **disjoint** (both sets known) → the PR is labelled `land-failed` now, with
  its own cause in the comment; `ready-to-land` and `queue:held` come off;
- **overlap** → the hold stays, the RED may be the cause;
- **unknown** (either set empty: a lane that failed on a step, a RED naming no
  test) → the hold stays. Fail closed: only a proven disjoint set leaves it.

The dispatcher's `red` hold (`holdAdmitsRepairs`) still starts REPAIR passes
for `land-failed` PRs; new issue passes and resumes stay held. A repair works
on its own PR's branch and never the base, so ADR 0116's "no work on a broken
tip" does not forbid it. Every other hold (unknown health, budget, usage
limit, kill switch) stands for a reason a repair shares.

**Under a RED the repair** rebases onto the RED tip only to resolve a
conflict, and is verified against the PR's own failing files, not the base's.

## Measurement — 72 hours unattended, 2026-10-26 09:12 → 10-29 09:12 UTC (issue #5653)

Phase 3's proof, read after the preconditions of issue #5653's triage held
(the 2026-10-25 backlog drained, issue #6766 and issue #6921 landed, the
queue-depth admission of PR #7002 live): it measures the pipeline as of ADR
0159/0160. The owner asked for 72 hours rather than 24; the last 24 stand
beside them. Sources, re-derivable: `bun run weekly-report --days 3` and
`--days 1` (windows ending 2026-10-29 09:12 UTC), the `afk-pass-record`
artifact of every `afk-pass` run since 2026-10-23 (host, PR, outcome, cost;
a merged PR is credited to the machine of its first pass),
`gh pr list --state merged`, the `repair-cap` comments and the RED ladder's
stop issues of the window.

| Figure                      | 72 h                                                                                            | last 24 h                                  | Target                                                 |     |
| --------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------ | --- |
| PRs merged, all sources     | 159 — 2.21/h                                                                                    | 35 — 1.46/h                                | ≥ today's (Aug 1 → Oct 14: 1,523 in 74 days, ≈ 0.86/h) | ✅  |
| … first pass on the MacBook | 79 — 1.10/h; 96 passes, 30.2 runner-h                                                           | 16 — 0.67/h; 17 passes                     | —                                                      |     |
| … first pass on the Huawei  | 32 — 0.44/h; 68 passes, 43.9 runner-h                                                           | 5 — 0.21/h; 13 passes                      | —                                                      |     |
| … not by a pass             | 48 — RED-ladder reverts 9, interactive sessions and hand repairs 39                             | 14 — reverts 3, sessions 9, hand repairs 2 | —                                                      |     |
| Failed landings             | 46 of 205 attempts — 22 %                                                                       | 11 of 46 — 24 %                            | 5–10 %                                                 | ❌  |
| Owner interventions         | 5 — 1.7/day                                                                                     | 2, + 1 carried in                          | ≤ 1/day                                                | ❌  |
| RED episodes                | 9; 7 closed without the owner (78 %); to green median 3.4 h, p90 10.2 h                         | 3; 67 %; 4.1 h / 10.2 h                    | ≥ 80 %, p90 < 6 h                                      | ❌  |
| Base RED                    | 32.9 of 72 h (46 %)                                                                             | 15.2 of 24 h                               | —                                                      |     |
| Time to notice              | the RED is a commit status and a failed-run email when health ends                              | ladder stop issue 26 min after its RED     | ≤ 5 min                                                | ✅  |
| Cost                        | 164 passes, $288 API-equivalent; per issue median $1.33, p90 $4.59; no pass hit the usage limit | 30 passes, $41.40                          | $100/month plan                                        | ✅  |

**Failed landings by cause (72 h):** the PR's own defect 16, rebase conflict
7, environment or flaky 1, and 22 red lanes the report files as `other` —
the queue's "`check:lane (advisory)` is red on this PR" comment carries no
cause the classifier reads. Refusals of a RED base: 0, as Amendment III
intended.

**Owner interventions (72 h):** two RED ladder stops closed by hand (issue
#7322 by PR #7326; issue #7409, whose revert PR #7407 blamed the base's own
`derive:sync` commit, by the owner's ruling in PR #7413 and the blame fix of
issue #7417); two PRs at the repair cap (PR #7073, PR #7338); one RED repair
merged by hand (PR #7145). Not counted: seven PRs touching `.github/`, which
the queue never lands by design (PR #7003, PR #7071, PR #7091, PR #7102,
PR #7103, PR #7147, PR #7154) — the workflow's own changes, owner-merged.

**Where the hours went.** The base was RED for 46 % of the window, during
which the dispatcher starts repairs only; neither machine's passes hit the
subscription's limit. The Huawei ran more runner-hours than the MacBook
(43.9 vs 30.2) for 40 % of the
MacBook's merged PRs: 15 of its 68 passes ended
`no-hand-off` (the MacBook: 4 of 96). The binding limit is the RED, then the
Huawei's yield; not the runners nor the subscription.

**Reading.** PR/h holds, 2.6 times the baseline over 72 hours. The
interventions (1.7/day), the failed-landing share (22 %) and the RED time to
green (p90 10.2 h) do not.

**Decision (owner, 2026-10-29).** The new pipeline stays and the old one is
retired, the missed targets notwithstanding: "still breaking in, every day a
few things to fix, but it has had long stretches of autonomy without
excessive cost". The misses are the pipeline's own defects (issue #7445,
issue #7446, issue #7447, issue #7448, the `other` landing cause above), each
fixed forward as an issue, not a reason to keep `loop:afk`. The same day, on
the MacBook: `loop:afk --stop` and `--disarm`, the `com.tolaria.land-runner`
launchd agent booted out and disabled (still running since the Mergify
cut-over of issue #5643, holding PRs on a stale RED). The Huawei's driver is
stopped by the owner there. Deletion of the retired code follows as Phase 4
(issue #5654, issue #5656, issue #5657).

## Amendment IV (2026-10-29, issue #7445) — the heartbeat: a machine clock under the schedules

§ 4 and Phase 2 replaced the machine timers with `schedule` triggers, treated
as the safety net under the event chain (a pass dispatches the dispatcher at
its end; `health-early` dispatches the gate). GitHub drops most of them:
`afk-dispatch`'s `*/30` fired 3–6 times a day (one gap of 44 h,
2026-10-25 → 10-27), `health`'s two-hourly 3–5 times (gaps up to 8 h). On
2026-10-29 the loop sat idle about 2 h after the base went GREEN, until the
owner dispatched by hand; the same gap left a tip without a gate (issue
#7409).

**Rule.** Every machine with runners carries a **heartbeat**: a user timer
(`com.tolaria.heartbeat` launchd agent, `tolaria-heartbeat.timer`), installed
by `bun run runner install`, that every ten minutes runs
`scripts/heartbeat.ts`:

- `afk-dispatch.yml` is dispatched when its newest run, of any event, is
  older than 30 min and none is queued or running;
- `health.yml` `job=gate` is dispatched when the base tip has no verdict, no
  health run is queued, running or on the pivot, and the newest `health.yml`
  run is older than 2 h.

A disabled workflow is never dispatched (the kill switch holds); an
unreadable fact dispatches nothing. The heartbeat is idempotent, not elected:
both machines re-read the facts before dispatching and each workflow's
concurrency group serialises a double fire. The schedules stay, demoted to
best-effort. `bun run machine` and `bun run runner status` show the last tick
and flag a dead heartbeat.

This reverses § 4's "schedules replaced the machine timers" for these two
clocks only: the job still runs on a runner, through the workflow; the timer
only decides **when** to ask. The alternative — a long-lived job on a `maint`
runner — was rejected: a runner restart or an offline runner kills it, and it
holds a `maint` slot permanently.

## Amendment V (2026-10-31, issue #7657) — a declared repair's tip is GREEN on the RED's own evidence

The 15 RED episodes of 2026-10-24 → 10-31 (PRD issue #7645) spent about 8 h
in full gates that re-proved files a revert had restored: even the best
episode (1.0 h) spent 30 min proving a tip whose only novelty was the
culprit's absence. The ladder's first half already answers in minutes (RED
15–40 min after the merge, the culprit in 60–90 s, the revert PR in 2–3 min);
the full gate was the last of the three places the hours went.

**Rule — rung 2 on the repair tip.** A base tip that merges a **declared
repair** of the standing RED is judged by the RED's own evidence, in
`health-main` after the worktree's bootstrap and the derived-state judgement
(`scripts/lib/health-repair-proof.ts`):

- **Detection** (`tipMergesDeclaredRepair`): a first-parent commit since the
  standing RED whose PR closes one of the repair issues recorded on ANY RED of
  the run — the pivot's `health-fix` statuses, closed issues included (issue
  #7647: the merge itself closed it). A tip that does not descend from the
  RED, more than `MAX_PR_COMMITS_SINCE_RED` PR commits since it (generated
  commits not counted), a run on a branch other than the configured base, or
  any fact that cannot be read, is not a repair tip: the full gate runs.
- **Plan** (`repairProofPlan`, pure over the RED's record): the RED's failing
  files (its published evidence's, else the description's — a description
  that cut its list, `more: N`, with no evidence to read is the full gate; so
  is evidence the run could not read), then every health step the RED's run
  never reached — `test`'s chain after the failing tier (`remainingGates`),
  the steps after the failed one. Over every RED of the run (stacked REDs,
  issue #7139): files and steps are the union. A RED naming no failing file
  (a step failure: `check:all`, a crash), at a step the run does not know, or
  **written by a repair proof itself** (its `proof: repair` field — the trust
  never chains: that run passed nothing a second proof could lean on), is
  the **full gate** — fail closed. A RED a GitHub-hosted run wrote skipped
  the committed-corpus tests (issue #5675): those files join the proof. A
  failing file the repair renamed runs at its new path, one it deleted (a
  revert of the culprit that added it) is dropped, one missing for no reason
  the diff explains is the full gate (`resolveMovedFiles`).
- **Run** (`runRepairProof`, the flake path's order): the files as whole files
  at their own paths, the default config's and the blade's apart; when they
  pass alone and ran in a shared-worker project (`isolate: false`,
  `sharedWorkerProjects`), that project whole in one worker with the failing
  tests last — a cross-file leak reproduces only beside its polluter (issue
  #7584), and a repair that did not fix the polluter must not pass on the
  files alone; then each unreached step by name. The first failure is RED
  with the usual evidence, at the `HEALTH_SCRIPTS` entry (`test` for a chain
  tier, so the ladder's fresh run reads it) and marked `proof: repair`; the
  ladder then climbs it as any RED. All green is GREEN.
- **Verdict:** GREEN, with `repair: failing files + N unreached steps green`
  as its step and `proof: repair` beside it — the same vocabulary as rung 2's
  `flake: …`, **no new verdict state**. The lineage reads it as GREEN: picks
  and landings resume, the episode ends. `gateSkipReason` and
  `browserStepsOwed` do not read it as the full gate: the next batch gate
  (ADR 0154's cadence, the cron, the heartbeat) gates the tip whole, once,
  and its full GREEN replaces the proof on the store. **The bisect's good
  bound walks past it** (`lastGreenOf`): a test the proof never ran may have
  gone red at the proof tip itself, so a later RED is bisected from the last
  FULL GREEN with the proof tip inside the range — a few more probes, the
  right culprit. `release` refuses it (`releaseDecision`): ADR 0116's "the
  release branch moves only to a full-gate GREEN on the exact tip" is
  unchanged, so the release gate runs the tip whole.
- **Never** under `--release`, nor in a hosted early run (it writes no
  GREEN), nor under `--full` (the by-hand full gate on a repair tip).

The steps the RED's run passed on the RED tip are trusted on the repair tip —
one hop, never two. What that trusts: a step that passed on the RED tip and
fails on the repair tip is a defect of the repair itself (or of a `--red-ok`
landing beside it), which the batch gate finds within one cadence and the
ladder bisects from the last full GREEN, the proof tip among the probes.
Accepted for the ~30 min per episode it returns.

## Amendment VI (2026-10-31, issue #7658) — a pure revert's lane, and a declared repair's place in the queue

Amendment V made a repair's tip GREEN in minutes; the revert still reached
it behind the queue's full lane and, in one episode, behind its own RED: PR
#7136, the ladder's revert for the RED at `5adf19f8`, sat `queue:held` for
2 h 40 (PRD issue #7645, the "revert impossible or `land-failed`" hours).

**Rule — the `revert` lane.** `check:lane` recognises a **pure revert**
with the predicate Amendment II uses for the `check:ui` exemption, applied
to EVERY changed path rather than the DOM-reachable ones
(`scripts/lib/revert-restores.ts`: `restoresParent`, which
`landingRestoresParent` now calls with the DOM paths): the branch's commits
name the reverted commits (`This reverts commit <sha>`, the line `git
revert` writes — read from git, since the queue's draft carries Mergify's
body), none of them is itself a revert (a revert of a revert re-applies the
culprit a RED proved bad), each is in HEAD's history, and every changed
path, renames split into both sides, is byte-identical to the parent of the
oldest reverted commit touching it. A `skin`, `engine` or `cards` diff that
is one plans the `revert` lane, in the queue as in `land:ready` (which then
owes no proof receipt: a revert adds no guarding test): no test, only
`tsc[all]` — the restored files can meet a newer neighbour's changed
signature — and the diff's `format`, `lint` and `cr:lint`, which judge it
against today's config and ledger. The `repair-proof` check — the RED's
failing tests re-run green — stays the PR's `pr-check` job, a land refusal
when red. A `full` diff keeps `check:pr` (a restored dependency or config is
a run-time change `tsc` cannot see); `docs` keeps its own lane. One hand
edit on the branch, on a culprit path or any other, and the diff takes the
lane its paths decide. What `tsc` cannot see is the batch gate's, bisected
from the last full GREEN as Amendment V says.

**Rule — priority, never held.** "Declared repair" is one set for every
reader before the merge — `pr-gate`, `land` and `repair-proof`: the
standing RED's repair issues plus every still-open one an earlier RED of the
run recorded (`readRepairRecords`, issue #7139; an unmerged repair's issue
is still open). `pr-gate` now fails its run when that set cannot be read,
where it used to read "none declared" and hold the repair silently. A PR
closing one gets `base-health` green (the queue admits it), which keeps it
out of `holdsBeforeRed`'s `queue:held`, and a green `declared-repair`
status that `.mergify.yml`'s priority rule reads: it jumps the queue it
unblocks, as the ladder's `Revert PR #` title already did. A green that no
longer holds (the RED cleared, the body dropped its closing line) is
withdrawn as `failure`; an ordinary PR never wears the context. Amendment
III's hold on every other PR stands; the dispatcher's `red` hold still
admits the repair pass (`holdAdmitsRepairs`).

## Amendment VII (2026-11-03, issue #7925) — the lane runner outranks the machine; the replay keeps a cadence

**What the shadow phase measured.** Amendment I retired the gate mutex on
the premise that "one `lane` runner per machine serialises heavy jobs by
construction", and promised a load wait only if red lanes appeared under
load. The premise holds for the `lane` runner and nothing else. On the
MacBook (8 cores, 16 GB) the `maint` runner's Bot-play replay (a 4-worker
sweep of every `ready` card), three `pass` runners and the owner's sessions
all ran beside health's `test` step. Before PR #7519 the replay yielded to
the mutex (issue #6524); afterwards it did not. From 2026-11-02 12:00Z to
11-03 07:00Z the replay ran 18 whole sweeps in 19 h, nearly back to back:
the Bot hash moved about 15 times a day, 101 of the week's 103 moves on real
code. Health's `test:app` went from a ~290 s median (10-20 → 10-30) to
680–2,511 s whenever the replay overlapped, and to 304 s on the one run it
did not. Two of those runs were RED on timeouts that cleared on re-run
(issue #7858, issue #7859, issue #7884).

**Decision — priority, not a wait.** Every runner was a launchd agent with
no `ProcessType`, so all were Standard, scheduled level with one another
and below the owner's apps. Measured the same day, as LaunchAgents on the
loaded MacBook (load 40–110), 4 CPU-bound processes took 5.7–6.6 s alone
and 8.3–11.1 s beside a 4-thread Standard spinner when Standard. When
Interactive they took 2.4–2.5 s, with or without the spinner. The `lane`
runner's unit is therefore `ProcessType` Interactive and every other role
Standard (`processTypeFor`, `scripts/lib/github-runner.ts`). Health and the
queue's lane take the cores they need first, and nothing waits, so no exit 77
and no machine admission come back. Lowering the sweep instead
(`taskpolicy -c utility`) protected a Standard health less and slowed the
sweep 1.6–9× under load, towards its 120-minute wall.

**Decision — the replay keeps a cadence.** A push-triggered replay sweeps
only when the base's last whole-sweep commit is at least
`botReplay.minIntervalMinutes` (240) old. The nightly, a dispatch and a
by-hand run always sweep (`scripts/lib/bot-replay-cadence.ts`). ADR 0159's
late Bot state is unchanged in kind. A held-back replay is owed only once a
push lands past the interval, so a `bot-hash` lag counts as late from that
push (`botHashLateSinceMs`). A quiet base waits for the nightly unfiled.

**Note (issue #10737, 2026-11-25).** A replay that started and did not land
counts for the cadence too. Its verdicts are journaled on the machine, so a
later replay of the same Bot hash is due at once and plays only what is
missing (`scripts/lib/bot-replay-journal.ts`), as long as the last attempt
added verdicts. The attempt is that machine's file, so `--settled` still
counts lateness from the last landed sweep. Two sweeps in a row hit the
wall that day, at 3192 and 4880 of 9258 cards, and nothing was kept.

**What would change the answer.** A health `test:app` beside live passes
still past 1.5× the quiet median with the lane Interactive (then the
`pass` runners' concurrency, or a lane wait, is next); the owner's
interactive sessions, which share the lane's level, becoming the contender;
the replay's verdict lag of up to 4 h hiding a Bot regression a sweep
would have attributed to one PR.

## What would change the answer

A per-minute Actions fee that reaches public repositories; Anthropic
disallowing subscription use on a self-hosted runner (then an API budget, or
no AFK); self-hosted runners proving unstable at ~10 jobs/hour; a product
need for a custom dashboard that the Actions UI cannot show.

## Amendment VIII (2026-11-03, issue #7990) — the fixer hands off; `land` retires

**What changed.** Amendment I kept `land` for one caller: the headless fixer
merged its repair synchronously, and `land` alone wrote the AMBER mark after a
proved repair. Both move, and `land` goes.

- **The fixer ends at `land:ready`,** like every other PR. Its verdict is
  `handed-off` (`handed-off-partial`), naming the PR; `landed` no longer exists,
  because no fixer can truthfully claim a merge that comes after it exits.
- **The ladder watches the PR,** as it already watched a revert's. In the queue
  → wait. Merged → wait for health on its tip. `land-failed`, closed unmerged,
  or held past 8 h → a used attempt, its PR withdrawn before the next rung.
  Waiting inside the fixer was the alternative: it holds a `pass` runner and a
  model turn for the queue's whole wait, against a 210-minute job, to buy a
  retry the next attempt already gives.
- **`release` waits,** because its next round must gate the repair's tip: up to
  2 h on the PR, then the handover.
- **AMBER is `health-early`'s** (`amber` job, `health:fix amber --sha=<tip>`,
  `repairAmberDecision`): on a push that merges a declared repair, the RED's
  failing tests run on the merged tip, one file per run, and ALL green writes
  AMBER and re-gates the queue. A commit status on the PR's head would have
  proved a tree the queue had since rebased; this proves the tree that landed,
  as `land` did.

**What is lost, on purpose.** A hosted run holds no reader key, so a RED naming
a corpus test earns no AMBER: the RED stands until health's repair proof
(Amendment V), minutes later. `land:ready` still runs those tests locally before
the hand-off. And a tip that earned AMBER is judged by the full gate rather than
the repair proof, which reads only a blocking lineage: the queue is already open
by then, so nobody waits on it.

**`gate:run` stays.** It is the gate rule's answer for any hand-run gate
(`/next-ticket`, `deny-guard.sh` § 3), not only `land`'s.

## Amendment IX (2026-11-04, issue #5658) — the template is a kernel, not a copy of these files

§6 says a new project copies five workflows, `.mergify.yml` and the
`/next-ticket` skill family, and brings four scripts of its own. Walking the
files showed that cannot work: those workflows call `afk:pass`, `check:lane`,
`pr:checks`, `pr:fixup`, `health:fix`, `health:bisect`, `post-merge` and
`derive:sync`, none of which a config block names. The real choice was to copy
that orchestration, which is two copies to keep in step, the condition this ADR
exists to end, or to write a smaller one.

**The owner chose the smaller one.** The template (`afk-pipeline-template`, its
own repository) is a kernel: bash, `git`, `jq` and `gh`, with the decisions in
pure `jq` files. It is a separate implementation of the same shape, and Tolaria
does not consume it. A fix in one reaches the other only by hand.

**What it keeps.** One pass per dispatch, the label as the claim, fork PRs on
hosted runners only, `trusted-author` and `base-health`, the Mergify queue with its
sticky-dequeue handling, health as a commit status, the fast-forward release.

**What it drops.** Scoped lanes (it runs the project's `check` and `test` whole),
the RED ladder (a RED emails the owner, who merges a PR labelled `repair`), the
verdict store, the two-machine topology, the token budget and the usage-limit
reading (a limit counts as a failed pass, so the failure streak stops it).

**§6 still holds in one respect:** nothing Tolaria-shaped leaks, and the template's
own test run fails if a Tolaria word appears in it.

Issue #5658 stays open until a second project has run a pass, a queue merge and a
health from the template, and the owner has approved its README. Until then
Mergify's behaviour under the kernel is unproven.

## Amendment X (2026-12-08, issue #12057) — the owner's sessions outrank AFK work; the dispatcher admits by host load

**What changed.** Amendment VII listed one thing that would change its answer:
the owner's interactive sessions becoming the contender. On 2026-12-07 that
happened. Six passes started at 18:10Z, three of them on the MacBook (M1 Pro: 6
performance and 2 efficiency cores, 16 GB, swap 2.1 of 3 GB in use). Two
`queue-lane` runs in that window took 1 h 53 and 2 h 08, against 6–25 min the
same day. Two passes (issue #12021, issue #11706) failed after more than 3 h,
and the owner's hand-run sessions stalled beside them. The dispatcher counts
free `pass` runners and the merge queue's depth (Amendment I, issue #6988). It
never reads the machine, and it cannot see a session the owner started in a
terminal.

**Decision — priority (issue #12057).** The owner's hand-run sessions outrank
AFK work. A `pass` runner's launchd unit is `ProcessType` Background. On Apple
Silicon that confines it to the efficiency cores and throttles its I/O, so the
owner's terminal and the `lane` runner (still Interactive) keep the
performance cores. `maint`, `seed` and `derive` stay Standard. Priority does
not ration memory, and memory is the MacBook's binding limit, so priority alone
is not enough.

**Decision — admission by host load (issue #12058, issue #12059, issue #12060).**
Before it claims an issue, the dispatcher admits a pass only if the target host
can carry it:

- every host's heartbeat publishes a Host Load Report (memory, swap, pressure,
  load, and the hand-run sessions and gates not descended from a runner) to the
  verdict store;
- every candidate issue carries a check weight, estimated from its
  `Target files` with the lane classifier (light `docs`/`cards`, medium
  `engine`, heavy `check:ui` or Bot);
- a slot counts only when the running passes' weights, a reserve for each
  hand-run session and the candidate's weight fit the host's budget. A memory
  or swap brake admits nothing. A stale report admits at most one pass.

This reverses Amendment I's "nothing waits for the machine" for the AFK side
only. The lane still waits for nothing. A load hold exits 0 and is not an idle
stall.

**What would change the answer.** Passes on the efficiency cores timing out in
`check:ui` or their targeted tests (INFRA counts up, pass wall time past 2× its
week-before median). Then the pass runner goes back to Standard and the
admission alone carries the priority. The other trigger is a budget that holds
AFK idle while the owner is away: hand-run sessions are counted by process
ancestry, and a forgotten idle terminal still reserves its share.
