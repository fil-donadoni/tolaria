// Decision-cost mana abilities as standalone Moves (issue #3990,
// `ai/decisionCostMana.ts`).
//
// CR 605.1a — "Sacrifice a creature: Add {C}{C}." is a mana ability: no
// target, it adds mana. CR 605.3a / 605.3b — it may be activated whenever its
// controller holds priority and resolves at once, off the stack. Its cost gives
// up a CHOSEN creature (CR 701.21a), so the planner never spends it on the
// player's behalf; the enumerator proposes the activation as a play of its own,
// carrying the victim, whenever the mana it adds has a spender.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import { enumerateMoves, onlyPassIsLegal } from "../moves";
import type { Move } from "../moves";
import { applyMoveForSearch } from "../applyMove";
import { applyMoveInSearch } from "../search";
import { evaluateBreakdown } from "../evaluate";
import { buildPositionFromSpec } from "../ai/blade/build";
import {
    bladeScenarioAtSeed,
    bladeScenarioSeeds,
    runBladeScenario,
} from "../ai/blade/runner";
import type { BladeScenario } from "../ai/blade/types";
import type { ScenarioSpec } from "../../debugScenarioSpec";
import type { GameState } from "../state";
import { positionNamed } from "../ai/blade/__tests__/mechanismBoards.helper";

const LETHAL_LABEL =
    "decision-cost mana: converts two creatures into a lethal Lava Axe (#3990)";
const THROWAWAY_LABEL =
    "decision-cost mana: does NOT convert two creatures into a five-damage Lava Axe at 20 life (#3990)";

function entry(label: string): BladeScenario {
    const found = positionNamed(label);
    if (!found) throw new Error(`missing blade entry: ${label}`);
    return found;
}

function build(label: string): GameState {
    const scenario = entry(label);
    return buildPositionFromSpec(scenario.spec, scenario.setup, label);
}

/** The lethal entry's board with its card list replaced. */
function buildWith(cards: ScenarioSpec["cards"]): GameState {
    const scenario = entry(LETHAL_LABEL);
    return buildPositionFromSpec(
        { ...scenario.spec, cards },
        scenario.setup,
        "decision-cost mana variant"
    );
}

const me = (state: GameState) => state.players[0];
const defIdOf = (c: { card: unknown }) => (c.card as { id?: string }).id;

function idsOf(state: GameState, name: string): string[] {
    const defId = getCardByName(name).id;
    return me(state)
        .battlefield.filter((c) => defIdOf(c) === defId)
        .map((c) => c.id);
}

function standalone(moves: Move[]) {
    return moves.filter((m) => m.kind === "activate-mana-ability");
}

const ALTAR = getCardByName("Ashnod's Altar");
const ALTAR_MANA = ALTAR.activatedAbilities![0].id;

describe("decision-cost mana — enumeration (CR 605.1a / 605.3a)", () => {
    it("Ashnod's Altar beside creatures and a spell only its mana reaches: the activation is a move", () => {
        const state = build(LETHAL_LABEL);
        const moves = standalone(enumerateMoves(state, me(state).id));
        expect(moves).toEqual([
            {
                kind: "activate-mana-ability",
                cardInstanceId: idsOf(state, "Ashnod's Altar")[0],
                abilityId: ALTAR_MANA,
            },
        ]);
        // CR 605.3a — the forced-pass proof agrees there is a move.
        expect(onlyPassIsLegal(state, me(state).id)).toBe(false);
    });

    it("distinguishable victims: one move per victim, each naming it", () => {
        const state = buildWith([
            { name: "Ashnod's Altar", owner: "me", zone: "battlefield" },
            { name: "Mountain", owner: "me", zone: "battlefield" },
            {
                name: "Grizzly Bears",
                owner: "me",
                zone: "battlefield",
                summoningSick: true,
            },
            {
                name: "Hill Giant",
                owner: "me",
                zone: "battlefield",
                summoningSick: true,
            },
            { name: "Lava Axe", owner: "me", zone: "hand" },
        ]);
        const victims = standalone(enumerateMoves(state, me(state).id))
            .map((m) =>
                m.kind === "activate-mana-ability"
                    ? m.costPicks?.sacrificeIds
                    : undefined
            )
            .sort();
        expect(victims).toEqual(
            [
                [idsOf(state, "Grizzly Bears")[0]],
                [idsOf(state, "Hill Giant")[0]],
            ].sort()
        );
    });

    it("no spender — the hand holds nothing the conversion pays for: no move", () => {
        const state = buildWith([
            { name: "Ashnod's Altar", owner: "me", zone: "battlefield" },
            { name: "Mountain", owner: "me", zone: "battlefield" },
            {
                name: "Grizzly Bears",
                owner: "me",
                zone: "battlefield",
                count: 2,
                summoningSick: true,
            },
            // {4}{G}{G} needs green the Altar's colourless cannot make.
            { name: "Craw Wurm", owner: "me", zone: "hand" },
        ]);
        expect(standalone(enumerateMoves(state, me(state).id))).toEqual([]);
    });

    it("an Altar with nothing to sacrifice is no option: the forced-pass proof still holds", () => {
        const state = buildWith([
            { name: "Ashnod's Altar", owner: "me", zone: "battlefield" },
            { name: "Mountain", owner: "me", zone: "battlefield" },
            { name: "Lava Axe", owner: "me", zone: "hand" },
        ]);
        expect(standalone(enumerateMoves(state, me(state).id))).toEqual([]);
        expect(onlyPassIsLegal(state, me(state).id)).toBe(true);
    });

    it("a plain land and a Mox are still funded by the planner, never proposed", () => {
        const state = buildWith([
            { name: "Mountain", owner: "me", zone: "battlefield" },
            { name: "Mox Ruby", owner: "me", zone: "battlefield" },
            { name: "Gray Ogre", owner: "me", zone: "hand" },
            { name: "Lava Axe", owner: "me", zone: "hand" },
        ]);
        expect(standalone(enumerateMoves(state, me(state).id))).toEqual([]);
    });

    it("the filtered-discard shape: one move per distinct hand card it can discard", () => {
        const state = buildWith([
            { name: "Skirge Familiar", owner: "me", zone: "battlefield" },
            { name: "Swamp", owner: "me", zone: "battlefield" },
            // Drudge Skeletons {1}{B} — the Swamp plus one discard.
            { name: "Drudge Skeletons", owner: "me", zone: "hand" },
            { name: "Lava Axe", owner: "me", zone: "hand" },
        ]);
        const hand = me(state).hand;
        const moves = standalone(enumerateMoves(state, me(state).id));
        expect(moves.length).toBeGreaterThan(0);
        for (const m of moves) {
            if (m.kind !== "activate-mana-ability") continue;
            expect(m.abilityId).toBe(
                getCardByName("Skirge Familiar").activatedAbilities![0].id
            );
            expect(m.costPicks?.discardIds).toHaveLength(1);
            expect(hand.some((c) => c.id === m.costPicks!.discardIds![0])).toBe(
                true
            );
            // CR 701.9a — the search discards the card it names and adds {B}.
            const discarded = m.costPicks!.discardIds![0];
            const next = me(applyMoveForSearch(state, me(state).id, m));
            expect(next.hand.some((c) => c.id === discarded)).toBe(false);
            expect(next.graveyard.some((c) => c.id === discarded)).toBe(true);
            expect(next.manaPool.B).toBe(1);
        }
    });
});

describe("decision-cost mana — search application (CR 605.3b)", () => {
    it("both appliers pay the sacrifice, add {C}{C} and keep priority, with no stack item", () => {
        const state = build(LETHAL_LABEL);
        const bot = me(state).id;
        const move = standalone(enumerateMoves(state, bot))[0];
        const bears = idsOf(state, "Grizzly Bears");

        const forSearch = applyMoveForSearch(state, bot, move);
        const inSearch = structuredClone(state);
        applyMoveInSearch(inSearch, bot, move);

        for (const next of [forSearch, inSearch]) {
            const seat = me(next);
            expect(seat.manaPool.C).toBe(2);
            expect(next.stack).toHaveLength(0);
            expect(next.priorityPlayerId).toBe(bot);
            const left = bears.filter((id) =>
                seat.battlefield.some((c) => c.id === id)
            );
            expect(left).toHaveLength(1);
            expect(seat.graveyard.map((c) => c.id)).toContain(
                bears.find((id) => !left.includes(id))
            );
            // The Altar has no {T}: it is still untapped.
            expect(
                seat.battlefield.find(
                    (c) => c.id === idsOf(state, "Ashnod's Altar")[0]
                )?.isTapped
            ).toBe(false);
        }
    });

    it("the Altar stays untapped, so the evaluator's mana-source weight for it is the same on both sides of the decision", () => {
        const state = build(LETHAL_LABEL);
        const bot = me(state).id;
        const move = standalone(enumerateMoves(state, bot))[0];
        const before = evaluateBreakdown(state, bot);
        const after = evaluateBreakdown(
            applyMoveForSearch(state, bot, move),
            bot
        );
        expect(after.self.mana).toBe(before.self.mana);
    });
});

function seedRows(labels: string[]): [string, number][] {
    return labels.flatMap((label) =>
        bladeScenarioSeeds(entry(label)).map((seed): [string, number] => [
            label,
            seed,
        ])
    );
}

describe("decision-cost mana — blade discriminating pair", () => {
    it.each(seedRows([LETHAL_LABEL, THROWAWAY_LABEL]))(
        "%s (seed %i)",
        (label, seed) => {
            const result = runBladeScenario(
                bladeScenarioAtSeed(entry(label), seed)
            );
            expect(result.ok, result.failureMessage).toBe(true);
        }
    );
});
