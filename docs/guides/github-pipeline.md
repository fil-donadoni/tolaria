# GitHub pipeline — runners, labels, pause/resume, repository settings

Since the cut (ADR 0191, issue #12433) the pipeline is four things, all on
**GitHub-hosted runners**: a [gate](#gate) of minutes on every PR head and
every Mergify batch, [Mergify](#the-merge-queue) merging in batches, a
[Scheduled Health](#scheduled-health) run that files issues and never holds,
and one commit that regenerates derived state on the base after each batch
([`post-merge`](#post-merge) `housekeeping`). The owner's two machines run
agent passes ([`afk-pass`](#afk-pass)) and keep their own checkouts in sync;
no pipeline job names a [self-hosted runner](#g-runner). This guide is the
operating manual of that stack, and what it says is what runs.

| Read this                                                                                                         | When you want                                                             |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [gate](#gate), [scheduled-health](#scheduled-health), [The merge queue](#the-merge-queue)                         | what a merge waits on, what finds the rest, how a batch lands             |
| [Secrets](#secrets), [Repository settings](#repository-settings-checklist)                                        | what GitHub must be configured with                                       |
| [Workflows](#workflows)                                                                                           | one section per workflow: its trigger, runner, and what it does           |
| [The runners on a machine](#the-runners-on-a-machine), [Install](#install), [Pause and resume](#pause-and-resume) | set up, stop or restart a machine (agent passes)                          |
| [Jobs](#jobs)                                                                                                     | the shape every job shares, and the [structure guard](#g-structure-guard) |
| [A pass inside a job](#a-pass-inside-a-job)                                                                       | what an AFK session may and may not do                                    |
| [Troubleshooting](#troubleshooting), [Glossary](#glossary)                                                        | a symptom, or a term                                                      |

**The path of one PR.** A session or an [`afk-pass`](#afk-pass) hands off with
`bun run land:ready <PR#>` and waits for [`gate`](#gate) on its head
(`bun run gate:wait <PR#>`). Green, Mergify takes the PR into a batch, rebases
the batch into a draft, the same `gate` runs there with the browser smoke, and
the batch is squashed in. `housekeeping` regenerates the derived state in one
commit; [`pr-refresh`](#pr-refresh) rebases the queued PRs the batch
conflicts with. Every three hours [`scheduled-health`](#scheduled-health) runs
the full suite on the tip and files what it finds. A PR the queue refuses
(`.github/`, `.mergify.yml`) goes to the owner's `bun run merge:manual <PR#>`
([`owner-merge`](#owner-merge)). Release is unchanged until issue #12434.

**At the cut, an open PR has no `gate` run** — the trigger does not fire
retroactively, so a PR already `ready-to-land` waits forever and `gate:wait`
answers 75. One push, or close and reopen, starts it.

**The pipeline of before the cut is gone.** It was switched off at the cut
and deleted a week later, with no rollback used (issue #12440, ADR 0191 §9):
the per-PR lane, the health verdict and its RED ladder, the bisect and the
auto-revert, the queue's fixup and the post-merge seed, Bot replay and nightly
jobs. The cut's commit and this file's history are its record. The UI walk is
[`ui-nightly`](#ui-nightly) (issue #12435).

## Secrets

The cut adds two repository secrets (Settings → Secrets and variables →
Actions), created by the owner; [`prints-sync`](#prints-sync) reads a third,
`CONVEX_DEPLOY_KEY`, described in its section. A workflow from a fork never receives a secret, and both are
read only by jobs that run this repository's own code.

| Secret                     | What it is                                                                                                                                               | Read by                                                                                                                                                                                                         | Missing                                                                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VERDICT_STORE_READER_KEY` | the JSON of the Verdict Store's **read-only** service account key (`~/.config/tolaria/verdict-store-reader.json` on the owner's machines)                | `gate`'s `bot` job, `scheduled-health`'s `refit` and `post-merge`'s `housekeeping` (`derive:sync`'s refit): they pull the Verdict pack to refit the Bot's coefficients                                                                                                 | the weight fit is dropped with a printed notice (a fork PR, always): the pins are re-recorded over the committed weights and the reached Bot tests run on them; in `housekeeping`, `derive:sync` exits 1 saying the refit fitted nothing |
| `STAGING_PUSH_TOKEN`       | a **classic** personal access token of the admin account, scopes `repo` + `project` + `read:org` (a fine-grained one cannot write the board, which is a user project; without `read:org` `gh project item-add` fails `unknown owner type`, since it asks whether the owner is a user or an organization) | `post-merge` `housekeeping` (pushes the derived-state commit to the base, bypassing the ruleset as admin), `pr-refresh` (force-pushes rebased PRs), `scheduled-health` `report` and `ui-nightly` `ui:nightly-report` (file issues) | `housekeeping` and `pr-refresh` fail at checkout; `report` falls back to the job token                                   |

A push made with `GITHUB_TOKEN` does not start workflows; one made with the
PAT does, which is what lets a refreshed PR's `gate` run again.

## The runners on a machine

A machine declares how many [runners](#g-runner) of each
[role label](#g-label) it offers. Defaults:

| [Label](#g-label)   | MacBook | Huawei | What it runs                                                                                  |
| ------------------- | ------- | ------ | --------------------------------------------------------------------------------------------- |
| [`pass`](#g-pass)   | 2       | 2      | one Claude Code session (`/next-ticket`) per job                                              |
| [`lane`](#g-lane)   | 1       | 0      | nothing since the cut: the gates of the pipeline before ADR 0191 ran here (rule `lane-role`)  |
| [`maint`](#g-maint) | 1       | 1      | the machine duties: post-merge `sync` / `sweep`, `corpus-repin`, `bot-costs-refresh`          |
| [`seed`](#g-seed)   | 1       | 0      | nothing since `issue-band` went (issue #13737): it held the owner's Convex deployment's jobs  |
| `derive`            | 1       | 1      | nothing since the cut: its short duties moved to GitHub-hosted runners or were deleted        |
| `host:<name>`       | all     | all    | pins a job to one machine when it must                                                        |

GitHub adds `self-hosted`, the OS and the architecture to every runner by
itself. Each [runner](#g-runner) is named `<host>-<role>-<n>` (e.g.
`macbook-pass-2`) and lives in its own directory,
`~/.local/share/tolaria/actions-runner/<name>/`. The number of
[`pass`](#g-pass) runners IS the cap on concurrent Claude sessions on that
machine (ADR 0156 §1): size it by the Max subscription's usage limits, which
both machines share.

Every [runner](#g-runner) runs **as the owner's user** (Amendment I: no
dedicated system user), so a job sees the same Convex deployment, `gh` and
Claude logins, merge drivers and telemetry as an interactive session.
Its unit also exports `TOLARIA_PRIMARY_CHECKOUT`, the
[primary checkout](#g-primary-checkout) the install ran from: the source of
every [job worktree](#g-job-worktree). A runner installed before issue #5636
lacks it and fails every self-hosted job at its first step — re-run
`bun run runner install` on that machine (it restarts the idle runners).

## Install

From the [primary checkout](#g-primary-checkout) of each machine (the script
resolves it from any worktree too):

```bash
bun run runner install --dry-run --host macbook   # prints every step, runs nothing
bun run runner install --host macbook             # do it
bun run runner status                             # local services + GitHub's view
```

On the Huawei, `--host huawei`. Flags: `--pass N`, `--lane N`, `--maint N`, `--seed N`, `--derive N`,
`--no-convex` (MacBook: skip the [Convex agent](#g-convex-agent)). The first
run remembers host and counts in the [machine declaration](#g-declaration);
a later bare `bun run runner install` declares the same runners.

What `install` does, per [runner](#g-runner), only where the machine differs:

1. downloads the latest `actions/runner` release for this OS/arch once
   (cached under `~/.cache/tolaria/actions-runner/`) and unpacks it into the
   runner's directory;
2. registers it with `config.sh --unattended --replace` and its
   [labels](#g-label) — the registration token comes from
   `gh api -X POST repos/<owner>/<repo>/actions/runners/registration-token`,
   so the `gh` login must be the repository's admin;
3. installs its [user service](#g-user-service) and starts it — unless the
   runner is [paused](#g-pause), in which case it stays stopped.

Once per machine it also installs the [heartbeat](#heartbeat--the-fallback-clock),
the pipeline's clock when GitHub drops a schedule.

**Idempotent**: a second run on an unchanged machine changes nothing and
prints `nothing to do — this machine already matches` (after any standing
notes: [linger](#g-linger) off, a runner not declared). A changed unit
template is rewritten and its service restarted — **only when the runner
is idle** (issue #6467). Before planning, `install` reads GitHub's busy
view (the one `runner status` prints); a runner busy at that moment gets a
`.restart-pending` mark in its directory, its new unit written and a
deferral line instead of the restart:

```text
defer  macbook-pass-1: busy — restart deferred, re-run install when idle (`--force-restart` restarts it now)
```

and `install` exits 1. Re-run it once the runner is idle: the mark makes
it restart although the unit on disk already matches, then clears it (a
[paused](#g-pause) runner's mark is dropped: `resume` starts the new unit).
`install` fails closed: when GitHub cannot be read no running runner is
restarted (`GitHub's busy view is unreadable`), nor one the view does not
list (`absent from GitHub's busy view`); a stopped or new runner still
starts. A job that starts in the seconds between the read and the restart
is not covered. `--force-restart` restores the unconditional
restart (it kills a job in flight). `--dry-run` shows the deferrals and
exits 0. A [runner](#g-runner) installed but no
longer declared (you lowered `--pass`) is reported, never removed silently:
`bun run runner remove <name>` stops it, unregisters it from GitHub and
deletes its directory — refused for a running runner GitHub reports busy
(or cannot be asked about) unless `--force-restart`. Changing a registered
runner's [labels](#g-label) = `remove` it, then `install` again.

**Dead units** (issue #6019): an installed Tolaria unit
(`~/.config/systemd/user/tolaria-*.{service,timer}`,
`~/Library/LaunchAgents/com.tolaria.*.plist`) whose script is gone from the
checkout — the `tolaria-health` / `tolaria-reaper` units PR #5856 left behind
— is stopped, disabled and deleted (drop-ins with it) by `install`, or alone
by `bun run runner prune [--dry-run]`.

### MacBook — launchd

- One [launchd agent](#g-user-service) per [runner](#g-runner):
  `~/Library/LaunchAgents/com.tolaria.gh-runner.<name>.plist`, rendered from
  `scripts/runner-units/com.tolaria.gh-runner.plist`. It starts at login,
  `KeepAlive` restarts it when it dies, and it runs `run.sh` **under
  [`caffeinate -i -s`](#g-caffeinate)**: a sleeping MacBook fails every job in
  flight. Log: `~/.cache/tolaria/gh-runner/<name>.log`.
- **The `lane` runner is `ProcessType` Interactive, `pass` runners
  Background**, every other role Standard (issue #7925, issue #12057). A
  Standard agent is scheduled below the owner's apps, level with every other
  runner, so health's `test` step used to compete on equal terms with the
  Bot-play replay and the passes. A Background agent runs on the efficiency
  cores only, I/O-throttled, so AFK passes never take the performance cores
  from the owner's hand-run sessions or the lane (ADR 0156 Amendment X). A
  runner installed before a level changed keeps its old one: re-run
  `bun run runner install` once the runners are idle (it restarts the idle
  runners).
- **`convex dev` becomes a launchd agent** too, the
  [Convex agent](#g-convex-agent) `com.tolaria.convex`
  (`scripts/runner-units/com.tolaria.convex.plist`): `convex dev --local` in
  the [primary checkout](#g-primary-checkout), restarted when it dies. A job
  cannot own it — a job's processes die with the job. On the first install a
  `convex dev` that `convex:ensure` started still holds the port: stop it
  (`pkill -f 'convex dev'`) and the agent takes over within 10 s. Log:
  `~/.cache/tolaria/convex/agent.log`. Its environment carries
  `scripts/lib/convex-backend-env.ts` (issue #9105: one day of document
  history, not the backend's 14), pinned by
  `scripts/__tests__/convex-backend-env.test.ts`; an agent installed before
  it needs `bun run runner install` to pick it up.
- **`convex:ensure` knows the agent** (issue #6082): it hands a silent backend
  to launchd — wait, then `launchctl kickstart -k gui/$UID/com.tolaria.convex`;
  not loaded → `launchctl bootstrap` from the installed plist (fail closed
  naming the command when it is missing). It never SIGTERMs the agent's
  process (that only races `KeepAlive`), never spawns a `convex dev` beside
  it and writes no `convex-dev.pid`. A darwin checkout without the agent keeps
  the reclaim/spawn path.
- Every plist carries `node` on its `PATH` (the render refuses one without,
  issue #5598).

Check one: `launchctl print "gui/$(id -u)/com.tolaria.gh-runner.<name>" | grep -E 'state|last exit'`.

### Huawei — systemd

- One template [user service](#g-user-service),
  `~/.config/systemd/user/tolaria-gh-runner@.service`
  (`scripts/runner-units/tolaria-gh-runner@.service`); each
  [runner](#g-runner) is an instance, `tolaria-gh-runner@<name>.service`.
  `Restart=always`, and `KillMode=control-group` ends a job's whole tree with
  the unit. `PATH` is fixed — `~/.local/bin`, `~/.bun/bin`, the directory
  of `command -v node`, `/usr/local/bin`, `/usr/bin`, `/bin` — never the
  installing shell's, so a re-run from another directory does not rewrite
  the unit; `install` refuses when `node` is not on it.
- **[Linger](#g-linger)** keeps the services up with nobody logged in;
  `install` notes when it is off: `sudo loginctl enable-linger "$USER"`.
- The Huawei keeps its existing Convex unit, `tolaria-convex.service`
  (`docs/guides/huawei-runner.md` § Convex on the Huawei); `install` adds none.

Check one: `systemctl --user status tolaria-gh-runner@<name>.service`,
`journalctl --user -u tolaria-gh-runner@<name>.service -n 50`.

### Heartbeat — the fallback clock

**GitHub's `schedule` is best-effort** (issue #7445): measured, `afk-dispatch`'s
`*/30` fired 3–6 times a day with gaps of 3–6 h (one of 44 h), the pre-cut
health's two-hourly 3–5 times. The schedules stay, but the clock is the heartbeat (ADR
0156 Amendment IV): every ten minutes `bun run heartbeat`
(`scripts/heartbeat.ts`, decisions in `scripts/lib/heartbeat.ts`) dispatches
`afk-dispatch.yml` when its newest run, of any event, is older than 30 min and
none is queued or running. It dispatches nothing else (issue #12645):
[Scheduled Health](#scheduled-health) runs on GitHub's schedule and holds
nothing.

A disabled workflow (the kill switch) is never dispatched; an unreadable
fact dispatches nothing (the next tick is ten minutes away). Both machines
run it: each tick re-reads the facts right before dispatching, and each
workflow's concurrency group serialises a double fire.

The tick also **flags**, dispatching nothing (issue #9065): a `pr-gate` or
`owner-merge` `startup_failure` in the last 3 h with no later success (the run
URL is named), and a `ready-to-land` PR or `mergify/merge-queue/` draft whose
head has had no `trusted-author` status for 20 min (the PR is named). A flag
prints under `queue gate` in `runner status` and exits the tick 1. Cost: 3 `gh`
calls plus one status read per queued PR. No owner notification.

The tick also **publishes this host's Host Load Report** (issue #12058, ADR
0156 Amendment X): a `HOST_LOAD_<HOST>` repository Actions variable (`<HOST>` = the
`machine.json` host the runners are labelled with, the OS hostname when none is
installed), one per host, overwritten in place (a status per tick would crowd the tip's status
page), so the dispatcher can read each machine's load. Fields: `memFreePct`,
`swapUsedPct`, `pressure` (macOS `kern.memorystatus_vm_pressure_level`; Linux
PSI `some avg60`), `load1`, `ncpu`, `sampledAt`; `manualSessions` (`claude`
processes not below a runner's `Runner.Worker`, an owner's hand-run session),
`manualHeavy` (vitest, headless Chrome and Vite not below one: a hand-run gate
or `check:ui`), `passes` (running `pass`-runner jobs). The classifier is
`scripts/lib/host-load.ts` (pure, ps table in); `readHostLoad` returns the
report or `"stale"` when `sampledAt` is older than 2 × the heartbeat interval
(20 min). A sample that fails writes nothing, never a zero. Cost: 1 variable write
per tick. A gate `gate-run.sh` detached from its job counts as the runner's by its
working directory (`…/actions-runner/*/_work`). `runner status` prints it under `host load`.

| Machine | Unit                                                                                     | Log                                              |
| ------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------ |
| MacBook | `com.tolaria.heartbeat` launchd agent, `StartInterval` 600 s                             | `~/.cache/tolaria/heartbeat/agent.log`           |
| Huawei  | `tolaria-heartbeat.timer` → oneshot `tolaria-heartbeat.service`, `OnUnitActiveSec=10min` | `journalctl --user -u tolaria-heartbeat.service` |

Each tick writes `~/.cache/tolaria/heartbeat/last.json`;
`bun run runner status` prints it — last fire, and per clock `quiet`,
`DISPATCHED` or `dispatch FAILED` with the reason — and flag it **DEAD** past
30 min. `bun run heartbeat --dry-run` decides without dispatching or writing, and prints
this host's report (`host load      sampled — …`).

## Pause and resume

[Pause](#g-pause) a machine's [runners](#g-runner) while you work on it; the
other machine carries the queue:

```bash
bun run runner pause    # stop every runner here; they stay registered (GitHub shows them offline)
bun run runner resume   # start them again
```

`pause` writes a `.paused` mark in each runner's directory and disables its
[user service](#g-user-service) (`launchctl disable` + `bootout`;
`systemctl --user disable --now`), so neither a login nor a reboot brings it
back, and a later `install` leaves it stopped. `resume` reverses both. Both
accept `--dry-run`. **A job running at pause time is killed**, with no
busy check — GitHub marks it failed. Look at `bun run runner status` (the
`busy` column) before pausing in the middle of a Claude
[pass](#g-pass). `pause` never touches the
[Convex agent](#g-convex-agent).

## Jobs

### The shape of a job

Every job declares `timeout-minutes`, and every job with a `run:` step goes
through the [job setup](#g-job-setup) before its first one. What comes
before the job setup depends on the runner:

- **GitHub-hosted** (`runs-on: ubuntu-24.04`): `actions/checkout` pinned by
  SHA, `persist-credentials: false`. There is no primary checkout on a
  hosted VM, so `worktree:init` regenerates `convex/_generated` offline
  (`convex codegen --system-udfs`, no deployment).
- **Self-hosted** (`runs-on` with a [role label](#g-label)): never a clone.
  The first step cuts a [job worktree](#g-job-worktree) of the machine's
  [primary checkout](#g-primary-checkout) AT the job's
  `$GITHUB_WORKSPACE`, and the last step removes it `if: always()`:

```yaml
steps:
    - name: Job worktree
      shell: bash
      working-directory: ${{ runner.temp }}
      run: |
          git -C "$TOLARIA_PRIMARY_CHECKOUT" fetch --no-tags --no-write-fetch-head --quiet origin "$GITHUB_SHA"
          git -C "$TOLARIA_PRIMARY_CHECKOUT" show "$GITHUB_SHA:scripts/ci/job-worktree.sh" | bash -s -- create
    - uses: ./.github/actions/job-setup
    - run: bun run <the work>
    - name: Remove the job worktree
      if: always()
      shell: bash
      working-directory: ${{ runner.temp }}
      run: git -C "$TOLARIA_PRIMARY_CHECKOUT" show "$GITHUB_SHA:scripts/ci/job-worktree.sh" | bash -s -- remove
```

The script is read out of the primary's object store at the job's own
commit, since the job has no tree yet to run it from. Because the worktree
IS the workspace, `uses: ./.github/actions/job-setup` and every later step
run in it with no `working-directory`. A job killed before its last step
leaves its worktree registered (locked, if it died inside `worktree add`);
the next job on the same runner drops it before cutting its own. The job's
commit is held by `refs/ci/<runner name>` while the job runs. `shell: bash`
is what gives both steps `pipefail` — without it a failed `git show` pipes
nothing into `bash -s`, which exits 0. `remove` leaves an empty workspace
directory: the runner runs post steps there after the last step, which is
why the job setup nests no action (a nested action's post step could no
longer find it).

### The job setup

`.github/actions/job-setup` (a composite action), in order:

1. **masks the `gh` token** — a self-hosted job runs with the owner's `gh`
   login, and every signed-in GitHub user can read a public repository's
   logs;
2. **node** from `.nvmrc` (`scripts/ci/setup-node.sh`: the nodejs.org
   build) and **bun** from `.bun-version` (`scripts/ci/setup-bun.sh`: npm),
   both unpacked into the runner's own tool cache — never `~/.bun` or the
   owner's nvm, and no action for the allow-list to name or for a post step
   to outlive the worktree. The job's toolchain no longer depends on the
   service's `PATH` — the issue #5598 class;
3. `bun run worktree:init`, whose `bun install` is retried once (a
   registry fault on a fresh hosted VM clears on a second fetch, issue
   #11703) — unless the job passes `with: { bootstrap: toolchain }`.

`bootstrap: toolchain` is for a job whose steps read no `node_modules`,
corpus or generated file (a git-only planner, a bash verdict). Such a job then does not fetch packages or
a Scryfall bulk it never reads, so a fault there cannot red it. The
structure guard's `job-setup-contract` allows that one condition, on the
`worktree:init` step only, with `full` as the default.

### Public logs

A job never writes Claude's raw output to its log: a `claude` call runs
through `scripts/ci/run-quiet.sh <name> -- claude …`, which keeps the output
in `~/.cache/tolaria/jobs/<run id>-<attempt>/<name>.log` on the machine and
prints only the exit code and that path. The job summary and artifacts carry
numbers only. Masking hides the token in the LOG only: a self-hosted job runs
as the owner and can read the owner's `gh` and git credentials — which is
why no outsider-triggerable job may reach a self-hosted runner at all.

### Serialising heavy work

On a self-hosted runner, by [runner labels](#g-label), never by a
`concurrency` group: a group keeps ONE pending job and cancels the older
pending one, which would silently drop a duty. One [`maint`](#g-maint)
runner per machine runs one duty at a time. A hosted-only workflow may use a
group with `cancel-in-progress` to drop a superseded run (`gate` does). The
exceptions are the jobs that MUST run one at a time across machines and lose
nothing when a pending run is dropped: the [dispatcher](#g-dispatcher)
([§ afk-dispatch](#afk-dispatch)), the post-merge duty `housekeeping`
([§ post-merge](#post-merge)) and [`pr-refresh`](#pr-refresh), listed in
`SERIALISED_DISPATCHERS` / `SERIALISED_JOBS` of the
[structure guard](#g-structure-guard).

## Workflows

| Workflow                                                                                                               | Trigger                                                                                   | Runner                                                              | What it proves                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| [`gate`](#gate)                                                                                                        | `pull_request` (opened, synchronize, reopened) — PR heads and Mergify's batch drafts      | GitHub-hosted `ubuntu-24.04`                                        | the Batch Gate: types, reached tests, Bot (when owed), engine smoke; the browser smoke on a draft. The one required check  |
| [`scheduled-health`](#scheduled-health)                                                                                | every 3 h at `:20`, dispatch                                                              | GitHub-hosted `ubuntu-24.04`, 4 suite + 6 blade jobs                | the full suite on the base tip after a refit; files issues, uploads the red-test list the gate reads                       |
| [`ui-nightly`](#ui-nightly)                                                                                            | daily 01:30 UTC, dispatch                                                                 | GitHub-hosted `ubuntu-24.04`                                        | `check:ui --all` on the base tip; files issues per surface family, uploads the visual diff                                 |
| [`post-merge`](#post-merge)                                                                                            | push to the base branch, hourly, dispatch                                                 | `housekeeping`: GitHub-hosted; `sync`, `sweep`: `maint` per machine | the derived-state commit after each batch; the machines' own checkouts and worktrees                                       |
| [`pr-refresh`](#pr-refresh)                                                                                            | push to the base branch; every 30 min                                                     | GitHub-hosted `ubuntu-24.04`                                        | rebases the queued PRs the push conflicts with or touches                                                                  |
| [`release`](#release)                                                                                                  | dispatch (`dry_run`, `deploy_only`)                                                       | GitHub-hosted `ubuntu-24.04`                                        | a fast-forward of the release branch, the Vercel deploy, one request to production                                         |
| [`afk-dispatch`](#afk-dispatch)                                                                                        | `ready-for-agent` label, every 30 min, dispatch                                           | `[self-hosted, pass]`, one at a time                                | picks, claims and dispatches AFK passes, or holds                                                                          |
| [`afk-pass`](#afk-pass)                                                                                                | dispatch (`issue`, `model`, `resume`, `host`) — from the dispatcher                       | `[self-hosted, pass]` (+ `host:` for a resume)                      | one `/next-ticket` pass, its WIP push and its record                                                                       |
| [`pr-gate`](#pr-gate)                                                                                                  | `pull_request_target`, every 15 min, dispatch                                             | GitHub-hosted `ubuntu-24.04`                                        | the [`trusted-author`](#g-trusted-author) status                                                                           |
| [`owner-merge`](#owner-merge)                                                                                          | `pull_request_target`, `labeled` (`ready-to-land` only)                                   | GitHub-hosted `ubuntu-24.04`                                        | fails on purpose for a PR the queue refuses: the failed-run email is the owner's cue                                       |
| [`corpus-repin`](#corpus-repin)                                                                                        | Sunday 22:00 UTC, dispatch (`dry_run`)                                                    | `[self-hosted, maint]`                                              | re-pins the Card Corpus, regenerates what follows, settles the merge blockers, queues the PR                               |
| [`bot-costs-refresh`](#bot-costs-refresh)                                                                              | daily 04:30 UTC, dispatch                                                                 | `[self-hosted, maint, host:macbook]`                                | re-derives the bot test cost table from the pre-cut health's walls; a data PR only when a row changed                                 |
| [`prints-sync`](#prints-sync)                                                                                          | daily 03:17 UTC, dispatch                                                                 | GitHub-hosted `ubuntu-24.04`                                        | production's Card Prints tables match the release branch's definition set and Scryfall                                     |
| [`issue-conform`](#issue-conform) | issue `opened`, `edited`, `labeled` | GitHub-hosted `ubuntu-24.04` | every issue meets the conventions: readable `Target files`, Scryfall card links, area and type — or `needs-triage` and one comment saying what is owed |
| [`blade-census`](#blade-census)                                                                                        | Sunday 02:30 UTC, dispatch (`ref`, `variant`, `tier`, `match`, `iterations`, `fail_fast`) | GitHub-hosted `ubuntu-24.04`, 16 slices                             | one arm of a Bot flip census, off the owner's machines; the Sunday run files an issue on a red `must` entry (issue #12439) |
| [`arm-census`](#arm-census) | dispatch only (`ref`, `population_seed`, `seatings`, `iterations`, `only`, `games`) | GitHub-hosted `ubuntu-24.04`, 8 play + 16 shard jobs + merge | the Arm Census reading off the owner's machines; files nothing, no gate reads it (issue #11178) |
| [`blade-robustness`](#blade-robustness)                                                                                | daily 01:40 UTC, dispatch                                                                 | GitHub-hosted `ubuntu-24.04`, 8 parts + report                      | the robustness audit of the base tip; a red files an issue (issue #12439), no PR trigger                                   |
| [`bot-smoke`](#bot-smoke)                                                                                              | daily 04:10 UTC, dispatch                                                                 | GitHub-hosted `ubuntu-24.04`, smoke + report                        | the fifteen-game Bot-against-Bot smoke; a freeze files an issue (issue #12439)                                             |

### gate

`.github/workflows/gate.yml` — the Batch Gate (ADR 0191 §1, §2). It runs on
every PR head (`opened`, `synchronize`, `reopened`; never `edited`: it reads
the diff, and the body only for `Repairs:` lines) and, through the same
trigger, on the draft PR Mergify opens for a batch (head
`mergify/merge-queue/**`). A new push cancels the run of the old head
(`concurrency: gate-<PR>`). What a diff owes is decided by one pure planner,
`scripts/lib/gate-plan.ts`; `bun run batch:gate --plan` prints it locally and
`--job=<types|tests|bot>` runs one job's share.

| Job             | Runs on        | Does                                                                                                                                                                                                                                                                               |
| --------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types`         | head and draft | regenerates derived state in its own tree (never commits), then `tsc` on product code and the guards the planner admits for the diff                                                                                                                                               |
| `tests`         | head and draft | the tests ONE import hop from the diff plus the lane sentinels                                                                                                                                                                                                                     |
| `bot`           | head and draft | only when the diff touches the Bot: writes the Verdict Store reader key ([§ Secrets](#secrets)), refits, re-records the pinned artefacts, runs the reached Bot tests under their budget. A fork PR has no key: the fit is dropped, the pins re-recorded over the committed weights |
| `engine-smoke`  | head and draft | `bun run smoke:engine`: the engine throws nothing, priority advances, the state reloads                                                                                                                                                                                            |
| `browser-smoke` | draft only     | a local Convex deployment (`scripts/ci/local-backend.sh`), headless Chrome: log in, start a match, reach the board, one move, the Bot answers. Retried once on its infra exits (2, 3)                                                                                              |
| `gate`          | always         | the verdict: red when any job above failed or was cancelled. Its context, `gate`, is the required check and the queue's condition                                                                                                                                                  |

**A test already red on the base does not count** (ADR 0191 §1). `tests` and
`bot` begin with the step `Tests red on the base`: it downloads the
`red-tests` artifact of the last [`scheduled-health`](#scheduled-health) run
and passes it to the planner, which prints each such test as `forgiven`. No
artifact yet (the first hours after the cut) → nothing is forgiven. A PR
whose body carries `Repairs: <test file> [> suite > test]` un-forgives that
test: it must pass. On a batch draft the body is Mergify's, so `Repairs:` is
read on PR heads only — the head's own gate is where a repair is proven.

A red gate on a PR head labels a `ready-to-land` PR `land-failed`
(`.mergify.yml`); a red gate on a draft makes Mergify split the batch.
`bun run gate:wait <PR#>` is how a session waits for its head's verdict
(exit 0 green, 1 red with the red jobs named, 75 still running).

### scheduled-health

`.github/workflows/scheduled-health.yml` (ADR 0191 §3). Every three hours, and
on dispatch. **It reports; it never blocks**: no commit status is read by the
queue, `queue:plan` or the dispatcher.

| Job      | Does                                                                                                                                                                                                                                                                   |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tip`    | on a schedule, skips the run when the last `red-tests` artifact was built on this very sha (the base did not move); a dispatch always runs                                                                                                                             |
| `refit`  | refits the Bot's coefficients from the Verdict pack and re-records the pins, so a stale fit is never reported as a red test                                                                                                                                            |
| `guards` | `bun run health:guards`: the guards that are not vitest (`HEALTH_GUARD_STEPS`: ratchets, censuses, `cr:lint`, `check:ts` over the app and convex test files), each run whatever the one before said, each a section of the health log                                  |
| `suite` | the app and Bot suites (`test:app`, `test:bot`) in four vitest shards, each file retried once (`--retry=1`), each shard's output written as a section of the health log |
| `blade` | the blade `must` tier in six jobs; each runs the spec files `scripts/ci/health-blade-files.ts` names for its matrix index, two of the twelve heavy `blade.shard-N.spec.ts` each, one `test:blade` section of the health log per job |
| `report` | `bun run health:report`: groups the failures by family, opens one issue per family (`health-red`, `ready-for-agent`, board Priority P1 set once at creation, a `Target files` section, the commits since the last green run), comments `still red` on one that persists, closes one that went green; uploads `red-tests` (30 d) |

`red-tests.json` is `{ sha, at, red[], redSteps[], known, lastGreen }`: the
list [`gate`](#gate) forgives.

The blade tier is split by name, not by vitest's `--shard` (issue #12635):
`--shard` splits by file, blind to cost, and put the four heavy blade files on
two of four runners. Every blade spec file runs in exactly one `blade` job
(`scripts/lib/health-blade-split.ts`, `health-blade-split.bot.test.ts`), and the
structure guard's rule `health-blade-split` keeps the job matrix equal to
`HEALTH_BLADE_JOBS`. The measured times of the old split and the projection of
the new one: `docs/research/pipeline-reset-assumptions.md` § 4, Scheduled
Health's first run (`5045a7a51`, 2026-12-14).

`refit`, `suite`, `blade` and `guards` first run `derive:regenerate
--no-refit` in their own tree, committing nothing, as [`gate`](#gate) does
(issue #15185): the tip is derived-stale between a merge and its `derive:sync`
commit, and a run started there used to file a red no PR can repair. The
structure guard's rule `health-derived-fresh` keeps the step. A `derive:sync`
that fails is a red `housekeeping`, not a health family.

The guards outside vitest run in the `guards`
job (issue #12436); a drifted ratchet is a failed step family, so it opens a
`health-red` issue and never fails a PR. The Bot's long scheduled work is
issue #12439.

### ui-nightly

`.github/workflows/ui-nightly.yml` (ADR 0191 §6, issue #12435). Once a night
(01:30 UTC) and on dispatch, one job on a GitHub-hosted runner: no PR owes a
walk, and the walk never blocks or delays a release.

| Step                | Does                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| local backend       | `scripts/ci/local-backend.sh`: `catalogue:pack` (a retired twin leaves the base's Definition Index stale), `convex dev --local` (anonymous), throwaway auth keys, `seed:preset --all`                                                                       |
| the previous night  | the newest `ui-nightly` artifact of a scheduled or dispatched run on the base: last night's shots and `state.json`; none = every shot new                                       |
| `check:ui --all`    | every surface at every viewport, `--report=walk.json` (the verdict rows) and `--shots=shots/` (every measured cell, plain)                                                      |
| `ui:nightly-report` | one `health-red` issue per surface family with a red cell, through Scheduled Health's filer (`still red` comment, close when green); `index.html` + `changed/`: the visual diff |
| upload              | the `ui-nightly` artifact (14 d): shots, `walk.json`, `state.json`, `check-ui.log`, the report — what the next night reads                                                      |

A red walk is the issues' to report: the run stays green. A walk that reached
no verdict (`check:ui` exit 2, 3, 4, 77) fails the run for GitHub's mail and
touches no issue. Procedure and thresholds:
`docs/guides/browser-verification.md` § The headless lane.

```bash
gh workflow run ui-nightly.yml    # one walk now (needs the file on the default branch)
```

### Required checks

**Since the cut** the base branch's ruleset requires two contexts: **`gate`**
([§ gate](#gate)) and **`trusted-author`** ([`pr-gate`](#pr-gate)). The
refusals still owed before a hand-off are not statuses and no workflow runs
them: `scripts/pr-checks.ts` is a library (`PR_CHECK_NAMES`, `runPrCheck`) that
`land:ready` runs before it queues a PR (`LAND_CHECK_NAMES`, issue #12436) and
`bun run pr:body-check` runs on a body file. Each calls the pure function it
names, on the PR body and the diff `origin/<base>...HEAD` of the working tree.
`scenario` and `repair-proof` are retired with the debt they checked (ADR
0191 §5); `ui-receipt` is deleted with the receipt parser (issue #12435).

| Check                 | Refuses when                                                                                                                                                                        | Function reused                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `retired-rows`        | retired rows of `data/oracle-compiled.json` change and no `## Retired rows` line names them (ADR 0114 §1)                                                                           | `safeRetirementRefusal` (`lib/pr-refusals.ts`)         |
| `robustness-baseline` | the body closes the owner issue of a `ROBUSTNESS_BASELINE` row the tree still lists                                                                                                 | `robustnessBaselineRefusal`                            |
| `draft-audit`         | the diff touches the drafter, Auto-Build, Card Profiles, Archetype Catalogue or Capability registry and the body lacks a matching green `draft:audit:` line per scope (issue #8895) | `safeDraftAuditRefusal` (`lib/pr-refusals.ts`)         |

They are not queue conditions: Mergify judges those on the queue's draft,
whose body is Mergify's, so a check reading the PR body would be red there
and dequeue every PR ([the merge queue](#the-merge-queue), issue #5978). A
body edited after `land:ready` is not re-judged.

`land:ready` also **warns** (issue #14704), never refuses: when the diff touches
`convex/cards/sets/**` or `convex/gre/effects/scenarioGenerator.ts` it runs
`effectScriptSmoke.test.ts` — the gate never reaches it — and on a red prints
the site labels (new unguarded sites and stale baseline rows together) and
labels the PR anyway. It does not tell whether the base was already red.
Scheduled Health stays the only filer. The test also requires
`UNGUARDED_SMOKE_SITES_CEILING` to equal the baseline's row count.

### pr-refresh

`.github/workflows/pr-refresh.yml`, on a GitHub-hosted runner: it checks the
repository out with `STAGING_PUSH_TOKEN` ([§ Secrets](#secrets)), commits as
`tolaria-pipeline`, and its force-push starts the refreshed PR's `gate` again.
GitHub and Mergify do not run our merge drivers, and 37 % of PRs touch a
driven file, so a queued PR conflicts on a generated artefact the moment the
base moves. On every push to the base, and every 30 minutes as a backstop (no
range there: by conflict alone), it runs
`bun run pr-refresh -- --before <old tip> --after <new tip>`
(`scripts/pr-refresh.ts`). It lists the open `ready-to-land` PRs of this
repository (never a fork) and refreshes each one that GitHub reports
`CONFLICTING`, or whose files the push touched (`git diff --name-only
<before> <after>`). A queue PR (one without `merge:manual`) only when
`CONFLICTING` (issue #5983): a push to it dequeues it ("manually updated"),
and the queue's draft already tests it on the moved base, where the `gate`'s
`types` job regenerates derived state in its own tree. A PR Mergify holds
`queued` (its draft running or green) is never pushed unless `CONFLICTING`.
Per PR:

1. rebase its head onto the base in a throwaway worktree of the
   [primary checkout](#g-primary-checkout) (on the hosted runner, of its
   checkout), with **the shared rebase step**
   (`scripts/lib/rebase-resolve.ts`: `rebaseStep` — the `regenerated` and
   `cr-ledger` merge drivers fire here — then `resolve-generated-artifacts.ts`,
   which re-derives every `REGENERATED_ARTIFACTS` path a driver took a side
   of). A PR conflicting only on generated files is regenerated and pushed,
   with no pass;
2. push with `--force-with-lease` pinned to the head sha the PR was read at: a
   push a session made meanwhile wins, and this one is
   dropped (the PR stays queued, the log says why);
3. a conflict in a file no driver owns aborts the rebase and labels the PR
   `land-failed` with the conflicting paths as a comment — a repair pick for
   `queue:plan` (`/next-ticket <issue> --resume`), re-queued by
   `bun run land:ready <PR#>` after the fix.

**A new script-written committed file is classified in the same PR** (issue
#6116): every generated artefact a conflict could reach is either a row of
`REGENERATED_ARTIFACTS` in `scripts/lib/generated-artifacts.ts` — re-derivable
offline, its `.gitattributes` `merge=regenerated` row, its path in
`.prettierignore` so the generator's bytes ARE the committed bytes — a row of
`OTHER_MERGE_DRIVERS`, or a row of `UNREGENERATED_DATA` saying why it is
neither (sticky, human input, not offline, one-shot, blob). Step 1 then absorbs
its conflicts and no regeneration ever needs a format step.
`generated-artifact-merge.test.ts` reds on a tracked `data/` file with no row,
on a row matching nothing, and on a regenerated path Prettier would reformat. An unclassified one turns every collision into a
repair pass (PR #6064, PR #6068: the blade index).

Nothing else labels or comments: a failed fetch, a moved head, a refused push
or a resolver refusal (no Card Corpus cache on this machine) leaves the PR
queued. `--dry-run` does everything but push and label; `--pr N` restricts it
to one PR.

**It pushes with the owner's credentials** (`STAGING_PUSH_TOKEN`), never the
workflow token: a push made with `GITHUB_TOKEN` does not trigger other
workflows, so the PR's `gate` would never re-run on the refreshed head. The
workflow's `permissions` stay `contents: read`.

`branches: [staging]` in the workflow names the base by literal — a workflow
cannot read `tolaria.config.json`. Renaming the base (ADR 0116) means editing
that line too.

### post-merge

`.github/workflows/post-merge.yml` (ADR 0191 §2): what a merge to the base
obliges. `housekeeping` runs on a GitHub-hosted runner with
`STAGING_PUSH_TOKEN` ([§ Secrets](#secrets)) and is the ONE commit that
regenerates derived state on the base after each batch (ADR 0157 as amended
by ADR 0191), hourly as a backstop. `sync` and `sweep` stay on each machine's
`maint` runner — they tidy that machine's own checkout and worktrees, which
is not pipeline work. Three jobs:

| Job            | When                    | Runner                                    | Does                                                                                                                                                                                                                                          |
| -------------- | ----------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sync`         | every push to the base  | `[self-hosted, maint, host:<m>]`, amatrix | `bun run post-merge sync`: fast-forward the [primary checkout](#g-primary-checkout) to the pushed tip when it is derived-fresh, remove the merged PR's worktree                                                                                |
| `sweep`        | hourly at `:17`         | `[self-hosted, maint, host:<m>]`, amatrix | `bun run post-merge sweep`: remove the issue worktrees no merge cleans up ([§ Worktree removal](#worktree-removal)), then `convex:blob-gc --auto` (issue #9105: the local deployment's orphaned blobs, at most weekly by its stamp, never red) |
| `housekeeping` | a push; hourly at `:17` | GitHub-hosted `ubuntu-24.04`, one at time | `bun run housekeeping`: `gaps:sync` with its direct push, `derive:sync` (the base regenerates its derived state and pushes once), grammar residue, claim release, umbrella detach — in a worktree of its own                                  |

The pre-cut `seed`, `nightly`, `bot-replay` and `repair-watch` jobs are
deleted (issue #12440): preset scenarios are no longer owed, the Bot's long
scheduled work moved to GitHub-hosted workflows (issue #12439), and there is
no RED to watch. The Bot-play replay, `bun run derive:sync --replay-bot`
(issue #6463), survives as a by-hand command with no schedule.

The `host` matrix of `sync` lists the machines by their `host:<name>` label
(`macbook`, `huawei`); a third machine is a third entry. On the MacBook the
fast-forward is what makes `convex dev` serve the merged tree, since it
serves the deployment from the primary checkout. The merged PRs are read off
the pushed commits' subjects (a squash merge ends in ` (#N)`), the worktree
from each PR's head branch by the rule `wt:new` created it with.

**No job requires one host (issue #5873).** `housekeeping`'s state — the
watermark and retry list — is [shared state](#g-shared-state), one git ref
per key on origin (`refs/tolaria/state/<key>`, `scripts/lib/shared-state.ts`)
read at the start of a run and written back with a compare-and-swap, so a run
resumes exactly where the last one stopped. It does its work in a throwaway
worktree of `origin/<base>` (`<primary>-housekeeping-<pid>`, removed when the
run ends): `gaps:sync` reads the merged tree there and pushes its allowlist
commit from there; a push that loses a race is a failed sync (`gaps:sync`
exits 1 on it, issue #5871) — the batch is retried, the owner told. A
job-level concurrency group keeps it to one run at a time without cancelling
a run in progress (`dispatcher-serialised`). The structure guard's
`host-pinned` rule refuses a literal `host:<name>` on any self-hosted job, so
a machine that is offline or broken costs exactly its own `sync` and `sweep`
legs.

**The base writes its own derived state (ADR 0157 § Option 1b, issue
#6247).** The Oracle lockfile's header hashes and the four `data/catalogue/*`
files summarise the whole tree, so every PR that changed any row moved them
and two queued PRs collided on them textually. `housekeeping` runs
`derive:sync` (`scripts/derive-sync.ts`) on EVERY run, after `gaps:sync` and
`oracle:prune-regressions` so it builds on their commits: the **drift sweep**
(ADR 0158 § 2b, issue #6687) — the tip's `ready` rows whose Bot verdict was
not played on the definition the tip compiles (`staleVerdicts`), counted with
no lock; none → `oracle:compile --carry-bot`, else
`oracle:compile --play-misses` plays exactly them — the drift rows a
session's bare compile carried `botStale` (issue #6688) included — in place
up to `LOCK_FREE_MISSES`, the `job` tier past it, `oracle:index` for a card it brought into `ready`, the
miss count, played count and wall in the job summary — then `catalogue:pack`
on the tip in its worktree, the five paths (plus the card index)
compared blob by blob with the tip's, and ONE commit with exactly the changed
paths — none when the bytes agree — built on a scratch index
(`lib/commit-tree.ts`, the `gaps:sync` mechanics) and pushed once. A push
the base outran is **coalesced**: not rebuilt on the fetched tip, not
retried — the newer tip's own post-merge run regenerates from scratch, and
the hourly run is the backstop; a push refused with the base unmoved is the
run's red. The queue does not reset on the commit
(`merge_queue.reset_on_external_merge: never`, issue #6245). `sync` then
fast-forwards the primary checkout only to a **derived-fresh** tip — judged
on the job worktree by `derive:sync --fresh` (the header-hash tier of
`check:oracle` plus `catalogue:check`'s byte comparison, offline, about a
second) and always to the PUSHED tip, never the latest — so the deployment
never serves a catalogue that disagrees with its source; a stale tip is
logged and held, not a red, and the derive commit's own push brings the
fresh tip. Measured (MacBook, load 6): `derive:sync --fresh` 0.8 s; the write
path with the corpus cache 4.6 s plus one push.

**The PR never carries derived state (ADR 0157 § Option 1b, issue #6248).**
The generators still write the five derived paths locally — a worktree's
tests need fresh bytes — but at hand-off `bun run land:ready` restores them
to the merge-base before its pre-queue check: the four `data/catalogue/*`
files checked out whole, the lockfile's four header hashes rewritten over
the PR's rows (`lib/derived-in-pr.ts`), one commit under
`land:ready — derived state restored to the merge-base (ADR 0157)`, pushed —
nothing carried, no commit. After a restore the pre-queue steps judge the
tree as a draft (`TOLARIA_TREE_ROLE=draft`): rows per row, the header the
base's. `bun run check:derived-in-diff` (~0.3 s: `git diff --name-only` plus
two `git show`s of the header) reds a diff that still moves a catalogue file
or a header hash, the base's own `derive:sync` commits exempt by subject.
The artefact resolver (`lib/rebase-resolve.ts`, `pr-refresh`) takes a marked
catalogue file from the base instead of regenerating it, and puts the base's
header back over a regenerated lockfile. So a card or grammar PR's diff is
rows, sources and tests, GitHub merges it without our drivers, and every
merge is a derived-stale tip until `derive:sync`'s commit lands; the
[`gate`](#gate)'s `types` job and [`scheduled-health`](#scheduled-health)'s
judging jobs regenerate derived state in their own tree, so nothing they judge
depends on that commit.

**A red leg is heard.** `sync` heals a primary whose only divergence is
stranded `gaps:sync` allowlist commits (dropped with `reset --keep`; the next
sync re-derives them). Any other red `sync` leg, and a red `housekeeping`
(a PR left to retry, one given up on, a state it could not read or write),
notifies the owner (`lib/notify-owner.ts`:
`TOLARIA_NOTIFY_CMD`, else the desktop notifier) — once per distinct notice,
so a failure that repeats every push or every hour is one message, and a
green run makes the same failure news again. A diverged primary that is the
owner's own work is left standing and named in the notice: pull it by hand.
For the command to reach a job, `bun run runner install` writes the
installing shell's `TOLARIA_NOTIFY_CMD` into each runner's `.env`
(actions/runner loads it into every job). Install manages only that one line:
it sets or replaces it in place and keeps every other line (actions/runner's
own, hand-added ones such as `DATABASE_URL`, comments), writing nothing when
the line already holds the value, and nothing at all when the variable is unset
or empty; on a headless Linux runner the
desktop fallback reaches nobody, so set it there. A runner that is fully
offline notifies nobody by itself: its `sync` leg waits in the queue and
GitHub's failed-run mail, after 24 h, is the signal.

#### Worktree removal

Worktrees are machine-local, so both removers run on every machine (issue
#6083). Neither ever deletes a branch, local or remote: a closed or
abandoned PR's work stays recoverable.

- **`sync`, per merge.** The merged PR's head branch, trimmed (`gh` prints
  it with a trailing newline, which once made every merge skip its
  worktree), names the `wt:new` worktree. Every outcome is one line —
  `post-merge: PR #N: worktree … removed`, `… not on this machine`,
  `… is in use`, or `head branch "…" maps to no issue worktree`; a failed
  lookup or removal reds the leg and reaches the owner's notice.
- **`sweep`, hourly.** `wt:gc --issues-only` by another name: the same
  classifier (`scripts/worktree-gc.ts` § `classify`) over this machine's
  `feat|fix/issue-N` worktrees only, every one listed with its verdict. It
  removes one only when nothing is inside it (`lsof`), it is not locked, its
  tree is clean (a `git status` that fails counts as dirty), its issue
  carries no `in-progress` / `pr-open` claim, and either its PR merged — or,
  with every commit on `origin/<branch>` or in the base, its PR was closed
  unmerged, or it has no PR and has not changed
  for `ORPHAN_IDLE_MINUTES` (24 h). A claim is read off the labels: a dead
  pass's label is released by the dispatcher, after which the sweep sees the
  worktree as unclaimed. Any reading it cannot make keeps the worktree; a PR
  list or claim list it cannot read removes nothing and reds the leg. Like
  `housekeeping`, it fires from the default branch's copy of the workflow.

Orders that hold:

- **Every step runs, the job goes red if one failed.** A job can be re-run
  (`Re-run failed jobs`), and every step is idempotent.
- **Schedules fire from the default branch.** The hourly jobs start only once
  a release carries `post-merge.yml` to it. The hourly run is
  `housekeeping`'s retry for a PR whose steps failed (its state keeps them).
- **A worktree in use is left alone.** `sync` skips a worktree any process has
  as its cwd (`lsof`).
- **Schedules and dispatch run the release branch's scripts.** A schedule's
  `GITHUB_SHA` is the default branch tip, so a fix to `housekeeping` landed on
  the base is live only after the next release. `workflow_dispatch` takes a
  `job` input (`housekeeping` or `sweep`).
- **Serialised by the runner, and by a group where the duty is shared.** One
  `maint` runner per machine is an invariant here: a second one would let a
  machine's `sync` legs race on its primary checkout. `housekeeping` carries a
  job-level `concurrency: { group, cancel-in-progress: false }`; a pending run
  the group drops loses nothing (the next re-reads every fact from shared
  state).

`branches: [staging]` names the base by literal, as in
[`pr-refresh`](#pr-refresh).

### release

`.github/workflows/release.yml` (ADR 0191 §4, issue #12434): a fast-forward, a
deploy and one check that the app answers. It runs no suite, no repair rounds,
no health proof and no browser step, and the release record no longer
depends on a health verdict.

| Job       | When                                            | Runner                       | Runs                                                              |
| --------- | ----------------------------------------------- | ---------------------------- | ----------------------------------------------------------------- |
| `release` | dispatch (`dry_run`, default on; `deploy_only`; `pick`) | GitHub-hosted `ubuntu-24.04` | `bun run release` (`--dry-run`, `--deploy-only`, `--pick`), under `release` |

**What it does.** `release` pushes `<base tip>:refs/heads/<release>` — a plain
refspec, so git itself refuses a non-fast-forward; nothing passes `--force`.
It then waits for Vercel's `Vercel` commit status on that sha (Vercel builds
the release branch: `convex deploy`, `bun run build:deploy` — see [The
production build](land-and-release.md#the-production-build)): `failure` /
`error`, or no terminal state in 30 minutes, fails the run. A build that
failed is redeployed once through the Vercel Deploy Hook in the
`VERCEL_DEPLOY_HOOK_URL` repository secret. Last, ONE request goes to the
repository variable `PRODUCTION_URL`: HTTP 200 with the app's page. Then one public `decks:list` query goes to the
production Convex deployment in the repository variable
`PRODUCTION_CONVEX_URL`: an error, a timeout or an empty list is red (a
dropped answer is retried twice first; issue #15504). On an unchanged tree
nothing is pushed, and the run takes a deploy status read plus those two
requests.

**One fix alone.** With `pick=<sha>` the run ships that base commit and nothing
else, and pushes the base branch's reconciling merge with it ([Releasing one
fix alone](land-and-release.md#releasing-one-fix-alone), issue #15700).

**A red result does not roll back.** A failed deploy or a failed check opens
ONE issue, `Release <sha8> failed its post-deploy check` (`bug`,
`ready-for-agent`, `area:workflow`), and exits non-zero; a re-run on
the same sha, while that issue is open, files no second. Repair forward.

**The Sentry alert.** An alert rule named **`release: error rate (first
hour)`** in the project's Sentry watches the error rate of the new release for
its first hour and mails the admins. It is configured in Sentry (Alerts →
Create alert → Issue / Metric alert on `release:latest`, window one hour,
action: mail the admins), not in this repository: the rule's name is the
contract, and the owner creates it once.

**The Environment and the token.** The job declares `environment: release`.
Create it once (Settings → Environments) with the owner as a required
reviewer, so a dispatch waits for an approval. The push uses
`STAGING_PUSH_TOKEN` (the secret the derived-state commit uses), whose
identity must be the release branch's bypass; set `PRODUCTION_URL` and
`PRODUCTION_CONVEX_URL` under Settings → Variables.

```bash
gh workflow run release.yml -f dry_run=true --ref staging    # say what would move
gh workflow run release.yml -f dry_run=false --ref staging   # the release
gh workflow run release.yml -f dry_run=false -f deploy_only=true --ref staging  # the deploy and check alone
gh workflow run release.yml -f dry_run=false -f pick=<sha> --ref staging  # one fix alone
```

Orders that hold:

- **Dispatch needs the default branch.** `release.yml` starts only once a
  release carries it there.
- **The tip is the script's, not the job's.** `GITHUB_SHA` only names the
  job's scripts; the script fetches the base and pushes what it finds.

### afk-dispatch

`.github/workflows/afk-dispatch.yml` runs `bun run afk:dispatch`
(`scripts/afk-dispatch.ts`; every decision is a pure function in
`scripts/lib/afk-dispatch.ts`). It is the one place an AFK
[pass](#g-pass) starts from (ADR 0156 Amendment I): it picks as many issues
as there are free `pass` slots, claims each (`in-progress`, re-read just
before), and dispatches `afk-pass.yml` with inputs `issue`, `model` (the
picker's tier), `resume` and `host`.

**Triggers.** An issue labelled `ready-for-agent` (any other label skips the
job), a 30-minute `schedule` sweep, and `workflow_dispatch` — which every
`afk-pass` run sends at its end. That dispatch is created while the pass
still holds its runner: it refills the slot when it lands on that same
runner (counted as its own), otherwise the next trigger or sweep does. The
`schedule` sweep is best-effort — GitHub drops most of its runs — so the
clock under the event chain is the [heartbeat](#heartbeat--the-fallback-clock):
it dispatches the dispatcher when its newest run is 30 min old (issue #7445).

**One run at a time, across both machines.** The job declares
`concurrency: { group: afk-dispatch, cancel-in-progress: false }`: a running
dispatcher is never cancelled mid-claim, and a newer trigger displaces an
older pending one — harmless, since every run re-reads every fact. It is the
structure guard's one allowed group on a self-hosted job, and the guard
requires it (`dispatcher-serialised`); at job level, so a skipped run (an
`in-progress` label the dispatcher itself adds) never displaces a pending
one. Behind it, a fresh claim is taken only if the issue, read again, is
still queued and unclaimed.

**Free slots.** Every online, idle `pass` runner, plus the dispatcher's own
(it frees within seconds), minus the `afk-pass` runs still waiting for a
runner. A pass dispatched moments ago and not yet listed is not subtracted:
the worst case is one extra pass queued for a runner, never a double claim.
The log and summary print counts and issue numbers only — no host names on a
public log, except the host-load lines below (the issue's own format).

**Host load budget (issue #12060, ADR 0156 Amendment X).** A free slot is not
enough: before a claim, `hostAdmission` (`scripts/lib/afk-dispatch.ts`) reads
the host's [Host Load Report](#heartbeat--the-fallback-clock) and the check weight of every
running pass and of the candidate (issue #12059: 1 docs/cards, 2 engine/skin,
3 Bot/full). Hand-run sessions are reserved first:

- **Brake** — memory pressure warn/critical (PSI `some avg60` ≥ 10 on Linux),
  or swap ≥ `afkDispatch.hostBudget.swapBrakePct` (80): nothing is admitted.
- **Budget** — running weights + `manualSessions × manualReserve` (2) + the
  `heavyReserve` (2) while a hand-run gate runs + the candidate ≤ `units` (the
  MacBook 4; a host not named takes its core count).
- **Stale or missing report** — at most one running pass on that host.

A candidate that does not fit is skipped for a lighter one that does, in pick
order, never across priorities; a resume or repair follows the same budget (a repair
still precedes a fresh pick when both fit). Each refusal logs
`host <h>: load <used>/<units> (manual <n>, heavy <y/n>), #<issue> weight <w> — not admitted`;
a run that admits nothing for load exits 0 and does not count toward
`idleHours`. A device issue its host refuses explains only itself: the rest of
the queue still counts (issue #14282). `--dry-run` prints each host's budget line.

**Passes per machine (issue #12429, ADR 0191 §8).** A host never runs more
passes than its count, busy runners included: `tolaria.config.json`
`afkSlots` is the schedule (the MacBook one by day and three at night, from
08:00 / 22:00 Europe/Rome; the second machine three always), and one command
overrides it:

```bash
bun run afk:slots                          # schedule, override, when it ends
bun run afk:slots macbook 0 --for 3h       # no passes on the MacBook for 3 h
bun run afk:slots macbook 2 --until 23:30  # until the next 23:30 Rome
bun run afk:slots macbook 0 --for 3h --now # also cancel the excess running passes
```

The override is the repository variable `AFK_SLOTS_OVERRIDE` (one entry per
host, so an override for one host leaves the other's count unchanged), read by
every machine's dispatcher; it ends by itself and an expired one is ignored
and printed as expired. Without `--now` running passes drain; with it the
dispatcher cancels the newest excess ones. Default duration: 3 h. An unreadable
variable falls back to the schedule.

**What it picks** — through the picker (`scripts/lib/picker.ts`, the
`queue:plan` order and admission, [trusted authors](#g-trusted-authors) only,
HITL excluded):

1. **Resume** a dead pass: a claim whose last `afk-pass` run ended, with its
   branch pushed (or a PR the queue labelled `land-failed`). Pinned to the
   host that ran it (`host` input) while that host has a `pass` runner
   online — it waits there for a free slot; unpinned once the host is
   offline, since the branch is pushed. **A device label overrides this pin**
   (issue #13902): an issue carrying a mapped `device:<name>`
   (`afkDispatch.deviceHosts`) — resume, repair or fresh pick — is dispatched
   only with `host` set to that device's host, and only when that host has a
   free slot its load admits; otherwise it waits (a summary line names the
   issue and the device) and takes no batch place, and reserves no files or
   slots, from an issue another host could run (issue #14282). An unmapped `device:*` label, or two device labels, is never
   dispatched anywhere. `/next-ticket` runs `bun run device:preflight <N>`
   first and stops on another machine's issue.
2. **Release** an orphan: a claim whose last `afk-pass` run ended with
   nothing pushed.
3. **Fresh picks**, in the picker's order, one per remaining slot.

**Admission by queue depth** (issue #6988). The pipeline can produce faster
than the queue merges: on 2026-10-24 → 10-25, 127 passes met 70 merges
(2.9/h), every queued PR was rebased again and again before it entered, and
one fault dequeued the PRs stacked behind it. So the merge queue's depth is
an input, counted from the run's one `gh pr list` (a PR labelled both
`land-failed` and `ready-to-land` counts as failed):

| Count (`tolaria.config.json`)                                                                                                           | At or past it                                                                                                        | Derivation                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| open `ready-to-land` ≥ `afkDispatch.queueMax` (6)                                                                                       | no fresh pick; resumes and `land-failed` repairs still run                                                           | two hours of merges at the measured 2.9/h                                                                                             |
| open `land-failed` ≥ `afkDispatch.failedMax` (4)                                                                                        | repairs only — no resume, no fresh pick                                                                              | past it the queue is broken, not slow (18:55Z on 2026-10-25: 24, 16 with nothing wrong; issue #6957, issue #6986)                     |
| open `health-red` issues name > `afkDispatch.redMaxCount` (10) red tests, or the oldest is older than `afkDispatch.redMaxAgeHours` (48) | a fresh pick must be an issue health filed; resumes and repairs still run; `afkDispatch.knownRedIssues` are left out | Scheduled Health never blocks, so red piles up (ADR 0191 §3, issue #12437); the summary prints the count, the oldest age and the mode |

It is not a hold: repairs shrink the queue, so they keep their slots. The
run logs `hold: queue 9 ≥ 6 — no new pick` with the issues it held, exits 0
and notifies nobody — the normal regulator, not an incident; the next run
that reads a smaller count dispatches again. `--dry-run` prints both counts
beside the free slots. A queue that stops draining (stuck `ready-to-land`
PRs, `land-failed` ones no pass can repair) therefore stalls the dispatcher
in silence: the aged-repair email fires under a hold only, so read the
counts in the job summary.

A claim is never touched while an `afk-pass` run for it is queued or
running, while its PR waits in the queue (open, not `land-failed`), or when
no `afk-pass` run for it was created after the claim was taken (its newest
`in-progress` label event, less two minutes of clock slack). Such a claim is
a session outside the pipeline — an owner's `/next-ticket`, the old loop —
or the dispatcher's own claim whose run is not listed yet; an older run of
the same issue proves nothing about it, and an unreadable claim time holds
too. A pass run names its issue in its run name: `afk-pass #<N>`.

The claim itself is check-then-act (labels re-read, then `in-progress`
added): one run at a time makes it race-free between dispatchers, but only
best-effort against a human claiming the same issue in the same second.

**Holds** — the run dispatches nothing, prints why in its log and job
summary, and exits 0 ("nothing to do"); the next trigger re-checks. In order:

| Hold               | Holds while                                                                                                                                                                                                                                                                                                                                          | Lifts when                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `disabled`         | `afk-dispatch.yml` itself is disabled (a run queued before the kill switch)                                                                                                                                                                                                                                                                          | the workflow is enabled again                                                   |
| `no-pass-workflow` | `afk-pass.yml` is absent or disabled on the default branch (before issue #5650 landed, the dispatcher was inert)                                                                                                                                                                                                                                     | `afk-pass.yml` is on the default branch and enabled                             |
| `failure-streak`   | no healthy pass host is left: every online `pass` host has its own three consecutive failed `afk-pass` runs (`failure`, `timed_out`, `startup_failure`; a `cancelled` run, or a run lost with its runner, is passed over: it neither counts nor breaks the streak, issue #8315), or three failures sit on runners that cannot be read (issue #10632) | the owner acknowledges: `gh workflow run afk-dispatch.yml -f ack_failures=true` |
| `records-unknown`  | a pass that finished (success or failure) in the window has no readable `afk-pass-record` — its tokens and reset time would be missing                                                                                                                                                                                                               | the artifact reads, or the run leaves the window                                |
| `usage-limit`      | a pass's record names a usage-limit reset time still in the future                                                                                                                                                                                                                                                                                   | that time passes                                                                |
| `no-budget`        | the repository variable `AFK_TOKEN_BUDGET` is unset or 0 — the dispatcher never runs unbudgeted (ADR 0109)                                                                                                                                                                                                                                           | the owner sets it                                                               |
| `budget`           | the [budget reading](#g-budget-reading) is at or past `AFK_BUDGET_MAX_PCT` of `AFK_TOKEN_BUDGET`                                                                                                                                                                                                                                                     | the window slides past the spend                                                |
| (no free runner)   | every `pass` runner is busy or offline                                                                                                                                                                                                                                                                                                               | a pass ends (it dispatches the dispatcher)                                      |

The **failure streak is per host** (issue #10632): one machine with three
consecutive failed passes (a logged-out `claude` fails each in 2 s) is
**quarantined** — its runners offer no slot and it is not counted online —
while the other hosts keep dispatching; while any host is quarantined every
dispatch is pinned (`host` input) to the healthy host whose slot it took, and
a resume last run on the quarantined host goes to a healthy one. The ack lifts
every quarantine; without one, a quarantined host is tried again once its
failures sink below the walk's bound (`HOST_STREAK_MAX_READS` newer passes
elsewhere) — still broken, it is quarantined after three more failures, with a
new email. The hold
stands only once no healthy host is left. The first dispatcher run that sees a
new quarantine or the hold exits 1 — after its dispatches, under a quarantine —
so GitHub sends ONE failure email; later runs see that failed run and stay
quiet. Read the failed passes, then
acknowledge — the `ack_failures` dispatch carries `failures acknowledged` in
its run name, and only pass runs completed after it count. There is no hold
on the base's health (issue #12440): a red pile only narrows fresh picks
(the `health-red` row of the admission table above).

**Repository variables** (Actions → Variables; admin-only):

| Variable             | Meaning                                                         | Default |
| -------------------- | --------------------------------------------------------------- | ------- |
| `AFK_TOKEN_BUDGET`   | weighted tokens (`usage:window`'s unit) per window — required   | none    |
| `AFK_BUDGET_MAX_PCT` | percentage of the budget past which nothing new is dispatched   | 80      |
| `AFK_BUDGET_HOURS`   | the trailing window, hours                                      | 5       |
| `TRUSTED_AUTHORS`    | [trusted authors](#g-trusted-authors), commas or spaces between | owner   |

**The pass record.** Each `afk-pass` run uploads an artifact
`afk-pass-record` holding `record.json` (`PassRecord`, version 1, in
`scripts/lib/afk-dispatch.ts`): issue, PR, outcome, host, start and end,
duration, tokens per model, cost, and — when the pass hit the usage limit —
`usageLimitResetAt`. Numbers only: no Claude output.

**Kill switch.** Disable the workflow — Actions tab → afk-dispatch → "Disable
workflow", from any browser, or:

```bash
gh workflow disable afk-dispatch.yml   # no new pass starts; running passes finish
gh workflow enable afk-dispatch.yml    # resume; the next trigger dispatches
```

`bun run afk stop` / `bun run afk start` (the owner's `/afk`) flip the same
switch, each a no-op when it already stands — `start` also dispatches one run,
so passes start at once — and `bun run afk` alone reads it: ON/OFF, the live
passes, the last dispatcher run's report lines.

A pass already running is not touched; when it ends, the dispatch it sends
is refused by GitHub (a disabled workflow cannot be dispatched) — so
`afk-pass`'s final dispatch step must be `continue-on-error` (issue #5650),
or every pass during a kill would count toward a failure streak. A
dispatcher run already queued at the kill reads its own workflow's state and
holds (`disabled`). Its claim stays, and the
next enabled run resumes or releases it.

A dry run prints the plan without claiming, releasing or dispatching, on a
machine with the owner's `gh` login: `bun run afk:dispatch --dry-run`.

**A stalled PR warns instead of occupying files** (issue #8258, issue #10716).
The in-flight set counts every open PR's changed files as occupied, except a
_stalled_ PR: open, head commit unmoved for `queuePlan.stalledPrHours` in
`tolaria.config.json` (default 6), and no live pass on its issue — all three.
It occupies nothing, so overlapping candidates are admitted and a candidate
that lands first is the stalled PR's rebase to pay. `queue:plan` (the
`stalledPrs` list in its JSON, plus a stderr line) and this job's summary name
each: PR, issue, hours stalled, overlapping candidates. A warning only — the
PR is never closed, relabelled or edited. An unreadable head date reads as not
stalled. Three rules decide who is out of reach of it:

- **`ready-to-land` never stalls** — the merge queue owns it.
- **`land-failed` stalls only once no repair is owed it**: `repairDispatchables`
  (`scripts/lib/repair-dispatchables.ts`, the dispatcher's own list, never
  restated) no longer offers it — a pass already ran since the label
  (`repairAttempted`), or the repair cap (issue #6649) took it. A PR with a
  repair still owed keeps occupying. The list unreadable → every `land-failed`
  PR keeps occupying. Before issue #10716 every `land-failed` PR occupied
  forever: on 2026-11-24 → 11-25 two of them, waiting on a `merge:manual` PR,
  deferred all 320 candidates for ~16 h.
- **A claim label is not a live pass.** The liveness evidence is an `afk-pass`
  run that is queued or running for the issue (`livePassIssues`). The claim
  verdict reads `live` for any claim beside an open PR with no run of its own
  (an attended session's, or one whose pass ended), and counting that kept
  `ui-owed` PR #10476 — head unmoved since 2026-11-22, held by the UI batch —
  occupying files with nothing working on it. Runs unreadable → the old rule
  (a live claim is a live pass).

**An unqueued docs PR is listed, never silent** (issue #11700). A `docs/*` PR
carries no claim, so the stranded/recoverable reading never sees one whose
`land:ready` hand-off died: PR #11512 sat open and unlabelled for two days.
`queue:plan` lists every open, non-draft `docs/*` PR older than one hour
wearing neither `ready-to-land` nor `land-failed` (the `unqueued` list in its
JSON, plus a stderr line) with its recovery command,
`bun run gate:run land:ready <PR#>` from the PR's worktree. A PR opened by
`docs:ship --no-merge` carries a body line that exempts it. A listing only —
never a pick.

**A silent `dispatch: none` fails one run** (issue #10716). A run that
dispatches nothing, with a free `pass` slot, no hold (`planHoldLines`, queue
admission open) and `ready-for-agent` candidates deferred by files, exits 1
once `afkDispatch.idleHours` (default 4) have passed since the newest
`afk-pass` run started — and no pass is running — so GitHub emails the owner.
Once per episode, the aged-repair rule: a failed dispatcher run since the
threshold counts as the email. The line `idle: …` names the PRs whose files
defer the most candidates and every `merge:manual` PR waiting. A genuinely
empty queue defers nothing and never trips it.

**A zombie resume loop is stopped by the dispatcher** (issue #12065). A
resume is EMPTY when its pass ended with the issue's PR head SHA where the
previous pass of the issue left it and no PR label the previous one lacked
(the pass record's `resume`, `prHead` and `prLabels`, written by
[afk-pass](#afk-pass)). An issue the run would resume, or repair, whose
newest records end in `afkDispatch.zombieResumes` (default 3) consecutive
empty resumes trips the **resume breaker**, whatever keeps resuming it (the
`ui-owed` misread of issue #12064 resumed issue #11627 93 times in one day):
no pass is dispatched for it, it is handed back the `abort.md` way
(`in-progress`, `pr-open`, `ready-for-agent` and the assignee off,
`ready-for-human` on), ONE comment names the run count, the unchanged head and
the claim verdict the dispatcher kept reading, and the PR is left untouched.
The run lists every trip (`resume breaker: #N handed back …`) and exits 1
once, for the email: the hand-back takes the issue out of the queue, so no
later run trips it again. A fresh pick is the baseline and never counts; a
missing fact (no PR, an older record, an unread PR list) fails open. The
breaker reads the records the budget already downloads (`AFK_BUDGET_HOURS`):
a slower loop shows in the `afk-pass` records, which count empty resumes per issue.

### afk-pass

`.github/workflows/afk-pass.yml` runs ONE [pass](#g-pass): `bun run afk:pass`
(`scripts/afk-pass.ts`; every decision is a pure function in
`scripts/lib/afk-pass.ts`). Only the [dispatcher](#g-dispatcher) starts it,
with the issue it already claimed and the inputs `model`, `resume` and `host`
([§ afk-dispatch](#afk-dispatch)). The run is named `afk-pass #<N>`
(`afk-pass #<N> (resume)`): the name is how the dispatcher tells which claim
a run holds. Its runner is `[self-hosted, pass]`, plus `host:<host>` when a
resume is pinned — an input, never a literal (`host-pinned`).

**What the job does**, after the [job worktree](#g-job-worktree) and the
[job setup](#g-job-setup):

1. **launches the session** —
   `claude --model <tier> --session-id <uuid> -p "/next-ticket N" --output-format json`,
   `/next-ticket N --resume` for a resume, then the permission mode
   (`AFK_PASS_CLAUDE_ARGS` — the owner's call, with NO default: unset, the
   job refuses as `setup-failed` before any session starts, the loop's own
   rule). Its environment is the old loop's:
   `TOLARIA_LOOP_DRAIN=1` (the skill's hand-off detaches no driver),
   `TOLARIA_LOOP_RUN_ID=gh-<run id>-<attempt>` (the session-origin hook books
   the session under it), `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0`. The
   session reads `job.md` ([a pass inside a job](#a-pass-inside-a-job)) and
   pushes after every commit;
2. **bounds it** — `AFK_PASS_TIMEOUT_MIN` (default 180, at most 190) ends the
   session BEFORE the job's `timeout-minutes: 210`, so the record still gets
   written; a job killed by its own timeout leaves none (a `timed_out` run,
   which the dispatcher's `records-unknown` hold does not wait for);
3. **reads what the pass left** — the issue's open PR (by branch,
   `feat/issue-N` or `fix/issue-N`) and labels, the session's transcripts
   (`~/.claude/projects/*/<uuid>.jsonl` and its subagents' under
   `<uuid>/`) for tokens and the usage limit, the JSON result for the cost;
4. **pushes stopped work** — when the pass stopped short (usage limit,
   timeout, error, no hand-off) on its own issue branch, uncommitted work is
   committed as `wip(afk-pass): …` and the branch pushed, both
   `--no-verify` (no hook may refuse a stopped pass's push, and the work
   dies with the worktree): the next
   dispatch resumes it from `origin`. A detached HEAD, any other branch, a
   hand-off, an abort or an issue whose state could not be read is left
   alone — nothing here can push the base;
5. **writes the record** — `record.json` in `$RUNNER_TEMP/afk-pass-record`,
   uploaded as the `afk-pass-record` artifact `if: always()` (14 days), and
   the job summary; even a refused dispatch or a crash leaves one, and a
   job whose worktree or job setup failed gets a `setup-failed` record from
   a bash step (`if: failure()`, no bun needed). Beside the outcome it
   carries the [resume breaker](#afk-dispatch)'s facts: `resume` (the
   dispatch's input) and, when the issue's PR list was read, `prHead` (the
   PR's head SHA, `null` with no PR) and `prLabels`;
6. **refills the slot** — `gh workflow run afk-dispatch.yml`,
   `continue-on-error` (the kill switch refuses the dispatch).

**Outcomes** (the record's `outcome`), first match wins:

| Outcome        | When                                                                                                                                                                                                                 | Run   |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `handed-off`   | the issue's PR is labelled `ready-to-land`                                                                                                                                                                           | green |
| `closed`       | the issue is closed                                                                                                                                                                                                  | green |
| `usage-limit`  | a transcript carries the API's rate-limit refusal (`error: "rate_limit"`)                                                                                                                                            | green |
| `aborted`      | the issue holds neither `in-progress` nor `pr-open` (`abort.md` released)                                                                                                                                            | green |
| `timeout`      | the session ran past `AFK_PASS_TIMEOUT_MIN`                                                                                                                                                                          | red   |
| `error`        | `claude` exited non-zero, or the issue's state could not be read                                                                                                                                                     | red   |
| `no-hand-off`  | `claude` exited 0 with the claim still held and nothing in the queue                                                                                                                                                 | red   |
| `setup-failed` | the job setup failed, the dispatch's inputs are malformed, `AFK_PASS_CLAUDE_ARGS` is unset, or `claude` cannot be spawned (the pass prints the spawn error and releases its claim, issue #6217) — no session started | red   |

A red run counts toward the dispatcher's failure streak; its claim stands,
and the dispatcher resumes it (branch pushed) or releases it (nothing
pushed). **A usage limit** is green on purpose: the record's
`usageLimitResetAt` is the latest `resetsAt` the refusal named, and the
dispatcher holds every new pass until it passes (`usage-limit` hold). A
refusal naming no reset (a model that needs usage credits) holds one hour.

**Public logs.** The session's stdout (the JSON result) and stderr go to
`~/.cache/tolaria/jobs/<run id>-<attempt>/afk-pass-<N>.log` and
`.stderr.log` on the machine; the transcript stays in `~/.claude/projects`.
The log gets the exit code, the path and the outcome; the summary, issue,
PR, outcome, duration, cost and tokens per model — no host name. The `gh`
token is masked by the job setup.

**Repository variables** (beside the dispatcher's):

| Variable               | Meaning                                                                                                        | Default |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- | ------- |
| `AFK_PASS_CLAUDE_ARGS` | the session's extra `claude` arguments — its permission mode, e.g. `--dangerously-skip-permissions` — required | none    |
| `AFK_PASS_TIMEOUT_MIN` | the session's bound, minutes (at most 190)                                                                     | 180     |

Run one by hand (the issue must already be claimed — the job never claims):
`gh workflow run afk-pass.yml -f issue=<N> -f model=sonnet`.

### pr-gate

`.github/workflows/pr-gate.yml` posts one commit status on a PR's head sha,
`trusted-author`, the one the base's ruleset requires beside [`gate`](#gate);
`scripts/pr-gate.ts` is the I/O, `scripts/lib/pr-gate.ts`'s
`trustedAuthorStatus` the decision. It runs on `pull_request_target`
(`opened`, `synchronize`, `reopened`, `labeled`), so it is the **base's**
workflow and code that run, with a token that can write statuses: the job
checks out the base only and reads the PR as data — author, file list —
through the API, never its tree. A 15-minute `schedule` sweeps every
`ready-to-land` PR.

| Status                                | Green when                                                                                                                                          | Red when                                                                                                                                                     |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`trusted-author`](#g-trusted-author) | the author is in [`TRUSTED_AUTHORS`](#g-trusted-authors); Mergify's own queue PRs (`mergify[bot]`, `mergify/merge-queue/…`, same repository) always | the author is not, or the PR touches `.github/`, `.mergify/` or `.mergify.yml` (a rename counts both names), or its file list is truncated (over 3000 files) |

**Since the cut it holds nothing** (ADR 0191 §3, issue #12645):
`trusted-author` is the only status it posts. The pre-cut base-health status,
the RED hold and the declared-repair status were deleted with the old
pipeline (issue #12440); a `queue:held` label that hold left on a PR is
removed at the next re-gate (`gatePlan`).

A PR touching `.github/` — this workflow's own PRs included — is never
queueable: the owner merges it by hand. By hand: Actions → pr-gate → Run
workflow (input `pr` = one PR, empty = the queue), or locally, posting nothing:

```bash
TRUSTED_AUTHORS=<login> bun scripts/pr-gate.ts --dry-run --pr <N>
```

### owner-merge

`.github/workflows/owner-merge.yml` tells the owner, by email, that a
`ready-to-land` PR needs a hand merge (issue #6188). A PR touching `.github/`
or `.mergify.yml` (or by an untrusted author) is never queueable —
[`trusted-author`](#g-trusted-author) is red by design — and nothing else
merges it. `scripts/owner-merge.ts` is the I/O, `scripts/lib/owner-merge.ts`
the decision: `handsToQueue` over `trustedAuthorStatus`, the verdict
`land:ready` uses to choose the merger, never a second protected-path list.

It runs on `pull_request_target`, type `labeled` only; the job runs only when
the label just added is `ready-to-land` (any other label skips it, and a
skipped job sends no email). Queue-admitted → the job succeeds silently. Not
admitted → it **fails on purpose**, and GitHub's native failed-run email
(ADR 0156 §5) reaches the actor who added the label. Both paths add it as the
owner: a session's `land:ready` and an `afk-pass` job both run `gh` with the
owner's login. A label added with a job's own `GITHUB_TOKEN` fires no
workflow, so no job may add `ready-to-land` that way.

**The email.** Subject: `merge by hand: PR #N` (the run's name). The job
summary carries the PR link and title, why the queue refuses it (the
`trusted-author` description) and the checklist: `gate` green on the PR, then
merge it by hand (`bun run merge:manual`). One email per hand-off — no
`synchronize`, `edited`, `status` or `schedule` trigger; re-running
`land:ready` after a repair re-adds the label and sends one more.

**Owner-side setting.** GitHub → Settings → Notifications → Actions: email,
**failed workflows only**. Without it the failed run is only a red mark on the
Actions tab. The failed-run email is the pipeline's ONLY email channel, so
the same page also turns the rest off: under _Subscriptions_, **Watching**
and **Participating, @mentions and custom** → web only (email unchecked).
Every PR and issue is authored by the owner's account, so with email on there
the owner is mailed every Mergify comment, every squash merge and every
issue closed by a `Closes #N` — at 10 issues/h, hundreds a day. Same safety shape as [`pr-gate`](#pr-gate): the base's code, the
PR read as data through the API, nothing of it in a `run:` line, no secret.

### corpus-repin

`.github/workflows/corpus-repin.yml` (issue #6387): the weekly Card Corpus
re-pin. Nothing else moves the pin — the default `oracle:corpus` reproduces
it — so before this job every set released since the last hand re-pin was
missing from the lockfile, the compiled pool, the card index and the Full
Catalogue (issue #6367). One job, `bun run corpus:repin`, on any `maint`
runner, Sunday 22:00 UTC; dispatch with `dry_run` to see the plan.

1. The job worktree is cut at the default (release) branch; the script
   detaches it at `origin/<base>`, re-runs `worktree:init` and re-executes
   itself there. It **refuses to run in a primary checkout**: a re-pin there
   hands its corpus cache to every worktree still on the old pin.
2. It stops, green, when a PR on a `chore/corpus-repin-*` branch is still
   open, or when Scryfall's bulk is the pinned one.
3. `oracle:corpus --repin`, `oracle:compile` (the Bot sweep under the `job`
   tier — its exit 77 is the job's, INFRA, re-dispatch), `oracle:legality`,
   `oracle:index`, `oracle:pool`, `catalogue:build`.
4. The three merge blockers, settled unattended (owner's call, issue #6387;
   `scripts/lib/corpus-repin.ts`): - a card that left `ready` because it left the corpus → acknowledged
   `intended`; - any other `ready` loss → acknowledged `trackedBy` **one roll-up issue**
   the run files (`[Re-pin] ready losses and claims of the <date> corpus
re-pin`, `ready-for-agent`), listing each card and its new gap keys,
   for triage into Grammar Clusters; - an unclaimed card of an enforced Target → the claim its coverage
   verdict names (`missing`), written to the roll-up; a card no claim can
   settle fails the job; - a retired row the new Oracle text moved → a `## Retired rows` line
   naming the fields the compiler re-derived.
5. `check:oracle`, `check:targets`, `check:index`; commit on
   `chore/corpus-repin-<date>`, push, PR, `land:ready`.

Per-gap issues for the gaps the new corpus introduces are not the job's:
`gaps:sync` files them in post-merge [`housekeeping`](#post-merge) once the
PR lands, as for any merge. The corpus cache every later tree copies is
checked against its pin (issue #6381), so the merged re-pin is never
recompiled from an old cache by `derive:sync`.

### bot-costs-refresh

`.github/workflows/bot-costs-refresh.yml` (issue #6999, ADR 0154 §13): the
daily refresh of `data/bot-test-costs.json`. One job, `bun run
bot:costs:refresh`, on the MacBook's `maint` runner — it reads the per-file
walls the pre-cut health wrote to that machine's primary checkout
(`.claude/telemetry/health/durations/`). It stops, green, when a
`chore/bot-costs-refresh-*` PR is open or no row changed; otherwise it
commits the table, opens the PR and runs `land:ready`. Since issue #12440
nothing writes new walls there, so the committed table stands.

### issue-conform

`.github/workflows/issue-conform.yml` (issue #13719): on every issue
`opened`, `edited` and `labeled`, `bun run issue:conform <N>` brings the issue
to the conventions, whatever path filed it — a skill, a script, the web UI, an
MCP tool, a label added later. The rules are
[docs/agents/issue-tracker.md § Issue conformance](../agents/issue-tracker.md#issue-conformance-issue-13719);
the client-side guard (`deny-guard` § 8) stays as early feedback.
GitHub-hosted (`opened` is an outsider's event), job token with
`issues: write`; its own writes start no workflow, and one issue's burst of
events collapses into the last run (`concurrency`). Advisory: nothing waits on
it, and a failed run retries at the issue's next event.

`bun run issue:conform --open [--dry-run]` sweeps every open issue by hand.

### prints-sync

`.github/workflows/prints-sync.yml` (issue #12432, ADR 0191 § 4): the
production [`prints:sync`](land-and-release.md#card-prints-tables-where-printssync-runs-issue-5414-issue-7690),
once a day and on a dispatch (`gh workflow run prints-sync.yml`), on a free
GitHub-hosted runner. It checks out the release branch (`branches.release`),
bootstraps that tree and runs `bun run prints:sync:deploy` with the
`CONVEX_DEPLOY_KEY` repository secret (production's deploy key, the one the
Vercel build holds). No `--if-stale`: every run downloads the Scryfall bulk,
upserts only the buckets whose digest moved, and writes its row counts
(`scanned … matched …`, one `SYNC —` line per table) to the run summary. A
missing key or a failed batch reds the run. Before this workflow the sync was
the last step of the Vercel build.

### blade-census

`.github/workflows/blade-census.yml` (issue #9276): one arm of a Bot
[flip census](bot-glossary.md#flip-census) on free GitHub-hosted runners (the
repository is public), so a census never competes with the queue and the AFK
passes for the owner's CPUs. It runs on its own every Sunday 02:30 UTC on the
base tip with production defaults (issue #12439, ADR 0191 §2, §3): when the
merged summary reads `red entries N` with N > 0, `report` runs
`bun run health:report` — one issue (`health-red`, `area:game-bot`), a `still
red` comment while it persists, a close when a census is clean. A
[known failure](bot-glossary.md#known-failure) is counted on its own line, never
among the red entries. The `tier` input is left over from a retired second tier:
only `must` is accepted. A dispatched
arm is an experiment and files nothing. Dispatch it by hand:
`gh workflow run blade-census.yml -f ref=<branch> -f variant=<name>`. Sixteen
slices of the (entry, seed) job list run `bun run blade:census --slice i/16
--jobs 4`; `merge` joins them into the `blade-census` artifact and prints the
reds and the arm's performance and saturation readings in the run summary
(hosted-runner ms: a lab proxy for the trend, never a field figure). Compare two arms locally:
`gh run download <id> -n blade-census`, then
`bun run blade:census --diff base.json variant.json`. Beside the flips, the
diff lists the rows **made thin**: both arms decided by `material-tiebreak`
on the same pick, the root margin gap (chosen candidate's mean margin minus
the best other's, recorded per row) fallen under `CENSUS_THIN_GAP` from at or
above it; a file without the field reads "unknown", never zero. A report,
never a gate: no status, no label, no merge waits on it, no PR or push trigger.

### arm-census

`.github/workflows/arm-census.yml` (issue #11178): the
[Arm Census](arm-census.md) on free GitHub-hosted runners (the repository is
public). Dispatched by hand only —
`gh workflow run arm-census.yml -f ref=<branch>` — with no schedule, no PR or
push trigger; no gate reads it and it files nothing. `play` (eight jobs, four
processes each) plays every base game of the plan once and saves its root
positions (`bun run arm-census play --slice i/32`); `shard` (sixteen jobs,
four processes each) re-searches every saved position under every arm
(`bun run arm-census shard --slice i/64`), so a long game never has to fit
one six-hour job; `merge` joins the 64 shards, prints the reading in the run
summary and uploads the `arm-census` artifact. A tiny run:
`-f only=s1-vintage-cube-01 -f iterations=20`.

### blade-robustness

`.github/workflows/blade-robustness.yml` (issue #9361, ADR 0154 §16; on a
schedule since issue #12439, ADR 0191 §2, §3): the blade robustness audit
(`blade:robustness`, issue #4875) of the base tip, daily 01:40 UTC, on free
GitHub-hosted runners. It has **no PR or push trigger**: it was a PR check and
a queue condition, and is neither since the cut. The full `must` tier is
audited every time. Eight `audit part N` jobs (`timeout-minutes: 120`) each run
all four `robustness.shard-N.spec.ts` files on the runner's four vCPUs
(`TOLARIA_VITEST_WORKERS=4`), narrowed by `BLADE_ROBUSTNESS_PART=N/8` to a
cost-balanced part of each shard (`costBalancedSlice`, cost = the entry's
search iterations); the part count is the matrix length. Measured on PR #10333
(run 44746367265): parts took 21–30 min, the one holding the Oko loyalty entry
(1914 s alone) 61 min, so the timeout is ~2× the slowest part; an entry's own
timeout allows 400 ms a search iteration (264 ms measured on the Oko
unblockable-attacker board, issue #14290).
Each part first re-packs `data/catalogue/*` from the tree's lockfile rows
(`bun run catalogue:pack`, ~7 s) and uploads its log. `report` runs
`bun run health:report` on the parts' logs (`scripts/lib/health-issues.ts`):
one issue per failing entry file, a `still red` comment while it persists, a
close when the audit is green again; a part that died or was cut by the
timeout leaves a red step, never green. `scripts/blade-robustness-plan.ts`
(the PR-diff trigger) no longer feeds a workflow. No secret beyond
`STAGING_PUSH_TOKEN`, read-only token (`issues: write` on
`report` only), `persist-credentials: false`.

### bot-smoke

`.github/workflows/bot-smoke.yml` (issue #12439, ADR 0191 §2, §3): the full
Bot-against-Bot liveness smoke, daily 04:10 UTC, on a GitHub-hosted runner.
`bun run smoke:tier1 --workers 4` plays the fifteen Tier 1 matchups
(`scripts/tier1-smoke.ts`, which holds its search budget and per-game
ceiling); a game that ends on a harness guard, or outlives the ceiling while not
advancing, is a `FREEZE` row; one killed while still advancing at the usual
~100-plies-a-turn-or-fewer rate is a `slow` row, not a freeze (issues #12997,
#13090), unless more than half the games are slow. A killed row names the turn
and ply it reached. The `smoke` job never fails on a red smoke; `report`
hands the log to `bun run health:report`: one issue for the smoke (every freeze groups under the step), a `still red` comment while it persists, a close when the smoke
passes. The matchups of issue #3590 are `KNOWN_REDS` there — they open no issue
while that issue is open (it is closed today, so a freeze of those matchups
files one). No PR or push trigger; nothing a merge waits on.

### queue:churn

`bun run queue:churn --since <date> [--until <date>] [--json]` (issue #6171,
`scripts/queue-churn.ts`; the arithmetic is the pure `scripts/lib/queue-churn.ts`)
measures the merge queue's restarts over a window, read-only. A bare date is
UTC midnight; `--until` defaults to now. It prints, per merged PR:

- the queue's draft-lane runs, by conclusion (`running` = no conclusion yet).
  The draft lane was its own workflow until the cut (issue #12433); its file is
  deleted (issue #12440) but GitHub keeps its runs, so a window before the cut
  still reads them by name (`QUEUE_LANE_WORKFLOW`), and a window after it
  reads none;
- [`pr-refresh`](#pr-refresh) runs (one per push to the base);
- Mergify dequeues, by cause read off the comment's Mergify Payload
  (`dequeue_reason.code`; for `PR_DEQUEUED`, the unchecked queue conditions):
  `checks-failed`, `checks-timeout`, `conflict`, `ready-to-land-gone`,
  `manually-updated`, `interrupted`, `other`. A comment older than the code
  (before 2026-10-22) is read off its `## Reason` text.

Every slice of issue #6164 reports before/after against it. Baseline,
`--since 2026-10-20 --until 2026-10-20T15:00:00Z`: 14 merges, 30 draft-lane
runs (11 cancelled, 4 failure) = 2.14 per merge, 15 `pr-refresh` runs.

## The merge queue

`.mergify.yml` (ADR 0191 §2). Mergify reads it from the **base** branch, so a
PR is judged by the rules already merged, never by its own. It is the only
merger of a `ready-to-land` PR. `land:ready` adds `merge:manual` to a PR the
queue refuses — a marker [`pr-refresh`](#pr-refresh) reads, never a
condition. A PR touching `.github/` or `.mergify.yml` never enters the queue:
the owner merges it by hand.

| Rule                       | Value                                                                                                                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auto-queue                 | `merge_protections_settings.auto_merge_conditions`: `label=ready-to-land` — no `@mergifyio queue` comment needed                                                                                          |
| Entry (`queue_conditions`) | `ready-to-land`, no `land-failed`, [`gate`](#gate) green on the PR's own head, [`trusted-author`](#g-trusted-author) green, no file under `.github/`, no `.mergify.yml`                                   |
| Merge (`merge_conditions`) | [`gate`](#gate) green on the batch's draft — and nothing else                                                                                                                                             |
| Batch                      | `batch_size: 10`, `batch_max_wait_time: 5 minutes`: a batch closes at ten PRs or five minutes after its first                                                                                             |
| Draft, never in place      | `merge_conditions` differ from `queue_conditions`, so Mergify checks even a batch of one on a draft and the browser smoke always runs before a merge (it retired `allow_inplace_checks`)                  |
| Parallel checks            | `max_parallel_checks: 1` — one batch at a time                                                                                                                                                            |
| Timeout                    | `checks_timeout: 60 minutes`                                                                                                                                                                              |
| Out-of-queue push          | `reset_on_external_merge: never` (issue #6245) — the derived-state commit does not reset a running batch                                                                                                  |
| Priority                   | FIFO; `high` for a PR the owner labels `queue:priority`                                                                                                                                                   |
| Merge method               | `squash`                                                                                                                                                                                                  |
| A red batch                | Mergify splits it and re-checks the halves until the culprit is alone; the others merge. The culprit is dequeued: `ready-to-land` → `land-failed`, plus a comment linking the `gate` runs — a repair pick |
| Red on its own head        | a red `gate` keeps a PR out of the queue, so no dequeue names it: a `pull_request_rules` entry labels the `ready-to-land` PR `land-failed`                                                                |

**Nothing holds the queue.** There is no base-health condition, no hold
label, no priority for repairs, no hold of non-repairs: a red base is
Scheduled Health's to report (ADR 0191 §3).

**If batches are refused by the plan.** Batching on Mergify's Open Source
plan is the one part of the cut not provable before it runs. Should a queue
of several PRs keep landing one draft at a time, or Mergify report the
feature unavailable, set `batch_size: 1` (a `.mergify.yml` PR, merged by
hand): everything else — the gate, health, the debt — stands unchanged.

**Why `never` covers hand merges too** (issue #7068). Mergify offers
`always` or `never`, nothing conditional on what the external commit
touched. With `merge_method: squash` a PR lands on its own head, onto the
base as it is at merge time. So a commit that lands while a draft is being
checked produces a combination no gate ran: the draft was cut from the tip
before that commit. The commits that land outside the queue are
`derive:sync`, `gaps:sync` and `oracle:prune-regressions`, which write
only data files that the gate re-derives or reconciles (the lockfile header,
`data/catalogue/*`, the gap allowlist, the regression acknowledgements),
pushed by housekeeping on every merge batch, and `derive:sync` hourly too. The other source is a hand merge
(`merge:manual`, a `.github/` or `.mergify.yml` PR), which can touch
`scripts/`. `always` would bring back issue #6245 for every derived push
in order to cover the rare hand merge. With `max_parallel_checks: 1`, the
exposure is one batch draft's check window. A textual conflict still refuses
the squash. A semantic one is [Scheduled Health](#scheduled-health)'s to
find on the next tip, and is repaired forward (ADR 0191 §3).

`land-failed` is the repair pick's trigger (`afk-dispatch` re-fires the PR's
issue), and `-label=land-failed` keeps the PR out of the queue until the
repair's `land:ready` swaps the labels back. Mergify's default `dequeued`
label is off (`dequeued_label: null`).

**Where Mergify judges the entry conditions.** While a PR is queued, Mergify
re-checks the check conditions of `queue_conditions` on the queue's **draft**,
not on the PR (the draft's body lists them as "Required conditions to stay in
the queue"), and a PR dequeued because one stopped holding is not requeued by
itself: Mergify's lifecycle says it "must be fixed and requeued". So a check
in `queue_conditions` must be an entry gate a draft passes by construction:
`pr-gate` posts `trusted-author` green on a queue PR (issue #5978), and the
draft runs its own `gate`. A check that reads the PR's body (the
[pre-hand-off refusals](#required-checks)) can never be one: `land:ready`
runs those before the hand-off. A PR stranded anyway — `ready-to-land`, no
`land-failed`, `gate` and `trusted-author` green, no `queued` label (Mergify's own), its "Mergify Merge Queue" check
stuck on "conditions under evaluation" — re-enters with a comment:

```bash
gh pr comment <N> --body "@mergifyio requeue"
```

**Who lands a PR** is decided at hand-off (issue #5952). `land:ready`
computes the PR's [`trusted-author`](#g-trusted-author) verdict exactly as
`pr-gate` posts it (`trustedAuthorStatus`: a trusted author, a file list
that is not truncated, no path under `.github/` or `.mergify/` and no
`.mergify.yml`, a rename counting both names). Green, it adds only
`ready-to-land` (removing any `merge:manual`) and the queue lands the PR.
Otherwise it adds `merge:manual` and names the owner as the merger: since the cut-over the
land-runner no longer runs, and such a PR is merged by hand with
`bun run merge:manual <PR#>` (issue #6238). It refuses until the latest
`gate` run on the PR's current head has concluded `success` and that head
contains the base tip, since that run is the only gate such a PR's tree
gets. The web UI's merge button skips the check. A repair goes to the queue too, a PR the runner failed included
(issue #5986). The command's last line names the merger. It also makes
sure GitHub links the PR as closing the issue its branch names (a bare
`Closes #N`, appended when `closingIssuesReferences` lacks it), so the issue
closes at merge whoever merges. The decisions are
`scripts/lib/queue-hand-off.ts` (`handsToQueue`, `bodyWithClosingRef`,
`labelArgs`). There is no fallback merger any more: the land-runner's
two-week fallback window closed and its code was deleted (issue #5654).

So a PR has exactly one merger. Nothing is owed after a hand merge:
GitHub closes the issue through the closing ref `land:ready`
ensured, and [`post-merge`](#post-merge) does the rest for every merge,
whoever merged (`housekeeping` releases the claim). So `merge:manual` / a hand `pr-merge` leaves the owner nothing to
run: its last lines name `post-merge.yml` as the owner of those steps and
never send the merge to `land` (issue #6473).

The [structure guard](#the-structure-guard) pins the entry, merge,
and dequeue rows (`queue-entry`, `queue-merge`, `queue-dequeue`);
auto-queue, the batch and parallel-check sizes, the merge method,
`dequeued_label` and `status_comments` are not pinned.
A PR touching `.mergify.yml` never enters the queue itself — the owner
merges it by hand, as for `.github/` (ADR 0156 §8.4).

### The ruleset on the base branch

`staging: merges through the queue`: no deletion, no force-push, a pull
request required (no review, squash only), the [`gate`](#gate) and
[`trusted-author`](#g-trusted-author) statuses required. Bypass: the
repository admin role — the owner, for `gaps:sync`, `housekeeping`'s pushes,
`release` and the hand merges of `.github/` PRs. `Mergify Merge Queue` is not
required: it turns green only after Mergify's merge. A direct push from any
other identity is refused. The land-runner that merged before Mergify
(issue #5643) is deleted (issue #5654); should the queue stall, the owner
merges by hand with `bun run merge:manual <PR#>`.

## A pass inside a job

An `afk-pass` job (workflow: issue #5650; dispatcher: issue #5649) runs
`claude -p "/next-ticket N"` on a [`pass`](#g-pass) runner. The skill is the
same file an attended terminal reads; it detects the job by
`GITHUB_ACTIONS=true` and then reads `.claude/skills/next-ticket/job.md`,
which lists the only five differences:

| Step     | In a job                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Pick     | None. The dispatcher picked N and put it in the prompt; the pass never runs `queue:plan`.                                             |
| Model    | None. The dispatcher launched the session on the issue's `model:*` tier.                                                              |
| Claim    | None. The `in-progress` label is the claim, set by the dispatcher; the pass reads it back and never sets it.                          |
| Worktree | The [job worktree](#g-job-worktree), a detached HEAD at the base tip. The pass cuts `feat/issue-N` (or `fix/`) and pushes it at once. |
| Hand-off | `bun run land:ready <PR#>`.                                                                                                           |

**A pass's life**, in order:

1. the dispatcher labels the issue `in-progress` and dispatches `afk-pass`;
2. the job cuts its [job worktree](#g-job-worktree) and runs the
   [job setup](#g-job-setup);
3. the pass reads the issue, then `git switch -c feat/issue-N` and
   `git push -u origin HEAD`;
4. it implements, and **pushes after every commit** — the job has a
   `timeout-minutes` and its disk dies with it, so an unpushed commit is a
   lost one; a killed job is resumed from the pushed branch (a claim with no
   live `afk-pass` run is re-dispatched, and the skill's `--resume` path
   fetches the branch);
5. one review round, then it opens the PR and labels it `ready-to-land`;
6. it exits. The job's last step removes the worktree; the claim stands
   (`land:ready` moves it to `pr-open`) until the merge releases it. Only an
   abort has the pass remove the label itself. No PR owes a UI walk (issue
   #12435): a PR still wearing the retired `ui-owed` label is not handed off,
   so the dispatcher resumes it and the resume hands it to the queue.

**A repair pick** is the same issue re-fired by the `land-failed` label. The
failing run's log is on GitHub: the pass finds the failing check with
`gh pr checks <PR#> --json name,state,link` and reads it with
`gh run view <run-id> --log-failed` (to a file, then `grep`; see
[Public logs](#public-logs)).

**An abort** releases the claim with
`gh issue edit N --remove-label in-progress --remove-assignee @me` — label and
assignee together — after wiring the prerequisite or handing owner work back
as `ready-for-human` (`abort.md`).

### The session rule: no push to the base

`.claude/hooks/deny-guard.sh` § 2b denies a Bash `git push` that names the
base or release branch (`tolaria.config.json` → `branches`) as source or
destination — `origin main`, `HEAD:main`, `feat:main`, `+main`, `--all`,
`--mirror` — and a push with no refspec from a checkout that has one of them
checked out. A session's work reaches the base through a PR and the merge
queue, never through a push. `gaps:sync`, `release` and the queue push from
inside a `bun` process or Mergify, which the hook never sees, so they need
nothing. Moving a branch by hand on purpose says so in the command:

```bash
TOLARIA_ALLOW_BASE_PUSH=1 git push origin <ref>
```

The rule is pinned by `scripts/__tests__/hook-policy.test.ts` (§ 2b).
Force-pushing the base stays denied by § 2 whatever the hatch says.

## The structure guard

`scripts/__tests__/workflow-structure.test.ts` runs the pure check in
`scripts/ci/workflow-structure.ts` over `.github/workflows/*`,
`.github/actions/*/action.yml` and `.mergify.yml` (when present). The
[`gate`](#gate) runs it for a diff that reaches it, at ~0.1 s of tests. Each
line it prints names a rule:

| Rule                           | Fails when                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `outsider-reaches-self-hosted` | a self-hosted job sits in a workflow an outsider can trigger — anything but `schedule`, `workflow_dispatch`, `push` with a `branches:` filter Dependabot's branches cannot match, and `issues` limited to `labeled`/`unlabeled`                                                                                                                                                                                   |
| `pr-target-head-checkout`      | a `pull_request_target` job checks out anything but the base (`ref:` / `repository:` set) or fetches the PR head                                                                                                                                                                                                                                                                                                  |
| `unpinned-uses`                | a `uses:` is not pinned to a full commit SHA (local `./` excepted; `docker://` refused)                                                                                                                                                                                                                                                                                                                           |
| `reusable-call`                | a job calls a reusable workflow (the guard cannot see the callee's runner)                                                                                                                                                                                                                                                                                                                                        |
| `local-action-unscanned`       | a `uses: ./…` is not a `.github/actions/<name>/action.y[a]ml` the guard reads                                                                                                                                                                                                                                                                                                                                     |
| `unparseable`                  | a workflow, action or `.mergify.yml` does not parse as YAML, or a workflow has no `jobs:` mapping |
| `no-timeout`                   | a job has no positive `timeout-minutes`                                                                                                                                                                                                                                                                                                                                                                           |
| `no-toolchain`                 | a `run:` step comes before `uses: ./.github/actions/job-setup`                                                                                                                                                                                                                                                                                                                                                    |
| `concurrency-group`            | a self-hosted job, or a workflow holding one, declares `concurrency` — except the job-level group `dispatcher-serialised` requires |
| `dispatcher-serialised`        | a job of `afk-dispatch.yml` (`SERIALISED_DISPATCHERS`), or `post-merge.yml`'s `housekeeping` or `pr-refresh.yml`'s `refresh` (`SERIALISED_JOBS`), lacks a job-level `concurrency: { group, cancel-in-progress: false }` — two runs at once could claim one issue twice, move one watermark twice, or rebase and force-push one PR twice |
| `host-pinned`                  | a self-hosted job's `runs-on` names one machine by a literal `host:<name>` (issue #5873) — that machine offline holds the job for 24 h; a per-machine duty is a matrix (`host:${{ matrix.host }}`) or an input, a shared duty names no host; `HOST_PINNED_JOBS` waives it for a job nothing waits on (`bot-costs-refresh.yml`'s `refresh`, ADR 0159) |
| `lane-role`                    | any self-hosted job whose `runs-on` may reach a [`lane`](#g-lane) runner: names the role, a runner group or a whole-label expression, and no literal other role — no job runs there since ADR 0191 (ADR 0160, issue #6653); maintenance runs on [`maint`](#g-maint) |
| `self-hosted-clone`            | a self-hosted job uses `actions/checkout`                                                                                                                                                                                                                                                                                                                                                                         |
| `job-worktree`                 | a self-hosted job does not create the [job worktree](#g-job-worktree) first and remove it last `if: always()`, both under `shell: bash`                                                                                                                                                                                                                                                                           |
| `claude-raw-output`            | a `run:` line calls `claude` (or `claude-code`) and is not one `scripts/ci/run-quiet.sh` call; a `claude-code` action is refused as `unpinned-uses`                                                                                                                                                                                                                                                               |
| `job-setup-contract`           | the [job setup](#g-job-setup) lost its token mask, `setup-node.sh`, `setup-bun.sh` or `worktree:init`, or nests an action                                                                                                                                                                                                                                                                                         |
| `queue-entry`                  | a `.mergify.yml` queue rule's `queue_conditions` lack `label=ready-to-land`, `-label=land-failed`, `check-success=gate` (the Batch Gate on the PR's own head), `trusted-author` green, `-files~=^\.github/` or `-files=.mergify.yml`; or still require a marker label (`label=merge:manual`) |
| `queue-merge`                  | a queue rule's `merge_conditions` are anything but `check-success=gate` alone, or it carries `allow_inplace_checks`, which Mergify retired                                                                                                                                                                                                                                                                        |
| `queue-dequeue`                | no `pull_request_rules` entry turns a `checks-failed`/`checks-timeout` dequeue into `land-failed` (removing `ready-to-land`) with a comment carrying a link; or a check the queue entry reads (bar `trusted-author`) has no rule labelling a `ready-to-land` PR with it red `land-failed` (issue #10633) |
| `draft-body-read`              | a job reading `github.event.pull_request.body` runs on the queue's drafts, where the body is Mergify's batch description — unless the read is guarded in its own expression (`!startsWith(github.head_ref, 'mergify/merge-queue/') && …body`) |
| `owner-merge-trigger`          | `owner-merge.yml` fires on anything but `pull_request_target` `labeled`, its job lacks `if: github.event.label.name == 'ready-to-land'`, or checks out nothing ([`owner-merge`](#owner-merge))                                                                                                                                                                                                                    |
| `pass-run-name`                | `afk-pass.yml`'s `run-name` does not render to the string the dispatcher identifies a pass run by (`passRunIssue`) — an unquoted ` #` reads as a YAML comment (issue #6194) |
| `pass-setup-record`            | `afk-pass.yml`'s `Record a failed setup` step does not run from `runner.temp` and recreate the workspace — a pass run with no record holds the dispatcher (`records-unknown`, issue #6781) |
| `pipeline-hosted`              | a self-hosted job in a `HOSTED_PIPELINE_WORKFLOWS` workflow (`gate`, `scheduled-health`, `ui-nightly`, `pr-refresh`, `release`) or a `HOSTED_PIPELINE_JOBS` job (`post-merge.yml`'s `housekeeping`) — every pipeline job runs on a GitHub-hosted runner (ADR 0191 §2) |
| `health-blade-split`            | Scheduled Health runs the blade config under vitest's `--shard`, or no job asks `scripts/ci/health-blade-files.ts` for its files by `${{ matrix.index }}`, or that job's matrix is not exactly `index: 1..HEALTH_BLADE_JOBS` (issue #12635) |
| `health-derived-fresh`          | a Scheduled Health job refits, runs vitest or runs `health:guards` with no earlier `derive:regenerate --no-refit` step (issue #15185) |

Every rule fails closed: only ONE spelled-out hosted image (`ubuntu-24.04`,
`macos-15`, …) counts as GitHub-hosted. Anything else — an expression, a
group, a list, and `Linux`, `macOS`, `X64`, `ARM64`, which every self-hosted
runner also carries and GitHub matches case-insensitively — is self-hosted.
`CENSUS_TESTS` (`scripts/lib/census-tests.ts`) admits `.github/`,
`.mergify.yml` and `scripts/ci/`, so a diff touching only a workflow file
still runs the guard in its gate.

## Repository settings checklist

The repository is public: these settings, not the workflow files, are what
keep an outsider's code off the [runners](#g-runner). Set once, by the owner,
in the repository's Settings; a slice that needs a new one adds its row here.

- [ ] **Actions → General → Fork pull request workflows from outside
      collaborators: "Require approval for all external contributors".** The
      barrier that matters: a fork PR can rewrite any check in its own workflow
      files.
- [ ] **Actions → General → Workflow permissions: "Read repository contents
      and packages permissions"** (read-only default `GITHUB_TOKEN`); a job
      that writes asks for its permission explicitly.
- [ ] **Actions → Variables → Repository variable
      [`TRUSTED_AUTHORS`](#g-trusted-authors)**, seeded with the owner's login
      (who also authors the loop's PRs). Admin-only, out of any PR's reach.
- [ ] **Actions → Variables → `AFK_TOKEN_BUDGET`** (and, optionally,
      `AFK_BUDGET_MAX_PCT`, `AFK_BUDGET_HOURS`) before the
      [dispatcher](#g-dispatcher) is meant to start passes
      ([§ afk-dispatch](#afk-dispatch)); unset, it holds.
- [ ] **The secrets of [§ Secrets](#secrets)** exist. No workflow reads any
      other: Claude's and `gh`'s credentials stay on the
      machines, in the owner's user.
- [ ] **Rules → the base branch's ruleset → Require status checks:**
      `gate` and `trusted-author`. Admin bypass stays on (the derived-state
      commit and `merge:manual` use it).
- [ ] **Mergify** is installed on the repository; its batch settings are in
      `.mergify.yml`, nothing in its dashboard.
- [ ] **Actions → Runners** lists every [runner](#g-runner) of both machines
      online, with its [labels](#g-label) (`bun run runner status` prints the
      same).

- [ ] **Actions → General → Allow actions: GitHub-owned + the pinned
      third-party ones the workflows name.** Today the workflows use only
      GitHub-owned `actions/checkout` and `actions/upload-artifact`
      ([`afk-pass`](#afk-pass)'s record); node and bun are installed by
      script precisely so the allow-list needs no entry.
- [ ] **Both machines' runners re-installed after issue #5636**
      (`bun run runner install`), so their units export
      `TOLARIA_PRIMARY_CHECKOUT`.

`pr-gate` needs nothing beyond `TRUSTED_AUTHORS`: its token asks for
`statuses: write` itself.

## Where the flow fails

Review of 12–18 October 2026, under the pipeline before the cut: 151 merged
PRs, 52 of them (34 %) with at least one `land-failed`. The 113 failure
comments are 77 **episodes**, an episode being one PR head failing for one
reason, however many attempts it took. The classes still apply to the flow of
today; read this before adding a check.

### The flow, one owner per step

1. The session implements and runs targeted tests
   (`bunx vitest run <paths>`). It hands off with `bun run land:ready <PR#>`
   — the [pre-hand-off refusals](#required-checks), the derived-state restore,
   `ready-to-land` — and never merges.
2. [`gate`](#gate) runs on the PR head; `bun run gate:wait <PR#>` reads it. A
   red labels the PR `land-failed`, a repair pick.
3. The queue admits the PR only when its entry checks
   ([`gate`](#gate), [`trusted-author`](#g-trusted-author)) are green.
4. [Mergify](#the-merge-queue) batches it; the same `gate`, plus the browser
   smoke, runs on the batch draft. A red batch is split until the culprit is
   alone and dequeued `land-failed`.
5. [`pr-refresh`](#pr-refresh) rebases a queued PR the base push conflicts
   with, regenerating generated artefacts instead of failing it.
6. [`post-merge`](#post-merge) `housekeeping` writes the derived-state commit;
   `sync` and `sweep` tidy each machine.
7. [`scheduled-health`](#scheduled-health) runs the full suite on the tip
   every three hours and files one `health-red` issue per failure family —
   repaired forward, never a hold.

### Failure classes

| Class                          | Episodes | Should be caught by                       | The gap                                                                                                                                     | Fix                                                                       |
| ------------------------------ | -------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Rebase conflict                | 21       | the picker's `## Target files` overlap    | append-only lists (blade registry, grammar fixtures, round-trip pins) and this guide, which every slice edits                               | issue #5942 (owner's pick, no new driver)                                 |
| The PR's own defect            | ~15      | the session's targeted runs, then step 2  | a PR merged with its own check red                                                                                                          | closed: `check-success=gate` in `queue_conditions`                        |
| Tree moved under the check     | 8        | —                                         | the guard compared the stash list, shared by every worktree: another session's lint-staged commit reds the check                            | issue #5993: only HEAD and status count as a move                         |
| Load-sensitive tooling test    | ~7       | —                                         | tests asserting on wall-clock time or machine load                                                                                          | issue #5874; wall-clock asserts live in `*.perf.test.ts`, never gated     |
| Defect inherited from the base | ~6       | the culprit's own gate                    | a whole-tree guard the culprit's diff never reaches: the blade-index drift test, a CR ledger stale entry its merge driver revives           | issue #5940, issue #5677; today Scheduled Health files it                 |
| Environment                    | ~3       | the [job setup](#g-job-setup)'s toolchain | `node` missing from a service's `PATH`                                                                                                      | closed (the pinned toolchain)                                             |

### The rule for the next gap

1. Name the class and the step that should have caught it.
2. Close it with the cheapest of: delete a duplicate authority; add a row to a
   table that already exists (`GUARD_TABLE`, `queue_conditions`,
   `REGENERATED_ARTIFACTS`); feed an existing classification. Only then a new
   check, stating its measured cost (`docs/agents/quality-gates.md`).
3. Count episodes, not attempts.

## Troubleshooting

| Symptom                                        | Look at                                                                                                                                                                               |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `could not get a registration token`           | the `gh` login is not the repository's admin: `gh auth status`                                                                                                                        |
| `node not resolvable on the rendered PATH`     | run `install` from a shell where `command -v node` resolves                                                                                                                           |
| a [runner](#g-runner) offline on GitHub        | `bun run runner status`; `paused` = expected; `STOPPED` = its log (MacBook) or `journalctl` (Huawei)                                                                                  |
| the loop idle, no `afk-dispatch` run for hours | `bun run runner status`: heartbeat `DEAD` → `bun run runner install` (or its log); `dispatch FAILED` → the `gh` login                                                                 |
| the [Convex agent](#g-convex-agent) restarts   | `~/.cache/tolaria/convex/agent.log` — usually a second `convex dev` holding the port                                                                                                  |
| `TOLARIA_PRIMARY_CHECKOUT is unset`            | the runner predates issue #5636: `bun run runner install` on that machine                                                                                                             |
| `deny-guard` blocks a `git push` of a session  | the push names the base/release branch, or is a bare push from a checkout on it: push the feature branch, or use `TOLARIA_ALLOW_BASE_PUSH=1` on purpose                               |
| `refusing workspace …`                         | `job-worktree.sh` ran outside a runner's `_work/<repo>/<repo>` directory — never point it at a checkout by hand                                                                       |
| a `sync` leg red: `could not fast-forward …`   | that machine's primary checkout diverged by the owner's own commits (the notice names them); `gaps:sync` strandings heal themselves. Pull it by hand                                  |
| `housekeeping` red: `shared state … moved`     | two runs raced (a hand run beside the job — the group keeps jobs apart): the loser dropped its watermark; the next hourly run re-reads. `git ls-remote origin 'refs/tolaria/state/*'` |
| `trusted-author` red on the owner's PR         | it touches `.github/` or `.mergify.yml`: the owner merges it by hand — the [`owner-merge`](#owner-merge) email says so; otherwise `TRUSTED_AUTHORS` is unset or misspelt              |
| a PR sits unqueued, its gates green | Mergify dropped it when a queue condition failed on its draft or its own head: `@mergifyio requeue` ([the merge queue](#the-merge-queue)) |
| jobs fail when the MacBook lid closes          | [`caffeinate`](#g-caffeinate) cannot stop a clamshell sleep on battery: keep it on power, or [pause](#g-pause) before closing                                                         |

## Glossary

### <a id="g-runner"></a>Runner

A self-hosted GitHub Actions runner: GitHub's agent process on one of the
owner's machines that takes jobs whose `runs-on` labels it carries. One
directory, one registration, one service each.

### <a id="g-label"></a>Label

A tag a [runner](#g-runner) registers with; a job's `runs-on` names the
labels it needs and goes to the first free runner carrying all of them.
Tolaria's role labels are [`pass`](#g-pass), [`maint`](#g-maint),
[`seed`](#g-seed), the idle [`lane`](#g-lane) and `derive`, plus
`host:<name>`.

### <a id="g-pass"></a>`pass`

The [label](#g-label) of a [runner](#g-runner) that runs one Claude Code
session per job. Their count is the machine's concurrency cap.

### <a id="g-lane"></a>`lane`

The [label](#g-label) of the [runner](#g-runner) that served the gates of the
pipeline before ADR 0191 — queue checks, batch health, release — one, on the
MacBook (ADR 0160). No job runs there now: the
[structure guard](#g-structure-guard)'s rule `lane-role` refuses any job whose
`runs-on` may reach it.

### <a id="g-maint"></a>`maint`

The [label](#g-label) of a [runner](#g-runner) for the self-hosted machine
duties — post-merge's `sync` and `sweep`, the corpus re-pin, the bot test
cost refresh (ADR 0160, issue #6653). One per machine.

### <a id="g-seed"></a>`seed`

The [label](#g-label) of the [runner](#g-runner) on the machine holding the
owner's Convex deployment (the MacBook). No job runs there since `issue-band`
was deleted (issue #13737).

### <a id="g-pause"></a>Pause

Stopping a machine's [runners](#g-runner) without unregistering them: a
`.paused` mark plus a disabled [user service](#g-user-service), undone by
`resume`.

### <a id="g-user-service"></a>User service

A service run by the owner's own service manager, not root's: a launchd
agent in `~/Library/LaunchAgents/` on macOS, a `systemctl --user` unit on
Linux.

### <a id="g-convex-agent"></a>Convex agent

`com.tolaria.convex`, the MacBook's `convex dev --local` as a launchd
[user service](#g-user-service), so the deployment outlives any job.

### <a id="g-caffeinate"></a>`caffeinate`

macOS's keep-awake wrapper; `-i -s` prevents idle and system sleep while the
wrapped [runner](#g-runner) lives (system sleep only on AC power).

### <a id="g-linger"></a>Linger

systemd-logind's per-user switch that starts a user's services at boot and
keeps them after logout — what lets the Huawei's [runners](#g-runner) run
with nobody logged in.

### <a id="g-declaration"></a>Machine declaration

`~/.local/share/tolaria/actions-runner/machine.json`: the host name and
per-[label](#g-label) counts the last `install` used, so a re-run without
flags declares the same [runners](#g-runner).

### <a id="g-primary-checkout"></a>Primary checkout

The clone that owns `.git/` (not a worktree): where the Convex deployment
state and the units' working directory live.

### <a id="g-job-worktree"></a>Job worktree

The git worktree of a machine's [primary checkout](#g-primary-checkout) that
a self-hosted job works in, cut at the job's `$GITHUB_WORKSPACE` by
`scripts/ci/job-worktree.sh create` and removed by its `remove`. Never a
clone: `primaryCheckout()` resolves from it as from any worktree.

### <a id="g-job-setup"></a>Job setup

`.github/actions/job-setup`: the composite action every job runs before its
first `run:` step — token mask, pinned node and bun, `worktree:init`.

### <a id="g-structure-guard"></a>Structure guard

`scripts/__tests__/workflow-structure.test.ts`: the test that fails when a
workflow file, the job setup or `.mergify.yml` breaks a security or
correctness invariant ([§ The structure guard](#the-structure-guard)).

### <a id="g-dispatcher"></a>Dispatcher

`afk-dispatch.yml`: the one workflow that starts AFK [passes](#g-pass) —
picks, claims, dispatches, or holds; one run at a time
([§ afk-dispatch](#afk-dispatch)).

### <a id="g-hold"></a>Hold

A reason the [dispatcher](#g-dispatcher) starts no pass this time (usage
limit, budget, failure streak, no pass workflow, no free runner). A
hold is a run that exits 0 with "nothing to do", never a waiting process.

### <a id="g-budget-reading"></a>Budget reading

This machine's token use over the window (`usage:window`'s weighted local
transcripts — the owner's sessions and this machine's passes) plus the other
machine's pass records that ended in it. The owner's sessions on the OTHER
machine are not in it: set the budget with that headroom.

### <a id="g-shadow"></a>Shadow

Phase 1 of the queue (ADR 0156 § Migration), ended by the cut-over of
issue #5643: Mergify landed only the PRs carrying a
shadow label and the land-runner the rest, so the two ran side by side on real
PRs. Issue #6213 inverted and renamed that label to **`merge:manual`**: it
marks the exception (a PR the queue refuses, merged by the owner), and a
`ready-to-land` PR without it is the queue's.

### <a id="g-trusted-authors"></a>`TRUSTED_AUTHORS`

The admin-only Actions repository variable listing the accounts whose PRs
and issues the pipeline acts on; everyone else waits for the owner.

### <a id="g-trusted-author"></a>`trusted-author`

The commit status [`pr-gate`](#pr-gate) posts: green for a PR by a
[trusted author](#g-trusted-authors) that leaves `.github/` and
`.mergify.yml` alone, or for a Mergify queue PR.

### <a id="g-infra"></a>INFRA

A gate that could not run at all — a failed dependency install, nothing ran
(`scripts/lib/infra-exit.ts`): exit 77, never a red. Re-issue the command.

### <a id="g-shared-state"></a>Shared state

Pipeline state every runner reads and writes (issue #5873): one git ref per
duty on origin, `refs/tolaria/state/<key>` (`housekeeping`), each
a parentless commit holding that key's `<key>.json`. Read with `ls-remote` +
`cat-file`, written with `push --force-with-lease` — the compare-and-swap
that keeps two machines from moving one watermark twice; one ref per key so
the keys never spoil each other's lease.
