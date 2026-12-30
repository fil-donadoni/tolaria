// Shared fixture: a probe spell whose ALTERNATIVE cost exiles a card whose
// mana value is the spell's announced X (CR 118.9 / 107.3a) — the Shoal cycle's
// "You may exile a black card with mana value X from your hand rather than pay
// this spell's mana cost", on Sickening Shoal's own "-X/-X" effect. The game.ts
// and Bot layers drive THIS definition, so they cannot drift from each other.

import type { AlternativeCost, CardDefinition } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";

/** The cost under test, exactly as the grammar lowers it. */
export const PITCH_BLACK_MANA_VALUE_X: AlternativeCost = {
    id: "pitch-exile-black-mana-value-x",
    description: "Exile a black card with mana value X from your hand",
    hand: {
        action: "exile",
        requirements: [
            { filter: { color: "B", manaValueEquals: { X: true } }, count: 1 },
        ],
    },
};

export const ANNOUNCED_X_PITCH_ID = "test:announced-x-pitch";

export const announcedXPitchProbe: CardDefinition = {
    id: ANNOUNCED_X_PITCH_ID,
    rarity: "common",
    name: "Announced-X Pitch Probe",
    oracleText:
        "You may exile a black card with mana value X from your hand rather than pay this spell's mana cost.\nTarget creature gets -X/-X until end of turn.",
    manaCost: { X: "X", B: 2 },
    types: ["Instant"],
    alternativeCosts: [PITCH_BLACK_MANA_VALUE_X],
    targetRequirement: { type: "Creature", count: 1 },
    effects: [
        {
            op: "pump",
            target: { target: 0 },
            power: { negate: { X: true } },
            toughness: { negate: { X: true } },
            duration: { phase: "end-of-turn" },
        },
    ],
};
registerTokenDefinition(announcedXPitchProbe);
