// "This creature gets +1/+1 for each other creature … named <self>." — a live
// layer-7c buff counting the permanents that share the source's name
// (CR 613.4c, CR 201.2).
//
//  1. GOLDEN — Relentless Rats (every battlefield), Timberpack Wolf (its
//     controller's); Seven Dwarves' word order leaves only its other line.
//  2. BEHAVIOUR — whose permanents count, by which name, and across the wire.
//  3. REFUSALS — another card's name and the unscoped form stay unparsed.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { compileCard } from "../compile";
import { staticSlot } from "../grammar/slots/staticSlot";
import { SELF_MARKER } from "../normalize";
import { oracleCard, parseContext } from "./oracle.fixture";

const compiled = (name: string, line: string) => {
    const outcome = compileCard(
        oracleCard({
            name,
            manaCost: "{1}{B}{B}",
            typeLine: "Creature — Rat",
            oracleText: line,
            power: "2",
            toughness: "2",
        })
    );
    if (outcome.state === "unparsed")
        throw new Error(outcome.gaps.map((g) => g.reason).join("; "));
    return outcome.definition;
};

const RATS_LINE =
    "This creature gets +1/+1 for each other creature on the battlefield named Relentless Rats.";
const WOLF_LINE =
    "This creature gets +1/+1 for each other creature you control named Timberpack Wolf.";

const buff = (filter: object) => [
    {
        kind: "pt-buff",
        appliesTo: "self",
        power: 1,
        toughness: 1,
        count: { kind: "controlled-permanents", filter },
    },
];

describe("namesake count — golden (CR 613.4c, CR 201.2)", () => {
    it("Relentless Rats counts every battlefield", () => {
        expect(
            compiled("Relentless Rats", RATS_LINE).compiledStaticEffects
        ).toEqual(
            buff({
                types: "Creature",
                name: "Relentless Rats",
                excludeSource: true,
            })
        );
    });

    it("Timberpack Wolf counts its controller's", () => {
        expect(
            compiled("Timberpack Wolf", WOLF_LINE).compiledStaticEffects
        ).toEqual(
            buff({
                types: "Creature",
                name: "Timberpack Wolf",
                excludeSource: true,
                controllerRelation: "you",
            })
        );
    });

    it("Seven Dwarves' word order reads the same; only its other line is a gap", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Seven Dwarves",
                manaCost: "{2}{R}",
                typeLine: "Creature — Dwarf",
                oracleText:
                    "This creature gets +1/+1 for each other creature named Seven Dwarves you control.\nA deck can have up to seven cards named Seven Dwarves.",
                power: "2",
                toughness: "2",
            })
        );
        expect(outcome.state).toBe("unparsed");
        if (outcome.state !== "unparsed") return;
        expect(outcome.gaps.map((g) => g.fragment)).toEqual([
            `A deck can have up to seven cards named ${SELF_MARKER}.`,
        ]);
    });
});

describe("namesake count — behaviour (CR 201.2, CR 613.4c)", () => {
    const COUNTER = "00000000-0000-4000-8000-000147890001";
    const OTHER = "00000000-0000-4000-8000-000147890002";

    /** The counting creature with a namesake on each side and an unrelated
     *  Rat beside it. */
    const stats = (name: string, line: string) =>
        withTemporaryDefinition(
            {
                ...compiled(name, line),
                id: COUNTER,
                rarity: "common",
            } as CardDefinition,
            () =>
                withTemporaryDefinition(
                    {
                        id: OTHER,
                        name: "Unrelated Rat",
                        rarity: "common",
                        manaCost: {},
                        types: ["Creature"],
                        subtypes: ["Rat"],
                        power: 1,
                        toughness: 1,
                    } as CardDefinition,
                    () => {
                        const on = (def: string, id: string, who: string) =>
                            makeInstance(def, {
                                id,
                                controllerId: who,
                                ownerId: who,
                            });
                        const state = makeState({
                            players: [
                                makePlayer("p1", {
                                    battlefield: [
                                        on(COUNTER, "self", "p1"),
                                        on(COUNTER, "mine", "p1"),
                                        on(OTHER, "unrelated", "p1"),
                                    ],
                                }),
                                makePlayer("p2", {
                                    battlefield: [on(COUNTER, "theirs", "p2")],
                                }),
                            ],
                        });
                        const read = (s: typeof state) => {
                            const self = s.players[0].battlefield.find(
                                (c) => c.id === "self"
                            )!;
                            return [
                                getEffectivePower(s, self),
                                getEffectiveToughness(s, self),
                            ];
                        };
                        const wire = projectPublicState(
                            state,
                            1,
                            "p1"
                        ) as unknown as typeof state;
                        expect(read(wire)).toEqual(read(state));
                        return read(state);
                    }
                )
        );

    it('"on the battlefield" counts the opponent\'s namesake, never itself or another Rat', () => {
        expect(stats("Relentless Rats", RATS_LINE)).toEqual([4, 4]);
    });

    it('"you control" counts only its controller\'s', () => {
        expect(stats("Timberpack Wolf", WOLF_LINE)).toEqual([3, 3]);
    });
});

describe("namesake count — refusals", () => {
    it.each([
        "This creature gets +1/+1 for each other creature on the battlefield named Plague Rats.",
        `This creature gets +1/+1 for each other creature named ${SELF_MARKER}.`,
        `This creature gets +1/+1 for each creature on the battlefield named ${SELF_MARKER}.`,
    ])("refuses %s", (line) => {
        expect(staticSlot.run(line, parseContext()).ok).toBe(false);
    });
});
