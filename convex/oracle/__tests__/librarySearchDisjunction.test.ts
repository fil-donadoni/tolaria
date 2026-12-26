// "Search your library for a <A> card or a <B> card" (CR 701.23a — the card
// found matches the given description; issue #14329). Two full descriptions,
// each with its own article, lower to `EffectCardFilter.any`: each side keeps
// its own restrictions ("basic" binds only the Plains, the mana value only the
// creature).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const SHEPHERD_LINE =
    "When this creature enters, search your library for a basic Plains card or a creature card with mana value 1 or less, reveal it, put it into your hand, then shuffle.";

function searchFilters(line: string): unknown[] {
    const outcome = compileCard(
        oracleCard({ typeLine: "Creature", oracleText: line })
    );
    if (outcome.state !== "ready")
        throw new Error(`${line}: ${JSON.stringify(outcome)}`);
    return filtersIn(outcome.definition.triggerDescriptors);
}

/** Every `search-library` filter, however deep a "you may" nests the Op. */
function filtersIn(node: unknown): unknown[] {
    if (node === null || typeof node !== "object") return [];
    const record = node as Record<string, unknown>;
    if (record.kind === "search-library") return [record.filter];
    return Object.values(record).flatMap(filtersIn);
}

describe("Disjunctive library search (CR 701.23a)", () => {
    it("golden — Starfield Shepherd", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Starfield Shepherd",
                manaCost: "{3}{W}{W}",
                typeLine: "Creature — Angel",
                power: "3",
                toughness: "2",
                oracleText: `Flying\n${SHEPHERD_LINE}\nWarp {1}{W}`,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition).toEqual({
            name: "Starfield Shepherd",
            types: ["Creature"],
            subtypes: ["Angel"],
            manaCost: { X: 3, W: 2 },
            power: 3,
            toughness: 2,
            oracleText: `Flying\n${SHEPHERD_LINE}\nWarp {1}{W}`,
            staticAbilities: ["flying", "warp"],
            triggerDescriptors: [
                {
                    id: "starfield-shepherd-trigger",
                    oracleText: SHEPHERD_LINE,
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: {
                                any: [
                                    { subtype: "Plains", supertype: "Basic" },
                                    { type: "Creature", manaValueAtMost: 1 },
                                ],
                            },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a basic Plains card or a creature card with mana value 1 or less.",
                            bind: "$found1",
                        },
                        {
                            op: "reveal",
                            player: "controller",
                            cards: { ref: "$found1" },
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found1" },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
            warp: {
                id: "warp",
                description: "Warp {1}{W}",
                mana: { X: 1, W: 1 },
            },
        });
    });

    it("two subtyped lands (Gatecreeper Vine)", () => {
        expect(
            searchFilters(
                "When this creature enters, you may search your library for a basic land card or a Gate card, reveal it, put it into your hand, then shuffle."
            )
        ).toEqual([
            {
                any: [
                    { type: "Land", supertype: "Basic" },
                    { subtype: "Gate" },
                ],
            },
        ]);
    });

    // Neighbours the rule must NOT read: a side the search filter cannot
    // express would widen or narrow what may be found.
    it.each([
        // "with flash" is an ability a card in the library is not asked about.
        "When this creature enters, search your library for an instant card or a card with flash, reveal it, put it into your hand, then shuffle.",
        // Augment is not a filter.
        "When this creature enters, search your library for a host card or a card with augment, reveal it, put it into your hand, then shuffle.",
        // A count other than one over two descriptions.
        "When this creature enters, search your library for up to two basic land cards or a Gate card, reveal them, put them into your hand, then shuffle.",
        // An X inside one side would skip the announced-X gate.
        "When this creature enters, search your library for a basic land card or a creature card with mana value X or less, reveal it, put it into your hand, then shuffle.",
    ])("refuses %s", (line) => {
        const outcome = compileCard(
            oracleCard({ typeLine: "Creature", oracleText: line })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
