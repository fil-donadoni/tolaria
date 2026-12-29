// CR 701.23f — the Bot under a search narrowed to the library's top cards
// (Aven Mindcensor): its rebuilt library keeps the real size with the looked-at
// cards on top, every sampled world keeps them there, its answers name only
// them, and the open look lowers to a Scenario Spec.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, preloadDefinitions } from "../../cards";
import { avenMindcensor } from "../../cards/sets/fut/white.cards";
import { projectPublicState } from "../../gameProjections";
import { choiceCandidates } from "../ai/choiceCandidates";
import { projectedToGameState } from "../ai/stateAdapter";
import { determinize } from "../determinize";
import { specFromState } from "../scenarioBuilder";
import { resolveTopOfStack, type GameState } from "../state";

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const FOREST = "6f1c8cb0-38eb-408b-94e8-16db83999b3b";
const mindcensor = avenMindcensor();
const LAND_TUTOR = getCardByName("Sylvan Scrying");
preloadDefinitions([mindcensor]);

const TOP_FOUR = ["l1", "l2", "l3", "l4"];

/** p2 (the Bot) is searching for a land under p1's Mindcensor: a Forest is
 *  second from the top, another sixth. */
function searching(): GameState {
    const deck = [BEARS, FOREST, BEARS, BEARS, BEARS, FOREST, BEARS];
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(mindcensor.id, {
                        id: "mindcensor",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2", {
                library: deck.map((cardId, i) =>
                    makeInstance(cardId, {
                        id: `l${i + 1}`,
                        controllerId: "p2",
                        ownerId: "p2",
                        zone: "library",
                    })
                ),
            }),
        ],
    });
    pushSpell(state, LAND_TUTOR.id, "p2");
    resolveTopOfStack(state);
    return state;
}

const topIds = (state: GameState) =>
    state.players[1].library.slice(0, 4).map((c) => c.id);

describe("the Bot searches only the top four cards (CR 701.23f)", () => {
    it("rebuilds the library at its real size, the four on top, in every world", () => {
        const wire = projectPublicState(searching(), 1, "p2");
        const rebuilt = projectedToGameState(wire, undefined, "p2");
        expect(rebuilt.players[1].library).toHaveLength(7);
        expect(topIds(rebuilt)).toEqual(TOP_FOUR);
        expect(topIds(determinize(rebuilt, "p2", () => 0.37))).toEqual(
            TOP_FOUR
        );
        // Enumerate-only callers name no viewer and still need the real ids.
        expect(topIds(projectedToGameState(wire))).toEqual(TOP_FOUR);
    });

    it("answers with a card among the four, never one below them", () => {
        const wire = projectPublicState(searching(), 1, "p2");
        const rebuilt = projectedToGameState(wire, undefined, "p2");
        const picks = choiceCandidates(
            rebuilt,
            rebuilt.pendingChoices![0]
        ).flatMap((c) =>
            c.move.kind === "resolution-choice"
                ? (c.move.cardInstanceIds ?? [])
                : []
        );
        expect(picks).toEqual(["l2"]);
    });

    it("lowers the looked-at cards, matching the description or not", () => {
        // The choice is already raised, so the board it lowers from needs no
        // Mindcensor: only the open look is under test.
        const state = searching();
        state.players[0].battlefield = [];
        const { spec } = specFromState(state, { mySeatId: "p2" });
        const lowered = (spec.cards ?? []).filter((c) => c.zone === "library");
        expect(lowered.map((c) => c.name)).toEqual([
            "Grizzly Bears",
            "Forest",
            "Grizzly Bears",
            "Grizzly Bears",
        ]);
    });
});
