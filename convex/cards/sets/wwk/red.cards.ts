// wwk — red cards (ADR 0043 colour split). Modern Scryfall oracle text is
// authoritative (ADR 0004).

import { defineCard } from "../../types";

// Searing Blaze — {R}{R} Instant (WWK, issue #10567, modern Boros Burn).
//   - CR 601.2c — two targets: "target player or planeswalker", then "target
//     creature that player or that planeswalker's controller controls". The
//     second group is lowered at announcement from the first pick
//     (`controlledByPriorTarget`, issue #11230).
//   - CR 608.2b — a target illegal at resolution is skipped by the damage Op
//     naming it; the other target is still dealt its damage.
//   - CR 207.2c — Landfall is an ability word with no rules meaning: the
//     condition is the per-turn `landEnteredThisTurn` record (issue #11231),
//     true even when that land has since left the battlefield.
// hand-tail: Landfall — If you had a land enter the battlefield under your control this turn, {self} deals 3 damage to that player or planeswalker and 3 damage to that creature instead. (#10567)
export const searingBlaze = defineCard(() => ({
    id: "301f13dd-39b8-4a93-9c05-3dc4fa1f1c75", // WWK 90
    name: "Searing Blaze",
    rarity: "common",
    oracleText:
        "Searing Blaze deals 1 damage to target player or planeswalker and 1 damage to target creature that player or that planeswalker's controller controls.\nLandfall — If you had a land enter the battlefield under your control this turn, Searing Blaze deals 3 damage to that player or planeswalker and 3 damage to that creature instead.",
    manaCost: { R: 2 },
    types: ["Instant"],
    targetRequirement: { type: ["player", "Planeswalker"], count: 1 },
    additionalTargetRequirements: [
        { type: "Creature", count: 1, controlledByPriorTarget: true },
    ],
    effects: [
        {
            op: "if",
            predicate: { landEnteredThisTurn: "controller" },
            then: [
                { op: "dealDamage", amount: 3, to: { target: 0 } },
                { op: "dealDamage", amount: 3, to: { target: 1 } },
            ],
            else: [
                { op: "dealDamage", amount: 1, to: { target: 0 } },
                { op: "dealDamage", amount: 1, to: { target: 1 } },
            ],
        },
    ],
}));
