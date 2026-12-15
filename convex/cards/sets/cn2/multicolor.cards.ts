// CN2 — multicolor cards, split by colour per ADR 0043. The registry's
// `import * as cn2 from "./sets/cn2/index.cards"` re-exports this module.

import { defineCard } from "../../types";

// Leovold, Emissary of Trest — {B}{G}{U} Legendary Creature — Elf Advisor 3/3
// (issue #1265, PRD #779, ADR 0061). Two clauses:
//   • "Each opponent can't draw more than one card each turn." — a CR 614
//     draw-replacement on the unified seam with the `prevent` outcome
//     (ADR 0061): an opponent's SECOND-and-later draw each turn
//     (`drawIndexThisTurn >= 1`, read from `drawnThisTurn`) is prevented — no
//     card, no draw-from-empty loss. The first draw (including their turn-based
//     draw-step draw) is unaffected. `applies` = opponent scope AND
//     drawIndexThisTurn >= 1.
//   • "Whenever you or a permanent you control becomes the target of a spell or
//     ability an opponent controls, you may draw a card." — the
//     `became-target` head, scope `you-or-yours` (CR 115.1: you are a legal
//     target too). One spell or ability naming several of them triggers once
//     for EACH (CR 603.2c; the 2018-12-07 ruling: "Leovold's ability will
//     trigger twice"), so no `oncePerEventBatch`. The optional "may draw" is a
//     cost-free `mayPay` gate over the DSL `draw` Op (the Verduran Enchantress
//     shape) — the controller's own draw is not caught by the prevent clause
//     (that applies only to opponents).
export const leovoldEmissaryOfTrest = defineCard(() => ({
    id: "49bb0ad3-1082-41f1-82a4-52a4006cc9b6",
    name: "Leovold, Emissary of Trest",
    rarity: "mythic",
    oracleText:
        "Each opponent can't draw more than one card each turn.\nWhenever you or a permanent you control becomes the target of a spell or ability an opponent controls, you may draw a card.",
    manaCost: { B: 1, G: 1, U: 1 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Elf", "Advisor"],
    power: 3,
    toughness: 3,
    drawReplacement: {
        id: "leovold-draw",
        oracleText: "Each opponent can't draw more than one card each turn.",
        // "Each OPPONENT can't draw more than one card each turn" — an
        // opponent's 2nd+ draw (0-based index >= 1) is prevented; their first
        // draw of the turn (incl. their draw-step draw) is unaffected.
        applies: (event, source) =>
            event.drawingPlayer !== source.controllerId &&
            event.drawIndexThisTurn >= 1,
        outcome: { kind: "prevent" },
    },
    triggerDescriptors: [
        {
            id: "leovold-target-draw",
            oracleText:
                "Whenever you or a permanent you control becomes the target of a spell or ability an opponent controls, you may draw a card.",
            head: {
                kind: "became-target",
                scope: "you-or-yours",
                by: "opponent",
            },
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Draw a card?",
                    bind: "$paid",
                },
                {
                    op: "if",
                    predicate: { binding: "$paid" },
                    then: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    ],
}));
