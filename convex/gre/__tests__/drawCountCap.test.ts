// The `draw-count-cap` static (CR 121.2b): "Each player can't draw more than
// one card each turn" as data. A "can't" effect, not a replacement effect
// (CR 614.17): it is asked before the draw replacements, which can't modify a
// draw that can't happen (CR 614.17c), and it takes away the CHOICE to draw
// (CR 121.2b, 121.3, 121.3a).

import { beforeAll, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { DrawCountCapRelation, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { advancePhase } from "../phases";
import {
    buildStateView,
    buildApplyCtx,
    getApplicableDrawReplacements,
} from "../replacements";
import {
    buildDrawEvent,
    getPlayer,
    planDrawStep,
    resolveTopOfStack,
    type GameState,
} from "../state";

/** Grizzly Bears — inert library filler. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const CAP_TEXT = "Test cap: can't draw more than one card each turn.";

const cap = (relation: DrawCountCapRelation, max = 1) =>
    `test:draw-cap-${relation}-${max}`;
const REPLACE = "test:draw-cap-replace-with-win";
const DOUBLE = "test:draw-cap-double";

function registerCap(relation: DrawCountCapRelation, max: number): void {
    registerTokenDefinition({
        id: cap(relation, max),
        rarity: "rare",
        name: cap(relation, max),
        manaCost: {},
        types: ["Enchantment"],
        staticEffects: [
            {
                kind: "draw-count-cap",
                id: `${cap(relation, max)}-cap`,
                max,
                players: { relation },
                oracleText: CAP_TEXT,
            },
        ],
    });
}

function spell(id: string, effects: EffectOp[]): string {
    registerTokenDefinition({
        id,
        rarity: "common",
        name: id,
        manaCost: {},
        types: ["Sorcery"],
        effects,
    });
    return id;
}

const draw = (count: number, player: "controller" | "opponent") =>
    ({ op: "draw", player, count }) as EffectOp;
const may = (then: EffectOp[]) =>
    [
        { op: "mayPay", player: "controller", prompt: "Draw?", bind: "$may" },
        { op: "if", predicate: { binding: "$may" }, then },
    ] as EffectOp[];

beforeAll(() => {
    registerCap("any", 1);
    registerCap("any", 2);
    registerCap("opponent", 1);
    registerCap("you", 1);
    registerTokenDefinition({
        id: REPLACE,
        name: REPLACE,
        rarity: "common",
        types: ["Enchantment"],
        drawReplacement: {
            id: `${REPLACE}-draw`,
            oracleText: "If you would draw a card, you win the game instead.",
            applies: (event, source) =>
                event.drawingPlayer === source.controllerId,
            outcome: { kind: "win" },
        },
    });
    registerTokenDefinition({
        id: DOUBLE,
        name: DOUBLE,
        rarity: "common",
        types: ["Enchantment"],
        drawReplacement: {
            id: `${DOUBLE}-draw`,
            oracleText: "If you would draw a card, draw two cards instead.",
            applies: (event, source) =>
                event.drawingPlayer === source.controllerId,
            outcome: { kind: "multiply-count", factor: 2 },
        },
    });
    spell("test:draw-cap-draw-1", [draw(1, "controller")]);
    spell("test:draw-cap-draw-3", [draw(3, "controller")]);
    spell("test:draw-cap-may-1", may([draw(1, "controller")]));
    spell("test:draw-cap-may-2", may([draw(2, "controller")]));
    spell("test:draw-cap-may-opp", may([draw(1, "opponent")]));
    spell(
        "test:draw-cap-may-gain",
        may([
            { op: "gainLife", player: "controller", amount: 1 } as EffectOp,
            draw(1, "controller"),
        ])
    );
});

const permanent = (cardId: string, controllerId: string, id = cardId) =>
    makeInstance(cardId, { id, controllerId, ownerId: controllerId });

/** p1's main phase with a five-card library each; `permanents` are p1's, and
 *  each player has already drawn `drawn[seat]` cards this turn. */
function board(
    permanents: string[],
    drawn: [number, number] = [0, 0]
): GameState {
    const seat = (id: string, n: number) => ({
        library: Array.from({ length: 5 }, (_, i) =>
            makeInstance(BEARS, {
                id: `${id}-lib-${i}`,
                ownerId: id,
                zone: "library",
            })
        ),
        drawnThisTurn: Array.from({ length: n }, (_, i) => `${id}-old-${i}`),
    });
    return makeState({
        turn: 2,
        players: [
            makePlayer("p1", {
                ...seat("p1", drawn[0]),
                battlefield: permanents.map((c) => permanent(c, "p1")),
            }),
            makePlayer("p2", seat("p2", drawn[1])),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

function cast(state: GameState, spellId: string, casterId = "p1"): GameState {
    pushSpell(state, spellId, casterId);
    resolveTopOfStack(state);
    return state;
}

const handSize = (state: GameState, playerId: string) =>
    getPlayer(state, playerId).hand.length;

describe("draw-count-cap: individual draws past the cap don't happen (CR 121.2b)", () => {
    it("an instruction to draw three cards draws one", () => {
        const state = cast(board([cap("any")]), "test:draw-cap-draw-3");
        expect(handSize(state, "p1")).toBe(1);
        expect(getPlayer(state, "p1").library).toHaveLength(4);
    });

    it("a max of two lets two of the three through", () => {
        const state = cast(board([cap("any", 2)]), "test:draw-cap-draw-3");
        expect(handSize(state, "p1")).toBe(2);
    });

    it("counts cards drawn before the source entered", () => {
        const state = cast(board([], [1, 0]), "test:draw-cap-draw-1");
        expect(handSize(state, "p1")).toBe(1);
        getPlayer(state, "p1").battlefield.push(permanent(cap("any"), "p1"));
        cast(state, "test:draw-cap-draw-1");
        expect(handSize(state, "p1")).toBe(1);
    });

    it("a draw that can't happen never empties the library (CR 704.5b)", () => {
        const state = board([cap("any")], [1, 0]);
        getPlayer(state, "p1").library = [];
        cast(state, "test:draw-cap-draw-1");
        expect(getPlayer(state, "p1").hasDrawnFromEmpty).toBeFalsy();
    });

    it("the draw step's own draw is capped too (CR 504.1)", () => {
        const drawStep = (drawn: number) => {
            const state = board([cap("any")], [drawn, 0]);
            state.phase = "UPKEEP";
            advancePhase(state);
            expect(state.phase).toBe("DRAW");
            return handSize(state, "p1");
        };
        expect(drawStep(0)).toBe(1);
        expect(drawStep(1)).toBe(0);
    });

    it("ends with its source, and with its source's abilities (CR 611.3b, 613.1f)", () => {
        const gone = board([cap("any")], [1, 0]);
        getPlayer(gone, "p1").battlefield = [];
        expect(handSize(cast(gone, "test:draw-cap-draw-1"), "p1")).toBe(1);

        const silenced = board([cap("any")], [1, 0]);
        getPlayer(silenced, "p1").battlefield[0].abilitiesSuppressedBy = [
            "humility",
        ] as never;
        expect(handSize(cast(silenced, "test:draw-cap-draw-1"), "p1")).toBe(1);
    });

    it("a replacement effect that draws is capped card by card", () => {
        const state = board([cap("any")]);
        const source = getPlayer(state, "p1").battlefield[0];
        buildApplyCtx(state, source).drawCards("p1", 3);
        expect(handSize(state, "p1")).toBe(1);
    });
});

describe("draw-count-cap: who is capped (CR 109.5)", () => {
    // p1 controls the cap; both players have drawn their card.
    const drawsUnder = (relation: DrawCountCapRelation) =>
        ["p1", "p2"].map((id) =>
            handSize(
                cast(
                    board([cap(relation)], [1, 1]),
                    "test:draw-cap-draw-1",
                    id
                ),
                id
            )
        );
    it.each([
        ["any", [0, 0]],
        ["opponent", [1, 0]],
        ["you", [0, 1]],
    ] as const)("%s", (relation, expected) => {
        expect(drawsUnder(relation)).toEqual(expected);
    });
});

describe("draw-count-cap: no replacement can modify a draw that can't happen (CR 614.17c)", () => {
    it("a replacement that applies to the draw is not applied", () => {
        const state = board([cap("any"), REPLACE], [1, 0]);
        // The replacement does apply to this draw, taken alone.
        expect(
            getApplicableDrawReplacements(
                state,
                buildDrawEvent(state, "p1", 1, false),
                buildStateView(state)
            )
        ).toHaveLength(1);
        cast(state, "test:draw-cap-draw-1");
        expect(state.gameOver).toBeFalsy();
        expect(planDrawStep(state, "p1", 1, false)).toEqual({
            kind: "prevent",
        });
    });

    it("a doubled first draw is two draws, and the second can't happen", () => {
        const state = cast(board([cap("any"), DOUBLE]), "test:draw-cap-draw-1");
        expect(handSize(state, "p1")).toBe(1);
    });
});

describe("draw-count-cap: the choice to draw can't be taken (CR 121.2b, 121.3)", () => {
    const asked = (
        permanents: string[],
        drawn: [number, number],
        spellId: string
    ) => {
        const state = cast(board(permanents, drawn), spellId);
        return state.pendingChoices?.[0]?.kind === "may-pay";
    };

    it("you may draw a card: offered under the cap, not past it", () => {
        expect(asked([cap("any")], [0, 0], "test:draw-cap-may-1")).toBe(true);
        expect(asked([cap("any")], [1, 0], "test:draw-cap-may-1")).toBe(false);
        expect(asked([], [1, 0], "test:draw-cap-may-1")).toBe(true);
    });

    it("you may draw two cards: not offered even with one draw left", () => {
        const state = cast(board([cap("any")]), "test:draw-cap-may-2");
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(handSize(state, "p1")).toBe(0);
        expect(asked([cap("any", 2)], [0, 0], "test:draw-cap-may-2")).toBe(
            true
        );
    });

    it("reads the player who would draw, not the one who chooses (CR 121.3a)", () => {
        const under = [cap("opponent")];
        expect(asked(under, [1, 0], "test:draw-cap-may-opp")).toBe(true);
        expect(asked(under, [0, 1], "test:draw-cap-may-opp")).toBe(false);
    });

    it("an offer of another action that then draws stays open", () => {
        expect(asked([cap("any")], [1, 0], "test:draw-cap-may-gain")).toBe(
            true
        );
    });
});
