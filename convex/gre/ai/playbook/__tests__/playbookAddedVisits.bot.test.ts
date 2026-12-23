// The added-visits arm of the Playbook's root pull (issue #14269): the visits
// the pull buys run ON TOP of the iteration budget, so the root's other moves
// are searched as much as they are with no Playbook. The real search, fixed
// iterations and seed.

import { describe, expect, it } from "vitest";
import {
    rootIsStarved,
    searchWithTrace,
    STARVED_ROOT_VISITS_PER_CHILD,
    type DecisionTrace,
} from "../../../search";
import {
    getSearchVariant,
    LADDER_VARIANTS,
    setSearchVariant,
    type SearchVariant,
} from "../../searchVariant";
import {
    entryProposing,
    fullPullPlaybook,
    rootMoves,
    STEERING,
    THREE_CREATURES,
} from "./playbook.fixture";

const BUDGET = 100;
const BEARS = { kind: "cast-spell", card: "Grizzly Bears" } as const;

const added = (cap: number, weight = 1): SearchVariant => ({
    name: "added",
    evalWeights: { playbookRootWeight: weight },
    playbookAddedVisitsCap: cap,
});

function traceUnder(
    variant: SearchVariant | null,
    withPlaybook = true
): DecisionTrace {
    const { state, botId } = rootMoves(THREE_CREATURES);
    const previous = getSearchVariant();
    setSearchVariant(variant);
    try {
        const { trace } = searchWithTrace(
            state,
            botId,
            { iterations: BUDGET },
            1,
            undefined,
            undefined,
            undefined,
            withPlaybook
                ? fullPullPlaybook([entryProposing(THREE_CREATURES, BEARS)])
                : undefined
        );
        if (!trace) throw new Error("no real decision on this board");
        return trace;
    } finally {
        setSearchVariant(previous);
    }
}

const visitsOf = (trace: DecisionTrace) =>
    trace.candidates.map((c) => [c.visits, c.meanReward, c.meanMargin]);
const totalVisits = (trace: DecisionTrace) =>
    trace.candidates.reduce((n, c) => n + c.visits, 0);

describe("the pull's visits added to the budget (issue #14269)", () => {
    it("today's arm pays for the bought visits out of the budget", () => {
        const today = traceUnder(STEERING);
        expect(today.stoppedBy).toBe("iterations");
        expect(today.iterationsCompleted).toBe(BUDGET);
        expect(today.playbook?.boughtVisits).toBeGreaterThan(0);
        expect(today.iterationsAdded).toBeUndefined();
    }, 120_000);

    it("the added arm stops when the budget is EARNED, bought visits on top", () => {
        const trace = traceUnder(added(10));
        const bought = trace.playbook!.boughtVisits!;
        expect(trace.stoppedBy).toBe("iterations");
        expect(bought).toBeGreaterThan(0);
        expect(trace.iterationsAdded).toBe(bought);
        expect(trace.iterationsCompleted).toBe(BUDGET + bought);
        expect(totalVisits(trace)).toBe(BUDGET + bought);
    }, 120_000);

    it("the cap bounds the whole search at its multiple of the budget", () => {
        // A pull this large buys nearly every visit: the budget is never earned.
        const trace = traceUnder(added(2, 1000));
        expect(trace.stoppedBy).toBe("iterations");
        expect(trace.iterationsCompleted).toBe(2 * BUDGET);
        expect(trace.playbook!.boughtVisits).toBeGreaterThan(BUDGET);
    }, 120_000);

    it("with nothing to pull, the added arm is the production search", () => {
        const production = traceUnder(null, false);
        const idle = traceUnder(added(2), false);
        expect(visitsOf(idle)).toEqual(visitsOf(production));
        expect(idle.chosen).toBe(production.chosen);
        expect(idle.iterationsAdded).toBeUndefined();
    }, 120_000);

    it("bought visits do not lift a root out of the starved regime", () => {
        const candidates = 60;
        const earned = STARVED_ROOT_VISITS_PER_CHILD * candidates - 20;
        const stats = {
            iterationsRequested: earned,
            elapsedMs: 0,
            stoppedBy: "iterations" as const,
        };
        expect(
            rootIsStarved(candidates, {
                ...stats,
                iterationsCompleted: earned + 40,
                iterationsAdded: 40,
            })
        ).toBe(true);
        expect(
            rootIsStarved(candidates, {
                ...stats,
                iterationsCompleted: earned + 40,
            })
        ).toBe(false);
    });

    it("the registered arm is today's pull with its visits added, twice the budget at most", () => {
        const today = LADDER_VARIANTS["playbook-policy-weight-1"];
        const arm = LADDER_VARIANTS["playbook-policy-weight-1-added-visits"];
        expect(arm.evalWeights).toEqual(today.evalWeights);
        expect(arm.playbookAddedVisitsCap).toBe(2);
        expect(today.playbookAddedVisitsCap).toBeUndefined();
    });
});
