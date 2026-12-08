// The Playbook's proposal steers the search's exploration, never its pick by
// visits alone (ADR 0187 Decision 2, issue #12077): the real search through
// the blade runner, fixed iterations and seeds, in the live PUCT arm and in
// the UCB1 control arm, and `selectRootMove` on a hand-built root.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../blade/registry";
import { runBladeScenario } from "../../blade/runner";
import type { BladeScenario } from "../../blade/types";
import type { SearchVariant } from "../../searchVariant";
import { getSearchVariant, setSearchVariant } from "../../searchVariant";
import {
    moveKey,
    searchWithTrace,
    selectRootMove,
    type Edge,
    type Node,
} from "../../../search";
import type { Move } from "../../../moves";
import { DEFAULT_PLAYBOOK_NEIGHBOURS, inMemoryPlaybook } from "../inMemory";
import {
    bearsKey,
    fullPullCalibration,
    fullPullPlaybook,
    entryProposing,
    rootMoves,
    STEERING,
    THREE_CREATURES,
} from "./playbook.fixture";

const BEARS = { kind: "cast-spell", card: "Grizzly Bears" } as const;

/** THREE_CREATURES with the Bears forbidden: the search's own pick is the
 *  mana dork or, within its tie-break's noise, the Savannah Lions. */
const NEVER_THE_BEARS: BladeScenario = {
    ...THREE_CREATURES,
    expect: { forbidden: [BEARS] },
};

function bearsPlaybook() {
    return fullPullPlaybook([entryProposing(THREE_CREATURES, BEARS)]);
}

/** The Bears' root visits on THREE_CREATURES at seed 1 under `variant`. */
function bearsVisits(variant: SearchVariant): number {
    const { state, botId } = rootMoves(THREE_CREATURES);
    const previous = getSearchVariant();
    setSearchVariant(variant);
    try {
        const { trace } = searchWithTrace(
            state,
            botId,
            { iterations: THREE_CREATURES.budget.iterations },
            1,
            undefined,
            undefined,
            undefined,
            bearsPlaybook()
        );
        const key = bearsKey(state);
        const bears = trace!.candidates.find((c) => moveKey(c.move) === key);
        if (!bears) throw new Error("the Bears were never opened at the root");
        return bears.visits;
    } finally {
        setSearchVariant(previous);
    }
}

describe("Playbook root preference: the pull steers exploration (ADR 0187 Decision 2)", () => {
    it("the search alone casts the mana dork, not the Grizzly Bears", () => {
        const alone = runBladeScenario(THREE_CREATURES);
        expect(alone.ok, alone.failureMessage).toBe(true);
    }, 120_000);

    // Issue #12077: the Bears are outcome-equal with the dork (within
    // `outcomeEps`) and lose the material tie-break. The pull buys them
    // visits; the tie-break still decides.
    it("the pull buys the proposal visits, and the tie-break keeps the pick", () => {
        const weightless: SearchVariant = {
            name: "w0",
            evalWeights: { playbookRootWeight: 0 },
        };
        expect(bearsVisits(STEERING)).toBeGreaterThan(
            bearsVisits(weightless) + 30
        );
        const steered = runBladeScenario(
            THREE_CREATURES,
            STEERING,
            "search",
            bearsPlaybook()
        );
        expect(steered.ok, steered.failureMessage).toBe(true);
    }, 120_000);

    it("the UCB1 control arm keeps the pick too", () => {
        const control: SearchVariant = { name: "ucb1", actionPriors: null };
        const steered = runBladeScenario(
            NEVER_THE_BEARS,
            { ...STEERING, actionPriors: null },
            "search",
            bearsPlaybook()
        );
        expect(steered.ok, steered.failureMessage).toBe(true);
        expect(
            bearsVisits({ ...STEERING, actionPriors: null })
        ).toBeGreaterThan(
            bearsVisits({
                ...control,
                evalWeights: { playbookRootWeight: 0 },
            }) + 30
        );
    }, 120_000);

    // Issue #12077 — a proposal the search already favours keeps the share
    // of visits the search alone gives it: only the selections it would have
    // lost at its earned visits count as bought. Counted at its raw visits,
    // nearly every visit of a leading proposal reads as bought, the band's
    // top drops to `pass`, and `pass` — outcome-equal, better margin — takes
    // the pick from the very move the Brain alone plays.
    it("a proposal the search already makes keeps its pick", () => {
        const sneak = BLADE_SCENARIOS.find(
            (s) =>
                s.label ===
                "cheat into play: activates Sneak Attack at the beginning of combat"
        );
        if (!sneak) throw new Error("the Sneak Attack entry is gone");
        const playbook = fullPullPlaybook([
            entryProposing(sneak, {
                kind: "activate-ability",
                card: "Sneak Attack",
            }),
        ]);
        const puct = runBladeScenario(sneak, STEERING, "search", playbook);
        expect(puct.ok, puct.failureMessage).toBe(true);
        const ucb1 = runBladeScenario(
            sneak,
            { ...STEERING, actionPriors: null },
            "search",
            playbook
        );
        expect(ucb1.ok, `UCB1 arm: ${ucb1.failureMessage}`).toBe(true);
    }, 240_000);

    // Issue #12048 — the weight is the pull at FULL confidence: a proposal
    // the store's curve puts at chance pulls nothing, whatever the weight.
    it("a proposal the curve puts at or below chance steers nothing", () => {
        const entries = [entryProposing(THREE_CREATURES, BEARS)];
        const playbook = inMemoryPlaybook(
            entries,
            DEFAULT_PLAYBOOK_NEIGHBOURS,
            // σ(−30): the proposal is right with probability ~0.
            { ...fullPullCalibration(entries), intercept: -30 }
        );
        const result = runBladeScenario(
            THREE_CREATURES,
            STEERING,
            "search",
            playbook
        );
        expect(result.ok, result.failureMessage).toBe(true);
    }, 120_000);
});

// Issue #12077 — `selectRootMove` draws its visit band's top on the visits
// the search earned. The shape is the Serra Angel `must` entry's: the
// proposal bought 14 visits and leads 77 to 63; the two are outcome-equal and
// the sibling has the better margin.
describe("selectRootMove: the visits the pull bought do not draw the band (issue #12077)", () => {
    const cast = (id: string) =>
        ({
            kind: "cast-spell",
            cardInstanceId: id,
            targets: [],
            manaPayment: {},
        }) as unknown as Move;
    const PROPOSAL = cast("proposal");
    const SIBLING = cast("sibling");

    function root(pulledVisits: number | undefined): Node {
        const edge = (
            key: string,
            move: Move,
            visits: number,
            mean: number,
            margin: number,
            pulled?: number
        ): Edge => ({
            move,
            key,
            mover: "p1",
            node: { children: new Map() },
            visits,
            totalReward: mean * visits,
            totalMargin: margin * visits,
            avail: visits,
            ...(pulled !== undefined ? { pulledVisits: pulled } : {}),
        });
        return {
            children: new Map([
                [
                    "proposal",
                    edge("proposal", PROPOSAL, 77, 0.565, 129.7, pulledVisits),
                ],
                ["sibling", edge("sibling", SIBLING, 63, 0.5666, 133.2)],
            ]),
        };
    }

    it("a pulled edge with more visits leaves the outcome-equal sibling with the better margin in contention", () => {
        expect(selectRootMove(root(14), [PROPOSAL, SIBLING])).toBe(SIBLING);
    });

    it("the same visits earned by the search alone draw the band as before", () => {
        // 63 < 77 · (1 − visitTol): the sibling is out of the band.
        expect(selectRootMove(root(undefined), [PROPOSAL, SIBLING])).toBe(
            PROPOSAL
        );
    });
});
