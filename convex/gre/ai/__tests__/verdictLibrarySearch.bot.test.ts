// CR 701.23a (issue #15426) — a Bot decision at an open search of a WHOLE
// library lowers the cards of the searched library, so the rebuild's resumed
// search looks at the same cards and offers the same moves. The searcher looks
// at every card of that library, so naming them gives the deciding seat
// nothing it does not already see.
//
// The live positions are reached through the real engine: a blade-built board
// whose library holds named cards among filler basics, the search raised by
// `resolveTopOfStack`. The round trip is proven by `lowerDecision`'s own
// candidate-list check and by the canonical key multisets of both builds.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { specFromState } from "../../scenarioBuilder";
import { describeMove } from "../../describeMove";
import { canonicalMoveKey } from "../../canonicalMoveKey";
import { PLACEHOLDER_CARD_ID } from "../../constants";
import { tryGetDefinition } from "../../../cards/registry";
import type { GameState } from "../../state";
import type { BladeSetupStep } from "../blade/types";
import type { ScenarioSpec } from "../../../debugScenarioSpec";

function engineBuilt(spec: ScenarioSpec, setup: BladeSetupStep[]): GameState {
    return buildBladeState({
        label: "library search fixture",
        spec,
        setup,
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
}

function canonicalKeys(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((m) => canonicalMoveKey(m, state, playerId))
        .sort();
}

function libraryNames(state: GameState, playerId: string): string[] {
    const player = state.players.find((p) => p.id === playerId)!;
    return player.library
        .map(
            (c) => tryGetDefinition((c.card as { id: string }).id)?.name ?? "?"
        )
        .sort();
}

/** Lower the Bot's first candidate and return the outcome and the rebuild. */
function lowerFirst(state: GameState, botId: string) {
    withoutUncapturedState(state);
    const [first] = candidateMoves(state, botId);
    const outcome = lowerDecision(state, botId, describeMove(first, state));
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    const rebuilt = buildVerdictPosition(outcome.lowered.spec);
    return { outcome, rebuilt, rebuiltBot: rebuilt.players[0].id };
}

/** Misty Rainforest's search resolving over a library holding two different
 *  findable lands among filler basics none of which it can find. */
function fetchSpec(libraryCount: number): ScenarioSpec {
    return {
        cards: [
            { name: "Misty Rainforest", owner: "me" },
            { name: "Forest", owner: "me", zone: "library", position: 3 },
            { name: "Island", owner: "me", zone: "library", position: 7 },
            { name: "Island", owner: "me", zone: "library", position: 9 },
            { name: "Swamp", owner: "opp" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        activePlayer: "me",
        landCount: 0,
        libraryCount,
    };
}

const FETCH_SETUP: BladeSetupStep[] = [
    { kind: "activate", card: "Misty Rainforest" },
    { kind: "resolve-top" },
];

/** Demonic Tutor resolving: an unrestricted search, which a filler basic in
 *  the rebuilt library would widen with a card the seat does not own. */
const TUTOR_SPEC: ScenarioSpec = {
    cards: [
        { name: "Demonic Tutor", owner: "me", zone: "hand" },
        { name: "Swamp", owner: "me" },
        { name: "Swamp", owner: "me" },
        { name: "Lightning Bolt", owner: "me", zone: "library", position: 1 },
        { name: "Grizzly Bears", owner: "me", zone: "library", position: 2 },
        { name: "Island", owner: "me", zone: "library", position: 3 },
        { name: "Swamp", owner: "opp" },
    ],
    phase: "PRECOMBAT_MAIN",
    turn: 5,
    activePlayer: "me",
    landCount: 0,
    libraryCount: 0,
};

const TUTOR_SETUP: BladeSetupStep[] = [
    { kind: "cast", card: "Demonic Tutor", by: "me" },
    { kind: "resolve-top" },
];

describe("a decision at an open whole-library search lowers the searched library (CR 701.23a, issue #15426)", () => {
    it("a fetch land's search over two different findable lands lowers, and the rebuild offers the live moves", () => {
        const state = engineBuilt(fetchSpec(12), FETCH_SETUP);
        const botId = state.players[0].id;
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("search-library");
        expect(head.searchTopCount).toBeUndefined();
        expect(candidateMoves(state, botId).length).toBeGreaterThanOrEqual(2);

        const { rebuilt, rebuiltBot } = lowerFirst(state, botId);
        expect(canonicalKeys(rebuilt, rebuiltBot)).toEqual(
            canonicalKeys(state, botId)
        );
        expect(libraryNames(rebuilt, rebuiltBot)).toEqual(
            libraryNames(state, botId)
        );
    });

    it("an unrestricted tutor's rebuild offers the live moves and no filler basic", () => {
        const state = engineBuilt(TUTOR_SPEC, TUTOR_SETUP);
        const botId = state.players[0].id;
        expect(state.pendingChoices![0].kind).toBe("search-library");

        const { rebuilt, rebuiltBot } = lowerFirst(state, botId);
        expect(canonicalKeys(rebuilt, rebuiltBot)).toEqual(
            canonicalKeys(state, botId)
        );
        expect(libraryNames(rebuilt, rebuiltBot)).toEqual([
            "Grizzly Bears",
            "Island",
            "Lightning Bolt",
        ]);
    });

    it("two live positions that differ only in library order lower to the same spec", () => {
        const state = engineBuilt(fetchSpec(12), FETCH_SETUP);
        const botId = state.players[0].id;
        const reordered = structuredClone(state);
        reordered.players[0].library.reverse();

        const a = specFromState(state, { mySeatId: botId }).spec;
        const b = specFromState(reordered, { mySeatId: botId }).spec;
        expect(a.cards.filter((c) => c.zone === "library")).toHaveLength(
            state.players[0].library.length
        );
        expect(b).toEqual(a);
    });

    it("a searched library with an unnameable card is not lowered, and says so", () => {
        const state = engineBuilt(fetchSpec(12), FETCH_SETUP);
        const botId = state.players[0].id;
        state.players[0].library[5] = {
            ...state.players[0].library[5],
            card: { id: PLACEHOLDER_CARD_ID } as never,
        };
        const { spec, dropped } = specFromState(state, { mySeatId: botId });
        expect(spec.cards.filter((c) => c.zone === "library")).toHaveLength(0);
        expect(spec.namedLibrary).toBeUndefined();
        expect(
            dropped.some((d) => d.startsWith("me's searched library:"))
        ).toBe(true);
    });

    it("with no search open, no library card enters the spec", () => {
        const state = engineBuilt(fetchSpec(12), []);
        const botId = state.players[0].id;
        expect(state.pendingChoices ?? []).toHaveLength(0);
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.cards.filter((c) => c.zone === "library")).toHaveLength(0);
        expect(spec.namedLibrary).toBeUndefined();
    });

    it("a search with one legal answer is still refused as single-candidate", () => {
        const spec: ScenarioSpec = {
            ...TUTOR_SPEC,
            cards: TUTOR_SPEC.cards.filter((c) => c.zone !== "library"),
        };
        const state = engineBuilt(spec, TUTOR_SETUP);
        const botId = state.players[0].id;
        withoutUncapturedState(state);
        const [first] = candidateMoves(state, botId);
        const outcome = lowerDecision(state, botId, describeMove(first, state));
        expect(outcome.ok).toBe(false);
        if (!outcome.ok) expect(outcome.kind).toBe("single-candidate");
    });
});
