// What one Auto-Tap may cost the mutation that runs it (issue #15345): a Convex
// mutation computes for at most 1 s, and Auto-Tap passed it on ordinary late
// boards. Every bound here is a COUNT of the work, never wall-clock (that is
// `autoTap.perf.test.ts`).
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
    AUTO_TAP_SCORED_PLAN_CAP,
    buildAutoTapSources,
    canCoverCost,
    solveAutoTap,
    solveSmartAutoTap,
    type AutoTapPlan,
    type AutoTapSource,
    type Demand,
} from "../autoTap";
import { scoreAutoTapPlanPosition } from "../../game";
import * as stateModule from "../state";
import type { GameState, ManaSubstitution } from "../state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const PLAINS = "b1623d57-4729-4796-b3f7-f1837a05c6ed";
const MOUNTAIN = "eace2c85-976c-425e-9800-5a6ccbd91b56";
const EMPTY_POOL = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
const COLORS = ["W", "U", "B", "R", "G", "C"] as const;

const land = (cardId: string, ...colors: string[]): AutoTapSource => ({
    cardId,
    options: colors.map((color, i) => ({
        ...(colors.length > 1 ? { manaChoiceIndex: i } : {}),
        mana: { [color]: 1 },
    })),
});

const ids = (plan: AutoTapPlan | null) =>
    (plan ?? []).map((step) => step.cardId).sort();

/** Twelve two-colour lands, no two alike to the solver. */
const DUALS = ["WU", "UB", "BR", "RG", "GW", "WB", "UR", "BG", "RW", "GU"]
    .concat(["WU", "BR"])
    .map((pair, i) =>
        land(`dual-${String(i).padStart(2, "0")}`, pair[0], pair[1])
    );

function basicsBoard(): GameState {
    const basics = [
        ...["p5", "p3", "p1", "p4", "p2"].map((id, i) =>
            makeInstance(PLAINS, { id, enteredOnTurn: i })
        ),
        ...["m4", "m2", "m5", "m1", "m3"].map((id, i) =>
            makeInstance(MOUNTAIN, { id, enteredOnTurn: i })
        ),
    ];
    return makeState({
        players: [makePlayer("p1", { battlefield: basics }), makePlayer("p2")],
    });
}

const rows = (state: GameState) =>
    state.players.map((p) => ({ playerId: p.id, battlefield: p.battlefield }));

describe("interchangeable sources make one plan (issue #15345)", () => {
    const smart = (state: GameState, score: (plan: AutoTapPlan) => number) =>
        solveSmartAutoTap(
            EMPTY_POOL,
            { W: 2, X: 3 },
            [],
            buildAutoTapSources(state.players[0].battlefield, rows(state)),
            [],
            undefined,
            score
        );

    it("scores one plan per split of the taps, and taps the lowest ids", () => {
        const score = vi.fn((_plan: AutoTapPlan) => 0);
        const plan = smart(basicsBoard(), score);
        // 2, 3, 4 or 5 Plains: four plans, where C(10, 5) sets were tried.
        expect(score).toHaveBeenCalledTimes(4);
        expect(ids(plan)).toEqual(["m1", "m2", "m3", "p1", "p2"]);
    });

    /** Likes one plan only: two Plains, `p5` one of them. Among five alike it
     *  does not exist, since two taps are always `p1` and `p2`. */
    const wantsP5 = (plan: AutoTapPlan) => {
        const plains = ids(plan).filter((id) => id.startsWith("p"));
        return plains.length === 2 && plains.includes("p5") ? 10 : 0;
    };
    const WITH_P5 = ["m1", "m2", "m3", "p1", "p5"];

    it("offers no plan that differs only in which twin it taps", () => {
        expect(ids(smart(basicsBoard(), wantsP5))).not.toContain("p5");
    });

    it("keeps apart a land that differs in anything but its arrival", () => {
        const state = basicsBoard();
        const marked = state.players[0].battlefield.find((c) => c.id === "p5")!;
        marked.counters = { charge: 1 };
        expect(ids(smart(state, wantsP5))).toEqual(WITH_P5);
    });

    it("keeps apart a land that arrived this turn", () => {
        const state = basicsBoard();
        const fresh = state.players[0].battlefield.find((c) => c.id === "p5")!;
        fresh.isSummoningSick = true;
        expect(ids(smart(state, wantsP5))).toEqual(WITH_P5);
    });

    it("keeps apart a land another permanent is attached to", () => {
        const state = basicsBoard();
        const aura = makeInstance("e945a4cd-0eb1-4f54-898d-169ce2748a03", {
            id: "aura",
            attachedTo: "p5",
            controllerId: "p2",
        });
        state.players[1].battlefield.push(aura);
        expect(ids(smart(state, wantsP5))).toEqual(WITH_P5);
    });
});

describe("one payment, one scoring budget (issue #15345)", () => {
    it("the untap-price rankings share it", () => {
        const monolith: AutoTapSource = {
            cardId: "monolith",
            options: [{ mana: { C: 3 } }],
            untapPrice: 4,
        };
        const scored = new Set<string>();
        const score = vi.fn((plan: AutoTapPlan) => {
            scored.add(JSON.stringify(plan));
            return 0;
        });
        // A Demand worth more than the untap price: both rankings hold plans.
        const demands: Demand[] = [{ id: "big", cost: { W: 1, X: 8 } }];
        const plan = solveSmartAutoTap(
            EMPTY_POOL,
            { U: 1, X: 4 },
            [],
            [...DUALS, monolith],
            demands,
            undefined,
            score
        );
        expect(plan).not.toBeNull();
        expect(score.mock.calls.length).toBeLessThanOrEqual(
            AUTO_TAP_SCORED_PLAN_CAP
        );
        expect(score).toHaveBeenCalledTimes(scored.size);
    });
});

describe("the budget spent by one ranking does not reorder the next (issue #15345)", () => {
    it("the plan that saves a Demand still wins over the scored ones", () => {
        const lands = Array.from({ length: 9 }, (_, i) =>
            land(`d${i}`, "W", "U")
        );
        const monolith: AutoTapSource = {
            cardId: "monolith",
            options: [{ mana: { C: 3 } }],
            untapPrice: 3,
        };
        const score = vi.fn((_plan: AutoTapPlan) => 0);
        const plan = solveSmartAutoTap(
            EMPTY_POOL,
            { W: 2, U: 2, X: 1 },
            [],
            [...lands, monolith],
            // Five lands must stay up: only the monolith's plan leaves them.
            [{ id: "held", cost: { W: 2, U: 3 } }],
            undefined,
            score
        );
        // The plans sparing the monolith alone use the budget up.
        expect(score).toHaveBeenCalledTimes(AUTO_TAP_SCORED_PLAN_CAP);
        expect(ids(plan)).toEqual(["d0", "d1", "d2", "d3", "monolith"]);
    });
});

describe("priced sources the cost cannot do without (issue #15345)", () => {
    it("are found without enumerating the sets that cannot pay", () => {
        const covered = vi.spyOn(stateModule, "isManaCostCovered");
        onTestFinished(() => covered.mockRestore());
        const lands = ["WUB", "UBR", "BRG", "RGW", "GWU", "WUR", "UBG"]
            .concat(["BRW", "RGU", "GWB"])
            .map((colors, i) => land(`tri-${i}`, ...colors));
        const rock = (cardId: string, untapPrice: number): AutoTapSource => ({
            cardId,
            options: [{ mana: { C: 3 } }],
            untapPrice,
        });
        const plan = solveSmartAutoTap(
            EMPTY_POOL,
            { U: 1, X: 11 },
            [],
            [...lands, rock("dear", 4), rock("cheap", 3)],
            [],
            undefined,
            () => 0
        );
        expect(ids(plan)).toContain("cheap");
        expect(ids(plan)).not.toContain("dear");
        // 120 822 when each set was enumerated and then thrown away.
        expect(covered.mock.calls.length).toBeLessThan(80_000);
    });
});

describe("a Demand is asked whether it can be paid, not how best (issue #15345)", () => {
    it("a wide board of duals with four held spells stays within a bounded search", () => {
        const covered = vi.spyOn(stateModule, "isManaCostCovered");
        onTestFinished(() => covered.mockRestore());
        const demands: Demand[] = [
            { id: "a", cost: { U: 2 } },
            { id: "b", cost: { W: 2, X: 3 } },
            { id: "c", cost: { R: 1, X: 6 } },
            { id: "d", cost: { B: 2, X: 5 } },
        ];
        const plan = solveSmartAutoTap(
            EMPTY_POOL,
            { R: 1, X: 5 },
            [],
            DUALS,
            demands
        );
        expect(plan).toHaveLength(6);
        // The minimal search per plan and Demand asked 1 458 465 times.
        expect(covered.mock.calls.length).toBeLessThan(60_000);
    });

    it("answers exactly as the minimal search does", () => {
        let seed = 15345;
        const roll = (n: number) => {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            return Math.floor((seed / 0x80000000) * n);
        };
        const color = () => COLORS[roll(COLORS.length)];
        const answers = { yes: 0, no: 0 };
        for (let round = 0; round < 1500; round++) {
            const sources = Array.from({ length: roll(6) }, (_, i) => ({
                cardId: `s${i}`,
                options: Array.from({ length: 1 + roll(3) }, (_, o) => ({
                    manaChoiceIndex: o,
                    mana: { [color()]: 1 + roll(2) },
                    ...(roll(12) === 0 ? { cost: { [color()]: 1 } } : {}),
                })),
            }));
            const cost: Record<string, number> = { [color()]: 1 + roll(2) };
            if (roll(2)) cost[color()] = 1;
            if (roll(2)) cost.X = 1 + roll(4);
            if (roll(5) === 0) cost["W/U"] = 1;
            const subs: ManaSubstitution[] =
                roll(3) === 0 ? [{ from: color(), to: color() }] : [];
            const pool = { ...EMPTY_POOL, [color()]: roll(2) };
            const expected = solveAutoTap(pool, cost, subs, sources) !== null;
            answers[expected ? "yes" : "no"]++;
            expect(
                canCoverCost(pool, cost, subs, sources),
                JSON.stringify({ pool, cost, subs, sources })
            ).toBe(expected);
        }
        // Neither answer is the only one the boards above ever give.
        expect(Math.min(answers.yes, answers.no)).toBeGreaterThan(200);
    });
});

describe("scoring a plan (issue #15345)", () => {
    it("clones no state, writes none, and values the position the taps leave", () => {
        const state = basicsBoard();
        const before = structuredClone(state);
        const sources = buildAutoTapSources(
            state.players[0].battlefield,
            rows(state)
        );
        const plan = [{ cardId: "p1" }, { cardId: "m1" }];
        const tapped = structuredClone(state);
        for (const perm of tapped.players[0].battlefield) {
            if (perm.id === "p1" || perm.id === "m1") perm.isTapped = true;
        }
        const clone = vi.spyOn(globalThis, "structuredClone");
        onTestFinished(() => clone.mockRestore());
        const score = (on: GameState, steps: AutoTapPlan) =>
            scoreAutoTapPlanPosition(
                on,
                "p1",
                EMPTY_POOL,
                steps.length > 0 ? { W: 1, X: 1 } : {},
                [],
                sources,
                steps
            );
        const value = score(state, plan);
        expect(clone).not.toHaveBeenCalled();
        expect(state).toEqual(before);
        expect(value).toBe(score(tapped, []));
        expect(value).not.toBe(score(state, []));
    });
});
