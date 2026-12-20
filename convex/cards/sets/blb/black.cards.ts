// blb — black cards (ADR 0043 colour split).

import { defineCard } from "../../types";

// Moonstone Harbinger — {2}{B} Creature — Bat Warrior, 1/3. Flying, deathtouch.
//
// "Whenever you gain or lose life during your turn, Bats you control get
// +1/+0 and gain deathtouch until end of turn. This ability triggers only
// once each turn."
//
// CR 119.3 + CR 603.2: the `life-gained-or-lost` head fires on either life
// event, restricted to the controller's own turn. CR 603.2h: the "only once
// each turn" cap is `maxTriggersPerTurn: 1`, a cap on TRIGGERING. The body is
// the standard `forEach` team pump (CR 611.2c: the set is fixed when the
// effect resolves), both effects lasting until end of turn (CR 514.2).
//
// hand-tail: Whenever you gain or lose life during your turn, Bats you control get +1/+0 and gain deathtouch until end of turn. This ability triggers only once each turn. (#13473)
export const moonstoneHarbinger = defineCard(() => ({
    id: "59e4aa8d-1d06-48db-b205-aa2f1392bbcb",
    name: "Moonstone Harbinger",
    rarity: "uncommon",
    manaCost: { X: 2, B: 1 },
    types: ["Creature"],
    subtypes: ["Bat", "Warrior"],
    power: 1,
    toughness: 3,
    oracleText:
        "Flying, deathtouch\nWhenever you gain or lose life during your turn, Bats you control get +1/+0 and gain deathtouch until end of turn. This ability triggers only once each turn.",
    staticAbilities: ["flying", "deathtouch"],
    triggerDescriptors: [
        {
            id: "moonstone-harbinger-pump",
            oracleText:
                "Whenever you gain or lose life during your turn, Bats you control get +1/+0 and gain deathtouch until end of turn. This ability triggers only once each turn.",
            head: {
                kind: "life-gained-or-lost",
                scope: "your",
                duringYourTurn: true,
            },
            maxTriggersPerTurn: 1,
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature", subtype: "Bat" },
                    },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$each" },
                            power: 1,
                            toughness: 0,
                            duration: { phase: "end-of-turn" },
                        },
                        {
                            op: "grantAbility",
                            ability: "deathtouch",
                            target: { ref: "$each" },
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
}));
