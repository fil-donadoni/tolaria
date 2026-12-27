// WOE — red cards, split by colour per ADR 0043. The registry's
// `import * as woe from "./sets/woe/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { bargainCost } from "../../abilities/bargain";
import { defineCard } from "../../types";

// Torch the Tower — {R} Instant. "Bargain (You may sacrifice an artifact,
// enchantment, or token as you cast this spell.)\nTorch the Tower deals 2
// damage to target creature or planeswalker. If this spell was bargained,
// instead it deals 3 damage to that permanent and you scry 1.\nIf a permanent
// dealt damage by Torch the Tower would die this turn, exile it instead."
//
// CR 702.166 Bargain: an optional additional cost (`kickers[]` entry,
// `bargainCost()`); "was bargained" is `{ additionalCostPaid: "bargain" }`
// (CR 702.166b). CR 614.1a: the death replacement is `exileOnDeath` on the
// target, armed BEFORE the damage so the lethal-damage SBA (CR 704.5g) and a
// planeswalker's zero-loyalty SBA (CR 704.5i) both read it; `planeswalkers`
// extends the stamp to the "permanent" the Oracle names. Armed even when the
// damage is prevented, as Scorching Lava does (out of scope: the stamp is not gated on damage actually dealt).
// hand-tail: If a permanent dealt damage by {self} would die this turn, exile it instead. (#14328)
export const torchTheTower = defineCard(() => ({
    id: "b3d6027c-813f-46df-95b4-e2e305a67620",
    rarity: "common",
    name: "Torch the Tower",
    oracleText:
        "Bargain (You may sacrifice an artifact, enchantment, or token as you cast this spell.)\nTorch the Tower deals 2 damage to target creature or planeswalker. If this spell was bargained, instead it deals 3 damage to that permanent and you scry 1.\nIf a permanent dealt damage by Torch the Tower would die this turn, exile it instead.",
    manaCost: { R: 1 },
    types: ["Instant"],
    staticAbilities: ["bargain"],
    kickers: [bargainCost()],
    targetRequirement: { type: ["Creature", "Planeswalker"], count: 1 },
    effects: [
        { op: "exileOnDeath", target: { target: 0 }, planeswalkers: true },
        {
            op: "if",
            predicate: {
                left: { additionalCostPaid: "bargain" },
                op: "ge",
                right: 1,
            },
            then: [
                { op: "dealDamage", amount: 3, to: { target: 0 } },
                {
                    op: "scryReorder",
                    player: "controller",
                    count: 1,
                    destination: "library-bottom",
                    prompt: "Scry 1 — keep the card on top or send it to the bottom.",
                },
            ],
            else: [{ op: "dealDamage", amount: 2, to: { target: 0 } }],
        },
    ],
}));
