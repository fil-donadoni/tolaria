// The Brain reads the Playbook's proposal as a ROOT preference (ADR 0187
// Decision 2): the real search, fixed iterations and seeds, through the blade
// runner. A proposal the search would not make alone is made; a proposal
// that loses on the engine is overridden; the absent Playbook changes
// nothing; the shipped weight steers nothing; inside the tree nothing moves.

import { afterEach, describe, expect, it } from "vitest";
import { buildBladeState } from "../../blade/build";
import { matchesMove, seatPlayerId } from "../../blade/matcher";
import { runBladeScenario } from "../../blade/runner";
import { BLADE_SCENARIOS } from "../../blade/registry";
import type { MoveMatcher, BladeScenario } from "../../blade/types";
import {
    enumerateRootMoves,
    freshNode,
    iterate,
    moveKey,
    searchWithTrace,
    type Node,
} from "../../../search";
import { makeRng } from "../../../rng";
import { beginDominanceDecision, endDominanceDecision } from "../../dominance";
import {
    setRootDecisionSink,
    type RootDecisionRecord,
} from "../../decisionTelemetry";
import { DEFAULT_EVAL_WEIGHTS } from "../../evalWeights";
import {
    DEFAULT_ACTION_PRIORS,
    getSearchVariant,
    setSearchVariant,
    type SearchVariant,
} from "../../searchVariant";
import { ABSENT_PLAYBOOK } from "../consult";
import { inMemoryPlaybook, playbookQuestionVectors } from "../inMemory";
import { PLAYBOOK_ENTRY_SCHEMA, type PlaybookEntry } from "../types";

const SEEDS = [1, 2, 3, 4, 5];

/** The weight the steering tests run at: on this board it makes a proposal
 *  among outcome-near moves and leaves a lethal Bolt to the search. */
const STEERING: SearchVariant = {
    name: "playbook-root-weight-1",
    evalWeights: { playbookRootWeight: 1 },
};

/** Three castable creatures and two lands: alone, the search casts the mana
 *  dork; a Grizzly Bears is a move it would not make. */
const THREE_CREATURES: BladeScenario = {
    label: "playbook: three castable creatures on an empty board",
    spec: {
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 2,
        libraryCount: 20,
        cards: [
            { name: "Grizzly Bears", owner: "me", zone: "hand" },
            { name: "Savannah Lions", owner: "me", zone: "hand" },
            { name: "Elvish Mystic", owner: "me", zone: "hand" },
        ],
    },
    bot: "me",
    budget: { iterations: 300 },
    tier: "must",
    seeds: SEEDS,
    expect: { moves: [{ kind: "cast-spell", card: "Elvish Mystic" }] },
    note: "test fixture",
} as BladeScenario;

/** Lightning Bolt and an opponent at 3: Bolt to the face wins now. */
const LETHAL_BOLT: BladeScenario = {
    label: "playbook: a Bolt to the face is lethal",
    spec: {
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        landCount: 1,
        libraryCount: 20,
        life: { opp: 3 },
        cards: [
            { name: "Lightning Bolt", owner: "me", zone: "hand" },
            {
                name: "Grizzly Bears",
                owner: "me",
                zone: "battlefield",
                summoningSick: true,
            },
            { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
        ],
    },
    bot: "me",
    budget: { iterations: 300 },
    tier: "must",
    seeds: SEEDS,
    expect: {
        moves: [{ kind: "cast-spell", card: "Lightning Bolt", target: "opp" }],
    },
    note: "test fixture",
} as BladeScenario;

/** A land in hand and a creature it pays for: the creature's cast is a Bot
 *  decision the tree reaches only below the root, after the land drop. */
const LAND_THEN_CREATURE: BladeScenario = {
    label: "playbook: a land drop opens a cast below the root",
    spec: {
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 1,
        libraryCount: 20,
        cards: [
            { name: "Forest", owner: "me", zone: "hand" },
            { name: "Grizzly Bears", owner: "me", zone: "hand" },
            { name: "Savannah Lions", owner: "me", zone: "hand" },
        ],
    },
    bot: "me",
    budget: { iterations: 120 },
    tier: "must",
    expect: { moves: [{ kind: "play-land", card: "Forest" }] },
    note: "test fixture",
} as BladeScenario;

function rootMoves(scenario: BladeScenario) {
    const state = buildBladeState(scenario);
    const botId = seatPlayerId(state, scenario.bot);
    beginDominanceDecision();
    try {
        return { state, botId, moves: enumerateRootMoves(state, botId) };
    } finally {
        endDominanceDecision();
    }
}

/** One entry judged at `scenario`'s own position, whose right move is the
 *  root candidate `right` matches: its vectors are the question's, so it is
 *  the nearest entry (distance 0) and maps onto that candidate. */
function entryProposing(
    scenario: BladeScenario,
    right: MoveMatcher
): PlaybookEntry {
    const { state, botId, moves } = rootMoves(scenario);
    const index = moves.findIndex((m) => matchesMove(state, m, right));
    if (index < 0) throw new Error(`no root move matches ${right.kind}`);
    return {
        schema: PLAYBOOK_ENTRY_SCHEMA,
        id: `pb1-test-${scenario.label}-${index}`,
        verdictId: `test-${index}`,
        position: { spec: scenario.spec, seat: scenario.bot },
        candidates: moves.map((m) => ({ key: moveKey(m), description: "" })),
        rightIndexes: [index],
        decisionClass: "unclassified",
        source: { id: "owner", kind: "owner" },
        game: null,
        catalogueVersion: "test",
        vectors: playbookQuestionVectors({ state, seatId: botId, moves }),
    };
}

/** The tree key of the Grizzly Bears cast at the three-creature root. */
function bearsKey(state: ReturnType<typeof buildBladeState>): string {
    const { moves } = rootMoves(THREE_CREATURES);
    const bears = moves.find((m) =>
        matchesMove(state, m, { kind: "cast-spell", card: "Grizzly Bears" })
    );
    if (!bears) throw new Error("no Grizzly Bears cast at the root");
    return moveKey(bears);
}

function picks(result: ReturnType<typeof runBladeScenario>): string[] {
    return result.seeds.map((s) => s.moveDescription);
}

afterEach(() => setRootDecisionSink(null));

describe("Playbook root preference (ADR 0187 Decision 2)", () => {
    it("the search alone casts the mana dork, not the Grizzly Bears", () => {
        const alone = runBladeScenario(THREE_CREATURES);
        expect(alone.ok, alone.failureMessage).toBe(true);
    }, 120_000);

    it("a proposal the search would not make alone is made", () => {
        const playbook = inMemoryPlaybook([
            entryProposing(THREE_CREATURES, {
                kind: "cast-spell",
                card: "Grizzly Bears",
            }),
        ]);
        const steered = runBladeScenario(
            {
                ...THREE_CREATURES,
                expect: {
                    moves: [{ kind: "cast-spell", card: "Grizzly Bears" }],
                },
            },
            STEERING,
            "search",
            playbook
        );
        expect(steered.ok, steered.failureMessage).toBe(true);
    }, 120_000);

    it("the UCB1 control arm makes the proposal too", () => {
        const playbook = inMemoryPlaybook([
            entryProposing(THREE_CREATURES, {
                kind: "cast-spell",
                card: "Grizzly Bears",
            }),
        ]);
        const expectBears: BladeScenario = {
            ...THREE_CREATURES,
            expect: {
                moves: [{ kind: "cast-spell", card: "Grizzly Bears" }],
            },
        };
        const control: SearchVariant = { name: "ucb1", actionPriors: null };
        expect(
            runBladeScenario(expectBears, control).ok,
            "the UCB1 arm alone must not already cast the Bears"
        ).toBe(false);
        const steered = runBladeScenario(
            expectBears,
            { ...STEERING, actionPriors: null },
            "search",
            playbook
        );
        expect(steered.ok, steered.failureMessage).toBe(true);
    }, 120_000);

    it("a proposal that loses on the engine is overridden", () => {
        const playbook = inMemoryPlaybook([
            entryProposing(LETHAL_BOLT, { kind: "pass" }),
        ]);
        const result = runBladeScenario(
            LETHAL_BOLT,
            STEERING,
            "search",
            playbook
        );
        expect(result.ok, result.failureMessage).toBe(true);
    }, 120_000);

    it("the shipped weight reads the proposal and steers nothing", () => {
        const playbook = inMemoryPlaybook([
            entryProposing(THREE_CREATURES, {
                kind: "cast-spell",
                card: "Grizzly Bears",
            }),
        ]);
        expect(
            picks(runBladeScenario(THREE_CREATURES, null, "search"))
        ).toEqual(
            picks(runBladeScenario(THREE_CREATURES, null, "search", playbook))
        );
    }, 120_000);

    it("the absent Playbook leaves `must` entries byte-identical", () => {
        const sample = BLADE_SCENARIOS.filter(
            (s) => s.tier === "must" && !s.revisit
        ).slice(0, 6);
        for (let i = 0; i < sample.length; i++) {
            const scenario = sample[i];
            const today = runBladeScenario(scenario);
            const absent = runBladeScenario(
                scenario,
                STEERING,
                "search",
                ABSENT_PLAYBOOK
            );
            expect(picks(absent), scenario.label).toEqual(picks(today));
        }
    }, 300_000);
});

describe("Playbook decision record and DecisionTrace", () => {
    function consult(weight: number) {
        const { state, botId } = rootMoves(THREE_CREATURES);
        const playbook = inMemoryPlaybook([
            entryProposing(THREE_CREATURES, {
                kind: "cast-spell",
                card: "Grizzly Bears",
            }),
        ]);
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
            return { state, botId, move, trace, records };
        } finally {
            setSearchVariant(previous);
        }
    }

    it("a followed proposal: proposal, nearest distance, support, followed", () => {
        const { state, trace, records } = consult(1);
        expect(records).toHaveLength(1);
        expect(records[0].playbook).toMatchObject({
            nearestDistance: 0,
            support: 1,
            followed: true,
        });
        expect(records[0].playbook?.proposalKey).toBe(bearsKey(state));
        expect(trace?.playbook).toMatchObject({
            kind: "in-memory",
            weight: 1,
            nearestDistance: 0,
            followed: true,
        });
        expect(trace?.playbook?.proposal).toContain("Grizzly Bears");
        expect(trace?.playbook?.entries.map((e) => e.source.kind)).toEqual([
            "owner",
        ]);
    }, 120_000);

    it("at weight 0 the proposal is still recorded, and not followed", () => {
        const { trace, records } = consult(0);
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

describe("the preference is applied at the root only", () => {
    /** Every edge of the tree, as `path → visits/reward`, depth first. */
    function fingerprint(root: Node): string[] {
        const out: string[] = [];
        const seen = new Set<Node>();
        const walk = (node: Node, path: string) => {
            if (seen.has(node)) return;
            seen.add(node);
            [...node.children.keys()].sort().forEach((key) => {
                const edge = node.children.get(key)!;
                out.push(
                    `${path}/${key}:${edge.visits}:${edge.totalReward.toFixed(9)}`
                );
                walk(edge.node, `${path}/${key}`);
            });
        };
        walk(root, "");
        return out;
    }

    function grow(
        preference: { key: string; weight: number } | null,
        scenario: BladeScenario = LAND_THEN_CREATURE
    ) {
        const { state, botId } = rootMoves(scenario);
        const root = freshNode();
        const rng = makeRng(7);
        for (let i = 0; i < 120; i++) {
            iterate(
                root,
                state,
                botId,
                rng,
                DEFAULT_EVAL_WEIGHTS,
                undefined,
                DEFAULT_ACTION_PRIORS,
                undefined,
                null,
                false,
                undefined,
                undefined,
                null,
                preference
            );
        }
        return { root, botId };
    }

    it("a proposal keyed on a move only the tree offers moves nothing", () => {
        const today = grow(null);
        const rootKeys = new Set(today.root.children.keys());
        // A Bot decision below the root, under a key the root never offers.
        let inTree: string | null = null;
        const seen = new Set<Node>();
        const walk = (node: Node) => {
            if (inTree !== null || seen.has(node)) return;
            seen.add(node);
            node.children.forEach((edge, key) => {
                if (
                    inTree === null &&
                    edge.mover === today.botId &&
                    !rootKeys.has(key)
                ) {
                    inTree = key;
                }
                walk(edge.node);
            });
        };
        today.root.children.forEach((edge) => walk(edge.node));
        expect(inTree).not.toBeNull();
        const steered = grow({ key: inTree!, weight: 4 });
        expect(fingerprint(steered.root)).toEqual(fingerprint(today.root));
    }, 120_000);

    it("the same proposal on a root move does move the tree", () => {
        const today = grow(null, THREE_CREATURES);
        const bears = bearsKey(buildBladeState(THREE_CREATURES));
        expect(today.root.children.has(bears)).toBe(true);
        const steered = grow({ key: bears, weight: 4 }, THREE_CREATURES);
        expect(steered.root.children.get(bears)!.visits).toBeGreaterThan(
            today.root.children.get(bears)!.visits
        );
    }, 120_000);
});
