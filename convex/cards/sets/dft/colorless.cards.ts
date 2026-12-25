// dft (Aetherdrift) — colorless cards (ADR 0043 colour split). Modern
// Scryfall oracle text is authoritative (ADR 0004). Lands and colourless
// artifacts (no coloured cost) live here per the colour-split convention.

import { defineCard } from "../../types";
import { makeVergeLand } from "../../abilities";

// The DFT "Verge" cycle — see `makeVergeLand` in
// `convex/cards/abilities/index.ts` for the shared board-conditional
// second-ability shape. Vintage Cube free tranche (issue #675, ADR 0041).
// hand-tail: {T}: Add {U}. Activate only if you control an Island or a Mountain. (#8505)
export const riverpyreVerge = defineCard(() =>
    makeVergeLand({
        id: "57a93a71-d77c-417f-85d0-cd420f573331",
        name: "Riverpyre Verge",
        rarity: "rare",
        primary: "R",
        secondary: "U",
        unlockedBy: ["Island", "Mountain"],
    })
);

// hand-tail: {T}: Add {W}. Activate only if you control a Plains or a Swamp. (#8505)
export const bleachboneVerge = defineCard(() =>
    makeVergeLand({
        id: "52dcdabd-a186-45fe-9fee-6c0f1afeaf16",
        name: "Bleachbone Verge",
        rarity: "rare",
        primary: "B",
        secondary: "W",
        unlockedBy: ["Plains", "Swamp"],
    })
);

// hand-tail: {T}: Add {B}. Activate only if you control a Swamp or a Forest. (#8505)
export const wastewoodVerge = defineCard(() =>
    makeVergeLand({
        id: "5ceacc7d-d407-4f82-af58-9bdf8426924e",
        name: "Wastewood Verge",
        rarity: "rare",
        primary: "G",
        secondary: "B",
        unlockedBy: ["Swamp", "Forest"],
    })
);

// hand-tail: {T}: Add {G}. Activate only if you control a Forest or an Island. (#11573)
export const willowrushVerge = defineCard(() =>
    makeVergeLand({
        id: "758d93d5-3f66-4395-a928-000485396c87",
        name: "Willowrush Verge",
        rarity: "rare",
        primary: "U",
        secondary: "G",
        unlockedBy: ["Forest", "Island"],
    })
);

// hand-tail: {T}: Add {R}. Activate only if you control a Mountain or a Plains. (#14350)
export const sunbillowVerge = defineCard(() =>
    makeVergeLand({
        id: "94ed132f-b818-4dbf-9b4a-e5acb067e0a4",
        name: "Sunbillow Verge",
        rarity: "rare",
        primary: "W",
        secondary: "R",
        unlockedBy: ["Mountain", "Plains"],
    })
);
