// Pick Rating file format guard tests (issue #1117, ADR 0054/0055's Pick
// Rating layer). Mirrors `botDrafter.test.ts`'s discipline: pure functions,
// deterministic, no convex-test harness needed. The rules run on fixtures
// written here (issue #14386); the checked-in files are only asked the rules
// that must hold whatever they contain (every entry valid, lookups agree with
// the file) — no card name, count or rating of a live list is pinned.
import { describe, it, expect } from "vitest";
import { getBoosterConfig } from "../registry";
import { CUBE_SOURCE_KEY } from "../cube";
import { resolveCardName } from "../../cards";
import {
    getPickRating,
    getPickRatingByCardId,
    getPickRatingFile,
    getScopeMedianRating,
    medianRatingOf,
    readPickRating,
    readRatingFrom,
    PICK_RATING_EMPTY_SCOPE_FALLBACK,
    isValidRating,
    PICK_RATING_MAX,
    PICK_RATING_MIN,
    validateCubePickRatingFile,
    validatePickRatingFile,
    type PickRatingFile,
} from "../pickRatings";
import type { BoosterConfig } from "../boosterTypes";

// A made-up set whose sheet holds real, implemented ids (taken from whatever
// the LEA config holds — the test names none of them).
const leaConfig = getBoosterConfig("lea")!;
const REAL_IDS = Object.values(leaConfig.sheets)
    .flatMap((sheet) => Object.keys(sheet.cards))
    .filter((id) => resolveCardName(id) !== null)
    .slice(0, 4);
const [ID_A, ID_B, ID_C] = REAL_IDS;
const FIXTURE_CONFIG: BoosterConfig = {
    setCode: "tst",
    boostersTotalWeight: 1,
    boosters: [{ contents: { common: 1 }, weight: 1 }],
    sheets: {
        common: {
            totalWeight: 3,
            cards: { [ID_A]: 1, [ID_B]: 1, [ID_C]: 1 },
        },
    },
};

describe("checked-in Pick Rating files hold the format, whatever they contain", () => {
    it.each(["lea", "blb"])(
        "every checked-in %s rating resolves to a card of the set and is in bounds",
        (scope) => {
            const file = getPickRatingFile(scope)!;
            expect(file.setCode).toBe(scope);
            const result = validatePickRatingFile(
                file,
                getBoosterConfig(scope)!
            );
            expect(result.errors).toEqual([]);
            expect(result.valid).toBe(true);
        }
    );

    it("every checked-in Vintage Cube rating resolves to a pool card and is in bounds", () => {
        const cubeRatings = getPickRatingFile(CUBE_SOURCE_KEY)!;
        expect(cubeRatings.setCode).toBe(CUBE_SOURCE_KEY);
        const result = validateCubePickRatingFile(cubeRatings);
        expect(result.errors).toEqual([]);
        expect(result.valid).toBe(true);
    });

    it("getPickRating and getPickRatingByCardId read back exactly what each checked-in file holds", () => {
        for (const scope of ["lea", "blb", CUBE_SOURCE_KEY]) {
            const file = getPickRatingFile(scope)!;
            for (const [cardId, rating] of Object.entries(file.ratings)) {
                expect(getPickRating(scope, cardId)).toBe(rating);
                expect(getPickRatingByCardId(cardId)).not.toBeNull();
            }
        }
    });

    it("a card id no file rates falls back to `null` (unrated)", () => {
        expect(getPickRating("lea", "not-a-rated-card-id")).toBeNull();
        expect(
            getPickRating(CUBE_SOURCE_KEY, "not-a-rated-card-id")
        ).toBeNull();
        expect(getPickRatingByCardId("not-a-real-card-id")).toBeNull();
    });
});

describe("getPickRatingFile / getPickRating (a Draftable Set without a ratings file)", () => {
    it("returns null for a set code with no checked-in Pick Rating file", () => {
        expect(getPickRatingFile("madeupset")).toBeNull();
        expect(getPickRating("madeupset", "any-card-id")).toBeNull();
    });

    it("is case-insensitive on the set code, like `registry.ts`'s `getBoosterConfig`", () => {
        const file = getPickRatingFile(CUBE_SOURCE_KEY);
        expect(file).not.toBeNull();
        expect(getPickRatingFile(CUBE_SOURCE_KEY.toUpperCase())).toBe(file);
    });
});

describe("a reprint is rated under its Card ID, never its Print ID (issue #14752)", () => {
    // A sheet lists the PRINT; `printCardIds` names the card. The Bot looks a
    // rating up by Card ID, so that is the only key a file may use.
    const reprintConfig: BoosterConfig = {
        ...FIXTURE_CONFIG,
        sheets: {
            common: { totalWeight: 2, cards: { "tst-print": 1, [ID_B]: 1 } },
        },
        printCardIds: { "tst-print": ID_A },
    };

    it("accepts the Card ID of a print on a sheet", () => {
        const result = validatePickRatingFile(
            { setCode: "tst", ratings: { [ID_A]: 3 } },
            reprintConfig
        );
        expect(result.errors).toEqual([]);
    });

    it("refuses the Print ID, which no lookup would ever read", () => {
        const result = validatePickRatingFile(
            { setCode: "tst", ratings: { "tst-print": 3 } },
            reprintConfig
        );
        expect(result.valid).toBe(false);
    });
});

describe("validatePickRatingFile — negative cases (issue #1117 acceptance: 'scale bounds enforced by a guard test')", () => {
    it("flags a cardId absent from the set's Booster Config sheets", () => {
        const badFile: PickRatingFile = {
            setCode: "tst",
            ratings: { "not-a-tst-card": 3 },
        };
        const result = validatePickRatingFile(badFile, FIXTURE_CONFIG);
        expect(result.valid).toBe(false);
        expect(result.errors.some((e) => e.includes("does not resolve"))).toBe(
            true
        );
    });

    it("flags a rating above PICK_RATING_MAX", () => {
        const badFile: PickRatingFile = {
            setCode: "tst",
            ratings: { [ID_A]: PICK_RATING_MAX + 1 },
        };
        const result = validatePickRatingFile(badFile, FIXTURE_CONFIG);
        expect(result.valid).toBe(false);
        expect(result.errors.some((e) => e.includes("out of bounds"))).toBe(
            true
        );
    });

    it("flags a rating below PICK_RATING_MIN", () => {
        const badFile: PickRatingFile = {
            setCode: "tst",
            ratings: { [ID_A]: PICK_RATING_MIN - 1 },
        };
        const result = validatePickRatingFile(badFile, FIXTURE_CONFIG);
        expect(result.valid).toBe(false);
        expect(result.errors.some((e) => e.includes("out of bounds"))).toBe(
            true
        );
    });

    it("flags a non-finite rating (NaN/Infinity smuggled in by a hand edit)", () => {
        const badFile: PickRatingFile = {
            setCode: "tst",
            ratings: { [ID_A]: Number.POSITIVE_INFINITY },
        };
        const result = validatePickRatingFile(badFile, FIXTURE_CONFIG);
        expect(result.valid).toBe(false);
    });

    it("accepts a fractional rating within bounds (Draftmancer-style granularity)", () => {
        const okFile: PickRatingFile = {
            setCode: "tst",
            ratings: { [ID_A]: 3.5 },
        };
        const result = validatePickRatingFile(okFile, FIXTURE_CONFIG);
        expect(result.valid).toBe(true);
        expect(result.errors).toEqual([]);
    });
});

describe("validateCubePickRatingFile — against a pool written in the test", () => {
    const POOL = ["pool-a", "pool-b"];

    it("accepts ratings of pool cards, flags a card outside the pool and an out-of-bounds value", () => {
        expect(
            validateCubePickRatingFile(
                { setCode: "tst", ratings: { "pool-a": 1, "pool-b": 5 } },
                POOL
            ).valid
        ).toBe(true);
        const outside = validateCubePickRatingFile(
            { setCode: "tst", ratings: { "pool-z": 1 } },
            POOL
        );
        expect(outside.valid).toBe(false);
        expect(outside.errors[0]).toContain("does not resolve");
        const bounds = validateCubePickRatingFile(
            { setCode: "tst", ratings: { "pool-a": PICK_RATING_MAX + 1 } },
            POOL
        );
        expect(bounds.valid).toBe(false);
        expect(bounds.errors[0]).toContain("out of bounds");
    });
});

describe("isValidRating (issue #1297, PRD #1296): the single bounds-check authority shared by the seed-file guard AND the future setCardRating write path", () => {
    it("accepts the bounds and every fractional value between them", () => {
        expect(isValidRating(PICK_RATING_MIN)).toBe(true);
        expect(isValidRating(PICK_RATING_MAX)).toBe(true);
        expect(isValidRating(2.5)).toBe(true);
    });

    it("rejects out-of-bounds numbers", () => {
        expect(isValidRating(PICK_RATING_MIN - 0.01)).toBe(false);
        expect(isValidRating(PICK_RATING_MAX + 0.01)).toBe(false);
    });

    it("rejects non-finite numbers", () => {
        expect(isValidRating(Number.NaN)).toBe(false);
        expect(isValidRating(Number.POSITIVE_INFINITY)).toBe(false);
        expect(isValidRating(Number.NEGATIVE_INFINITY)).toBe(false);
    });

    it("rejects a non-number value smuggled in by a hand edit / bad client payload", () => {
        expect(isValidRating("3" as unknown)).toBe(false);
        expect(isValidRating(null)).toBe(false);
        expect(isValidRating(undefined)).toBe(false);
    });
});

describe("readPickRating — median fallback for an unrated card (issue #7652)", () => {
    // Coverage of the pool is `check:cube-ratings`'s job on the PR adding the
    // card (issue #7629); an unrated pool card reads the scope median here.
    const FIXTURE: PickRatingFile = {
        setCode: "tst",
        ratings: { rated: 5, low: 1, mid: 2, junk: Number.NaN },
    };

    it("a rated card reads its own value with fallback: false", () => {
        expect(readRatingFrom(FIXTURE, "rated")).toEqual({
            rating: 5,
            fallback: false,
        });
    });

    it("an unrated card reads the median of the valid hand ratings with fallback: true", () => {
        // valid values 1, 2, 5 (the NaN is ignored) -> median 2
        expect(medianRatingOf(FIXTURE)).toBe(2);
        expect(readRatingFrom(FIXTURE, "unrated-pool-card")).toEqual({
            rating: 2,
            fallback: true,
        });
    });

    it("an even count reads the mean of the two middle values", () => {
        expect(
            medianRatingOf({
                setCode: "tst",
                ratings: { a: 1, b: 2, c: 4, d: 5 },
            })
        ).toBe(3);
    });

    it("an empty or absent scope reads the documented constant", () => {
        expect(PICK_RATING_EMPTY_SCOPE_FALLBACK).toBe(2.5);
        expect(medianRatingOf(null)).toBe(PICK_RATING_EMPTY_SCOPE_FALLBACK);
        expect(medianRatingOf({ setCode: "tst", ratings: {} })).toBe(
            PICK_RATING_EMPTY_SCOPE_FALLBACK
        );
        expect(readPickRating("madeupset", "any-card")).toEqual({
            rating: PICK_RATING_EMPTY_SCOPE_FALLBACK,
            fallback: true,
        });
    });

    it("the registry-backed read agrees with the checked-in file, whatever it holds", () => {
        const file = getPickRatingFile(CUBE_SOURCE_KEY)!;
        for (const [cardId, rating] of Object.entries(file.ratings)) {
            expect(readPickRating(CUBE_SOURCE_KEY, cardId)).toEqual({
                rating,
                fallback: false,
            });
        }
        expect(readPickRating(CUBE_SOURCE_KEY, "unrated-pool-card")).toEqual({
            rating: getScopeMedianRating(CUBE_SOURCE_KEY),
            fallback: true,
        });
    });
});
