/**
 * `derive:sync`'s write path under ONE budget (issue #11001): fixed walls
 * stacked past `housekeeping`'s 160-min ceiling on two paths — a second
 * refit after a sweep that moved the catalogue (≈ 185 min), an index that
 * failed into the carry (> 160) — so housekeeping's SIGKILL could reach the
 * run before its own SIGTERM reached the heavy gate.
 *
 * Two facts pinned here: the budget, the push's worst case and the slack sum
 * under the ceiling; and no outcome of the regeneration — any step answering
 * or failing AT its wall — spends past the budget, while the carry and the
 * final pack, without which no commit is built, always get their whole wall.
 */
import { describe, expect, it } from "vitest";
import {
    WRITE_PATH_BUDGET_MS,
    WRITE_PATH_SLACK_MS,
    WRITE_PATH_WALLS,
} from "../derive-sync";
import { GIT_NET_TIMEOUT_MS } from "../gaps-sync";
import { DERIVE_SYNC_TIMEOUT_MS } from "../housekeeping";
import {
    PUSH_RETRY_BACKOFF_MS,
    allottedWall,
    commitReserveMs,
    pushDerivedCommit,
    pushWorstCaseMs,
    runDriftSweep,
    runRegeneration,
    type GitRun,
    type RegenerationBudget,
    type ReplayRow,
} from "../lib/derive-sync";

const STEPS = [
    "pack1",
    "refit1",
    "misses",
    "play",
    "gained",
    "index",
    "carry",
    "pack2",
    "moved",
    "refit2",
] as const;
type Outcomes = Record<(typeof STEPS)[number], boolean>;

/** Every combination of outcomes: each generator answers or fails, the tip
 *  has misses or none, the play graduates a card or not, the sweep moves the
 *  catalogue or not. */
function everyOutcome(): Outcomes[] {
    const out: Outcomes[] = [];
    for (let mask = 0; mask < 1 << STEPS.length; mask++)
        out.push(
            Object.fromEntries(
                STEPS.map((s, i) => [s, (mask & (1 << i)) !== 0])
            ) as Outcomes
        );
    return out;
}

/** The fetch before the regeneration (`fetchedBaseTip`) at its deadline:
 *  the budget is on the process's clock, so it is spent before any step. */
const BEFORE_REGENERATION_MS = GIT_NET_TIMEOUT_MS;

/** The write path over a fake clock, every generator spending its whole
 *  allotted wall — the worst case of an answer and of a failure alike. A
 *  wall of 0 starts nothing, as `generate` does. */
function worstCase(o: Outcomes): {
    spent: number;
    walls: { step: string; wallMs: number }[];
} {
    let t = BEFORE_REGENERATION_MS;
    const budget: RegenerationBudget = {
        walls: WRITE_PATH_WALLS,
        left: () => WRITE_PATH_BUDGET_MS - t,
    };
    const walls: { step: string; wallMs: number }[] = [];
    const step =
        (name: string, answers: boolean) =>
        (wallMs: number): boolean => {
            walls.push({ step: name, wallMs });
            if (!(wallMs > 0)) return false;
            t += wallMs;
            return answers;
        };
    const card: ReplayRow = { oracleId: "o1", name: "Card", state: "stale" };
    let rows: readonly ReplayRow[] = [card];
    let packs = 0;
    let swept = false;
    runRegeneration({
        budget,
        pack: (wallMs) => {
            packs += 1;
            return packs === 1
                ? step("pack1", o.pack1)(wallMs)
                : step("pack2", o.pack2)(wallMs);
        },
        catalogue: () => (swept && o.moved ? "moved" : "fitted"),
        refit: (wallMs) =>
            step(
                swept ? "refit2" : "refit1",
                swept ? o.refit2 : o.refit1
            )(wallMs),
        sweep: () => {
            const result = runDriftSweep({
                head: "abcdef0123",
                budget,
                readRows: () => rows,
                misses: () => new Set(o.misses ? [card.oracleId] : []),
                carry: step("carry", o.carry),
                play: (wallMs) => {
                    const answered = step("play", o.play)(wallMs);
                    if (answered && o.gained)
                        rows = [{ ...card, state: "ready" }];
                    return answered;
                },
                restore: () => {},
                index: step("index", o.index),
                acknowledged: new Set(),
                now: () => t,
                report: () => {},
                warn: () => {},
            });
            swept = true;
            return result;
        },
    });
    return { spent: t, walls };
}

describe("derive:sync's write path spends one budget (issue #11001)", () => {
    it("the budget, the push's worst case and the slack sit under housekeeping's ceiling", () => {
        expect(
            WRITE_PATH_BUDGET_MS +
                pushWorstCaseMs(GIT_NET_TIMEOUT_MS, PUSH_RETRY_BACKOFF_MS) +
                WRITE_PATH_SLACK_MS
        ).toBeLessThanOrEqual(DERIVE_SYNC_TIMEOUT_MS);
    });

    it("pushWorstCaseMs is what pushDerivedCommit spends when every push and fetch hits its deadline", () => {
        let t = 0;
        const git: GitRun = (args, opts) => {
            if (args[0] === "merge-base")
                return { status: 0, stdout: "", stderr: "" };
            t += opts?.timeout ?? 0;
            return { status: null, stdout: "", stderr: "", timedOut: true };
        };
        const pushed = pushDerivedCommit(git, {
            sha: "b".repeat(40),
            head: "a".repeat(40),
            baseBranch: "staging",
            originBase: "origin/staging",
            netTimeoutMs: GIT_NET_TIMEOUT_MS,
            retry: {
                backoffMs: PUSH_RETRY_BACKOFF_MS,
                sleep: (ms) => {
                    t += ms;
                },
            },
        });
        expect(pushed.outcome).toBe("failed");
        expect(t).toBe(
            pushWorstCaseMs(GIT_NET_TIMEOUT_MS, PUSH_RETRY_BACKOFF_MS)
        );
    });

    it("no outcome — every step at its wall, a second refit, an index failed into the carry — spends past the budget", () => {
        const over = everyOutcome()
            .map((o) => ({ o, spent: worstCase(o).spent }))
            .filter((r) => r.spent > WRITE_PATH_BUDGET_MS);
        expect(over).toEqual([]);
    });

    it("the carry and the final pack always get their whole wall: the commit is never starved", () => {
        const starved = everyOutcome().flatMap((o) =>
            worstCase(o)
                .walls.filter(
                    (w) =>
                        (w.step === "carry" &&
                            w.wallMs !== WRITE_PATH_WALLS.carry) ||
                        (w.step === "pack2" &&
                            w.wallMs !== WRITE_PATH_WALLS.pack)
                )
                .map((w) => ({ o, ...w }))
        );
        expect(starved).toEqual([]);
    });

    it("every allotted wall is whole milliseconds on a fractional clock — Bun's spawnSync throws on a fractional timeout", () => {
        // `performance.timeOrigin` is fractional, so `left()` is too.
        const budget: RegenerationBudget = {
            walls: WRITE_PATH_WALLS,
            left: () => WRITE_PATH_BUDGET_MS - 1234.567,
        };
        const walls = [
            allottedWall(budget, WRITE_PATH_WALLS.play, 0),
            allottedWall(
                budget,
                WRITE_PATH_WALLS.play,
                commitReserveMs(WRITE_PATH_WALLS)
            ),
            allottedWall(budget, WRITE_PATH_BUDGET_MS * 2),
        ];
        expect(walls.filter((ms) => !Number.isInteger(ms))).toEqual([]);
        expect(walls.every((ms) => ms > 0)).toBe(true);
    });

    it("a whole-catalogue play (20–40 min measured) keeps twice the slowest of it when the pack and the refit before it ran to their walls", () => {
        let t =
            BEFORE_REGENERATION_MS +
            WRITE_PATH_WALLS.pack +
            WRITE_PATH_WALLS.refit;
        const budget: RegenerationBudget = {
            walls: WRITE_PATH_WALLS,
            left: () => WRITE_PATH_BUDGET_MS - t,
        };
        let played = 0;
        runDriftSweep({
            head: "abcdef0123",
            budget,
            readRows: () => [],
            misses: () => new Set(["o1"]),
            carry: () => true,
            play: (wallMs) => {
                played = wallMs;
                t += wallMs;
                return true;
            },
            restore: () => {},
            index: () => true,
            acknowledged: new Set(),
            now: () => t,
            report: () => {},
            warn: () => {},
        });
        expect(played).toBeGreaterThanOrEqual(2 * 40 * 60_000);
    });
});
