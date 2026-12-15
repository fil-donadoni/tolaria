// CR 601.3 / 602.5 / 611.2a / 514.2 — a Bot decision taken while a player is
// under a resolved effect's restriction lowers with that restriction, instead
// of refusing `state-not-captured`: can't cast spells this turn
// (`cannotCastSpellsThisTurn`), can't activate abilities this turn
// (`cannotActivateAbilitiesThisTurn`), spells can't be countered this turn
// (`spellCounterImmunityThisTurn`), protection from everything
// (`playerProtectionFromEverything`), the game-long or turn-long player
// restrictions (`playerRestrictions`), a maximum hand size override
// (`maxHandSizeOverride`) and the Worms of the Earth land lock cache
// (`landPlayLocked`).
//
// The live position is a blade-built main phase; each field is then stamped
// in exactly the shape its writer leaves it, so the field alone decides what
// the rebuild has to reproduce.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { effectiveMaxHandSize } from "../../phases";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { refreshLandPlayLock } from "../../state";
import type { GameState } from "../../state";

/** A main phase where `me` has played a Mountain and holds a Lightning Bolt
 *  beside a Mogg Fanatic: a cast and an activation are both candidates, and
 *  the Bolt can aim at the opponent. */
function restrictionBoard(): {
    state: GameState;
    botId: string;
    oppId: string;
} {
    const state = buildBladeState({
        label: "player-restriction lowering fixture",
        spec: {
            cards: [
                { name: "Mogg Fanatic", owner: "me" },
                { name: "Mountain", owner: "me", zone: "hand" },
                { name: "Forest", owner: "me", zone: "hand" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Hill Giant", owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [{ kind: "play-land", card: "Mountain", by: "me" }],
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

/** A main phase where `me` has not played a land and holds a Forest, with
 *  the opponent's Worms of the Earth on the battlefield or not; the Mogg
 *  Fanatic keeps a decision there once the land play is gone. */
function landLockBoard(worms: boolean): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "land-lock lowering fixture",
        spec: {
            cards: [
                { name: "Mogg Fanatic", owner: "me" },
                { name: "Forest", owner: "me", zone: "hand" },
                { name: "Hill Giant", owner: "opp" },
                ...(worms
                    ? [{ name: "Worms of the Earth", owner: "opp" as const }]
                    : []),
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id };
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

/** Lower the live position and rebuild it: the rebuilt candidate list must
 *  equal the live one. */
function roundTripCandidates(state: GameState, botId: string) {
    const live = describedMoves(state, botId);
    const lowered = lower(state, botId);
    const rebuilt = buildVerdictPosition(lowered.spec);
    expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(live);
    return { live, lowered, rebuilt };
}

const isCast = (move: string) => /Lightning Bolt/.test(move);
const isActivation = (move: string) => /Mogg Fanatic/.test(move);

describe("turn-scoped player restrictions lower (CR 601.3 / 602.5 / 611.2a)", () => {
    it("the fixtures offer a cast, an activation and a land play", () => {
        const { state, botId } = restrictionBoard();
        const live = describedMoves(state, botId);
        expect(live.some(isCast)).toBe(true);
        expect(live.some(isActivation)).toBe(true);
        const open = landLockBoard(false);
        expect(
            describedMoves(open.state, open.botId).some((m) => /Forest/.test(m))
        ).toBe(true);
    });

    it("a can't-cast-spells lock lowers: no cast among the rebuilt candidates (CR 601.3 / 514.2)", () => {
        const { state, botId } = restrictionBoard();
        state.cannotCastSpellsThisTurn = [{ playerId: botId }];
        const { live, lowered, rebuilt } = roundTripCandidates(state, botId);
        expect(live.some(isCast)).toBe(false);
        expect(lowered.spec.cannotCastSpellsThisTurn).toEqual([
            { player: "me" },
        ]);
        expect(rebuilt.cannotCastSpellsThisTurn).toEqual([
            { playerId: rebuilt.players[0].id },
        ]);
    });

    it("a narrowed lock keeps its card types: the Bolt stays castable under a creature-only lock", () => {
        const { state, botId } = restrictionBoard();
        state.cannotCastSpellsThisTurn = [
            { playerId: botId, cardTypes: ["Creature"] },
        ];
        const { live } = roundTripCandidates(state, botId);
        expect(live.some(isCast)).toBe(true);
    });

    // The Bot's enumeration does not read this lock today (the
    // `activateAbility` mutation refuses the move), so the candidate lists
    // match with or without it: the rebuilt field is what discriminates.
    it("a can't-activate lock lowers with its seat (CR 602.5)", () => {
        const { state, botId } = restrictionBoard();
        state.cannotActivateAbilitiesThisTurn = [botId];
        const { lowered, rebuilt } = roundTripCandidates(state, botId);
        expect(lowered.spec.cannotActivateAbilitiesThisTurn).toEqual({
            me: true,
        });
        expect(rebuilt.cannotActivateAbilitiesThisTurn).toEqual([
            rebuilt.players[0].id,
        ]);
    });

    it("protection from everything lowers: the Bolt cannot aim at the protected opponent (CR 702.16b)", () => {
        const { state, botId, oppId } = restrictionBoard();
        const before = describedMoves(state, botId);
        state.playerProtectionFromEverything = [oppId];
        const { live, lowered } = roundTripCandidates(state, botId);
        expect(live.length).toBeLessThan(before.length);
        expect(lowered.spec.playerProtectionFromEverything).toEqual({
            opp: true,
        });
    });

    it("a can't-cast player restriction lowers: no cast among the rebuilt candidates (CR 702.50b)", () => {
        const { state, botId } = restrictionBoard();
        state.playerRestrictions = [
            { playerId: botId, kind: "cantCastSpells" },
        ];
        const { live, lowered } = roundTripCandidates(state, botId);
        expect(live.some(isCast)).toBe(false);
        expect(lowered.spec.playerRestrictions).toEqual([
            { player: "me", kind: "cantCastSpells" },
        ]);
    });

    it("a counter immunity lowers with its seat (CR 611.2c / 101.2)", () => {
        const { state, botId } = restrictionBoard();
        state.spellCounterImmunityThisTurn = [botId];
        const { lowered, rebuilt } = roundTripCandidates(state, botId);
        expect(lowered.spec.spellCounterImmunityThisTurn).toEqual({ me: true });
        expect(rebuilt.spellCounterImmunityThisTurn).toEqual([
            rebuilt.players[0].id,
        ]);
    });

    it("a maximum hand size override lowers with its seat (CR 402.2)", () => {
        const { state, botId } = restrictionBoard();
        state.players[1].maxHandSizeOverride = 5;
        const { lowered, rebuilt } = roundTripCandidates(state, botId);
        expect(lowered.spec.maxHandSizeOverride).toEqual({ opp: 5 });
        expect(effectiveMaxHandSize(rebuilt.players[1], rebuilt)).toBe(5);
    });

    it("the land lock cache is rebuilt from the battlefield (CR 101.2)", () => {
        const { state, botId } = landLockBoard(true);
        refreshLandPlayLock(state);
        expect(state.landPlayLocked).toBe(true);
        const { live, rebuilt } = roundTripCandidates(state, botId);
        expect(live.some((m) => /Forest/.test(m))).toBe(false);
        expect(rebuilt.landPlayLocked).toBe(true);
    });

    it("every field survives specFromState → buildStateFromScenario identical, both seats", () => {
        const { state, botId, oppId } = restrictionBoard();
        state.cannotCastSpellsThisTurn = [
            { playerId: botId, cardTypes: ["Instant", "Sorcery"] },
            { playerId: oppId, excludeCardTypes: ["Creature"] },
        ];
        state.cannotActivateAbilitiesThisTurn = [botId, oppId];
        state.spellCounterImmunityThisTurn = [botId, oppId];
        state.playerProtectionFromEverything = [botId, oppId];
        state.playerRestrictions = [
            { playerId: botId, kind: "cantGainLife" },
            { playerId: oppId, kind: "cantCastSpells", duration: "turn" },
        ];
        state.players[0].maxHandSizeOverride = "unlimited";
        state.players[1].maxHandSizeOverride = 4;
        const live = structuredClone(state);

        const { spec } = specFromState(state, { mySeatId: botId });
        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.cannotCastSpellsThisTurn).toEqual(
            live.cannotCastSpellsThisTurn
        );
        expect(rebuilt.cannotActivateAbilitiesThisTurn).toEqual(
            live.cannotActivateAbilitiesThisTurn
        );
        expect(rebuilt.spellCounterImmunityThisTurn).toEqual(
            live.spellCounterImmunityThisTurn
        );
        expect(rebuilt.playerProtectionFromEverything).toEqual(
            live.playerProtectionFromEverything
        );
        expect(rebuilt.playerRestrictions).toEqual(live.playerRestrictions);
        expect(rebuilt.players[0].maxHandSizeOverride).toBe("unlimited");
        expect(rebuilt.players[1].maxHandSizeOverride).toBe(4);
    });

    it("a spec without the fields clears the loaded game's restrictions", () => {
        const { state, botId, oppId } = restrictionBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.cannotCastSpellsThisTurn).toBeUndefined();
        expect(spec.playerRestrictions).toBeUndefined();
        expect(spec.maxHandSizeOverride).toBeUndefined();

        state.cannotCastSpellsThisTurn = [{ playerId: botId }];
        state.cannotActivateAbilitiesThisTurn = [botId];
        state.spellCounterImmunityThisTurn = [botId];
        state.playerProtectionFromEverything = [oppId];
        state.playerRestrictions = [{ playerId: botId, kind: "cantGainLife" }];
        state.players[0].maxHandSizeOverride = 3;
        state.landPlayLocked = true;
        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.cannotCastSpellsThisTurn).toBeUndefined();
        expect(rebuilt.cannotActivateAbilitiesThisTurn).toBeUndefined();
        expect(rebuilt.spellCounterImmunityThisTurn).toBeUndefined();
        expect(rebuilt.playerProtectionFromEverything).toBeUndefined();
        expect(rebuilt.playerRestrictions).toBeUndefined();
        expect(rebuilt.players[0].maxHandSizeOverride).toBeUndefined();
        expect(rebuilt.landPlayLocked).toBeUndefined();
    });
});
