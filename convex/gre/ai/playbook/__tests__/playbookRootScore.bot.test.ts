// The Playbook's term in the FINAL root score (issue #14280): a measuring arm
// behind `SearchVariant.playbookScoreTerm`. The proposed move alone scores
// `κ · pull` more, in the one score every root rule reads, and competes for
// the pick whatever its visits. `selectRootMove` on a hand-built root, then
// the real search, fixed iterations and seed.

import { afterEach, describe, expect, it } from "vitest";
import type { Move } from "../../../moves";
import {
    playbookScoreTermOf,
    rootDecisionSettled,
    searchWithTrace,
    selectRootMove,
    type DecisionTrace,
    type Edge,
    type Node,
    type PlaybookScoreTerm,
} from "../../../search";
import { DEFAULT_EVAL_WEIGHTS } from "../../evalWeights";
import { setSearchVariant, type SearchVariant } from "../../searchVariant";
import { searchVerdict, verdictsFromRegistry } from "../../verdicts";
import {
    entryProposing,
    fullPullPlaybook,
    rootMoves,
    SEEDS,
    STEERING,
    THREE_CREATURES,
} from "./playbook.fixture";

const KAPPA = 0.2;
const BEARS = { kind: "cast-spell", card: "Grizzly Bears" } as const;

const cast = (id: string) =>
    ({
        kind: "cast-spell",
        cardInstanceId: id,
        targets: [],
        manaPayment: {},
    }) as unknown as Move;
const PROPOSAL = cast("proposal");
const SIBLING = cast("sibling");

/** Two root moves: the sibling leads by `gap` in mean and has the better
 *  margin, so the proposal wins only through the term. */
function rootWithGap(gap: number, proposalVisits = 60): Node {
    const edge = (
        key: string,
        move: Move,
        visits: number,
        mean: number,
        margin: number
    ): Edge => ({
        move,
        key,
        mover: "p1",
        node: { children: new Map() },
        visits,
        totalReward: mean * visits,
        totalMargin: margin * visits,
        avail: visits,
    });
    return {
        children: new Map([
            ["sibling", edge("sibling", SIBLING, 60, 0.6, 50)],
            [
                "proposal",
                edge("proposal", PROPOSAL, proposalVisits, 0.6 - gap, 10),
            ],
        ]),
    };
}

const pickWith = (root: Node, term: PlaybookScoreTerm | null) =>
    selectRootMove(
        root,
        [PROPOSAL, SIBLING],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        term
    );
const SURE: PlaybookScoreTerm = { key: "proposal", bonus: KAPPA };

afterEach(() => setSearchVariant(null));

describe("the Playbook's term in the root score (issue #14280)", () => {
    it("a sure proposal within κ of the best mean, past the outcome band, wins the pick", () => {
        const root = rootWithGap(0.12);
        expect(pickWith(root, null)).toBe(SIBLING);
        expect(pickWith(root, SURE)).toBe(PROPOSAL);
    });

    it("raised to within `outcomeEps` of the best, it is a tie the margin settles", () => {
        // 0.18 below, raised by 0.2: 0.02 above the sibling, inside the band,
        // and the sibling has the better margin.
        const root = rootWithGap(0.18);
        expect(KAPPA - 0.18).toBeLessThan(DEFAULT_EVAL_WEIGHTS.outcomeEps);
        expect(pickWith(root, SURE)).toBe(SIBLING);
        root.children.get("proposal")!.totalMargin = 90 * 60;
        expect(pickWith(root, SURE)).toBe(PROPOSAL);
    });

    it("one beyond κ of the best mean does not", () => {
        expect(pickWith(rootWithGap(0.28), SURE)).toBe(SIBLING);
    });

    it("the proposal competes whatever its visits", () => {
        // 5 visits against 60: far outside the visit band.
        const root = rootWithGap(0.12, 5);
        expect(pickWith(root, SURE)).toBe(PROPOSAL);
        // Its few visits buy it the contest, not the win.
        expect(pickWith(rootWithGap(0.28, 5), SURE)).toBe(SIBLING);
    });

    it("the early stop reads the same score as the pick", () => {
        // The sibling's 200 visits cannot be caught in 10 iterations.
        const root = rootWithGap(0.12);
        root.children.get("sibling")!.visits = 200;
        root.children.get("sibling")!.totalReward = 0.6 * 200;
        const W = DEFAULT_EVAL_WEIGHTS;
        expect(rootDecisionSettled(root, 10, W)).toBe(true);
        expect(rootDecisionSettled(root, 10, W, SURE)).toBe(false);
    });

    it("the term is κ · pull, and nothing with no κ, no pull or no proposal", () => {
        const consulted = (pull: number) => ({
            key: "proposal",
            proposal: { pull } as never,
        });
        const arm = { name: "arm", playbookScoreTerm: KAPPA };
        expect(playbookScoreTermOf(consulted(0.5), arm)).toEqual({
            key: "proposal",
            bonus: 0.1,
        });
        expect(playbookScoreTermOf(consulted(0.5), null)).toBeNull();
        expect(playbookScoreTermOf(consulted(0.5), STEERING)).toBeNull();
        expect(playbookScoreTermOf(consulted(0), arm)).toBeNull();
        expect(playbookScoreTermOf(null, arm)).toBeNull();
        expect(
            playbookScoreTermOf({ key: null, proposal: null }, arm)
        ).toBeNull();
    });
});

describe("the term through the real search (issue #14280)", () => {
    const scored = (kappa: number): SearchVariant => ({
        ...STEERING,
        name: "scored",
        playbookScoreTerm: kappa,
    });

    function traceUnder(
        variant: SearchVariant | null,
        withPlaybook = true
    ): DecisionTrace {
        const { state, botId } = rootMoves(THREE_CREATURES);
        setSearchVariant(variant);
        const { trace } = searchWithTrace(
            state,
            botId,
            { iterations: 100 },
            1,
            undefined,
            undefined,
            undefined,
            withPlaybook
                ? fullPullPlaybook([entryProposing(THREE_CREATURES, BEARS)])
                : undefined
        );
        setSearchVariant(null);
        if (!trace) throw new Error("no real decision on this board");
        return trace;
    }
    const tree = (t: DecisionTrace) =>
        t.candidates.map((c) => [c.label, c.visits, c.meanReward, c.score]);

    it("the proposal takes the pick, and the trace shows the score it won with", () => {
        const today = traceUnder(STEERING);
        const arm = traceUnder(scored(0.4));
        expect(today.playbook!.followed).toBe(false);
        expect(arm.playbook!.followed).toBe(true);
        const bears = (t: DecisionTrace) =>
            t.candidates.find((c) => /Grizzly Bears/.test(c.label))!;
        const plain = traceUnder(scored(0));
        expect(tree(plain)).toEqual(tree(today));
        expect(bears(arm).score).toBeGreaterThan(bears(today).score + 0.3);
    }, 120_000);

    // Issue #15005 — the decision box shows what each rating is made of.
    it("the trace splits every score into its parts, the term on the proposal alone", () => {
        const arm = traceUnder(scored(0.4));
        for (const c of arm.candidates) {
            const { playouts, position, playbook } = c.scoreParts!;
            expect(playouts + position + playbook).toBeCloseTo(c.score, 12);
            expect(playbook).toBeCloseTo(
                /Grizzly Bears/.test(c.label) ? 0.4 * arm.playbook!.pull! : 0,
                12
            );
        }
        for (const c of traceUnder(STEERING).candidates) {
            expect(c.scoreParts!.playbook).toBe(0);
        }
    }, 120_000);

    it("with no Playbook the arm is the production search, move for move", () => {
        const production = traceUnder(null, false);
        const idle = traceUnder(scored(0.4), false);
        expect(tree(idle)).toEqual(tree(production));
        expect(idle.chosen).toBe(production.chosen);
    }, 120_000);

    it("a verdict's row carries, per seed, how far the proposal sits below the best move", () => {
        const verdict = verdictsFromRegistry([THREE_CREATURES]).verdicts[0]!;
        const playbook = fullPullPlaybook([
            entryProposing(THREE_CREATURES, BEARS),
        ]);
        const budget = { iterations: 100, seeds: SEEDS.slice(0, 2) };
        const alone = searchVerdict(verdict, budget);
        const read = searchVerdict(verdict, budget, playbook);
        expect(alone.playbook).toBeUndefined();
        expect(read.picks).toEqual(alone.picks);
        const gaps = read.playbook!.scoreGaps!;
        expect(gaps).toHaveLength(2);
        // Outcome-equal with the one-drops: a small gap, never a missing one.
        for (let i = 0; i < gaps.length; i++) {
            expect(gaps[i]).not.toBeNull();
            expect(Math.abs(gaps[i]!)).toBeLessThan(0.1);
        }
    }, 120_000);
});
