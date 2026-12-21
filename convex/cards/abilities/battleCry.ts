// Battle cry (CR 702.91).
//
// CR 702.91a — "Battle cry is a triggered ability. 'Battle cry' means 'Whenever
//              this creature attacks, each other attacking creature gets +1/+0
//              until end of turn.'"
// CR 702.91b — "If a creature has multiple instances of battle cry, each
//              triggers separately."
//
// Battle cry reaches a permanent printed or through a grant (Reckless
// Pyrosurfer's "gains battle cry until end of turn"), so the trigger comes from
// the live keyword multiset (`liveKeywordTriggers.ts`), never from the
// definition: each occurrence is one instance, which is CR 702.91b.

import type { TriggeredAbility } from "../types";
import { attacksTrigger } from "./triggers/attacksTrigger";

export const BATTLE_CRY_KEYWORD = "battle cry";
export const BATTLE_CRY_TRIGGER_ID = "battle-cry";

/** CR 702.91a. The member set is a fresh battlefield scan taken when the
 *  trigger RESOLVES, frozen there (CR 608.2h, CR 611.2c): a creature put onto
 *  the battlefield attacking while the trigger waits on the stack is pumped,
 *  one that enters attacking afterwards is not. `controller: "controller"`
 *  makes the scan fail closed on an enemy creature with a stale `isAttacking`;
 *  `excludeSource` is the "each OTHER", so two battle-cry attackers each pump
 *  the other and neither itself. */
export const BATTLE_CRY_TRIGGER: TriggeredAbility = attacksTrigger({
    id: BATTLE_CRY_TRIGGER_ID,
    oracleText:
        "Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn.",
    scope: "self",
    effects: [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                controller: "controller",
                filter: { type: "Creature", isAttacking: true },
                excludeSource: true,
            },
            effects: [
                {
                    op: "pump",
                    target: { ref: "$each" },
                    power: 1,
                    toughness: 0,
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
});
