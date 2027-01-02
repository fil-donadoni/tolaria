// Mana abilities that need priority, as standalone Moves (issue #15134,
// `ai/decisionCostMana.ts`).
//
// CR 602.5e — "Activate only as an instant" lets the ability be activated only
// while its controller has priority, so no payment plan ever names it (it pays
// no cost, CR 605.3a). Lion's Eye Diamond, Diamond Lion and Rhystic Cave are
// that shape. The enumerator proposes the activation as a play of its own
// whenever its mana has a spender: now, or once the top of the stack has
// resolved (CR 106.4 — the mana stays in the pool through the step), the
// cards that resolution draws included.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import { enumerateMoves, onlyPassIsLegal } from "../moves";
import type { Move } from "../moves";
import { applyMoveInSearch } from "../search";
import { describeMove } from "../describeMove";
import { buildPositionFromSpec } from "../ai/blade/build";
import { findBladeScenario } from "../ai/blade/registry";
import type { ScenarioSpec } from "../../debugScenarioSpec";
import type { GameState } from "../state";

const WHEEL_LABEL =
    "fast mana: cracks Lion's Eye Diamond in response to its own Wheel of Fortune";

function wheelSpec(): ScenarioSpec {
    const scenario = findBladeScenario(WHEEL_LABEL);
    if (!scenario) throw new Error(`missing blade entry: ${WHEEL_LABEL}`);
    return scenario.spec;
}

function build(
    cards: ScenarioSpec["cards"],
    stack: ScenarioSpec["stack"] = []
): GameState {
    return buildPositionFromSpec(
        { ...wheelSpec(), cards, stack },
        undefined,
        "priority-only mana variant"
    );
}

const me = (state: GameState) => state.players[0];
const defIdOf = (c: { card: unknown }) => (c.card as { id?: string }).id;

function idOf(state: GameState, name: string): string {
    const defId = getCardByName(name).id;
    const found = me(state).battlefield.find((c) => defIdOf(c) === defId);
    if (!found) throw new Error(`${name} is not on my battlefield`);
    return found.id;
}

type StandaloneMove = Extract<Move, { kind: "activate-mana-ability" }>;

function standalone(state: GameState): StandaloneMove[] {
    return enumerateMoves(state, me(state).id).filter(
        (m): m is StandaloneMove => m.kind === "activate-mana-ability"
    );
}

const WHEEL: ScenarioSpec["stack"] = [
    { kind: "spell", name: "Wheel of Fortune", controller: "me" },
];
const OPP_LIBRARY: ScenarioSpec["cards"] = [
    { name: "Plains", owner: "opp", zone: "library", count: 10 },
];
const LED = {
    name: "Lion's Eye Diamond",
    owner: "me",
    zone: "battlefield",
} as const;
const ICY = {
    name: "Icy Manipulator",
    owner: "me",
    zone: "battlefield",
} as const;
const TARGET = {
    name: "Grizzly Bears",
    owner: "opp",
    zone: "battlefield",
} as const;

describe("Lion's Eye Diamond — in response to a spell that replaces the hand (CR 602.5e / 106.4)", () => {
    it("the blade position: offered, for red alone", () => {
        // The deck is known: every card the Wheel draws is a Hill Giant, and
        // the untapped land is an Island, so only red completes a cast.
        const state = buildPositionFromSpec(
            wheelSpec(),
            undefined,
            WHEEL_LABEL
        );
        const moves = standalone(state);
        expect(moves).toHaveLength(1);
        // Index 3 of the five colors is red.
        expect(moves[0]).toMatchObject({
            cardInstanceId: idOf(state, "Lion's Eye Diamond"),
            manaChoiceIndex: 3,
        });
        expect(describeMove(moves[0]!, state)).toBe(
            "{R}{R}{R} from Lion's Eye Diamond"
        );
        expect(onlyPassIsLegal(state, me(state).id)).toBe(false);
    });

    it("only the color the cards it draws need: the move for green alone", () => {
        const state = build(
            [
                LED,
                { name: "Hill Giant", owner: "me", zone: "hand" },
                // Not drawn yet: every library card is the Bears.
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "library",
                    count: 10,
                },
                ...OPP_LIBRARY,
            ],
            WHEEL
        );
        const moves = standalone(state);
        expect(moves).toHaveLength(1);
        // Index 4 of the five colors is green.
        expect(moves[0]).toMatchObject({
            cardInstanceId: idOf(state, "Lion's Eye Diamond"),
            manaChoiceIndex: 4,
        });
        expect(describeMove(moves[0]!, state)).toBe(
            "{G}{G}{G} from Lion's Eye Diamond"
        );
    });

    it("a spender deeper in the library than the draw reaches still counts: the order is hidden", () => {
        const state = build(
            [
                LED,
                { name: "Hill Giant", owner: "me", zone: "hand" },
                { name: "Plains", owner: "me", zone: "library", count: 8 },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "library",
                    position: 8,
                },
                ...OPP_LIBRARY,
            ],
            WHEEL
        );
        const library = me(state).library.map((c) =>
            defIdOf(c) === getCardByName("Grizzly Bears").id ? "B" : "-"
        );
        // The Wheel draws seven: the Bears is not among them.
        expect(library.indexOf("B")).toBeGreaterThanOrEqual(7);
        expect(standalone(state)).toHaveLength(1);
    });

    it("the search pays the whole cost: hand, Diamond, and the mana", () => {
        const state = build(
            [
                LED,
                { name: "Hill Giant", owner: "me", zone: "hand", count: 2 },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "library",
                    count: 10,
                },
                ...OPP_LIBRARY,
            ],
            WHEEL
        );
        const move = standalone(state)[0];
        expect(move).toBeDefined();
        applyMoveInSearch(state, me(state).id, move);
        expect(me(state).hand).toEqual([]);
        expect(me(state).battlefield).toEqual([]);
        expect(me(state).graveyard).toHaveLength(3);
        expect(me(state).manaPool.G).toBe(3);
        expect(state.stack).toHaveLength(1);
        expect(state.priorityPlayerId).toBe(me(state).id);
    });

    it("no spell on the stack and a hand to lose: not offered", () => {
        const state = build([
            LED,
            { name: "Hill Giant", owner: "me", zone: "hand" },
            ...OPP_LIBRARY,
        ]);
        expect(standalone(state)).toEqual([]);
    });
});

describe("Lion's Eye Diamond — an empty hand (CR 602.5e / 605.3a)", () => {
    it("an ability its mana pays for: offered", () => {
        const state = build([LED, ICY, TARGET, ...OPP_LIBRARY]);
        expect(standalone(state)).toHaveLength(5);
        expect(onlyPassIsLegal(state, me(state).id)).toBe(false);
    });

    it("nothing to pay for: not offered", () => {
        const state = build([LED, ...OPP_LIBRARY]);
        expect(standalone(state)).toEqual([]);
    });
});

describe("Diamond Lion — {T}, discard your hand, sacrifice it (CR 602.5e / 302.6)", () => {
    const LION = {
        name: "Diamond Lion",
        owner: "me",
        zone: "battlefield",
    } as const;

    it("an empty hand and an ability to pay for: offered", () => {
        const state = build([LION, ICY, TARGET, ...OPP_LIBRARY]);
        expect(standalone(state).map((m) => m.cardInstanceId)).toEqual(
            Array(5).fill(idOf(state, "Diamond Lion"))
        );
    });

    it("summoning sick: its {T} cannot be paid, not offered", () => {
        const state = build([
            { ...LION, summoningSick: true },
            ICY,
            TARGET,
            ...OPP_LIBRARY,
        ]);
        expect(standalone(state)).toEqual([]);
    });
});

describe("Rhystic Cave — its mana comes from its script (CR 602.5e / 118.12a)", () => {
    const CAVE = {
        name: "Rhystic Cave",
        owner: "me",
        zone: "battlefield",
    } as const;
    const FOREST = {
        name: "Forest",
        owner: "me",
        zone: "battlefield",
    } as const;

    it("a spell its one mana completes: one move, the color asked as it resolves", () => {
        const state = build([
            CAVE,
            FOREST,
            { name: "Grizzly Bears", owner: "me", zone: "hand" },
            ...OPP_LIBRARY,
        ]);
        const moves = standalone(state);
        expect(moves).toEqual([
            {
                kind: "activate-mana-ability",
                cardInstanceId: idOf(state, "Rhystic Cave"),
                abilityId:
                    getCardByName("Rhystic Cave").activatedAbilities![0]!.id,
                scripted: true,
            },
        ]);
        applyMoveInSearch(state, me(state).id, moves[0]!);
        expect(state.pendingChoices?.map((c) => [c.kind, c.playerId])).toEqual([
            ["option-pick", me(state).id],
        ]);
        expect(
            me(state).battlefield.find((c) => c.id === moves[0]!.cardInstanceId)
                ?.isTapped
        ).toBe(true);
    });

    it("nothing its mana completes: not offered", () => {
        const state = build([
            CAVE,
            FOREST,
            { name: "Hill Giant", owner: "me", zone: "hand" },
            ...OPP_LIBRARY,
        ]);
        expect(standalone(state)).toEqual([]);
    });
});
