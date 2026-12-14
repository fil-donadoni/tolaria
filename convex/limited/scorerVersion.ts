// Bot Drafter scorer version (issue #1613, ADR 0074 "Draft Lab: replay
// mode"). A plain integer, bumped by hand whenever the Pick Heuristic's
// scoring model changes in a way that could move picks (a new term, a
// reweight, ADR 0073's rescale, a Capability/Archetype addition — PRD #1607).
// Stamped onto a `limitedEvents` row once, at `startLimitedEvent`, so a
// completed event carries the version that ACTUALLY drafted it — never
// recomputed after the fact, since the whole point is to compare it against
// whatever `SCORER_VERSION` is today.
//
// Deliberately its OWN module rather than living in `botDrafter.ts`: this
// constant is metadata ABOUT the scorer (when did picking behaviour last
// change), not part of the scoring model itself, so it can be bumped by
// whoever changes `botDrafter.ts`/`cardProfiles.ts`/the Capability registry
// (`convex/cards/capabilityRegistry.ts`) without editing those files' own
// diffs — and the Draft Lab replay surface
// (`src/lib/limited/draftReplayEngine.ts`) imports it too, to show "drafted
// under vN, current is vM" beside the historical-vs-recomputed diff.
// v2 (issue #8890, ADR 0167): Card Capabilities are scope-free, so a
// cube-profiled card drafted in a set now earns Capability terms it had none
// of; each synergy term reads its own layer's review flag.
// v3: the `land-enters` Capability — fetch lands and extra
// land plays now pair with landfall payoffs.
// v4: the `sacrifice-fodder` Capability — token makers now
// pair with sacrifice outlets and sacrifice costs.
// v5: a mana source that sacrifices itself for mana counts as
// half a source in Castability, Fixing Value and the third-colour gate.
// v6: the `big-artifact` Capability — Tinker and Goblin Welder now
// pair with the expensive artifacts they cheat onto the battlefield.
// v7: the `lands-in-graveyard` Capability — fetch lands and
// sacrifice-a-land costs now pair with Knight of the Reliquary,
// Wrenn and Six and the other land-graveyard payoffs.
export const SCORER_VERSION = 7;
