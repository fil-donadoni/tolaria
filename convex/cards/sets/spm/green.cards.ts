// SPM — green cards, split by colour per ADR 0043. The registry's
// `import * as spm from "./sets/spm/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard, EFFECT_AFFECTS_SELF } from "../../types";

// Sandman, Shifting Scoundrel — {1}{G}{G} Legendary Creature — Sand Elemental
// Villain */* (issue #14370). CR 604.3 characteristic-defining P/T, CR 509.1b
// evasion, CR 113.6m a graveyard-only activated ability (CR 602.2b targets the
// land card at activation). "Return this card and target land card" is ONE
// instruction, so both enter together (CR 603.6a): the `includeSource` sweep
// with `simultaneous`.
// hand-tail: {3}{G}{G}: Return this card and target land card from your graveyard to the battlefield tapped. (#14370)
export const sandmanShiftingScoundrel = defineCard(() => ({
    id: "609ac18c-ec58-4fa7-bbee-3912a69d0ec6",
    rarity: "rare",
    name: "Sandman, Shifting Scoundrel",
    oracleText:
        "Sandman's power and toughness are each equal to the number of lands you control.\nSandman can't be blocked by creatures with power 2 or less.\n{3}{G}{G}: Return this card and target land card from your graveyard to the battlefield tapped.",
    manaCost: { X: 1, G: 2 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Sand", "Elemental", "Villain"],
    power: 0,
    toughness: 0,
    staticEffects: [
        {
            kind: "pt-cda",
            applies: EFFECT_AFFECTS_SELF,
            compute: (source, state) => {
                let lands = 0;
                for (const player of state.players) {
                    for (const card of player.battlefield) {
                        if (
                            card.controllerId === source.controllerId &&
                            card.types.includes("Land")
                        ) {
                            lands++;
                        }
                    }
                }
                return { power: lands, toughness: lands };
            },
        },
        {
            kind: "block-restriction",
            id: "sandman-power-3-or-greater-blockers-only",
            side: "attacker" as const,
            // CR 509.1b — `opponent.power` is the effective post-layer value.
            predicate: (_self, opponent) => (opponent.power ?? 0) >= 3,
            oracleText:
                "Sandman can't be blocked by creatures with power 2 or less.",
        },
    ],
    activatedAbilities: [
        {
            id: "sandman-return",
            oracleText:
                "{3}{G}{G}: Return this card and target land card from your graveyard to the battlefield tapped.",
            cost: { mana: { X: 3, G: 2 } },
            useStack: true,
            activateFromGraveyard: true,
            targetRequirement: {
                type: "Land",
                count: 1,
                zone: "graveyard",
                controller: "you",
            },
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "targets",
                        zone: "graveyard",
                        includeSource: true,
                    },
                    simultaneous: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            to: "battlefield",
                            tapped: true,
                        },
                    ],
                },
            ],
        },
    ],
}));
