// The Capability rows ADMITTED into the Generated Vector (ADR 0192, Decision
// 6): per goal and per side, a row enters only after the owner has
// judged a Capability Sample of it. Only an admitted row emits columns
// (`generatedVector/columns.ts`, the `cap` family); every other row is still
// derived (`derive.ts`) and listed in the generated file, and counted nowhere.
//
// Data, changed only by the slice that records a passed sample. It ships
// EMPTY: no row has been judged yet, so no stored vector moves. A test admits
// the rows it reads itself (`withAdmittedCapabilities`).

import type { CapabilityRelation } from "./types";

/** One side of one goal (ADR 0192 Amendment I: a family, or
 *  `<family>.<variant>`), admitted. */
export interface AdmittedCapabilityRow {
    readonly goal: string;
    readonly relation: CapabilityRelation;
}

export const ADMITTED_CAPABILITY_ROWS: readonly AdmittedCapabilityRow[] = [];
