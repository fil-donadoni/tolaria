// Library window split: "Look at the top three cards of your library. Put one
// of them into your hand, put one of them on the bottom of your library, and
// exile one of them. You may play the exiled card this turn."
// CR 701.20e — a look follows the rules of a reveal, shown to one player.
// CR 608.2c — the instructions run in order over the one window.
//
//  1. GOLDEN — Expressive Iteration compiled whole: a bound look
//     (`libraryLook`), a pick into the hand, a pick into exile granted "play
//     this turn" (`grantCastFromExile`, CR 305.1 — "play", lands included),
//     and the one card left on the bottom.
//  2. REFUSALS — the split after a reveal, over a window that is not three
//     cards wide, with no play sentence after it, and the play sentence after
//     an exile of the top of a library (a form no fixture pins).
//  3. BEHAVIOUR — the compiled script run through the real interpreter: the
//     hand pick, the exile pick (playable, lands included), the last card on
//     the very bottom under the untouched rest of the library, and a library
//     of two (the hand pick, then the exile pick, nothing bottomed).

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function sorcery(name: string, oracleText: string) {
    return oracleCard({
        name,
        manaCost: "{U}{R}",
        oracleText,
        typeLine: "Sorcery",
        power: undefined,
        toughness: undefined,
    });
}

const SPLIT =
    "Put one of them into your hand, put one of them on the bottom of your library, and exile one of them.";
const PLAY = "You may play the exiled card this turn.";

describe("Library window split — golden (CR 701.20e, CR 608.2c)", () => {
    it("look at three, one each to hand, bottom and exile, play it this turn: Expressive Iteration", () => {
        const text = `Look at the top three cards of your library. ${SPLIT} ${PLAY}`;
        const outcome = compileCard(sorcery("Expressive Iteration", text));
        if (outcome.state === "unparsed")
            throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Expressive Iteration",
                types: ["Sorcery"],
                manaCost: { U: 1, R: 1 },
                oracleText: text,
                effects: [
                    {
                        op: "libraryLook",
                        action: "look",
                        player: "controller",
                        count: 3,
                        bind: "$window1",
                    },
                    {
                        op: "choice",
                        kind: "choose-library-card",
                        player: "controller",
                        zone: "library",
                        candidates: [{ ref: "$window1" }],
                        count: 1,
                        prompt: "Put one of them into your hand.",
                        bind: "$hand2",
                    },
                    {
                        op: "moveZone",
                        cards: { ref: "$hand2" },
                        player: "controller",
                        from: "library",
                        to: "hand",
                    },
                    {
                        op: "choice",
                        kind: "choose-library-card",
                        player: "controller",
                        zone: "library",
                        candidates: [{ ref: "$window1" }],
                        count: 1,
                        prompt: "Exile one of them. The other goes on the bottom of your library.",
                        bind: "$exiled3",
                    },
                    {
                        op: "moveZone",
                        cards: { ref: "$exiled3" },
                        player: "controller",
                        from: "library",
                        to: "exile",
                    },
                    {
                        op: "grantCastFromExile",
                        card: { ref: "$exiled3" },
                        player: "controller",
                        window: "this-turn",
                        includesLand: true,
                    },
                    {
                        op: "moveZone",
                        cards: { ref: "$window1" },
                        player: "controller",
                        from: "library",
                        to: "library-bottom-random",
                    },
                ],
            })
        );
    });
});

describe("Library window split — refusals (fail-closed)", () => {
    const refused = (text: string) =>
        expect(compileCard(sorcery("Probe", text)).state).toBe("unparsed");

    it("refuses the split after a reveal (CR 701.20a)", () =>
        refused(
            `Reveal the top three cards of your library. ${SPLIT} ${PLAY}`
        ));
    it("refuses the split over a window that is not three cards wide", () =>
        refused(
            `Look at the top four cards of your library. ${SPLIT} ${PLAY}`
        ));
    it("refuses the split with no play sentence after it", () =>
        refused(`Look at the top three cards of your library. ${SPLIT}`));
    it("refuses the play sentence after an exile of the top of a library", () =>
        refused(`Exile the top card of your library. ${PLAY}`));
});

describe("Library window split — behaviour (CR 701.20e, CR 305.1)", () => {
    const TEXT = `Look at the top three cards of your library. ${SPLIT} ${PLAY}`;
    const ID = "test-14120-library-window-split";

    function run(libraryIds: string[], picks: string[][]) {
        const outcome = compileCard(sorcery("Expressive Iteration", TEXT));
        if (outcome.state === "unparsed") throw new Error("unparsed");
        const definition = {
            ...outcome.definition,
            id: ID,
            rarity: "uncommon",
        } as unknown as CardDefinition;
        return withTemporaryDefinition(definition, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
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
            for (const pick of picks) submitChoice(state, pick);
            return state;
        });
    }

    it("one to hand, one exiled and playable this turn, the last on the bottom", () => {
        const state = run(["a", "b", "c", "d", "e"], [["a"], ["c"]]);
        expect(state.pendingChoices ?? []).toEqual([]);
        const p1 = state.players[0];
        expect(p1.hand.map((c) => c.id)).toEqual(["a"]);
        expect(p1.exile.map((c) => c.id)).toEqual(["c"]);
        expect(p1.exile[0]!.castableFromExileBy).toBe("p1");
        expect(p1.exile[0]!.castableFromExileIncludesLand).toBe(true);
        expect(p1.library.map((c) => c.id)).toEqual(["d", "e", "b"]);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.players[0]!.hand.length).toBe(1);
        expect(projected.players[0]!.exile.length).toBe(1);
        expect(projected.players[0]!.library.count).toBe(3);
    });

    it("a library of two: one to hand, the other exiled, nothing bottomed", () => {
        const state = run(["a", "b"], [["b"], ["a"]]);
        const p1 = state.players[0];
        expect(p1.hand.map((c) => c.id)).toEqual(["b"]);
        expect(p1.exile.map((c) => c.id)).toEqual(["a"]);
        expect(p1.library).toHaveLength(0);
    });
});
