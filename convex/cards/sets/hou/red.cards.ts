// HOU — red cards, split by colour per ADR 0043. The registry's
// `import * as hou from "./sets/hou/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../types";

// Abrade — "Choose one — • Abrade deals 3 damage to target creature. •
// Destroy target artifact." (CR 700.2 modal.) Modes target different types
// (creature vs artifact), chosen before the target — the same cross-mode-
// target gap as Healing Salve (lea/white.cards.ts); uses the legacy `modes`
// mechanism instead of the DSL `optionChoice` Op (which runs on a single
// already-announced target set). Each mode's own body is migrated
// resolve()→effects[] (ADR 0045): a fixed-damage / destroy shape identical to
// Lava Spike / Day of Judgment's per-mode Ops, both registered.
export const abrade = defineCard(() => ({
    id: "84319dfb-eaf7-4b98-8c4f-30f5e779591b",
    rarity: "uncommon",
    name: "Abrade",
    oracleText:
        "Choose one —\n• Abrade deals 3 damage to target creature.\n• Destroy target artifact.",
    manaCost: { X: 1, R: 1 },
    types: ["Instant"],
    modes: [
        {
            id: "damage",
            label: "Abrade deals 3 damage to target creature.",
            oracleText: "Abrade deals 3 damage to target creature.",
            targetRequirement: { type: "Creature", count: 1 },
            effects: [{ op: "dealDamage", amount: 3, to: { target: 0 } }],
        },
        {
            id: "destroy",
            label: "Destroy target artifact.",
            oracleText: "Destroy target artifact.",
            targetRequirement: { type: "Artifact", count: 1 },
            effects: [{ op: "destroy", target: { target: 0 } }],
        },
    ],
}));

// hand-tail: Chandra's Defeat deals 5 damage to target red creature or red planeswalker. If that permanent is a Chandra planeswalker, you may discard a card. If you do, draw a card. (#11605)
// Chandra's Defeat — CR 608.2h: the "that permanent is a Chandra planeswalker"
// check reads the target as it is when the spell resolves (damage does not
// remove it — a 0-loyalty planeswalker leaves via SBA only after resolution,
// CR 704.5i). "You may discard a card. If you do, draw a card" is the
// 0-or-1-pick `choice` + `discard` + `forEach(draw)` loot shape (a 0 pick
// makes both no-ops: that IS "if you do").
export const chandrasDefeat = defineCard(() => ({
    id: "f38c6613-b1f7-4b38-b956-7860d041e593",
    rarity: "uncommon",
    name: "Chandra's Defeat",
    oracleText:
        "Chandra's Defeat deals 5 damage to target red creature or red planeswalker. If that permanent is a Chandra planeswalker, you may discard a card. If you do, draw a card.",
    manaCost: { R: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: ["Creature", "Planeswalker"],
        count: 1,
        colorFilter: "R",
    },
    effects: [
        { op: "dealDamage", amount: 5, to: { target: 0 } },
        {
            op: "if",
            predicate: {
                objectMatchesFilter: { target: 0 },
                filter: { type: "Planeswalker", subtype: "Chandra" },
            },
            then: [
                {
                    op: "choice",
                    kind: "discard-hand",
                    player: "controller",
                    zone: "hand",
                    count: { min: 0, max: 1 },
                    prompt: "You may discard a card. If you do, draw a card.",
                    bind: "$disc",
                },
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: "$disc" },
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$disc" },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    ],
}));
