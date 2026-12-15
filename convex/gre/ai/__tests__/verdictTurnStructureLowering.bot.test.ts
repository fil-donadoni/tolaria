// Issue #12484 — a Bot decision on a board where a resolved effect changed the
// turn structure (an extra turn or combat already earned, a draw step or a
// turn that will be skipped, a permanent that will not untap) lowers with it
// instead of refusing `state-not-captured`. None is inert — each changes what
// comes after the decision, which the Bot's search looks ahead through:
//
//  - on the game, `spec.turnStructure`: the extra turns (CR 500.7), the extra
//    phases and combats (CR 500.8), the skipped draw step (CR 504.1 /
//    614.10) and each seat's skipped turns (CR 614.10 / 614.10a), every player
//    by seat;
//  - on the card, `ScenarioCard.turnStructure`: the permanent that does not
//    untap next untap step (CR 502.3 / 701.43a) and the one held tapped by a
//    source (CR 611.2b), the source by zone reference.
//
// Every field comes back the same through `specFromState` → stored document →
// `buildStateFromScenario`, with the candidate list equal to the live one.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { deriveRightHalfPosition } from "../verdicts/pairDerivation";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { advancePhase, untapStep } from "../../phases";
import type { CardInstanceState, GameState } from "../../state";
import {
    normalizeScenarioSpec,
    type ScenarioCardTurnStructure,
    type ScenarioSpec,
} from "../../../debugScenarioSpec";

const BEARS = "Grizzly Bears";
const GIANT = "Hill Giant";
const MOUNTAIN = "Mountain";
const LIONS = "Savannah Lions";

type Board = { state: GameState; botId: string; oppId: string };

function board(spec: Partial<ScenarioSpec> & Pick<ScenarioSpec, "cards">) {
    const state = buildBladeState({
        label: "turn-structure lowering fixture",
        spec: { turn: 5, landCount: 0, libraryCount: 20, ...spec },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id, oppId: state.players[1].id };
}

/** `me` decides in the precombat main phase, a Mountain and a Bears in play. */
const mainBoard = (phase: ScenarioSpec["phase"] = "PRECOMBAT_MAIN"): Board =>
    board({
        cards: [
            { name: BEARS, owner: "me" },
            { name: MOUNTAIN, owner: "me" },
            { name: "Lightning Bolt", owner: "me", zone: "hand" },
            { name: GIANT, owner: "opp" },
        ],
        phase,
        activePlayer: "me",
        priority: "me",
    });

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = player.battlefield.find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the board`);
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

/** The lowering the verdict pipeline runs, refusing loudly. A position with
 *  one legal move poses no decision, which the pipeline refuses on its own
 *  ground: the spec is read off the same `specFromState`, with nothing
 *  uncaptured. */
function lowered(state: GameState, botId: string): ScenarioSpec {
    if (candidateMoves(state, botId).length === 1) {
        const { spec, notCaptured } = specFromState(structuredClone(state), {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        return spec;
    }
    const outcome = lowerDecision(
        structuredClone(state),
        botId,
        describeMove(candidateMoves(state, botId)[0], state)
    );
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    return outcome.lowered.spec;
}

/** The spec through the stored-document normalizer, as a saved scenario is. */
function stored(spec: ScenarioSpec): ScenarioSpec {
    return normalizeScenarioSpec(JSON.parse(JSON.stringify(spec)));
}

/** Lower, store, rebuild; the rebuilt position's candidates equal the live
 *  ones. */
function roundTrip({ state, botId }: Board): {
    spec: ScenarioSpec;
    rebuilt: GameState;
} {
    const liveMoves = describedMoves(state, botId);
    const spec = lowered(state, botId);
    const rebuilt = buildVerdictPosition(stored(spec));
    expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(liveMoves);
    return { spec, rebuilt };
}

function uncaptured(state: GameState, botId: string): string[] {
    return specFromState(state, { mySeatId: botId }).notCaptured.map(
        (n) => n.field
    );
}

/** Who holds the next turn once this one is over, by seat index. */
function nextTurnHolder(state: GameState): number {
    const probe = structuredClone(state);
    const turn = probe.turn;
    for (let i = 0; i < 40 && probe.turn === turn; i++) advancePhase(probe);
    expect(probe.turn).toBeGreaterThan(turn);
    return probe.players.findIndex((p) => p.id === probe.activePlayerId);
}

/** The phase `advancePhase` enters from `state`'s. */
function phaseAfter(state: GameState): string {
    const probe = structuredClone(state);
    advancePhase(probe);
    return probe.phase;
}

describe("the turn structure on the game lowers (issue #12484)", () => {
    it("an extra turn queued comes back in order, the same seat taking it first (CR 500.7)", () => {
        const live = mainBoard();
        live.state.extraTurns = [live.oppId, live.botId];
        const { spec, rebuilt } = roundTrip(live);
        expect(spec.turnStructure).toEqual({ extraTurns: ["opp", "me"] });
        const [meId, oppId] = rebuilt.players.map((p) => p.id);
        expect(rebuilt.extraTurns).toEqual([oppId, meId]);
        // LIFO: the last one created is the next one taken, here `me`'s.
        expect(nextTurnHolder(live.state)).toBe(0);
        expect(nextTurnHolder(rebuilt)).toBe(0);
    });

    it("without it the other seat has the next turn", () => {
        const live = mainBoard();
        expect(nextTurnHolder(live.state)).toBe(1);
        const { spec, rebuilt } = roundTrip(live);
        expect(spec.turnStructure).toBeUndefined();
        expect(nextTurnHolder(rebuilt)).toBe(1);
    });

    it("an extra turn owed after a player's next turn comes back, armed or not (CR 500.7)", () => {
        const live = mainBoard();
        live.state.scheduledExtraTurns = [
            { playerId: live.botId, afterNextTurnOf: live.oppId },
            { playerId: live.botId, afterNextTurnOf: live.botId, armed: true },
        ];
        const { spec, rebuilt } = roundTrip(live);
        expect(spec.turnStructure).toEqual({
            scheduledExtraTurns: [
                { player: "me", afterNextTurnOf: "opp" },
                { player: "me", afterNextTurnOf: "me", armed: true },
            ],
        });
        const [meId, oppId] = rebuilt.players.map((p) => p.id);
        expect(rebuilt.scheduledExtraTurns).toEqual([
            { playerId: meId, afterNextTurnOf: oppId },
            { playerId: meId, afterNextTurnOf: meId, armed: true },
        ]);
        // The armed entry is due as this turn ends: `me` takes the next one.
        expect(nextTurnHolder(live.state)).toBe(0);
        expect(nextTurnHolder(rebuilt)).toBe(0);
    });

    it("an extra combat owed makes the combat phase repeat in the rebuilt game (CR 500.8)", () => {
        const live = mainBoard("END_OF_COMBAT");
        live.state.extraPhases = [{ kind: "combat" }, { kind: "combat" }];
        live.state.extraCombatsThisTurn = 1;
        const { spec, rebuilt } = roundTrip(live);
        expect(spec.turnStructure).toEqual({
            extraPhases: [{ kind: "combat" }, { kind: "combat" }],
            extraCombatsThisTurn: 1,
        });
        expect(rebuilt.extraPhases).toEqual([
            { kind: "combat" },
            { kind: "combat" },
        ]);
        expect(rebuilt.extraCombatsThisTurn).toBe(1);
        expect(phaseAfter(live.state)).toBe("BEGINNING_OF_COMBAT");
        expect(phaseAfter(rebuilt)).toBe("BEGINNING_OF_COMBAT");
        expect(phaseAfter(mainBoard("END_OF_COMBAT").state)).toBe(
            "POSTCOMBAT_MAIN"
        );
    });

    it("a draw step to skip comes back and is skipped by the rebuilt game (CR 504.1 / 614.10)", () => {
        const live = mainBoard("UPKEEP");
        live.state.skipDrawStepThisTurn = [live.botId];
        const handAfterDraw = (state: GameState): number => {
            const probe = structuredClone(state);
            advancePhase(probe);
            return probe.players[0].hand.length;
        };
        const { spec, rebuilt } = roundTrip(live);
        expect(spec.turnStructure).toEqual({ skipDrawStepThisTurn: ["me"] });
        expect(rebuilt.skipDrawStepThisTurn).toEqual([rebuilt.players[0].id]);
        // The draw step is bypassed whole, on both boards, and not on one
        // that skips nothing.
        const bare = mainBoard("UPKEEP");
        expect(handAfterDraw(live.state)).toBe(handAfterDraw(rebuilt));
        expect(handAfterDraw(live.state)).toBe(handAfterDraw(bare.state) - 1);
    });

    it("a seat's turns to skip come back as counts, the other seat taking the turn instead (CR 614.10 / 614.10a)", () => {
        const live = mainBoard();
        live.state.players[1].skipNextTurn = 2;
        live.state.players[0].skipNextTurn = 1;
        const { spec, rebuilt } = roundTrip(live);
        expect(spec.turnStructure).toEqual({ skipNextTurn: { me: 1, opp: 2 } });
        expect(rebuilt.players[0].skipNextTurn).toBe(1);
        expect(rebuilt.players[1].skipNextTurn).toBe(2);
        // `opp` skips, then `me` skips too, then `opp` skips its second one:
        // the same seat ends up with the turn on both boards.
        expect(nextTurnHolder(rebuilt)).toBe(nextTurnHolder(live.state));
    });

    it("the rebuild clears every one of them from the loaded game", () => {
        const { state, botId } = mainBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        const loaded = mainBoard();
        loaded.state.extraTurns = [loaded.botId];
        loaded.state.scheduledExtraTurns = [
            { playerId: loaded.botId, afterNextTurnOf: loaded.oppId },
        ];
        loaded.state.extraPhases = [{ kind: "combat" }];
        loaded.state.extraCombatsThisTurn = 2;
        loaded.state.skipDrawStepThisTurn = [loaded.botId];
        loaded.state.players[0].skipNextTurn = 1;
        loaded.state.players[1].skipNextTurn = 3;
        const rebuilt = buildStateFromScenario(
            loaded.state,
            spec,
            loaded.botId
        );
        expect(rebuilt.extraTurns).toBeUndefined();
        expect(rebuilt.scheduledExtraTurns).toBeUndefined();
        expect(rebuilt.extraPhases).toBeUndefined();
        expect(rebuilt.extraCombatsThisTurn).toBeUndefined();
        expect(rebuilt.skipDrawStepThisTurn).toBeUndefined();
        expect(rebuilt.players[0].skipNextTurn).toBeUndefined();
        expect(rebuilt.players[1].skipNextTurn).toBeUndefined();
    });

    it.each([
        ["extraTurns", (s: GameState) => (s.extraTurns = ["no-such-player"])],
        [
            "scheduledExtraTurns",
            (s: GameState) =>
                (s.scheduledExtraTurns = [
                    {
                        playerId: s.players[0].id,
                        afterNextTurnOf: "no-such-player",
                    },
                ]),
        ],
        [
            "skipDrawStepThisTurn",
            (s: GameState) => (s.skipDrawStepThisTurn = ["no-such-player"]),
        ],
    ] as const)(
        "%s naming an unseated player refuses by name",
        (field, arm) => {
            const { state, botId } = mainBoard();
            arm(state);
            expect(uncaptured(state, botId)).toContain(field);
        }
    );

    it("a stored list with an unreadable row is dropped whole, never shortened", () => {
        const spec = normalizeScenarioSpec({
            cards: [],
            turnStructure: {
                extraTurns: ["me", "nobody"],
                scheduledExtraTurns: [{ player: "me" }],
                extraPhases: [{ kind: "combat" }, { kind: "main" }],
                skipDrawStepThisTurn: ["me", 3],
                skipNextTurn: { me: 0, opp: 1.5 },
                extraCombatsThisTurn: -1,
            },
        });
        expect(spec.turnStructure).toBeUndefined();
    });
});

const cardTurn = (
    spec: ScenarioSpec,
    name: string
): ScenarioCardTurnStructure | undefined =>
    spec.cards.find((c) => c.name === name)?.turnStructure;

describe("the permanents that will not untap lower (issue #12484)", () => {
    it("a permanent that skips its next untap comes back, and the rebuilt untap step keeps it tapped once (CR 502.3 / 701.43a)", () => {
        const live = mainBoard();
        const bears = named(live.state, BEARS);
        bears.isTapped = true;
        bears.skipNextUntap = true;
        const { spec, rebuilt } = roundTrip(live);
        expect(cardTurn(spec, BEARS)).toEqual({ skipNextUntap: true });
        expect(named(rebuilt, BEARS).skipNextUntap).toBe(true);
        for (const state of [live.state, rebuilt]) {
            const after = structuredClone(state);
            untapStep(after);
            const kept = named(after, BEARS);
            expect(kept.isTapped).toBe(true);
            // The flag clears itself: the following untap step is a plain one.
            expect(kept.skipNextUntap).toBeUndefined();
        }
    });

    it("a permanent held tapped by a source comes back naming the rebuilt source (CR 611.2b)", () => {
        const live = mainBoard();
        const bears = named(live.state, BEARS);
        const mountain = named(live.state, MOUNTAIN);
        bears.isTapped = true;
        mountain.isTapped = true;
        bears.untapLockedBy = [mountain.id];
        const { spec, rebuilt } = roundTrip(live);
        expect(cardTurn(spec, BEARS)).toEqual({
            untapLockedBy: [
                { zone: "battlefield", name: MOUNTAIN, seat: "me" },
            ],
        });
        expect(named(rebuilt, BEARS).untapLockedBy).toEqual([
            named(rebuilt, MOUNTAIN).id,
        ]);
        for (const state of [live.state, rebuilt]) {
            const after = structuredClone(state);
            untapStep(after);
            expect(named(after, BEARS).isTapped).toBe(true);
        }
    });

    it("a source that has left every zone binds nothing and is left out (CR 111.7)", () => {
        const live = mainBoard();
        const bears = named(live.state, BEARS);
        const mountain = named(live.state, MOUNTAIN);
        mountain.isTapped = true;
        bears.untapLockedBy = ["inst-ceased", mountain.id];
        const { spec } = roundTrip(live);
        expect(cardTurn(spec, BEARS)).toEqual({
            untapLockedBy: [
                { zone: "battlefield", name: MOUNTAIN, seat: "me" },
            ],
        });
    });

    it("a source the spec cannot name refuses by name", () => {
        const { state, botId, oppId } = mainBoard();
        const library = state.players.find((p) => p.id === oppId)!.library;
        named(state, BEARS).untapLockedBy = [library[0].id];
        expect(uncaptured(state, botId)).toContain("untapLockedBy");
    });

    it("a token's turn structure comes back on the token (CR 111.1)", () => {
        const live = board({
            cards: [
                { name: "Goblin", owner: "me", token: true },
                { name: GIANT, owner: "opp" },
                { name: LIONS, owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "me",
            priority: "me",
        });
        const token = (s: GameState) =>
            s.players[0].battlefield.find((c) => c.isToken)!;
        token(live.state).skipNextUntap = true;
        const { rebuilt } = roundTrip(live);
        expect(token(rebuilt).skipNextUntap).toBe(true);
    });

    it("a stored lock list with an unreadable source is dropped whole, never shortened", () => {
        const spec = normalizeScenarioSpec({
            cards: [
                {
                    name: BEARS,
                    owner: "me",
                    turnStructure: {
                        untapLockedBy: [
                            { zone: "battlefield", name: MOUNTAIN, seat: "me" },
                            "the Mountain",
                        ],
                    },
                },
            ],
        });
        expect(spec.cards[0].turnStructure).toBeUndefined();
    });
});

describe("a step Discriminant ends the turn structure its boundary ends (issue #12484)", () => {
    const anchor = (): ScenarioSpec => ({
        cards: [
            { name: BEARS, owner: "me" },
            { name: LIONS, owner: "opp" },
        ],
        phase: "END_OF_COMBAT",
        activePlayer: "me",
        priority: "me",
        turnStructure: {
            extraPhases: [{ kind: "combat" }],
            extraCombatsThisTurn: 1,
            skipDrawStepThisTurn: ["me"],
            skipNextTurn: { opp: 1 },
            scheduledExtraTurns: [
                { player: "me", afterNextTurnOf: "me", armed: true },
                { player: "opp", afterNextTurnOf: "opp" },
            ],
        },
    });
    const toOpponentsTurn = (): ScenarioSpec =>
        deriveRightHalfPosition(
            { spec: anchor(), seat: "me" },
            { kind: "step", detail: "the opponent's turn" },
            { kind: "step", phase: "UPKEEP", activePlayer: "opp" }
        ).spec;

    it("a later turn ends the extra phases and the skipped draw step of the turn that ended (CR 500.8 / 514.2)", () => {
        const spec = toOpponentsTurn();
        expect(spec.turnStructure?.extraPhases).toBeUndefined();
        expect(spec.turnStructure?.extraCombatsThisTurn).toBeUndefined();
        expect(spec.turnStructure?.skipDrawStepThisTurn).toBeUndefined();
        // A skipped turn is not a taken one, so it waits (CR 614.10a).
        expect(spec.turnStructure?.skipNextTurn).toEqual({ opp: 1 });
    });

    it("the extra turn armed for the turn that ended is owed now, and the new turn arms its own (CR 500.7)", () => {
        const spec = toOpponentsTurn();
        // `me`'s armed entry became an extra turn queue entry; `opp` taking
        // THIS turn arms the entry waiting on `opp`'s next turn.
        expect(spec.turnStructure?.extraTurns).toEqual(["me"]);
        expect(spec.turnStructure?.scheduledExtraTurns).toEqual([
            { player: "opp", afterNextTurnOf: "opp", armed: true },
        ]);
    });

    it("the extra turn the new turn holder is taking leaves the queue, the rest stays (CR 500.7)", () => {
        const queued: ScenarioSpec = {
            ...anchor(),
            turnStructure: { extraTurns: ["me", "opp"] },
        };
        const spec = deriveRightHalfPosition(
            { spec: queued, seat: "me" },
            { kind: "step", detail: "the opponent's extra turn" },
            { kind: "step", phase: "UPKEEP", activePlayer: "opp" }
        ).spec;
        expect(spec.turnStructure).toEqual({ extraTurns: ["me"] });
        // A queue whose next turn is the other seat's is left as it stands.
        const other = deriveRightHalfPosition(
            { spec: { ...queued, activePlayer: "opp" }, seat: "me" },
            { kind: "step", detail: "the opponent's turn ended" },
            { kind: "step", phase: "UPKEEP", activePlayer: "me" }
        ).spec;
        expect(other.turnStructure).toEqual({ extraTurns: ["me", "opp"] });
    });

    it("the same turn's later step keeps the structure of the turn in progress", () => {
        const spec = deriveRightHalfPosition(
            { spec: anchor(), seat: "me" },
            { kind: "step", detail: "the second main phase" },
            { kind: "step", phase: "POSTCOMBAT_MAIN", activePlayer: "me" }
        ).spec;
        expect(spec.turnStructure).toEqual(anchor().turnStructure);
    });
});
