// Issue #12463 — a Bot decision taken after something already HAPPENED this
// turn lowers with that history instead of refusing `state-not-captured`. The
// per-turn player and game ledgers: spells cast by colour and by type (CR
// 601.2i / 202.2 / 205.2b), life lost (CR 119.3), nontoken creatures died (CR
// 700.4), graveyard departures (CR 400.7), the activation, alternative-cost
// and mana tallies (CR 702.6a, 702.185c, 700.14), the speed trigger's turn
// (CR 702.179d), and the control-change break ledger (CR 302.6 / 400.7).
//
// The live position is a blade-built main phase whose Lightning Bolt was cast
// and resolved through the real engine, so the cast ledgers are in exactly the
// shape `emitSpellCastEvent` leaves them; each remaining field is stamped in
// its writer's own shape, so the field alone decides what the rebuild has to
// reproduce.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import {
    hasControlledSinceTurnStart,
    recordControlChangeThisTurn,
} from "../../controlContinuity";
import { speedTriggerController } from "../../speed";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import {
    buildSpellContext,
    type CardInstanceState,
    type GameState,
    type PlayerState,
    type StackItem,
} from "../../state";

/** A main phase where `me` bolted the opponent (resolved), beside a Goblin
 *  Sharpshooter — the permanent the control-change ledger names, read by
 *  the `controlledSinceTurnStart` filter (CR 302.6). */
function boltedBoard(): { state: GameState; botId: string; oppId: string } {
    const state = buildBladeState({
        label: "turn-history lowering fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me" },
                { name: "Mountain", owner: "me" },
                { name: "Goblin Sharpshooter", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Hill Giant", owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [
            { kind: "cast", card: "Lightning Bolt", by: "me", target: "opp" },
            { kind: "pass", seat: "opp" },
        ],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return {
        state,
        botId: state.players[0].id,
        oppId: state.players[1].id,
    };
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

function lower(state: GameState, botId: string) {
    const live = candidateMoves(state, botId);
    const outcome = lowerDecision(
        withoutUncapturedState(state),
        botId,
        describeMove(live[0], state)
    );
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    return outcome.lowered;
}

function sharpshooter(state: GameState): CardInstanceState {
    const found = state.players[0].battlefield.find(
        (c) => cardNameOf(c) === "Goblin Sharpshooter"
    );
    if (!found) throw new Error("no Goblin Sharpshooter");
    return found;
}

/** The DSL's own read of the turn's cast history (`SpellContext`), the way a
 *  resolving spell asks it: a context needs only its controller here. */
function readers(state: GameState, playerId: string) {
    const ctx = buildSpellContext(state, {
        controllerId: playerId,
        card: { id: "" },
    } as unknown as StackItem);
    return ctx;
}

/** The per-seat ledgers of the family, by engine name. */
const SEAT_FIELDS = [
    "spellColorsCastThisTurn",
    "spellTypesCastThisTurn",
    "nontokenCreaturesToGraveyardThisTurn",
    "creaturesDiedUnderControlThisTurn",
    "creaturesExiledUnderControlThisTurn",
    "leftGraveyardThisTurn",
    "cardsPutIntoGraveyardThisTurn",
    "cardsDiscardedThisTurn",
    "equipActivationsThisTurn",
    "spellsWarpedThisTurn",
    "manaSpentOnSpellsThisTurn",
] as const satisfies readonly (keyof PlayerState)[];

describe("per-turn history ledgers lower (issue #12463)", () => {
    it("a position after one spell was cast lowers instead of refusing, and a colour-cast read agrees on the rebuild (CR 601.2i / 202.2 / 119.3)", () => {
        const { state, botId, oppId } = boltedBoard();
        const me = state.players[0];
        expect(me.spellColorsCastThisTurn).toEqual([["R"]]);
        expect(me.spellTypesCastThisTurn).toEqual({ Instant: 1 });
        expect(state.lifeLostThisTurn?.[oppId]).toBe(3);
        const live = describedMoves(state, botId);

        const lowered = lower(state, botId);
        expect(lowered.spec.turnHistory?.me?.spellColorsCastThisTurn).toEqual([
            ["R"],
        ]);
        expect(lowered.spec.turnHistory?.opp?.lifeLostThisTurn).toBe(3);

        const rebuilt = buildVerdictPosition(lowered.spec);
        const [rMe, rOpp] = rebuilt.players;
        expect(rMe.spellColorsCastThisTurn).toEqual(me.spellColorsCastThisTurn);
        expect(rMe.spellTypesCastThisTurn).toEqual(me.spellTypesCastThisTurn);
        expect(rMe.manaSpentOnSpellsThisTurn).toBe(
            me.manaSpentOnSpellsThisTurn
        );
        expect(rebuilt.lifeLostThisTurn).toEqual({ [rOpp.id]: 3 });
        // "If you've cast a red spell this turn" / "each opponent who lost
        // life this turn", read through the DSL's own context on both boards.
        const liveCtx = readers(state, botId);
        const rebuiltCtx = readers(rebuilt, rMe.id);
        expect(rebuiltCtx.getSpellsCastThisTurn(rMe.id, ["R"])).toBe(
            liveCtx.getSpellsCastThisTurn(botId, ["R"])
        );
        expect(rebuiltCtx.getSpellsCastThisTurn(rMe.id, ["R"])).toBe(1);
        expect(rebuiltCtx.getLifeLostThisTurn(rOpp.id)).toBe(
            liveCtx.getLifeLostThisTurn(oppId)
        );
        expect(describedMoves(rebuilt, rMe.id)).toEqual(live);
    });

    it.each(SEAT_FIELDS)(
        "`%s` survives specFromState → buildStateFromScenario for both seats, candidates unchanged",
        (field) => {
            const { state, botId } = boltedBoard();
            const value: Record<(typeof SEAT_FIELDS)[number], unknown> = {
                spellColorsCastThisTurn: [["U", "B"], []],
                spellTypesCastThisTurn: { Instant: 1, Creature: 2 },
                nontokenCreaturesToGraveyardThisTurn: 2,
                creaturesDiedUnderControlThisTurn: 2,
                creaturesExiledUnderControlThisTurn: 1,
                leftGraveyardThisTurn: 3,
                cardsPutIntoGraveyardThisTurn: 4,
                cardsDiscardedThisTurn: 2,
                equipActivationsThisTurn: 1,
                spellsWarpedThisTurn: 1,
                manaSpentOnSpellsThisTurn: 5,
            };
            for (const player of state.players) {
                (player as Record<string, unknown>)[field] = structuredClone(
                    value[field]
                );
            }
            const live = describedMoves(state, botId);

            const { spec } = specFromState(state, { mySeatId: botId });
            expect(spec.turnHistory?.me?.[field]).toEqual(value[field]);
            expect(spec.turnHistory?.opp?.[field]).toEqual(value[field]);

            const rebuilt = buildStateFromScenario(state, spec);
            for (const player of rebuilt.players) {
                expect(player[field]).toEqual(value[field]);
            }
            expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
                live
            );
        }
    );

    it("`lifeLostThisTurn` survives for both seats (CR 119.3)", () => {
        const { state, botId, oppId } = boltedBoard();
        state.lifeLostThisTurn = { [botId]: 2, [oppId]: 3 };
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.turnHistory?.me?.lifeLostThisTurn).toBe(2);
        expect(spec.turnHistory?.opp?.lifeLostThisTurn).toBe(3);
        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.lifeLostThisTurn).toEqual(state.lifeLostThisTurn);
    });

    it("`speedTriggeredOnTurn` survives: the once-each-turn speed trigger stays spent on the rebuild (CR 702.179d)", () => {
        const { state, botId, oppId } = boltedBoard();
        state.players[0].speed = 1;
        expect(speedTriggerController(state, oppId)).toBe(botId);
        state.speedTriggeredOnTurn = state.turn;
        expect(speedTriggerController(state, oppId)).toBeUndefined();

        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.turnHistory?.speedTriggeredOnTurn).toBe(state.turn);
        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.speedTriggeredOnTurn).toBe(state.turn);
        expect(
            speedTriggerController(rebuilt, rebuilt.players[1].id)
        ).toBeUndefined();
    });

    it("a past turn's speed stamp is not lowered: it reads as none, on both boards (CR 702.179d)", () => {
        const { state, botId, oppId } = boltedBoard();
        state.players[0].speed = 1;
        state.speedTriggeredOnTurn = state.turn - 2;
        expect(speedTriggerController(state, oppId)).toBe(botId);
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.turnHistory?.speedTriggeredOnTurn).toBeUndefined();
        const rebuilt = buildStateFromScenario(state, spec);
        expect(speedTriggerController(rebuilt, rebuilt.players[1].id)).toBe(
            rebuilt.players[0].id
        );
    });

    it("`hasDrawnFromEmpty` survives: the rebuilt seat still loses at its next SBA check (CR 704.5b)", () => {
        const { state, botId } = boltedBoard();
        state.players[1].hasDrawnFromEmpty = true;
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.turnHistory?.opp?.hasDrawnFromEmpty).toBe(true);
        expect(spec.turnHistory?.me?.hasDrawnFromEmpty).toBeUndefined();
        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.players[1].hasDrawnFromEmpty).toBe(true);
        expect(rebuilt.players[0].hasDrawnFromEmpty).toBeUndefined();
    });

    it("`controlChangedThisTurn` survives as the card's flag: the rebuilt Sharpshooter still has not been controlled since the turn began (CR 302.6 / 400.7)", () => {
        const { state, botId } = boltedBoard();
        const shooter = sharpshooter(state);
        recordControlChangeThisTurn(state, shooter.id);
        expect(hasControlledSinceTurnStart(state, shooter)).toBe(false);
        const live = describedMoves(state, botId);

        const lowered = lower(state, botId);
        const entry = lowered.spec.cards.find(
            (c) => c.name === "Goblin Sharpshooter"
        );
        expect(entry?.controlChangedThisTurn).toBe(true);

        const rebuilt = buildVerdictPosition(lowered.spec);
        const rebuiltShooter = sharpshooter(rebuilt);
        expect(rebuilt.controlChangedThisTurn).toEqual([rebuiltShooter.id]);
        expect(hasControlledSinceTurnStart(rebuilt, rebuiltShooter)).toBe(
            false
        );
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(live);
    });

    it("a spec without the block clears the loaded game's ledgers", () => {
        const { state, botId, oppId } = boltedBoard();
        const quiet = buildStateFromScenario(state, {
            ...specFromState(state, { mySeatId: botId }).spec,
            turnHistory: undefined,
        });
        const me = quiet.players[0];
        expect(me.manaSpentOnSpellsThisTurn).toBeUndefined();
        expect(quiet.lifeLostThisTurn).toBeUndefined();
        expect(quiet.lifeLostThisTurn?.[oppId]).toBeUndefined();

        state.speedTriggeredOnTurn = state.turn;
        state.players[0].equipActivationsThisTurn = 1;
        recordControlChangeThisTurn(state, sharpshooter(state).id);
        const { spec } = specFromState(state, { mySeatId: botId });
        const rebuilt = buildStateFromScenario(state, {
            ...spec,
            turnHistory: undefined,
            cards: spec.cards.map((c) => {
                const copy = { ...c };
                delete copy.controlChangedThisTurn;
                return copy;
            }),
        });
        expect(rebuilt.speedTriggeredOnTurn).toBeUndefined();
        expect(rebuilt.players[0].equipActivationsThisTurn).toBeUndefined();
        expect(rebuilt.controlChangedThisTurn).toBeUndefined();
    });

    it("no field of the family is reported as uncaptured", () => {
        const { state, botId, oppId } = boltedBoard();
        state.speedTriggeredOnTurn = state.turn;
        state.lifeLostThisTurn = { [oppId]: 3 };
        for (const field of SEAT_FIELDS) {
            (state.players[0] as Record<string, unknown>)[field] =
                field === "spellColorsCastThisTurn"
                    ? [["R"]]
                    : field === "spellTypesCastThisTurn"
                      ? { Instant: 1 }
                      : 1;
        }
        recordControlChangeThisTurn(state, sharpshooter(state).id);
        state.players[0].hasDrawnFromEmpty = true;
        const { notCaptured } = specFromState(state, { mySeatId: botId });
        const fields = notCaptured.map((entry) => entry.field);
        for (const field of [
            ...SEAT_FIELDS,
            "lifeLostThisTurn",
            "speedTriggeredOnTurn",
            "controlChangedThisTurn",
            "hasDrawnFromEmpty",
        ]) {
            expect(fields).not.toContain(field);
        }
    });
});
