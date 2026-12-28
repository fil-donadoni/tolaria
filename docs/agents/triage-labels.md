# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                   |
| -------------------------- | -------------------- | ----------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue   |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information  |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for `/next-ticket` |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation             |
| `wontfix`                  | `wontfix`            | Will not be actioned                      |

When a skill mentions a role (e.g. "apply the agent-ready triage label"), use the corresponding label string from this table.

## The queue labels are mutually exclusive

`ready-for-agent` and `needs-triage` answer opposite questions and **must never
appear on the same issue**. `ready-for-agent` asserts the issue is executable
as written — `/next-ticket` could pick it up and land it. `needs-triage` asserts a human still has to decide something
(unconfirmed repro, product call, unbounded scope). An issue carrying both
claims to be executable AND blocked, which is not a state: it lands in the
queue while reading as un-evaluated.

Rule when filing: if an agent could execute it without asking anyone, apply
**only** `ready-for-agent`; otherwise apply **only** `needs-triage`. Never hedge
by applying both. The same exclusivity holds for `needs-info` and
`ready-for-human` against `ready-for-agent` — anything that says "a human is
still involved" excludes the queue label.

Edit the right-hand column to match whatever vocabulary you actually use.

## Device labels pin an issue to one machine (issue #13902)

Apply `device:<name>` (today `device:mac`) when the **constraint is the
machine, not a human decision**: the work needs a store or a private checkout
only one host holds (the Playbook rounds, `docs/guides/playbook-repo.md` § 0).
It **replaces `ready-for-human` for that case**: the issue stays
`ready-for-agent`, and the AFK dispatcher sends its pass — fresh pick, repair
or resume — to that host only, leaving it for a later run when the host has no
free slot. `afkDispatch.deviceHosts` in `tolaria.config.json` maps each label
to its pass host; an unmapped label, or two on one issue, is never dispatched.
A session on another machine stops before claiming (`bun run
device:preflight <N>`; the host is the runner name's `<host>`, an interactive
shell sets `TOLARIA_HOST`). A decision only a human can make stays
`ready-for-human`.

## Claim labels (the claim itself: ADR 0156)

| Label         | Set by                             | Removed by                                                 |
| ------------- | ---------------------------------- | ---------------------------------------------------------- |
| `in-progress` | `gh issue edit`, the claim itself  | every release path (`releaseEditArgs`)                     |
| `pr-open`     | `land:ready`, beside `in-progress` | the same release paths, at merge (`housekeeping`) or abort |

`pr-open` is the board's view of the hand-off (issue
#5562): the PR is with its merger (the Mergify queue, or the owner for a `merge:manual` PR). It never replaces `in-progress`, which
every queue reader keys "claimed" on. The PR itself carries `ready-to-land` /
`land-failed`. Both label sets live in `scripts/lib/claim-labels.ts`.

## Every new issue is stamped at filing (issue #4457)

**Every surface that creates an issue stamps it** — a skill, a script, a
session typing `gh issue create` by hand. An unstamped issue is a residue row
a human must come back to: the residue batch of issue #4202 drove 196 rows to
5 and watched 15 new ones appear within a day, each from a filing surface that
did not write what the planner reads. Nothing below is new policy: it is
ADR 0143 and this file applied at the moment of creation instead of
retroactively.

| Field     | Rule                                                                                                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `area:*`  | **Always** — exactly one of `area:admin`, `area:cards`, `area:docs`, `area:game-bot`, `area:infra`, `area:limited-bot`, `area:mechanics`, `area:monitoring`, `area:ui-ux`, `area:workflow`. |
| type      | **Always** — one of `bug` / `enhancement` / `prd` / `user-report`. A filer who cannot decide applies `needs-triage` instead, which is itself the declaration "a human must type this".      |
| Priority  | **A child: its parent's, at filing. Top-level: never from the filer** — see below.                                                                                                                     |
| `model:*` | **By exception only**, per § Model-routing labels escalate by exception. There is no `model:sonnet` label and none is ever created: absence IS the default.                                 |

**Priority is the owner's, on top-level issues only** (issue #13737). The
owner sets the board `Priority` (P0–P3) by hand on an issue with no parent;
`gaps:sync` (or `bun run priority:mirror [--dry-run]`) copies it onto ALL its
open descendants, recursively, and a root with no Priority CLEARS its
children's. A filer never chooses one, and never asks (owner ruling,
2026-12-29): whoever files a child of a PRD or umbrella wires the parent edge
and runs `bun run priority:mirror` once for the batch, so the child has its
parent's Priority at once instead of at the next `gaps:sync`. A top-level issue
waits for the owner, and no issue body states one. A filer who may not rule the issue applies
`needs-triage` instead. `queue:plan` still reads the board `Priority` first, lets
an open parent's govern a child at pick time, and lifts a blocker to the priority
of what it blocks.

The stamp is two `--label` flags:

```sh
gh issue create --title "…" --body "…" --label enhancement --label area:workflow --label ready-for-agent
```

Scripts stamp from their own table: `GAP_LABELS` in `scripts/lib/gap-issues.ts`
carries `enhancement` + an area on every Gap kind, and no Priority (every Gap
issue is parented to its kind's umbrella). A script that COPIES an issue
(`prd:copy`) carries the original's labels through and adds none.

## Model-routing labels escalate by exception

**This section is the single authority on model routing, for filing AND for
pickup.** `model:opus` and `model:fable` decide whether `/next-ticket` may run
an issue on the session's tier; `resolveModel` in `scripts/lib/queue-plan.ts` reads the label
first. Review is not routed by label: every code lane gets one opus reviewer
briefed with the lane's skip list (`/next-ticket` § 4, issue #7659). An unlabelled issue runs on its area's tier (the area rule below), else on the
default tier (Sonnet). There
is deliberately no `model:sonnet` label — absence IS the default.

**The area rule** (issue #7654, owner decision 2026-10-31): an issue with NO
`model:*` label whose `area:*` label appears in `tolaria.config.json`
`modelRouting.areas` routes to that tier — today `area:game-bot`,
`area:limited-bot` and `area:mechanics` → opus (six of that week's eight
culprit PRs were Bot/engine, three implemented on Sonnet). A `model:*` label
always wins (`model:fable` on `area:game-bot` → fable); several routed areas
→ the most capable; every other area keeps the default. `queue:plan` names
the routing label in the batch entry's `modelRoutedBy`. The table is
configuration, not a filing criterion: a filer never adds `model:opus` to an
issue only because its area already routes there, and the criterion below
stays the test for every other area.

No skill restates the criterion below in its own words. A second prose copy is
drift by construction: `/next-ticket` § 1 once carried an area-based list
("touches the layer system / bot search…") and it contradicted this section on
the first bot issue that reached it — the filing skill had correctly left a
blade-covered bot-search fix unlabelled, and the pickup skill stopped the
session as opus-class. A session that disagrees with an issue's label applies
the label (`gh issue edit N --add-label model:opus`) and thereby amends the
routing durably; it does not keep a private criterion.

Apply `model:opus` **only** when the failure mode is a wrong mental model no
gate catches: classification/taxonomy work (new event type, new seam, new
union member, a producer census), or semantics discovery in the LKI / layers /
copy / cast-permission core. Size is not the test — scoped engine fixes with
covering tests, bot heuristics with a blade scenario, frontend layout, and
card slices on existing Ops stay unlabelled regardless of file count. An issue
implementing an already-written ADR de-escalates: the design work is done, the
implementation defaults to Sonnet. `model:fable` is reserved for
architecture-setting work only — architecture-setting means a new ADR, a new
subsystem, or a design later issues build on; it is rare for a QA observation.

> A 2026-08-06 audit found 50% of the `ready-for-agent` queue carrying
> `model:opus` under the looser wording ("complex, high-risk, or
> wide-blast-radius"), including frontend layout work — which routed most
> implement/fixup volume to the expensive tier for no measured quality gain.
> When in doubt, leave it unlabelled: the fixup-rate dashboard is the feedback
> loop, and re-escalating one issue later is one label edit.

`model:sonnet` was retired because it said exactly what its absence already
says, so it was pure noise on every routine issue (21 open, 84 closed carried
it). `resolveModel` is generic over `model:<name>`, so re-creating the label
would work; it just would not mean anything.
