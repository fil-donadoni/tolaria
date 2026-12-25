// OTJ — colorless cards, split by colour per ADR 0043. The registry's
// `import * as otj from "./sets/otj/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import { makeTapForMana } from "../../abilities";

// Arid Archway — Land — Desert (hand tail, issue #11574, parent PRD #11554).
// "This land enters tapped.\nWhen this land enters, return a land you control
// to its owner's hand. If another Desert was returned this way, surveil 1.\n
// {T}: Add {C}{C}."
//
// The return is a mandatory `choose-permanents` pick over the controller's own
// lands (the source itself is a legal pick — Oracle says "a land", not
// "another") then a `moveZone` to hand, the Sunken Hope template
// (`pls/blue.cards.ts`). "If another Desert was returned this way" is a CR
// 608.2h last-known question asked of the picked snapshot (`boundMatchesFilter`,
// Minsc & Boo), with `excludeSource` for "another": returning the
// Archway itself never surveils. Surveil is `scryReorder` to the graveyard
// (CR 701.25, the surveil-land cycle's shape).
// hand-tail: When this land enters, return a land you control to its owner's hand. If another Desert was returned this way, surveil 1. (#11574)
export const aridArchway = defineCard(() => ({
    id: "3f8c8fa2-12ab-4f6a-9f7a-2bc69e9ba024",
    name: "Arid Archway",
    rarity: "uncommon",
    oracleText:
        "This land enters tapped.\nWhen this land enters, return a land you control to its owner's hand. If another Desert was returned this way, surveil 1. (Look at the top card of your library. You may put it into your graveyard.)\n{T}: Add {C}{C}.",
    types: ["Land"],
    subtypes: ["Desert"],
    entersTapped: true,
    // ADR 0182 §1 — the ETB is a Trigger Descriptor; the expander derives `matches`.
    triggerDescriptors: [
        {
            id: "arid-archway-bounce",
            oracleText:
                "When this land enters, return a land you control to its owner's hand. If another Desert was returned this way, surveil 1.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: { type: "Land" },
                    count: 1,
                    prompt: "Arid Archway: return a land you control to its owner's hand.",
                    bind: "$land",
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$land" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            to: "hand",
                            bind: "$returned",
                        },
                        {
                            op: "if",
                            predicate: {
                                boundMatchesFilter: { ref: "$returned" },
                                filter: {
                                    subtype: "Desert",
                                    excludeSource: true,
                                },
                            },
                            then: [
                                {
                                    op: "scryReorder",
                                    player: "controller",
                                    count: 1,
                                    destination: "graveyard",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
    activatedAbilities: [
        makeTapForMana({
            id: "arid-archway-mana",
            oracleText: "{T}: Add {C}{C}.",
            produces: { C: 2 },
        }),
    ],
}));
