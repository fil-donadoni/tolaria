// The "Proliferate" Verb Frame (issue #10532): CR 701.34a's bare keyword
// action, lowered to the `proliferate` Op for the resolving controller.
//
//  1. GOLDENS — real corpus cards compiled whole and compared with `sortKeys`
//     equality: the action on a spell (Steady Progress), as an enters
//     trigger's body (Kiora's Dambreaker), as an activated ability's effect
//     (Throne of Geth) and behind a `then` chain (Grim Affliction).
//  2. REFUSALS — the neighbours the sentence must NOT read: "proliferate
//     twice" / "X times" (repeated actions, other sentences) and the
//     "proliferate, then choose … this way" rider.
//
// No golden fixture: every card graduates to `ready` with no smoke skip form
// to clear (the Op's skip is Op-covered, `suspends-for-input`), which
// `goldenFixtures.test.ts` refuses. The engine half is
// `convex/gre/__tests__/proliferate.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const REMINDER =
    "(Choose any number of permanents and/or players, then give each another counter of each kind already there.)";

/** Steady Progress's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const STEADY_PROGRESS: OracleCard = {
    oracleId: "d2145ad3-fe7e-459b-b155-1b3ed089e936",
    name: "Steady Progress",
    manaCost: "{2}{U}",
    typeLine: "Instant",
    oracleText: `Proliferate. ${REMINDER}\nDraw a card.`,
    layout: "normal",
};

/** Kiora's Dambreaker's corpus row, verbatim. */
const KIORAS_DAMBREAKER: OracleCard = {
    oracleId: "795b903b-5260-4c06-b26f-a89cecdfa1f8",
    name: "Kiora's Dambreaker",
    manaCost: "{5}{U}",
    typeLine: "Creature — Leviathan",
    oracleText: `When this creature enters, proliferate. ${REMINDER}`,
    power: "5",
    toughness: "6",
    layout: "normal",
};

/** Throne of Geth's corpus row, verbatim. */
const THRONE_OF_GETH: OracleCard = {
    oracleId: "5a5f39ab-21b4-415f-aa1f-d8fad420d372",
    name: "Throne of Geth",
    manaCost: "{2}",
    typeLine: "Artifact",
    oracleText: `{T}, Sacrifice an artifact: Proliferate. ${REMINDER}`,
    layout: "normal",
};

/** Grim Affliction's corpus row, verbatim. */
const GRIM_AFFLICTION: OracleCard = {
    oracleId: "411ba1a2-30bb-4618-b874-6be0d996f07d",
    name: "Grim Affliction",
    manaCost: "{2}{B}",
    typeLine: "Instant",
    oracleText: `Put a -1/-1 counter on target creature, then proliferate. ${REMINDER}`,
    layout: "normal",
};

const PROLIFERATE = { op: "proliferate", player: "controller" } as const;

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const refused = (card: OracleCard) => compileCard(card).state === "unparsed";

const sorceryProbe = (oracleText: string) =>
    oracleCard({
        name: "Probe Sorcery",
        manaCost: "{X}{U}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });

describe("'Proliferate' effect clause — goldens (issue #10532)", () => {
    it("Steady Progress: the bare action on a spell, before a draw", () => {
        expect(sortKeys(compiled(STEADY_PROGRESS))).toEqual(
            sortKeys({
                name: "Steady Progress",
                types: ["Instant"],
                manaCost: { X: 2, U: 1 },
                oracleText: STEADY_PROGRESS.oracleText,
                effects: [
                    PROLIFERATE,
                    { op: "draw", player: "controller", count: 1 },
                ],
            })
        );
    });

    it("Kiora's Dambreaker: the action as an enters trigger's body", () => {
        const def = compiled(KIORAS_DAMBREAKER);
        expect(def.compiledTriggeredAbilities).toHaveLength(1);
        expect(def.compiledTriggeredAbilities?.[0]?.effects).toEqual([
            PROLIFERATE,
        ]);
    });

    it("Throne of Geth: the action as an activated ability's effect", () => {
        const def = compiled(THRONE_OF_GETH);
        expect(def.activatedAbilities).toHaveLength(1);
        expect(def.activatedAbilities?.[0]?.effects).toEqual([PROLIFERATE]);
    });

    it("Grim Affliction: the action behind a `then` chain", () => {
        expect(compiled(GRIM_AFFLICTION).effects).toEqual([
            {
                op: "counters",
                action: "add",
                counter: "-1/-1",
                target: { target: 0 },
                count: 1,
            },
            PROLIFERATE,
        ]);
    });
});

describe("'Proliferate' effect clause — refusals (issue #10532)", () => {
    it("refuses 'proliferate twice' (a repeated action, another sentence)", () => {
        expect(refused(sorceryProbe("Proliferate twice."))).toBe(true);
    });

    it("refuses 'proliferate X times'", () => {
        expect(refused(sorceryProbe("Proliferate X times."))).toBe(true);
    });

    it("refuses the 'then choose … this way' rider", () => {
        expect(
            refused(
                sorceryProbe(
                    "Proliferate, then choose any number of permanents you control that had a counter put on them this way. Those permanents phase out."
                )
            )
        ).toBe(true);
    });
});
