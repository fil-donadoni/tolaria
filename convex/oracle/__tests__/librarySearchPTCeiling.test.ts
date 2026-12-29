// "Search your library for a creature card with power|toughness N or less"
// (CR 701.23a — the card found matches the given description; CR 208.1 — a
// creature card's power and toughness are printed in its lower right corner).
// The ceiling lowers to `EffectCardFilter.powerAtMost` / `toughnessAtMost`,
// read off the library card by `getLibraryCards`. A floor ("or greater") is a
// different reading and stays refused, as does a bound shared by both values.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const RECRUITER_LINE =
    "When this creature enters, you may search your library for a creature card with toughness 2 or less, reveal it, put it into your hand, then shuffle.";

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

describe("Library search with a power or toughness ceiling (CR 701.23a, CR 208.1)", () => {
    it("golden — Recruiter of the Guard (toughness)", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Recruiter of the Guard",
                manaCost: "{2}{W}",
                typeLine: "Creature — Human Soldier",
                power: "1",
                toughness: "1",
                oracleText: RECRUITER_LINE,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition).toEqual({
            name: "Recruiter of the Guard",
            types: ["Creature"],
            subtypes: ["Human", "Soldier"],
            manaCost: { X: 2, W: 1 },
            power: 1,
            toughness: 1,
            oracleText: RECRUITER_LINE,
            triggerDescriptors: [
                {
                    id: "recruiter-of-the-guard-trigger",
                    oracleText: RECRUITER_LINE,
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Search your library for a creature card with toughness 2 or less, reveal it, put it into your hand, then shuffle?",
                            bind: "$may2",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may2" },
                            then: [
                                {
                                    op: "choice",
                                    kind: "search-library",
                                    player: "controller",
                                    zone: "library",
                                    filter: {
                                        type: "Creature",
                                        toughnessAtMost: 2,
                                    },
                                    count: { min: 0, max: 1 },
                                    prompt: "Search your library for a creature card with toughness 2 or less.",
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
                },
            ],
        });
    });

    it("a power ceiling (Imperial Recruiter)", () => {
        expect(
            searchFilters(
                "When this creature enters, search your library for a creature card with power 2 or less, reveal it, put it into your hand, then shuffle."
            )
        ).toEqual([{ type: "Creature", powerAtMost: 2 }]);
    });

    it("a power ceiling on up to two cards (Calmwater Mentor)", () => {
        expect(
            searchFilters(
                "When this creature enters, you may search your library for up to two creature cards with power 2 or less, reveal them, put them into your hand, then shuffle."
            )
        ).toEqual([{ type: "Creature", powerAtMost: 2 }]);
    });

    // Neighbours the rule must NOT read.
    it.each([
        // A floor: no filter key bounds a library card's power from below.
        "When this creature enters, search your library for a creature card with power 4 or greater, reveal it, put it into your hand, then shuffle.",
        "When this creature enters, search your library for a creature card with toughness 4 or greater, reveal it, put it into your hand, then shuffle.",
        // Either value: a disjunction two conjunct keys cannot say (Rootless Yew).
        "When this creature dies, search your library for a creature card with power or toughness 6 or greater, reveal it, put it into your hand, then shuffle.",
        // An exact value is no ceiling.
        "When this creature enters, search your library for a creature card with power 2, reveal it, put it into your hand, then shuffle.",
    ])("refuses %s", (line) => {
        const outcome = compileCard(
            oracleCard({ typeLine: "Creature", oracleText: line })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
