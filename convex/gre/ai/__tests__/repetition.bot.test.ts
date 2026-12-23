// Position repetition — the Bot's decision history (issue #3590).
//
// CR 104.4b: a loop of MANDATORY actions is a draw; "Loops that contain an
// optional action don't result in a draw." CR 733.5 obliges nobody to stop an
// optional one, so the Bot has to. `repetition.ts` fingerprints a position and
// remembers what the seat chose there; `searchWithTrace` denies those moves the
// next time the seat stands in the same position.

import { describe, expect, it } from "vitest";
import {
    emptyRepetitionHistory,
    type RepetitionHistory,
    isLoopExit,
    positionFingerprint,
    recordRepetition,
    repeatedMoveKeys,
    repetitionKeyAt,
    repetitionMoveKey,
} from "../repetition";
import { buildPositionFromSpec } from "../blade/build";
import { applyBladeSetup } from "../blade/setup";
import type { BladeSetupStep } from "../blade/types";
import { enumerateMoves } from "../../moves";
import {
    applyMoveInSearch,
    moveKey,
    rollout,
    searchWithTrace,
} from "../../search";
import { DEFAULT_EVAL_WEIGHTS } from "../../ai/evalWeights";
import { makeRng } from "../../rng";
import { cloneGameState } from "../../clone";
import type { Move } from "../../moves";
import { resolveTopOfStack, type GameState } from "../../state";
import { applyMayPaySubmit } from "../../pendingChoiceSubmit";
import { finalizeTargetSelection } from "../../../game";
import { getCardByName, preloadDefinitions } from "../../../cards";
import { chainOfSmog } from "../../../cards/sets/ons/black.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../../cards/types";
import type { ScenarioSpec } from "../../../debugScenarioSpec";

const HARPY_POSITION: ScenarioSpec = {
    cards: [
        { name: "Aluren", owner: "me", zone: "battlefield" },
        { name: "Cavern Harpy", owner: "me", zone: "hand" },
        { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
        { name: "Plains", owner: "opp", zone: "battlefield" },
    ],
    phase: "PRECOMBAT_MAIN",
    turn: 6,
    landCount: 0,
    libraryCount: 20,
};

/** A gravestorm spell the test registers itself, so the position needs nothing
 *  from the packed catalogue. */
const GRAVESTORM_CARD = {
    id: "synthetic-repetition-gravestorm",
    name: "Synthetic Repetition Gravestorm",
    rarity: "rare",
    manaCost: { X: 2, B: 1 },
    types: ["Sorcery"],
    subtypes: [],
    staticAbilities: ["gravestorm"],
} as CardDefinition;
preloadDefinitions([GRAVESTORM_CARD]);

function harpyPositionHoldingGravestorm(): GameState {
    const state = buildPositionFromSpec(HARPY_POSITION);
    const me = state.players[0];
    me.hand.push(
        makeInstance(GRAVESTORM_CARD.id, {
            id: "gravestorm-in-hand",
            controllerId: me.id,
            ownerId: me.id,
            zone: "hand",
            staticAbilities: GRAVESTORM_CARD.staticAbilities,
        })
    );
    return state;
}

function harpyCast(state: ReturnType<typeof buildPositionFromSpec>): Move {
    const cast = enumerateMoves(state, state.players[0].id).find(
        (m) => m.kind === "cast-spell"
    );
    expect(cast).toBeDefined();
    return cast!;
}

describe("positionFingerprint (issue #3590)", () => {
    it("is the same for a clone", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        expect(positionFingerprint(cloneGameState(state))).toBe(
            positionFingerprint(state)
        );
    });

    it("ignores battlefield ORDER — a permanent that left and returned is appended at the end (CR 403.1)", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const moved = cloneGameState(state);
        moved.players[1].battlefield.reverse();
        expect(moved.players[1].battlefield.length).toBe(2);
        expect(positionFingerprint(moved)).toBe(positionFingerprint(state));
    });

    it("ignores bookkeeping a loop lap bumps: allocator cursors and per-turn tallies", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const lapped = cloneGameState(state);
        lapped.nextInstanceId = (lapped.nextInstanceId ?? 0) + 7;
        lapped.spellsCastThisTurn = 3;
        lapped.players[0].spellsCastThisTurn = 3;
        lapped.players[0].spellsCastThisGame = 3;
        expect(positionFingerprint(lapped)).toBe(positionFingerprint(state));
    });

    it("ignores a stack spell's cast-time tally — a display copy of the spell count (CR 702.40a)", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const bolt = pushSpell(
            state,
            getCardByName("Lightning Bolt").id,
            "p1",
            [{ type: "player", id: "p2" }]
        );
        const lapped = cloneGameState(state);
        lapped.stack.find((item) => item.id === bolt.id)!.spellsCastBefore = 4;
        expect(positionFingerprint(lapped)).toBe(positionFingerprint(state));
    });

    it("sees real progress: a counter, a life point, a card changing zone", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const base = positionFingerprint(state);

        const countered = cloneGameState(state);
        countered.players[1].battlefield[0].counters = { "+1/+1": 1 };
        expect(positionFingerprint(countered)).not.toBe(base);

        const hurt = cloneGameState(state);
        hurt.players[1].life -= 1;
        expect(positionFingerprint(hurt)).not.toBe(base);

        const drawn = cloneGameState(state);
        drawn.players[0].hand.push(drawn.players[0].library.pop()!);
        expect(positionFingerprint(drawn)).not.toBe(base);
    });

    it("keeps who holds priority and the banked passes — a pass means something else with one banked", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const banked = cloneGameState(state);
        banked.passCount = (banked.passCount ?? 0) + 1;
        expect(positionFingerprint(banked)).not.toBe(
            positionFingerprint(state)
        );
    });
});

describe("positionFingerprint — live play and readers of an ignored tally (issue #3590 review)", () => {
    it("ignores the projection's save counter `seq` — every save bumps it, the position does not move", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const saved = { ...state, seq: 41 } as GameState;
        const resaved = { ...state, seq: 42 } as GameState;
        expect(positionFingerprint(resaved)).toBe(positionFingerprint(saved));
    });

    it("keeps the graveyard tally while a gravestorm card could read it (CR 702.69)", () => {
        const plain = buildPositionFromSpec(HARPY_POSITION);
        const plainLap = cloneGameState(plain);
        plainLap.permanentsToGraveyardThisTurn = 1;
        expect(positionFingerprint(plainLap)).toBe(positionFingerprint(plain));

        const gravestorm = harpyPositionHoldingGravestorm();
        const gravestormLap = cloneGameState(gravestorm);
        gravestormLap.permanentsToGraveyardThisTurn = 1;
        expect(positionFingerprint(gravestormLap)).not.toBe(
            positionFingerprint(gravestorm)
        );
    });

    it("keeps the spell count while a storm card could read it (CR 702.40)", () => {
        const plain = buildPositionFromSpec(HARPY_POSITION);
        const plainLap = cloneGameState(plain);
        plainLap.spellsCastThisTurn = 1;
        plainLap.players[0].spellsCastThisTurn = 1;
        expect(positionFingerprint(plainLap)).toBe(positionFingerprint(plain));

        const storm = buildPositionFromSpec({
            ...HARPY_POSITION,
            cards: [
                ...HARPY_POSITION.cards,
                { name: "Brain Freeze", owner: "me", zone: "hand" },
            ],
        });
        const stormLap = cloneGameState(storm);
        stormLap.spellsCastThisTurn = 1;
        stormLap.players[0].spellsCastThisTurn = 1;
        expect(positionFingerprint(stormLap)).not.toBe(
            positionFingerprint(storm)
        );
    });
});

describe("recordRepetition / repeatedMoveKeys (issue #3590)", () => {
    it("remembers a move against the position it was chosen from", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const cast = harpyCast(state);
        const history = recordRepetition(
            undefined,
            state,
            state.players[0].id,
            cast
        );
        expect([
            ...repeatedMoveKeys(history, state, state.players[0].id),
        ]).toEqual([repetitionMoveKey(cast)]);
        // The search's own root key — the deny-set compares the two.
        expect(repetitionMoveKey(cast)).toBe(moveKey(cast));
    });

    it("never records pass — the floor is never denied", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const history = recordRepetition(
            undefined,
            state,
            state.players[0].id,
            { kind: "pass" }
        );
        expect(repeatedMoveKeys(history, state, state.players[0].id).size).toBe(
            0
        );
    });

    it("is scoped to one turn: a new turn starts an empty history", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const history = recordRepetition(
            undefined,
            state,
            state.players[0].id,
            harpyCast(state)
        );
        const later = cloneGameState(state);
        later.turn += 1;
        expect(repeatedMoveKeys(history, later, later.players[0].id).size).toBe(
            0
        );
        const next = recordRepetition(history, later, later.players[0].id, {
            kind: "pass",
        });
        expect(next.turn).toBe(later.turn);
        expect(Object.keys(next.chosen)).toEqual([]);
    });

    it("does not mutate the history it was given", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const empty = emptyRepetitionHistory();
        recordRepetition(empty, state, state.players[0].id, harpyCast(state));
        expect(empty.chosen).toEqual({});
    });
});

describe("no progress within one step (issue #3590)", () => {
    it("still denies when only the OPPONENT's side moved and the seat is no better off — a lap that tutors for them", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const me = state.players[0].id;
        const history = recordRepetition(
            undefined,
            state,
            me,
            harpyCast(state)
        );
        const lapped = cloneGameState(state);
        lapped.players[1].hand.push(lapped.players[1].library.pop()!);
        expect(positionFingerprint(lapped)).not.toBe(
            positionFingerprint(state)
        );
        expect(repeatedMoveKeys(history, lapped, me).size).toBe(1);
    });

    it("allows the move again once the lap made progress — the opponent lost life", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const me = state.players[0].id;
        const history = recordRepetition(
            undefined,
            state,
            me,
            harpyCast(state)
        );
        const drained = cloneGameState(state);
        drained.players[1].life -= 1;
        expect(repeatedMoveKeys(history, drained, me).size).toBe(0);
    });

    it("a different step is a different key — the same move in the next phase is not a repeat", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const me = state.players[0].id;
        const history = recordRepetition(
            undefined,
            state,
            me,
            harpyCast(state)
        );
        const later = cloneGameState(state);
        later.phase = "POSTCOMBAT_MAIN";
        expect(repeatedMoveKeys(history, later, me).size).toBe(0);
    });

    it("more spells is progress while a storm card could read them (CR 702.40), and only then", () => {
        const plain = buildPositionFromSpec(HARPY_POSITION);
        const me = plain.players[0].id;
        const plainHistory = recordRepetition(
            undefined,
            plain,
            me,
            harpyCast(plain)
        );
        const plainLap = cloneGameState(plain);
        plainLap.players[0].spellsCastThisTurn = 1;
        expect(repeatedMoveKeys(plainHistory, plainLap, me).size).toBe(1);

        const storm = buildPositionFromSpec({
            ...HARPY_POSITION,
            cards: [
                ...HARPY_POSITION.cards,
                { name: "Brain Freeze", owner: "me", zone: "hand" },
            ],
        });
        const stormHistory = recordRepetition(
            undefined,
            storm,
            me,
            harpyCast(storm)
        );
        const stormLap = cloneGameState(storm);
        stormLap.players[0].spellsCastThisTurn = 1;
        expect(repeatedMoveKeys(stormHistory, stormLap, me).size).toBe(0);
    });

    it("a higher graveyard tally is progress while a gravestorm card could read it (CR 702.69), and only then", () => {
        const plain = buildPositionFromSpec(HARPY_POSITION);
        const me = plain.players[0].id;
        const plainHistory = recordRepetition(
            undefined,
            plain,
            me,
            harpyCast(plain)
        );
        const plainLap = cloneGameState(plain);
        plainLap.permanentsToGraveyardThisTurn = 1;
        expect(repeatedMoveKeys(plainHistory, plainLap, me).size).toBe(1);

        const gravestorm = harpyPositionHoldingGravestorm();
        const gravestormHistory = recordRepetition(
            undefined,
            gravestorm,
            me,
            harpyCast(gravestorm)
        );
        const gravestormLap = cloneGameState(gravestorm);
        gravestormLap.permanentsToGraveyardThisTurn = 1;
        expect(
            repeatedMoveKeys(gravestormHistory, gravestormLap, me).size
        ).toBe(0);
    });

    it("an improvement of the seat's own margin is progress", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const me = state.players[0].id;
        const history = recordRepetition(
            undefined,
            state,
            me,
            harpyCast(state)
        );
        const developed = cloneGameState(state);
        developed.players[0].life += 2;
        expect(repeatedMoveKeys(history, developed, me).size).toBe(0);
    });
});

// A lap run ABOVE objects waiting on the stack (CR 405.5): a free creature
// bounces a creature whose enters ability looks at the top three cards and
// keeps one, returns itself for 1 life, and the bounced creature is cast again,
// its enters ability left pending under the next lap. The evaluator credits
// each pending enters ability at its value, so the margin with the stack in it
// rose every lap while nothing had resolved.
describe("a lap above a non-empty stack (issue #13811)", () => {
    const LAP_POSITION: ScenarioSpec = {
        cards: [
            { name: "Aluren", owner: "me", zone: "battlefield" },
            { name: "Raven Familiar", owner: "me", zone: "hand" },
            { name: "Cavern Harpy", owner: "me", zone: "hand" },
            { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 6,
        landCount: 0,
        libraryCount: 20,
    };
    const LAP: BladeSetupStep[] = [
        { kind: "cast", card: "Cavern Harpy" },
        { kind: "pass", seat: "opp" },
        { kind: "pass" },
        { kind: "pass", seat: "opp" },
        { kind: "choose", cards: ["Raven Familiar"] },
        { kind: "activate", card: "Cavern Harpy" },
        { kind: "pass", seat: "opp" },
        { kind: "cast", card: "Raven Familiar" },
        { kind: "pass", seat: "opp" },
    ];

    /** The position one lap in, with the seat's history along the lap: the
     *  bounced creature's enters ability waits on the stack under the next. */
    function oneLapAboveTheStack(): {
        state: GameState;
        me: string;
        history: RepetitionHistory | undefined;
    } {
        const state = buildPositionFromSpec(LAP_POSITION);
        const me = state.players[0].id;
        applyBladeSetup(state, {
            label: "lap above the stack",
            setup: [
                { kind: "cast", card: "Raven Familiar" },
                { kind: "pass", seat: "opp" },
            ],
        });
        let history: RepetitionHistory | undefined;
        applyBladeSetup(
            state,
            { label: "lap above the stack", setup: LAP },
            (playerId, move, before) => {
                if (playerId === me) {
                    history = recordRepetition(history, before, me, move);
                }
            }
        );
        return { state, me, history };
    }

    function harpyCastKey(state: GameState, me: string): string {
        const cast = enumerateMoves(state, me).find(
            (m) =>
                m.kind === "cast-spell" &&
                state.players[0].hand.find((c) => c.id === m.cardInstanceId)
                    ?.card.id === getCardByName("Cavern Harpy").id
        );
        expect(cast).toBeDefined();
        return repetitionKeyAt(state, cast!);
    }

    it("a payoff still waiting on the stack is not progress: the recast is denied", () => {
        const { state, me, history } = oneLapAboveTheStack();
        expect(state.stack).toHaveLength(2);
        expect(repeatedMoveKeys(history, state, me)).toContain(
            harpyCastKey(state, me)
        );
    });

    it("once the waiting payoff resolves, the move is open again", () => {
        const { state, me, history } = oneLapAboveTheStack();
        applyBladeSetup(state, {
            label: "lap above the stack",
            setup: [{ kind: "pass" }, { kind: "pass", seat: "opp" }],
        });
        // The enters ability looks at three and keeps one: any of them.
        const keep = enumerateMoves(state, me).find(
            (m) => m.kind === "resolution-choice"
        );
        expect(keep).toBeDefined();
        applyMoveInSearch(state, me, keep!);
        expect(state.stack).toHaveLength(1);
        expect(repeatedMoveKeys(history, state, me)).not.toContain(
            harpyCastKey(state, me)
        );
    });
});

describe("searchWithTrace with a decision history (issue #3590)", () => {
    it("denies the move already chosen at this position, leaving pass", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const history = recordRepetition(
            undefined,
            state,
            state.players[0].id,
            harpyCast(state)
        );
        const { move } = searchWithTrace(
            state,
            state.players[0].id,
            { iterations: 30 },
            0xb1ade,
            undefined,
            history
        );
        expect(move).toEqual({ kind: "pass" });
    });

    it("denies nothing at a position the seat has not occupied", () => {
        const state = buildPositionFromSpec(HARPY_POSITION);
        const elsewhere = cloneGameState(state);
        // The seat's OWN side differs — the key is one side of the board.
        elsewhere.players[0].life -= 3;
        const history = recordRepetition(
            undefined,
            elsewhere,
            elsewhere.players[0].id,
            harpyCast(elsewhere)
        );
        expect(repeatedMoveKeys(history, state, state.players[0].id).size).toBe(
            0
        );
        // Byte-identical to a search with no history at all.
        const a = searchWithTrace(
            state,
            state.players[0].id,
            { iterations: 30 },
            7,
            undefined,
            history
        ).move;
        const b = searchWithTrace(
            state,
            state.players[0].id,
            { iterations: 30 },
            7
        ).move;
        expect(a).toEqual(b);
    });
});

// Issue #3657 — a may-pay yes can be a lap too: two seats copying a self-copying
// spell at each other with empty hands reach no priority node, so the decline is
// the only exit.
describe("the may-pay shape of an optional loop (issue #3657)", () => {
    preloadDefinitions([chainOfSmog()]);
    const YES: Move = { kind: "may-pay", accept: true };
    const NO: Move = { kind: "may-pay", accept: false };

    function chainAtEmptyHands(): GameState {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        pushSpell(state, chainOfSmog().id, "p1", [
            { type: "player", id: "p2" },
        ]);
        resolveTopOfStack(state);
        return state;
    }

    /** One link: the owed seat says yes and points the copy at the other. */
    function link(state: GameState): void {
        const seat = state.pendingChoices![0].playerId;
        applyMayPaySubmit(state, { playerId: seat, accept: true });
        finalizeTargetSelection(
            state,
            {
                ...state.pendingTarget!,
                selected: [{ type: "player", id: seat === "p1" ? "p2" : "p1" }],
            },
            seat
        );
        resolveTopOfStack(state);
    }

    /** The original spell has left the stack: the position lap two returns to. */
    function atLapStart(): GameState {
        const state = chainAtEmptyHands();
        link(state);
        link(state);
        return state;
    }

    it("a chain's copy under a fresh allocator number is the same position", () => {
        const state = atLapStart();
        const before = positionFingerprint(state);
        const copyId = state.stack[0].id;
        link(state);
        link(state);
        expect(state.stack[0].id).not.toBe(copyId);
        expect(positionFingerprint(state)).toBe(before);
    });

    it("denies a yes from the position it was given in, and the search declines", () => {
        const state = atLapStart();
        const seat = state.pendingChoices![0].playerId;
        const history = recordRepetition(undefined, state, seat, YES);
        link(state);
        link(state);
        expect(repeatedMoveKeys(history, state, seat)).toContain(
            repetitionKeyAt(state, YES)
        );
        expect(
            searchWithTrace(
                state,
                seat,
                { iterations: 30 },
                7,
                undefined,
                history
            ).move
        ).toEqual(NO);
    });

    it("the search stamping an informed seat's deck knowledge is the same position", () => {
        const state = atLapStart();
        const seat = state.pendingChoices![0].playerId;
        const other = seat === "p1" ? "p2" : "p1";
        const history = recordRepetition(undefined, state, seat, YES);
        link(state);
        link(state);
        const deck = [chainOfSmog().id, chainOfSmog().id];
        expect(
            searchWithTrace(
                state,
                seat,
                { iterations: 30 },
                7,
                [
                    { playerId: seat, cardIds: deck },
                    { playerId: other, cardIds: deck },
                ],
                history
            ).move
        ).toEqual(NO);
    });

    it("a yes from another position in the step stays open", () => {
        const state = atLapStart();
        const seat = state.pendingChoices![0].playerId;
        const history = recordRepetition(undefined, state, seat, YES);
        // The OPPONENT is the one holding a new card: the seat's margin is no
        // better, so only the position in the key tells this yes from the last.
        const elsewhere = cloneGameState(state);
        const opponent = elsewhere.players.find((p) => p.id !== seat)!;
        opponent.hand.push(
            makeInstance(getCardByName("Grizzly Bears").id, {
                id: "drawn",
                controllerId: opponent.id,
                ownerId: opponent.id,
                zone: "hand",
            })
        );
        expect(repeatedMoveKeys(history, elsewhere, seat)).not.toContain(
            repetitionKeyAt(elsewhere, YES)
        );
    });

    it("the decline is an exit: never remembered, never denied", () => {
        const state = atLapStart();
        const seat = state.pendingChoices![0].playerId;
        expect(isLoopExit(NO)).toBe(true);
        expect(isLoopExit(YES)).toBe(false);
        expect(
            Object.keys(recordRepetition(undefined, state, seat, NO).chosen)
        ).toEqual([]);
    });
});

describe("a playout leaves an optional loop too (issue #12997)", () => {
    // The root's memory says nothing to a rollout: without one of its own, a
    // playout that meets a free loop runs it to the ply cap and is scored in
    // the middle of a step, 300 plies later and never at its horizon.
    // Two of them, so that each can refill the other.
    const WAVE_POSITION: ScenarioSpec = {
        cards: [
            { name: "Opalescence", owner: "me", zone: "battlefield" },
            {
                name: "Parallax Wave",
                owner: "me",
                zone: "battlefield",
                count: 2,
                counters: { fade: 5 },
            },
            { name: "Plains", owner: "me", zone: "battlefield", count: 4 },
            { name: "Goblin Matron", owner: "opp", zone: "battlefield" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 6,
        libraryCount: 20,
    };

    function playoutsShortOfTheHorizon(spec: ScenarioSpec): number[] {
        const short: number[] = [];
        for (let seed = 1; seed <= 12; seed++) {
            const state = buildPositionFromSpec(spec);
            const bot = state.activePlayerId;
            const rootTurn = state.turn;
            rollout(state, bot, makeRng(seed), DEFAULT_EVAL_WEIGHTS);
            // ADR 0015: the horizon is the Bot's next precombat main phase.
            const reached =
                state.gameOver !== undefined ||
                (state.turn > rootTurn && state.activePlayerId === bot);
            if (!reached) short.push(seed);
        }
        return short;
    }

    it("an activated-ability loop: every playout reaches its horizon", () => {
        expect(playoutsShortOfTheHorizon(WAVE_POSITION)).toEqual([]);
    });

    it("a free-cast loop: every playout reaches its horizon", () => {
        expect(playoutsShortOfTheHorizon(HARPY_POSITION)).toEqual([]);
    });
});
