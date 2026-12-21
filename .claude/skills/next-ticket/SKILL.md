---
name: next-ticket
description: "Close one ready-for-agent issue end-to-end: pick, worktree, implement, review, hand off to the merge queue."
disable-model-invocation: true
---

# /next-ticket — one context closes one issue

One session, one issue, no orchestrator, no implement subagents (ADR 0110).
A session owes (ADR 0191 §5): the test first and seen failing, a mutation
run on each new test, targeted tests and `tsc` green, a short PR, the wait
for its gate. No UI walk, no receipt, no preset scenario.
Each step below ends on a **Done when** line;
a pass that picks, implements, reviews and hands off without incident reads
this file and nothing else.

**Disclosed material** — open a file only when its condition holds:

- → `abort.md` — the abort protocol: wire the prerequisite in both stores,
  or hand owner work back as `ready-for-human`; release the claim as one act.
  Read it when: this issue cannot land in this pass — never end the pass with
  only a suggestion in chat.
- → `land-failures.md` — a REPAIR pick: the queue labelled the PR
  `land-failed` (a red gate, a batch that isolated it, a conflict, a wrong
  base). Read it when: the pick is `repair`, `land:ready` refuses, or
  `gate:wait` exits 1.
- → `filing.md` — the Priority rule for an issue you file by
  hand. Read it when: you are about to run `gh issue create`.
- → `gap-holes.md` — each hole has an issue and a parent. Read it when: a
  gap issue lands.
- → `job.md` — a pass inside an `afk-pass` job: given issue, label claim,
  job worktree, early push, repair from the failed run's log. Read it when:
  `GITHUB_ACTIONS=true`.
- → `review-brief.md` — the reviewer's brief template. Read it when: you are
  about to spawn the §4 reviewer.
- → `hygiene.md` — why each context-hygiene habit below exists, and where
  its measurement lives. Read it when: a habit seems not to fit your case.

## Context hygiene — three habits

Every token a tool result adds is re-read by every later turn.

1. **Ask `gh` for fields, not for a page**:
   `gh issue view N --json number,title,body,labels,state` (add `comments`
   only to read them); `--jq` lists down to the columns you use; cap
   `--limit`.
2. **Noisy stdout goes to a file; the verdict comes back**:

    ```bash
    L="$SCRATCHPAD/vitest.log"   # session scratchpad — NEVER a shared /tmp
    bunx vitest run <path> >"$L" 2>&1; echo "exit=$?"; grep -E 'Tests|FAIL|✗' "$L"
    ```

    Read with `grep -c` / `grep -n` / `sed -n 'A,Bp'` before `cat`. A gate
    is the exception: it goes through `gate:run` below.

3. **Never poll.** No `sleep N; echo` turns.
   Background work that is NOT a gate re-invokes you when it exits — start
   it with `run_in_background`; external state the harness cannot see →
   `Monitor` with an until-loop. A gate is the one exception, to
   `run_in_background` itself:

<!-- <<<GATE-RULE>>> -->

RUNNING A GATE. A gate never runs detached from the call that must read its
verdict: not `run_in_background` (the notification never arrives — under `claude
-p` the end of a turn is the end of the process), and not piped into a pager
(the exit code becomes the pager's). A gate that can outlive the Bash tool's cap
— any lane gate run by hand — runs through `bun run gate:run <script>` instead,
issued with the tool's `timeout` set to its 600000ms MAXIMUM, because the
120000ms DEFAULT is shorter than the wait this script does: each call blocks in
the FOREGROUND for at most 480s and then either returns the gate's real exit
code or exits 75, "still running"; re-running the IDENTICAL command re-attaches
to the same run and never starts a second gate. Re-run it until an exit code
comes back. This rule is the same attended and unattended — the only difference
is the cost of breaking it: an attended session that lets a gate be promoted to
the background sees the promotion and can re-attach by hand, a driven pass dies
with the turn and takes the gate's verdict with it.

<!-- <<<END GATE-RULE>>> -->

**A pass never ends its turn waiting** (issue #4763) — at ANY point: on a
gate, a regenerator (`oracle:compile`) or a test suite. Whatever the pass
needs the result of runs in the FOREGROUND (`gate:run`, `gate:wait`, or a
foreground call with `timeout` up to 600000ms); the turn ends only on a
verdict — the PR-head gate green, or a failure reported as a failure. The
merge queue's batch is NOT the pass's to wait for.

## 0. Pick

**In an `afk-pass` job** (`GITHUB_ACTIONS=true`): `job.md` first; its rows
replace §§ 0–2's commands.

- `/next-ticket 1234` → that issue. Otherwise `bun run queue:plan --cap 1
--pretty` picks the top unclaimed `ready-for-agent` issue (band → standalone
  before slice → own priority → bugs → oldest). The band is the parent
  umbrella's when it carries one; a `priorityBand` echo names it. "Finish PRD #N" is `--lineage <N>`,
  never a hand-picked batch (non-umbrella or childless target → non-zero exit,
  no fallback to the whole queue).
- Health holds nothing (ADR 0191 §3): a red base never refuses a pick. A
  `health-red` issue is a pick like any other.
- Read the issue and its comments IN FULL. Its `Target files:` section (one
  path per line) is the blast radius: scope reading and the §4 review by it;
  fix a missing or comma-joined section in the issue. A `tolaria-playbook/`
  path there = the private Playbook repository:
  `docs/guides/playbook-repo.md` gives §§ 2–5's commands for it.
- **`/next-ticket N --resume`** — a dead pass's claim: stranded (pushed a
  branch or opened a PR) or recoverable (local branch, maybe uncommitted WIP
  in its worktree) — or a **repair** pick (`queue:plan`'s `repair[0]`, first
  of all picks: the queue labelled its PR `land-failed`). Do not start
  over: `gh issue edit N --add-assignee @me` (the label stands), then
  `cd "$(bun run --silent wt:new N --resume)"`;
  `git status` shows the WIP. Repair → `land-failures.md`. Open PR → read it
  against the issue, go to §5. Branch, no PR → finish §3–§4, open the PR, §5.

**Done when:** one issue number is chosen and its body and comments are read.

## 1. Model check

The `model:*` label is the only routing authority; no label = default tier
(Sonnet). Criterion: `docs/agents/triage-labels.md` § Model-routing labels
escalate by exception — never re-derive a tier from the area an issue touches.
Say the tier in one line, then:

- `model:opus` / `model:fable` on a lower-tier session → **stop**; tell the
  user to relaunch (`claude --model opus`). Never "try anyway".
- Unlabelled → proceed on this tier. A higher tier than the label asks for
  is never a reason to stop.
- Unlabelled, but the issue meets the label's criterion (a wrong mental model
  no gate catches) → `gh issue edit N --add-label model:opus` FIRST, then
  stop or continue. Same if review later finds such a defect.

**Done when:** the tier is stated and matches or exceeds the label's (no
label = Sonnet), or the pass has stopped.

## 2. Claim + worktree

- **Device pre-flight first** (issue #13902): `bun run device:preflight N`.
  Exit 1 = the issue carries a `device:*` label for another host: **stop**
  before claiming — no hand-back, no label edit, say which machine it needs.
  The machine's host is the runner name's `<host>` (`<host>-pass-<n>`); an
  interactive session sets `TOLARIA_HOST`, unset = unknown = stop.
- The claim is the label (ADR 0156): `gh issue view N --json labels`; a
  fresh pick already `in-progress` → pick the next. Else
  `gh issue edit N --add-label in-progress --add-assignee @me`.
- `cd "$(bun run --silent wt:new N)"` (`--fix` for bugs): a fresh worktree
  branched from `origin/<base>`, never a standing one.
- **Label the session** (attended only, `--resume` too: skip when
  `GITHUB_ACTIONS=true` or when the owner's `mcp__session-label__label_session`
  tool is absent): call it with `title` = `<N> <summary>`, the summary the
  issue title in AT MOST three words, and `color` by the first match:
  `health-red` or `area:workflow` → `red`; `area:game-bot` → `pink`;
  `area:mechanics` or `area:cards` → `green`; `area:ui-ux` → `cyan`; else
  no `color`. It queues `/rename` and `/color`, run once the session is idle.

**Done when:** the issue wears `in-progress` and the shell is in
the issue's worktree (fresh, or the dead pass's branch on `--resume`).

## 3. Implement — in THIS context

- **Test first, and see it fail** (ADR 0191 §5): write the test that names
  the behaviour, run it red, then make it green. A diff of only
  `convex/cards/sets/**` on already-exercised Ops owes no hand-written test —
  writing one there means an unexercised Op: stop, file it per `/new-op`.
- **A mutation run on each new test**: `bun run proof --break
<file>:<pattern> --test <path>` breaks the code, sees the test red, reverts.
  It is a tool: its output goes nowhere, and no receipt is owed.
- Path rules apply unchanged (`.claude/rules/gre-development.md`,
  `frontend-components.md`, `bot-development.md`).
- Iterate with targeted `bunx vitest run <path>`; card variants via
  `withTemporaryDefinition`. `bun run batch:gate --plan` prints the tests the
  gate will run for the diff (one import hop): run the ones you did not.
- A test that pins a constant or asserts identity → `bun run
check:test-hygiene` (`scripts/lib/identity-test-allowlist.json`).
- A new state field or stack-object key is lowered in this PR (ADR 0189,
  `convex/CLAUDE.md` § Lowering requirement).
- CR lines: `bun run cr <id>`, then `bun run cr:ledger confirm
<file>:<line>`.
- Touching the Bot (`convex/gre/{search,evaluate,moves,applyMove,ai}`,
  `src/lib/ai/`, `convex/limited/botDrafter`) → `/bot-change` FIRST, find
  your row in its Seams table.
- **Rebase first, verify after** (issue #6647): targeted tests green →
  commit → `bun run base:drift --rebase` BEFORE the §4 review or
  `oracle:compile`. Exit 0: current or rebased (a pushed branch: `git push
--force-with-lease`); exit 4: overlap — rebase by hand, run the
  regenerators it names, re-run the touched tests.
- A PR that repairs a test already red on the base declares `Repairs: <test
file> [> suite > test]` in its body: the gate then requires it to pass.

**Done when:** the work is committed, every new test was seen red first and
survived its mutation run, the targeted tests pass, and `base:drift` exited 0
on the committed head.

## 4. Review — ONE round, routed by risk

| Diff touches       | Reviewer                 |
| ------------------ | ------------------------ |
| any code           | one spawn, `model: opus` |
| docs/markdown only | no review                |

One reviewer subagent (`description: "review PR …"`, `model: opus`), briefed
from `review-brief.md`: the diff and the gate plan's left-to-health list
(`bun run batch:gate --plan`, its `left to Scheduled Health` lines, ten at
most) with one mechanical question — which of those files can this diff
break? Run the files it names before hand-off. Fix blocking findings HERE, re-run the targeted
tests, answer in the PR thread. No hunt, no re-review round.

The review ends with ONE PR-body line, `review: <level> · <model> · blocking N ·
minor M` (fields: `review-brief.md` § The review line); code PRs are refused without it. A
wrong-mental-model finding (not a mechanical slip) → `model:opus` on the
issue, per §1.

**Done when:** every blocking finding is fixed and committed, or the row
says no review.

## 5. Hand off — push, `ready-to-land`, the gate on your head

The Mergify queue lands the PR in a batch (a PR it refuses, `.github/` or
`.mergify.yml`, the owner merges: `owner-merge` emails them). Never run
`land`, never wait for the batch.

- Commit, push, open the PR (base: the base branch). **A short PR**: what
  changed and why, in a few lines.
- PR body: a FILE at an absolute path; `bun run pr:body-check --body-file
<path>` names every owed line missing, then `gh pr create --body-file
<path>` (`deny-guard` § 9 re-checks and denies an unchecked body, issue
  #10394). It asks for: the `review:` line (code PRs); `Docs: <files>` /
  `Docs: none (<why>)`; `Convex I/O: …` / `none (<why>)` on a Convex-data
  diff (ADR 0188); `Lowering: …` on a new state field (ADR 0189);
  `draft:audit:` lines (issue #8895). Nothing else: no
  proof receipt, no `check:ui` line, no `## Preset scenario`.
- Hand off: `bun run land:ready <PR#>` — it puts the derived state back,
  runs `tsc` and `cr:lint --mine`, labels the PR
  `ready-to-land`, claim `pr-open` (stands; released at merge).
  Refused → `land-failures.md`.
- **Wait for the gate on your head**: `bun run gate:wait <PR#>`, the Bash
  tool's `timeout` at 600000ms. Exit 75 = still running: re-run the IDENTICAL
  command. Exit 0 = green: the pass ends. Exit 1 = red, yours:
  read the job it names (`gh run view --job <id> --log-failed`), fix, commit,
  push, `land:ready` again, wait again.
- **Gap issue**: `gap-holes.md` before the report.

**Done when:** the PR is open and pushed, `land:ready` reported it labelled
`ready-to-land`, and `gate:wait` exited 0 on its head.

## 6. Report

Five lines, no more: issue, PR (handed off `ready-to-land`, gate green), what changed,
what the review caught (or "clean"), anything flagged for the user. Then STOP — one issue per
invocation; the user (or the AFK driver) decides on a next one.

**Done when:** the five lines are written.
