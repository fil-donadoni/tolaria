// rav — green cards (ADR 0043 colour split).
import { defineCard } from "../../types";

// Life from the Loam — {1}{G} Sorcery. "Return up to three target land cards
// from your graveyard to your hand. Dredge 3" (CR 400.7 graveyard→hand zone
// move; CR 601.2c target choice, 0 to 3; CR 702.52 Dredge, the keyword the card
// ships first). Land cards in the controller's own graveyard, count 0..3: a
// missing target resolves to nothing and its Op is skipped (CR 608.2b), so
// 0/1/2/3 targets all work (Force of Vigor's shape, Raise Dead's zone).
// The Dredge half is `staticAbilities: ["dredge 3"]`, read off the owner's
// graveyard by the draw seam (convex/cards/abilities/dredge.ts).
// compiler-gap: Dredge 3 (#14437)
export const lifeFromTheLoam = defineCard(() => ({
    id: "7ac16d09-8bc7-407c-a757-666f4707bc90", // RAV 172
    rarity: "rare",
    name: "Life from the Loam",
    oracleText:
        "Return up to three target land cards from your graveyard to your hand.\nDredge 3 (If you would draw a card, you may mill three cards instead. If you do, return this card from your graveyard to your hand.)",
    manaCost: { X: 1, G: 1 },
    types: ["Sorcery"],
    staticAbilities: ["dredge 3"],
    targetRequirement: {
        type: "Land",
        count: { min: 0, max: 3 },
        zone: "graveyard",
        controller: "you",
    },
    effects: [
        { op: "moveZone", target: { target: 0 }, to: "hand" },
        { op: "moveZone", target: { target: 1 }, to: "hand" },
        { op: "moveZone", target: { target: 2 }, to: "hand" },
    ],
}));
