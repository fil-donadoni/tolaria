// Linked-exile play permission and the controller-scoped graveyard redirect it
// rides (issue #10576 — Valgavoth, Terror Eater).
//
// "If a card you didn't control would be put into an opponent's graveyard from
// anywhere, exile it instead." (CR 614.1a, a graveyard-bound replacement):
//   - "an opponent's graveyard" — the card's OWNER is an opponent;
//   - "you didn't control" — a permanent's or spell's controller, a card's
//     owner elsewhere (CR 108.4a);
//   - "a card" — never a token (CR 111.1);
//   - the exiled card is linked to Valgavoth (CR 607.2b, `exiledBySourceId`).
//
// "During your turn, you may play cards exiled with Valgavoth. If you cast a
// spell this way, pay life equal to its mana value rather than pay its mana
// cost." (CR 607.2b / 601.3 / 305.1 / 118.9 / 119.4) — read live off the
// battlefield (`gre/linkedExilePlay.ts`).
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { lifeForManaCostPayment, castRawManaCost } from "../castCost";
import { enumerateMoves } from "../moves";
import { getLegalActions } from "../rules";
import { checkZeroToughnessSBA } from "../sba";
import {
    discardToGraveyard,
    flushPendingEvents,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

const VALGAVOTH = getCardByName("Valgavoth, Terror Eater").id;
const WRATH = getCardByName("Wrath of God").id;
const FIREBALL = getCardByName("Fireball").id;
const BOLT = getCardByName("Lightning Bolt").id;
const BEARS = getCardByName("Grizzly Bears").id;
const MOUNTAIN = getCardByName("Mountain").id;

function valgavoth(controllerId = "p1"): CardInstanceState {
    return makeInstance(VALGAVOTH, {
        id: "valgavoth",
        controllerId,
        ownerId: controllerId,
    });
}

/** A card of p2's already exiled with Valgavoth (the link the redirect sets). */
function linked(cardId: string, id: string): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p2",
        ownerId: "p2",
        zone: "exile",
        exiledBySourceId: "valgavoth",
    });
}

function board(
    exile: CardInstanceState[],
    opts: { active?: string; life?: number; withValgavoth?: boolean } = {}
): GameState {
    const active = opts.active ?? "p1";
    return makeState({
        activePlayerId: active,
        priorityPlayerId: active,
        players: [
            makePlayer("p1", {
                life: opts.life ?? 20,
                battlefield: opts.withValgavoth === false ? [] : [valgavoth()],
            }),
            makePlayer("p2", { exile }),
        ],
    });
}

function actionsFor(state: GameState, cardId: string): string[] {
    const p2 = state.players[1];
    const card = p2.exile.find((c) => c.id === cardId);
    if (!card) throw new Error(`${cardId} not in p2's exile`);
    return getLegalActions(state, p2, card, false, "p1");
}

describe("Valgavoth's graveyard redirect (CR 614.1a, CR 108.4a, CR 607.2b)", () => {
    it("exiles an opponent's discarded card and links it to Valgavoth", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [valgavoth()] }),
                makePlayer("p2", {
                    hand: [
                        makeInstance(WRATH, {
                            id: "wrath",
                            ownerId: "p2",
                            controllerId: "p2",
                            zone: "hand",
                        }),
                    ],
                }),
            ],
        });
        discardToGraveyard(state, "p2", "wrath", {
            kind: "effect",
            controllerId: "p1",
        });
        const p2 = state.players[1];
        expect(p2.graveyard).toHaveLength(0);
        expect(p2.exile.map((c) => [c.id, c.exiledBySourceId])).toEqual([
            ["wrath", "valgavoth"],
        ]);
    });

    it("exiles an opponent's resolved instant and links it", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [valgavoth()] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, BOLT, "p2", [{ type: "player", id: "p1" }]);
        resolveTopOfStack(state);
        const p2 = state.players[1];
        expect(p2.graveyard.map((c) => c.id)).toEqual([]);
        expect(p2.exile.map((c) => c.exiledBySourceId)).toEqual(["valgavoth"]);
    });

    it("exiles an opponent's dying creature: it never dies, and it is linked", () => {
        const bears = makeInstance(BEARS, {
            id: "bears",
            controllerId: "p2",
            ownerId: "p2",
            toughness: 0,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [valgavoth()] }),
                makePlayer("p2", { battlefield: [bears] }),
            ],
        });
        checkZeroToughnessSBA(state);
        const p2 = state.players[1];
        expect(p2.exile.map((c) => [c.id, c.exiledBySourceId])).toEqual([
            ["bears", "valgavoth"],
        ]);
        const events = flushPendingEvents(state);
        expect(events.some((e) => e.type === "CREATURE_DIED")).toBe(false);
    });

    it("leaves an opponent's TOKEN alone — not a card (CR 111.1): it dies", () => {
        const token = makeInstance(BEARS, {
            id: "bear-token",
            controllerId: "p2",
            ownerId: "p2",
            toughness: 0,
            isToken: true,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [valgavoth()] }),
                makePlayer("p2", { battlefield: [token] }),
            ],
        });
        checkZeroToughnessSBA(state);
        expect(state.players[1].exile).toHaveLength(0);
        const events = flushPendingEvents(state);
        expect(events.some((e) => e.type === "CREATURE_DIED")).toBe(true);
    });

    it("leaves an opponent's creature YOU control alone — you controlled it (CR 108.4a)", () => {
        const stolen = makeInstance(BEARS, {
            id: "stolen",
            controllerId: "p1",
            ownerId: "p2",
            toughness: 0,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [valgavoth(), stolen] }),
                makePlayer("p2"),
            ],
        });
        checkZeroToughnessSBA(state);
        expect(state.players[1].graveyard.map((c) => c.id)).toEqual(["stolen"]);
        expect(state.players[1].exile).toHaveLength(0);
    });

    it("leaves your own cards alone — your graveyard is not an opponent's", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [valgavoth()],
                    hand: [makeInstance(WRATH, { id: "mine", zone: "hand" })],
                }),
                makePlayer("p2"),
            ],
        });
        discardToGraveyard(state, "p1", "mine", {
            kind: "effect",
            controllerId: "p2",
        });
        expect(state.players[0].graveyard.map((c) => c.id)).toEqual(["mine"]);
    });
});

describe("play cards exiled with Valgavoth (CR 607.2b, CR 601.3, CR 118.9)", () => {
    it("during your turn, a linked spell is castable from the opponent's exile", () => {
        expect(actionsFor(board([linked(WRATH, "wrath")]), "wrath")).toContain(
            "cast"
        );
    });

    it("pays life equal to its mana value and no mana (CR 119.4)", () => {
        const state = board([linked(WRATH, "wrath")]);
        const wrath = state.players[1].exile[0];
        expect(lifeForManaCostPayment(state, wrath, "exile")).toEqual({
            life: 4,
        });
        expect(castRawManaCost(state, wrath, "exile")).toEqual({});
    });

    it('is closed on the opponent\'s turn — "during your turn" — even for an instant', () => {
        // p1 holds priority on p2's turn, so an instant's timing allows the
        // cast: only the permission's own timing closes it.
        const theirs = board([linked(BOLT, "bolt")], { active: "p2" });
        theirs.priorityPlayerId = "p1";
        expect(actionsFor(theirs, "bolt")).not.toContain("cast");
        expect(actionsFor(board([linked(BOLT, "bolt")]), "bolt")).toContain(
            "cast"
        );
    });

    it("is closed once Valgavoth has left the battlefield (CR 611.3a)", () => {
        expect(
            actionsFor(
                board([linked(WRATH, "wrath")], { withValgavoth: false }),
                "wrath"
            )
        ).not.toContain("cast");
    });

    it("does not reach an exiled card linked to nothing", () => {
        const loose = linked(WRATH, "loose");
        delete loose.exiledBySourceId;
        expect(actionsFor(board([loose]), "loose")).not.toContain("cast");
    });

    it("is refused when your life is below the mana value (CR 119.4)", () => {
        expect(
            actionsFor(board([linked(WRATH, "wrath")], { life: 3 }), "wrath")
        ).not.toContain("cast");
    });

    it('plays a linked LAND under the land drop — "play" includes lands (CR 305.1)', () => {
        expect(
            actionsFor(board([linked(MOUNTAIN, "mountain")]), "mountain")
        ).toContain("play");
    });

    it("the Bot enumerates the cast and charges the life it pays", () => {
        const moves = enumerateMoves(board([linked(WRATH, "wrath")]), "p1");
        const cast = moves.find(
            (m) => m.kind === "cast-spell" && m.cardInstanceId === "wrath"
        );
        expect(cast).toMatchObject({ payLife: 4, tapPlan: [] });
    });

    it("wire: the holder sees the permission, the life price and the locked X", () => {
        const state = board([linked(FIREBALL, "fireball")]);
        const view = projectPublicState(state, 1, "p1");
        const fireball = view.players[1]!.exile.find(
            (c) => c.id === "fireball"
        );
        expect(fireball).toMatchObject({
            linkedExilePlayBy: "p1",
            castManaCostReplaced: true,
            exileCastRouteChoice: { price: "life", xLocked: true },
        });
        expect(fireball?.legalActions).toContain("cast");
        // The opponent sees who may play it, and is offered nothing.
        const theirs = projectPublicState(state, 1, "p2").players[1]!.exile[0];
        expect(theirs?.linkedExilePlayBy).toBe("p1");
        expect(theirs?.legalActions).toBeUndefined();
    });
});
