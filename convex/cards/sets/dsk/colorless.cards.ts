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

// Ghost Vacuum — {1} Artifact. Two linked abilities (CR 607.2a): "{T}: Exile
// target card from a graveyard" stamps `exiledBySourceId` (`linkToSource`), and
// "{6}, {T}, Sacrifice this artifact: Put each creature card exiled with this
// artifact onto the battlefield under your control with a flying counter on it.
// Each of them is a 1/1 Spirit in addition to its other types. Activate only as
// a sorcery." returns the pile through the linked-pile batch (issue #14785):
// `filter` narrows it to creature cards, `controller` is "under your control"
// (CR 110.2), `entersWithCounters` the flying counter (CR 122.6) and
// `entersAlsoAs` the Spirit stamp (CR 205.1b, base P/T CR 613.4b). The pile is
// keyed to the source's instance id, so sacrificing it as a cost (CR 602.2b)
// does not lose it. Sorcery timing is CR 602.5d via `sorcerySpeedOnly`.
// hand-tail: {6}, {T}, Sacrifice this artifact: Put each creature card exiled with this artifact onto the battlefield under your control with a flying counter on it. Each of them is a 1/1 Spirit in addition to its other types. Activate only as a sorcery. (#14341)
export const ghostVacuum = defineCard(() => ({
    id: "abf254c0-7c3c-4b68-8b3e-4ae444baa886",
    name: "Ghost Vacuum",
    rarity: "rare",
    oracleText:
        "{T}: Exile target card from a graveyard.\n{6}, {T}, Sacrifice this artifact: Put each creature card exiled with this artifact onto the battlefield under your control with a flying counter on it. Each of them is a 1/1 Spirit in addition to its other types. Activate only as a sorcery.",
    manaCost: { generic: 1 },
    types: ["Artifact"],
    subtypes: [],
    activatedAbilities: [
        {
            id: "ghost-vacuum-exile",
            oracleText: "{T}: Exile target card from a graveyard.",
            cost: { tap: true },
            useStack: true,
            targetRequirement: {
                type: "card",
                count: 1,
                zone: "graveyard",
                controller: "any",
            },
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "exile",
                    linkToSource: true,
                },
            ],
        },
        {
            id: "ghost-vacuum-return",
            oracleText:
                "{6}, {T}, Sacrifice this artifact: Put each creature card exiled with this artifact onto the battlefield under your control with a flying counter on it. Each of them is a 1/1 Spirit in addition to its other types. Activate only as a sorcery.",
            cost: { mana: { generic: 6 }, tap: true, sacrifice: true },
            sorcerySpeedOnly: true,
            useStack: true,
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "exiledWithSource",
                        filter: { type: "Creature" },
                    },
                    simultaneous: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            from: "exile",
                            to: "battlefield",
                            controller: "controller",
                            entersWithCounters: { flying: 1 },
                            entersAlsoAs: {
                                subtypes: ["Spirit"],
                                basePower: 1,
                                baseToughness: 1,
                            },
                        },
                    ],
                },
            ],
        },
    ],
}));
