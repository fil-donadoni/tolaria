// Portent of Calamity (BLB, {X}{U} sorcery) — `revealAndCategorize` with
// `keepTo: "exile"` + `bind`, then a free cast from the exiled set when four or
// more cards were exiled, then the rest of the exiled cards to hand.
// CR 701.20a (reveal), CR 205.2a (card types), CR 608.2g (cast during
// resolution), CR 400.7 (zone change).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    submitChoice,
} from "../../../__tests__/setup.helper";
import { resolveTopOfStack } from "../../../../gre/state";
import type { GameState } from "../../../../gre/state";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { portentOfCalamity } from "../blue.cards";
import { validateEffectScript } from "../../../../gre/effects/validate";

preloadDefinitions([portentOfCalamity()]);
const portent = getDefinition("8599e2dd-9164-4da3-814f-adccef3b9497");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const swamp = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8");
const lightningBolt = getDefinition("d573ef03-4730-45aa-93dd-e45ac1dbaf4a");
const blackLotus = getDefinition("b0faa7f2-b547-42c4-a810-839da50dadfe");

function portentOnStack(
    x: number,
    library: { id: string; defId: string }[]
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: library.map((c) =>
                    makeInstance(c.defId, {
                        id: c.id,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
    });
    state.stack.push({
        ...makeInstance(portent.id, {
            id: "portent",
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        }),
        castById: "p1",
        targets: [],
        chosenX: x,
    });
    return state;
}

const ids = (cards: { id: string }[]) => cards.map((c) => c.id).sort();

describe("Portent of Calamity — exile one per type, free cast at four+, rest to hand", () => {
    it("passes the Effect Script validator (the exiled set is a public-zone binding)", () => {
        expect(validateEffectScript(portentOfCalamity())).toEqual([]);
    });

    it("fewer than four exiled: no cast offered, exiled cards go to hand, the rest to the graveyard", () => {
        const state = portentOnStack(5, [
            { id: "bear1", defId: grizzlyBears.id },
            { id: "bear2", defId: grizzlyBears.id },
            { id: "swamp1", defId: swamp.id },
            { id: "bolt1", defId: lightningBolt.id },
            { id: "bear3", defId: grizzlyBears.id },
            { id: "deep", defId: grizzlyBears.id },
        ]);
        expect(resolveTopOfStack(state)).toBeNull(); // suspends on the pick
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("look-distribute");
        // Exactly the top X cards are revealed.
        expect(head.candidateIds).toHaveLength(5);
        expect(head.count).toEqual({ min: 0, max: 3 });

        submitChoice(state, ["bear1", "swamp1", "bolt1"]);

        const p1 = state.players[0];
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(ids(p1.hand)).toEqual(["bear1", "bolt1", "swamp1"]);
        expect(p1.exile).toHaveLength(0);
        expect(ids(p1.graveyard)).toEqual(["bear2", "bear3", "portent"]);
        expect(p1.library.map((c) => c.id)).toEqual(["deep"]);
    });

    it("four or more exiled: offers one spell free, then the uncast exiled cards go to hand", () => {
        const state = portentOnStack(5, [
            { id: "bear1", defId: grizzlyBears.id },
            { id: "swamp1", defId: swamp.id },
            { id: "bolt1", defId: lightningBolt.id },
            { id: "lotus1", defId: blackLotus.id },
            { id: "bear2", defId: grizzlyBears.id },
        ]);
        resolveTopOfStack(state);
        submitChoice(state, ["bear1", "swamp1", "bolt1", "lotus1"]);

        // The four exiled cards are all candidates for the one free cast
        // (a land is not a spell, so it is not offered).
        const p1 = state.players[0];
        expect(ids(p1.exile)).toEqual(["bear1", "bolt1", "lotus1", "swamp1"]);
        expect(state.pendingChoices![0].kind).toBe("choose-exile-card");
        submitChoice(state, ["bolt1"]);
        const offer = state.pendingChoices?.[0];
        expect(offer?.kind).toBe("option-pick");
        submitChoice(state, ["cast"]);
        // Drain any cast-time prompt (target for the Bolt).
        while (state.pendingChoices?.length) {
            const head = state.pendingChoices[0];
            const pick =
                head.candidateIds?.[0] ??
                head.candidatePlayerIds?.[1] ??
                head.options?.[0]?.id;
            submitChoice(state, pick === undefined ? [] : [pick]);
        }
        expect(state.stack.map((s) => s.id)).toContain("bolt1");
        // The rest of the exiled cards are in hand; the cast one is not.
        expect(ids(p1.hand)).toEqual(["bear1", "lotus1", "swamp1"]);
        expect(p1.exile).toHaveLength(0);
        expect(ids(p1.graveyard)).toEqual(["bear2", "portent"]);
    });
});
