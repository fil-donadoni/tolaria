// Issue #12470 — a Bot decision on a board where an effect left a trigger
// behind lowers instead of refusing `state-not-captured`:
//
//  - a delayed triggered ability waiting for its event
//    (`GameState.delayedTriggers`, CR 603.7a), lowered as
//    `spec.delayedTriggers`, every object a spec reference and every player a
//    seat;
//  - a turn-scoped trigger grant (`turnScopedTriggerGrants`, Gaze of Pain's
//    rider) and a turn-scoped lifegain watch (`damageTriggeredLifegain`,
//    Glyph of Life), each ending with the turn (CR 603.7 / 514.2).
//
// The live position: `me`'s postcombat main, Through the Breach's delayed
// "sacrifice that creature at the beginning of the next end step" pending on
// `me`'s Grizzly Bears — the engine's inline body, captured binding and all —
// with a Lightning Bolt in hand, so the decision has more than one move.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { deriveRightHalfPosition } from "../verdicts/pairDerivation";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { advancePhase } from "../../phases";
import { INLINE_DELAYED_TRIGGER_ID } from "../../effects/interpreter";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type DelayedTriggerInstance,
    type GameState,
} from "../../state";
import { getCardByName } from "../../../cards";
import type { EffectOp } from "../../../cards/types";
import { normalizeScenarioSpec } from "../../../debugScenarioSpec";

const BREACH = "Through the Breach";
const BEARS = "Grizzly Bears";
const LIONS = "Savannah Lions";
const BERSERK = "Berserk";

/** Through the Breach's own delayed body: the last Op of its script. */
function breachDelayedOp(): Extract<EffectOp, { op: "delayedTrigger" }> {
    const effects = getCardByName(BREACH).effects ?? [];
    const op = effects[effects.length - 1];
    if (op.op !== "delayedTrigger") throw new Error("no delayed op");
    return op;
}

/** `me`'s postcombat main: Grizzly Bears on `me`'s battlefield, Savannah
 *  Lions on the opponent's, Through the Breach in `me`'s graveyard, and the
 *  delayed sacrifice it scheduled pending on the Bears — the instance
 *  `SpellContext.scheduleDelayedTrigger` writes for the `delayedTrigger` Op. */
function pendingSacrificeBoard(): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "delayed-trigger lowering fixture",
        spec: {
            cards: [
                { name: BEARS, owner: "me" },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: BREACH, owner: "me", zone: "graveyard" },
                { name: LIONS, owner: "opp" },
            ],
            phase: "POSTCOMBAT_MAIN",
            activePlayer: "me",
            priority: "me",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    const op = breachDelayedOp();
    const me = state.players[0];
    state.nextDelayedSeq = 4;
    state.delayedTriggers = [
        {
            id: "delayed-4",
            sourceCardId: getCardByName(BREACH).id,
            sourceInstanceId: me.graveyard[0].id,
            triggerId: INLINE_DELAYED_TRIGGER_ID,
            controller: me.id,
            timing: "next-end-step",
            payload: { captured: named(state, BEARS).id },
            effects: op.effects,
            oracleText: op.oracleText,
        },
    ];
    return { state, botId: me.id };
}

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = player.battlefield.find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the battlefield`);
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

/** The board walks to its end step, where the delayed trigger fires, and the
 *  trigger resolves. */
function reachEndStepAndResolve(board: GameState): void {
    advancePhase(board);
    expect(board.phase).toBe("END_STEP");
    expect(board.stack).toHaveLength(1);
    resolveTopOfStack(board);
}

/** A copy of `t` with its instance ids replaced by what they name. */
function byName(state: GameState, t: DelayedTriggerInstance) {
    const nameOf = (id: string) => {
        for (const player of state.players) {
            for (const zone of [player.battlefield, player.graveyard]) {
                const card = zone.find((c) => c.id === id);
                if (card) return cardNameOf(card);
            }
        }
        return `<unplaced ${id}>`;
    };
    return {
        ...t,
        controller: t.controller === state.players[0].id ? "me" : "opp",
        sourceInstanceId: t.sourceInstanceId && nameOf(t.sourceInstanceId),
        payload: Object.fromEntries(
            Object.entries(t.payload).map(([k, v]) => [k, nameOf(v as string)])
        ),
    };
}

describe("delayed triggers and turn-scoped trigger state lower (issue #12470)", () => {
    it("a pending next-end-step trigger lowers instead of refusing, and fires at the rebuilt end step with the same effect (CR 603.7a)", () => {
        const { state, botId } = pendingSacrificeBoard();
        const liveMoves = describedMoves(state, botId);

        const outcome = lowerDecision(
            withoutUncapturedState(structuredClone(state)),
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        const op = breachDelayedOp();
        expect(outcome.lowered.spec.delayedTriggers).toEqual([
            {
                id: "delayed-4",
                card: BREACH,
                triggerId: INLINE_DELAYED_TRIGGER_ID,
                controller: "me",
                timing: "next-end-step",
                payload: {
                    captured: {
                        kind: "object",
                        ref: { zone: "battlefield", name: BEARS, seat: "me" },
                    },
                },
                effects: op.effects,
                oracleText: op.oracleText,
                source: { zone: "graveyard", name: BREACH, seat: "me" },
            },
        ]);

        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(rebuilt.delayedTriggers).toHaveLength(1);
        expect(byName(rebuilt, rebuilt.delayedTriggers![0])).toEqual(
            byName(state, state.delayedTriggers![0])
        );
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        for (const board of [state, rebuilt]) {
            reachEndStepAndResolve(board);
            expect(
                board.players[0].battlefield.map((c) => cardNameOf(c))
            ).not.toContain(BEARS);
            expect(
                board.players[0].graveyard.map((c) => cardNameOf(c))
            ).toContain(BEARS);
            expect(board.delayedTriggers).toBeUndefined();
        }
    });

    it("a turn-scoped trigger grant survives specFromState → buildStateFromScenario as the same seat, candidates unchanged (CR 603.7)", () => {
        const { state, botId } = pendingSacrificeBoard();
        state.turnScopedTriggerGrants = [state.players[1].id];
        const live = describedMoves(state, botId);

        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        expect(spec.turnScopedTriggerGrants).toEqual(["opp"]);

        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.turnScopedTriggerGrants).toEqual([
            rebuilt.players[1].id,
        ]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(live);
    });

    it("a lifegain watch survives specFromState → buildStateFromScenario on the same permanent, controller and duration, candidates unchanged (CR 603.7 / 514.2)", () => {
        const { state, botId } = pendingSacrificeBoard();
        state.damageTriggeredLifegain = [
            {
                instanceId: named(state, LIONS).id,
                controllerId: state.players[1].id,
                duration: { phase: "end-of-turn", playerId: botId },
            },
        ];
        const live = describedMoves(state, botId);

        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        expect(spec.damageTriggeredLifegain).toEqual([
            {
                watch: { zone: "battlefield", name: LIONS, seat: "opp" },
                controller: "opp",
                duration: { phase: "end-of-turn", player: "me" },
            },
        ]);

        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.damageTriggeredLifegain).toEqual([
            {
                instanceId: named(rebuilt, LIONS).id,
                controllerId: rebuilt.players[1].id,
                duration: {
                    phase: "end-of-turn",
                    playerId: rebuilt.players[0].id,
                },
            },
        ]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(live);
    });

    it("every engine field of a delayed trigger comes back: player, watch, colours, turn, Rebound and Warp cards (CR 603.7a)", () => {
        const { state, botId } = pendingSacrificeBoard();
        const me = state.players[0];
        const opp = state.players[1];
        const t = state.delayedTriggers![0];
        t.payload = {
            captured: [named(state, BEARS).id, named(state, LIONS).id],
            who: opp.id,
        };
        t.timing = "becomes-blocked-by";
        t.targetPlayerId = opp.id;
        t.scheduledOnTurn = 5;
        t.expiresAfterOwnTurn = 4;
        t.targetRequirement = { type: "Creature", count: { min: 0, max: 1 } };
        t.watchInstanceId = named(state, LIONS).id;
        t.blockerColors = ["G", "W"];
        t.preventedSourceColors = ["R"];
        t.reboundCardInstanceId = me.graveyard[0].id;
        t.warpCardInstanceId = named(state, BEARS).id;

        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        const rebuilt = buildStateFromScenario(state, spec);
        const back = rebuilt.delayedTriggers![0];
        expect(back.payload).toEqual({
            captured: [named(rebuilt, BEARS).id, named(rebuilt, LIONS).id],
            who: rebuilt.players[1].id,
        });
        expect(back.targetPlayerId).toBe(rebuilt.players[1].id);
        expect(back.watchInstanceId).toBe(named(rebuilt, LIONS).id);
        expect(back.reboundCardInstanceId).toBe(
            rebuilt.players[0].graveyard[0].id
        );
        expect(back.warpCardInstanceId).toBe(named(rebuilt, BEARS).id);
        expect({
            timing: back.timing,
            scheduledOnTurn: back.scheduledOnTurn,
            expiresAfterOwnTurn: back.expiresAfterOwnTurn,
            targetRequirement: back.targetRequirement,
            blockerColors: back.blockerColors,
            preventedSourceColors: back.preventedSourceColors,
        }).toEqual({
            timing: "becomes-blocked-by",
            scheduledOnTurn: 5,
            expiresAfterOwnTurn: 4,
            targetRequirement: { type: "Creature", count: { min: 0, max: 1 } },
            blockerColors: ["G", "W"],
            preventedSourceColors: ["R"],
        });
    });

    it("the event of a this-turn-whenever trigger comes back through a stored spec, and an unknown one throws (CR 603.7b)", () => {
        const { state, botId } = pendingSacrificeBoard();
        const t = state.delayedTriggers![0];
        t.timing = "this-turn-whenever";
        t.payload = {};
        t.head = {
            kind: "entered",
            scope: "yours",
            filter: { types: ["Creature"] },
        };
        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        const stored = normalizeScenarioSpec(structuredClone(spec));
        const back = buildStateFromScenario(state, stored).delayedTriggers![0];
        expect(back.timing).toBe("this-turn-whenever");
        expect(back.head).toEqual(t.head);

        const headless = structuredClone(spec);
        delete headless.delayedTriggers![0].head;
        expect(normalizeScenarioSpec(headless).delayedTriggers ?? []).toEqual(
            []
        );
        const unknown = structuredClone(spec) as unknown as {
            delayedTriggers: { head: unknown }[];
        };
        unknown.delayedTriggers[0].head = { kind: "sneezes" };
        expect(() =>
            buildStateFromScenario(state, unknown as unknown as typeof spec)
        ).toThrow(/delayedTriggers\[0\]\.head/);
    });

    it("a payload value no zone holds is left out, as the firing lookup binds nothing for it (CR 608.2b)", () => {
        const { state, botId } = pendingSacrificeBoard();
        state.delayedTriggers![0].payload = {
            captured: "no-such-object",
            list: ["no-such-object", named(state, BEARS).id],
        };
        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        expect(spec.delayedTriggers![0].payload).toEqual({
            list: {
                kind: "objects",
                refs: [{ zone: "battlefield", name: BEARS, seat: "me" }],
            },
        });
    });

    it("a trigger whose payload names a library card refuses the position by name", () => {
        const { state, botId } = pendingSacrificeBoard();
        state.delayedTriggers![0].payload = {
            captured: state.players[0].library[0].id,
        };
        const { spec, dropped, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(spec.delayedTriggers).toBeUndefined();
        expect(notCaptured).toEqual([
            { where: "game state", field: "delayedTriggers" },
        ]);
        expect(dropped.filter((d) => d.startsWith("delayedTriggers"))).toEqual([
            `delayedTriggers: delayed-4 (${INLINE_DELAYED_TRIGGER_ID}) — payload "captured" names a card in no zone the spec places — not lowered`,
        ]);
    });

    it("a resolve() template's payload refuses: its body reads an id and a number alike", () => {
        const { state, botId } = pendingSacrificeBoard();
        const berserk = getCardByName(BERSERK);
        const template = berserk.delayedTriggers![0];
        expect(template.resolve).toBeDefined();
        state.delayedTriggers = [
            {
                id: "delayed-4",
                sourceCardId: berserk.id,
                triggerId: template.id,
                controller: botId,
                timing: "next-end-step",
                payload: { targetId: named(state, BEARS).id },
            },
        ];
        const { notCaptured, dropped } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([
            { where: "game state", field: "delayedTriggers" },
        ]);
        expect(dropped.some((d) => d.includes("resolve() body"))).toBe(true);
    });

    it("an epic copy trigger refuses: it carries a whole spell (CR 702.50a)", () => {
        const { state, botId } = pendingSacrificeBoard();
        state.delayedTriggers![0].spellToCopy = structuredClone(
            named(state, BEARS)
        ) as unknown as DelayedTriggerInstance["spellToCopy"];
        const { notCaptured } = specFromState(state, { mySeatId: botId });
        expect(notCaptured).toEqual([
            { where: "game state", field: "delayedTriggers" },
        ]);
    });

    it("a lifegain watch on a library card refuses the position; one on an object no zone holds is left out", () => {
        const { state, botId } = pendingSacrificeBoard();
        const watch = {
            controllerId: botId,
            duration: { phase: "end-of-turn" as const },
        };
        state.damageTriggeredLifegain = [
            { ...watch, instanceId: "no-such-object" },
        ];
        const gone = specFromState(state, { mySeatId: botId });
        expect(gone.notCaptured).toEqual([]);
        expect(gone.spec.damageTriggeredLifegain).toBeUndefined();

        state.damageTriggeredLifegain = [
            { ...watch, instanceId: state.players[0].library[0].id },
        ];
        const hidden = specFromState(state, { mySeatId: botId });
        expect(hidden.notCaptured).toEqual([
            { where: "game state", field: "damageTriggeredLifegain" },
        ]);
    });

    it("a spec naming no trigger state rebuilds none, even over a loaded game that holds it", () => {
        const { state, botId } = pendingSacrificeBoard();
        state.turnScopedTriggerGrants = [botId];
        state.damageTriggeredLifegain = [
            {
                instanceId: named(state, BEARS).id,
                controllerId: botId,
                duration: { phase: "end-of-turn" },
            },
        ];
        const { spec } = specFromState(state, { mySeatId: botId });
        delete spec.delayedTriggers;
        delete spec.turnScopedTriggerGrants;
        delete spec.damageTriggeredLifegain;
        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.delayedTriggers).toBeUndefined();
        expect(rebuilt.turnScopedTriggerGrants).toBeUndefined();
        expect(rebuilt.damageTriggeredLifegain).toBeUndefined();
    });

    it("a kept handle moves the allocator past it; an entry with none gets a fresh one", () => {
        const { state, botId } = pendingSacrificeBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        const second = structuredClone(spec.delayedTriggers![0]);
        delete second.id;
        spec.delayedTriggers!.push(second);
        state.nextDelayedSeq = 1;
        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.delayedTriggers!.map((t) => t.id)).toEqual([
            "delayed-4",
            "delayed-5",
        ]);
        expect(rebuilt.nextDelayedSeq).toBe(5);
    });

    it("a reference the rebuilt board does not hold, or a timing the engine does not fire, throws", () => {
        const { state, botId } = pendingSacrificeBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        const misplaced = structuredClone(spec);
        misplaced.delayedTriggers![0].payload = {
            captured: {
                kind: "object",
                ref: { zone: "battlefield", name: BEARS, seat: "opp" },
            },
        };
        expect(() => buildStateFromScenario(state, misplaced)).toThrow(
            /delayedTriggers\[0\]\.payload\.captured names "Grizzly Bears"/
        );
        const untimed = structuredClone(spec);
        untimed.delayedTriggers![0].timing = "next-tuesday";
        expect(() => buildStateFromScenario(state, untimed)).toThrow(
            /delayedTriggers\[0\]\.timing "next-tuesday"/
        );
    });

    it("a new turn clears the turn-scoped trigger grant from a derived half (CR 514.2)", () => {
        const { state, botId } = pendingSacrificeBoard();
        state.turnScopedTriggerGrants = [botId];
        const { spec } = specFromState(state, { mySeatId: botId });
        const half = deriveRightHalfPosition(
            { spec, setup: [], seat: "me" },
            { kind: "step", detail: "the opponent's upkeep" },
            { kind: "step", phase: "UPKEEP", activePlayer: "opp" }
        );
        expect(half.spec.turnScopedTriggerGrants).toBeUndefined();
    });

    it("a stored row keeps every well-formed entry and drops a malformed one whole (ADR 0044 tolerant load)", () => {
        const bears = { zone: "battlefield", name: BEARS, seat: "me" };
        const spec = normalizeScenarioSpec({
            cards: [],
            delayedTriggers: [
                {
                    id: "delayed-2",
                    card: BREACH,
                    triggerId: "x",
                    controller: "me",
                    timing: "next-end-step",
                    payload: { it: { kind: "object", ref: bears } },
                    blockerColors: ["G", "purple"],
                    scheduledOnTurn: "three",
                },
                {
                    card: BREACH,
                    triggerId: "x",
                    controller: "me",
                    timing: "soon",
                },
                {
                    card: BREACH,
                    triggerId: "x",
                    controller: "me",
                    timing: "next-end-step",
                    payload: {
                        it: {
                            kind: "object",
                            ref: { zone: "stack", index: 0 },
                        },
                    },
                },
            ],
            turnScopedTriggerGrants: ["opp", "nobody"],
            damageTriggeredLifegain: [
                {
                    watch: bears,
                    controller: "opp",
                    duration: { phase: "end-of-turn" },
                },
                { watch: bears, controller: "opp" },
            ],
        });
        expect(spec.delayedTriggers).toEqual([
            {
                id: "delayed-2",
                card: BREACH,
                triggerId: "x",
                controller: "me",
                timing: "next-end-step",
                payload: { it: { kind: "object", ref: bears } },
                blockerColors: ["G"],
            },
        ]);
        expect(spec.turnScopedTriggerGrants).toEqual(["opp"]);
        expect(spec.damageTriggeredLifegain).toEqual([
            {
                watch: bears,
                controller: "opp",
                duration: { phase: "end-of-turn" },
            },
        ]);
    });
});
