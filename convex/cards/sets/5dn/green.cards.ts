// 5dn — green cards (ADR 0043 colour split).
import { defineCard } from "../../types";

// Eternal Witness — {1}{G}{G} Creature. "When this creature enters, you may
// return target card from your graveyard to your hand." (CR 603.6a ETB.)
//
// The card is targeted (CR 603.3d): the target is chosen as the trigger is
// put on the stack, so with no card in its controller's graveyard the trigger
// is removed. "You may" is decided on resolution (CR 603.5, `mayPay`), and
// the target is re-checked then (CR 608.2b). No `filter`: any card type.
export const eternalWitness = defineCard(() => ({
    id: "c7e10ca7-1e5d-4224-82cf-798a4d436d72",
    name: "Eternal Witness",
    rarity: "uncommon",
    oracleText:
        "When this creature enters, you may return target card from your graveyard to your hand.",
    manaCost: { X: 1, G: 2 },
    types: ["Creature"],
    subtypes: ["Human", "Shaman"],
    power: 2,
    toughness: 1,
    // ADR 0182 §1 — the trigger is a Trigger Descriptor: the head says it
    // fires on this permanent's own entry (CR 603.6a), and the expander
    // derives `matches` from it.
    triggerDescriptors: [
        {
            id: "eternal-witness-etb-regrow",
            oracleText:
                "When this creature enters, you may return target card from your graveyard to your hand.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: "card",
                count: 1,
                zone: "graveyard",
                controller: "you",
            },
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Return target card from your graveyard to your hand?",
                    bind: "$regrow",
                },
                {
                    op: "if",
                    predicate: { binding: "$regrow" },
                    then: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "hand",
                        },
                    ],
                },
            ],
        },
    ],
}));
