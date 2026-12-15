// rampageTrigger — CR 702.23 Rampage N.
//
// "Rampage N means 'Whenever this creature becomes blocked, it gets +N/+N
// until end of turn for each creature blocking it beyond the first.'"
// (CR 702.23a). The bonus is computed as the ability resolves (CR 702.23b):
// it counts the creatures blocking the source AT RESOLUTION, so a blocker
// removed after blocks are declared but before this resolves lowers the
// bonus. Rampage abilities of the same creature are cumulative (CR 702.23c).
//
// Modeled as a keyword→Trigger Descriptor builder (ADR 0002, ADR 0182): the
// card carries the parametric keyword `"rampage N"` in `staticAbilities[]`
// (board-visible reminder data) and a matching `rampageTriggerDescriptor(N)`
// in `triggerDescriptors[]`, so no per-card trigger code is written.
//
// Firing once per "becomes blocked": the `becomes-blocked` head listens to
// ATTACKER_BLOCKED, one event per blocked attacker, never one per
// attacker-blocker pair.

import type {
    SpellContext,
    TriggerStateView,
    TriggeredAbility,
} from "../../types";
import {
    resolveCompiledTrigger,
    type HeadedTriggerDescriptor,
} from "../../compiledTriggers";

/** First blocker (by assignment-iteration order) of `attackerId` in the live
 *  block graph, or undefined if the attacker has no recorded blocker. A
 *  trigger read off the per-pair BLOCKERS_CONFIRMED lets through only the
 *  pair whose `blockerId` equals this, so a multi-blocked attacker fires it
 *  just once (Sparring Golem, INV — "gets +1/+1 for each creature blocking
 *  it", the non-"beyond the first" sibling of Rampage's math). */
export function firstBlockerOf(
    state: TriggerStateView | undefined,
    attackerId: string
): string | undefined {
    const assignments = state?.combat?.blockerAssignments;
    if (!assignments) return undefined;
    const entries2 = Object.entries(assignments);
    for (let i = 0; i < entries2.length; i++) {
        const [blockerId, attackerIds] = entries2[i];
        if (attackerIds.includes(attackerId)) return blockerId;
    }
    return undefined;
}

/** The Rampage N trigger (CR 702.23) as a Trigger Descriptor (ADR 0182
 *  §1), for a value of `n` — what a card file lists in `triggerDescriptors`.
 *  "Whenever this creature becomes blocked" is the `becomes-blocked` head
 *  (CR 509.3c): one `ATTACKER_BLOCKED` per blocked attacker, so the ability
 *  fires once however many creatures block it. */
export function rampageTriggerDescriptor(n: number): HeadedTriggerDescriptor {
    return {
        id: `rampage-${n}`,
        oracleText: `Rampage ${n} (Whenever this creature becomes blocked, it gets +${n}/+${n} until end of turn for each creature blocking it beyond the first.)`,
        head: { kind: "becomes-blocked" },
        resolve: (ctx: SpellContext) => {
            const attackerId = ctx.sourceInstanceId;
            // CR 702.23b — count blockers AT RESOLUTION. `getBlockersByAttacker`
            // reads the (band-expanded) block graph, but `blockerAssignments`
            // is NOT pruned when a blocker leaves the battlefield, so filter to
            // blockers still on the battlefield: a blocker destroyed before this
            // resolves no longer counts.
            const live = new Set<string>();
            const pidList = ctx.allPlayerIds;
            for (let i = 0; i < pidList.length; i++) {
                const idList = ctx.getBattlefieldIds(pidList[i]);
                for (let j = 0; j < idList.length; j++) live.add(idList[j]);
            }
            const blockers = (
                ctx.getBlockersByAttacker()[attackerId] ?? []
            ).filter((id) => live.has(id));
            const beyondFirst = Math.max(0, blockers.length - 1);
            if (beyondFirst === 0) return; // blocked by one (or none): no bonus
            const bonus = n * beyondFirst;
            // +bonus/+bonus until end of turn (CR 702.23a, 514.2 cleanup expiry).
            ctx.addTemporaryPTBuff(
                { type: "permanent", id: attackerId },
                bonus,
                bonus,
                { phase: "end-of-turn" }
            );
        },
    };
}

/** The same trigger, expanded, for a grant template (`triggeredGrantTemplates`)
 *  or a card that still authors raw `triggeredAbilities` (ADR 0182 — the
 *  per-set migration retires it). */
export function rampageTrigger(n: number): TriggeredAbility {
    return resolveCompiledTrigger(rampageTriggerDescriptor(n));
}
