// The Arm Census harness (PRD issue #11172): the same root positions
// re-searched under every arm, the game continued with the base arm's move.
// Fixed iterations throughout — never wall-clock.

import { describe, it, expect } from "vitest";
import {
    createInitialGameState,
    decidingPlayer,
    type GameState,
    type Move,
} from "@convex/gre";
import { PLACEHOLDER_CARD_ID } from "@convex/gre/constants";
import {
    getSearchVariant,
    LADDER_VARIANTS,
} from "@convex/gre/ai/searchVariant";
import type { DecisionTrace, SearchResult } from "@convex/gre/search";
import {
    setRootDecisionSink,
    type RootDecisionRecord,
} from "@convex/gre/ai/decisionTelemetry";
import { presetToPlayerInput } from "./decks";
import {
    armCensusSearch,
    armRegret,
    censusFlips,
    decklistsAtStart,
    runArmCensusGame,
    type ArmCensusRecord,
    type ArmSearchFn,
} from "./armCensus";

function burnMirror(seed: number): GameState {
    return createInitialGameState(
        [
            presetToPlayerInput("mono-red-burn", 0, "A"),
            presetToPlayerInput("mono-red-burn", 1, "B"),
        ],
        seed
    );
}

const KEEP: Move = { kind: "mulligan", decision: "keep" };
const MULL: Move = { kind: "mulligan", decision: "mull" };

/** A stand-in for `searchWithTrace` that reports which arm ran (the variant
 *  the harness installed) and on which root, and picks `pick(arm)`. Its
 *  trace carries only what the harness reads. */
function scriptedSearch(
    pick: (arm: string) => Move,
    seen: { arm: string; root: GameState; snapshot: string; seed: number }[]
): ArmSearchFn {
    return (root, _pid, _budget, seed) => {
        const arm = getSearchVariant()?.name ?? "base";
        seen.push({ arm, root, snapshot: JSON.stringify(root), seed });
        const move = pick(arm);
        const trace = {
            candidates: [
                { move: KEEP, visits: 3, meanReward: 0.6 },
                { move: MULL, visits: 1, meanReward: 0.4 },
            ],
        } as unknown as DecisionTrace;
        return { move, trace } satisfies SearchResult;
    };
}

describe("Arm Census harness — one root decision", () => {
    it("hands every arm the same root and continues with the base arm's move", () => {
        const state = burnMirror(1234);
        const pid = decidingPlayer(state)!;
        const seen: Parameters<typeof scriptedSearch>[1] = [];
        const records: ArmCensusRecord[] = [];
        const searchFn = armCensusSearch({
            arms: [{ name: "null" }, LADDER_VARIANTS.placebo],
            deckKnowledge: decklistsAtStart(state),
            onRecord: (r) => records.push(r),
            searchArm: scriptedSearch(
                (arm) => (arm === "placebo" ? MULL : KEEP),
                seen
            ),
        });

        const move = searchFn(state, pid, { iterations: 4 }, 77);

        // The game continues with the base arm's move, not the last arm's.
        expect(move).toEqual(KEEP);
        expect(seen.map((s) => s.arm)).toEqual([
            "base",
            "null",
            "placebo",
            "judge",
        ]);
        // One root, built once, handed to every arm unchanged.
        for (const s of seen) {
            expect(s.root).toBe(seen[0].root);
            expect(s.snapshot).toBe(seen[0].snapshot);
        }
        // Only the Placebo arm and the judge re-roll the decision seed.
        expect(seen.find((s) => s.arm === "null")!.seed).toBe(77);
        expect(seen.find((s) => s.arm === "placebo")!.seed).not.toBe(77);
        expect(seen.find((s) => s.arm === "judge")!.seed).not.toBe(77);
        expect(records).toHaveLength(1);
    });

    it("names each arm's move by identity: two moves of one kind are told apart", () => {
        const state = burnMirror(1234);
        const pid = decidingPlayer(state)!;
        const records: ArmCensusRecord[] = [];
        const searchFn = armCensusSearch({
            arms: [{ name: "null" }, LADDER_VARIANTS.placebo],
            deckKnowledge: decklistsAtStart(state),
            onRecord: (r) => records.push(r),
            searchArm: scriptedSearch(
                (arm) => (arm === "placebo" ? MULL : KEEP),
                []
            ),
        });
        searchFn(state, pid, { iterations: 4 }, 77);

        const [rec] = records;
        expect(Object.keys(rec.arms)).toEqual(["base", "null", "placebo"]);
        // Keep and mull are both `mulligan` moves: the record keeps them apart.
        expect(rec.arms.base.moveKey).not.toBeNull();
        expect(rec.arms.placebo.moveKey).not.toBe(rec.arms.base.moveKey);
        expect(rec.arms.placebo.flipped).toBe(true);
        expect(rec.arms.null.moveKey).toBe(rec.arms.base.moveKey);
        expect(rec.arms.null.flipped).toBe(false);
        // Regret against the judge: keep is its best move (0.6), mull is not.
        expect(rec.arms.base.regret).toBe(0);
        expect(rec.arms.placebo.regret).toBeCloseTo(0.2, 10);
    });

    it("searches the wire viewpoint: no hidden opponent identity, a shown hand card stays known", () => {
        const state = burnMirror(1234);
        const pid = decidingPlayer(state)!;
        const opp = state.players.find((p) => p.id !== pid)!;
        const shown = opp.hand[0];
        shown.knownTo = [pid];
        const hiddenIds = new Set(opp.hand.slice(1).map((c) => c.id));
        const seen: Parameters<typeof scriptedSearch>[1] = [];
        const searchFn = armCensusSearch({
            arms: [LADDER_VARIANTS.clairvoyant],
            deckKnowledge: decklistsAtStart(state),
            onRecord: () => {},
            searchArm: scriptedSearch(() => KEEP, seen),
        });
        searchFn(state, pid, { iterations: 4 }, 77);

        expect(seen.length).toBeGreaterThan(0);
        for (const s of seen) {
            const rootOpp = s.root.players.find((p) => p.id === opp.id)!;
            expect(rootOpp.hand).toHaveLength(opp.hand.length);
            for (const c of [...rootOpp.hand, ...rootOpp.library]) {
                const known = c.knownTo?.includes(pid) === true;
                if (!known) {
                    expect(String(c.card.id)).toBe(PLACEHOLDER_CARD_ID);
                    expect(hiddenIds.has(c.id)).toBe(false);
                }
            }
            const kept = rootOpp.hand.find((c) => c.id === shown.id);
            expect(kept && String(kept.card.id)).toBe(String(shown.card.id));
        }
    });
});

describe("Arm Census harness — regret against the judge", () => {
    const means = { a: 0.7, b: 0.55, c: 0.7 };

    it("is zero for an arm that picks the judge's best move", () => {
        expect(armRegret(means, "a")).toBe(0);
        expect(armRegret(means, "c")).toBe(0);
    });

    it("is the judge's best mean minus its mean for the arm's move", () => {
        expect(armRegret(means, "b")).toBeCloseTo(0.15, 10);
    });

    it("is unknown when the judge never visited the arm's move", () => {
        expect(armRegret(means, "z")).toBeNull();
        expect(armRegret(null, "a")).toBeNull();
        expect(armRegret(means, null)).toBeNull();
    });
});

describe("Arm Census harness — one short game end to end", () => {
    it("runs base, null, Placebo, Clairvoyant and a Dose arm; the null run never flips", () => {
        const state = burnMirror(4321);
        // A short game: a few burn spells end it.
        for (const p of state.players) p.life = 6;
        // A sink installed around the census sees the base game's decisions
        // only, never an arm's.
        const outer: RootDecisionRecord[] = [];
        setRootDecisionSink((r) => outer.push(r));
        let census: ReturnType<typeof runArmCensusGame>;
        try {
            census = runArmCensusGame(
                state,
                { id: "A", budget: { iterations: 6 } },
                { id: "B", budget: { iterations: 6 } },
                4321,
                {
                    arms: [
                        { name: "null" },
                        LADDER_VARIANTS.placebo,
                        LADDER_VARIANTS.clairvoyant,
                        LADDER_VARIANTS["dose-50"],
                    ],
                }
            );
        } finally {
            setRootDecisionSink(null);
        }
        const { result, records } = census;
        expect(outer).toEqual(records.map((r) => r.arms.base.rootDecision));

        expect(["life", "decked", "concede"]).toContain(result.reason);
        expect(records.length).toBeGreaterThan(5);
        const armNames = ["base", "null", "placebo", "clairvoyant", "dose-50"];
        for (const r of records) {
            expect(Object.keys(r.arms)).toEqual(armNames);
            for (const name of armNames) {
                expect(r.arms[name].moveKey).not.toBeNull();
                expect(r.arms[name].rootDecision).not.toBeNull();
            }
            expect(r.judgeMeans).not.toBeNull();
            expect(r.arms.base.regret).not.toBeNull();
            expect(r.arms.base.regret!).toBeGreaterThanOrEqual(0);
        }
        // The null run: an arm configured as the base, on the same seed.
        expect(censusFlips(records, "null")).toEqual({
            flips: 0,
            n: records.length,
        });
        expect(censusFlips(records, "placebo").n).toBe(records.length);
    }, 120_000);
});
