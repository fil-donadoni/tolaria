// The one gate for an activated ability printed in a text-box section whose
// abilities a permanent has only in some state: a station striation at N+
// charge counters (CR 722.2a) and a Case's "Solved" section (CR 702.169d).
// Read wherever `exhaustGateOpen` is (`activationPreconditionViolation`, the
// mana-tap sites, the client listing), so the server, the Bot and the
// affordance cannot disagree. A Class section has its own authority,
// `classLevelActivationViolation`, because a bar also refuses an activation at
// the wrong level.

import type { ActivatedAbility, PermanentView } from "../types";
import { solvedGateOpen } from "./caseSections";
import { stationChargeGateOpen } from "./station";

export function sectionAbilityGateOpen(
    ability: Pick<
        ActivatedAbility,
        "functionsAtStationCharge" | "functionsWhileSolved"
    >,
    source: Pick<PermanentView, "counters" | "solved">
): boolean {
    return (
        stationChargeGateOpen(ability, source) &&
        solvedGateOpen(ability, source)
    );
}
