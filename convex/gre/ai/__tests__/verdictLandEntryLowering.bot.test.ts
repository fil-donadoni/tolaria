// CR 305.1 / 614.12a (issue #15033) — a Bot decision answering a land's own
// entry choice lowers: a land PLAYED with an empty stack that owes an "as it
// enters" choice (Cavern of Souls, Multiversal Passage) or a CR 614.12 pay
// choice (Steam Vents), and a land PUT onto the battlefield by an effect whose
// pay choice is still owed. Playing a land uses no stack, so the choice has no
// stack object behind it: the spec declares the entry in progress
// (`spec.landEntry`) and the rebuild replays it through the engine.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { canonicalMoveKey } from "../../canonicalMoveKey";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";
import { applyPlayLandFromAnyZone } from "../../playLand";
import { putHandCardOntoBattlefield } from "../../state";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import type { GameState } from "../../state";
import type { Move } from "../../moves";

function boardWith(hand: string[]): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "land entry lowering fixture",
        spec: {
            cards: [
                ...hand.map((name) => ({
                    name,
                    owner: "me" as const,
                    zone: "hand" as const,
                })),
                { name: "Grizzly Bears", owner: "me" },
                { name: "Hill Giant", owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 2,
            landCount: 1,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id };
}

function playMoveOf(
    state: GameState,
    botId: string,
    name: string
): Extract<Move, { kind: "play-land" }> {
    const move = candidateMoves(state, botId).find(
        (m) => m.kind === "play-land" && describeMove(m, state).includes(name)
    );
    if (!move || move.kind !== "play-land") {
        throw new Error(`no play of ${name}`);
    }
    return move;
}

/** Plays `name` from the bot's hand through the engine's play-land
 *  chokepoint, leaving its entry choice open (the search's own move path
 *  answers a pay choice by itself). */
function play(state: GameState, botId: string, name: string): GameState {
    const next = structuredClone(state);
    const move = playMoveOf(next, botId, name);
    applyPlayLandFromAnyZone(
        next,
        next.players[0],
        move.cardInstanceId,
        move.face
    );
    return next;
}

function keys(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((m) => canonicalMoveKey(m, state, playerId))
        .sort();
}

/** Lowers the decision whose Bot pick is `pick`, and checks the rebuild asks
 *  the same seat the same choice, candidate for candidate. */
function roundTrip(state: GameState, botId: string, pick?: Move) {
    const live = candidateMoves(state, botId);
    expect(live.length).toBeGreaterThan(1);
    const chosen = pick ?? live[0];
    const outcome = lowerDecision(state, botId, describeMove(chosen, state));
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    const rebuilt = buildVerdictPosition(outcome.lowered.spec);
    const rebuiltBot = rebuilt.players[0].id;
    const head = rebuilt.pendingChoices?.[0];
    const liveHead = state.pendingChoices![0];
    expect(head?.playerId).toBe(rebuiltBot);
    expect(head?.kind).toBe(liveHead.kind);
    expect(head?.asEntersKind).toBe(liveHead.asEntersKind);
    expect(keys(rebuilt, rebuiltBot)).toEqual(keys(state, botId));
    return { lowered: outcome.lowered, rebuilt };
}

describe("a land's own entry choice lowers (CR 305.1 / 614.12a / 614.12)", () => {
    it("a played Cavern of Souls' creature type", () => {
        const { state: board, botId } = boardWith(["Cavern of Souls"]);
        const state = play(board, botId, "Cavern of Souls");
        expect(state.stack).toHaveLength(0);
        expect(state.stagedEntries).toHaveLength(1);
        expect(state.pendingChoices?.[0]?.asEntersKind).toBe("subtypes");
        const { lowered } = roundTrip(state, botId);
        expect(lowered.spec.landEntry).toMatchObject({
            land: { zone: "hand", name: "Cavern of Souls", seat: "me" },
            player: "me",
            awaiting: "as-enters",
        });
    });

    it("the as-enters type choice names each option, and a later pick is recorded as itself", () => {
        const { state: board, botId } = boardWith(["Cavern of Souls"]);
        const state = play(board, botId, "Cavern of Souls");
        const live = candidateMoves(state, botId);
        const described = live.map((m) => describeMove(m, state));
        expect(new Set(described).size).toBe(described.length);
        const pick = live[live.length - 1];
        const { lowered } = roundTrip(state, botId, pick);
        expect(lowered.botPickIndex).toBe(
            lowered.candidates.findIndex(
                (c) => c.description === describeMove(pick, state)
            )
        );
        expect(lowered.botPickIndex).toBeGreaterThan(0);
    });

    it("a played Steam Vents' pay-or-enter-tapped choice", () => {
        const { state: board, botId } = boardWith(["Steam Vents"]);
        const state = play(board, botId, "Steam Vents");
        expect(state.pendingChoices?.[0]?.kind).toBe("land-entry-tapped");
        const { lowered, rebuilt } = roundTrip(state, botId);
        expect(lowered.spec.landEntry).toMatchObject({
            land: { zone: "hand", name: "Steam Vents" },
            awaiting: "entry-payment",
        });
        expect(rebuilt.pendingChoices?.[0]?.landSourceZone).toBe("hand");
    });

    it("a Steam Vents put onto the battlefield by an effect, its payment still owed", () => {
        const { state, botId } = boardWith(["Steam Vents"]);
        const vents = playMoveOf(state, botId, "Steam Vents");
        expect(
            putHandCardOntoBattlefield(state, botId, vents.cardInstanceId)
        ).toBe(false);
        state.priorityPlayerId = botId;
        expect(state.pendingChoices?.[0]?.landSourceZone).toBe("battlefield");
        const { lowered, rebuilt } = roundTrip(state, botId);
        expect(lowered.spec.landEntry).toMatchObject({
            land: { zone: "battlefield", name: "Steam Vents" },
            awaiting: "entry-payment",
        });
        expect(rebuilt.pendingChoices?.[0]?.landSourceZone).toBe("battlefield");
    });

    it("a played Multiversal Passage, at both of its choices; the chosen type survives the rebuild", () => {
        const { state: board, botId } = boardWith(["Multiversal Passage"]);
        const first = play(board, botId, "Multiversal Passage");
        expect(first.pendingChoices?.[0]?.asEntersKind).toBe("subtypes");
        roundTrip(first, botId);

        const head = first.pendingChoices![0];
        const second = structuredClone(first);
        applyPendingChoiceSubmit(second, {
            playerId: botId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["Island"],
        });
        expect(second.pendingChoices?.[0]?.kind).toBe("land-entry-tapped");
        expect(
            second.pendingChoices?.[0]?.landEntryAnswers?.chosenSubtypes
        ).toEqual(["Island"]);
        const { rebuilt } = roundTrip(second, botId);
        expect(
            rebuilt.pendingChoices?.[0]?.landEntryAnswers?.chosenSubtypes
        ).toEqual(["Island"]);
    });

    it("a declared land entry whose replay raises no choice throws", () => {
        const { state: board, botId } = boardWith(["Steam Vents", "Forest"]);
        const state = play(board, botId, "Steam Vents");
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.landEntry).toBeDefined();
        const forest = {
            ...spec.landEntry!,
            land: { ...spec.landEntry!.land, name: "Forest" },
        };
        expect(() =>
            buildStateFromScenario(board, { ...spec, landEntry: forest })
        ).toThrow(/land entry/);
    });

    it("a parked entry that is not a played land's still refuses, naming the shape", () => {
        const { state: board, botId } = boardWith(["Cavern of Souls"]);
        const state = play(board, botId, "Cavern of Souls");
        state.stagedEntries![0].origin = "effect";
        const outcome = lowerDecision(
            state,
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.error).toMatch(/effect entry's as-enters choice/);
        expect(
            outcome.dropped.some((note) => note.startsWith("stagedEntries:"))
        ).toBe(true);
    });

    it("a land played from the top of the library still refuses, naming the shape", () => {
        const { state: board, botId } = boardWith(["Steam Vents"]);
        const state = play(board, botId, "Steam Vents");
        state.pendingChoices![0].landSourceZone = "library-top";
        const outcome = lowerDecision(
            state,
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.error).toMatch(/top of the library/);
    });
});
