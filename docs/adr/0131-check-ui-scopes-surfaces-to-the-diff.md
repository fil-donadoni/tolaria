# `check:ui` walks only the surfaces its diff can reach — ADR 0104 §2 is amended for this lane alone

**Superseded by ADR 0191 §6 (issue #12435):** no PR owes a walk; the scoper
(`scripts/lib/ui-scope.ts`) and the receipts it served are deleted, and
`check:ui --all` runs once a night (`ui-nightly.yml`). What follows is the
record.

**Amended by ADR 0154 and its own amendments (2026-11-08, issue #8726):** 0154 §7 makes the walk owed by glob for every lane, overturning ADR 0104 for them; in-place amendments: issues #4913, #5074, #5075, #5076, #5378, #6143.

_Dated (2026-11-08, issue #8726): repo paths named below that no longer exist (path retired): `scripts/ui-gate/calibrate.ts`._

## Status

accepted (2026-09-15, PRD #3625 slice B, issue #3628). Amends ADR 0104 §2
("lane content is never diff-derived") for `check:ui` only. Builds on issue
#3627 (the scoper and the import graph) and issue #3626 (the per-run lane
account). **Amended 2026-09-30 (issue #4913)**: the argument is re-made at
SURFACE granularity for the specimen rows, type-only imports are no edge, and
the full walk moves to batch health — § Amendment below. **Amended
(issue #5075)**: staff-only tooling (the debug sheet, the `/admin` pages) is out
of scope. **Amended (issue #5076)**: batch
health walks the batch's scope, never `--all`; the full walk is `release`'s.
**Amended 2026-10-10 (issue #5378)**: batch health walks nothing; the full
walk is a release step, and the walk's probation is retired. **Amended by ADR
0154 (2026-10-11, issue #5459)**: a PR owes a walk only when its diff touches
a layout, stylesheet, overlay/portal, z-index or scroll-container file;
otherwise the PR says `no walk owed` and `land` accepts it. The scoper below
decides WHAT an owed walk covers, unchanged. ADR 0104 §2, which this record
amended for `check:ui` alone, is overturned by ADR 0154 for every lane.
**Amended 2026-10-20 (issue #6143)**: no automated run walks every surface —
`release` runs the offline gates and `check:game-download`, and
`check:ui --all` is a command run by hand.
**Amended 2026-11-19 (issue #10230)**: a shared UI primitive
(`src/components/ui/**`) is no longer a global input; its importers' closures
place it, and a closed-by-default shell overlay walked by a specimen row is no
longer part of the shell — § Amendment (issue #10230) below.

## Context

`check:ui` walked every surface at five viewports on every `skin` PR. A
two-line fix inside the debug sheet paid for the deck builder, the Limited list,
the draft room and the design system. `--surface=` existed, but a subset run
printed `DIAGNOSTIC` and `land` accepted only a full `RECEIPT`.

ADR 0104 §2 forbids exactly the shortcut that would fix this: no check in a
lane's plan scopes its content to the files the diff touched. That rule was
written for vitest projects, and the failure it defends against is the census
failure: a guard whose job is to notice something the diff did NOT touch (a
catalogue sweep, a registry drift check, a barrel mock) goes silent the moment
the diff decides which tests run. Issue #2431 shipped that failure once.

Issue #3627 built the scoper (`scripts/lib/ui-scope.ts`): each surface declares
its route entry modules, a static import graph of `src/**` gives each entry's
closure, and a changed path selects the surfaces whose closure contains it. The
scope was printed at the start of every run, but not used to narrow the walk.

## The argument

A surface's rendered layout is a function of three inputs, and nothing else:

1. **its route module's import closure** — every component, hook and helper
   the route renders. The scoper computes it from the real static graph,
   including literal dynamic `import()`, so it is scoped EXACTLY;
2. **the global styling inputs** — stylesheets, design tokens, shared UI
   primitives (`src/components/ui/**`), the app shell, the router,
   `index.html`, `public/**`, the build configuration's closure and the lane's
   own walks, probe and budgets. Any of them can move every surface, and any
   change to one forces the full run;
3. **deployment data** — the account's games, decks, fixtures. The per-run lane
   account (issue #3626) pins it: every run starts from the same empty account,
   so a scoped surface's numbers do not depend on whoever used the account last.

Scoping (1) exactly and never scoping (2) leaves no input a changed file can
reach without selecting the surface it moves.

**The census failure mode is kept out by the fail-closed rules, not by luck.**
`check:ui` has no guard whose job is to notice an untouched file: every surface
is a measurement of one route, not a sweep across the catalogue. The one way a
diff-derived scope could go silent is a changed file the scoper fails to place,
and the scoper answers that the way `check:lane`'s `classifyPath` does: a path
no rule places and no closure contains forces FULL. "Unknown" means "run
everything".

## Decision

1. **A `check:ui` run started with neither `--surface=` nor `--all` walks the
   scope of its diff** against the configured base branch. FULL walks every
   surface and prints `RECEIPT`, as before.
2. **A narrower scope prints a third banner kind, `SCOPED`**, naming the diff
   base and every surface in scope; the coverage line counts against that set.
   An empty scope walks nothing (no deployment, no browser) and prints a
   `SCOPED` receipt that says so. A hand-picked `--surface=` subset still prints
   `DIAGNOSTIC`, even when it names the same surfaces: only the scoper may
   narrow a receipt.
3. **`land` re-derives the scope from the PR's own diff**, with the same
   function `check:ui` ran (`landingDiffScope`, `verify-receipt.ts`), and
   re-renders the banner from THAT scope — the pasted surface list is never
   trusted. A `SCOPED` receipt is refused when a scoped surface is missing, a
   surface outside the scope is present, the base differs, or the diff forces
   FULL. The budget census checks only the surfaces in the scope.
4. **A full `RECEIPT` satisfies any diff**; running more than owed is never
   refused. **A `DIAGNOSTIC` satisfies none** — refused explicitly, since its
   banner re-renders consistently from its own rows.
5. **The exemption does not extend to vitest projects.** ADR 0104 §2 stands
   unchanged for every `--project` invocation in every lane. A test suite is
   exactly the place census guards live; a browser walk of one route is not.

## Consequences

- A session fixing one isolated component waits for the surfaces that
  component reaches, not for the whole app. A diff touching a shared primitive
  or a stylesheet still pays the full run.
- The scoper's rules are now load-bearing for a gate. Loosening one (say,
  moving a directory out of the "shared UI primitive" rule) narrows receipts,
  and belongs in a reviewed change to `ui-scope.ts` with its tests.
- **Accepted hole — Tailwind's class scan.** Tailwind v4 builds utilities from
  class names found in every non-ignored file. Deleting the last literal
  occurrence of a class from a file outside a surface's closure can drop a rule
  that surface assembles only at runtime. A class written literally in the
  surface's own components keeps the rule alive, so the hole is limited to
  runtime-built class strings. Recorded in `ui-scope.ts`, not closed.
- **Residual — the graph at landing time.** `land` derives the scope from the
  PR's committed diff on the PR's tree before its rebase; `check:ui` also
  counted uncommitted and untracked files. Where the two differ the surface
  sets differ and the receipt is refused, so the divergence fails closed. What
  is not seen is a base-branch change, landed after the receipt was taken, that
  makes another route import the changed file: that route was never walked. A
  full `RECEIPT` walked every surface and has no such hole; what both kinds
  share is staleness — neither is pinned to a commit, so a later commit that
  keeps the surface set unchanged still verifies.
- **Fail-closed on a scope that cannot be derived.** If `land` cannot compute
  the scope, the diff owes a full `RECEIPT` — never "no receipt".

## What would change the answer

- A surface whose layout depends on an input outside the three above (a runtime
  fetch of remote styling, a feature flag read from the deployment) makes the
  argument incomplete for that surface: it moves into the FULL rules, or the
  argument is re-made.
- A census-style check added to `check:ui` (one whose job is to notice a
  surface the diff did not touch) could not be scoped, and would run on every
  receipt.

## Alternatives considered

- **Glob lists per surface.** Rejected by the PRD: coverage written as globs
  rots when a component moves or a route gains an import. The real static graph
  cannot drift from the code.
- **Accept a hand-picked `--surface=` subset in `land`.** Rejected: nothing ties
  the subset to the diff, which is how the #2742 bypass looked.
- **Scope vitest projects the same way.** Rejected, and outside this ADR: ADR
  0104 §2's argument applies to them in full.

## Amendment (issue #4913) — surface granularity, and the full walk in health

### What the route-level argument missed

The argument above scopes a surface by its ROUTE's closure. That is exact for
a surface that measures a route. It is not for the ~30 specimen rows of
`/admin/design-system` (`dlg-*`, `pick-*`): each opens ONE dialog or picker
from fixture props and measures that layer, yet each declared the page's route
as its entry, so any file in the page's closure selected all of them. PR #4911
changed one admin hook and one admin panel, the hook was named by one section
of that page, and the run walked 34 surfaces × 5 viewports — 31 of them
dialogs and pickers the diff could not move. Meanwhile nothing walked every
surface outside PRs: health did not include `check:ui`.

### The argument, re-made for a specimen row

A specimen row's rendered layout is a function of:

1. **the module it mounts** — its `mounts` closure, exactly as a route's;
2. **its section** — the module of the page that renders the openers and the
   fixture props for that section's rows (`Surface.specimen.section`): a
   change there can move any row of the section, so it selects them all, and
   no other section's;
3. **the page's scaffolding** — the route's closure not descending into any
   specimen section: the frame every row is opened over, which still selects
   every row;
4. the global inputs of the original argument, unchanged.

Each closure is taken from the same static graph; the section closure does
not descend into a sibling row's mount, and the page closure does not descend
into any section. A file in none of a row's three closures cannot be on that
row's screen, unless one of the residuals below holds.

**Type-only imports are no edge.** `import type … from` and
`export type … from` are erased at build, so no code of the named module runs
on the importer's account; the graph keeps them aside (`typeImportsOf`). A
path reachable from the shell, the build or any surface ONLY through such
edges contributes no surface — it is not "unplaced", and it does not force
FULL: a type change that matters fails `check:ts`, not a browser walk. The
same edge was what put the specimen page's whole section on PR #4911's diff
(`sections-overlays.tsx` names the admin hook in an `import type`).

### Residuals, and the backstop

Accepted at this granularity, beside the two the original argument accepts:

- a section that renders one of its mounts UNCONDITIONALLY (not behind an
  opener) puts that module on screen for every row of the section; the
  scoper selects only the row that claims it. The section modules today open
  every specimen behind an opener, and the surface table's guard
  (`ui-gate-surface-entries.test.ts`) pins the model "the section imports
  each mount it opens", not this;
- a regression in a sibling section's frame under an open layer: the page
  surface (`design-system`) measures the page with no layer open, the row
  measures its layer over the page, and only the FULL walk measures the pair.

NOT residuals — refused by the same guard, because the scoper prunes by
node: a specimen section imported by anything but its route entries (a helper
`lib.tsx` took from it would leave the page scaffolding), and a row's mount
imported inside its section's pruned closure by anything but the section (a
fixture borrowing a constant from a sibling dialog would leave that row's
closure). A mount importing a sibling mount (the game-over dialog renders the
sideboarding one) is inside its own row's unpruned mount closure and is not
refused.

**The full walk now runs in batch health.** `check:ui --all` is the last
`HEALTH_SCRIPTS` step (`scripts/lib/health-step.ts`): it runs after every
offline verdict, on the batch's tip, under the same RED marker as the other
steps — a failing surface leaves `RED`, `bun run health:fix` is the exit. It
is the one health step that is not offline (it needs the local deployment and
a browser), which is why it lives there and not in `check:all` (§ Decision 5
and `docs/agents/quality-gates.md` § check:ui both stand). Every residual —
the two above, the Tailwind class scan, the base-branch graph drift — is what
this walk exists to catch, at batch cadence instead of on every PR.

Three costs of that placement, priced rather than hidden:

- **Any non-`PASS` exit is a `RED`**, an `INFRA` cell or an unreachable
  deployment included — the same semantics as every other step, as the
  issue asked, and the opposite of a walk that can go quietly amber. A RED
  from the machine, not the tree, is cleared by re-running `bun run health`
  on the same tip (a red `last.json` does not short-circuit), and
  `health:status` names the failing step so the reader knows which it was.
- **Under `--under-lock`** (the per-batch gate, ADR 0136 §6) the heavy mutex
  is held for the whole run, so the walk — 4 to 29 min measured for a full
  scope, 60 min run deadline — lengthens the one block a queued `land` waits
  on by that much, once per batch. The walk also takes the `check:ui` lane
  lock, so it never overlaps a PR's own run on the backend.
- **The walk tests the tip's frontend against the functions the shared local
  deployment currently serves**: `check:ui` never pushes Convex functions
  (a second `convex dev` against the same backend is what the lane refuses),
  on a PR as in health. A batch whose functions no session pushed can red or
  green against another tree's functions; pushing the tip from health is a
  separate decision, not taken here.

### Decision, amended

6. **A specimen row is scoped by its section and its mounts**, never by the
   route closure every row on its page shares. `land` re-derives the scope
   with the same function (`landingDiffScope`), so a receipt walked under the
   old 34-surface scope is refused on the same terms as any stale one.
7. **A type-only import is no edge**, and a path reachable only through one
   contributes no surface.
8. **`check:ui --all` is a batch-health step**, RED-marker semantics
   included. A PR receipt stays `SCOPED` (or FULL when a global input forces
   it); `check:ui` is still not in `check:pr` or `land`.

> **Superseded in part by issue #4962.** The two bullets above on "any
> non-`PASS` exit is a `RED`" and on the walk "under `--under-lock`" no longer
> hold: nine of the walk's first ten health verdicts were RED on the
> environment. The per-batch gate now releases the heavy mutex before the walk
> (`health-main --phase=offline`, then `--phase=walk`); a fatal exit, a down
> deployment, or a walk whose failing rows are all `INFRA` records
> `infra`, not `RED`; and a walk failure raises the marker only after 5
> consecutive non-infra walks. The rule lives in `docs/agents/quality-gates.md`
> § check:ui; `release` still requires the walk green.

Measured on the tree at the amendment (`landingDiffScope`): the two `src/**`
files of PR #4911 — the ones its 34-surface receipt was scoped on — 34 → 3
surfaces (`admin-scenarios`, `admin-bot-findings`,
`admin-bot-findings-classes`; the merge commit also carries a CR-ledger
entry, which is unplaced and forces FULL in either scoper); one board dialog
(`pause-menu-dialog.tsx`)
42 → 14 (its own row, the page, and the game surfaces that mount it); one
cast-picker section frame 31 → 10; the page's shared scaffolding
(`design-system/lib.tsx`) 31 → 31, as it must.

### Survey — no other rows gain a narrower key

Every other group of surfaces sharing a route entry (six on the lobby, seven
on the deck builder, the game surfaces, the Limited surfaces) reaches its
overlay by WALKING the route: the route is on screen under the layer and on
the path to it, so the route closure is the surface's closure, not an
over-approximation. The specimen page is the one place a surface's walk
mounts a module the page does not otherwise render.

## Amendment (issue #5074) — server-only paths contribute no surface

### What the fail-closed fallback cost

"In no surface's closure and no rule places it → `full`" was written for a
frontend path nobody modelled. It also caught every `convex/**` module the
frontend never imports (mutations, queries, schema, card set files). Measured
over the 150 PRs merged 2026-09-28 → 10-04: 16 carried a `check:ui` receipt,
13 were FULL, 3 SCOPED; re-running the real scoper (`landingDiffScope`) on the
ten FULL ones that carried `convex/**` files showed every one was forced by a
server-only path. Without them those ten walk about 224 surfaces instead of
820 (−73 %).

### The argument

`check:ui` never pushes Convex functions (amendment above): the walk runs the
tree's FRONTEND against whatever functions the shared deployment serves. A
module the frontend does not import therefore cannot move a walked screen
from the tree — it is the same class as a test or a script. A module the
frontend DOES import (the pure engine modules of ADR 0074) is in a surface
closure and keeps selecting its surfaces: the closure rule runs first.

### The rule

After the closure and type-only rules, before the `otherwise → full`
fallback, a path under `convex/` or `data/` that sits in no closure
**contributes nothing** (`isServerOnlyPath`). Left unchanged:

- `data/catalogue/` and `data/full-catalogue/` are excluded too: the client
  loads those artifacts through `import.meta.glob` (`?url`, eager), an edge
  the import graph does not follow, and they carry the card data every screen
  renders — an unplaced path there still forces FULL;
- `convex/_generated/**` is excluded from the rule — the frontend imports
  `api` from it — so it keeps whatever placement it had (closure hit, else
  FULL);
- the shell, build, lane and global rules run earlier and still force FULL on
  a `convex/**` or `data/**` file they contain;
- a path outside `convex/**`/`data/**` that nothing places still forces FULL.

A diff of server-only paths alone yields an empty `scoped` result: no browser
time owed. `land` re-derives the scope with the same function, so receipts
follow with no format change.

### Amendment — undecided scope (issue #6144)

The scoper's "otherwise → `full`" mixed two situations. **Certainty** (a
stylesheet, the shell, the build config, the lane's own tooling) keeps its
`full` scope: every surface can move. **Doubt** — a path in no closure no rule
places, a gate-only path no surface's registry read covers, a scope that could
not be computed, a `surfaces.ts` diff that could not be read — is a third
outcome, `undecided`, carrying its reasons. Neither outcome walks by itself:
`check:ui` prints the unplaced paths or the impact (surfaces, cells, estimated
minutes), starts no browser and exits 5; no path may produce `--all`
automatically (owner ruling, 2026-10-20).

- **Attended**: the session asks the owner once and encodes the answer in the
  same PR as a scoper placement (a not-UI-reachable rule, or the path added to
  the named surfaces), so the doubt does not recur; "walk everything" runs
  `--all` and encodes nothing.
- **AFK** (`TOLARIA_LOOP_DRAIN` or `GITHUB_ACTIONS`): no walk, no question; the
  PR body carries `check:ui: scope undecided, not walked (<reasons>)`.
- `land` and the advisory PR check accept that line only when the scope they
  re-derive is `undecided` (or the certain `full` one an AFK pass may not
  walk), never for a decided `scoped` diff that owes a receipt.

### Residual

A server change that alters what the deployment serves (a query's shape, a
seeded row) can move a screen. That was already true of every SCOPED run, and
is what the batch-health `--all` walk catches.

## Amendment (issue #5075) — staff-only tooling is out of scope

### The ruling

The owner's ruling: the tester debug sheet and the `/admin` pages are internal
tools, not product, and `check:ui` no longer walks them. Fourteen surfaces left
the table — `game-debug-sheet`, `game-debug-sheet-ai`, `admin-index`,
`admin-card-profiles`, `admin-verdicts`, `admin-scenarios`, `admin-banlists`,
`admin-banlist-cards`, `admin-pick-ratings`, `admin-testers`,
`admin-bug-reports`, `admin-bot-findings`, `admin-bot-findings-classes` and
`draft-lab` — along with their Named Assertions, the AI-trace declared
position (`ai-trace-scenario.json`) and the vs-AI game setup only
`game-debug-sheet-ai` needed. The surface table goes from 82 rows to 68.
`game-debug-sheet-ai` alone was the dearest surface of the full walk (~41 s
per cell, 9 % of summed cell time).

### What stays

`/admin/design-system` and its specimen rows (`design-system`,
`design-system-dialog`, `dlg-*`, `pick-*`) stay walked: they are how in-game
dialogs and pickers are measured. The admin layout module frames that page, so
it stays in its closure too.

### The rule

Dropping the rows would have put every admin-only module in "no surface's
closure", and the scoper is fail-closed: each would force `full`. After the
closure and type-only rules, before the server-only rule, a path that sits in
no surface's closure but is reachable ONLY from a staff-only route entry
**contributes nothing** (`isStaffOnlyRouteEntry`: `src/routes/admin/*.route.tsx`
bar the layout, plus `src/routes/draft-lab.route.tsx`; the entries are read off
the router's own imports). Reachability includes type-only edges, for the same
reason as the type-only rule: a type change that matters fails `check:ts`.
The closure rule still runs first — a module an admin page shares with a
product surface selects that surface. A test pins the real router: every page
mounted under the admin layout is staff-only or the design-system page, so a
new admin page cannot silently fall out of the rule.

### The debug sheet

It needs no rule of its own. `game.route.tsx` imports it, so its whole
subtree sits in the game surfaces' closures and a change there still walks
them — they render its edge toggle. That is the conservative reading of "no
gate for the debug sheet itself"; making the subtree contribute nothing would
mean pruning the game closures at the sheet, and a regression in a shared
module the sheet imports would then go unwalked. Revisit if the cost shows.

### Residual

An admin page can break a layout nobody measures; that is the accepted cost of
the ruling. The census (`ui-census.test.ts`) exempts the same files by the
same predicate, so the two cannot disagree.

## Amendment (issue #5076) — batch health walks the batch's scope

### What the unconditional walk cost

Decision 8 made `check:ui --all` the last step of every batch health run. It
fired about four times a day, measured 527–2192 s over eight recent walks (mean
1148 s), the longest health step, on batches that were mostly engine, card,
script or prose changes no browser can see. Issue #5074 and issue #5075 taught
the scoper that server-only paths and staff-only tooling reach no surface; the
batch is the same kind of diff a PR is, so the same scoper can read it.

### The rule

Decision 8 is replaced:

8. **Batch health walks what the batch can reach; only `release` walks
   everything.** The batch is the diff from the last GREEN tip
   (`.claude/telemetry/green-sha`) to the tip being gated, planned by
   `lib/health-walk-plan.ts` in the tree the offline gates proved, through the
   tip's own `check:ui --scope-only --base=<last GREEN tip>` — the scoper
   `check:ui` and `land` use, never a second derivation:
    - **no DOM-reaching path** (prose only, or a scope of zero surfaces) → no
      walk. The offline half alone decides GREEN, and `last.json` records
      `ui: "skipped"`;
    - **some surfaces** → a SCOPED walk, `check:ui --base=<last GREEN tip>`,
      which re-derives the same scope and prints `SCOPED`;
    - **`full`** (a global input, the lane's own directory, the surface table)
      → `check:ui --all`.
9. **Every input that cannot be read walks full**, never less: an unknown or
   unreadable last GREEN tip, a scoper that failed or printed a line nobody can
   parse, a batch that edits `scripts/ui-gate/surfaces.ts` (the scoper reads that
   file's edits against the merge-base with the base branch, not against the
   batch).
10. **`bun run release` keeps the full walk** — it spawns health with
    `--ui-all` on the tip it releases — and so does an explicit `--ui-all` by
    hand. A by-hand `bun run health` otherwise follows the batch rule.
11. **The probation ledger and RED semantics (issue #4962) apply to a scoped
    walk unchanged.** A skipped walk is not a walk: it neither advances nor
    resets the streak.

`last.json` names which walk the run owed in its `walk` field (`skipped`,
`scoped — N surface(s)`, `full — <reason>`) and `bun run health:status` prints
it.

### Residual

A skipped or scoped batch accepts what Decision 8 of the previous amendment
accepted the full walk for: the Tailwind class scan, sibling sections, graph
drift. Each batch walked less than before, so a drift can now sit across
several GREEN batches. `release` is the backstop: it re-proves the exact tip
with the full walk before the release branch moves.

A prose-only batch is the one case planned without the scoper, and the only
one whose Convex preflight is skipped: every other batch preflights, since it
may still plan to a walk.

## Amendment (issue #5378) — batch health walks nothing; the full walk is a release step

### What the batch-scoped walk measured

The batch plan above came out `full` on every run: any engine or card path
reaches the app shell through the scoper, and several repo-config paths are
unplaced. Week 2026-10-03 → 2026-10-10: 30 batch walks, all full, 33,096 s
(9.2 h) of machine time, mean 18.4 min, and no UI defect found (29 exit 0, one
Infra Verdict). The one real UI defect of the week (the printing picker
control unreachable at 844×390, issue #4122) was caught by the PR's own scoped
walk before it landed.

### The rule

Decisions 8, 9 and 11 of the previous amendment are replaced; 10 stands:

8. **Batch health owes no browser walk.** A health run without `--ui-all`
   plans `skipped` (`lib/health-walk-plan.ts`) with a reason naming this
   decision, never invokes the scoper, runs no `check:ui` step and does not
   preflight the Convex deployment: the offline half alone decides GREEN, and
   `last.json` records `ui: "skipped"`, `walk: "skipped — <reason>"`.
9. **The full walk is a release step.** `bun run release` (and an explicit
   `--ui-all`) runs `check:ui --all`, unchanged. A tip GREEN with a skipped (or
   an older scoped) walk is walked in full — offline half standing, only the
   walk running — before `release` reads it.
10. **The walk's probation (issue #4962) is retired.** It counted
    `UI_WALK_PROBATION_RUNS` = 5 consecutive non-infra walks before a
    tree-failed walk could raise the RED marker; at one walk per release it
    would take weeks to arm, and `release` already read only `green`. A walk
    the tree failed is RED; one the environment cut short stays `infra`
    (`walkRunVerdict`). `ui-walk.json` is no longer read or written.

### Residual

Between releases nothing walks every surface: a drift the PR's scoped receipt
accepts not to see (the Tailwind class scan, sibling sections, graph drift)
can sit across many GREEN batches and is found at release, which then stops
on a RED marker and fixes forward (ADR 0116). The PR-level receipt and
`land`'s verification of it are unchanged.

## Amendment (issue #6143) — no automated run walks every surface

### What the release walk measured

The retained health logs, 2026-09-30 → 2026-10-20: 52 full-walk sections. 39
green (mean ~17 min; ~9 min when the walk ran 5 viewports wide, ~22 min when
it ran serialized beside a heavy gate), 10 exit 2 (the deployment down ×7, a
sign-in the auth backend refused ×3), 3 exit 1 (one unreachable cell that
passed on the next tip, `INFRA` cells at load 12.5, a backend serving another
branch's functions). **Zero tree defects.** The one real UI defect of the
period (issue #4122) was caught by its PR's own scoped walk. The walk cost ~25
walk-related issues and ~20 plumbing commits in four weeks, while the work
moved to the engine, the cards and the Bot. A layout change comes only from a
`src/**` diff, and that diff pays its own scoped walk (ADR 0154, issue #5459).

### The rule

Decisions 8 and 9 of the previous amendment are replaced; 10 stands for the
one browser step that remains (one the tree failed is RED, one the
environment cut short `infra`):

8. **No automated run walks every surface.** Not batch health, not
   `bun run release`, not the release workflow, on neither machine:
   `HEALTH_SCRIPTS` holds no `check:ui` step, and `health-main` refuses the
   retired `--ui-all` (and the `--phase=offline|walk` hand-off that served it)
   with exit 2 rather than read it as a batch run that walks nothing.
9. **`release` releases on the GREEN of the exact tip.**
   `health-main --release` runs the offline gates and then
   `check:game-download` (issue #5618), the one release-only browser step,
   off the heavy mutex, with its INFRA / RED semantics unchanged. A tip whose
   offline half already stands GREEN — batch health's record, or the verdict
   store's — runs only that step (`browserStepsOwed`,
   `scripts/lib/health-gate-skip.ts`); so does a tip whose last run stopped
   `infra` at that step after the offline gates passed. No record's walk half
   gates a release any more.

`bun run check:ui --all` stays a command run by hand — the owner's, e.g.
before a UI revamp. In the guard-tier census `check:ui` is a **PR-receipt
guard** (`PR_RECEIPT_GUARDS`, `scripts/lib/health-step.ts`): a PR whose diff
can move layout runs it and pastes the receipt `land` re-derives; it is no
health-only guard.

Retired with the automated walk, not left dead: the walk plan
(`lib/health-walk-plan.ts`: `planHealthWalk`, `walkWasFull`, the walk's own
outcome and disposition), the forced-walk flag `--ui-all`, the
`--phase=offline|walk` hand-off and its `phase` / `prior` record fields, the
wait for a walk window (`lib/health-walk-wait.ts`), the `ui-walk` verdict
context (`lib/health-verdict-walk.ts`), its Linux gating flag `ui-walk.gating`
with the `TOLARIA_UI_WALK_GATING` pin, and `bun run ui:calibrate`
(`scripts/ui-gate/calibrate.ts`, ADR 0154 §9's calibration, which existed only
to promote that flag). Kept: the cut between the offline gates and the browser
steps (`splitHealthGates`), because `check:game-download` still runs after
the former and off the mutex, and `walkRunVerdict`, which reads that step's
exit on `check:ui`'s contract.

### Residual

The three things the scoper accepts not to see — the Tailwind class scan, a
sibling section's frame under an open layer, base-branch graph drift — are
now accepted with **no automated backstop**. A drift of that kind sits on the
base and the release branch until a later PR's scoped walk reaches the
surface it broke, or the owner runs the full walk by hand. A backend serving
another sha (issues #6132, #6133) is out of this record's scope.

## Amendment (issue #9106) — one walk for several PRs: the BATCH receipt

### Why

A SCOPED receipt covers exactly its own diff's scope: `verify-receipt`
refuses a cell outside it. A walk of PRs A+B (scope A ∪ B) was therefore
refused by both, so every UI PR paid its own walk — several minutes, on the
one shared local deployment, re-run on every `INFRA` and every collision with
a concurrent walk. With three UI issues in flight on 2026-11-10 (issue #2308,
issue #7429, issue #9101) the machine walked the same surfaces over and over.
Owner decision, same day: walk several UI PRs together in ONE `check:ui`, as
long as a red stays attributable to the PR that caused it.

### The rule

11. **`bun run check:ui -- --batch=<PR#,…> [--write-receipts]`** builds a
    detached worktree — the base tip, then each open PR's head merged with
    `git merge --no-ff` in the order given (a conflict drops that PR and says
    so) — and runs the ordinary SCOPED walk INSIDE it, against the base sha.
    A PR whose own scope is FULL or undecided cannot ride a scoped walk: it is
    dropped and the tree rebuilt without it. Scope-picking flags (`--all`,
    `--surface=`, `--viewport=`, `--base=`, `--scope-only`) are refused.
12. **The banner names the batch**: `BATCH — base <sha>, heads
#A@<sha16>~<dom16> …, N surface(s) in scope: …`. It is the verdict block's
    first line, re-rendered and compared by `verify-receipt` like any banner,
    so the heads cannot be edited after the run.
13. **Identity is by content, not by sha.** `<dom16>` is `domDigest`
    (`scripts/ui-gate/batch-receipt.ts`): SHA-256 over each DOM-reachable path
    of the PR's own diff and its blob id at the head. The verifier computes the
    same digest over the landing tree's working files (`landingDomDigest`), so
    `land:ready`'s preflight rebase and the `pr-check` runner's merge-ref
    checkout verify; a PR whose DOM-reachable files changed after the walk —
    a new commit, a rebase that touched them — does not, and walks again.
14. **A BATCH receipt lands a PR** when every cell is `PASS`, the PR's own
    re-derived scope ⊆ the banner's surfaces, and one named head's content
    digest is the landing tree's. A FULL or undecided landing scope is refused
    as for SCOPED.
15. **Attribution on red** (`attributeBatch`, `settleAmbiguous`). A red
    surface in one PR's scope reds that PR. One in several PRs' scopes is
    re-walked on each candidate ALONE (base + that head, `--surface=`, a
    DIAGNOSTIC that is never a receipt); the candidates red alone own it. A
    red surface no PR owns — red in the batch, green on every candidate alone,
    or reached by no PR's own scope — is an **orphan**: it reds nobody and
    proves nothing for the PRs whose scope holds it (`UNPROVEN`). Every PR
    whose scope is wholly green gets a BATCH receipt rendered for the surfaces
    that passed — byte-identical to the walk's own digest when nothing went
    red — printed, and with `--write-receipts` written into its body between
    `<!-- check:ui batch receipt -->` markers, which the verifier reads in
    preference to any other banner in the body.

The in-session single-PR walk is unchanged and stays the default; the batch is
an option a session or the owner takes when several UI PRs wait at once. The `ui-owed` label and its collector (`bun run check:ui:batch`) are issue #9122:
`/next-ticket` §5 labels an owed PR instead of walking it, `land:ready` refuses the
label, and the collector walks every such PR in one batch. Trigger: by hand /
attended for now — a cron or label-event workflow is a follow-up once the lane
slot cost is measured.

## Amendment (issue #10230) — a shared UI primitive is scoped by its importers

### What the global rule cost

The argument's input 2 listed "shared UI primitives (`src/components/ui/**`)"
beside the stylesheets as inputs that "can move every surface". In practice a
primitive is a module like any other: it moves a surface only by being
rendered there, and rendering it means importing it — which input 1, the
import closure, already scopes exactly. The blanket rule made every primitive
diff FULL (83 surfaces × 6 viewports, ~91 min). On PR #10212 (issue #9820) an
additive `size="sheet"` variant of `GameDialog` paid that price, and the
session dodged it by copying the shell into the feature instead of extending
the primitive. Owner ruling (2026-11-19): the development workflow is never
bent to avoid a disproportionate test; the scoping logic is fixed instead.

### The rule

1. **The shared UI primitives leave `globalReason`.** A changed
   `src/components/ui/` module is placed like any module: in the shell's
   closure → FULL; in surfaces' closures → those surfaces; reached only
   through type-only edges or only from staff-only routes → nothing (the
   existing rules); otherwise the fail-closed doubt (`undecided`).
   A primitive the shell's chrome renders (a header button) is still FULL,
   now by the shell rule, which is the honest reason.
2. **The catalogue gate stays global by name** (`CATALOGUE_GATE`): the shell
   mounts it lazily around every route, so no surface's closure holds it.
3. **A closed-by-default shell overlay is not the shell**
   (`SHELL_DEFERRED_OVERLAYS`). The shell mounts the bug-report dialog on
   every route, closed. A closed base-ui dialog mounts no portal and renders
   no element, so nothing in its closure can move a surface the walk never
   opens it on. `shellClosure` stops descending at it, and the specimen row
   that names it in `mounts` (`dlg-bug-report`) places its closure, so a
   `GameDialog` change walks that row. A row is admitted only when the
   shell's sole use of the module is that closed mount, closed it renders no
   element, and a specimen row mounts it. `ui-scope-shell.test.ts` pins the
   specimen half; the first two are a reviewed declaration. The opener stays in the shell and still forces FULL.
4. **A shell display table is not the shell** (`SHELL_DISPLAY_TABLES`,
   issue #11858). `convex/cards/setMeta.ts` and its generated
   `data/set-meta.json` reach the shell only through the Limited return
   banner, which prints a Limited event's own Set names — text a Set-table
   sync regenerates verbatim. They stay in the shell closure, but their
   surfaces' closures place them instead of FULL. A row is admitted only for
   data (no component) the shell reads as text for a key it already holds,
   with a surface whose closure contains it. Beside it, **a URL-owned public
   asset** (`PUBLIC_ASSET_OWNERS`): `public/set-icons/**` is placed by
   `set-symbol.tsx`, the one module naming the URL; every other `public/`
   path stays global. `ui-scope-shell.test.ts` pins both.

Owed-ness is unchanged: `uiWalkOwed` still owes a walk for any `ui/` diff.
Only WHAT the owed walk covers narrows.

### Residual

Closure scoping is coarse for a widely imported primitive: a `GameDialog`
diff still walks every surface that imports any dialog (67 of 83 surfaces on
2026-11-19), even when the change is a variant only one call site passes. A
content-aware rule — a diff confined to a new variant scopes to the call
sites passing it — was considered and deferred: it is heuristic and needs its
own fail-closed design.

## Amendment (issue #11640) — a shared model walks its specimen and one control page

### What closure scoping cost

PRD #11621 § E moves every non-admin page onto five page models (container
and header, tabs, choice group, tiles, the three states). A model every page
renders sits in every page's closure, so the issue #10230 rule walks every
importer for a restyle of it. Measured at `7af3a66c8` (84 surfaces): a diff
to `empty-state.tsx` scoped 39 surfaces, `error-state.tsx` 36; the page
header and container 4 each, with the migration slices still to come. A
model's restyle is the change the PRD wants cheap (user story 48).

### The rule

1. **A declared shared model selects two surfaces.** `SHARED_MODEL_SCOPE`
   (`scripts/ui-gate/shared-models.ts`) maps a model's module to its
   **specimen** surface (`/admin/design-system`, the model alone) and one
   real **control** page (the model in context, on real data). A diff to that
   module walks those two, not every importer.
2. **Only while both closures agree.** The row holds only when the
   specimen's and the control's import closures both contain the module; a
   renamed surface or a page that stopped rendering the model falls back to
   the closure placement — it walks more, never less.
   `ui-scope-shared-models.test.ts` pins every row against the real tree, so
   a stale row is red rather than silently dead.
3. **Only the declared module narrows.** A module in its closure (the ambient
   ground under the page container) is placed by its own importers; a model
   the shell renders is still FULL through the shell rule, which runs first.
   An unmapped shared file keeps today's behaviour.
4. **One derivation.** The table enters through `landingDiffScope`, which
   `check:ui` and `land:ready` both call, so `land` re-derives the same
   two-surface scope. Editing the table is a `scripts/ui-gate/**` diff, so
   FULL by the lane rule.

Owed-ness is unchanged: `uiWalkOwed` still owes a walk for any `ui/` diff.

### Residual

An importer that composes the model in a way neither the specimen nor the
control page shows (a cramped container, an unusual prop combination) is
not walked by a model diff. The full walk (`check:ui --all`, by hand) is the
only one that sees it; no automated run backstops it (issue #6143).
