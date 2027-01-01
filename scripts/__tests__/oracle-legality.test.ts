// `data/oracle-legality.json` generation (issue #2695): the per-card
// Premodern legality `oracle-compile.ts` computes and discards (folded into
// aggregate counts only). These tests exercise the pure builder against
// synthetic corpus fixtures — no network, no gitignored corpus cache needed —
// mirroring `oracle-compile.test.ts`'s offline-half-of-the-guard shape.

import { describe, expect, it } from "vitest";
import {
    buildLegalityFile,
    buildPoolNames,
    LEGALITY_FORMATS,
    LEGALITY_GENERATOR,
    legalityContentHash,
    serializeLegalityFile,
    type LegalityFormat,
    type OracleLegalityFile,
} from "../oracle-legality";
import type { CorpusCard, CorpusPin } from "../oracle-corpus";

/** `poolIn` defaults to mirror `legalIn` unless a caller overrides it
 *  explicitly — every EXISTING fixture in this file only ever set `legalIn`
 *  to control premodern inclusion, and `buildPoolNames` now gates
 *  on `poolIn` (issue #2695 review, finding 3), so this keeps every one of
 *  those cases behaviourally identical. Tests exercising the pool-vs-legal
 *  DISTINCTION set `poolIn` explicitly, separate from `legalIn`. */
function corpusCard(overrides: Partial<CorpusCard> = {}): CorpusCard {
    const legalIn = overrides.legalIn ?? ["premodern", "legacy"];
    return {
        oracleId: "00000000-0000-0000-0000-000000000001",
        name: "Test Bear",
        manaCost: "{1}{G}",
        typeLine: "Creature — Bear",
        oracleText: "",
        power: "2",
        toughness: "2",
        layout: "normal",
        legalIn,
        poolIn: legalIn,
        ...overrides,
    };
}

const premodernNames = (corpus: readonly CorpusCard[]): string[] =>
    buildPoolNames(corpus, "premodern");

const PIN: CorpusPin = {
    source: "https://api.scryfall.com/bulk-data/oracle-cards",
    downloadUri: "https://data.scryfall.io/test.jsonl.gz",
    updatedAt: "2026-08-25T00:00:00.000Z",
    cardCount: 0,
    sha256: "deadbeef",
};

describe("buildPoolNames — corpus -> name set (issue #2695)", () => {
    it("includes a name whose legalIn contains premodern", () => {
        const names = premodernNames([
            corpusCard({ name: "Test Bear", legalIn: ["premodern"] }),
        ]);
        expect(names).toEqual(["Test Bear"]);
    });

    it("excludes a name whose legalIn does NOT contain premodern", () => {
        const names = premodernNames([
            corpusCard({ name: "Test Faerie", legalIn: ["legacy", "vintage"] }),
        ]);
        expect(names).toEqual([]);
    });

    it("excludes a name genuinely outside the pool (empty legalIn AND empty poolIn — Scryfall not_legal/absent)", () => {
        const names = premodernNames([
            corpusCard({ name: "Test Bomb", legalIn: [], poolIn: [] }),
        ]);
        expect(names).toEqual([]);
    });

    describe("pool membership, not bare legality (issue #2695 review, finding 3)", () => {
        it("includes a name that is BANNED, not legal — poolIn drives inclusion, legalIn does not", () => {
            const names = premodernNames([
                corpusCard({
                    name: "Test Banned Card",
                    legalIn: [], // Scryfall legalities.premodern === "banned", not "legal"
                    poolIn: ["premodern"],
                }),
            ]);
            expect(names).toEqual(["Test Banned Card"]);
        });

        it("includes a name that is RESTRICTED", () => {
            const names = premodernNames([
                corpusCard({
                    name: "Test Restricted Card",
                    legalIn: [],
                    poolIn: ["premodern"],
                }),
            ]);
            expect(names).toEqual(["Test Restricted Card"]);
        });

        it("excludes a name that is NOT_LEGAL even if it happens to be legalIn for another format", () => {
            const names = premodernNames([
                corpusCard({
                    name: "Test Modern Card",
                    legalIn: ["modern"],
                    poolIn: ["modern"], // no "premodern" entry at all
                }),
            ]);
            expect(names).toEqual([]);
        });
    });

    it("UNION by name: two oracle ids sharing a name are legal if EITHER is (never last-write-wins)", () => {
        // A joke/Un-set duplicate ("Test Bolt", not premodern-legal) sharing a
        // name with the real tournament card (premodern-legal). Order in the
        // corpus array must not matter — try both orders.
        const real = corpusCard({
            oracleId: "00000000-0000-0000-0000-0000000000a1",
            name: "Test Bolt",
            legalIn: ["premodern"],
        });
        const joke = corpusCard({
            oracleId: "00000000-0000-0000-0000-0000000000a2",
            name: "Test Bolt",
            legalIn: [],
        });
        expect(premodernNames([real, joke])).toEqual(["Test Bolt"]);
        expect(premodernNames([joke, real])).toEqual(["Test Bolt"]);
    });

    it("dedupes case-insensitively but keeps the first-seen casing", () => {
        const names = premodernNames([
            corpusCard({
                oracleId: "00000000-0000-0000-0000-0000000000b1",
                name: "Test Bear",
                legalIn: ["premodern"],
            }),
            corpusCard({
                oracleId: "00000000-0000-0000-0000-0000000000b2",
                name: "TEST BEAR",
                legalIn: ["premodern"],
            }),
        ]);
        expect(names).toEqual(["Test Bear"]);
    });

    it("sorts with a plain byte comparator, not localeCompare", () => {
        const names = premodernNames([
            corpusCard({
                oracleId: "00000000-0000-0000-0000-0000000000c1",
                name: "Zoo Card",
                legalIn: ["premodern"],
            }),
            corpusCard({
                oracleId: "00000000-0000-0000-0000-0000000000c2",
                name: "Aardvark Card",
                legalIn: ["premodern"],
            }),
        ]);
        expect(names).toEqual(["Aardvark Card", "Zoo Card"]);
    });

    it("is deterministic across repeated calls on the same input", () => {
        const corpus = [
            corpusCard({
                oracleId: "00000000-0000-0000-0000-0000000000d1",
                name: "Test Bear",
                legalIn: ["premodern"],
            }),
            corpusCard({
                oracleId: "00000000-0000-0000-0000-0000000000d2",
                name: "Test Faerie",
                legalIn: ["premodern"],
            }),
        ];
        expect(premodernNames(corpus)).toEqual(premodernNames(corpus));
    });
});

/** One name array per generated Format, empty unless given. */
const pools = (
    over: Partial<Record<LegalityFormat, readonly string[]>> = {}
): Record<LegalityFormat, readonly string[]> => ({
    premodern: [],
    modern: [],
    pioneer: [],
    standard: [],
    legacy: [],
    vintage: [],
    pauper: [],
    ...over,
});

describe("buildLegalityFile / serializeLegalityFile — shape + byte determinism", () => {
    const corpus = [
        corpusCard({ name: "Test Bear", legalIn: ["premodern", "modern"] }),
        corpusCard({
            oracleId: "00000000-0000-0000-0000-000000000002",
            name: "Test Faerie",
            legalIn: ["legacy", "pioneer", "vintage", "pauper"],
        }),
        corpusCard({
            oracleId: "00000000-0000-0000-0000-000000000003",
            name: "Test Goblin",
            legalIn: ["standard"],
        }),
    ];
    const expected: OracleLegalityFile = {
        generator: LEGALITY_GENERATOR,
        corpus: PIN,
        contentHash: legalityContentHash({
            premodern: ["Test Bear"],
            modern: ["Test Bear"],
            pioneer: ["Test Faerie"],
            standard: ["Test Goblin"],
            legacy: ["Test Faerie"],
            vintage: ["Test Faerie"],
            pauper: ["Test Faerie"],
        }),
        premodern: ["Test Bear"],
        modern: ["Test Bear"],
        pioneer: ["Test Faerie"],
        standard: ["Test Goblin"],
        legacy: ["Test Faerie"],
        vintage: ["Test Faerie"],
        pauper: ["Test Faerie"],
    };

    it("builds the documented shape: generator, corpus pin, contentHash, one array per Format", () => {
        expect(buildLegalityFile(corpus, PIN)).toEqual(expected);
    });

    it("serializes byte-identically across two runs on the same input", () => {
        const a = serializeLegalityFile(buildLegalityFile(corpus, PIN));
        const b = serializeLegalityFile(buildLegalityFile(corpus, PIN));
        expect(a).toBe(b);
    });

    it("serializes as pretty JSON with a trailing newline (matches serializeLockfile's convention)", () => {
        const text = serializeLegalityFile(buildLegalityFile(corpus, PIN));
        expect(text.endsWith("\n")).toBe(true);
        expect(JSON.parse(text)).toEqual(expected);
    });
});

describe("legalityContentHash — self-integrity for the offline drift-guard tier (issue #2695 review, finding 4)", () => {
    it("is deterministic for the same arrays, whatever the key order", () => {
        const { standard, ...rest } = pools({ standard: ["Alpha"] });
        expect(legalityContentHash({ standard, ...rest })).toBe(
            legalityContentHash({ ...rest, standard })
        );
    });

    // The hash covers EVERY array (Modern, Pioneer, Standard): a hand-edit in
    // any one of them is caught (issue #14294).
    it.each(LEGALITY_FORMATS)(
        "changes when a %s name is removed, added, replaced or reordered",
        (format) => {
            const hash = (names: readonly string[]): string =>
                legalityContentHash(pools({ [format]: names }));
            const before = hash(["Alpha", "Bravo"]);
            for (const edited of [
                ["Alpha"],
                ["Alpha", "Bravo", "Charlie"],
                ["Alpha", "Charlie"],
                ["Bravo", "Alpha"],
            ])
                expect(hash(edited)).not.toBe(before);
        }
    );

    it("tells the Formats apart: the same names under another Format hash differently", () => {
        const hashes = LEGALITY_FORMATS.map((format) =>
            legalityContentHash(pools({ [format]: ["Alpha"] }))
        );
        expect(new Set(hashes).size).toBe(LEGALITY_FORMATS.length);
    });
});
