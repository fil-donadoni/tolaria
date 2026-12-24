// Draftable-Set gate tests (ADR 0059, supersedes ADR 0056; PRD #1242). The
// per-sheet >=80% rule runs on Booster Configs written here (issue #14386):
// real implemented ids are borrowed from the checked-in LEA config only as a
// supply of cards the registry resolves, and fake ids stand for unimplemented
// ones, so no live set's completeness is pinned.
import { describe, it, expect } from "vitest";
import leaConfigJson from "../../../data/boosters/lea.json";
import { computeDraftability, dropUnimplementedCards } from "../draftable";
import { tryGetDefinition } from "../../cards";
import type { BoosterConfig } from "../boosterTypes";

const leaConfig = leaConfigJson as BoosterConfig;

// Ids the registry resolves (a supply, whatever LEA holds today).
const IMPLEMENTED_IDS = [
    ...new Set(
        Object.values(leaConfig.sheets).flatMap((sheet) =>
            Object.keys(sheet.cards)
        )
    ),
].filter((id) => tryGetDefinition(id) !== null);

function sheetOf(ids: string[]) {
    return {
        totalWeight: ids.length,
        cards: Object.fromEntries(ids.map((id) => [id, 1])),
    };
}

describe("computeDraftability (ADR 0059 — per-sheet ≥80%)", () => {
    it("a config whose every card is implemented is Draftable, every sheet at 100%", () => {
        const config: BoosterConfig = {
            setCode: "tst",
            boostersTotalWeight: 1,
            boosters: [{ contents: { common: 1, rare: 1 }, weight: 1 }],
            sheets: {
                common: sheetOf(IMPLEMENTED_IDS.slice(0, 5)),
                rare: sheetOf(IMPLEMENTED_IDS.slice(5, 8)),
            },
        };
        const result = computeDraftability(config);
        expect(result.draftable).toBe(true);
        expect(result.missingCardIds).toEqual([]);
        expect(result.sheets).toHaveLength(2);
        for (const sheet of result.sheets) {
            expect(sheet.coverage).toBe(1);
            expect(sheet.passes).toBe(true);
        }
    });

    it("a partial config is NOT Draftable, and reports the missing cards per sheet", () => {
        // 1 implemented card + 4 fake ones: 20% coverage, well under the gate.
        const fakes = ["fake1", "fake2", "fake3", "fake4"];
        const legConfig: BoosterConfig = {
            setCode: "tst",
            boostersTotalWeight: 1,
            boosters: [{ contents: { common: 1 }, weight: 1 }],
            sheets: { common: sheetOf([IMPLEMENTED_IDS[0], ...fakes]) },
        };
        const result = computeDraftability(legConfig);

        expect(result.draftable).toBe(false);
        expect([...result.missingCardIds].sort()).toEqual(fakes);
        expect(result.sheets.some((s) => !s.passes)).toBe(true);
        // Every reported id must actually be a member of the config's own
        // sheets — the reason has to point at a real gap, not noise.
        const allSheetIds = new Set(
            Object.values(legConfig.sheets).flatMap((sheet) =>
                Object.keys(sheet.cards)
            )
        );
        for (const id of result.missingCardIds) {
            expect(allSheetIds.has(id)).toBe(true);
        }
    });

    it("is mechanical, not a hand-maintained whitelist: an empty-sheets config is trivially Draftable", () => {
        const empty: BoosterConfig = {
            setCode: "tst",
            boostersTotalWeight: 1,
            boosters: [{ contents: {}, weight: 1 }],
            sheets: {},
        };
        expect(computeDraftability(empty)).toEqual({
            draftable: true,
            missingCardIds: [],
            sheets: [],
        });
    });

    it("flags a single unimplemented card by its Scryfall id", () => {
        const config: BoosterConfig = {
            setCode: "tst",
            boostersTotalWeight: 1,
            boosters: [{ contents: { common: 1 }, weight: 1 }],
            sheets: {
                common: {
                    totalWeight: 1,
                    cards: { "not-a-real-scryfall-id": 1 },
                },
            },
        };
        const result = computeDraftability(config);
        expect(result.draftable).toBe(false);
        expect(result.missingCardIds).toEqual(["not-a-real-scryfall-id"]);
        expect(result.sheets).toEqual([
            {
                sheetName: "common",
                totalCards: 1,
                missingCardIds: ["not-a-real-scryfall-id"],
                coverage: 0,
                passes: false,
            },
        ]);
    });

    it("PER-SHEET, never a per-set average: one sheet under 80% fails the whole set even though the OTHER sheet is 100% (average would be 90%)", () => {
        // 10-card "common" sheet, fully implemented (LEA commons); a
        // synthetic "rare" sheet at exactly 1 real id + 9 fake ones (10%
        // coverage). Per-set average = (10 + 1) / 20 = 55%... use numbers
        // that make the AVERAGE clear 80% while the WEAK sheet alone is not:
        // common 10/10 (100%), rare 6/10 real, 4 fake (60%) → average
        // (10+6)/20 = 80% exactly, which a per-set-average gate would admit,
        // but the per-sheet gate must still reject on the rare sheet's 60%.
        const realIds = IMPLEMENTED_IDS.slice(0, 10);
        expect(realIds.length).toBe(10);
        const rareRealIds = IMPLEMENTED_IDS.slice(10, 16);
        expect(rareRealIds.length).toBe(6);

        const config: BoosterConfig = {
            setCode: "tst",
            boostersTotalWeight: 1,
            boosters: [{ contents: { common: 1, rare: 1 }, weight: 1 }],
            sheets: {
                common: {
                    totalWeight: 10,
                    cards: Object.fromEntries(realIds.map((id) => [id, 1])),
                },
                rare: {
                    totalWeight: 10,
                    cards: {
                        ...Object.fromEntries(rareRealIds.map((id) => [id, 1])),
                        fake1: 1,
                        fake2: 1,
                        fake3: 1,
                        fake4: 1,
                    },
                },
            },
        };

        const result = computeDraftability(config);
        const commonSheet = result.sheets.find(
            (s) => s.sheetName === "common"
        )!;
        const rareSheet = result.sheets.find((s) => s.sheetName === "rare")!;
        expect(commonSheet.coverage).toBe(1);
        expect(commonSheet.passes).toBe(true);
        expect(rareSheet.coverage).toBe(0.6);
        expect(rareSheet.passes).toBe(false);
        // The whole-set average would be 80% ((10+6)/20) — a per-set-average
        // gate would admit this. The per-sheet gate must NOT.
        expect(result.draftable).toBe(false);
    });
});

describe("dropUnimplementedCards (ADR 0059)", () => {
    it("drops unimplemented ids from every sheet and renormalizes weight, read against the LIVE registry", () => {
        const config: BoosterConfig = {
            setCode: "tst",
            boostersTotalWeight: 1,
            boosters: [{ contents: { common: 2 }, weight: 1 }],
            sheets: {
                common: {
                    totalWeight: 4,
                    cards: {
                        [IMPLEMENTED_IDS[0]]: 3,
                        "not-a-real-scryfall-id": 1,
                    },
                },
            },
        };

        const { config: dropped, missingCardIds } =
            dropUnimplementedCards(config);

        expect(missingCardIds).toEqual(["not-a-real-scryfall-id"]);
        expect(dropped.sheets.common.cards).not.toHaveProperty(
            "not-a-real-scryfall-id"
        );
        expect(dropped.sheets.common.totalWeight).toBe(3);
        expect(dropped.sheets.common.cards[IMPLEMENTED_IDS[0]]).toBe(3);

        // Never mutates the input config.
        expect(config.sheets.common.cards).toHaveProperty(
            "not-a-real-scryfall-id"
        );
    });

    it("is a no-op on a fully-implemented config", () => {
        const config: BoosterConfig = {
            setCode: "tst",
            boostersTotalWeight: 1,
            boosters: [{ contents: { common: 1 }, weight: 1 }],
            sheets: { common: sheetOf(IMPLEMENTED_IDS.slice(0, 5)) },
        };
        const { config: dropped, missingCardIds } =
            dropUnimplementedCards(config);
        expect(missingCardIds).toEqual([]);
        expect(dropped).toEqual(config);
    });
});
