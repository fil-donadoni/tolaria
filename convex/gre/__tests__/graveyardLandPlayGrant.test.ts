// The PER-CARD graveyard play grant covering lands (CR 305.1 / 116.2a /
// 701.17a): "Mill a card. You may play that card this turn." (Tablet of
// Discovery). The `grantCastFromGraveyard` Op with `includesLand` stamps the
// milled card; a LAND under it is a legal play source from the graveyard —
// that card only, that turn only, under the ordinary land drop and timing —
// and a NONLAND under it is castable exactly as under the cast-only grant.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import type { EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack, type GameState } from "../state";
import { getLegalActions } from "../rules";
import { applyPlayLandFromAnyZone } from "../playLand";
import { finalizeCleanup } from "../phases";
import { projectPublicState } from "../../gameProjections";

const MOUNTAIN = getCardByName("Mountain").id;
const FOREST = getCardByName("Forest").id;
const BOLT = getCardByName("Lightning Bolt").id;

function grantScript(id: string, includesLand: boolean): string {
    const effects: EffectOp[] = [
        { op: "mill", player: "controller", count: 1, bindAll: "$milled" },
        {
            op: "grantCastFromGraveyard",
            card: { ref: "$milled" },
            player: "controller",
            window: "this-turn",
            ...(includesLand ? { includesLand: true } : {}),
        },
    ];
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: {},
        types: ["Sorcery"],
        effects,
    });
    return id;
}

const PLAY_GRANT = grantScript("test-graveyard-play-grant", true);
const CAST_GRANT = grantScript("test-graveyard-cast-only-grant", false);

/** p1's library top is `top`; a second Forest already sits in the graveyard,
 *  milled by nothing this turn; one untapped Mountain on the battlefield. */
function milledBoard(top: string, script: string): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: [
                    makeInstance(top, {
                        id: "top",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    }),
                ],
                graveyard: [
                    makeInstance(FOREST, {
                        id: "old-forest",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "graveyard",
                    }),
                ],
                battlefield: [
                    makeInstance(MOUNTAIN, {
                        id: "bf-mountain",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, script, "p1");
    resolveTopOfStack(state);
    return state;
}

function graveyardCard(state: GameState, id: string) {
    const card = state.players[0].graveyard.find((c) => c.id === id);
    if (!card) throw new Error(`${id} not in p1's graveyard`);
    return card;
}

describe("per-card graveyard play grant — lands (CR 305.1 / 116.2a)", () => {
    it("a milled land under a play grant is playable from the graveyard, and only that land", () => {
        const state = milledBoard(MOUNTAIN, PLAY_GRANT);
        const p1 = state.players[0];
        const milled = graveyardCard(state, "top");
        expect(milled.castableFromGraveyardBy).toBe("p1");
        expect(milled.castableFromGraveyardIncludesLand).toBe(true);
        expect(getLegalActions(state, p1, milled)).toContain("play");
        // The grant names THAT card: the graveyard's other land stays dead.
        expect(
            getLegalActions(state, p1, graveyardCard(state, "old-forest"))
        ).not.toContain("play");
    });

    it("playing it uses the land drop and consumes the grant (CR 305.2, 400.7)", () => {
        const state = milledBoard(MOUNTAIN, PLAY_GRANT);
        const p1 = state.players[0];
        expect(applyPlayLandFromAnyZone(state, p1, "top")).not.toBeNull();
        const played = p1.battlefield.find((c) => c.id === "top");
        expect(played).toBeDefined();
        expect(p1.graveyard.some((c) => c.id === "top")).toBe(false);
        expect(p1.landsPlayedThisTurn).toBe(1);
        expect(played!.castableFromGraveyardBy).toBeUndefined();
        expect(played!.castableFromGraveyardIncludesLand).toBeUndefined();
        expect(played!.castableFromGraveyardUntilTurn).toBeUndefined();
    });

    it("no play once the land drop is spent (CR 305.2)", () => {
        const state = milledBoard(MOUNTAIN, PLAY_GRANT);
        const p1 = state.players[0];
        p1.landsPlayedThisTurn = 1;
        expect(getLegalActions(state, p1, graveyardCard(state, "top"))).toEqual(
            []
        );
    });

    it("the grant ends with the turn, its exile rider included (CR 514.2)", () => {
        const state = milledBoard(MOUNTAIN, PLAY_GRANT);
        graveyardCard(state, "top").castFromGraveyardExilesOnResolve = true;
        finalizeCleanup(state);
        expect(
            graveyardCard(state, "top").castFromGraveyardExilesOnResolve
        ).toBeUndefined();
        const milled = graveyardCard(state, "top");
        expect(milled.castableFromGraveyardBy).toBeUndefined();
        expect(milled.castableFromGraveyardIncludesLand).toBeUndefined();
        expect(getLegalActions(state, state.players[0], milled)).not.toContain(
            "play"
        );
    });

    it("a CAST-only grant leaves a milled land unplayable (CR 116.2a)", () => {
        const state = milledBoard(MOUNTAIN, CAST_GRANT);
        const milled = graveyardCard(state, "top");
        expect(milled.castableFromGraveyardBy).toBeUndefined();
        expect(getLegalActions(state, state.players[0], milled)).toEqual([]);
    });

    it("a milled NONLAND under the play grant is castable from the graveyard", () => {
        const state = milledBoard(BOLT, PLAY_GRANT);
        const milled = graveyardCard(state, "top");
        expect(milled.castableFromGraveyardBy).toBe("p1");
        expect(getLegalActions(state, state.players[0], milled)).toContain(
            "cast"
        );
    });
});

describe("per-card graveyard play grant — wire (projectPublicState)", () => {
    it("the owner's projected land carries Play legalActions and no castKind; the opponent's view none", () => {
        const state = milledBoard(MOUNTAIN, PLAY_GRANT);
        const own = projectPublicState(state, 1, "p1").players[0].graveyard;
        const milled = own.find((c) => c.id === "top")!;
        expect(milled.legalActions).toEqual(["play"]);
        expect(milled.castKind).toBeUndefined();
        expect(
            own.find((c) => c.id === "old-forest")!.legalActions
        ).toBeUndefined();
        const opp = projectPublicState(state, 1, "p2").players[0].graveyard;
        expect(opp.find((c) => c.id === "top")!.legalActions).toBeUndefined();
    });

    it("a milled nonland projects the grant's Cast affordance", () => {
        const state = milledBoard(BOLT, PLAY_GRANT);
        const milled = projectPublicState(
            state,
            1,
            "p1"
        ).players[0].graveyard.find((c) => c.id === "top")!;
        expect(milled.legalActions).toContain("cast");
        expect(milled.castKind).toBe("graveyard-grant");
    });
});
