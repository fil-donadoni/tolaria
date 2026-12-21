// The probe a Capability rule asks a hand-written static effect with: its
// `applies` closure, run off the board against a creature an opponent
// controls. A closure no compiled filter reads back says what it reaches only
// when run (ADR 0192): `removal` and `mass-removal` read a static -N/-N
// (CR 613.4c) or an ability granted to every creature (CR 613.1f) with it.

import type {
    ExpandedCardDefinition,
    PermanentView,
} from "../../../../cards/types";
import { STATIC_EFFECT_CTX } from "../../../layers";
import { fields } from "./reads";

const PROBE_CONTROLLER = "capability-probe-controller";
const PROBE_OPPONENT = "capability-probe-opponent";
/** The type the probe's source names as chosen, and its victim has. */
const PROBE_CHOSEN_SUBTYPE = "Human";
/** A colourless cost, then one of each colour (CR 202.2). */
const PROBE_COSTS: readonly Record<string, number>[] = [
    { X: 1 },
    { W: 1 },
    { U: 1 },
    { B: 1 },
    { R: 1 },
    { G: 1 },
];

/** The card as a permanent of the probe's controller, which chose a type. */
function probeSource(def: ExpandedCardDefinition): PermanentView {
    return {
        id: "capability-probe-source",
        controllerId: PROBE_CONTROLLER,
        ownerId: PROBE_CONTROLLER,
        types: [...def.types],
        subtypes: [...(def.subtypes ?? [])],
        chosenSubtypes: [PROBE_CHOSEN_SUBTYPE],
        power: def.power,
        toughness: def.toughness,
        isTapped: false,
        card: { manaCost: def.manaCost },
    } as unknown as PermanentView;
}

/** Creatures an opponent controls: of each colour and colourless, of the
 *  chosen type. No card identity: the colours come from the cost. */
const PROBE_VICTIMS: readonly PermanentView[] = PROBE_COSTS.map(
    (manaCost) =>
        ({
            id: "capability-probe-victim",
            controllerId: PROBE_OPPONENT,
            ownerId: PROBE_OPPONENT,
            types: ["Creature"],
            subtypes: [PROBE_CHOSEN_SUBTYPE],
            power: 1,
            toughness: 1,
            isTapped: false,
            card: { manaCost },
        }) as unknown as PermanentView
);

/** Whether a static effect reaches a creature an opponent may control. An
 *  `applies` closure that cannot be evaluated off the board reaches none;
 *  an Aura's or an Equipment's reaches only what it is attached to, and the
 *  probe's victim is attached to nothing. */
export function reachesOpponentCreature(
    def: ExpandedCardDefinition,
    effect: unknown
): boolean {
    const applies = fields(effect).applies;
    if (typeof applies !== "function") return false;
    const source = probeSource(def);
    return PROBE_VICTIMS.some((victim) => {
        try {
            return (
                (
                    applies as (
                        target: PermanentView,
                        source: PermanentView,
                        ctx: typeof STATIC_EFFECT_CTX
                    ) => unknown
                )(victim, source, STATIC_EFFECT_CTX) === true
            );
        } catch {
            return false;
        }
    });
}
