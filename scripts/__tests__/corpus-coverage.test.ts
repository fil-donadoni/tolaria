// The Corpus page's counts (issue #15240): what makes a card complete.
import { describe, expect, it } from "vitest";
import {
    buildCorpusCoverage,
    serializeCorpusBotGaps,
    type CoverageCard,
    type CoverageInputs,
} from "../lib/corpus-coverage";

const POOL = ["modern", "legacy"];
const card = (
    name: string,
    extra: Partial<CoverageCard> = {}
): CoverageCard => ({
    oracleId: name.toLowerCase(),
    name,
    poolIn: POOL,
    ...extra,
});

function build(
    cards: CoverageCard[],
    extra: Partial<CoverageInputs> = {}
): ReturnType<typeof buildCorpusCoverage> {
    return buildCorpusCoverage({
        corpusUpdatedAt: "2026-12-20",
        cards,
        handWritten: new Set(),
        compiled: new Set(),
        handWrittenVerdicts: new Map(),
        legality: {
            standard: [],
            pioneer: [],
            premodern: [],
            modern: cards.map((c) => c.name),
            legacy: cards.map((c) => c.name),
            vintage: [],
        },
        ...extra,
    });
}

const ZERO = { cards: 1, grammar: 0, handWritten: 0, botGap: 0, untested: 0 };

describe("buildCorpusCoverage", () => {
    it("a compiled card the Bot played is complete, from the grammar", () => {
        const { coverage, botGaps } = build(
            [card("Bolt", { botReach: "played" })],
            { compiled: new Set(["bolt"]) }
        );
        expect(coverage.total).toEqual({ ...ZERO, grammar: 1 });
        expect(botGaps).toEqual([]);
    });

    it("a hand-written card is never judged on its compiled twin's verdict", () => {
        const twin = [card("Bolt", { botReach: "played" })];
        const sources = {
            compiled: new Set(["bolt"]),
            handWritten: new Set(["bolt"]),
        };
        expect(build(twin, sources).coverage.total).toEqual({
            ...ZERO,
            untested: 1,
        });
        expect(
            build(twin, {
                ...sources,
                handWrittenVerdicts: new Map([["bolt", { outcome: "played" }]]),
            }).coverage.total
        ).toEqual({ ...ZERO, handWritten: 1 });
    });

    it("a playable card the Bot did not use is a gap: listed, never complete", () => {
        const { coverage, botGaps } = build(
            [
                card("Zap", {
                    botReach: "ignored",
                    botGap: "never-chosen › Instant › dealDamage",
                }),
                card("Apex"),
            ],
            {
                compiled: new Set(["zap"]),
                handWritten: new Set(["apex"]),
                handWrittenVerdicts: new Map([
                    ["apex", { outcome: "frozen", cause: "no-legal-move" }],
                ]),
            }
        );
        expect(coverage.total).toEqual({ ...ZERO, cards: 2, botGap: 2 });
        expect(botGaps).toEqual([
            {
                oracleId: "apex",
                name: "Apex",
                source: "hand-written",
                cause: "no-legal-move",
                formats: ["modern", "legacy"],
            },
            {
                oracleId: "zap",
                name: "Zap",
                source: "grammar",
                cause: "never-chosen",
                formats: ["modern", "legacy"],
            },
        ]);
    });

    it("a verdict played on an older definition proves nothing", () => {
        expect(
            build([card("Bolt", { botReach: "played", botStale: true })], {
                compiled: new Set(["bolt"]),
            }).coverage.total
        ).toEqual({ ...ZERO, untested: 1 });
    });

    it("a card that ships no definition only counts in the denominator", () => {
        // A quarantined row can still carry the sweep's verdict.
        expect(
            build([card("Bolt", { botReach: "played" })]).coverage.total
        ).toEqual(ZERO);
    });

    it("a token sharing a legal card's name is in the total, in no Format", () => {
        const { coverage } = build([
            card("Bolt"),
            { oracleId: "token", name: "Bolt" },
        ]);
        expect(coverage.total.cards).toBe(2);
        expect(
            Object.fromEntries(coverage.formats.map((f) => [f.format, f.cards]))
        ).toEqual({
            standard: 0,
            pioneer: 0,
            modern: 1,
            premodern: 0,
            legacy: 1,
            vintage: 0,
        });
    });

    it("the admin list is one row per line and parses back", () => {
        const { botGaps } = build(
            [
                card("Zap", { botReach: "ignored" }),
                card("Zip", { botReach: "ignored" }),
            ],
            { compiled: new Set(["zap", "zip"]) }
        );
        const text = serializeCorpusBotGaps(botGaps);
        expect(text.trimEnd().split("\n")).toHaveLength(4);
        expect(JSON.parse(text)).toEqual(botGaps);
        expect(JSON.parse(serializeCorpusBotGaps([]))).toEqual([]);
    });
});
