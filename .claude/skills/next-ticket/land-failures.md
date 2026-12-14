# /next-ticket — a repair pick: the gate went red

Reached from `SKILL.md` § 0 when the pick is `repair` (`queue:plan`'s
`repair[0]`, first of all picks), or from § 5 when `land:ready` refuses or
`gate:wait` exits 1. The PR wears `land-failed` for one of two reasons, and
Mergify's comment says which (ADR 0191 §2):

- **its own head's gate is red** (`gate` on the PR): it never entered a
  batch;
- **a batch isolated it**: it was green alone, the batch's draft was red,
  and Mergify split the batch until this PR was the one left red.

The issue's claim still stands (the `in-progress` label); the repair pass
takes it over by adding itself as assignee (`SKILL.md` § 2).

## Read the failure first

```bash
gh pr view <PR#> --json comments --jq '.comments[-1].body'   # the queue's comment
gh pr checks <PR#> --json name,state,link --jq '.[] | select(.state=="FAILURE") | "\(.name) \(.link)"'
gh run view <run-id> --log-failed >"$SCRATCHPAD/failed.log" 2>&1; grep -nE 'FAIL|Error|✗|refusing|counted' "$SCRATCHPAD/failed.log" | head -40
```

`<run-id>` is the number in the check's link (`…/actions/runs/<run-id>/…`).
A batch's run is on the draft's branch (`mergify/merge-queue/…`), linked
from Mergify's dequeue comment.

## What each failure asks of the repair

- **`types` red.** `tsc` on product code or an admitted guard. Reproduce
  with `bun run batch:gate --job=types`, fix, commit, push.
- **`tests` or `bot` red.** The job's receipt lists the tests it `counted`;
  a test `forgiven (red on the base)` is not yours. Re-run the counted ones
  targeted (`bunx vitest run <file>`), fix, commit, push.
- **`engine smoke` red.** The engine throws, priority stops advancing, or the
  state does not reload: `bun run smoke:engine` reproduces it in seconds.
- **`browser smoke` red** (a batch only). Log in, start a match, reach the
  board, one move, the Bot answers: the step it printed is the break. It
  needs the local deployment — `bun run smoke:browser`.
- **Red together, green alone.** The batch's draft is your PR on top of the
  others: rebase on the base (`bun run base:drift --rebase`), re-run the
  touched tests, push.
- **A rebase conflict.** `git fetch origin && git rebase origin/<base>`,
  resolve, re-run the touched tests, `git push --force-with-lease`.
- **A regenerable artefact** (an oracle lockfile row). Run the regenerator
  in the FOREGROUND, commit, push — never "waiting for `oracle:compile`".
- **The base is not the base branch** → `gh pr edit <PR#> --base <base>`.

## Before the push: did the base move? (issue #6647)

After the verification and BEFORE `git push`: `bun run base:drift --pr
<PR#>`.

- Exit 0 (base unmoved): push.
- Exit 3 (moved, nothing shared): `bun run base:drift --rebase` (a dirty
  tree exits 2: commit first), re-run the touched tests, then
  `git push --force-with-lease`.
- Exit 4 (moved, an overlap or a coupled artefact): start the repair round
  again on the rebased tree — never push a tree known stale.

## Re-queue, and wait for the gate

`bun run land:ready <PR#>` — drops `land-failed`, adds `ready-to-land`, moves
the claim back to `pr-open`. On an UNCHANGED head after a Mergify dequeue the
dequeue reason is sticky and would relabel the PR `land-failed` within ~40 s,
so `land:ready` also posts `@mergifyio requeue` (no empty commit) and reads
the labels back: `land-failed` returning is a non-zero exit naming the
`.mergify.yml` rule (issue #6163). Then `bun run gate:wait <PR#>`, as
`SKILL.md` § 5: the pass ends on the gate's green.

## Not this pass's to fix

A failure the PR did not cause — a test red on the base the gate did not
forgive because Scheduled Health has not listed it yet, a runner that died:
say so in § 6 and re-queue. A test already red on the base is forgiven by
the gate once the next health run lists it; never silence a test, and never
declare `Repairs:` for one you did not repair.

**Done when:** the fix is pushed, `land:ready` re-queued the PR and
`gate:wait` exited 0 — or § 6 reports the failure, naming the job and the
line that carried it.

## `land:ready` refused

It checks three things before it labels anything, and names each red:

- the body/diff refusals still owed and the `review:` line → fix the PR
  body (`gh pr edit <PR#> --body-file …`) or the diff;
- `bun run batch:gate --job=types` red → fix it in this session, commit,
  push, re-run. Only a red you KNOW is base's:
  `TOLARIA_PREQUEUE_RED_OK=1 bun run land:ready <PR#>` — announced and
  commented on the PR;
- the head's gate already concluded red → read it as above; a head just
  pushed has no run yet and is not refused.
