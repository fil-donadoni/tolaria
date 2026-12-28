// vs-AI difficulty presets (issue #114). Two things to prove: the presets are
// one knob (just budgets — no separate logic), and the ceiling they share
// solves a forced tactic on a fixed seeded scenario. See
// `convex/gre/difficulty.ts`.
//
// `expert` (issue #2790, PRD #2787) amends the first claim: a preset now
// carries a budget AND an opponent-knowledge mode. The budget gradient is
// asserted on the time cap (strictly increasing, expert the top of it); the knowledge axis gets its own describe block below.
import { afterEach, describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import { search } from "../search";
import {
    DIFFICULTIES,
    DIFFICULTY_BUDGETS,
    DIFFICULTY_KNOWS_OPPONENT,
    DIFFICULTY_OFFERED,
    DEFAULT_DIFFICULTY,
    budgetFor,
    isOfferedDifficulty,
    knowsOpponent,
    playedDifficulty,
} from "../difficulty";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const GIANT = getCardByName("Hill Giant").id; // 3/3
const BOLT = getCardByName("Lightning Bolt").id; // R: 3 dmg any target
const MOUNTAIN = getCardByName("Mountain").id;

describe("difficulty presets — one knob (issue #114)", () => {
    it("defines a budget for every difficulty", () => {
        for (const d of DIFFICULTIES) {
            expect(DIFFICULTY_BUDGETS[d]).toBeDefined();
        }
    });

    it("presets differ only by the time cap, strictly increasing", () => {
        const iters = DIFFICULTIES.map(
            (d) => DIFFICULTY_BUDGETS[d].iterations ?? 0
        );
        const times = DIFFICULTIES.map(
            (d) => DIFFICULTY_BUDGETS[d].timeMs ?? 0
        );
        // Monotonic: each step up may search for longer (and no other effort
        // field is set on a preset — `SearchBudget.minIterations` (issue #2685)
        // is left unset here so every preset inherits the same default
        // early-stop behaviour). The iteration ceiling is one for all of them:
        // agreement with the owner is flat past it (issue #14988).
        for (let i = 1; i < iters.length; i++) {
            expect(iters[i]).toBe(iters[0]);
            expect(times[i]).toBeGreaterThan(times[i - 1]);
        }
    });

    it("budgetFor maps a difficulty and falls back to the default for junk", () => {
        expect(budgetFor("expert")).toBe(DIFFICULTY_BUDGETS.expert);
        expect(budgetFor(null)).toBe(DIFFICULTY_BUDGETS[DEFAULT_DIFFICULTY]);
        expect(budgetFor("nonsense")).toBe(
            DIFFICULTY_BUDGETS[DEFAULT_DIFFICULTY]
        );
    });

    it("expert is the default, and the easy preset no longer exists", () => {
        expect(DEFAULT_DIFFICULTY).toBe("expert");
        expect(DIFFICULTIES).toEqual(["medium", "hard", "expert"]);
        expect(budgetFor("easy")).toBe(DIFFICULTY_BUDGETS.expert);
        expect(knowsOpponent("easy")).toBe(true);
    });
});

describe("opponent-knowledge mode — the second axis (issue #2790, PRD #2787)", () => {
    it("knowsOpponent maps a difficulty and falls back to the default for junk", () => {
        expect(knowsOpponent("expert")).toBe(true);
        expect(knowsOpponent(null)).toBe(
            DIFFICULTY_KNOWS_OPPONENT[DEFAULT_DIFFICULTY]
        );
        expect(knowsOpponent("nonsense")).toBe(
            DIFFICULTY_KNOWS_OPPONENT[DEFAULT_DIFFICULTY]
        );
    });
});

describe("levels switched off play expert (issue #10113)", () => {
    // Owner ruling, issue #10027: below `expert` the Bot is not worth playing.
    // The presets keep their shape; only `expert` is offered, and a game
    // stored at another level plays at `expert`'s budget and knowledge mode.
    const restore = { ...DIFFICULTY_OFFERED };
    const restoreKnows = { ...DIFFICULTY_KNOWS_OPPONENT };
    afterEach(() => {
        Object.assign(DIFFICULTY_OFFERED, restore);
        Object.assign(DIFFICULTY_KNOWS_OPPONENT, restoreKnows);
    });

    it("offers expert alone", () => {
        expect(DIFFICULTIES.filter(isOfferedDifficulty)).toEqual(["expert"]);
        expect(playedDifficulty(DEFAULT_DIFFICULTY)).toBe(DEFAULT_DIFFICULTY);
    });

    it.each(["medium", "hard"] as const)(
        "a game stored at %s plays at expert's budget",
        (stored) => {
            expect(playedDifficulty(stored)).toBe("expert");
            expect(budgetFor(stored)).toBe(DIFFICULTY_BUDGETS.expert);
        }
    );

    it("a game stored at a level switched off reads expert's knowledge mode", () => {
        DIFFICULTY_KNOWS_OPPONENT.hard = false;
        expect(knowsOpponent("hard")).toBe(DIFFICULTY_KNOWS_OPPONENT.expert);
        expect(knowsOpponent("hard")).toBe(true);
    });

    it("a level switched back on plays its own budget", () => {
        DIFFICULTY_OFFERED.hard = true;
        expect(budgetFor("hard")).toBe(DIFFICULTY_BUDGETS.hard);
        expect(isOfferedDifficulty("hard")).toBe(true);
    });

    it("only an offered level parses as a choice; prototype keys are junk", () => {
        expect(isOfferedDifficulty("expert")).toBe(true);
        expect(isOfferedDifficulty("medium")).toBe(false);
        expect(isOfferedDifficulty("toString")).toBe(false);
        expect(isOfferedDifficulty(3)).toBe(false);
        expect(budgetFor("toString")).toBe(DIFFICULTY_BUDGETS.expert);
    });
});

describe("difficulty — the presets' ceiling solves a forced tactic (issue #114)", () => {
    // Survive-lethal: p1 attacks with a lethal 3/3 and p2 (the bot) sits at 3
    // life with a Bolt + an untapped Mountain and no blocker. The ONLY survival
    // is to Bolt the attacker; passing is death (a huge negative for the bot, so
    // the engine's evaluation reads this cleanly and monotonically). A deep search
    // finds the response reliably.
    const creature = (cardId: string, controllerId: string, id: string) =>
        makeInstance(cardId, {
            controllerId,
            ownerId: controllerId,
            id,
            isSummoningSick: false,
        });
    const land = (controllerId: string, id: string) =>
        makeInstance(MOUNTAIN, { controllerId, ownerId: controllerId, id });
    const bolt = (controllerId: string, id: string) =>
        makeInstance(BOLT, {
            controllerId,
            ownerId: controllerId,
            id,
            zone: "hand",
        });

    const makePos = () =>
        makeState({
            phase: "DECLARE_ATTACKERS",
            activePlayerId: "p1",
            priorityPlayerId: "p2",
            players: [
                makePlayer("p1", {
                    life: 6,
                    battlefield: [
                        {
                            ...creature(GIANT, "p1", "ogre"),
                            isAttacking: true,
                            isTapped: true,
                        },
                    ],
                }),
                makePlayer("p2", {
                    life: 3,
                    hand: [bolt("p2", "b")],
                    battlefield: [land("p2", "m")],
                }),
            ],
            combat: {
                attackerIds: ["ogre"],
                confirmed: true,
                blockerAssignments: {},
                blockersConfirmed: false,
            },
        });

    // Iteration-only budgets (drop the preset's wall-clock bound so the test is
    // deterministic regardless of CI speed); the relative effort is the preset's.
    const itersOnly = (n: number) => ({ iterations: n });
    const EXPERT = itersOnly(DIFFICULTY_BUDGETS.expert.iterations ?? 1);

    const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

    const survives = (budget: { iterations: number }, seed: number) => {
        const move = search(makePos(), "p2", budget, seed);
        return move?.kind === "cast-spell" && move.targets[0]?.id === "ogre";
    };

    // Expert, the level that is played, reads the forced response every time
    // (the presets share its iteration ceiling, issue #14988). Split per seed (issue #5477)
    // so no single case carries the whole seed loop.
    it.each(SEEDS)(
        "the expert preset survives the lethal attack (seed %i)",
        (seed) => {
            expect(survives(EXPERT, seed)).toBe(true);
        }
    );
});
