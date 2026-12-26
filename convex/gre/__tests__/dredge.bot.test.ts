// CR 702.52a / 616.1e — the Bot answers a dredge pick. A dredge card in the
// drawing player's graveyard raises a `replacement-order` choice whose
// options are the dredge and "Draw normally". The Bot enumerates one
// candidate per option and the search picks one of them: it never waits on
// the choice. Search values each through the same submit primitive, so the
// milled cards and the card returned to hand are read off the resulting
// state, never from a neutral default.
import { beforeAll, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { choiceCandidates } from "../ai/choiceCandidates";
import { applyReplacementOrderSubmit } from "../pendingChoiceSubmit";
import { DRAW_NORMALLY_OPTION_ID } from "../replacements";
import { searchWithTrace } from "../search";
import { resolveTopOfStack, type GameState } from "../state";

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const DREDGER = "test-bot-702-52-dredger";
const DRAW_ONE = "test-bot-702-52-draw-one";

beforeAll(() => {
    registerTokenDefinition({
        id: DREDGER,
        name: DREDGER,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        staticAbilities: ["dredge 2"],
    });
    registerTokenDefinition({
        id: DRAW_ONE,
        name: DRAW_ONE,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Sorcery"],
        effects: [{ op: "draw", player: "controller", count: 1 } as EffectOp],
    });
});

function dredgePick(): GameState {
    const library = (owner: string) =>
        Array.from({ length: 10 }, (_, i) =>
            makeInstance(BEARS, {
                id: `${owner}-lib-${i}`,
                ownerId: owner,
                zone: "library",
            })
        );
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: library("p1"),
                graveyard: [
                    makeInstance(DREDGER, {
                        id: "gy-dredger",
                        ownerId: "p1",
                        zone: "graveyard",
                    }),
                ],
            }),
            makePlayer("p2", { library: library("p2") }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    pushSpell(state, DRAW_ONE, "p1");
    resolveTopOfStack(state);
    return state;
}

describe("Bot — the dredge pick (CR 702.52a, CR 616.1e)", () => {
    it("enumerates the dredge and Draw normally, one candidate each", () => {
        const state = dredgePick();
        const choice = state.pendingChoices![0];
        expect(choice.kind).toBe("replacement-order");
        expect(choiceCandidates(state, choice).map((c) => c.move)).toEqual([
            { kind: "replacement-order", optionId: "gy-dredger|dredge" },
            { kind: "replacement-order", optionId: DRAW_NORMALLY_OPTION_ID },
        ]);
    });

    it("the search answers with an offered option, and the answer completes the resolution", () => {
        const state = dredgePick();
        const { move } = searchWithTrace(state, "p1", { iterations: 100 }, 7);
        expect(move?.kind).toBe("replacement-order");
        const optionId = (move as { optionId: string }).optionId;
        expect(["gy-dredger|dredge", DRAW_NORMALLY_OPTION_ID]).toContain(
            optionId
        );
        applyReplacementOrderSubmit(state, { playerId: "p1", optionId });
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(1);
    });
});
