// M3C — black cards, split by colour per ADR 0043. The registry's
// `import * as m3c from "./sets/m3c/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard, EFFECT_AFFECTS_SELF } from "../../types";

// Barrowgoyf — {2}{B} Creature — Lhurgoyf, printed */1+* (Vintage Cube
// residue, issue #1305, parent PRD #620). "Deathtouch, lifelink. Barrowgoyf's
// power is equal to the number of card types among cards in all graveyards
// and its toughness is equal to that number plus 1. Whenever this creature
// deals combat damage to a player, you may mill that many cards. If you do,
// you may put a creature card from among them into your hand."
//
// P/T HALF (CR 604.3 / 613.4c CDA, layer 7a): a `pt-cda` static effect whose
// `compute` counts DISTINCT card types among cards in ALL graveyards —
// generalizes the already-shipped Nethergoyf pattern (mh3/black.cards.ts, "your
// graveyard" only) to every player's graveyard, the one delta the oracle
// text asks for.
//
// TRIGGER HALF: an Effect Script (ADR 0045). "That many cards" is the
// combat damage the firing event dealt, read as `$event.amount` (the
// `DAMAGE_DEALT.amount` row of `EVENT_FIELD_REGISTRY`, ADR 0049). The mill
// binds every card it milled (`bindAll`), and the optional retrieval is a
// `choice` restricted to exactly those cards (the Six shape,
// `mh3/green.cards.ts`); the interpreter resumes a suspended script AT the
// suspended Op and skips the completed ones, so the mill runs once.
// hand-tail: Barrowgoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1. (#8505)
export const barrowgoyf = defineCard(() => ({
    id: "f979fc86-2c7e-49b3-965e-607a203cbfb1",
    name: "Barrowgoyf",
    rarity: "rare",
    oracleText:
        "Deathtouch, lifelink\nBarrowgoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1.\nWhenever this creature deals combat damage to a player, you may mill that many cards. If you do, you may put a creature card from among them into your hand.",
    manaCost: { X: 2, B: 1 },
    types: ["Creature"],
    subtypes: ["Lhurgoyf"],
    power: 0,
    toughness: 0,
    staticAbilities: ["deathtouch", "lifelink"],
    staticEffects: [
        {
            // CR 604.3 — power = distinct card types among cards in ALL
            // graveyards; toughness = that + 1 (Tarmogoyf-style CDA, layer
            // 7a). Generalizes Nethergoyf's controller-only compute
            // (mh3/black.cards.ts) to every player's graveyard.
            kind: "pt-cda",
            applies: EFFECT_AFFECTS_SELF,
            compute: (_source, state) => {
                const types = new Set<string>();
                for (const player of state.players) {
                    for (const c of player.graveyard) {
                        for (const t of c.types) types.add(t);
                    }
                }
                const n = types.size;
                return { power: n, toughness: n + 1 };
            },
        },
    ],
    triggerDescriptors: [
        {
            id: "barrowgoyf-combat-damage",
            oracleText:
                "Whenever this creature deals combat damage to a player, you may mill that many cards. If you do, you may put a creature card from among them into your hand.",
            head: { kind: "combat-damage-to-player" },
            effects: [
                // "you may mill that many cards" — the may, then the mill
                // sized off the combat damage the firing event dealt
                // (`$event.amount`, CR 120.3).
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Mill cards equal to the combat damage dealt?",
                    bind: "$mill",
                },
                {
                    op: "if",
                    predicate: { binding: "$mill" },
                    then: [
                        {
                            op: "mill",
                            player: "controller",
                            count: { ref: "$event.amount" },
                            bindAll: "$milled",
                        },
                        // "a creature card from among them" — restricted to
                        // exactly the milled cards, never the whole graveyard.
                        {
                            op: "choice",
                            kind: "choose-graveyard-card",
                            player: "controller",
                            zone: "graveyard",
                            candidates: [{ ref: "$milled" }],
                            filter: { type: "Creature" },
                            count: { min: 0, max: 1 },
                            prompt: "You may put a creature card from among the milled cards into your hand.",
                            bind: "$creature",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$creature" },
                            player: "controller",
                            from: "graveyard",
                            to: "hand",
                        },
                    ],
                },
            ],
        },
    ],
}));
