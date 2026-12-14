// The `label` values that address the `check:ui` Limited/Draft fixtures
// (issue #2822). Seeded by `convex/limitedFixtures.ts`; navigated to by the
// lane's walks in `scripts/ui-gate/surfaces.ts`. One definition, so renaming
// a label cannot leave the lane addressing a row that no longer exists.
//
// DELIBERATELY ITS OWN MODULE, and deliberately dependency-free — the same
// reason `./scorerVersion.ts` is: it has a consumer on the other side of the
// `convex/` boundary. `limitedFixtures.ts` is a REGISTERED CONVEX FUNCTION
// MODULE (`internalMutation`, `./_generated/server`), and `convex/_generated`
// is gitignored, so importing these three strings from there drags the whole
// generated API into every `scripts/` process that touches the lane. The
// chain that made this concrete: `scripts/lib/pr-refusals.ts` → the retired
// receipt parser → `surfaces.ts`. With the constants living in the
// function module, a fresh worktree that had not yet run
// `bun run worktree:init` could not check a PR AT ALL — `Cannot find module './_generated/server'` — for
// any PR, UI-touching or not. Missing/stale `_generated` is a recurring
// merge-train failure mode (CLAUDE.md, "Fresh worktrees need
// `bun run worktree:init`"); the merge command must not be one of its
// victims.
//
// SO: nothing may be added to this file that imports anything, and every
// consumer — the seeding mutation included — imports from HERE rather than
// from the function module.

/** Every fixture label starts with this. */
export const UI_GATE_LABEL_PREFIX = "ui-gate/";

/** One RUN's fixture labels all start with this (issue #3626). The lane's list
 *  walks navigate to `/limited?label=ui-gate/<runId>/`, which the page filters
 *  by PREFIX — so the two list surfaces measure exactly their own run's rows,
 *  and a concurrent run's seeding can neither drop nor add to them. The run id
 *  is not validated here (this module imports nothing); the seeder validates
 *  it before writing a row. */
export function uiGateRunLabelPrefix(runId: string): string {
    return `${UI_GATE_LABEL_PREFIX}${runId}/`;
}

/** Seating still open, viewer at seat 0, no pools. The one event state whose
 *  detail page neither redirects into the Draft Room
 *  (`useDraftRoomRedirect` needs a pending pick) nor auto-opens the deck
 *  builder (`useAutoOpenLimitedBuilder` needs a final pool) — which is what
 *  makes `limited-antechamber` land on the antechamber every single time
 *  instead of once per tab. */
export function uiGateOpenLabel(runId: string): string {
    return `${uiGateRunLabelPrefix(runId)}open`;
}

/** Mid-draft: viewer at seat 0 with a live pack AND a non-empty pool, so one
 *  fixture serves `draft-pick`, `draft-pool-stop`, `draft-pool-peek` and
 *  (via `/limited/<id>/build`, which needs only a dealt pool) `limited-build`. */
export function uiGateDraftLabel(runId: string): string {
    return `${uiGateRunLabelPrefix(runId)}draft`;
}

/** The end of a mocked draft: the viewer at seat 0 holds the LAST pack of the
 *  LAST round — one card — over a full-size pool. Picking it completes the
 *  draft, which is the state that carries the Draft Room's final-pick framing
 *  and routes the seat on to the deck builder. */
export function uiGateFinalPickLabel(runId: string): string {
    return `${uiGateRunLabelPrefix(runId)}final-pick`;
}
