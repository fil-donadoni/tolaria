// `playbook:deck-fingerprint` (PRD issue #12502): a decklist leaves as one
// row — the Generated Vector's card columns summed over the list and the
// Deck Needs columns read on it, every column one the vector already has;
// the same list writes the same bytes; a deck id the population does not
// hold is refused by name; a retired list the store still names has its row
// and is never played (issue #13360). Then the script half's flags.

import { describe, expect, it } from "vitest";
import { tryGetCardByName } from "../../convex/cards/catalogue";
import {
    generatedColumns,
    withAdmittedCapabilities,
} from "../../convex/gre/ai/generatedVector/columns";
import {
    deckFingerprintOf,
    fingerprintDecks,
    parsePlaybookDeckFingerprintArgs,
    type FingerprintDeck,
} from "../lib/playbook-deck-fingerprint";
import { RETIRED_DECKS } from "../lib/playbook-synthetic-decks";
import {
    retiredDecks,
    syntheticPopulation,
} from "../lib/playbook-synthetic-population";

/** One entry per copy, as the population seats a deck. */
function seated(id: string, entries: [string, number][]): FingerprintDeck {
    const cards: FingerprintDeck["cards"][number][] = [];
    for (const [name, count] of entries) {
        const def = tryGetCardByName(name);
        if (!def) throw new Error(`the fixture names no card ${name}`);
        for (let i = 0; i < count; i++) {
            cards.push({ cardId: def.id, cardName: def.name });
        }
    }
    return { id, cards };
}

/** Three Urza lands that wait for each other (three requirements of the
 *  list), the land tutor that fetches them, and two plain spells. */
const TRON_BOLTS: [string, number][] = [
    ["Lightning Bolt", 4],
    ["Grizzly Bears", 2],
    ["Urza's Tower", 1],
    ["Urza's Mine", 1],
    ["Urza's Power Plant", 1],
    ["Sylvan Scrying", 1],
];

describe("a deck's fingerprint (PRD issue #12502)", () => {
    it("sums the card columns over the list and reads its Deck Needs, every column the vector's own", () => {
        const row = deckFingerprintOf(seated("tron-bolts", TRON_BOLTS));
        expect(row.deckId).toBe("tron-bolts");
        expect(row.columns).toMatchObject({
            "deck.cards": 10,
            "deck.type.Instant": 4,
            "deck.type.Creature": 2,
            "deck.type.Land": 3,
            "deck.type.Sorcery": 1,
            "deck.op.dealDamage.spell": 4,
            "deck.cost.mana.R": 4,
            "deck.cost.mana.G": 3,
            "deck.cost.manaValue": 10,
            "deck.need.requirements": 3,
            "deck.need.searches": 1,
        });
        // No column is written here: each is a Generated Vector column (the
        // seat's hand, or its Deck Needs) renamed, and none is a fact of the
        // position it was read on (life, the step, mana available).
        const vector = new Set(generatedColumns());
        for (const name of Object.keys(row.columns)) {
            const source =
                name === "deck.cards"
                    ? "cards.hand.self"
                    : name.startsWith("deck.need.")
                      ? `${name.slice("deck.".length)}.self`
                      : `${name.slice("deck.".length)}.hand.self`;
            expect(vector.has(source), name).toBe(true);
        }
        expect(Object.values(row.columns)).not.toContain(0);
    });

    it("writes the same bytes for the same list, in whatever order it is given", () => {
        const once = JSON.stringify(
            deckFingerprintOf(seated("tron-bolts", TRON_BOLTS))
        );
        const again = JSON.stringify(
            deckFingerprintOf(seated("tron-bolts", TRON_BOLTS))
        );
        const reversed = JSON.stringify(
            deckFingerprintOf(seated("tron-bolts", [...TRON_BOLTS].reverse()))
        );
        expect(again).toBe(once);
        expect(reversed).toBe(once);
    });

    it("sums the derived Capabilities of the admitted rows over the list (ADR 0192)", () => {
        const landfall = seated("landfall", [
            ["Forest", 6],
            ["Rampant Growth", 2],
            ["Lotus Cobra", 3],
            ["Lightning Bolt", 4],
        ]);
        const admitted = withAdmittedCapabilities(
            [
                { goal: "land-enters", relation: "enabler" },
                { goal: "land-enters", relation: "payoff" },
            ],
            () => deckFingerprintOf(landfall)
        );
        // The two ramp spells; a basic land is the turn's own land drop.
        expect(admitted.columns["deck.cap.land-enters.enabler"]).toBe(2);
        expect(admitted.columns["deck.cap.land-enters.payoff"]).toBe(3);
        // Not admitted, the family is not there at all.
        const plain = withAdmittedCapabilities([], () =>
            deckFingerprintOf(landfall)
        );
        expect(
            Object.keys(plain.columns).filter((n) => n.startsWith("deck.cap."))
        ).toEqual([]);
    });

    it("refuses a deck id it does not know, by name, and one the population left out, with why", () => {
        const decks = [{ id: "burn" }, { id: "elves" }];
        const left = ["stasis (not fully playable)", "vc-x: Some Card"];
        expect(fingerprintDecks(decks, left, undefined)).toEqual(decks);
        expect(fingerprintDecks(decks, left, ["elves"])).toEqual([
            { id: "elves" },
        ]);
        expect(() => fingerprintDecks(decks, left, ["nope"])).toThrow(
            /deck nope is neither a deck of the population \(one of burn, elves\) nor a retired list \(none\)/
        );
        expect(() => fingerprintDecks(decks, left, ["stasis"])).toThrow(
            /deck stasis is left out of the population: stasis \(not fully playable\)/
        );
        expect(() => fingerprintDecks(decks, left, ["vc-x"])).toThrow(
            /vc-x: Some Card/
        );
    });
});

describe("a retired list the store still names (issue #13360)", () => {
    it("fingerprints Eldrazi Ramp from its list before PR #11855, on the code path of every deck", () => {
        const { decks, left } = retiredDecks();
        expect(left).toEqual([]);
        const eldrazi = decks.find((d) => d.id === "eldrazi-ramp");
        expect(eldrazi).toBeDefined();
        const row = deckFingerprintOf(eldrazi!);
        expect(row.deckId).toBe("eldrazi-ramp");
        expect(row.columns["deck.cards"]).toBe(60);
        // The two cards the 2026-12 bans took are in it: the list as played.
        expect(row.list).toContainEqual(["Basking Broodscale", 4]);
        expect(row.list).toContainEqual(["Malevolent Rumble", 4]);
        expect(row.list).toContainEqual(["Emrakul, the Promised End", 4]);
    });

    it("is fingerprinted, never played: the population does not hold a retired id", () => {
        const { decks } = syntheticPopulation(process.cwd());
        const played = new Set(decks.map((d) => d.id));
        for (const retired of RETIRED_DECKS) {
            expect(played.has(retired.id), retired.id).toBe(false);
        }
    });

    it("writes the population's rows then the retired ones, takes a retired id by name and still refuses an id that is neither", () => {
        const decks = [{ id: "burn" }, { id: "elves" }];
        const retired = [{ id: "eldrazi-ramp" }];
        expect(fingerprintDecks(decks, [], undefined, retired)).toEqual([
            { id: "burn" },
            { id: "elves" },
            { id: "eldrazi-ramp" },
        ]);
        expect(
            fingerprintDecks(decks, [], ["eldrazi-ramp", "burn"], retired)
        ).toEqual([{ id: "eldrazi-ramp" }, { id: "burn" }]);
        expect(() => fingerprintDecks(decks, [], ["nope"], retired)).toThrow(
            /deck nope is neither a deck of the population \(one of burn, elves\) nor a retired list \(one of eldrazi-ramp\)/
        );
    });

    it("refuses a retired id the population holds again: one id, one list", () => {
        expect(() =>
            fingerprintDecks([{ id: "burn" }], [], undefined, [{ id: "burn" }])
        ).toThrow(/deck burn is both a deck of the population and retired/);
    });
});

describe("playbook:deck-fingerprint flags", () => {
    it("reads --out and a comma list of --deck ids", () => {
        expect(
            parsePlaybookDeckFingerprintArgs([
                "--out",
                "/tmp/f.jsonl",
                "--deck",
                "burn,elves",
            ])
        ).toEqual({ out: "/tmp/f.jsonl", decks: ["burn", "elves"] });
        expect(parsePlaybookDeckFingerprintArgs([])).toEqual({});
    });

    it("refuses an unknown flag and a flag with no value", () => {
        expect(() =>
            parsePlaybookDeckFingerprintArgs(["--decks", "x"])
        ).toThrow(/unknown flag --decks/);
        expect(() => parsePlaybookDeckFingerprintArgs(["--deck"])).toThrow(
            /--deck needs a value/
        );
    });
});
