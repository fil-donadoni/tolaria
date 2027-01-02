// CR 509.1c — a requirement binds only as far as it can be obeyed without
// disobeying a restriction, and never makes a player pay a cost to block. The
// confirmation folds requirements in and validates the result, so a fold that
// ignores a restriction leaves no legal answer at all: "No Blockers" is refused
// too, and the game cannot go on.

import { describe, expect, it } from "vitest";
import { ConvexError } from "convex/values";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { confirmBlockersOnState } from "../owedInputDeclines";
import type { CardInstanceState, GameState } from "../state";

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const HIPPARION = "5969875a-f647-4daf-b76c-d1514d45c312";
const ORCISH_CONSCRIPTS = "e71394f8-3038-4cad-adea-a704f004777f";
const CAVERNS_OF_DESPAIR = "209f7479-b3a0-4c27-9602-78babb8d2e99";
const DUELING_GROUNDS = "52760183-bee0-4ce0-96c0-074b88f78980";

function creature(
    id: string,
    controllerId: string,
    overrides: Partial<CardInstanceState> = {},
    cardId = BEARS
): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId,
        ownerId: controllerId,
        isSummoningSick: false,
        ...overrides,
    });
}

const menace = (id: string) =>
    creature(id, "p1", { isAttacking: true, staticAbilities: ["menace"] });
const plain = (id: string, overrides: Partial<CardInstanceState> = {}) =>
    creature(id, "p1", { isAttacking: true, ...overrides });
const mustBlock = (id: string, attackerId: string, cardId = BEARS) =>
    creature(id, "p2", { mustBlockAttackersThisTurn: [attackerId] }, cardId);

function blocking(
    attackers: CardInstanceState[],
    blockers: CardInstanceState[],
    blockerAssignments: Record<string, string[]> = {}
): GameState {
    return makeState({
        phase: "DECLARE_BLOCKERS",
        activePlayerId: "p1",
        priorityPlayerId: "p2",
        players: [
            makePlayer("p1", { battlefield: attackers }),
            makePlayer("p2", { battlefield: blockers }),
        ],
        combat: {
            attackerIds: attackers
                .filter((c) => c.isAttacking)
                .map((a) => a.id),
            confirmed: true,
            blockerAssignments,
            blockersConfirmed: false,
        },
    });
}

/** The blocks as confirmed. */
function confirmed(state: GameState): Record<string, string[]> {
    confirmBlockersOnState(state, "p2");
    expect(state.combat!.blockersConfirmed).toBe(true);
    return state.combat!.blockerAssignments;
}

describe("a forced block on a menace attacker (CR 509.1c / 702.111b)", () => {
    it("is excused when no second creature can block", () => {
        expect(
            confirmed(blocking([menace("m")], [mustBlock("a", "m")]))
        ).toEqual({});
    });

    it("is excused when the only other creature is tapped", () => {
        const state = blocking(
            [menace("m")],
            [mustBlock("a", "m"), creature("b", "p2", { isTapped: true })]
        );
        expect(confirmed(state)).toEqual({});
    });

    it("brings a second creature in when one is able", () => {
        const state = blocking(
            [menace("m")],
            [mustBlock("a", "m"), creature("b", "p2")]
        );
        expect(confirmed(state)).toEqual({ a: ["m"], b: ["m"] });
    });

    it("keeps the partner the player chose", () => {
        const state = blocking(
            [menace("m")],
            [mustBlock("a", "m"), creature("b", "p2"), creature("c", "p2")],
            { c: ["m"] }
        );
        expect(confirmed(state)).toEqual({ a: ["m"], c: ["m"] });
    });

    it("takes the partner off a voluntary block when nobody else is free", () => {
        const state = blocking(
            [menace("m"), plain("x")],
            [mustBlock("a", "m"), creature("b", "p2")],
            { b: ["x"] }
        );
        expect(confirmed(state)).toEqual({ a: ["m"], b: ["m"] });
    });

    it("obeys one of two requirements that cannot both be met", () => {
        const state = blocking(
            [menace("m"), menace("n")],
            [mustBlock("a", "m"), mustBlock("b", "n")]
        );
        expect(confirmed(state)).toEqual({ a: ["m"], b: ["m"] });
    });

    it("gives a voluntary block back its creature when the requirement is excused", () => {
        const state = blocking(
            [menace("m"), plain("x")],
            [mustBlock("a", "m")],
            { a: ["x"] }
        );
        expect(confirmed(state)).toEqual({ a: ["x"] });
    });

    it("does not hold a declared-blocker cap slot it cannot use", () => {
        const grounds = creature("grounds", "p1", {}, DUELING_GROUNDS);
        const state = blocking(
            [menace("m"), plain("x"), grounds],
            [mustBlock("a", "m"), creature("b", "p2")],
            { b: ["x"] }
        );
        expect(confirmed(state)).toEqual({ b: ["x"] });
    });

    it("frees no cap slot for a creature that has no partner", () => {
        const caverns = creature("caverns", "p1", {}, CAVERNS_OF_DESPAIR);
        const flyer = creature("m", "p1", {
            isAttacking: true,
            staticAbilities: ["menace", "flying"],
        });
        const reacher = mustBlock("a", "m");
        reacher.staticAbilities = ["reach"];
        const state = blocking(
            [flyer, plain("x"), caverns],
            [reacher, creature("b", "p2"), creature("c", "p2")],
            { b: ["x"], c: ["x"] }
        );
        expect(confirmed(state)).toEqual({ b: ["x"], c: ["x"] });
    });

    // The declared-blocker cap is where the fold and the check that follows it
    // could disagree: a partner brought in must not read as a wasted slot.
    describe("under a declared-blocker cap of two", () => {
        const caverns = () => creature("caverns", "p1", {}, CAVERNS_OF_DESPAIR);

        it("confirms no blocks with three creatures bound to two attackers", () => {
            const state = blocking(
                [menace("m"), menace("n"), caverns()],
                [mustBlock("a", "m"), mustBlock("c", "n"), mustBlock("d", "m")]
            );
            expect(confirmed(state)).toEqual({ a: ["m"], d: ["m"] });
        });

        it("confirms no blocks with one creature bound to both attackers", () => {
            const both = creature("a", "p2", {
                mustBlockAttackersThisTurn: ["m", "n"],
                canBlockAdditional: 1,
            });
            const state = blocking(
                [menace("m"), menace("n"), caverns()],
                [both, creature("b", "p2")]
            );
            expect(Object.keys(confirmed(state)).sort()).toEqual(["a", "b"]);
        });

        it("keeps a voluntary block no requirement can use", () => {
            const state = blocking(
                [menace("m"), plain("n"), plain("x"), caverns()],
                [
                    mustBlock("a", "m"),
                    mustBlock("e", "n"),
                    creature("b", "p2"),
                    creature("c", "p2"),
                ],
                { e: ["n"], b: ["x"] }
            );
            expect(confirmed(state)).toEqual({ e: ["n"], b: ["x"] });
        });
    });

    it("blocks the other attacker it is bound to when the menace one is out of reach", () => {
        const both = creature("a", "p2", {
            mustBlockAttackersThisTurn: ["m", "n"],
        });
        expect(confirmed(blocking([menace("m"), plain("n")], [both]))).toEqual({
            a: ["n"],
        });
    });

    it("leaves alone a declaration that already obeys all it can", () => {
        const state = blocking(
            [menace("m"), menace("n")],
            [mustBlock("a", "m"), mustBlock("c", "n"), creature("b", "p2")],
            { a: ["m"], b: ["m"] }
        );
        expect(confirmed(state)).toEqual({ a: ["m"], b: ["m"] });
    });
});

describe("a forced block never owes a cost (CR 509.1c)", () => {
    it("is excused when the block would cost mana", () => {
        const state = blocking(
            [plain("big", { power: 4 })],
            [mustBlock("h", "big", HIPPARION)]
        );
        expect(confirmed(state)).toEqual({});
    });
});

describe("a forced block respects the blocker's own count restriction (CR 509.1b)", () => {
    it("is excused when the creature cannot block without two others", () => {
        const state = blocking(
            [plain("x")],
            [mustBlock("orc", "x", ORCISH_CONSCRIPTS)]
        );
        expect(confirmed(state)).toEqual({});
    });
});

describe("a refused block declaration says why (issue #15671)", () => {
    // Production strips a plain Error down to "Server Error"; only a
    // ConvexError's `data` reaches the player.
    it("refuses a lone voluntary block on a menace attacker with a readable reason", () => {
        const state = blocking([menace("m")], [creature("b", "p2")], {
            b: ["m"],
        });
        let refusal: unknown;
        try {
            confirmBlockersOnState(state, "p2");
        } catch (error) {
            refusal = error;
        }
        expect(refusal).toBeInstanceOf(ConvexError);
        expect((refusal as ConvexError<string>).data).toBe(
            "Grizzly Bears can't be blocked except by 2 or more creatures (menace)"
        );
    });
});
