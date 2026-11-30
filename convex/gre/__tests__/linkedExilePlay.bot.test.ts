// The Bot's moves out of a linked exile pile pay the life the server charges
// (issue #10576 — Valgavoth, Terror Eater: "If you cast a spell this way, pay
// life equal to its mana value rather than pay its mana cost", CR 607.2b /
// 119.4). Priced by `lifeForManaCostPayment`, the authority both commit paths
// in `convex/game.ts` read. An Adventure is priced as the Adventure (CR
// 709.3b's "the spell is that half" read the same way for CR 715.3).
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { enumerateMoves } from "../moves";
import type { CardInstanceState, GameState } from "../state";

const VALGAVOTH = getCardByName("Valgavoth, Terror Eater").id;
const WRATH = getCardByName("Wrath of God").id;
const BONECRUSHER = getCardByName("Bonecrusher Giant").id;

function linked(cardId: string, id: string): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p2",
        ownerId: "p2",
        zone: "exile",
        exiledBySourceId: "valgavoth",
    });
}

function board(exile: CardInstanceState[], life = 20): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                life,
                battlefield: [
                    makeInstance(VALGAVOTH, {
                        id: "valgavoth",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2", { exile }),
        ],
    });
}

function castsOf(state: GameState, id: string) {
    return enumerateMoves(state, "p1").flatMap((m) =>
        m.kind === "cast-spell" && m.cardInstanceId === id ? [m] : []
    );
}

describe("Bot casts from a linked exile pile pay life (CR 607.2b, CR 119.4)", () => {
    it("the printed cast carries payLife = mana value and taps nothing", () => {
        const [cast] = castsOf(board([linked(WRATH, "wrath")]), "wrath");
        expect(cast).toMatchObject({ payLife: 4, tapPlan: [] });
    });

    it("an Adventure is priced at its own mana value, the printed cast at the card's", () => {
        const casts = castsOf(board([linked(BONECRUSHER, "giant")]), "giant");
        expect(
            casts.find((m) => m.alternativeCostId === undefined)?.payLife
        ).toBe(3);
        expect(
            casts.find((m) => m.alternativeCostId !== undefined)?.payLife
        ).toBe(2);
    });

    it("at 2 life only the Adventure is offered: the printed cast owes 3", () => {
        const casts = castsOf(
            board([linked(BONECRUSHER, "giant")], 2),
            "giant"
        );
        expect(casts.length).toBeGreaterThan(0);
        expect(casts.every((m) => m.alternativeCostId !== undefined)).toBe(
            true
        );
    });
});
