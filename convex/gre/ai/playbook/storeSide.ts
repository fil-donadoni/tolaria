// The player Verdicts on the Playbook side (`split.ts`): what the export
// writes, and the only ones a constant of the search may be set on before the
// exam is read (issue #14280). Beside the split rather than in it: reading the
// held-out side loads the engine, and the split is pure.

import { heldOutVerdicts } from "../verdicts/heldOutAgreement";
import type { Verdict } from "../verdicts/types";
import { playbookSidesOf } from "./split";

/** The Verdict Store's Verdicts of `verdicts` on the Playbook side. `verdicts`
 *  is the WHOLE corpus, so a Minimal Pair stays one unit; the registry's are
 *  left out. */
export function playbookSideStoreVerdicts(
    verdicts: readonly Verdict[],
    testPositions: ReadonlySet<string>
): Verdict[] {
    const examIds = new Set(
        heldOutVerdicts(verdicts, testPositions).map((v) => v.id)
    );
    const store = verdicts.filter((v) => v.source === "store");
    const sides = playbookSidesOf(store, examIds);
    return store.filter((v) => sides.get(v.id) === "playbook");
}
