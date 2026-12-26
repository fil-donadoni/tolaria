// dsk (Duskmourn: House of Horror) — colorless cards (ADR 0043 colour
// split). Modern Scryfall oracle text is authoritative (ADR 0004). Lands and
// colourless artifacts (no coloured cost) live here per the colour-split
// convention.

import { defineCard } from "../../types";
import { makeVergeLand } from "../../abilities";

// The DSK "Verge" cycle — see `makeVergeLand` in
// `convex/cards/abilities/index.ts` for the shared board-conditional
// second-ability shape. Vintage Cube free tranche (issue #675, ADR 0041).
// hand-tail: {T}: Add {G}. Activate only if you control a Mountain or a Forest. (#8505)
export const thornspireVerge = defineCard(() =>
    makeVergeLand({
        id: "7e1cdc03-6faa-4138-9a52-caafbe34fb59",
        name: "Thornspire Verge",
        rarity: "rare",
        primary: "R",
        secondary: "G",
        unlockedBy: ["Mountain", "Forest"],
    })
);

// hand-tail: {T}: Add {R}. Activate only if you control a Swamp or a Mountain. (#8505)
export const blazemireVerge = defineCard(() =>
    makeVergeLand({
        id: "d151c8e2-d715-470d-868a-f45191db9fa0",
        name: "Blazemire Verge",
        rarity: "rare",
        primary: "B",
        secondary: "R",
        unlockedBy: ["Swamp", "Mountain"],
    })
);

// hand-tail: {T}: Add {B}. Activate only if you control an Island or a Swamp. (#10579)
export const gloomlakeVerge = defineCard(() =>
    makeVergeLand({
        id: "83f510b7-4cbd-4883-9c26-c8824bc668ac",
        name: "Gloomlake Verge",
        rarity: "rare",
        primary: "U",
        secondary: "B",
        unlockedBy: ["Island", "Swamp"],
    })
);

// hand-tail: {T}: Add {U}. Activate only if you control a Plains or an Island. (#14308)
export const floodfarmVerge = defineCard(() =>
    makeVergeLand({
        id: "d53ed0db-1199-44b3-8eda-8189dfcf53d1",
        name: "Floodfarm Verge",
        rarity: "rare",
        primary: "W",
        secondary: "U",
        unlockedBy: ["Plains", "Island"],
    })
);
