// Modular N (CR 702.43) — a static AND a triggered ability, both expanded from
// the one `staticAbilities` string `"modular N"` at the `getDefinition` seam
// (ADR 0054), the annihilator / mobilize shape. A card declares only the
// string, so the keyword can never be printed with nothing enforcing it, and
// neither half can ship without the other.
//
// 702.43a "Modular represents both a static ability and a triggered ability.
//         'Modular N' means 'This permanent enters with N +1/+1 counters on it'
//         and 'When this permanent is put into a graveyard from the
//         battlefield, you may put a +1/+1 counter on target artifact creature
//         for each +1/+1 counter on this permanent.'"
// 702.43b "If a creature has multiple instances of modular, each one works
//         separately."
//
// THE STATIC HALF is a CR 614.1c "enters with" replacement, so it becomes an
// `entersWith.counters` entry: every entry path already applies those through
// `applyEntersWithCounters`, which gates them on a loss of abilities (CR
// 613.1f — a modular creature entering under Humility gets no counter) and
// runs them through the counter-placement replacements (Hardened Scales, CR
// 614.1a). A copy enters with them too (CR 707.2: the copied definition).
//
// THE TRIGGERED HALF is a self `leftTrigger` to the graveyard — "this
// permanent", so a modular permanent that has stopped being a creature still
// triggers. Its count is the counters the permanent had as it left (CR
// 603.10a looks back in time; the counters themselves ceased to exist, CR
// 122.2), read through the `counters` value on `$source`, which answers from
// the departure snapshot. Its target is chosen as it goes on the stack (CR
// 603.3d); with no artifact creature to target it is removed from the stack.
//
// CR 702.43b is why every matching string expands: two instances are two
// entry clauses that SUM and two triggers that each put the FULL count — the
// count reads the permanent, not the instance. The two triggers share one id,
// so `triggerOrderKey` auto-orders them (ADR 0003: identical abilities).
//
// Definition-level, both halves: a STATIC grant of modular ("…have modular
// 1") would owe the entry clause to a permanent entering under it (CR
// 614.12), which no per-instance multiset can say — `isDefinitionLevelKeyword`
// keeps such a grant quarantined rather than half-shipped.

import type { ExpandedCardDefinition, TriggeredAbility } from "../types";
import { expandKeywordTrigger } from "../compiledTriggers";

/** The parametrised keyword string, e.g. `"modular 1"` (N is printed as a
 *  numeral). "Modular—Sunburst" (CR 702.44c) is a different string and does
 *  not match. */
const MODULAR_PATTERN = /^modular (\d+)$/i;

/** The id of the injected trigger — one for every instance and every N, since
 *  the triggered half does not read N. */
export const MODULAR_TRIGGER_ID = "modular";

/** The one binding the "you may" answer is stored under. */
const MODULAR_CHOICE_BINDING = "$modular";

/** The departed permanent's +1/+1 counters, as it last existed (CR 603.10a). */
const COUNTERS_ON_SOURCE = {
    counters: { of: { ref: "$source" as const }, type: "+1/+1" },
};

/** CR 702.43a — the triggered half. Declining does nothing, and so does
 *  accepting with no counter to move: with none, nobody is asked. */
export const MODULAR_TRIGGER: TriggeredAbility = {
    ...expandKeywordTrigger({
        id: MODULAR_TRIGGER_ID,
        oracleText:
            "Modular (When this permanent is put into a graveyard from the battlefield, you may put a +1/+1 counter on target artifact creature for each +1/+1 counter on this permanent.)",
        head: { kind: "left", scope: "self", toZone: ["graveyard"] },
        // CR 205.2b — "artifact creature": both types, which `type` alone
        // (a union) cannot say.
        targetRequirement: {
            type: "Creature",
            count: 1,
            requireTypes: "Artifact",
        },
        effects: [
            {
                op: "if",
                // "for each +1/+1 counter": with zero counters either answer
                // puts nothing, so the "may" is not asked. `ge 1` because a
                // literal 0 is not an EffectValue.
                predicate: { left: COUNTERS_ON_SOURCE, op: "ge", right: 1 },
                then: [
                    {
                        op: "mayPay",
                        player: "controller",
                        prompt: "Put a +1/+1 counter on the target artifact creature for each +1/+1 counter this permanent had?",
                        bind: MODULAR_CHOICE_BINDING,
                    },
                    {
                        op: "if",
                        predicate: { binding: MODULAR_CHOICE_BINDING },
                        then: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { target: 0 },
                                count: COUNTERS_ON_SOURCE,
                            },
                        ],
                    },
                ],
            },
        ],
    }),
    // CR 702.1d — a triggered keyword ability, named as its registry binding
    // spells it, so a "with modular" filter sees it.
    keyword: "modular",
};

/** Every declared `modular N` in `staticAbilities`, in order — one entry per
 *  matching string, literal duplicates included (CR 702.43b). */
export function parseModular(
    staticAbilities: ReadonlyArray<string> | undefined
): number[] {
    if (!staticAbilities) return [];
    const out: number[] = [];
    for (let i = 0; i < staticAbilities.length; i++) {
        const m = MODULAR_PATTERN.exec(staticAbilities[i].trim());
        if (!m) continue;
        const n = Number.parseInt(m[1], 10);
        if (Number.isFinite(n) && n > 0) out.push(n);
    }
    return out;
}

/** ADR 0054 keyword expansion — per instance of `modular N`, one `N` +1/+1
 *  entry counter clause and one CR 702.43a trigger. Returns the input
 *  unchanged without the keyword; never mutates it; idempotent. */
export function expandModular(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    const instances = parseModular(def.staticAbilities);
    if (instances.length === 0) return def;
    const existing = def.triggeredAbilities ?? [];
    if (existing.some((t) => t.id === MODULAR_TRIGGER_ID)) return def;
    return {
        ...def,
        entersWith: {
            ...def.entersWith,
            counters: (def.entersWith?.counters ?? []).concat(
                instances.map((n) => ({ type: "+1/+1", count: n }))
            ),
        },
        triggeredAbilities: existing.concat(
            instances.map(() => MODULAR_TRIGGER)
        ),
    };
}
