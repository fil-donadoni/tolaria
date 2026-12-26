// Issue #12464 — a Bot decision on a board holding a permanent that remembers
// HOW it was cast lowers with that memory instead of refusing
// `state-not-captured`. CR 400.7d: an ability of a permanent can reference the
// spell that became it — cast when a sorcery couldn't have been (CR 307.1), the
// X it was cast with (CR 107.3m), the alternative cost paid — and an entry can
// still owe something: an Echo upkeep (CR 702.30a), a Madness cast trigger
// (CR 702.35a), an as-enters answer (CR 614.1c), an entry grant rider
// (CR 400.7a), an exile-cast route (CR 601.2b).
//
// The live position is a blade-built combat step whose Wan Shi Tong,
// Librarian was cast for X = 2 through the real engine and resolved, its enter
// trigger ("put X +1/+1 counters on him, then draw half X cards") waiting on
// the stack: the cast stamps are in exactly the shape the cast commit leaves
// them, and the trigger reads X off its source as it resolves.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../state";
import {
    SCENARIO_CAST_ROUTE_KEYS,
    normalizeScenarioSpec,
    type ScenarioCastRoute,
    type ScenarioCastRouteKey,
} from "../../../debugScenarioSpec";

const WAN = "Wan Shi Tong, Librarian";

/** Wan Shi Tong cast for X = 2 at the beginning of combat — not a main phase,
 *  so not when a sorcery could have been cast (CR 307.1) — and resolved: its
 *  enter trigger is on the stack, `me` holds priority with a Bolt to answer
 *  it. */
function wanBoard(): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "cast-route lowering fixture",
        spec: {
            cards: [
                { name: "Island", owner: "me" },
                { name: "Island", owner: "me" },
                { name: "Island", owner: "me" },
                { name: "Island", owner: "me" },
                { name: WAN, owner: "me", zone: "hand" },
                // A second candidate beside the pass, so the decision is one.
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Hill Giant", owner: "opp" },
            ],
            phase: "BEGINNING_OF_COMBAT",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [
            { kind: "cast", card: WAN, by: "me", x: 2 },
            { kind: "pass", seat: "opp" },
        ],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id };
}

function wan(state: GameState): CardInstanceState {
    const found = state.players[0].battlefield.find(
        (c) => cardNameOf(c) === WAN
    );
    if (!found) throw new Error("no Wan Shi Tong on the battlefield");
    return found;
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

/** One value per field, in the engine's own shape. */
const SAMPLE: Required<ScenarioCastRoute> = {
    castOffSorceryTiming: true,
    chosenXOnCast: 3,
    overloaded: true,
    dashed: true,
    impended: true,
    escaped: true,
    echoPending: true,
    madnessTriggerPending: true,
    castDeclinedExileRoute: true,
    castUnderGraveyardPermission: true,
    acceptedEntryCounters: { "+1/+1": 2 },
    declinedEntryKeywords: ["haste"],
    entryGrantRiders: [{ sourceCardId: "serra-paragon", abilityId: "grant" }],
    entryCounterRiders: ["finality"],
};

describe("how a permanent was cast lowers (issue #12464)", () => {
    it("a permanent cast off sorcery timing for X lowers instead of refusing, and its X-reading enter trigger resolves the same on the rebuild (CR 307.1 / 107.3m / 400.7d)", () => {
        const { state, botId } = wanBoard();
        const live = wan(state);
        expect(live.castOffSorceryTiming).toBe(true);
        expect(live.chosenXOnCast).toBe(2);
        expect(state.stack).toHaveLength(1);
        const liveMoves = describedMoves(state, botId);

        const outcome = lowerDecision(
            withoutUncapturedState(structuredClone(state)),
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        const entry = outcome.lowered.spec.cards.find((c) => c.name === WAN);
        expect(entry?.castRoute).toEqual({
            castOffSorceryTiming: true,
            chosenXOnCast: 2,
        });

        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const rebuiltWan = wan(rebuilt);
        expect(rebuiltWan.castOffSorceryTiming).toBe(true);
        expect(rebuiltWan.chosenXOnCast).toBe(2);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        // "Put X +1/+1 counters on him. Then draw half X cards": the trigger
        // reads X off its source, on both boards alike.
        const liveHand = state.players[0].hand.length;
        const rebuiltHand = rebuilt.players[0].hand.length;
        resolveTopOfStack(state);
        resolveTopOfStack(rebuilt);
        expect(wan(state).counters?.["+1/+1"]).toBe(2);
        expect(wan(rebuilt).counters?.["+1/+1"]).toBe(2);
        expect(state.players[0].hand.length - liveHand).toBe(1);
        expect(rebuilt.players[0].hand.length - rebuiltHand).toBe(1);
    });

    it.each(SCENARIO_CAST_ROUTE_KEYS)(
        "`%s` survives specFromState → buildStateFromScenario, candidates unchanged",
        (field: ScenarioCastRouteKey) => {
            const { state, botId } = wanBoard();
            (wan(state) as Record<string, unknown>)[field] = structuredClone(
                SAMPLE[field]
            );
            const live = describedMoves(state, botId);

            const { spec, notCaptured } = specFromState(state, {
                mySeatId: botId,
            });
            expect(notCaptured.map((n) => n.field)).not.toContain(field);
            const entry = spec.cards.find((c) => c.name === WAN);
            expect(entry?.castRoute?.[field]).toEqual(SAMPLE[field]);

            const rebuilt = buildStateFromScenario(state, spec);
            expect(wan(rebuilt)[field]).toEqual(SAMPLE[field]);
            expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
                live
            );
        }
    );

    it("an exiled card's pending madness trigger survives off the battlefield (CR 702.35a)", () => {
        const { state, botId } = wanBoard();
        // The card itself stands in for a discarded madness card: off the
        // battlefield, with none of its cast stamps (CR 400.7).
        const me = state.players[0];
        const exiled = wan(state);
        me.battlefield.splice(me.battlefield.indexOf(exiled), 1);
        state.stack = [];
        for (const key of SCENARIO_CAST_ROUTE_KEYS) delete exiled[key];
        exiled.madnessExiled = true;
        exiled.madnessTriggerPending = true;
        state.players[0].exile.push(exiled);
        const name = cardNameOf(exiled);

        const { spec } = specFromState(state, { mySeatId: botId });
        const entry = spec.cards.find(
            (c) => c.name === name && c.zone === "exile"
        );
        expect(entry?.castRoute).toEqual({ madnessTriggerPending: true });

        const rebuilt = buildStateFromScenario(state, spec);
        const rebuiltExiled = rebuilt.players[0].exile.find(
            (c) => cardNameOf(c) === name
        );
        expect(rebuiltExiled?.madnessTriggerPending).toBe(true);
        expect(rebuiltExiled?.madnessExiled).toBe(true);
    });

    it("a token keeps its facts through the token placement path (CR 702.30a)", () => {
        const { state, botId } = wanBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        spec.cards.push({
            name: "Wasp",
            owner: "me",
            token: true,
            castRoute: { echoPending: true },
        });
        const rebuilt = buildStateFromScenario(state, spec);
        const wasp = rebuilt.players[0].battlefield.find((c) => c.isToken);
        expect(wasp?.echoPending).toBe(true);
        const again = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        }).spec;
        expect(again.cards.find((c) => c.token)?.castRoute).toEqual({
            echoPending: true,
        });
    });

    it("a card that carries none of the facts lowers no block, and a spec without one rebuilds none", () => {
        const { state, botId } = wanBoard();
        const card = wan(state);
        for (const key of SCENARIO_CAST_ROUTE_KEYS) delete card[key];
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.cards.some((c) => c.castRoute !== undefined)).toBe(false);
        const rebuilt = buildStateFromScenario(state, spec);
        for (const key of SCENARIO_CAST_ROUTE_KEYS) {
            expect(wan(rebuilt)[key]).toBeUndefined();
        }
    });

    it("a stored row keeps every well-formed field and drops a malformed one (ADR 0044 tolerant load)", () => {
        const stored = {
            cards: [
                { name: WAN, owner: "me", castRoute: SAMPLE },
                {
                    name: "Hill Giant",
                    owner: "opp",
                    castRoute: {
                        dashed: "yes",
                        chosenXOnCast: 0,
                        entryGrantRiders: [{ sourceCardId: 7 }],
                    },
                },
                { name: "Island", owner: "me", castRoute: { escaped: 1 } },
            ],
        };
        const [kept, partial, emptied] = normalizeScenarioSpec(stored).cards;
        expect(kept.castRoute).toEqual(SAMPLE);
        // X = 0 is a value; a non-boolean flag and a rider without its pair
        // are not.
        expect(partial.castRoute).toEqual({ chosenXOnCast: 0 });
        expect(emptied.castRoute).toBeUndefined();
    });
});
