# Browser verification

**How to prove a UI change actually renders.** The norm itself — when this is
mandatory — is resident in `.claude/rules/chrome-debug.md`; this guide is the
procedure, read on demand.

Task-by-task click sequences (start a game, reach the deck builder, load a
scenario) live in [UI runbooks](ui-runbooks.md). Read that one when the
question is "how do I GET to the screen", this one when it is "how do I prove
the screen is right".

**Most of this page is now automated: `bun run check:ui`** (issue #2580). Read
[The headless lane](#the-headless-lane-bun-run-checkui) first — the manual CDP
procedure below is for what the lane does not walk, and for diagnosing what it
flagged.

## Why the unit tests do not cover this

The `dom` vitest project runs on happy-dom. It has a DOM tree, and it has no
layout engine: no viewport, no paint, no stacking contexts, no scroll
containers. `getBoundingClientRect()` returns zeroes. Every assertion of the
form "the card is in the document" passes on a screen where the card sits in a
24px-tall container.

Measured 2026-08-17 on `main`, with the whole `dom` project green, at 390x844
(phone portrait): on the Limited pool builder the two card zones were **24px
and 66px tall while their card tiles are 101px**; 25 of 95 card images were
occluded outright. The same shape on `/decks/create`: a 24px zone holding
158px children. A human on a phone saw no cards. Every test the repo had said
they were rendered.

That is the gap this guide closes. It is not a style check — it is the only
check that looks at pixels.

## The headless lane (`bun run check:ui`)

One command, no browser plugin, no interactive session — the lane a headless
agent can actually run:

```
bun run check:ui                              # the surfaces this diff reaches, all six viewports
bun run check:ui -- --all                     # every surface, whatever the diff (by hand only)
bun run check:ui -- --scope-only              # print the scope, no browser
                                               # (full/undecided: exit 5, impact
                                               # printed; --all is the owner's call)
bun run check:ui -- --surface=lobby           # one surface, same rules (DIAGNOSTIC)
bun run check:ui -- --headed                  # watch it walk
bun run check:ui -- --parallel=1              # N viewports at once, 1..6
bun run check:ui -- --serve=dev               # walk the Vite dev server instead of the built bundle
bun run check:ui -- --viewport=1440x900x1     # one viewport (DIAGNOSTIC, never a receipt);
                                               # with --surface= and no cell between them:
                                               # exit 2, naming where each surface walks
bun run check:ui -- --raster-dump=<dir>       # 3× crops of every sampled face, screen beside reference
```

**One browser run per machine** (issue #4687). Two `check:ui` runs on one
machine share one local Convex backend, and contention there reads as UI
failures (`deployment` cells, walks that fail on screens that render
fine). Nothing enforces this any more: the lane lock was retired with the gate
mutex (PR #7519). Don't start a second run beside one in flight.

**Scope** (issues #3627, #3628; ADR 0131). A run with no `--surface=`/`--all`
walks only the surfaces whose route import closure contains a file this
checkout changed against the base branch (`scripts/lib/ui-scope.ts`). A
stylesheet, a design token, the shell, the router, the catalogue gate,
`index.html`, `public/**`, the build config, the lane itself, or any path the
scoper cannot place forces the full run. A shared UI primitive
(`src/components/ui/**`) is scoped by the surfaces that import it, like any
module; one the shell renders is FULL through the shell (issue #10230). A
**shared model** declared in `scripts/ui-gate/shared-models.ts` (the page
header and container, the empty / loading / error states) walks two surfaces
instead of every importer: its specimen on `/admin/design-system` and one real
control page — the page header walks `design-system` and `settings` (issue
#11640, ADR 0131 amendment). A row holds only while both surfaces import the
module, else the closure rule applies; a file the table does not name keeps
the closure rule. A
module `src/main.tsx` imports only for its `Sentry.init` options (a trace
sampler, a send filter, the DSN; never one a feedback or report-dialog option
reads) is no shell module: placed by the surfaces that import it, else
nothing (issue #10474). Tests, scripts and markdown reach
nothing, so a diff made only of them walks zero surfaces and says so. A
**specimen row** of `/admin/design-system` (`dlg-*`, `pick-*`) is scoped by the
closure of the module it mounts plus its section's, never by the page's whole
route closure (issue #4913, ADR 0131 amendment): one dialog's diff walks that
dialog's row, the page's own surface and any route that mounts it — not the
other ~30 rows. An `import type` is no edge. **The full walk (`--all`) is run
by hand only** — the owner's, e.g. before a UI revamp — never by an automated
run: not batch health, not `release` (issue #6143, ADR 0131 amendment). What a
scoped receipt accepts not to see (the Tailwind class scan, a sibling section
under an open layer, base-branch graph drift) has no automated backstop.

**Speed is sized to the machine the run owns** (issue #3653, re-sized in
issue #4687). The six viewports are independent, so the lane walks several at
once — one context per core past the three it holds back for its own server,
itself and the local backend, capped by total memory (one GiB per context past
a 6 GiB reserve), clamped to 2..6. The 1-minute load average is no longer an
input: on a shared machine it is the neighbours' test suites, and sizing from
it ran the five viewports in series 24 runs out of 25. The admission lock above
guarantees this is the one browser run, so the count is a function of the
machine, not of the moment. The count, what it was sized from and the number
of lane accounts print in the diagnostic block.

**Served from a bundle, built once** (issue #4687, `--serve=build`, the
default). The dev server re-transforms the module graph on every one of the
~300 navigations a run makes; a `vite build` costs ~12s once and `vite preview`
serves it statically. Measured on one tree, same day: 1130s on the dev server,
480s on a production bundle, 567s then 452s on the development-mode bundle
that was adopted — so the bundle is the default and `--serve=dev` is the
escape. It is a **development-mode** bundle (`NODE_ENV=development`,
`--mode development`): the lane measures the same app the dev server serves —
the Infra Verdict reads React's development warnings, which a production
build drops.

**One census-page load per viewport** (issue #4687). Thirty-one rows are
`/admin/design-system`: the page, the GameDialog live demo and the § 16–18
specimen openers. A row that finds the page already loaded with NO specimen
layer visible presses its opener without navigating; each row's `cleanup`
closes what it opened through the page's own `data-specimen-close` seam
(`overlay-specimens.tsx`), then Escape, then the layer's close glyph. The check
is fail-closed and pure (`scripts/ui-gate/census-page.ts`): a layer the cleanup
did not close forces a fresh navigation, so it can cost the next row a page
load and never a leaked measurement. The diagnostic block lists every row that
had to re-navigate and why.

**Every cell prints where its time went** (issue #4687). A measured cell line
ends in `| t walk… settle… probe… axe… shot… assert… clean… =Ns` and the
walk's split `[goto… pos… absent… act…]` (issue #9268), and the diagnostic
block closes with a per-phase and a per-sub-phase total, share, mean and worst
cell, then the measured `fixed floor:` steps
(`scripts/ui-gate/phase-timing.ts`). Every lever above was ranked on those
numbers: `docs/agents/quality-gates.md` § Affordability.

**Positions and the archive deck load through the seam's deep links**
(issue #9272, ADR 0180). `pos` was the largest walk sub-phase, so the lane
stopped paying it in clicks. Every game row except `game-manage-yields` loads
its declared position with `/__uiseam/position?__uiseam_position="<label>"`
into the solo game the lobby already dealt. `game-manage-yields` keeps the
Debug sheet's clicks. A row on the same position as the previous seam load
skips the rebuild while the game's `seq` has not moved. `limited-deck-archive`
saves its deck with `/__uiseam/limited-deck` instead of driving the builder.
The Draft Room and pool builder rows reach their screen with
`/__uiseam/limited-screen?__uiseam_fixture="<label>"&__uiseam_screen="draft"`
(or `"build"`) instead of the event list; `limited-antechamber` and the list
rows keep the event list as the real path (issue #9560). Two rows reach states
the lane could not cheaply reach before: `draft-final-pick` (the
`ui-gate/<runId>/final-pick` fixture) and `game-sideboarding`
(`/__uiseam/sideboarding`, the Match forced to the Bo3 gate).
Inside the app the lane routes in place, with a history push and `popstate`,
so the bundle is not booted again. The routes and their guards are
documented in `docs/guides/ui-runbooks.md` § Load a debug scenario and § The
seeded Limited fixture the lane walks.

Each viewport now reaches its own verdict on every surface, where a surface
that failed at the first viewport used to be skipped at the other four. That is
the price of the guarantee below: which viewport fails first is a property of
the machine, so a shared "already gave up" signal would put a different reason
on the surface's `UNWALKED` row depending on how many contexts ran at once — the
one line `land` byte-compares. A broken surface therefore spends its retry
budget once per viewport rather than once per run: a RED run is slower, a green
one is not, and the verdict is the same.

`--parallel=N` (1..6) overrides the sizing — that is how you reproduce a
receipt on a machine whose load differs from the one that produced it. **It
cannot change the verdict**: every viewport reports its cells, and they are
folded back into the fixed Viewport Matrix order before anything is printed or
evaluated (`scripts/ui-gate/parallel.ts`), so an `N=1` and an `N=5` run of one
tree print the same verdict block byte for byte. What changes is the wall time,
the load line, and the order the work happened in — all diagnostic, none of it
read by `land`.

It owns the whole lifecycle: it checks the Convex deployment answers, serves
the app itself on `127.0.0.1` and a free port (your `bun run dev` is left
alone), registers the run's own throwaway account and signs in as it, walks
each surface in `scripts/ui-gate/surfaces.ts` at each of the six viewports
(the DPR 1 desktop only on a surface that declares `cards`, ADR 0168; an
unflagged surface whose cell holds printed faces reds the run, and a specimen
opened over `/admin/design-system` counts only the faces inside its own layer,
`Surface.faceScope`, issue #11768),
injects `scripts/ui-gate/probe.js` and `axe-core`, and holds every Floor at
zero (`scripts/ui-gate/floors.ts`). Only a FAILING cell is screenshotted
(issue #6145), at CSS pixels, with every offending box outlined and labelled
with its Floor; the shots land in `.claude/telemetry/ui-gate/<runId>/`
(gitignored; run directories and loose PNGs older than a day are pruned). A run
with a failing cell ends with ONE comment — a table of the broken Floors and the
shots inline — on the branch's open PR, else on the issue the branch is named
for, else the local paths are printed. Posting is never a verdict: a failed
upload prints the paths and leaves the exit code alone. `--no-publish` keeps the
shots local.

**Requirements.** A running **local** Convex backend (`bunx convex dev` — the
lane never starts one, and its account functions refuse any other deployment)
whose functions include `convex/uiGateAccounts.ts`, and the Chromium binary
(`bunx playwright install chromium`; a missing one fails with that exact line).
No credentials: the lane never signs in as the shared dev account.

**The run's accounts** (issue #3626; one per parallel lane since issue #3653 —
the lobby's one-game-per-account gate is what would otherwise serialise the
contexts). Every run owns them and nothing else does:

1. It sweeps lane accounts older than two hours — runs killed with no chance
   to clean up. Once per run, whatever the parallelism.
2. It registers one `ui-gate+<runId>@ui-gate.invalid` per lane, each with a
   random password, through the same `auth:signIn` sign-up flow the auth form
   uses.
3. It grants each account admin and tester and seeds its Limited fixtures under
   its own `ui-gate/<runId>/…` labels, and seeds the game surfaces' declared
   positions (`scripts/ui-gate/*-scenario.json`, ADR 0132 §4) — those by LABEL,
   upserted, owned by no account, so they are shared with every other run and
   seeded once per run.
4. When the run ends — pass, fail, Ctrl+C or SIGTERM — it destroys every one of
   those accounts and every row they own: auth rows, decks, matches and games
   with their state rows, Limited events, verdicts. One account whose destroy
   fails never stops the next; the sweep is the backstop.

So two sessions can run the lane at the same time and never see each other's
games, decks or fixtures, and a game left open on your own dev account has no
effect on a run. `bun run check:ui -- --keep-user` skips the teardown and
prints the account's email and password, so you can sign in as it and look at
what a failed walk left; the next run's sweep collects it.

All of it runs through `bunx convex run` from the **primary checkout**, where
the local deployment's CLI config lives — so the backend must already carry
this module. A worktree whose branch adds or changes those functions has to push them
first. Point the CLI at the local backend by URL and admin key (the key is
`adminKey` in the primary checkout's `.convex/local/default/config.json`); the
push rewrites `.env.local`'s `CONVEX_DEPLOYMENT` line, so restore it after:

```bash
bak=$(mktemp) && cp .env.local "$bak"
CONVEX_DEPLOYMENT= CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210 \
  CONVEX_SELF_HOSTED_ADMIN_KEY=<adminKey> bunx convex dev --once --typecheck disable
cp "$bak" .env.local
```

The backend is shared by every session on the machine, so that push replaces
the functions every other session runs against until the next push — do it
only for a branch whose Convex changes are additive.

The account functions refuse any address outside the lane
pattern, and the role grant, the teardown and the sweep refuse a non-local
deployment.

**What a red means.** Three different things, and the lane never confuses them:

- **FAIL** — a Floor reads above zero: a defect in the tree, named on the line
  with its reading (`broken floor: axeSerious 1`). There is no ceiling to
  raise; fix it, or declare the surface unwalked with an issue.
- **INFRA** — an **Infra Verdict** (issue #3644): the walk was cut short by
  the machine, not by the tree — a backend function past its execution limit,
  a server error, a navigation that never answered — recognised by its
  signature in the console and named on its verdict line by that signature
  (`INFRA … deployment`), with the machine load and the reason in the
  diagnostic block (`deployment, load 23.4 — …`). The lane retries
  the surface, waiting for the load to drop, before it stands; when it stands
  the surface is unproven, never failed, and never green — `land` refuses the
  receipt. The signatures are `deployment` (a Convex `Server Error` or
  `Function execution timed out` in the console: the backend failed, never
  `unsettled`), `deployment-down` (a deployment probe failed while the
  attempt ran — below), `navigation-timeout`, `step-timeout`, `unsettled` and
  `cell-deadline`
  (`scripts/ui-gate/infra-verdict.ts`); each cell gets three attempts, and
  before each retry the lane waits for the 1-minute load average to drop
  under the CPU count (`TOLARIA_UI_GATE_LOAD_THRESHOLD` overrides it) — one
  5s poll to see a trend, then only while the load is FALLING, and never past
  30s (issue #4687: it was 90s spent in full, twice per cell, on a load that
  never moved) — ending and re-dealing its own game first when the surface
  plays in one. A
  signature that still fails with the load under that threshold is the walk's
  own failure, and is reported as UNWALKED — except `cell-deadline` and
  `deployment-down`.
- **Deployment down mid-run** (issue #6081). The lane probes the deployment
  for the whole walk, not only at start: every 15s
  (`TOLARIA_UI_GATE_PROBE_MS`) it asks `/version` and round-trips the
  `users:currentUser` query, because an HTTP server can answer while the
  function runner is wedged. One failed probe is logged
  (`ui-gate: convex probe failed (1/2) — …`) and a success clears it; **two
  consecutive** failed probes abort the run: the lane prints the viewports
  still open, skips the account teardown (every `convex run` against a dead
  backend would hold the lane up to 180s per account; the next run's sweep
  collects them), and exits `3` (`DEPLOYMENT_DOWN_EXIT`) with no receipt —
  the code the health gate already reads as `infra`. A backend that dies
  mid-walk costs about two probe intervals, never 155 `unsettled` cells. A
  cell attempt that failed while a probe did stands as `INFRA —
deployment-down` at any load (`scripts/ui-gate/deployment-watch.ts`).
- **Deployment skew** (issues #6132, #6133). The deployment serves whatever
  `convex dev` pushed from the **primary checkout**, not the tree being
  walked. Before the first cell, and on every probe tick, the lane compares
  them (`scripts/lib/deployment-skew.ts`): the primary must be on the base
  branch, clean under `convex/`, and contain this tree's fork point (ahead on
  base is fine), or differ only in this tree's own `convex/` diff. A skew
  walks no cell — or abandons the walk mid-run — and exits `4`
  (`DEPLOYMENT_SKEW_EXIT`) with `✗ check:ui: deployment skew … — <reason>`
  naming both shas or the branch: INFRA, never `unsettled` / `UNWALKED`.
  `release` preflights the same skew before its browser step and records
  `infra` / `deployment-skew` (issue #6143). Fix: put the primary
  back on base (`git -C <primary> switch <base> && git -C <primary> merge
--ff-only origin/<base>`), wait for `convex dev` to push, rebase a branch
  that is behind, re-run.
- **Deadlines** (issue #4912). Every cell ATTEMPT — walk, settle, probe, axe,
  screenshot, assertions — runs under a wall-clock deadline (180s,
  `TOLARIA_UI_GATE_CELL_DEADLINE_MS`); past it the lane closes the page and
  the attempt fails as `cell-deadline`, retried like any signature and
  standing as INFRA at any load (the stall it names is an await in the lane
  that never settled, observed with the renderers idle). The run as a whole
  gets 60 min (`TOLARIA_UI_GATE_RUN_DEADLINE_MS`): past it the lane prints
  the finished viewports' cells and every viewport still open with the step
  it was on, tears down its accounts, and exits 2 with no receipt
  (`scripts/ui-gate/cell-deadline.ts`).
- **Live progress** (issue #6072). The cell lines stay buffered per viewport
  and print in matrix order at the end, but the walk is never silent. Each
  finished cell prints one `ui-gate: [i/total]` line (viewport, surface,
  outcome, time). Every 30s (`TOLARIA_UI_GATE_HEARTBEAT_MS`) a `ui-gate: ♥`
  line names the elapsed time, the cells done over the matrix, the surface
  each open viewport is on and for how long, and the load. A viewport on one
  activity past half the cell deadline carries `STALL?`. These are live
  diagnostics that `land` never reads (`scripts/ui-gate/heartbeat.ts`).
- **UNWALKED** — the lane could not measure the surface at all: the
  debug-scenario row is absent from this deployment, an active game blocks the
  route, a walk timed out. This also exits non-zero. Coverage is the thing
  being asserted; "we could not look" is a red, not a shrug. The one exception
  is a surface declared in `UNWALKED_SURFACES` (`scripts/ui-gate/floors.ts`),
  in code, with its reason and an open issue — it gets no line, is named with
  its issue on the coverage line, and is the entry that issue deletes.

**Settled Screen** (issue #3644). The state a Walked Surface must reach before
anything on it is measured: its own ready marker is up (the component says its
data has arrived), and for a short quiet window nothing animates, nothing is in
flight to the backend, and no measured box has moved. A screen that never
settles is an Infra Verdict (`unsettled`), not a reading; a reading taken
before settling is what a flap is. Concretely (`scripts/ui-gate/settle.ts`):
the marker is `[data-surface-ready]`, rendered by
`src/components/ui/surface-ready-marker.tsx` in each walked route's loaded
branch (`ui-gate-surface-ready.test.ts` reds on a route without it); the quiet
window is 300ms within a 30s bound; infinite animations (spinners, pulses) do
not count; and "in flight" is read off the Convex sync socket itself — every
`Mutation`/`Action` until its response, every query-set change until a
`Transition` reaches it — because the socket never goes idle, so
`networkidle` never fires. No fixed sleep is left in
`scripts/ui-gate/surfaces.ts`. Before walking, the lane proves the predicate in
its own Chromium against fixture pages (`settle-selfcheck.ts`); a predicate that
returns early is a fatal error. The diagnostic block prints the machine load at
the start and end of the run.

**Floors, not ceilings** (ADR 0132, issue #3648). The lane gates ten counts,
all at zero, on every walked surface and viewport, with no per-surface
exception — constants in `scripts/ui-gate/floors.ts`, so there is nothing to
record and no budget file:

- `cardsZero`, `cardsStranded`, `ctrlsZero`, `ctrlsStranded` — a collapsed or
  unreachable card tile or control (see [Reading the output](#reading-the-output));
- `cardsSquare` — a card showing page background in its corner (issue #2724);
- `cardsSoft` — a printed card face whose slot is wider, in device pixels,
  than its resolved rendition (issue #3553), OR whose pixels on screen are
  softer than that rendition allows (issue #6940: `raster.js` screenshots up to
  four faces per cell and compares their gradient energy against the same
  resource redrawn in a canvas, a Blur Index over `CARD_BLUR_MAX` counts); a
  face whose rendition the probe does not know (`cardsSoftUnknown`) counts too,
  because a face it cannot measure is one it cannot prove sharp;
- `axeSerious`, `axeCritical` — axe-core violations at those impacts;
- `hOverflow` — the page scrolls sideways;
- `rawSymbolTokens` — a rendered text node, or a `title` / `aria-label` /
  `aria-description` / `placeholder` / `alt`, still spelling a mappable `{…}`
  token (`{T}`, `{2}`, `{E}`: a row in `src/lib/symbol-names.ts`) instead of
  drawing the symbol or saying its name (issue #9834). Fix it by rendering the
  string through a ui primitive or `withSymbols` (`src/lib/oracle-text.tsx`),
  or, for an attribute, `symbolsToSpokenText`.

Four **Shape Readings** — `cardsOcc`, `ctrlsOcc`, `small`, `starved` —
describe the screen as designed (a fanned hand overlaps, a sheet covers the
board under `lg`, a scroll port is shorter than its list), so their value moves
with the position on the screen. They are printed in the diagnostic block of
every receipt and compared against nothing.

`small` (issue #2658) is also deliberately **pointer-blind**: the probe counts
every visible interactive control under 44px on its smaller dimension at EVERY
viewport, but `--control-h` is 32px under `pointer: fine` by design
(`src/index.css:942,946-948` — the comment cites WCAG 2.5.8, a touch-target
rule). A nonzero `small` on the desktop viewport (`1440x900x2`) usually just
reflects that intentional 32px control height, while the same count on a
`…x3,mobile,touch…` viewport is a real sub-target control.

**Named assertions carry the positive half** (ADR 0132 §3, issue #3649). The
Floors say what must never be true of a screen; they cannot say that the screen
still OFFERS anything. So every surface declares what it promises about itself,
by name, in `scripts/ui-gate/surfaces.ts`:

```ts
asserts: [
    {
        label: "mode tile: Solo game",
        locator: { selector: '[data-mode-tile="solo"]' },
        check: "reachable",
    },
    {
        label: "Loadout primary action",
        locator: { selector: "[data-lobby-primary]" },
        check: "visible",
    },
    { label: "Limited re-entry", locator: { role: "button", name: "Browse / Create Events" }, check: "reachable" },
],
```

Each promise is checked at EVERY viewport, on the Settled Screen, after the
probe and axe have measured it, and prints its own line in the verdict block
(`assert <surface> <viewport> PASS|FAIL <label>`), which `land` re-derives. The
three checks:

- **`reachable`** — Playwright's own actionability check without the click
  (`click({ trial: true })`: visible, stable, enabled, the element that answers
  a pointer at its own centre), and then the element's centre inside the
  viewport once Playwright has scrolled to it. The scroll is deliberate and is
  the same line the probe draws between `stranded` and `reachable`: a control
  below the fold of a scrolling page is reachable by a gesture; one that cannot
  be brought into the viewport at all is not.
- **`visible`** — rendered and visible, nothing about gestures. For a control
  whose measured state is deliberately disabled (the Loadout's plate on a lobby
  with no deck selected).
- **`contrast`** — axe's `color-contrast` rule over that element's subtree, so
  a CTA that goes low-contrast is named by the promise that covered it instead
  of being one more page-wide count.

**Adding one.** Put it on the surface in `surfaces.ts`; the label is the
receipt's own text, so keep it short and change it only when the promise
changes. The locator is **role+name or a `data-*` seam** — never bare CSS: the
lobby's old `main, [role=main]` is exactly the assertion that keeps passing
while the screen loses its content (`docs/findings/2726-ui-gate-lobby-walk-asserts-almost-nothing.md`).
A control with no readable name (an `input[type=password]` maps to no ARIA
role, a deck tile's visible text is a deck name) earns a declared attribute in
`src/`, beside `data-lobby-primary` and `data-deck-select`. The guard
(`scripts/__tests__/ui-gate-assertions.test.ts`, offline, in `check:pr`)
refuses a bare locator, a duplicate label and a surface that declares nothing —
a surface with no promises yet carries an `ASSERTION_DEBT` row with the issue
that gives it some (`scripts/ui-gate/assertions.ts`). The entry points a
surface's runbook names are its minimum.

**The one axe exemption is an attribute, not a number** (issue #2593).
`/admin/design-system` documents what a failing token looks like, so its
specimens carry `data-axe-exempt="<why>"` on the smallest element containing
them. The lane excludes those subtrees from axe and prints `exempt<n>` on the
surface's progress line of every run; `axe-exemption-scope.test.ts` fails when
the attribute appears outside `src/routes/design-system/`.

**What it is not.** It is not part of `check:all`: the full gate is offline by
contract, and booting a browser inside it would tax every
session that never touches the DOM. It is a standalone command a UI diff runs,
and its output is the receipt.

**Non-destructive by construction.** The lane resumes a pre-existing match
read-only and never concedes one it did not create, and it only loads a debug
scenario into a game it created itself. On a fresh per-run account the only
game that can exist is one this run dealt, so an active game making a board
surface UNWALKED now points at the run itself, never at another session.

## The coverage census — a new screen or dialog must enter the lane (issue #3420)

The lane walks a hand-written list of surfaces. Nothing connected that list to
the app's real UI inventory, so **adding a screen or a modal added no coverage
and reddened nothing**: the gate stayed green while the new element was
measured at no viewport. Observed on the resolve-time Cast/Decline prompt — it
gained a card image, `check:ui` was green, and the regression class the lane
exists to catch (a clipped or occluded element at a small viewport) was
unobservable by construction.

`scripts/lib/ui-census.ts` is the third input the surface list never had. It is
a pure source scan in the `raw-card-display-scan.ts` mould, so its guard
(`scripts/__tests__/ui-census.test.ts`) runs **offline inside `check:all`** —
no browser, no deployment, no network.

**Two censused kinds.** A `route` is a `src/routes/**/*.route.tsx` module: a
screen a user can stand on. An `overlay` is a component that paints a layer of
its own — `GameDialog`, a shadcn `DialogContent`/`SheetContent`, `ActionSheet`,
`BottomSheet`, `AnchoredPicker`, `CommandDialog`, or a literal `role="dialog"`.
Overlays are censused because their layout is a function of the VIEWPORT rather
than of the page that opened them.

**A recorded boundary, not a silence.** `Popover`, `Tooltip` and `ContextMenu`
are outside the census: they are anchored to a trigger and sized by their
content, so their risk class is hit-testing, which the Floors already measure
through the trigger on its own surface. Widen the census by adding the
primitive to `OVERLAY_PRIMITIVES` and paying the debt the scan then reports —
never by reading that list as exhaustive. (Popovers and context menus ARE in
the module's second half, the engagement guard, which asks every surface to
declare its form rather than be measured: `design-system-catalogue.md`.)

**Covered means MEASURED, never reachable in principle.** Four ways to be
covered, and the import closure of a walked route is not one of them: the game
route imports every board dialog, and taking that as coverage would report the
whole board censused while the lane photographs one screen.

| Status     | What it means                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------- |
| `walked`   | a WALKED surface names the file in `mounts` — it is on screen when the probe fires                |
| `specimen` | `/admin/design-system` mounts it live, measured at every viewport with no game                    |
| `exempt`   | reviewed: it paints no layout of its own. The reason must say WHY, never where                    |
| `debt`     | reviewed: it DOES owe a measurement and has none, recorded against the issue that owns closing it |

Anything else is `uncensused` and reds the guard.

**A surface declared in `UNWALKED_SURFACES` covers nothing.** An element whose
only home is an unwalked surface is uncovered and the census says so — declared
debt must not launder itself into coverage.

**"It lives on the board" is not an exemption**, it is a routing instruction:
that page already mounts a live modal specimen at every viewport without a
live game. A locational reason is refused mechanically (`exemptionFault`).

**Neither list may absorb a NEW element.** `DEBT` is frozen at the shape HEAD
honestly had when the census shipped (issue #4402 owns paying it down); it may
shrink, never grow. A stale row in either list — the element is covered now, or
the file is gone — reds, the same rule the retired budget file carried.

## The tool: chrome-devtools-mcp, not the Claude extension

Use the `mcp__plugin_chrome-devtools-mcp_chrome-devtools__*` tools. They speak
CDP to a Chrome instance the plugin manages — no extension, no side panel, no
site-approval step.

The Claude-in-Chrome extension (`mcp__claude-in-chrome__*`) is the other
option and it **does not work in Arc**: Arc does not implement
`chrome.sidePanel`, the panel never opens, so the per-site approval it needs
can never be granted, and every call ends in `tabs_context_mcp … did not
respond in time` with `Your approved sites: none`. Do not spend turns
diagnosing that — go straight to CDP.

Core calls:

```
list_pages                       # what is open
navigate_page {type,url}         # url | back | forward | reload
take_snapshot                    # a11y tree with uids — prefer over screenshots
click {uid}                      # includeSnapshot:true to get the next tree free
fill {uid,value}
evaluate_script {function}       # measurement lives here
emulate {viewport}               # device emulation, see below
take_screenshot                  # evidence, not diagnosis
list_console_messages {types}    # ["error"] after every state change
```

`take_snapshot` costs a fraction of a screenshot and gives clickable uids;
screenshots are for the PR receipt and for the cases where the question is
genuinely visual (overlap, colour, cropping).

## The viewport matrix

Emulate, do not resize the window — `emulate` sets DPR, touch and the mobile
flag, which is what triggers the responsive branches.

```
emulate { viewport: "1440x900x2" }                         # desktop
emulate { viewport: "390x844x3,mobile,touch" }             # phone portrait
emulate { viewport: "844x390x3,mobile,touch,landscape" }   # phone landscape
emulate { viewport: "820x1180x2,mobile,touch" }            # tablet portrait
emulate { viewport: "1180x820x2,mobile,touch,landscape" }  # tablet landscape
```

Five viewports since ADR 0101 (the tablet pair was where the deck builders hid
their worst clipping). A change to a shared layout primitive (Panel, a zone
surface, a scroll container) owes all five. A change scoped to a desktop-only
affordance owes desktop plus one phone pass to prove it did not leak.

Emulation persists across navigations in the same page, so set it once and
walk the runbook.

## The probe

Eyeballing a screenshot is how the deck-builder bug shipped: the strip of
cards was visible, cut off at the bottom, and read as "cards are there".
Measure instead.

**The probe lives in one file: [`scripts/ui-gate/probe.js`](../../scripts/ui-gate/probe.js).**
`bun run check:ui` injects that file; a human pastes the arrow function it
assigns (everything after the `=`) into `evaluate_script`. This page used to
embed a copy of its own and the two had already drifted — the manual copy had
lost the touch-target, tiny-text and chrome-height measurements. One source,
so the gate and the hand check can never disagree about what "measured" means.

### Reading the output

- **`zero`** — the element collapsed: a flex child with no basis, an image
  with no intrinsic size. Always a defect.
- **`occ`** — laid out, inside the viewport, and something else is painted
  over its centre. Almost always a defect; the exception is deliberate overlap
  (the hand fan on the board reports a few).
- **`stranded`** — outside the viewport with no scrollable ancestor: the user
  cannot reach it by any gesture. Always a defect.
- **`reachable`** — outside the viewport but inside something that scrolls.
  **Not** a defect; this is what a long list looks like.
- **`starved`** — a scroll container shorter than the tallest thing inside it.
  This is the metric that catches the deck-builder class: the cards were not
  occluded and not collapsed, they were in a 66px window. Read it with
  judgement — a 300px container holding a 1200px column is a normal scrolling
  list; a 66px container holding 101px card tiles is broken, because scrolling
  cannot recover height the tile needs all at once.
- **`small`** — a visible, in-band `button,a[href],input,select,[role=button],
[role=tab],[role=option]` whose smaller dimension is under 44px. A Shape
  Reading, and **pointer-blind** (see above): read a desktop-viewport count against the
  32px `pointer: fine` control height before calling it debt, and treat every
  touch-viewport count as real.

**The `reachable` / `occ` distinction is why this probe looks the way it
does.** The first version clamped every element's centre point into the
viewport before hit-testing, so anything below the fold hit whatever happened
to be at the clamp point and counted as occluded — it reported 90 of 95 on a
screen whose real count was 25, and it reported 13 of 13 on a lobby that is
fine. If you write your own variant, never hit-test a point the element does
not actually occupy.

What the probe still does not see: whether the layout is _good_. For that,
look at the screenshot. Colour and contrast are now covered by axe, which the
lane runs alongside the probe (`axeSerious` / `axeCritical` are Floors).

## What goes in the PR

The `check:ui` receipt — paste it **byte-exact**, from the banner to the end.
It has two blocks (ADR 0132 §6):

- the **verdict block** — the `RECEIPT`/`SCOPED`/`DIAGNOSTIC` banner, one line
  per surface × viewport saying `PASS|FAIL|INFRA|UNWALKED` (with any broken
  Floor and its reading), then one `assert` line per Named Assertion per
  viewport, and the coverage line. It is a function of the tree and the scope,
  so two runs of one tree print it byte-identical;
- then a fixed separator and the **diagnostic block** — every cell's Shape
  Readings, the infra signatures with their load and reason, the machine load,
  console errors, screenshots and wall time.

This is not a style preference — `land:ready` re-derives the verdict block
from the PR's own diff (the all-`PASS` block of that scope, rendered by the
real evaluator) and refuses to merge a `skin`-lane PR whose paste differs from
it or carries any line that is not `PASS`
(`scripts/ui-gate/verify-receipt.ts`, issues #2760 and #3648; check it yourself
first with `bun run verify:ui-receipt <PR#>`). A line whose padding was
reflowed to single spaces, a missing cell, a reordered line or a missing
banner/coverage line all fail. It never reads the diagnostic block, so a
receipt whose readings or wall time differ from a re-run lands the same:

```
RECEIPT — full lane run, 23 surface(s) in scope (21 measured, 2 declared unwalked)
PASS     auth-sign-in         1440x900x2   every floor at zero
PASS     auth-sign-in         390x844x3    every floor at zero
…
PASS     settings             1180x820x2   every floor at zero
assert   auth-sign-in         1440x900x2   PASS email field
assert   auth-sign-in         1440x900x2   PASS Sign In submit
…
assert   lobby                1180x820x2   PASS profile menu entry
coverage: 21/23 surfaces measured, 2 declared unwalked: game-card-preview (issue #3506), game-stress (issue #3506)
─── diagnostic — shape readings, load, infra, wall time; never read by land ───
shape    auth-sign-in         1440x900x2   cardsOcc 0 ctrlsOcc 0 small 2 starved 0
…
machine load: start 3.2, end 4.1 (1-minute average, 12 cpus, retry threshold 12)
shell return band: absent on every walk — no controls excluded
console errors: none
failure shots: none
wall time: 412s
```

### The digest form — when the block does not fit a PR body (issue #4419)

The verdict block is a line per surface × viewport plus a line per Named
Assertion × viewport, so it grows with the **surface table**, not with the
change under review. At 52 surfaces it is 74,850 characters and GitHub refuses
a pull-request body over **65,536** (`GraphQL: Body is too long`), while
`verify-receipt` reads the receipt from `gh pr view --json body` and nowhere
else. So `check:ui` prints the block's DIGEST beside it, and that is what goes
in the PR body once the block no longer fits:

```
─── receipt digest — paste THESE three lines when the block above does not fit a PR body ───
RECEIPT — full lane run, 52 surface(s) in scope (50 measured, 2 declared unwalked)
verdict-sha256: 8b1f…4d02  (1141 lines)
coverage: 50/52 surfaces measured, 2 declared unwalked: game-card-preview (issue #3506), game-stress (issue #3506)
```

**The claim is the same one.** `land` never trusted the pasted rows: it
re-derives the block by running the real evaluator over a clean walk of every
in-scope cell, renders it through the real renderer, and diffs the paste
against it — and the only block that lands is the all-`PASS` one of that
scope. The digest is a SHA-256 over exactly those lines, so a run that broke a
Floor, missed a cell or lost an assertion renders different lines and hashes
differently. The banner and the coverage line stay in plain text because they
are what a reader needs without tooling.

Either form lands, and `bun run verify:ui-receipt <PR#>` checks both. What is
refused is a HALF one: a digest line with verdict rows beside it is a parse
error, never a block verified on the half it could read.

A run the diff scoped prints `SCOPED` instead, naming the base and every surface
walked:

```
SCOPED — diff base origin/staging, 1 surface(s) in scope: deck-detail (1 measured, 0 declared unwalked)
```

`land` re-derives the scope from the PR's own diff with the same function and
re-renders that banner from it: a `SCOPED` receipt missing a surface the diff
reaches, listing one it does not, taken against another base, or pasted on a
diff that forces the full run is refused. Take it on the final diff — a commit
that widens the scope after the run makes the receipt stale. A full `RECEIPT`
satisfies any diff. A `DIAGNOSTIC` (a hand-picked `--surface=` subset) is for
your own fast local iteration, never the PR body.

For a surface the lane does not walk, the hand-driven equivalent — same five
viewports, same probe:

```
Deck-builder zones, verified in Chrome (CDP):
- 1440x900   → cards n95 zero0 occ0 stranded0, starved0
- 390x844    → cards n95 zero0 occ0 stranded0, starved0
- 844x390    → cards n95 zero0 occ0 stranded0, starved0
- 820x1180   → cards n95 zero0 occ0 stranded0, starved0
- 1180x820   → cards n95 zero0 occ0 stranded0, starved0
console errors: none
```

A change with no browser receipt and no "cannot reach the DOM" note is not
done. Saying "the dom tests pass" is not a receipt — see the measurement at
the top of this page for what that is worth.

## Console errors

`list_console_messages {types:["error"]}` after every state-changing step.
React key warnings and Convex validator errors both surface here and both
predict a broken screen for the next person.

## Undecided / full scope (issue #6144)

A diff that only registers a new static route is not global (issue #8409): `src/router.tsx` and `src/lib/shellChrome.ts` stay out of the scope when removing the new route blocks or `browse` rows gives back the base source byte for byte (`scripts/lib/ui-route-registration-edits.ts`). The new route module is placed by its own closure, and forces `full` if no surface declares it. A router diff that only adds, edits or removes staff-only routes — nested under the admin layout and rendering a staff-only page module (`isStaffOnlyRouteEntry`, `scripts/lib/ui-staff-routes.ts`), so never the walked design-system page — is not global either: removing every staff-only route block and its route-tree lines from both sides must give equal sources. Its `browse` row in `shellChrome.ts` may carry a `$param` when its pattern is exactly a staff-only route's path in the new router and it overlaps no row already in the table (`staffOnlyRoutePatterns`). Any other edit to either file is still `full`.

The scoper has three outcomes: `scoped`, `full` (a CERTAIN global input: stylesheet — unless every changed line sits in a class-only rule, `@keyframes` such a rule names, a comment, or adds a NEW one-line `--color-NAME` token inside `@theme` that no other sheet line reads, which selects the surfaces whose closure holds a module writing those classes or a `*-NAME` utility (`scripts/lib/ui-stylesheet-scope.ts`, issues #9295, #9874) — shell, build config, the lane's tooling) and `undecided` (DOUBT: a path in no closure no rule places, a gate-only path no registry reads, a scope or registry diff that could not be computed/read). `check:ui` on `full`/`undecided` prints the unplaced paths or the impact (surfaces × viewports = cells, ~minutes), starts no browser, exits **5**. Attended: ask the owner once — "reaches no UI" or "reaches these surfaces" → encode it in `scripts/lib/ui-scope.ts` in this PR (a not-UI-reachable rule, or the path added to those surfaces' placement) and re-run; "walk everything" → `--all`, encodes nothing; a subset → `--surface=` (DIAGNOSTIC). AFK (`TOLARIA_LOOP_DRAIN` / `GITHUB_ACTIONS`): no walk, no question, the PR body line `check:ui: scope undecided, not walked (<reasons>)`. `land` and the PR check accept it only when the scope they re-derive is not `scoped`.
