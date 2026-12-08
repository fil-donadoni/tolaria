// Every consulted decision records the Playbook's proposal (ADR 0187
// Decision 2): in the decision record and in the DecisionTrace, at any
// weight, and nothing when no Playbook was asked.

import { afterEach, describe, expect, it } from "vitest";
import { searchWithTrace } from "../../../search";
import {
    setRootDecisionSink,
    type RootDecisionRecord,
} from "../../decisionTelemetry";
import {
    getSearchVariant,
    setSearchVariant,
    type SearchVariant,
} from "../../searchVariant";
import { moveKey } from "../../../search";
import { matchesMove } from "../../blade/matcher";
import type { BladeScenario, MoveMatcher } from "../../blade/types";
import { ABSENT_PLAYBOOK } from "../consult";
import {
    fullPullPlaybook,
    entryProposing,
    LETHAL_BOLT,
    rootMoves,
    THREE_CREATURES,
} from "./playbook.fixture";

const BEARS: MoveMatcher = { kind: "cast-spell", card: "Grizzly Bears" };
// A proposal the search makes on its own, by a decisive margin: followed
// (issue #12077 — the pull steers exploration and never makes a pick by
// visits alone).
const LETHAL: MoveMatcher = {
    kind: "cast-spell",
    card: "Lightning Bolt",
    target: "opp",
};

afterEach(() => setRootDecisionSink(null));

describe("Playbook decision record and DecisionTrace", () => {
    function consult(
        weight: number,
        scenario: BladeScenario,
        proposed: MoveMatcher
    ) {
        const { state, botId, moves } = rootMoves(scenario);
        const playbook = fullPullPlaybook([entryProposing(scenario, proposed)]);
        const proposedMove = moves.find((m) => matchesMove(state, m, proposed));
        if (!proposedMove) throw new Error("the proposal is no root move");
        const records: RootDecisionRecord[] = [];
        setRootDecisionSink((r) => records.push(r));
        const variant: SearchVariant = {
            name: "w",
            evalWeights: { playbookRootWeight: weight },
        };
        // The variant seam, so the weight is the one the search resolves.
        const previous = getSearchVariant();
        setSearchVariant(variant);
        try {
            const { move, trace } = searchWithTrace(
                state,
                botId,
                { iterations: 300 },
                1,
                undefined,
                undefined,
                undefined,
                playbook
            );
            return {
                proposedKey: moveKey(proposedMove),
                move,
                trace,
                records,
            };
        } finally {
            setSearchVariant(previous);
        }
    }

    it("a followed proposal: proposal, nearest distance, support, followed", () => {
        const { proposedKey, trace, records } = consult(1, LETHAL_BOLT, LETHAL);
        expect(records).toHaveLength(1);
        expect(records[0].playbook).toMatchObject({
            nearestDistance: 0,
            support: 1,
            followed: true,
        });
        expect(records[0].playbook?.proposalKey).toBe(proposedKey);
        expect(trace?.playbook).toMatchObject({
            kind: "in-memory",
            weight: 1,
            nearestDistance: 0,
            followed: true,
        });
        expect(trace?.playbook?.proposal).toContain("Lightning Bolt");
        expect(trace?.playbook?.entries.map((e) => e.source.kind)).toEqual([
            "owner",
        ]);
    }, 120_000);

    it("at weight 0 the proposal is still recorded, and not followed", () => {
        const { trace, records } = consult(0, THREE_CREATURES, BEARS);
        expect(records[0].playbook).toMatchObject({
            support: 1,
            followed: false,
        });
        expect(trace?.playbook).toMatchObject({ weight: 0, followed: false });
    }, 120_000);

    it("no Playbook consulted, no reading", () => {
        const { state, botId } = rootMoves(THREE_CREATURES);
        const records: RootDecisionRecord[] = [];
        setRootDecisionSink((r) => records.push(r));
        const { trace } = searchWithTrace(
            state,
            botId,
            { iterations: 50 },
            1,
            undefined,
            undefined,
            undefined,
            ABSENT_PLAYBOOK
        );
        expect(records[0].playbook).toBeUndefined();
        expect(trace?.playbook).toBeUndefined();
    }, 120_000);
});
