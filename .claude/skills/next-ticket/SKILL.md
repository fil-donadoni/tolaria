---
name: next-ticket
description: "Close one ready-for-agent issue end-to-end: pick, worktree, implement, review, hand off to the merge queue."
disable-model-invocation: true
---

# /next-ticket — one context closes one issue

One session, one issue, no orchestrator, no implement subagents (ADR 0110).
Target and baseline: `docs/agents/quality-gates.md` § Latency per issue
(`bun run telemetry:latency`). Each step below ends on a **Done when** line;
a pass that picks, implements, reviews and hands off without incident reads
this file and nothing else.

**Disclosed material** — open a file only when its condition holds:

- → `abort.md` — the abort protocol: wire the prerequisite in both stores,
  or hand owner work back as `ready-for-human`; release the claim as one act.
  Read it when: this issue cannot land in this pass — never end the pass with
  only a suggestion in chat.
- → `land-failures.md` — a REPAIR pick: the queue labelled the PR
  `land-failed` (a red lane, a regenerable-artefact red, a RED refusal, a
  wrong base). Read it when: the pick is `repair`, or `land:ready` refuses.
- → `filing.md` — the band-inheritance procedure for an issue you file by
  hand. Read it when: you are about to run `gh issue create`.
- → `gap-holes.md` — each hole has an issue, parent, band. Read it when: a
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
    L="$SCRATCHPAD/check-lane.log"   # session scratchpad — NEVER a shared /tmp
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
gate, a regenerator (`oracle:compile`), a test suite or the merge queue.
Whatever the pass needs the result of runs in the FOREGROUND (`gate:run`, or
a foreground call with `timeout` up to 600000ms); the turn ends only on a
verdict — handed off, or a failure reported as a failure.

## 0. Pick

**In an `afk-pass` job** (`GITHUB_ACTIONS=true`): `job.md` first; its rows
replace §§ 0–2's commands.

- `/next-ticket 1234` → that issue. Otherwise `bun run queue:plan --cap 1
--pretty` picks the top unclaimed `ready-for-agent` issue (band → standalone
  before slice → own priority → bugs → oldest). The band is the parent
  umbrella's when it carries one; a `priorityBand` echo names it. "Finish PRD #N" is `--lineage <N>`,
  never a hand-picked batch (non-umbrella or childless target → non-zero exit,
  no fallback to the whole queue).
- `queue:plan` refuses on a **RED** health marker (exit: `bun run
health:fix` instead of a pick).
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

- The claim is the label (ADR 0156): `gh issue view N --json labels`; a
  fresh pick already `in-progress` → pick the next. Else
  `gh issue edit N --add-label in-progress --add-assignee @me`.
- `cd "$(bun run --silent wt:new N)"` (`--fix` for bugs): a fresh worktree
  branched from `origin/<base>`, never a standing one.

**Done when:** the issue wears `in-progress` and the shell is in
the issue's worktree (fresh, or the dead pass's branch on `--resume`).

## 3. Implement — in THIS context

**The DIFF's LANE decides what this section owes** (ADR 0136 §8). Commit,
then `bun run check:lane --plan` (prints the lane, runs nothing):

- **`cards`** (only `convex/cards/sets/**` + regenerated `data/**`, prose
  may ride along): the SHORT PATH — definition, `## Preset scenario` JSON,
  regenerated artefacts, CR lines confirmed (`bun run cr <id>`, then
  `bun run cr:ledger confirm <file>:<line>`).
  No hand-written test, no proof-of-failure, no bot or frontend seam walk.
  Tripwire: writing a test for a `cards` diff means an unexercised Op —
  stop, file it per `/new-op`.
- **any other lane** (`engine`, `skin`, `full`): everything below.

The short path is keyed on the LANE, never on how simple the card reads.

- Path rules apply unchanged (`.claude/rules/gre-development.md`,
  `frontend-components.md`, `bot-development.md`).
- Iterate with targeted `bunx vitest run <path>`; card variants via
  `withTemporaryDefinition`.
- Added or retitled a test that pins a constant or asserts identity → run
  `bun run check:test-hygiene` before the PR (a block missing from
  `scripts/lib/identity-test-allowlist.json` is refused by `land`'s lane).
- A new guard's tier is its MEASURED cost (≤ 10 s → `check:lane`, else
  `HEALTH_ONLY_GUARDS`); the PR states the number.
- Touching the Bot (`convex/gre/{search,evaluate,moves,applyMove,ai}`,
  `src/lib/ai/`, `convex/limited/botDrafter`) → `/bot-change` FIRST, find
  your row in its Seams table.
- **Rebase first, verify after** (issue #6647): targeted tests green →
  commit → `bun run base:drift --rebase` BEFORE the §4 review,
  `oracle:compile` or `check:ui`. Exit 0: current or rebased (a pushed
  branch: `git push --force-with-lease`); exit 4: overlap — rebase by
  hand, run the regenerators it names, re-run the touched tests. Queued PRs
  it names sharing files: say so in the PR, prefer waiting for them.
- **Proof-of-failure** =
  `bun run proof --break <file>:<pattern> --test <path>` (issue #7655):
  refuses a dirty tree, asserts the patch applied, red then green, prints a
  `proof-receipt` naming the head. Re-run after the LAST commit.

**Done when:** the work is committed, targeted tests pass, `base:drift`
exited 0 on the committed head, and every new guarding test has been seen
red.

## 4. Review — ONE round, routed by risk

| Diff touches       | Reviewer                 |
| ------------------ | ------------------------ |
| any code           | one spawn, `model: opus` |
| docs/markdown only | no review                |

One reviewer subagent (`description: "review PR …"`, `model: opus`), briefed
from `review-brief.md`: the diff, the `proof-receipt`, and the
lane plan's skip list (`bun run check:lane --plan --skips`, ten lines at most)
with one mechanical question — which skipped file can this diff break? Run the
files it names before hand-off. Fix blocking findings HERE, re-run the targeted
tests, answer in the PR thread. No hunt, no re-review round.

**The review line** (issue #12430, ADR 0191 §5): the review ends by writing ONE
line into the PR body, on its own line, exactly

`review: <level> · <model> · blocking N · minor M`

`<level>` = the reviewer's effort (`low`, `medium`, `high`, `xhigh`, `max`),
`<model>` = the reviewer's model (`opus`), `N` / `M` = the whole numbers of
blocking and minor findings it returned (before your fixes; `0` is a number).
The owner counts these lines after a month (`bun run review:count`), so never
reword, reorder or omit a field. A docs-only PR has no review and no line.
`pr:body-check` and `land:ready` refuse a code PR without it
(`scripts/lib/review-line.ts`). A
wrong-mental-model finding (not a mechanical slip) → `model:opus` on the
issue, per §1.

**Done when:** every blocking finding is fixed and committed, or the row
says no review.

## 5. Hand off — push + `ready-to-land`

The pass ENDS here: the Mergify queue lands it (a PR it refuses, `.github/` or
`.mergify.yml`, the owner merges: `owner-merge` emails them). Never run `land`
nor wait.

- **No pre-PR gate** (ADR 0136 §1): targeted runs + §4 review, then commit,
  push, open the PR (base: the base branch).
- PR body: a FILE at an absolute path; `bun run pr:body-check --body-file
<path>` names every owed line missing, then `gh pr create --body-file
<path>` (`deny-guard` § 9 re-checks and denies an unchecked body, issue
  #10394). It asks for: the `review:` line (§ 4, code PRs); a `proof-receipt` per guarding test or
  `proof: none owed (<reason>)` (code lanes); `Docs: <files>` /
  `Docs: none (<why>)`; `Convex I/O: …` / `none (<why>)`
  on a Convex-data diff (ADR 0188); `## Preset scenario` (a `json` fence `{ "label",
"spec" }`, or "none owed" under it; ADR 0044); `check:ui: no walk owed
(<reason>)` when not owed — `owed` → label `ui-owed`, no walk (issue
  #9122), exit 5 → `src/CLAUDE.md`; `draft:audit:` lines (issue #8895).
- Hand off: `bun run land:ready <PR#>` (step 0 = the preflight: behind →
  rebases for you, overlap → refuses) — PR labelled `ready-to-land`, claim
  `pr-open` (stands; released at merge).
  Refused → `land-failures.md`.
- **Gap issue**: `gap-holes.md` before the report.

**Done when:** the PR is open and pushed, and `land:ready` reported it
labelled `ready-to-land`.

## 6. Report

Five lines, no more: issue, PR (handed off `ready-to-land`), what changed,
what the review caught (or "clean"), anything flagged for the user. Then STOP — one issue per
invocation; the user (or the AFK driver) decides on a next one.

**Done when:** the five lines are written.
