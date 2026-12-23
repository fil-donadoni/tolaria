// Library top, counted window: "Look at the top X cards of your library, where
// X is <count>." (CR 107.3 — the tail defines X; CR 401.4 — the look and its
// routing; CR 701.20a — the card a pick shows.)
//
//  1. GOLDEN — the corpus cards printing the form compile to their fixed-width
//     twin with the window `look` replaced by the count the tail defines:
//     Seismic Sense (lands you control, optional reveal pick, random bottom),
//     Machinate (artifacts you control, one of those cards) and Worldly
//     Counsel (Domain).
//  2. REFUSALS — a tail the count cannot express, a reveal window, and an X
//     the line never prints.
//  3. BEHAVIOUR — the compiled script run through the real interpreter: the
//     window is as wide as the lands the controller has.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards/catalogue";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function sorcery(name: string, manaCost: string, oracleText: string) {
    return oracleCard({
        name,
        manaCost,
        oracleText,
        typeLine: "Sorcery",
        power: undefined,
        toughness: undefined,
    });
}

function effectsOf(name: string, text: string) {
    const outcome = compileCard(sorcery(name, "{1}{G}", text));
    if (outcome.state === "unparsed")
        throw new Error(`${name} unparsed: ${JSON.stringify(outcome.gaps)}`);
    return (
        outcome.definition as unknown as { effects: Record<string, unknown>[] }
    ).effects;
}

const SEISMIC_TAIL =
    "You may reveal a creature or land card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.";
const ONE_OF_THOSE =
    "Put one of those cards into your hand and the rest on the bottom of your library in any order.";
const LANDS = {
    count: {
        zone: "battlefield",
        controller: "controller",
        filter: { type: ["Land"] },
    },
};

describe("Library top counted window — golden (CR 107.3, CR 401.4)", () => {
    it("Seismic Sense: the lands you control, an optional reveal pick, the rest at random", () => {
        const counted = effectsOf(
            "Seismic Sense",
            `Look at the top X cards of your library, where X is the number of lands you control. ${SEISMIC_TAIL}`
        );
        const fixed = effectsOf(
            "Seismic Sense",
            `Look at the top four cards of your library. ${SEISMIC_TAIL}`
        );
        expect(counted).toEqual([{ ...fixed[0], look: LANDS }]);
        expect(counted[0]).toMatchObject({
            op: "lookDistribute",
            optional: true,
            randomBottom: true,
        });
    });

    it("Machinate: the artifacts you control, one of those cards", () => {
        const counted = effectsOf(
            "Machinate",
            `Look at the top X cards of your library, where X is the number of artifacts you control. ${ONE_OF_THOSE}`
        );
        const fixed = effectsOf(
            "Machinate",
            `Look at the top four cards of your library. ${ONE_OF_THOSE}`
        );
        expect(counted).toEqual([
            {
                ...fixed[0],
                look: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: ["Artifact"] },
                    },
                },
            },
        ]);
    });

    it("Worldly Counsel: the Domain", () => {
        const counted = effectsOf(
            "Worldly Counsel",
            `Look at the top X cards of your library, where X is the number of basic land types among lands you control. ${ONE_OF_THOSE}`
        );
        const fixed = effectsOf(
            "Worldly Counsel",
            `Look at the top four cards of your library. ${ONE_OF_THOSE}`
        );
        expect(counted).toHaveLength(1);
        expect(counted[0]!.look).not.toBe(4);
        expect(counted[0]).toEqual({ ...fixed[0], look: counted[0]!.look });
    });
});

describe("Library top counted window — refusals", () => {
    const refused = (text: string) =>
        expect(compileCard(sorcery("Probe", "{1}{G}", text)).state).toBe(
            "unparsed"
        );

    it("a reveal window with a counted width", () =>
        refused(
            `Reveal the top X cards of your library, where X is the number of lands you control. ${ONE_OF_THOSE}`
        ));
    it("a tail the count does not read", () =>
        refused(
            `Look at the top X cards of your library, where X is your life total. ${ONE_OF_THOSE}`
        ));
    it("a tail defining an X the line does not print", () =>
        refused(
            `Look at the top four cards of your library, where X is the number of lands you control. ${ONE_OF_THOSE}`
        ));
});

describe("Library top counted window — behaviour (CR 107.3)", () => {
    const ID = "test-11599-library-top-counted";
    const FOREST = getCardByName("Forest").id;

    function run(lands: number, libraryIds: string[], pick?: string[]) {
        const definition = {
            ...(
                compileCard(
                    sorcery(
                        "Machinate",
                        "{1}{G}",
                        `Look at the top X cards of your library, where X is the number of lands you control. ${ONE_OF_THOSE}`
                    )
                ) as unknown as { definition: object }
            ).definition,
            id: ID,
            rarity: "uncommon",
        } as unknown as CardDefinition;
        return withTemporaryDefinition(definition, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: Array.from({ length: lands }, (_, i) =>
                            makeInstance(FOREST, {
                                id: `land-${i}`,
                                controllerId: "p1",
                            })
                        ),
                        library: libraryIds.map((id) =>
                            makeInstance(ID, {
                                id,
                                controllerId: "p1",
                                ownerId: "p1",
                                zone: "library",
                            })
                        ),
                    }),
                    makePlayer("p2"),
                ],
            });
            pushSpell(state, ID, "p1");
            resolveTopOfStack(state);
            const choice = state.pendingChoices?.[0] as unknown as
                | { candidates?: string[]; options?: string[] }
                | undefined;
            if (pick !== undefined) submitChoice(state, pick);
            return { state, choice };
        });
    }

    it("three lands: a window of three, the pick to hand, the other two bottomed", () => {
        const { state, choice } = run(3, ["a", "b", "c", "d", "e"], ["b"]);
        const offered = JSON.stringify(choice);
        for (const id of ["a", "b", "c"]) expect(offered).toContain(`"${id}"`);
        for (const id of ["d", "e"]) expect(offered).not.toContain(`"${id}"`);
        const p1 = state.players[0]!;
        expect(p1.hand.map((c) => c.id)).toEqual(["b"]);
        expect(p1.library.map((c) => c.id)).toEqual(["d", "e", "a", "c"]);
    });

    it("no lands: no window, nothing taken", () => {
        const { state } = run(0, ["a", "b"]);
        expect(state.players[0]!.hand).toHaveLength(0);
        expect(state.players[0]!.library.map((c) => c.id)).toEqual(["a", "b"]);
    });
});
