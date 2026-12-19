// `playbook:coverage` (issue #13541): the deck coverage census of the
// Playbook's store — per deck, the decided games and read decisions behind
// it, by Decision Class, its plan and its Deck Primer's status; the
// population's decks the store never names listed with zeros, the retired
// lists apart.
import { describe, expect, it } from "vitest";
import {
    deckPrimerOf,
    formatPlaybookCoverage,
    parsePlaybookCoverageArgs,
    playbookCoverageOf,
    type CoverageEntry,
} from "../lib/playbook-coverage";

let n = 0;
function read(
    deck: string,
    gameId: string,
    decisionClass: CoverageEntry["decisionClass"] = "cast"
): CoverageEntry {
    n++;
    return {
        decisionClass,
        source: { id: "synthetic:m:high:judge-5", kind: "synthetic" },
        game: { gameId, seq: n },
        synthetic: { deck, plan: "aggro" },
    };
}

const POPULATION = [
    { id: "burn", plan: "aggro" },
    { id: "merfolk", plan: "tempo" },
    { id: "tron", plan: "ramp" },
];
const RETIRED = [{ id: "eldrazi-ramp", plan: "ramp" }];

describe("playbookCoverageOf", () => {
    const entries: CoverageEntry[] = [
        read("burn", "g1", "cast"),
        read("burn", "g1", "declare-attackers"),
        read("burn", "g2", "cast"),
        read("merfolk", "g2", "land-drop"),
        read("eldrazi-ramp", "g3", "cast"),
        read("old-list", "g4", "mulligan"),
        {
            ...read("old-list", "g4", "cast"),
            synthetic: { deck: "old-list", plan: "combo" },
        },
        // Never read: a `must`-tier entry and an owner entry with no game.
        {
            decisionClass: "cast",
            source: { id: "blade", kind: "must-tier" },
            game: { gameId: "g9" },
            synthetic: { deck: "burn", plan: "aggro" },
        },
        {
            decisionClass: "cast",
            source: { id: "owner", kind: "owner" },
            game: null,
        },
        // Read, but names no deck.
        {
            decisionClass: "pass",
            source: { id: "p", kind: "designated-player" },
            game: { gameId: "g5" },
        },
    ];
    const census = playbookCoverageOf(entries, {
        population: POPULATION,
        retired: RETIRED,
        primers: [
            { deck: "merfolk", status: "draft" },
            { deck: "dimir-frog", status: "draft" },
        ],
        minGames: 2,
    });
    const row = (rows: typeof census.population, id: string) =>
        rows.find((r) => r.deck === id);

    it("counts a deck's decided games and read decisions, by Decision Class", () => {
        expect(row(census.population, "burn")).toMatchObject({
            games: 2,
            decisions: 3,
            byClass: { cast: 2, "declare-attackers": 1 },
            plan: "aggro",
            primer: null,
            short: false,
        });
        expect(row(census.population, "merfolk")).toMatchObject({
            games: 1,
            decisions: 1,
            primer: "draft",
            short: true,
        });
    });

    it("lists a population deck the store never names, with zeros", () => {
        expect(row(census.population, "tron")).toEqual({
            deck: "tron",
            plan: "ramp",
            games: 0,
            decisions: 0,
            byClass: {},
            primer: null,
            short: true,
        });
    });

    it("lists a retired deck apart, never as a gap", () => {
        expect(row(census.population, "eldrazi-ramp")).toBeUndefined();
        expect(census.retired.map((r) => r.deck)).toEqual(["eldrazi-ramp"]);
        expect(census.retired[0].short).toBe(false);
        expect(census.retired[0].decisions).toBe(1);
    });

    it("lists a deck neither the population nor the retired lists hold apart", () => {
        expect(census.outside.map((r) => [r.deck, r.plan])).toEqual([
            ["old-list", "aggro/combo"],
        ]);
    });

    it("reads only decisions from a game, never a must-tier one", () => {
        expect(census.read).toBe(8);
        expect(census.unnamed).toBe(1);
        expect(census.games).toBe(5);
    });

    it("sorts the population by decided games, then by id", () => {
        expect(census.population.map((r) => r.deck)).toEqual([
            "tron",
            "merfolk",
            "burn",
        ]);
    });

    it("names the Deck Primers no deck holds", () => {
        expect(census.strayPrimers).toEqual([
            { deck: "dimir-frog", status: "draft" },
        ]);
    });

    it("takes a deck's Primer under its alias", () => {
        const amulet = playbookCoverageOf([], {
            population: [{ id: "mono-green-amulet-titan", plan: "ramp" }],
            retired: [],
            primers: [{ deck: "amulet-titan", status: "approved" }],
        });
        expect(amulet.population[0].primer).toBe("approved");
        expect(amulet.strayPrimers).toEqual([]);
    });

    it("prints the same table for the same store, in any entry order", () => {
        const text = formatPlaybookCoverage(census);
        const again = playbookCoverageOf([...entries].reverse(), {
            population: [...POPULATION].reverse(),
            retired: RETIRED,
            primers: [
                { deck: "dimir-frog", status: "draft" },
                { deck: "merfolk", status: "draft" },
            ],
            minGames: 2,
        });
        expect(formatPlaybookCoverage(again)).toBe(text);
        expect(text).toContain("tron");
        expect(text).toMatch(/under 5 decided games: 3 decks/);
        expect(text).toMatch(/retired/);
    });
});

describe("deckPrimerOf", () => {
    it("reads the deck and the status, never the words", () => {
        expect(
            deckPrimerOf(
                "---\ndeck: merfolk\nformat: Modern\nstatus: approved\n---\n\nSecret words."
            )
        ).toEqual({ deck: "merfolk", status: "approved" });
        expect(deckPrimerOf("no header")).toBeNull();
    });
});

describe("parsePlaybookCoverageArgs", () => {
    it("needs --store and reads --min-games and --primers", () => {
        expect(() => parsePlaybookCoverageArgs([])).toThrow(/--store/);
        expect(
            parsePlaybookCoverageArgs([
                "--store",
                "a.jsonl",
                "--min-games",
                "10",
            ])
        ).toEqual({ store: "a.jsonl", minGames: 10, primers: null });
        expect(() =>
            parsePlaybookCoverageArgs(["--store", "a", "--min-games", "x"])
        ).toThrow(/--min-games/);
    });
});
