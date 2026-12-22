// `earthbendOps` — declarative template for Earthbend N (CR 701.66), the
// keyword ACTION printed behind a trigger, a cost or on a spell ("When this
// creature enters, earthbend 2.", "{2}{G}, {T}: Earthbend 2.").
//
// CR 701.66a: "'Earthbend N' means 'Target land you control becomes a 0/0 land
//   creature with haste in addition to its other types. Put N +1/+1 counters
//   on it. When that land dies or is put into exile, return it to the
//   battlefield tapped under your control.'"
//
// NO new Effect Op (primitive reuse, ADR 0045): the composition the
// hand-written Badgermole Cub ships (`sets/tla/green.cards.ts`, which argues
// each step). The target itself is the site's announcement
// (`targetRequirement: { type: "Land", count: 1, controller: "you" }`), so the
// factory takes the selector of the slot it was announced in.

import type { EffectObjectSelector, EffectOp, EffectValue } from "../types";

/** Builds the Effect Script for "Earthbend N" on the land `land` selects.
 *  `n` accepts any `EffectValue`, so a dynamic count ("earthbend X, where X is
 *  the amount of mana spent to cast her") composes. */
export function earthbendOps(
    n: EffectValue,
    land: EffectObjectSelector
): EffectOp[] {
    // CR 603.7c + CR 400.7 — exactly one of the two returns can find the card:
    // the zone the land was put into. The other does nothing (CR 608.2b).
    const returnFrom = (from: "graveyard" | "exile"): EffectOp => ({
        op: "moveZone",
        target: { ref: "$land" },
        from,
        to: "battlefield",
        tapped: true,
        controller: "controller",
    });
    return [
        {
            op: "animate",
            target: land,
            power: 0,
            toughness: 0,
            grantedAbilities: ["haste"],
        },
        {
            op: "counters",
            action: "add",
            counter: "+1/+1",
            count: n,
            target: land,
        },
        {
            op: "delayedTrigger",
            timing: "leaves-battlefield-indefinite",
            oracleText:
                "When it dies or is exiled, return it to the battlefield tapped.",
            watch: land,
            capture: { $land: land },
            effects: [returnFrom("graveyard"), returnFrom("exile")],
        },
    ];
}
