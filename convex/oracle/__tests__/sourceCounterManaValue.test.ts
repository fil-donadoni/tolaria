// A target bounded by the source's counter tally, and the reflexive ability a
// counter put on the source triggers — Wishing Well (issue #14673).
//
//  1. GOLDEN, the whole card over the real corpus row (CR 122.1, CR 603.12,
//     CR 608.2g, CR 614.1a).
//  2. REFUSALS — the neighbours the rule does not read (ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { sortKeys } from "../gates";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const WISHING_WELL_TEXT =
    "{T}: Put a coin counter on this artifact. When you do, you may cast target instant or sorcery card with mana value equal to the number of coin counters on this artifact from your graveyard without paying its mana cost. If that spell would be put into your graveyard, exile it instead. Activate only as a sorcery.";

const compile = (name: string, oracleText: string) =>
    compileCard(
        oracleCard({
            name,
            manaCost: "{3}{U}",
            typeLine: "Artifact",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );

describe("a mana value equal to the source's counters (CR 122.1, issue #14673)", () => {
    it("Wishing Well: put a counter, then cast a card of that mana value", () => {
        const outcome = compile("Wishing Well", WISHING_WELL_TEXT);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Wishing Well",
                types: ["Artifact"],
                manaCost: { X: 3, U: 1 },
                oracleText: WISHING_WELL_TEXT,
                activatedAbilities: [
                    {
                        id: "wishing-well-ability",
                        oracleText: WISHING_WELL_TEXT,
                        cost: { tap: true },
                        useStack: true,
                        sorcerySpeedOnly: true,
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "coin",
                                target: { ref: "$source" },
                                count: 1,
                                bindCount: "$placed1",
                            },
                            {
                                op: "if",
                                predicate: {
                                    left: { ref: "$placed1" },
                                    op: "ge",
                                    right: 1,
                                },
                                then: [
                                    {
                                        op: "reflexiveTrigger",
                                        oracleText:
                                            "When you do, you may cast target instant or sorcery card with mana value equal to the number of coin counters on this artifact from your graveyard without paying its mana cost. If that spell would be put into your graveyard, exile it instead.",
                                        targetRequirement: {
                                            type: ["Instant", "Sorcery"],
                                            count: 1,
                                            mvFilter: {
                                                equals: {
                                                    sourceCounters: "coin",
                                                },
                                            },
                                            zone: "graveyard",
                                            controller: "you",
                                        },
                                        effects: [
                                            {
                                                op: "castDuringResolution",
                                                card: { target: 0 },
                                                player: "controller",
                                                source: "graveyard",
                                                free: true,
                                                exilesOnResolve: true,
                                            },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it.each([
        [
            "a battlefield target",
            "{T}: Destroy target creature with mana value equal to the number of charge counters on this artifact.",
        ],
        [
            "another object's counters",
            "{T}: You may cast target sorcery card with mana value equal to the number of coin counters on that creature from your graveyard without paying its mana cost.",
        ],
        [
            "a reflexive ability behind counters put on a target",
            "{T}: Put a coin counter on target artifact. When you do, draw a card.",
        ],
    ])("refuses %s", (_, oracleText) => {
        expect(compile("Probe", oracleText).state).toBe("unparsed");
    });
});
