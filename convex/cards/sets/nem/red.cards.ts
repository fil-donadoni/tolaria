// NEM — red cards, split by colour per ADR 0043. The registry's
// `import * as nem from "./sets/nem/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../types";

// Seal of Fire — "Sacrifice this enchantment: It deals 2 damage to any
// target." A "Seal" permanent: it enters as an Enchantment and stores a
// one-shot removal spell, cashed in by sacrificing itself as an activation
// cost (CR 602.1 / 701.21 sacrifice) with no mana and no tap — activatable
// any time you have priority. The sacrifice of THIS source is `cost.sacrifice`
// (distinct from `sacrificeFilter`, which sacrifices a chosen matching
// permanent — Goblin Bombardment). DSL-first: the effect is a single
// `dealDamage` Op to the announced any-target (CR 120.1). The source is
// removed to the graveyard at cost payment, before the ability resolves off
// its stack-item clone.
export const sealOfFire = defineCard(() => ({
    id: "37eaf1f6-4bdc-4669-9a15-50b65e016ccf",
    rarity: "common",
    name: "Seal of Fire",
    oracleText: "Sacrifice this enchantment: It deals 2 damage to any target.",
    manaCost: { R: 1 },
    types: ["Enchantment"],
    activatedAbilities: [
        {
            id: "seal-of-fire-sac",
            oracleText:
                "Sacrifice this enchantment: It deals 2 damage to any target.",
            cost: { sacrifice: true },
            useStack: true,
            targetRequirement: { type: "any", count: 1 },
            effects: [{ op: "dealDamage", amount: 2, to: { target: 0 } }],
        },
    ],
}));

// Arc Mage — {2}{R} 2/2 Human Spellshaper. "{2}{R}, {T}, Discard a card: This
// creature deals 2 damage divided as you choose among one or two targets." (CR
// 601.2d / 120.4 divide-as-you-choose on an ACTIVATED ability.) The "Discard a
// card" leg is `cost.discardFilter` with a match-all filter (`{}` matches every
// hand card) — the same player-choice discard cost shape as Survival of the
// Fittest (exo). `divideAsChosen.total` drives the client per-target stepper
// UI; the open-ended `{ min: 1 }` count is capped at the 2-point total by the
// engine (each target needs ≥ 1).
//
// DSL-first (ADR 0045): the `dealDamageDividedAsChosen` Op (CR 601.2d / 120.4)
// reads the announced per-target split off the ability's stack item; `total`
// mirrors `divideAsChosen.total`.
export const arcMage = defineCard(() => ({
    id: "62982dab-4c27-45b3-9740-38fec3df7226", // NEM 77
    rarity: "uncommon",
    name: "Arc Mage",
    oracleText:
        "{2}{R}, {T}, Discard a card: This creature deals 2 damage divided as you choose among one or two targets.",
    manaCost: { X: 2, R: 1 },
    types: ["Creature"],
    subtypes: ["Human", "Spellshaper"],
    power: 2,
    toughness: 2,
    activatedAbilities: [
        {
            id: "arc-mage-bolt",
            oracleText:
                "{2}{R}, {T}, Discard a card: This creature deals 2 damage divided as you choose among one or two targets.",
            cost: {
                mana: { X: 2, R: 1 },
                tap: true,
                discardFilter: { filter: {}, count: 1 },
            },
            useStack: true,
            targetRequirement: {
                type: "any",
                count: { min: 1 },
                divideAsChosen: { total: 2 },
            },
            effects: [{ op: "dealDamageDividedAsChosen", total: 2 }],
        },
    ],
}));

// Stronghold Gambit — "Each player chooses a card in their hand. Then each
// player reveals their chosen card. The owner of each creature card revealed
// this way with the lowest mana value puts it onto the battlefield."
//
// CR 101.4: the caster chooses first (the active player, as it is a sorcery),
// then the opponent. Cast on the opponent's turn the order would be reversed,
// which nobody can tell: the first answer is never shown before the reveal. A player with an empty hand has no
// choice and no binding (CR 609.3). The reveal stamps both picks known to
// every player. Only a creature card competes for "the lowest mana value"
// (CR 202.3); a tie puts both onto the battlefield, a lone creature card wins
// by default. The comparison reads each pick's mana value while it is still
// in hand, so the moves sit in the leaves of the branch and nothing is read
// after the first card has left.
// hand-tail: Each player chooses a card in their hand. (#14412)
export const strongholdGambit = defineCard(() => ({
    id: "0d18050e-9aad-471e-a6ae-66e5fa2bbb6f",
    rarity: "rare",
    name: "Stronghold Gambit",
    oracleText:
        "Each player chooses a card in their hand. Then each player reveals their chosen card. The owner of each creature card revealed this way with the lowest mana value puts it onto the battlefield.",
    manaCost: { X: 1, R: 1 },
    types: ["Sorcery"],
    effects: [
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zone: "hand",
            count: 1,
            prompt: "Stronghold Gambit: choose a card in your hand.",
            bind: "$mine",
        },
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "opponent",
            zone: "hand",
            count: 1,
            prompt: "Stronghold Gambit: choose a card in your hand.",
            bind: "$theirs",
        },
        { op: "reveal", player: "controller", cards: { ref: "$mine" } },
        { op: "reveal", player: "opponent", cards: { ref: "$theirs" } },
        {
            op: "if",
            predicate: {
                picksMatchFilter: { ref: "$mine" },
                player: "controller",
                zone: "hand",
                filter: { type: "Creature" },
            },
            then: [
                {
                    op: "if",
                    predicate: {
                        picksMatchFilter: { ref: "$theirs" },
                        player: "opponent",
                        zone: "hand",
                        filter: { type: "Creature" },
                    },
                    then: [
                        {
                            op: "if",
                            predicate: {
                                left: {
                                    sum: {
                                        of: { ref: "$mine" },
                                        read: "manaValue",
                                        zone: "hand",
                                        player: "controller",
                                    },
                                },
                                op: "lt",
                                right: {
                                    sum: {
                                        of: { ref: "$theirs" },
                                        read: "manaValue",
                                        zone: "hand",
                                        player: "opponent",
                                    },
                                },
                            },
                            then: [
                                {
                                    op: "moveZone",
                                    cards: { ref: "$mine" },
                                    player: "controller",
                                    from: "hand",
                                    to: "battlefield",
                                },
                            ],
                            else: [
                                {
                                    op: "if",
                                    predicate: {
                                        left: {
                                            sum: {
                                                of: { ref: "$theirs" },
                                                read: "manaValue",
                                                zone: "hand",
                                                player: "opponent",
                                            },
                                        },
                                        op: "lt",
                                        right: {
                                            sum: {
                                                of: { ref: "$mine" },
                                                read: "manaValue",
                                                zone: "hand",
                                                player: "controller",
                                            },
                                        },
                                    },
                                    then: [
                                        {
                                            op: "moveZone",
                                            cards: { ref: "$theirs" },
                                            player: "opponent",
                                            from: "hand",
                                            to: "battlefield",
                                        },
                                    ],
                                    else: [
                                        {
                                            op: "moveZone",
                                            cards: { ref: "$mine" },
                                            player: "controller",
                                            from: "hand",
                                            to: "battlefield",
                                        },
                                        {
                                            op: "moveZone",
                                            cards: { ref: "$theirs" },
                                            player: "opponent",
                                            from: "hand",
                                            to: "battlefield",
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                    else: [
                        {
                            op: "moveZone",
                            cards: { ref: "$mine" },
                            player: "controller",
                            from: "hand",
                            to: "battlefield",
                        },
                    ],
                },
            ],
            else: [
                {
                    op: "if",
                    predicate: {
                        picksMatchFilter: { ref: "$theirs" },
                        player: "opponent",
                        zone: "hand",
                        filter: { type: "Creature" },
                    },
                    then: [
                        {
                            op: "moveZone",
                            cards: { ref: "$theirs" },
                            player: "opponent",
                            from: "hand",
                            to: "battlefield",
                        },
                    ],
                },
            ],
        },
    ],
}));
