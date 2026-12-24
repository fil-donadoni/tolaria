// Checked-in Booster Config registry tests (ADR 0055/0056/0059, issue #1110,
// #1242).
import { describe, it, expect } from "vitest";
import {
    getBoosterConfig,
    getPackSource,
    getRuntimeBoosterConfig,
    getSheetPrintCardId,
    isDraftableSet,
    isPackSourceUsableFor,
    listDraftableSets,
    listPackSources,
    resolveFeatureCardId,
    resolvePackSlots,
    type PackSourceEntry,
} from "../registry";
import { tryGetDefinition } from "../../cards";
import { computeDraftability } from "../draftable";

// Whatever sets the registry holds today: the rules below are asked of each,
// never of a named one (issue #14386).
const SET_CODES = listDraftableSets()
    .filter((s) => !s.isCube)
    .map((s) => s.setCode);

describe("registry (ADR 0056/0059)", () => {
    it("resolves every listed set's checked-in Booster Config, case-insensitively", () => {
        expect(SET_CODES.length).toBeGreaterThan(0);
        for (const code of SET_CODES) {
            expect(getBoosterConfig(code)!.setCode).toBe(code);
            expect(getBoosterConfig(code.toUpperCase())).toBe(
                getBoosterConfig(code)
            );
        }
    });

    it("returns null for a set with no checked-in config, and such a set is not Draftable", () => {
        expect(getBoosterConfig("madeupset")).toBeNull();
        expect(getRuntimeBoosterConfig("madeupset")).toBeNull();
        expect(isDraftableSet("madeupset")).toBe(false);
    });

    it("isDraftableSet agrees with the per-sheet verdict of every listed set", () => {
        for (const info of listDraftableSets().filter((s) => !s.isCube)) {
            expect(isDraftableSet(info.setCode)).toBe(info.draftable);
            expect(info.draftable).toBe(info.sheets.every((s) => s.passes));
        }
    });

    it("lists every checked-in set with its Draftability, missing-card count, and per-sheet verdict", () => {
        for (const code of SET_CODES) {
            const info = listDraftableSets().find((s) => s.setCode === code)!;
            const result = computeDraftability(getBoosterConfig(code)!);
            expect(info.draftable).toBe(result.draftable);
            expect(info.missingCardCount).toBe(result.missingCardIds.length);
            expect(info.sheets).toEqual(
                result.sheets.map((s) => ({
                    sheetName: s.sheetName,
                    coverage: s.coverage,
                    passes: s.passes,
                }))
            );
            // The ≥80% gate: a passing sheet has at least that coverage.
            for (const sheet of info.sheets) {
                expect(sheet.passes).toBe(sheet.coverage >= 0.8);
            }
        }
    });

    describe("getRuntimeBoosterConfig (ADR 0059)", () => {
        it("drops every unimplemented Scryfall id from every sheet, read against the LIVE registry (never baked into checked-in JSON)", () => {
            for (const code of SET_CODES) {
                const raw = getBoosterConfig(code)!;
                const runtime = getRuntimeBoosterConfig(code)!;

                for (const [sheetName, sheet] of Object.entries(
                    runtime.sheets
                )) {
                    for (const scryfallId of Object.keys(sheet.cards)) {
                        expect(
                            tryGetDefinition(
                                getSheetPrintCardId(scryfallId) ?? scryfallId
                            )
                        ).not.toBeNull();
                        // Every survivor is still present on the RAW sheet —
                        // nothing invented, only removed.
                        expect(raw.sheets[sheetName].cards).toHaveProperty(
                            scryfallId
                        );
                    }
                }

                // The raw checked-in config is untouched by this call (the
                // drop happens at read time, not baked into the JSON file).
                expect(getBoosterConfig(code)).toEqual(raw);
            }
        });

        it("renormalizes each sheet's totalWeight to match its surviving cards", () => {
            for (const code of SET_CODES) {
                const runtime = getRuntimeBoosterConfig(code)!;
                for (const sheet of Object.values(runtime.sheets)) {
                    const sum = Object.values(sheet.cards).reduce(
                        (a, b) => a + b,
                        0
                    );
                    expect(sheet.totalWeight).toBe(sum);
                }
            }
        });
    });
});

// Pack Source catalogue (PRD #5383, issue #5385).
describe("Pack Source catalogue (issue #5385)", () => {
    // A catalogue written here, in a deliberate non-alphabetical order, over
    // whatever sets the registry holds.
    const [SET_X, SET_Y, SET_Z] = SET_CODES;
    const FIXTURE_CATALOGUE: PackSourceEntry[] = [
        {
            key: "zz-block",
            name: "ZZ Block",
            description: "One set per pack.",
            packs: [SET_X, SET_Y, SET_Z],
            featureCardId: "hand-picked-1",
        },
        {
            key: "aa-single",
            name: "AA Single",
            description: "Three of one set.",
            packs: [SET_Y, SET_Y, SET_Y],
            featureCardId: "hand-picked-2",
        },
        {
            key: "mm-ghost",
            name: "MM Ghost",
            description: "A set nobody checked in.",
            packs: ["madeupset", "madeupset", "madeupset"],
            featureCardId: "hand-picked-3",
        },
    ];

    it("lists the catalogue in the order it is written, with key, name, description and Feature Card", () => {
        const sources = listPackSources(FIXTURE_CATALOGUE);
        expect(
            sources.map(({ key, name, featureCardId }) => ({
                key,
                name,
                featureCardId,
            }))
        ).toEqual([
            {
                key: "zz-block",
                name: "ZZ Block",
                featureCardId: "hand-picked-1",
            },
            {
                key: "aa-single",
                name: "AA Single",
                featureCardId: "hand-picked-2",
            },
            {
                key: "mm-ghost",
                name: "MM Ghost",
                featureCardId: "hand-picked-3",
            },
        ]);
        expect(sources.every((s) => s.description.length > 0)).toBe(true);
    });

    it("annotates each source with the live Draftability of its distinct sets, in first-pack order", () => {
        const [block, single, ghost] = listPackSources(FIXTURE_CATALOGUE);
        const live = (code: string) =>
            listDraftableSets().find((s) => s.setCode === code)!;
        expect(block.sets).toEqual([live(SET_X), live(SET_Y), live(SET_Z)]);
        expect(single.sets).toEqual([live(SET_Y)]);
        // A set with no checked-in config contributes nothing, so the
        // source can never be draftable.
        expect(ghost.sets).toEqual([]);
        expect(ghost.draftable).toBe(false);
        expect(single.draftable).toBe(live(SET_Y).draftable);
        expect(block.draftable).toBe(
            [SET_X, SET_Y, SET_Z].every((c) => live(c).draftable)
        );
    });

    it("a source is Draft-only exactly when one of its packs is the cube", () => {
        const withCube: PackSourceEntry = {
            key: "c",
            name: "C",
            description: "d",
            packs: ["vintage-cube", "vintage-cube", "vintage-cube"],
            featureCardId: "x",
        };
        const [cube] = listPackSources([withCube]);
        expect(cube.draftOnly).toBe(true);
        expect(
            listPackSources(FIXTURE_CATALOGUE).every((s) => !s.draftOnly)
        ).toBe(true);
        expect(isPackSourceUsableFor(withCube, "sealed")).toBe(false);
        expect(isPackSourceUsableFor(withCube, "draft")).toBe(true);
    });

    describe("the live catalogue holds its rules, whatever it lists", () => {
        it("every source has a unique key, a description, a Draftable status matching its sets, and a Feature Card that renders", () => {
            const sources = listPackSources();
            expect(sources.length).toBeGreaterThan(0);
            expect(new Set(sources.map((s) => s.key)).size).toBe(
                sources.length
            );
            for (const source of sources) {
                expect(source.name.length).toBeGreaterThan(0);
                expect(source.description.length).toBeGreaterThan(0);
                // Every Feature Card renders: it is an implemented card.
                expect(source.featureCardId).not.toBeNull();
                expect(tryGetDefinition(source.featureCardId!)).not.toBeNull();
                // Every listed source resolves: each distinct set of its packs has
                // a checked-in Booster Config (or is the cube).
                const entry = getPackSource(source.key)!;
                expect(source.sets).toHaveLength(new Set(entry.packs).size);
                expect(source.draftable).toBe(
                    source.sets.every((info) => info.draftable)
                );
            }
        });

        it("looks a source up by key, case-insensitively, and returns null for an unknown key", () => {
            for (const source of listPackSources()) {
                expect(getPackSource(source.key.toUpperCase())?.key).toBe(
                    source.key
                );
            }
            expect(getPackSource("nope")).toBeNull();
        });

        it("each source's draft slots resolve to Draftable sets or the cube, and its sets annotate in pack order", () => {
            for (const info of listPackSources()) {
                const entry = getPackSource(info.key)!;
                const slots = resolvePackSlots(entry, "draft");
                expect(slots).toEqual([...entry.packs]);
                for (const slot of slots)
                    expect(isDraftableSet(slot)).toBe(true);
                expect(info.sets.map((s) => s.setCode)).toEqual([
                    ...new Set(slots),
                ]);
            }
        });
    });

    describe("Feature Card fallback — the highest-Pick-Rating rare", () => {
        // Any registered set with enough implemented rares and a non-rare
        // sheet card; its rares go through the same Print ID → Card ID
        // mapping the resolver applies.
        const rareIdsOf = (code: string) =>
            Object.keys(getBoosterConfig(code)?.sheets.rare?.cards ?? {})
                .map((printId) => getSheetPrintCardId(printId) ?? printId)
                .filter((cardId) => tryGetDefinition(cardId) !== null);
        const RARE_SET = SET_CODES.find(
            (code) =>
                rareIdsOf(code).length >= 3 &&
                Object.keys(getBoosterConfig(code)!.sheets).some(
                    (name) => name !== "rare"
                )
        )!;
        const LEA_RARES = rareIdsOf(RARE_SET);
        const NON_RARE_SHEET = Object.keys(
            getBoosterConfig(RARE_SET)!.sheets
        ).find((name) => name !== "rare")!;
        const LEA_UNCOMMON = Object.keys(
            getBoosterConfig(RARE_SET)!.sheets[NON_RARE_SHEET].cards
        )[0];
        const UNPICKED: PackSourceEntry = {
            key: "fixture",
            name: "Fixture",
            description: "No hand-picked Feature Card.",
            packs: [RARE_SET, RARE_SET, RARE_SET],
        };

        it("resolves to the rare with the highest Pick Rating, ignoring a higher-rated non-rare", () => {
            const best = LEA_RARES[2];
            const ratings: Record<string, number> = {
                [LEA_RARES[0]]: 3,
                [best]: 4.5,
                [LEA_RARES[1]]: 4,
                [LEA_UNCOMMON]: 5,
            };
            expect(
                resolveFeatureCardId(
                    UNPICKED,
                    (_set, cardId) => ratings[cardId] ?? null
                )
            ).toBe(best);
        });

        it("still names a rare when none is rated (lowest card id, stable)", () => {
            expect(resolveFeatureCardId(UNPICKED, () => null)).toBe(
                [...LEA_RARES].sort()[0]
            );
        });

        it("a hand-picked Feature Card wins over every rating", () => {
            expect(
                resolveFeatureCardId(
                    { ...UNPICKED, featureCardId: "hand-picked" },
                    () => 5
                )
            ).toBe("hand-picked");
        });
    });

    describe("resolvePackSlots", () => {
        const BLOCK: PackSourceEntry = {
            key: "fixture-block",
            name: "Fixture Block",
            description: "One set per pack.",
            packs: ["inv", "pls", "apc"],
        };

        it("a block sequence drafts one set per pack, in pack order", () => {
            expect(resolvePackSlots(BLOCK, "draft")).toEqual([
                "inv",
                "pls",
                "apc",
            ]);
        });

        it("Sealed cycles each distinct set once", () => {
            expect(resolvePackSlots(BLOCK, "sealed")).toEqual([
                "inv",
                "pls",
                "apc",
            ]);
            expect(
                resolvePackSlots(
                    { ...BLOCK, packs: ["inv", "inv", "inv"] },
                    "sealed"
                )
            ).toEqual(["inv"]);
        });

        it("a single-set source drafts three boosters of that set", () => {
            expect(
                resolvePackSlots(
                    { ...BLOCK, packs: ["drk", "drk", "drk"] },
                    "draft"
                )
            ).toEqual(["drk", "drk", "drk"]);
        });
    });
});
