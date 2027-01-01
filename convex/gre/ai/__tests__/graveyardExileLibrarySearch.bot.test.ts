// CR 701.23b / 701.23h — "For each card exiled this way, search that player's
// library for all cards with the same name as that card and exile them": the
// caster answers ONE `search-library` choice over every exiled name. The Bot
// must be able to answer it, and every answer it opens must resolve the spell.
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { getCardByName } from "../../../cards";
import { resolveTopOfStack } from "../../state";
import { choiceCandidates } from "../choiceCandidates";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";

function raisedSearch() {
    const bears = getCardByName("Grizzly Bears").id;
    const giant = getCardByName("Hill Giant").id;
    const card = (cardId: string, id: string, zone: "graveyard" | "library") =>
        makeInstance(cardId, { id, controllerId: "p2", ownerId: "p2", zone });
    const state = makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", {
                graveyard: [card(bears, "g1", "graveyard")],
                library: [
                    card(bears, "l1", "library"),
                    card(giant, "l2", "library"),
                    card(bears, "l3", "library"),
                ],
            }),
        ],
    });
    pushSpell(state, getCardByName("Haunting Echoes").id, "p1", [
        { type: "player", id: "p2" },
    ]);
    resolveTopOfStack(state);
    return state;
}

describe("the Bot answers a graveyard exile's library search (CR 701.23b)", () => {
    it("opens at least one answer, and each resolves the spell", () => {
        const state = raisedSearch();
        const choice = state.pendingChoices![0];
        expect(choice.kind).toBe("search-library");
        const candidates = choiceCandidates(state, choice);
        expect(candidates.length).toBeGreaterThan(0);
        for (let i = 0; i < candidates.length; i++) {
            const { move } = candidates[i];
            if (move.kind !== "resolution-choice") throw new Error(move.kind);
            const next = structuredClone(state);
            applyPendingChoiceSubmit(next, {
                playerId: "p1",
                stackItemId: move.stackItemId,
                step: move.step,
                choiceId: move.choiceId,
                cardInstanceIds: move.cardInstanceIds,
            });
            expect(next.pendingChoices ?? []).toHaveLength(0);
            expect(next.stack).toHaveLength(0);
            // Only copies of the exiled name can leave the library.
            expect(next.players[1].library.map((c) => c.id)).toContain("l2");
            expect(next.players[1].exile.map((c) => c.id)).toContain("g1");
        }
    });
});
