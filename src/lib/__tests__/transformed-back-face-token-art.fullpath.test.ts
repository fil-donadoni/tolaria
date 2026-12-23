// CR 712.6d — a token made by a transformed back face shows its edition's
// Token Print. Full path: the engine flips Ajani, Nacatl Pariah through its
// real dies trigger, the planeswalker's 0 is activated through the game.ts
// entry point, the board goes through `projectPublicState`, and the client
// resolver (`resolveArtPrintId`, ADR 0140 §4) turns the token's recorded
// `sourcePrintId` into the Cat Warrior Token Print.
import { describe, it, expect } from "vitest";
import { resolveArtPrintId, indexTokenPrintRows } from "../tokenArt";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { GameState } from "@convex/gre/state";
import { removePermanentTo, resolveTopOfStack } from "@convex/gre/state";
import { collectTriggers } from "@convex/gre/triggers";
import { applyMayPaySubmit } from "@convex/gre/pendingChoiceSubmit";
import { activateAbilityOnState } from "@convex/game";

const AJANI = "0d16e8e0-31b2-4389-afd6-783c501f6fa0";
const OCELOT_PRIDE = "89cf6f57-230f-497e-a14e-ad1e8737fd42";
const CAT_WARRIOR_TOKEN_PRINT = "ce5c5bcf-1fdd-4d73-a92b-223292da00ca";

const INDEX = indexTokenPrintRows([
    {
        printId: AJANI,
        cardId: AJANI,
        tokenPrints: [
            { name: "Cat Warrior", tokenPrintId: CAT_WARRIOR_TOKEN_PRINT },
        ],
    },
]);

function flippedAjani(): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(AJANI, { id: "ajani", controllerId: "p1" }),
                    makeInstance(OCELOT_PRIDE, {
                        id: "fodder-cat",
                        controllerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    removePermanentTo(state, "fodder-cat", "graveyard", "destroy");
    state.stack.push(...collectTriggers(state, state.pendingEvents ?? []));
    state.pendingEvents = [];
    resolveTopOfStack(state);
    applyMayPaySubmit(state, { playerId: "p1", accept: true });
    return state;
}

describe("a transformed back face's token art (CR 712.6d)", () => {
    it("the Cat Warrior made by Ajani, Nacatl Avenger's 0 resolves to its Token Print", () => {
        const state = flippedAjani();
        const ajani = state.players[0].battlefield.find(
            (c) => c.id === "ajani"
        )!;
        expect(ajani.transformed).toBe(true);
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "ajani",
            abilityId: "ajani-nacatl-avenger-zero",
        });
        resolveTopOfStack(state);

        const token = projectPublicState(
            state,
            1,
            "p1"
        ).players[0].battlefield.find((c) => c.isToken)!;
        expect(resolveArtPrintId(token.card.id, token, INDEX)).toBe(
            CAT_WARRIOR_TOKEN_PRINT
        );
    });
});
