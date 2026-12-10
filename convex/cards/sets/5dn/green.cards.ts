// 5dn — green cards (ADR 0043 colour split).
import { defineCard } from "../../types";

// Eternal Witness — {1}{G}{G} Creature. "When this creature enters, you may
// return target card from your graveyard to your hand." (CR 603.6a ETB,
// 117.3a optional.)
//
// Divergence: the pick is an untargeted `choose-graveyard-card` resolution
// choice, where the card prints "target card" (CR 603.3d) — tracked-by: #12231
// (the compiler reads the target; `KNOWN_DIVERGENCES` in the gold test). The
// choice is scoped to the controller's own graveyard; `count: { min: 0, max:
// 1 }` is the optional pick, no `filter` admits any card type, and
// `moveZone`'s cards-shape `from: "graveyard"` does the move.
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
            effects: [
                {
                    op: "choice",
                    kind: "choose-graveyard-card",
                    player: "controller",
                    zone: "graveyard",
                    count: { min: 0, max: 1 },
                    prompt: "You may return target card from your graveyard to your hand.",
                    bind: "$regrown",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$regrown" },
                    player: "controller",
                    from: "graveyard",
                    to: "hand",
                },
            ],
        },
    ],
}));
