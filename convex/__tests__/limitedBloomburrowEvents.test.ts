// Bloomburrow Pack Source (issue #14676): the first set drafted from Play
// Boosters. Creating a Draft and a Sealed event by its key, then dealing them
// through the real engine, opens 14-card packs off its real sheets.
import { describe, it, expect } from "vitest";
import { resolveCardMeta } from "../limitedCardMeta";
import { makeRng } from "../gre/rng";
import { generateBooster } from "../limited/boosterGenerator";
import { computeDraftability } from "../limited/draftable";
import { startDraft } from "../limited/draftEngine";
import {
    buildEmptySeats,
    fillBotSeats,
    generateSealedPools,
} from "../limited/eventLogic";
import {
    getBoosterConfig,
    getRuntimeBoosterConfig,
    listPackSources,
} from "../limited/registry";
import { createEventDoc } from "./createLimitedEvent.fixture";

const PACK_SIZE = 14;
const SEALED_BOOSTERS = 6;
const config = getBoosterConfig("blb")!;
const sheetIds = new Set(
    Object.values(config.sheets).flatMap((sheet) => Object.keys(sheet.cards))
);

describe("Bloomburrow Pack Source (issue #14676)", () => {
    it("is listed, Draftable for both event types, with every sheet at 100%", () => {
        const source = listPackSources().find((s) => s.key === "blb")!;
        expect(source).toMatchObject({
            name: "Bloomburrow",
            draftable: true,
            draftOnly: false,
        });
        expect(computeDraftability(config).missingCardIds).toEqual([]);
    });

    it("every pack holds the 14 cards of a Play Booster, slot by slot", () => {
        const landSheets = new Set<string>();
        for (let seed = 0; seed < 200; seed++) {
            const pack = generateBooster(config, makeRng(seed));
            expect(pack).toHaveLength(PACK_SIZE);
            const slots: Record<string, number> = {};
            for (const { sheet } of pack) {
                const isLand = sheet === "land" || sheet === "foilLand";
                if (isLand) landSheets.add(sheet);
                const slot = isLand ? "land" : sheet;
                slots[slot] = (slots[slot] ?? 0) + 1;
            }
            expect(slots).toEqual({
                common: 7,
                uncommon: 3,
                rareMythicWithShowcase: 1,
                wildcard: 1,
                foil: 1,
                land: 1,
            });
        }
        // Both recipes are dealt.
        expect([...landSheets].sort()).toEqual(["foilLand", "land"]);
    });

    it("a Draft created by its key deals one pack of the set to every seat", async () => {
        const { packSlots } = await createEventDoc({
            type: "draft",
            seatCount: 8,
            packSource: "blb",
        });
        expect(packSlots).toEqual(["blb", "blb", "blb"]);
        const { seats } = startDraft(
            fillBotSeats(buildEmptySeats(8)),
            packSlots,
            14676,
            getRuntimeBoosterConfig,
            resolveCardMeta
        );
        expect(seats).toHaveLength(8);
        for (const seat of seats) {
            expect(seat.currentPack).toHaveLength(PACK_SIZE);
            for (const card of seat.currentPack!)
                expect(sheetIds.has(card.scryfallId)).toBe(true);
        }
    });

    it("a Sealed event created by its key deals six packs of the set to every seat, each card resolved", async () => {
        const { packSlots } = await createEventDoc({
            type: "sealed",
            seatCount: 2,
            packSource: "blb",
        });
        expect(packSlots).toEqual(["blb"]);
        const seats = generateSealedPools(
            fillBotSeats(buildEmptySeats(2)),
            packSlots,
            SEALED_BOOSTERS,
            getRuntimeBoosterConfig,
            resolveCardMeta,
            makeRng(14676)
        );
        for (const seat of seats) {
            expect(seat.pool).toHaveLength(SEALED_BOOSTERS * PACK_SIZE);
            for (const card of seat.pool!) {
                expect(sheetIds.has(card.scryfallId)).toBe(true);
                expect(card.cardName).not.toBe(card.scryfallId);
            }
        }
    });
});
