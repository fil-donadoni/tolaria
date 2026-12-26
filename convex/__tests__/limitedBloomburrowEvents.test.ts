// Bloomburrow Pack Source (issue #14676): the first set drafted from Play
// Boosters. Creating a Draft and a Sealed event by its key, then dealing them
// through the real engine, opens 14-card packs off its real sheets.
import { describe, it, expect } from "vitest";
import { buildPool, validateDeck } from "../formats";
import { resolveCardMeta, resolveSheetCardMeta } from "../limitedCardMeta";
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
        const guests = new Set<number>();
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
            // A Special Guest takes the place of a common.
            const { specialGuest = 0 } = slots;
            guests.add(specialGuest);
            expect(slots).toEqual({
                common: 7 - specialGuest,
                ...(specialGuest > 0 && { specialGuest }),
                uncommon: 3,
                rareMythicWithShowcase: 1,
                wildcard: 1,
                foil: 1,
                land: 1,
            });
        }
        // Every kind of recipe is dealt.
        expect([...landSheets].sort()).toEqual(["foilLand", "land"]);
        expect([...guests].sort()).toEqual([0, 1]);
    });

    it("deals the Special Guests 15 packs in 1000, each of the ten as likely", () => {
        const weight = (land: string) =>
            config.boosters
                .filter((b) => b.contents.specialGuest && b.contents[land])
                .map((b) => b.weight);
        expect(config.boostersTotalWeight).toBe(1000);
        expect(weight("land")).toEqual([12]);
        expect(weight("foilLand")).toEqual([3]);
        expect(Object.values(config.sheets.specialGuest.cards)).toEqual(
            Array(10).fill(1)
        );
    });

    it("a Special Guest keeps its own print, and a deck of them is legal (issue #14789)", () => {
        const guests = Object.keys(config.sheets.specialGuest.cards);
        const pack = generateBooster(
            {
                ...config,
                boosters: config.boosters.filter(
                    (b) => b.contents.specialGuest
                ),
                boostersTotalWeight: 15,
            },
            makeRng(1)
        );
        const dealt = pack.find((c) => c.sheet === "specialGuest")!;
        expect(guests).toContain(dealt.scryfallId);
        const cards = guests.flatMap((cardId) => {
            const meta = resolveCardMeta(cardId)!;
            // The print is a reprint: shown by its id, played by its Card ID.
            expect(meta.cardId).not.toBe(cardId);
            return Array.from({ length: 4 }, () => ({
                cardId,
                cardName: meta.cardName,
            }));
        });
        expect(
            validateDeck(
                {
                    cards,
                    format: "limited",
                    limitedEventId: "event-1",
                    limitedSeatId: "seat-1",
                },
                "limited",
                resolveSheetCardMeta,
                undefined,
                () => buildPool(cards, resolveSheetCardMeta)
            ).reasons
        ).toEqual([]);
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
