// CR 608.2 (issue #5525) — a Bot decision answering a Pending Choice
// raised DURING a resolution lowers into a scenario spec whose rebuild resumes
// the same resolution and re-raises the same choice, so the quiz can judge it.
//
// The live positions are reached through the real engine: a blade-built board,
// the opponent's cast through the setup vocabulary, `resolve-top` through
// `resolveTopOfStack`, an earlier answer through `applyPendingChoiceSubmit`.
// The round trip is proven by what `lowerDecision` already checks — the stack
// fingerprint, the rebuilt deciding seat, the candidate list move for move.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import {
    stackFingerprint,
    stackRebuildMismatch,
    type SeatOf,
} from "../verdicts/stackFingerprint";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { buildBladeBaseState } from "../blade/baseState";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";
import { describeMove } from "../../describeMove";
import { getCardByName } from "../../../cards";
import { withTemporaryDefinition } from "../../../cards/registry";
import { mindRot } from "../../../cards/sets/por/black.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";
import type { GameState, StackItem } from "../../state";
import type { CardDefinition } from "../../../cards/types";
import type { BladeSetupStep } from "../blade/types";
import type { ScenarioSpec } from "../../../debugScenarioSpec";

/** Mind Rot's shell with a TWO-step edict body: the target player sacrifices
 *  a creature, then another. Two sequential `choice` Ops is exactly the shape
 *  that puts an answered pick (instance ids) into `collectedChoices` while a
 *  second choice is outstanding — the remap this slice owes a proof for. */
function twoStepEdict(): CardDefinition {
    const printed = mindRot();
    return {
        ...printed,
        oracleText:
            "Target player sacrifices a creature, then sacrifices another creature.",
        effects: [
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { target: 0 },
                zone: "battlefield",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Choose a creature to sacrifice.",
                bind: "$first",
            },
            { op: "sacrifice", permanents: { ref: "$first" } },
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { target: 0 },
                zone: "battlefield",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Choose another creature to sacrifice.",
                bind: "$second",
            },
            { op: "sacrifice", permanents: { ref: "$second" } },
        ],
    };
}

/** The Bot's board under the opponent's edict: three creatures with three
 *  different names, so every sacrifice is its own candidate (two same-named
 *  creatures collapse into one, issue #3593). */
const BOARD: ScenarioSpec = {
    cards: [
        { name: "Mind Rot", owner: "opp", zone: "hand" },
        { name: "Swamp", owner: "opp", count: 3 },
        { name: "Grizzly Bears", owner: "me" },
        { name: "Hill Giant", owner: "me" },
        { name: "Prodigal Sorcerer", owner: "me" },
        { name: "Lightning Bolt", owner: "me", zone: "hand" },
    ],
    phase: "PRECOMBAT_MAIN",
    turn: 5,
    activePlayer: "opp",
    landCount: 0,
    libraryCount: 20,
};

function engineBuilt(spec: ScenarioSpec, setup: BladeSetupStep[]): GameState {
    return buildBladeState({
        label: "resolution checkpoint fixture",
        spec,
        setup,
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
}

function seatsOf(state: GameState, botId: string): SeatOf {
    return (playerId) =>
        playerId === botId
            ? "me"
            : state.players.some((p) => p.id === playerId)
              ? "opp"
              : null;
}

function lower(state: GameState, botId: string) {
    withoutUncapturedState(state);
    const [first] = candidateMoves(state, botId);
    return lowerDecision(state, botId, describeMove(first, state));
}

/** The opponent's edict resolving against the Bot: the FIRST sacrifice is
 *  pending, the Bot owes it, nothing has been answered yet. */
function firstChoicePending(): { state: GameState; botId: string } {
    const state = engineBuilt(BOARD, [
        { kind: "cast", card: "Mind Rot", by: "opp", target: "me" },
        { kind: "resolve-top" },
    ]);
    return { state, botId: state.players[0].id };
}

/** The same resolution one answer later: the Bears are sacrificed, the SECOND
 *  sacrifice is pending, and the Bears' instance id sits in the stack item's
 *  `collectedChoices` under `$first`. */
function secondChoicePending(): {
    state: GameState;
    botId: string;
    firstPickId: string;
} {
    const { state, botId } = firstChoicePending();
    const head = state.pendingChoices![0];
    const bears = state.players[0].battlefield.find(
        (c) =>
            (c.card as { id?: string }).id === getCardByName("Grizzly Bears").id
    )!;
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: [bears.id],
    });
    return { state, botId, firstPickId: bears.id };
}

function top(state: GameState): StackItem {
    return state.stack[state.stack.length - 1];
}

describe("a decision answering a Pending Choice mid-resolution lowers and rebuilds (issue #5525)", () => {
    it("lowers the first sacrifice pick: the rebuild resumes the edict and offers the same three candidates", () => {
        withTemporaryDefinition(twoStepEdict(), () => {
            const { state, botId } = firstChoicePending();
            expect(state.pendingChoices?.[0].kind).toBe("sacrifice-permanents");
            expect(state.pendingChoices?.[0].playerId).toBe(botId);
            expect(top(state).resolutionStep).toBeDefined();
            expect(candidateMoves(state, botId)).toHaveLength(3);

            const outcome = lower(state, botId);
            if (!outcome.ok) {
                throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
            }
            const entry = outcome.lowered.spec.stack?.[0];
            expect(entry?.resolution?.step).toBe(top(state).resolutionStep);
            expect(outcome.lowered.candidates).toHaveLength(3);

            const rebuilt = buildVerdictPosition(outcome.lowered.spec);
            const rebuiltBot = rebuilt.players[0].id;
            expect(rebuilt.pendingChoices?.[0].kind).toBe(
                "sacrifice-permanents"
            );
            expect(rebuilt.pendingChoices?.[0].playerId).toBe(rebuiltBot);
            expect(rebuilt.priorityPlayerId).toBe(rebuiltBot);
            expect(
                stackRebuildMismatch(
                    state,
                    seatsOf(state, botId),
                    rebuilt,
                    seatsOf(rebuilt, rebuiltBot)
                )
            ).toBeNull();
        });
    });

    it("fingerprints the checkpoint, so a rebuild that lost it is a stack mismatch", () => {
        withTemporaryDefinition(twoStepEdict(), () => {
            const { state, botId } = firstChoicePending();
            const [print] = stackFingerprint(state, seatsOf(state, botId));
            expect(print).toContain(` step=${top(state).resolutionStep}`);

            const { spec } = specFromState(state, { mySeatId: botId });
            const announced: ScenarioSpec = {
                ...spec,
                stack: spec.stack!.map((entry) => {
                    const announcedEntry = { ...entry };
                    delete announcedEntry.resolution;
                    return announcedEntry;
                }),
            };
            const rebuilt = buildStateFromScenario(
                buildBladeBaseState(),
                announced
            );
            expect(
                stackRebuildMismatch(
                    state,
                    seatsOf(state, botId),
                    rebuilt,
                    seatsOf(rebuilt, rebuilt.players[0].id)
                )
            ).toContain("step=");
        });
    });

    it("remaps an answered pick: the sacrificed creature's id is lowered as a graveyard reference and rebuilt to the rebuilt card", () => {
        withTemporaryDefinition(twoStepEdict(), () => {
            const { state, botId, firstPickId } = secondChoicePending();
            expect(candidateMoves(state, botId)).toHaveLength(2);
            const liveKey = Object.keys(top(state).collectedChoices ?? {}).find(
                (key) => key.endsWith(":$first")
            )!;
            expect(top(state).collectedChoices?.[liveKey]).toEqual([
                firstPickId,
            ]);

            const outcome = lower(state, botId);
            if (!outcome.ok) {
                throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
            }
            const collected =
                outcome.lowered.spec.stack?.[0].resolution?.collected;
            expect(collected?.[liveKey]).toEqual([
                {
                    kind: "object",
                    ref: {
                        zone: "graveyard",
                        name: "Grizzly Bears",
                        seat: "me",
                    },
                },
            ]);

            const rebuilt = buildVerdictPosition(outcome.lowered.spec);
            const rebuiltBears = rebuilt.players[0].graveyard.find(
                (c) =>
                    (c.card as { id?: string }).id ===
                    getCardByName("Grizzly Bears").id
            )!;
            const rebuiltAnswer = top(rebuilt).collectedChoices?.[liveKey];
            expect(rebuiltAnswer).toEqual([rebuiltBears.id]);
            // A reassigned id, never the live one copied across.
            expect(rebuiltBears.id).not.toBe(firstPickId);
            expect(outcome.lowered.candidates).toHaveLength(2);
        });
    });

    it("refuses BY FIELD a choice with no checkpoint behind it, and a collected answer whose binding has no declared family", () => {
        withTemporaryDefinition(twoStepEdict(), () => {
            const unchecked = firstChoicePending();
            delete top(unchecked.state).resolutionStep;
            const noCheckpoint = lower(unchecked.state, unchecked.botId);
            expect(noCheckpoint.ok).toBe(false);
            if (noCheckpoint.ok) return;
            expect(noCheckpoint.kind).toBe("stack-not-lowerable");
            expect(noCheckpoint.error).toContain("pendingChoices");

            const unknown = secondChoicePending();
            top(unknown.state).collectedChoices = {
                ...top(unknown.state).collectedChoices,
                "0:$nobodyDeclaredMe": ["7"],
            };
            const unknownFamily = lower(unknown.state, unknown.botId);
            expect(unknownFamily.ok).toBe(false);
            if (unknownFamily.ok) return;
            expect(unknownFamily.kind).toBe("stack-not-lowerable");
            expect(unknownFamily.error).toContain(
                "collectedChoices:0:$nobodyDeclaredMe"
            );
        });
    });

    it("the builder refuses a checkpoint that resolves through instead of re-suspending", () => {
        withTemporaryDefinition(twoStepEdict(), () => {
            const { state, botId } = firstChoicePending();
            const { spec } = specFromState(state, { mySeatId: botId });
            const pastTheEnd: ScenarioSpec = {
                ...spec,
                stack: spec.stack!.map((entry) => ({
                    ...entry,
                    resolution: { step: 99 },
                })),
            };
            expect(() =>
                buildStateFromScenario(buildBladeBaseState(), pastTheEnd)
            ).toThrow(/did not re-suspend/);
        });
    });
});

describe("the residue this slice still refuses, by name (issue #5525)", () => {
    // Palantír of Orthanc's offer to the opponent — the cost-free `may-pay`
    // whose Verdict the quiz was asked for — comes AFTER a scry answered
    // inside the same resolution. The scry's answer is keyed
    // `order-top-<item id>` (an instance id in the KEY) and holds library
    // ids (a zone the spec fills with basics), neither of which this
    // checkpoint vocabulary can carry. It refuses under the collected-answer
    // field rather than silently, which is what this test pins.
    it("names the scry answer that blocks Palantír of Orthanc's may-pay offer", () => {
        const palantir = makeInstance(getCardByName("Palantír of Orthanc").id, {
            id: "palantir1",
            controllerId: "p1",
            ownerId: "p1",
            counters: { influence: 1 },
        });
        const library = (owner: string, count: number) =>
            Array.from({ length: count }, (_, i) =>
                makeInstance(getCardByName("Forest").id, {
                    id: `${owner}-lib-${i}`,
                    controllerId: owner,
                    ownerId: owner,
                    zone: "library",
                })
            );
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [palantir],
                    library: library("p1", 10),
                }),
                makePlayer("p2", { library: library("p2", 10) }),
            ],
        });
        state.phase = "END_STEP";
        state.stack.push({
            ...palantir,
            id: "trig-palantir",
            castById: "p1",
            zone: "stack",
            triggeredAbilityId: "palantir-of-orthanc-end-step",
            triggerSourceId: palantir.id,
            triggerEvent: {
                type: "PHASE_BEGIN",
                phase: "END_STEP",
                activePlayerId: "p1",
            },
            targets: [{ type: "player", id: "p2" }],
        } as StackItem);
        resolveTopOfStack(state);
        const scry = state.pendingChoices![0];
        expect(scry.kind).toBe("order-top");
        applyPendingChoiceSubmit(state, {
            playerId: scry.playerId,
            stackItemId: scry.stackItemId,
            step: scry.step,
            choiceId: scry.choiceId,
            cardInstanceIds: [...(scry.candidateIds ?? [])],
            secondZoneIds: [],
        });
        const offer = state.pendingChoices![0];
        expect(offer.kind).toBe("may-pay");
        expect(offer.playerId).toBe("p2");

        const outcome = lower(state, "p2");
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.error).toContain("collectedChoices:");
        expect(outcome.error).toContain("order-top-");
    });
});

/** A DSL TRIGGER suspended on its own Pending Choice: Devouring Strossus's
 *  upkeep "sacrifice a creature" (`phaseTrigger` with an Effect Script), on
 *  the stack and asking the Bot which creature to sacrifice. Three creatures
 *  with three different names, so every pick is its own candidate. */
const STROSSUS_UPKEEP: ScenarioSpec = {
    cards: [
        { name: "Devouring Strossus", owner: "me" },
        { name: "Grizzly Bears", owner: "me" },
        { name: "Hill Giant", owner: "me" },
        { name: "Swamp", owner: "opp" },
    ],
    phase: "UPKEEP",
    turn: 5,
    activePlayer: "me",
    landCount: 0,
    libraryCount: 20,
};

function triggerChoicePending(): { state: GameState; botId: string } {
    const state = engineBuilt(STROSSUS_UPKEEP, [
        { kind: "phase-trigger" },
        { kind: "resolve-top" },
    ]);
    return { state, botId: state.players[0].id };
}

/** The per-source per-turn tally of every triggered ability on the board,
 *  keyed by ability id alone — ids differ between the live game and the
 *  rebuild, the ability does not. */
function resolutionTallies(state: GameState): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [key, count] of Object.entries(
        state.abilityResolutionCounts ?? {}
    )) {
        out[key.slice(key.indexOf(":") + 1)] = count;
    }
    return out;
}

describe("a TRIGGER suspended on a Pending Choice lowers and rebuilds, counted once (CR 608.2, issue #8731)", () => {
    it("lowers the Strossus sacrifice pick: the rebuild resumes the trigger, offers the same candidates, and tallies the resolution once", () => {
        const { state, botId } = triggerChoicePending();
        const item = top(state);
        expect(item.triggeredAbilityId).toBe("devouring-strossus-trigger");
        expect(item.abilityResolutionRecorded).toBe(true);
        expect(item.resolutionStep).toBeDefined();
        expect(state.pendingChoices?.[0].kind).toBe("sacrifice-permanents");
        expect(state.pendingChoices?.[0].playerId).toBe(botId);
        expect(resolutionTallies(state)).toEqual({
            "devouring-strossus-trigger": 1,
        });

        const outcome = lower(state, botId);
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        const entry = outcome.lowered.spec.stack?.[0];
        expect(entry?.kind).toBe("trigger");
        expect(entry?.resolution?.step).toBe(item.resolutionStep);
        expect(outcome.lowered.candidates).toHaveLength(
            candidateMoves(state, botId).length
        );

        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const rebuiltBot = rebuilt.players[0].id;
        expect(rebuilt.pendingChoices?.[0].kind).toBe("sacrifice-permanents");
        expect(rebuilt.pendingChoices?.[0].playerId).toBe(rebuiltBot);
        expect(top(rebuilt).abilityResolutionRecorded).toBe(true);
        // The tally the card entry carries already counts THIS resolution;
        // the resume must not count it a second time.
        expect(resolutionTallies(rebuilt)).toEqual({
            "devouring-strossus-trigger": 1,
        });
        expect(
            stackRebuildMismatch(
                state,
                seatsOf(state, botId),
                rebuilt,
                seatsOf(rebuilt, rebuiltBot)
            )
        ).toBeNull();
    });

    it("refuses the recorded flag BY FIELD on a trigger the lowering cannot give a checkpoint", () => {
        const { state, botId } = triggerChoicePending();
        // The same trigger, its checkpoint gone: the flag now rides on an
        // item with no resolution to carry it, so nothing would rebuild it.
        delete top(state).resolutionStep;
        delete state.pendingChoices;
        const { stackBlockers } = specFromState(state, { mySeatId: botId });
        expect(stackBlockers.map((b) => b.field)).toContain(
            "abilityResolutionRecorded"
        );
    });
});

/** Subtlety's enter trigger resolving against the Bot's creature spell: the
 *  trigger belongs to the opponent, the top-or-bottom pick to the Bot, the
 *  spell's owner. */
const SUBTLETY_ON_THE_BOTS_SPELL: ScenarioSpec = {
    cards: [
        { name: "Hill Giant", owner: "me", zone: "hand" },
        { name: "Mountain", owner: "me", count: 4 },
        { name: "Subtlety", owner: "opp", zone: "hand" },
        { name: "Island", owner: "opp", count: 4 },
    ],
    phase: "PRECOMBAT_MAIN",
    turn: 5,
    activePlayer: "me",
    landCount: 0,
    libraryCount: 20,
};

describe("Subtlety's top-or-bottom pick lowers as the trigger's checkpoint (CR 608.2)", () => {
    it("rebuilds the same pick for the spell's owner, tallied once", () => {
        const state = engineBuilt(SUBTLETY_ON_THE_BOTS_SPELL, [
            { kind: "cast", card: "Hill Giant" },
            { kind: "cast", card: "Subtlety", by: "opp" },
            { kind: "resolve-top" },
            { kind: "submit-target", target: "Hill Giant" },
            { kind: "resolve-top" },
        ]);
        const botId = state.players[0].id;
        const item = top(state);
        expect(item.triggeredAbilityId).toBe("subtlety-etb");
        expect(state.pendingChoices?.[0].kind).toBe("option-pick");
        expect(state.pendingChoices?.[0].playerId).toBe(botId);
        expect(candidateMoves(state, botId)).toHaveLength(2);
        expect(resolutionTallies(state)).toEqual({ "subtlety-etb": 1 });

        const outcome = lower(state, botId);
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        const stack = outcome.lowered.spec.stack!;
        const entry = stack[stack.length - 1];
        expect(entry?.resolution?.step).toBe(item.resolutionStep);
        expect(outcome.lowered.candidates).toHaveLength(2);

        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const rebuiltBot = rebuilt.players[0].id;
        expect(rebuilt.pendingChoices?.[0].kind).toBe("option-pick");
        expect(rebuilt.pendingChoices?.[0].playerId).toBe(rebuiltBot);
        expect(resolutionTallies(rebuilt)).toEqual({ "subtlety-etb": 1 });
        expect(
            stackRebuildMismatch(
                state,
                seatsOf(state, botId),
                rebuilt,
                seatsOf(rebuilt, rebuiltBot)
            )
        ).toBeNull();
    });
});

/** The Bot's cascade spell, its library stacked so the walk exiles a land and
 *  then `hit` — the card the free-cast offer names (CR 702.85a). */
function cascadeOffer(hit: string): { state: GameState; botId: string } {
    const state = engineBuilt(
        {
            cards: [
                { name: "Violent Outburst", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", count: 2 },
                { name: "Forest", owner: "me" },
                { name: "Forest", owner: "me", zone: "library", position: 1 },
                { name: hit, owner: "me", zone: "library", position: 2 },
                { name: "Grizzly Bears", owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "me",
            landCount: 0,
        },
        [
            { kind: "cast", card: "Violent Outburst", by: "me" },
            { kind: "resolve-top" },
        ]
    );
    return { state, botId: state.players[0].id };
}

function describedCandidates(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId).map((m) => describeMove(m, state));
}

/** Lower `state`, rebuild the spec, and hold the rebuilt position to the
 *  live one: the same Pending Choice for the same seat, the same candidate
 *  list move for move, the same declared stack. */
function expectRoundTrip(state: GameState, botId: string): GameState {
    const outcome = lower(state, botId);
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    const rebuilt = buildVerdictPosition(outcome.lowered.spec);
    const rebuiltBot = rebuilt.players[0].id;
    expect(rebuilt.pendingChoices?.map((c) => c.kind)).toEqual(
        state.pendingChoices?.map((c) => c.kind)
    );
    expect(rebuilt.pendingChoices?.[0].playerId).toBe(rebuiltBot);
    expect(describedCandidates(rebuilt, rebuiltBot)).toEqual(
        describedCandidates(state, botId)
    );
    expect(
        stackRebuildMismatch(
            state,
            seatsOf(state, botId),
            rebuilt,
            seatsOf(rebuilt, rebuiltBot)
        )
    ).toBeNull();
    return rebuilt;
}

/** The definition ids in a seat's exile — instance ids differ between the
 *  live game and the rebuild, the cards do not. */
function exiledCards(state: GameState, seat: number): string[] {
    return state.players[seat].exile
        .map((c) => (c.card as { id?: string }).id ?? "")
        .sort();
}

describe("a cascade stopped on its free-cast offer round-trips through its interpreter-written answers (CR 702.85a, CR 608.2g)", () => {
    it("lowers the offer: the rebuild resumes the walk's checkpoint, keeps the exiled cards, and asks the same cast-or-decline question", () => {
        const { state, botId } = cascadeOffer("Grizzly Bears");
        const offer = state.pendingChoices?.[0];
        expect(offer?.kind).toBe("option-pick");
        expect(offer?.playerId).toBe(botId);
        expect(top(state).triggeredAbilityId).toBe("cascade");
        expect(candidateMoves(state, botId)).toHaveLength(2);

        const rebuilt = expectRoundTrip(state, botId);
        expect(exiledCards(rebuilt, 0)).toEqual(exiledCards(state, 0));
        expect(exiledCards(state, 0)).toEqual(
            [
                getCardByName("Forest").id,
                getCardByName("Grizzly Bears").id,
            ].sort()
        );
        // CR 608.2 — the trigger is partway through resolving: already
        // tallied, so the resume does not count it a second time.
        expect(top(rebuilt).abilityResolutionRecorded).toBe(true);
        expect(top(rebuilt).resolutionStep).toBe(top(state).resolutionStep);
    });

    it("lowers the cast card's target announcement once the offer is accepted (CR 601.2c)", () => {
        const { state, botId } = cascadeOffer("Lightning Bolt");
        const offer = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: offer.playerId,
            stackItemId: offer.stackItemId,
            step: offer.step,
            choiceId: offer.choiceId,
            cardInstanceIds: ["cast"],
        });
        expect(state.pendingChoices?.[0].kind).toBe("choose-damage-target");
        expect(candidateMoves(state, botId).length).toBeGreaterThan(1);

        expectRoundTrip(state, botId);
    });
});

/** The edict with a draw in front of it: the opponent draws a card, then
 *  the target player sacrifices a creature. The draw's progress marker
 *  (`#draw:<pos>:<i>`) sits in `collectedChoices` while the sacrifice is
 *  pending — an interpreter-written key no Op declares. */
function drawThenEdict(): CardDefinition {
    const printed = mindRot();
    return {
        ...printed,
        oracleText: "Draw a card, then target player sacrifices a creature.",
        effects: [
            { op: "draw", player: "controller", count: 1 },
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { target: 0 },
                zone: "battlefield",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Choose a creature to sacrifice.",
                bind: "$first",
            },
            { op: "sacrifice", permanents: { ref: "$first" } },
        ],
    };
}

describe("a draw's progress marker rides the checkpoint (CR 121.1, CR 608.2)", () => {
    it("lowers a sacrifice pick raised after a draw in the same resolution", () => {
        withTemporaryDefinition(drawThenEdict(), () => {
            const { state, botId } = firstChoicePending();
            expect(
                Object.keys(top(state).collectedChoices ?? {}).some((k) =>
                    k.includes(":#draw:")
                )
            ).toBe(true);
            expectRoundTrip(state, botId);
        });
    });
});

/** The edict one answer later, its `$first` answer rewritten to `ids`; the
 *  refusal it lowers to. */
function refusalWithFirstAnswer(ids: (state: GameState) => string[]) {
    const { state, botId } = secondChoicePending();
    const item = top(state);
    const key = Object.keys(item.collectedChoices ?? {}).find((k) =>
        k.endsWith(":$first")
    )!;
    item.collectedChoices = { ...item.collectedChoices, [key]: ids(state) };
    const outcome = lower(state, botId);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) throw new Error("lowered");
    expect(outcome.kind).toBe("stack-not-lowerable");
    expect(outcome.blockers?.map((b) => b.field)).toContain(
        `collectedChoices:${key}`
    );
    return outcome.dropped.join("\n");
}

describe("a collected answer naming what no spec can place refuses, and says whether by design (CR 608.2)", () => {
    it("by design for an object that no longer exists — a sacrificed token's id names nothing once it ceased to exist (CR 111.7)", () => {
        withTemporaryDefinition(twoStepEdict(), () => {
            const notes = refusalWithFirstAnswer(() => ["999999"]);
            expect(notes).toMatch(
                /names an object no spec can place.*by design/
            );
        });
    });

    it("lowers an EMPTY answer whatever its key: it carries no id to place", () => {
        withTemporaryDefinition(twoStepEdict(), () => {
            const { state, botId } = secondChoicePending();
            const item = top(state);
            item.collectedChoices = {
                ...item.collectedChoices,
                "0:#noLayoutForMe:0": [],
            };
            expectRoundTrip(state, botId);
        });
    });

    it("as a gap, not by design, for a card in a library: no object reference reaches one", () => {
        withTemporaryDefinition(twoStepEdict(), () => {
            const notes = refusalWithFirstAnswer((state) => [
                state.players[1].library[0].id,
            ]);
            expect(notes).toContain("names a card in a library");
            expect(notes).not.toContain("by design");
        });
    });
});
