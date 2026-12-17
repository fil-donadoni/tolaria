// The Capability rows ADMITTED into the Generated Vector (ADR 0192, Decision
// 6): per goal and per side, a row enters only after the owner has
// judged a Capability Sample of it. Only an admitted row emits columns
// (`generatedVector/columns.ts`, the `cap` family); every other row is still
// derived (`derive.ts`) and listed in the generated file, and counted nowhere.
//
// Data, changed only by the slice that records a passed sample. A test admits
// the rows it reads itself (`withAdmittedCapabilities`), so it never depends
// on this list.
//
// First wave (issue #12725): the Lands cluster, all four sides passed the
// owner's third reading (`docs/research/capability-samples-lands.md`).
// Second wave (issue #12726): `discard`, both sides, and the `in-graveyard`
// payoff for any card and for creature cards passed the owner's readings of
// 2026-12-17 (`docs/research/capability-samples-graveyard.md`). The
// `in-graveyard` and `cheat` enablers missed (issues #13235, #13236); the
// `cheat` payoff, measured and not sampled, waits for its enabler by the
// owner's ruling.

import type { CapabilityRelation } from "./types";

/** One side of one goal (ADR 0192 Amendment I: a family, or
 *  `<family>.<variant>`), admitted. */
export interface AdmittedCapabilityRow {
    readonly goal: string;
    readonly relation: CapabilityRelation;
}

export const ADMITTED_CAPABILITY_ROWS: readonly AdmittedCapabilityRow[] = [
    { goal: "land-enters", relation: "enabler" },
    { goal: "land-enters", relation: "payoff" },
    { goal: "in-graveyard.land", relation: "enabler" },
    { goal: "in-graveyard.land", relation: "payoff" },
    { goal: "in-graveyard.any", relation: "payoff" },
    { goal: "in-graveyard.creature", relation: "payoff" },
    { goal: "discard", relation: "enabler" },
    { goal: "discard", relation: "payoff" },
];
