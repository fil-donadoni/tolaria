// Pool-scoped deckbuilding: Basic land resolution (PRD #1107 story 18, ADR
// 0054/0055, issue #1111). Uses real LEA registry ids (mirrors
// `src/lib/__tests__/deckTypes.test.ts`'s pattern) so this exercises the real
// card registry, not a stub.
import { describe, it, expect } from "vitest";
import type { LimitedPoolCard } from "@convex/limited/eventTypes";
import {
    addManualColumn,
    createColumnLayout,
    pinCardToColumn,
    remapPinKeys,
    resolveColumnLayout,
    type ColumnLayoutAdapter,
} from "@convex/deckLayout";
import {
    applyBasicLandArtPreference,
    basicLandArtCardIdsToRemap,
    clearLegacyBasicLandArt,
    countBasicLandCopies,
    findBasicLandRemovalIndex,
    isBasicLandCardId,
    legacyBasicLandArt,
    legalBasicLandPrintings,
    planBasicLandArtMigration,
    resolveBasicLandCardIds,
    resolveCanonicalBasicLandCardIds,
    rewriteBasicLandArt,
    rewriteBasicLandArtInDeck,
} from "../basicLands";
import { saveBasicLandPrintId } from "~/lib/deckViewPrefs";

const BOLT_LEA = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a";
const PLAINS = "b1623d57-4729-4796-b3f7-f1837a05c6ed";
const ISLAND = "90a57c0e-fa61-45ef-955d-d296403967d5";
const SWAMP = "6176936d-72e2-4205-8871-4c5a4f1cb2d8";
const MOUNTAIN = "eace2c85-976c-425e-9800-5a6ccbd91b56";
const FOREST = "6f1c8cb0-38eb-408b-94e8-16db83999b3b";
// A real LEB Mountain PRINT id — a different id for the same definition.
const LEB_MOUNTAIN_PRINT = "7af9c715-8d72-4eae-b412-fc89138ff588";
// A real ICE Mountain PRINT id — used to exercise a printing that's a real
// registry entry but illegal under a Format that doesn't allow `ice`.
const ICE_MOUNTAIN_PRINT = "4ecf39c3-3b5f-4263-a7b5-9881bded3494";

// `cardPrints` rows of Mountain (issue #5106) — the table never holds the
// definition's own LEA printing, so these are the 14 others of the 15 the
// art grid shows: `lea×1, leb×3, ice×1, 2ed×3, 3ed×3, 4ed×3` plus the home one.
const MOUNTAIN_ROW_SETS = [
    "lea",
    "leb",
    "leb",
    "leb",
    "ice",
    "2ed",
    "2ed",
    "2ed",
    "3ed",
    "3ed",
    "3ed",
    "4ed",
    "4ed",
    "4ed",
];
const MOUNTAIN_ROWS = MOUNTAIN_ROW_SETS.map((set, i) => ({
    // The two real ids the preference tests below pin keep their own Set.
    printId: set === "ice" ? ICE_MOUNTAIN_PRINT : `mountain-print-${i}-${set}`,
    cardId: MOUNTAIN,
    set,
}));
const LEB_MOUNTAIN_ROW = {
    printId: LEB_MOUNTAIN_PRINT,
    cardId: MOUNTAIN,
    set: "leb",
};
const PREFERENCE_ROWS = [
    LEB_MOUNTAIN_ROW,
    MOUNTAIN_ROWS.find((r) => r.set === "ice")!,
];

function poolCard(cardId: string, cardName = cardId): LimitedPoolCard {
    return { scryfallId: cardId, cardId, cardName };
}

/** Manual in-memory `Storage` mock — mirrors the pattern established by
 *  `src/lib/__tests__/deckViewPrefs.test.ts` (a `Map` behind the `Storage`
 *  interface) rather than the real jsdom global. */
function makeStorage(): Storage {
    const map = new Map<string, string>();
    return {
        get length() {
            return map.size;
        },
        clear: () => map.clear(),
        getItem: (key: string) => map.get(key) ?? null,
        key: (i: number) => Array.from(map.keys())[i] ?? null,
        removeItem: (key: string) => {
            map.delete(key);
        },
        setItem: (key: string, value: string) => {
            map.set(key, value);
        },
    };
}

describe("isBasicLandCardId", () => {
    it("is true for a Basic land, false for a nonbasic card", () => {
        expect(isBasicLandCardId(MOUNTAIN)).toBe(true);
        expect(isBasicLandCardId(BOLT_LEA)).toBe(false);
    });

    it("is false for an unresolvable id", () => {
        expect(isBasicLandCardId("not-a-real-card")).toBe(false);
    });
});

describe("resolveBasicLandCardIds (issue #1111/#1576: unlimited basics — pool printing preferred, catalogue fallback always available)", () => {
    it("prefers the Pool-sourced printing for a subtype the Pool opened", () => {
        const pool = [
            poolCard(BOLT_LEA, "Lightning Bolt"),
            poolCard(MOUNTAIN, "Mountain"),
            poolCard(FOREST, "Forest"),
        ];
        const result = resolveBasicLandCardIds(pool);
        expect(result.Mountain).toBe(MOUNTAIN);
        expect(result.Forest).toBe(FOREST);
        // Never opened in this Pool — falls back to the catalogue's own
        // canonical printing rather than staying null (issue #1576).
        expect(result.Plains).toBe(PLAINS);
        expect(result.Island).toBe(ISLAND);
        expect(result.Swamp).toBe(SWAMP);
    });

    it("resolves all five subtypes from the catalogue for a Pool with no basics at all (e.g. Vintage Cube, issue #1576)", () => {
        const result = resolveBasicLandCardIds([poolCard(BOLT_LEA)]);
        expect(result).toEqual({
            Plains: PLAINS,
            Island: ISLAND,
            Swamp: SWAMP,
            Mountain: MOUNTAIN,
            Forest: FOREST,
        });
        expect(Object.values(result).every((v) => v !== null)).toBe(true);
    });

    it("resolves all five subtypes from the catalogue for an empty Pool", () => {
        const result = resolveBasicLandCardIds([]);
        expect(Object.values(result).every((v) => v !== null)).toBe(true);
    });

    it("picks the FIRST matching copy — repeats of the same subtype don't change the resolved id", () => {
        const pool = [
            poolCard(MOUNTAIN, "Mountain"),
            poolCard(MOUNTAIN, "Mountain"),
        ];
        const result = resolveBasicLandCardIds(pool);
        expect(result.Mountain).toBe(MOUNTAIN);
    });
});

describe("resolveCanonicalBasicLandCardIds (issue #1627: Constructed has no Pool)", () => {
    it("resolves every subtype to the catalogue's canonical printing, unconditionally", () => {
        expect(resolveCanonicalBasicLandCardIds()).toEqual({
            Plains: PLAINS,
            Island: ISLAND,
            Swamp: SWAMP,
            Mountain: MOUNTAIN,
            Forest: FOREST,
        });
    });
});

describe("countBasicLandCopies (issue #1627: the bar's per-subtype Maindeck counter)", () => {
    it("counts copies of each Basic subtype and ignores non-Basic cards", () => {
        const cards = [
            { cardId: MOUNTAIN },
            { cardId: MOUNTAIN },
            { cardId: MOUNTAIN },
            { cardId: FOREST },
            { cardId: BOLT_LEA },
        ];
        expect(countBasicLandCopies(cards)).toEqual({
            Plains: 0,
            Island: 0,
            Swamp: 0,
            Mountain: 3,
            Forest: 1,
        });
    });

    it("returns all-zero counts for an empty or all-nonbasic Maindeck", () => {
        expect(countBasicLandCopies([])).toEqual({
            Plains: 0,
            Island: 0,
            Swamp: 0,
            Mountain: 0,
            Forest: 0,
        });
        expect(countBasicLandCopies([{ cardId: BOLT_LEA }])).toEqual({
            Plains: 0,
            Island: 0,
            Swamp: 0,
            Mountain: 0,
            Forest: 0,
        });
    });

    it("ignores an unresolvable cardId rather than throwing", () => {
        expect(() =>
            countBasicLandCopies([{ cardId: "not-a-real-card" }])
        ).not.toThrow();
        expect(countBasicLandCopies([{ cardId: "not-a-real-card" }])).toEqual({
            Plains: 0,
            Island: 0,
            Swamp: 0,
            Mountain: 0,
            Forest: 0,
        });
    });
});

// The remove half of the bar (issue #1627, PR #2320 review B1/NB1). Its whole
// job is to be the EXACT inverse of `countBasicLandCopies` above: whatever
// that function counted, this function must be able to take out.
describe("findBasicLandRemovalIndex", () => {
    it("matches by SUBTYPE, so a non-canonical PRINTING of the same basic is removable", () => {
        // The search grid adds by print id; the registry no longer resolves a
        // Print ID (issue #4121), so the entry's `definitionId` names the
        // Mountain definition — which is why the counter sees it and a
        // `cardId === MOUNTAIN` match did not.
        const cards = [{ cardId: LEB_MOUNTAIN_PRINT, definitionId: MOUNTAIN }];
        expect(countBasicLandCopies(cards).Mountain).toBe(1);
        expect(findBasicLandRemovalIndex(cards, "Mountain")).toBe(0);
    });

    it("classifies a Pool printing carrying only its cardName (no definitionId)", () => {
        const cards = [{ cardId: LEB_MOUNTAIN_PRINT, cardName: "Mountain" }];
        expect(countBasicLandCopies(cards).Mountain).toBe(1);
        expect(findBasicLandRemovalIndex(cards, "Mountain")).toBe(0);
    });

    it("never crosses subtypes, and returns -1 when the zone holds none", () => {
        const cards = [{ cardId: PLAINS }, { cardId: BOLT_LEA }];
        expect(findBasicLandRemovalIndex(cards, "Mountain")).toBe(-1);
        expect(findBasicLandRemovalIndex([], "Plains")).toBe(-1);
        expect(findBasicLandRemovalIndex(cards, "Plains")).toBe(0);
    });

    it("prefers an UNPINNED copy over a pinned Pool copy (NB1: a bar remove must never strand a recorded Column)", () => {
        const cards = [
            { cardId: MOUNTAIN, pinKey: "0" },
            { cardId: LEB_MOUNTAIN_PRINT, definitionId: MOUNTAIN },
        ];
        expect(findBasicLandRemovalIndex(cards, "Mountain")).toBe(1);
    });

    it("scans from the END among unpinned copies — the most recently added one is the one given back", () => {
        const cards = [
            { cardId: MOUNTAIN },
            { cardId: BOLT_LEA },
            { cardId: MOUNTAIN },
        ];
        expect(findBasicLandRemovalIndex(cards, "Mountain")).toBe(2);
    });

    it("falls back to the last pinned copy when every copy is Pool-pinned", () => {
        const cards = [
            { cardId: MOUNTAIN, pinKey: "0" },
            { cardId: MOUNTAIN, pinKey: "1" },
        ];
        expect(findBasicLandRemovalIndex(cards, "Mountain")).toBe(1);
    });

    it("an explicitly named copy always wins — a TAP on a tile removes that tile, pinned or not", () => {
        const cards = [{ cardId: MOUNTAIN, pinKey: "0" }, { cardId: MOUNTAIN }];
        expect(findBasicLandRemovalIndex(cards, "Mountain", "0")).toBe(0);
    });
});

// The basic-land art picker (issue #1629, ADR 0075 § "Basic-land art"). Real
// registry printings — Mountain has 15 in the catalogue, distributed
// `lea×2, leb×3, ice×1, 2ed×3, 3ed×3, 4ed×3` (verified against
// `convex/cards/sets/**/colorless.ts`) — so the exact counts below are load-
// bearing, not arbitrary.
describe("legalBasicLandPrintings (issue #1629 AC2/AC3, table-backed #5106)", () => {
    it("offers the definition's own printing first, then every row of the subtype's Card ID", () => {
        const printings = legalBasicLandPrintings(
            "Mountain",
            MOUNTAIN_ROWS,
            null
        );
        expect(printings).toHaveLength(15);
        expect(printings[0]).toEqual({ printId: MOUNTAIN, setCode: "lea" });
        expect(printings.map((p) => p.setCode).sort()).toEqual(
            [
                "lea",
                "lea",
                "leb",
                "leb",
                "leb",
                "ice",
                "2ed",
                "2ed",
                "2ed",
                "3ed",
                "3ed",
                "3ed",
                "4ed",
                "4ed",
                "4ed",
            ].sort()
        );
    });

    it("drops a row that belongs to a DIFFERENT Card ID", () => {
        const stray = { printId: "forest-print", cardId: FOREST, set: "lea" };
        expect(
            legalBasicLandPrintings("Mountain", [stray], null).map(
                (p) => p.printId
            )
        ).toEqual([MOUNTAIN]);
    });

    it("narrows to the Format's allowed sets", () => {
        const printings = legalBasicLandPrintings("Mountain", MOUNTAIN_ROWS, [
            "lea",
            "leb",
        ]);
        expect(printings).toHaveLength(5); // home + 1 lea row + 3 leb
        expect(
            printings.every((p) => p.setCode === "lea" || p.setCode === "leb")
        ).toBe(true);
    });

    it("returns an empty grid when the Format allows none of the subtype's sets", () => {
        expect(
            legalBasicLandPrintings("Mountain", MOUNTAIN_ROWS, ["rtr"])
        ).toEqual([]);
    });
});

describe("applyBasicLandArtPreference (issue #1629 AC7/AC8: stored preference → Pool → catalogue precedence)", () => {
    it("a legal stored preference overrides the base resolution", () => {
        const base = resolveCanonicalBasicLandCardIds();
        const result = applyBasicLandArtPreference(
            base,
            { Mountain: LEB_MOUNTAIN_PRINT },
            null,
            PREFERENCE_ROWS
        );
        expect(result.Mountain).toBe(LEB_MOUNTAIN_PRINT);
        // Every other subtype is untouched.
        expect(result.Plains).toBe(base.Plains);
        expect(result.Forest).toBe(base.Forest);
    });

    it("a preference illegal under the deck's Format falls back silently to the base resolution (AC8)", () => {
        const base = resolveCanonicalBasicLandCardIds();
        const result = applyBasicLandArtPreference(
            base,
            { Mountain: ICE_MOUNTAIN_PRINT },
            ["lea", "leb"], // ice not allowed
            PREFERENCE_ROWS
        );
        expect(result.Mountain).toBe(base.Mountain);
    });

    it("a stored printing whose row has not loaded yet is kept while loading, and falls back when loaded without it (#5106)", () => {
        const base = resolveCanonicalBasicLandCardIds();
        const pref = { Mountain: LEB_MOUNTAIN_PRINT };
        // Loaded, no row for it: stale, falls back.
        expect(
            applyBasicLandArtPreference(base, pref, null, [], false).Mountain
        ).toBe(base.Mountain);
        // Still loading: the user's own choice is kept, no flash to default.
        expect(
            applyBasicLandArtPreference(base, pref, null, [], true).Mountain
        ).toBe(LEB_MOUNTAIN_PRINT);
        // Loaded with its row: legal.
        expect(
            applyBasicLandArtPreference(
                base,
                pref,
                null,
                PREFERENCE_ROWS,
                false
            ).Mountain
        ).toBe(LEB_MOUNTAIN_PRINT);
        // Loaded rows still judge an illegal Format: a row for ICE under a
        // lea/leb Format is not trusted just because `loading` is set.
        expect(
            applyBasicLandArtPreference(
                base,
                { Mountain: ICE_MOUNTAIN_PRINT },
                ["lea", "leb"],
                PREFERENCE_ROWS,
                true
            ).Mountain
        ).toBe(base.Mountain);
    });

    it("a stored preference that no longer resolves to any printing falls back silently (AC8)", () => {
        const base = resolveCanonicalBasicLandCardIds();
        const result = applyBasicLandArtPreference(
            base,
            { Mountain: "not-a-real-printing-anymore" },
            null,
            PREFERENCE_ROWS
        );
        expect(result.Mountain).toBe(base.Mountain);
    });

    it("a preference for one subtype only never subs a printing of a DIFFERENT subtype's definition", () => {
        const base = resolveCanonicalBasicLandCardIds();
        // A Forest printing is never a legal Mountain preference — it simply
        // won't be found among Mountain's own printings.
        const result = applyBasicLandArtPreference(
            base,
            { Mountain: FOREST },
            null,
            PREFERENCE_ROWS
        );
        expect(result.Mountain).toBe(base.Mountain);
    });

    it("with no preference at all (Limited, unset), the Pool-preferred base resolution wins unchanged — the existing heuristic is untouched", () => {
        const pool = [poolCard(LEB_MOUNTAIN_PRINT, "Mountain")];
        const base = resolveBasicLandCardIds(pool);
        expect(base.Mountain).toBe(LEB_MOUNTAIN_PRINT);
        const result = applyBasicLandArtPreference(
            base,
            {},
            null,
            PREFERENCE_ROWS
        );
        expect(result.Mountain).toBe(LEB_MOUNTAIN_PRINT);
    });
});

describe("a set's Limited event shows that set's basics (issue #14775)", () => {
    const pool = [
        { scryfallId: "blb-island", cardId: ISLAND, cardName: "Island" },
        { scryfallId: "blb-island-2", cardId: ISLAND, cardName: "Island" },
        { scryfallId: FOREST, cardId: FOREST, cardName: "Forest" },
    ];

    it("adds the opened print, then the set's print, then the Card ID's own", () => {
        const ids = resolveBasicLandCardIds(pool, {
            Island: "set-island",
            Swamp: "set-swamp",
        });
        expect(ids.Island).toBe("blb-island");
        expect(ids.Forest).toBe(FOREST);
        expect(ids.Swamp).toBe("set-swamp");
        expect(ids.Mountain).toBe(MOUNTAIN);
    });

    it("picked art replaces the print of a Pool copy, which stays keyed by its Card ID", () => {
        const cards = [
            {
                cardId: ISLAND,
                cardName: "Island",
                printId: "blb-island",
                pinKey: "0",
            },
            { cardId: "blb-island", cardName: "Island" },
        ];
        const next = rewriteBasicLandArt(cards, "Island", "picked");
        expect(next).toEqual([
            {
                cardId: ISLAND,
                cardName: "Island",
                printId: "picked",
                pinKey: "0",
            },
            { cardId: "picked", cardName: "Island" },
        ]);
        expect(rewriteBasicLandArt(next, "Island", "picked")).toBe(next);
    });

    it("the Card ID's own print can be picked for a Pool copy", () => {
        const cards = [
            { cardId: ISLAND, cardName: "Island", printId: "blb-island" },
        ];
        expect(rewriteBasicLandArt(cards, "Island", ISLAND)).toEqual([
            { cardId: ISLAND, cardName: "Island", printId: ISLAND },
        ]);
    });
});

describe("rewriteBasicLandArt (issue #1629 AC5: retroactive rewrite, position + pinKey preserved)", () => {
    it("rewrites every copy of the named subtype, preserving array position and pinKey, leaving other entries untouched", () => {
        const cards = [
            { cardId: MOUNTAIN, cardName: "Mountain" },
            { cardId: BOLT_LEA, cardName: "Lightning Bolt", pinKey: "b1" },
            { cardId: LEB_MOUNTAIN_PRINT, cardName: "Mountain", pinKey: "m1" },
        ];
        const next = rewriteBasicLandArt(cards, "Mountain", ICE_MOUNTAIN_PRINT);
        expect(next).toEqual([
            { cardId: ICE_MOUNTAIN_PRINT, cardName: "Mountain" },
            { cardId: BOLT_LEA, cardName: "Lightning Bolt", pinKey: "b1" },
            { cardId: ICE_MOUNTAIN_PRINT, cardName: "Mountain", pinKey: "m1" },
        ]);
    });

    it("never crosses subtypes — a Forest rewrite leaves every Mountain copy untouched", () => {
        const cards = [
            { cardId: MOUNTAIN, cardName: "Mountain" },
            { cardId: FOREST, cardName: "Forest" },
        ];
        const next = rewriteBasicLandArt(cards, "Forest", "some-forest-print");
        expect(next).toEqual([
            { cardId: MOUNTAIN, cardName: "Mountain" },
            { cardId: "some-forest-print", cardName: "Forest" },
        ]);
    });

    it("returns the SAME array reference when the zone holds no copy of the subtype (no spurious save)", () => {
        const cards = [{ cardId: BOLT_LEA, cardName: "Lightning Bolt" }];
        expect(rewriteBasicLandArt(cards, "Mountain", ICE_MOUNTAIN_PRINT)).toBe(
            cards
        );
    });

    it("returns the SAME array reference when re-picking the art already in effect (review of PR #2325, note N1)", () => {
        const cards = [
            { cardId: ICE_MOUNTAIN_PRINT, cardName: "Mountain" },
            { cardId: BOLT_LEA, cardName: "Lightning Bolt" },
        ];
        expect(rewriteBasicLandArt(cards, "Mountain", ICE_MOUNTAIN_PRINT)).toBe(
            cards
        );
    });

    it("mixed: rewrites only the copies that differ from printId, leaving the already-matching one alone", () => {
        const cards = [
            { cardId: MOUNTAIN, cardName: "Mountain" },
            { cardId: ICE_MOUNTAIN_PRINT, cardName: "Mountain" },
        ];
        const next = rewriteBasicLandArt(cards, "Mountain", ICE_MOUNTAIN_PRINT);
        expect(next).toEqual([
            { cardId: ICE_MOUNTAIN_PRINT, cardName: "Mountain" },
            { cardId: ICE_MOUNTAIN_PRINT, cardName: "Mountain" },
        ]);
        // The entry that was already `printId` is the SAME object, not a clone.
        expect(next[1]).toBe(cards[1]);
    });
});

describe("rewriteBasicLandArtInDeck (issue #1629 AC5: rewrites BOTH Maindeck and Sideboard)", () => {
    it("rewrites copies in both zones of the open deck", () => {
        const deck = {
            cards: [{ cardId: MOUNTAIN, cardName: "Mountain" }],
            sideboard: [
                { cardId: LEB_MOUNTAIN_PRINT, cardName: "Mountain" },
                { cardId: BOLT_LEA, cardName: "Lightning Bolt" },
            ],
        };
        const next = rewriteBasicLandArtInDeck(
            deck,
            "Mountain",
            ICE_MOUNTAIN_PRINT
        );
        expect(next.cards).toEqual([
            { cardId: ICE_MOUNTAIN_PRINT, cardName: "Mountain" },
        ]);
        expect(next.sideboard).toEqual([
            { cardId: ICE_MOUNTAIN_PRINT, cardName: "Mountain" },
            { cardId: BOLT_LEA, cardName: "Lightning Bolt" },
        ]);
    });

    it("deck size is unchanged by a rewrite (AC9: art never changes deck size)", () => {
        const deck = {
            cards: [
                { cardId: MOUNTAIN, cardName: "Mountain" },
                { cardId: BOLT_LEA, cardName: "Lightning Bolt" },
            ],
            sideboard: [{ cardId: FOREST, cardName: "Forest" }],
        };
        const next = rewriteBasicLandArtInDeck(
            deck,
            "Mountain",
            ICE_MOUNTAIN_PRINT
        );
        expect(next.cards).toHaveLength(deck.cards.length);
        expect(next.sideboard).toHaveLength(deck.sideboard.length);
    });
});

describe("legacyBasicLandArt / clearLegacyBasicLandArt (issue #10462: the per-device keys, read once to migrate)", () => {
    it("reads nothing for a subtype never chosen", () => {
        expect(legacyBasicLandArt(makeStorage())).toEqual({});
    });

    it("reads a stored choice back for its own subtype only, and clears every key", () => {
        const storage = makeStorage();
        saveBasicLandPrintId("Mountain", LEB_MOUNTAIN_PRINT, storage);
        expect(legacyBasicLandArt(storage)).toEqual({
            Mountain: LEB_MOUNTAIN_PRINT,
        });
        clearLegacyBasicLandArt(storage);
        expect(legacyBasicLandArt(storage)).toEqual({});
    });
});

describe("planBasicLandArtMigration (issue #10462)", () => {
    const rows = [
        { printId: LEB_MOUNTAIN_PRINT, cardId: MOUNTAIN, set: "leb" },
    ];

    it("writes a legacy choice, with its row's Set code, for a subtype the table has no row for", () => {
        expect(
            planBasicLandArtMigration(
                { Mountain: LEB_MOUNTAIN_PRINT },
                () => false,
                rows
            )
        ).toEqual([
            {
                subtype: "Mountain",
                printing: { printId: LEB_MOUNTAIN_PRINT, setCode: "leb" },
            },
        ]);
    });

    it("never overwrites a subtype the table already holds a row for", () => {
        expect(
            planBasicLandArtMigration(
                { Mountain: LEB_MOUNTAIN_PRINT },
                (subtype) => subtype === "Mountain",
                rows
            )
        ).toEqual([]);
    });

    it("drops a stale legacy id (no cardPrints row) silently", () => {
        expect(
            planBasicLandArtMigration(
                { Mountain: "not-a-real-printing-anymore" },
                () => false,
                rows
            )
        ).toEqual([]);
    });
});

// PR #2325 review, finding F1: the rewrite changes a Basic's `cardId`, and
// Constructed pins by `cardId` (no `pinKey` field of its own) — so the
// rewrite alone changes the Pin's KEY, orphaning it. `basicLandArtCardIdsToRemap`
// is the half that names what to re-key; `remapPinKeys` (`convex/deckLayout.ts`)
// does the re-keying itself.
describe("basicLandArtCardIdsToRemap (issue #1629 fixup, finding F1)", () => {
    it("names every OLD cardId of the subtype the rewrite would change, excluding printId itself", () => {
        const cards = [
            { cardId: MOUNTAIN, cardName: "Mountain" },
            { cardId: LEB_MOUNTAIN_PRINT, cardName: "Mountain" },
            { cardId: BOLT_LEA, cardName: "Lightning Bolt" },
        ];
        const remapped = basicLandArtCardIdsToRemap(
            cards,
            "Mountain",
            ICE_MOUNTAIN_PRINT
        );
        expect(remapped.sort()).toEqual([MOUNTAIN, LEB_MOUNTAIN_PRINT].sort());
    });

    it("excludes cardIds that already equal printId — nothing to remap for them", () => {
        const cards = [
            { cardId: MOUNTAIN, cardName: "Mountain" },
            { cardId: ICE_MOUNTAIN_PRINT, cardName: "Mountain" },
        ];
        expect(
            basicLandArtCardIdsToRemap(cards, "Mountain", ICE_MOUNTAIN_PRINT)
        ).toEqual([MOUNTAIN]);
    });

    it("returns [] when the zone holds no copy of the subtype at all", () => {
        const cards = [{ cardId: BOLT_LEA, cardName: "Lightning Bolt" }];
        expect(
            basicLandArtCardIdsToRemap(cards, "Mountain", ICE_MOUNTAIN_PRINT)
        ).toEqual([]);
    });

    it("never crosses subtypes", () => {
        const cards = [{ cardId: FOREST, cardName: "Forest" }];
        expect(
            basicLandArtCardIdsToRemap(cards, "Mountain", ICE_MOUNTAIN_PRINT)
        ).toEqual([]);
    });
});

// End-to-end reproduction of PR #2325 review finding F1, through the REAL
// `pinCardToColumn` + `resolveColumnLayout` — never a hand-built view — with
// an adapter that mirrors `deck-zone-surface.tsx`'s own: absent `pinKey`
// falls back to `cardId` (`items` useMemo), which is exactly the Constructed
// rule "four Lightning Bolts pin together" that makes a Basic's Pin key ITS
// `cardId` in the first place.
describe("Constructed Card Pin survives a basic-land art rewrite end-to-end (issue #1629 fixup, finding F1)", () => {
    interface DeckEntry {
        cardId: string;
        cardName: string;
        pinKey?: string;
    }
    const zoneSurfaceAdapter: ColumnLayoutAdapter<DeckEntry> = {
        cardId: (i) => i.cardId,
        pinKey: (i) => i.pinKey ?? i.cardId,
    };
    const LANDS_COLUMN = "custom:lands";

    it("without the remap: the rewrite strands the Pin — the manual Column resolves empty (reproduces F1)", () => {
        let layout = addManualColumn(createColumnLayout(), {
            id: LANDS_COLUMN,
            label: "Lands",
        });
        layout = pinCardToColumn(layout, MOUNTAIN, LANDS_COLUMN);
        const cards: DeckEntry[] = [{ cardId: MOUNTAIN, cardName: "Mountain" }];

        // Before the rewrite: the manual Column holds the Mountain.
        const before = resolveColumnLayout({
            layout,
            items: cards,
            adapter: zoneSurfaceAdapter,
        });
        expect(before.find((c) => c.id === LANDS_COLUMN)!.items).toHaveLength(
            1
        );

        const rewritten = rewriteBasicLandArt(
            cards,
            "Mountain",
            ICE_MOUNTAIN_PRINT
        );
        // Same (un-remapped) layout resolved against the rewritten cards.
        const after = resolveColumnLayout({
            layout,
            items: rewritten,
            adapter: zoneSurfaceAdapter,
        });
        expect(after.find((c) => c.id === LANDS_COLUMN)!.items).toEqual([]);
    });

    it("with the fix: remapPinKeys keeps the Column holding the copy, and leaves no orphaned key", () => {
        let layout = addManualColumn(createColumnLayout(), {
            id: LANDS_COLUMN,
            label: "Lands",
        });
        layout = pinCardToColumn(layout, MOUNTAIN, LANDS_COLUMN);
        const cards: DeckEntry[] = [{ cardId: MOUNTAIN, cardName: "Mountain" }];

        const rewritten = rewriteBasicLandArt(
            cards,
            "Mountain",
            ICE_MOUNTAIN_PRINT
        );
        const staleCardIds = basicLandArtCardIdsToRemap(
            cards,
            "Mountain",
            ICE_MOUNTAIN_PRINT
        );
        const migratedLayout = remapPinKeys(
            layout,
            staleCardIds,
            ICE_MOUNTAIN_PRINT
        );

        const after = resolveColumnLayout({
            layout: migratedLayout,
            items: rewritten,
            adapter: zoneSurfaceAdapter,
        });
        expect(after.find((c) => c.id === LANDS_COLUMN)!.items).toEqual([
            { cardId: ICE_MOUNTAIN_PRINT, cardName: "Mountain" },
        ]);
        // No orphaned key left behind in the persisted layout.
        expect(migratedLayout.pins[MOUNTAIN]).toBeUndefined();
    });
});
