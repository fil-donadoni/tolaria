// ZNR — red cards, split by colour per ADR 0043. The registry's
// `import * as znr from "./sets/znr/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import { phaseTrigger } from "../../abilities/triggers/phaseTrigger";
import { spellCastTrigger } from "../../abilities/triggers/spellCastTrigger";

// Valakut Awakening // Valakut Stoneforge — {2}{R} Instant // Land (ZNR, issue
// #8642, modern-metagame). "Put any number of cards from your hand on the
// bottom of your library, then draw that many cards plus one." Back face: "This
// land enters tapped. {T}: Add {R}."
//   - CR 712.12 — a modal DFC: the front is the instant, the back a
//     land that is only ever played (`kind: "modal"`, no manaCost).
//   - CR 614.1d — "enters tapped" is `CardBackFace.entersTapped`.
//   - "Any number" is a `choose-hand-card` with `{ min: 0, max }` clamped to
//     the hand; zero is a legal pick and still draws the one card.
//   - CR 400.7 — `moveZone` hand → library appends, i.e. the BOTTOM, in pick order;
//     "that many cards plus one" is the picks' `setSize` draw followed by a
//     one-card draw (CR 121.2: cards are drawn one at a time, so the two draws
//     are the same total).
//
// hand-tail: Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one. (#8642)
export const valakutAwakeningValakutStoneforge = defineCard(() => ({
    id: "a156b510-8879-4a7b-b15b-71374cb1e6f7",
    name: "Valakut Awakening",
    rarity: "rare",
    oracleText:
        "Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one.",
    manaCost: { X: 2, R: 1 },
    types: ["Instant"],
    effects: [
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zone: "hand",
            count: { min: 0, max: Number.MAX_SAFE_INTEGER },
            prompt: "Put any number of cards from your hand on the bottom of your library.",
            bind: "$bottomed",
        },
        {
            op: "moveZone",
            cards: { ref: "$bottomed" },
            player: "controller",
            from: "hand",
            to: "library",
        },
        {
            op: "draw",
            player: "controller",
            count: { setSize: { of: { ref: "$bottomed" } } },
        },
        { op: "draw", player: "controller", count: 1 },
    ],
    backFace: {
        kind: "modal",
        name: "Valakut Stoneforge",
        types: ["Land"],
        activatedAbilities: [
            {
                id: "valakut-stoneforge-mana",
                oracleText: "{T}: Add {R}.",
                cost: { tap: true },
                useStack: false,
                manaProduced: { R: 1 },
            },
        ],
        entersTapped: true,
        oracleText: "This land enters tapped.\n{T}: Add {R}.",
    },
}));

// Roiling Vortex — {1}{R} Enchantment (ZNR, issue #10566, modern Boros Burn).
//   - CR 503.1a — "At the beginning of each player's upkeep" is an `each`-scope
//     UPKEEP trigger; "them" is the active player, `$event.activePlayerId`
//     (the Collapsing Borders shape, `inv/red.cards.ts`).
//   - CR 603.4 — "if no mana was spent to cast that spell" is an intervening
//     if, checked as the spell becomes cast and again on resolution. It reads
//     `SpellCastEvent.manaSpentToCast` (CR 601.2h); an emitter that cannot
//     say omits it, and an absent count fails the gate closed rather than
//     reading as zero. "That player" is the caster, `$event.caster`.
//   - CR 120.3a — damage to a player makes them lose that much life.
//   - CR 119.7 / 514.2 — "{R}: Your opponents can't gain life this turn" is
//     the turn-scoped `restrictLifeGain` lock, ended at CLEANUP.
//
// compiler-gap: At the beginning of each player's upkeep, this enchantment deals 1 damage to them. (#10367)
export const roilingVortex = defineCard(() => ({
    id: "0b057eb7-8439-4d26-89df-c345ab2773e1", // ZNR 156
    name: "Roiling Vortex",
    rarity: "rare",
    oracleText:
        "At the beginning of each player's upkeep, this enchantment deals 1 damage to them.\nWhenever a player casts a spell, if no mana was spent to cast that spell, this enchantment deals 5 damage to that player.\n{R}: Your opponents can't gain life this turn.",
    manaCost: { X: 1, R: 1 },
    types: ["Enchantment"],
    triggeredAbilities: [
        phaseTrigger({
            id: "roiling-vortex-upkeep-damage",
            oracleText:
                "At the beginning of each player's upkeep, this enchantment deals 1 damage to them.",
            phase: "UPKEEP",
            scope: "each",
            effects: [
                {
                    op: "dealDamage",
                    amount: 1,
                    to: { player: { ref: "$event.activePlayerId" } },
                },
            ],
        }),
        spellCastTrigger({
            id: "roiling-vortex-free-spell-damage",
            oracleText:
                "Whenever a player casts a spell, if no mana was spent to cast that spell, this enchantment deals 5 damage to that player.",
            scope: "any",
            condition: (event) => event.manaSpentToCast === 0,
            interveningIf: (event) => event.manaSpentToCast === 0,
            effects: [
                {
                    op: "dealDamage",
                    amount: 5,
                    to: { player: { ref: "$event.caster" } },
                },
            ],
        }),
    ],
    activatedAbilities: [
        {
            id: "roiling-vortex-life-lock",
            oracleText: "{R}: Your opponents can't gain life this turn.",
            cost: { mana: { R: 1 } },
            useStack: true,
            effects: [
                {
                    op: "restrictLifeGain",
                    player: "opponent",
                    duration: "turn",
                },
            ],
        },
    ],
}));
