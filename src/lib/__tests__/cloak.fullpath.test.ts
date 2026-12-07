// Cloak end to end (CR 701.58, issue #10530): the GRE cloaks a library card
// through the entry chokepoint, the permanent crosses the projection, and the
// client's own face-down helpers read it — the opponent's preview states a
// nameless 2/2 with ward {2} and never the card, the controller's carries the
// turn-up affordance, and the `turnPermanentFaceUp` mutation's body
// (`applyTurnPermanentFaceUp`, convex/game.ts) turns it up for its mana cost
// (CR 701.58b), after which both viewers see the real card.
import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import {
    FACE_DOWN_WARD_CARD_ID,
    getCardByName,
    registerTokenDefinition,
} from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import { applyTurnPermanentFaceUp } from "@convex/game";
import { resolveTopOfStack } from "@convex/gre/state";
import type { GameState } from "@convex/gre/state";
import type { CardInstance } from "~/types/game";
import {
    faceDownProducer,
    faceDownRealCardId,
    isFaceDownCard,
    resolveFaceDownFace,
} from "../face-down";
import { buildFaceDownPreviewBody } from "../preview-body";

const BEARS = getCardByName("Grizzly Bears").id; // {1}{G} 2/2
const FOREST = getCardByName("Forest").id;

/** Cloaks the top card of its caster's library — the entry the `cloak` Op
 *  will make, through the same `putFromLibraryOntoBattlefield` chokepoint. */
const CLOAK_SPELL = "cloak-fullpath-spell";
registerTokenDefinition({
    id: CLOAK_SPELL,
    name: CLOAK_SPELL,
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    resolve: (ctx) => {
        const top = ctx.peekLibraryTop(ctx.controller, 1)[0];
        if (top === undefined) return;
        ctx.putFromLibraryOntoBattlefield(ctx.controller, top, {
            faceDown: "cloak",
        });
    },
});

function cloakedGame(): GameState {
    const owned = (
        cardId: string,
        id: string,
        zone: "library" | "battlefield"
    ) => makeInstance(cardId, { id, controllerId: "p1", ownerId: "p1", zone });
    const state = makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                library: [owned(BEARS, "cloaked", "library")],
                battlefield: [
                    owned(FOREST, "f1", "battlefield"),
                    owned(FOREST, "f2", "battlefield"),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, CLOAK_SPELL, "p1");
    resolveTopOfStack(state);
    state.priorityPlayerId = "p1";
    return state;
}

function seen(state: GameState, viewer: "p1" | "p2"): CardInstance {
    return projectPublicState(state, 1, viewer).players[0].battlefield.find(
        (c) => c.id === "cloaked"
    ) as unknown as CardInstance;
}

describe("a cloaked permanent, GRE → wire → client (CR 701.58)", () => {
    it("the opponent's preview is a 2/2 with ward {2} and names no card (CR 701.58a / 708.5)", () => {
        const state = cloakedGame();
        const opp = seen(state, "p2");
        expect(isFaceDownCard(opp)).toBe(true);
        expect(faceDownProducer(opp)).toBe("cloak");
        expect(faceDownRealCardId(opp)).toBeUndefined();
        const body = buildFaceDownPreviewBody(
            resolveFaceDownFace(faceDownProducer(opp)),
            opp
        );
        expect(body.staticAbilities).toContain("ward {2}");
        // The ward's reminder is read off the sentinel definition the
        // permanent presents, where `expandWard` put the trigger.
        expect(body.bodyAbilities.triggered.map((a) => a.id)).toContain("ward");
        expect(body.effPower ?? body.basePower).toBe(2);
        expect(JSON.stringify(body)).not.toContain("Grizzly Bears");
        expect(opp.canTurnFaceUp).toBeUndefined();
        expect(opp.card.id).toBe(FACE_DOWN_WARD_CARD_ID);
    });

    it("the controller may look and is offered the turn-up; the mutation turns it up for {1}{G} (CR 701.58b)", () => {
        const state = cloakedGame();
        const own = seen(state, "p1");
        expect(faceDownRealCardId(own)).toBe(BEARS);
        expect(own.canTurnFaceUp).toBe(true);

        applyTurnPermanentFaceUp(state, "p1", "cloaked");
        for (const viewer of ["p1", "p2"] as const) {
            const after = seen(state, viewer);
            expect(isFaceDownCard(after)).toBe(false);
            expect(after.card.id).toBe(BEARS);
            expect(after.staticAbilities ?? []).not.toContain("ward {2}");
        }
    });
});
