// CR 106.4 / 601.2h (issue #12100) — inside the search, mana already floating
// in the pool pays AT MOST ONCE per branch.
//
// A pool unit is a zero-tap source in the planner, so it leaves no tap-plan
// entry. Until this issue nothing else recorded it either, and the search's
// coarse payment (`applyTapPlanInSearch`) had nothing to charge: a pool-funded
// activation was free and endlessly repeatable in-tree. With Sensei's Divining
// Top on the battlefield and `{C}{C}` floating, the Bot spun the look on the
// same three-card library until its real lands ran out. The plan now records
// the floating units it draws (`poolDraw`) and the search debits them, exactly
// as a tapped source stays tapped.
import { describe, expect, it } from "vitest";
import type { GameState } from "../../state";
import { enumerateMoves, type Move } from "../../moves";
import { applyMoveInSearch } from "../../search";
import { applyMoveForSearch } from "../../applyMove";
import { cloneGameState } from "../../clone";
import { buildBladeState } from "../blade/runner";
import type { BladeScenario } from "../blade/types";
import { tryGetDefinition } from "../../../cards";
import { chooseManaSpendOrder } from "../../paymentPicks";

const TOP = "Sensei's Divining Top";
const TOP_LOOK = "senseis-divining-top-scry";

function build(spec: BladeScenario["spec"]): GameState {
    return buildBladeState({
        label: "floating-pool-debit-unit",
        spec,
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [{ kind: "pass" }] },
    });
}

function me(state: GameState): string {
    return state.players[0].id;
}

function seat(state: GameState) {
    return state.players[0];
}

function cardName(state: GameState, id: string): string | undefined {
    for (const p of state.players) {
        const card = p.battlefield.find((c) => c.id === id);
        if (card) {
            return tryGetDefinition((card.card as { id?: string }).id ?? "")
                ?.name;
        }
    }
    return undefined;
}

function topLooks(
    state: GameState
): Extract<Move, { kind: "activate-ability" }>[] {
    return enumerateMoves(state, me(state)).filter(
        (m): m is Extract<Move, { kind: "activate-ability" }> =>
            m.kind === "activate-ability" &&
            m.abilityId === TOP_LOOK &&
            cardName(state, m.cardInstanceId) === TOP
    );
}

/** Give the seat priority again (CR 117.3c) after an applier passed it on. */
function holdPriority(state: GameState): void {
    state.priorityPlayerId = me(state);
    state.passCount = 0;
}

/** The same world with one more floating {C}: the control that the seat
 *  CAN activate there, so an empty enumeration is about the mana. */
function stillPayable(state: GameState): GameState {
    const copy = cloneGameState(state);
    const pool = seat(copy).manaPool;
    pool.C = (pool.C ?? 0) + 1;
    return copy;
}

/** Top, a three-card library, nothing to tap: only the floating mana pays. */
function topOnFloatingMana(
    pool: Pick<
        NonNullable<BladeScenario["spec"]>,
        "manaPool" | "restrictedMana"
    >
): GameState {
    return build({
        cards: [{ name: TOP, owner: "me", zone: "battlefield" }],
        phase: "PRECOMBAT_MAIN",
        turn: 21,
        landCount: 0,
        libraryCount: 3,
        ...pool,
    });
}

describe("floating mana pays once per search branch (CR 106.4, issue #12100)", () => {
    it("the plan records the floating unit a pool-funded activation draws", () => {
        const state = topOnFloatingMana({ manaPool: { me: { C: 1 } } });
        const [look] = topLooks(state);
        expect(look).toBeDefined();
        // No permanent pays it, so the taps are empty and the pool leg is the
        // only trace of the payment.
        expect(look.tapPlan).toHaveLength(0);
        expect(look.tapPlan.poolDraw).toEqual([{ color: "C" }]);
    });

    it("a pool-funded activation is affordable once in a branch, not a second time", () => {
        const state = topOnFloatingMana({ manaPool: { me: { C: 1 } } });
        const [look] = topLooks(state);
        expect(look).toBeDefined();

        const tree = cloneGameState(state);
        applyMoveInSearch(tree, me(tree), look);
        expect(seat(tree).manaPool.C ?? 0).toBe(0);
        // CR 117.3c — the activating player receives priority with its look on
        // the stack. Handed back explicitly (the applier auto-passes it), so
        // the empty enumeration below is a verdict on the payment, not on who
        // may act — `stillPayable` proves the enumeration is not empty anyway.
        holdPriority(tree);
        expect(topLooks(tree)).toHaveLength(0);
        expect(topLooks(stillPayable(tree))).toHaveLength(1);

        // The greedy 1-ply sandbox pays through the same authority.
        const greedy = applyMoveForSearch(state, me(state), look);
        expect(seat(greedy).manaPool.C ?? 0).toBe(0);
    });

    it("two floating mana fund exactly two activations in one branch", () => {
        const state = topOnFloatingMana({ manaPool: { me: { C: 2 } } });
        const tree = cloneGameState(state);
        const [first] = topLooks(tree);
        applyMoveInSearch(tree, me(tree), first);
        expect(seat(tree).manaPool.C).toBe(1);
        holdPriority(tree);
        const [second] = topLooks(tree);
        expect(second).toBeDefined();
        applyMoveInSearch(tree, me(tree), second);
        expect(seat(tree).manaPool.C ?? 0).toBe(0);
        holdPriority(tree);
        expect(topLooks(tree)).toHaveLength(0);
    });

    it("an unrestricted rider unit (CR 106.6) is debited from its own bucket", () => {
        const state = topOnFloatingMana({
            restrictedMana: {
                me: [{ color: "R", amount: 1, persistsUntil: "end-of-combat" }],
            },
        });
        const [look] = topLooks(state);
        expect(look).toBeDefined();
        expect(look.tapPlan.poolDraw).toEqual([
            { color: "R", restrictedIndex: 0 },
        ]);
        const tree = cloneGameState(state);
        applyMoveInSearch(tree, me(tree), look);
        expect(seat(tree).restrictedMana ?? []).toHaveLength(0);
        holdPriority(tree);
        expect(topLooks(tree)).toHaveLength(0);
    });
    // CR 601.2g — once the pool is debited, WHICH floating unit a generic pip
    // spends decides what the rest of the branch can cast. The live Bot gives
    // up the colour its other hand spells need least (`chooseManaSpendOrder`),
    // so the plan draws that one too; drawing the first unit instead stranded
    // a held counterspell's {U} in-tree.
    it("a generic pip spends the floating colour the live payer gives up", () => {
        const pool = { manaPool: { me: { U: 1, C: 1 } } };
        const holdingBlue = build({
            cards: [
                { name: TOP, owner: "me", zone: "battlefield" },
                { name: "Stifle", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 21,
            landCount: 0,
            libraryCount: 3,
            ...pool,
        });
        const [look] = topLooks(holdingBlue);
        expect(look).toBeDefined();
        expect(look.tapPlan.poolDraw).toEqual([{ color: "C" }]);
        expect(
            chooseManaSpendOrder({
                generic: 1,
                candidateColors: ["U", "C"],
                poolCounts: { U: 1, C: 1 },
                colorUsefulness: { U: 1 },
            })
        ).toEqual(["C"]);
        const tree = cloneGameState(holdingBlue);
        applyMoveInSearch(tree, me(tree), look);
        expect(seat(tree).manaPool.U).toBe(1);
        expect(seat(tree).manaPool.C ?? 0).toBe(0);

        // Control: with no hand spell asking for {U}, the tie falls to the
        // canonical W,U,B,R,G,C order, as it does live.
        const [bare] = topLooks(topOnFloatingMana(pool));
        expect(bare.tapPlan.poolDraw).toEqual([{ color: "U" }]);
    });
});
