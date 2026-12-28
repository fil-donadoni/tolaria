// A target bounded by the life its controller gained this turn (issue #14352):
// "return target creature card with mana value X or less from your graveyard
// to the battlefield, where X is the amount of life you gained this turn"
// (Moseo, Vein's New Dean; Celestine, the Living Saint; Rodolf Duskbringer).
// The tally is read as the triggered ability's target is chosen (CR 603.3d)
// and again as it resolves (CR 608.2b).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { finalizeTargetSelection } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { activateAbilityOnState } from "../activation";
import { resolveTopOfStack, type GameState } from "../state";

const SOURCE_ID = "test-14352-font";
const ABILITY_ID = "font-ability";

/** The bound on a reflexive triggered ability (CR 603.12), the shape Rodolf
 *  prints, behind a life gain the same ability makes. */
const FONT: CardDefinition = {
    id: SOURCE_ID,
    name: "Life Font",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Artifact"],
    activatedAbilities: [
        {
            id: ABILITY_ID,
            cost: { tap: true },
            useStack: true,
            oracleText:
                "{T}: You gain 2 life. When you do, return target creature card with mana value X or less from your graveyard to the battlefield, where X is the amount of life you gained this turn.",
            effects: [
                { op: "gainLife", player: "controller", amount: 2 },
                {
                    op: "reflexiveTrigger",
                    oracleText:
                        "When you do, return target creature card with mana value X or less from your graveyard to the battlefield, where X is the amount of life you gained this turn.",
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        mvFilter: {
                            max: { lifeGainedThisTurn: "controller" },
                        },
                        zone: "graveyard",
                        controller: "you",
                    },
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "battlefield",
                        },
                    ],
                },
            ],
        },
    ],
};

const creature = (id: string, generic: number) => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { X: generic, B: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
    });
    return id;
};
const MV2 = creature("test-14352-mv2", 1);
const MV3 = creature("test-14352-mv3", 2);
const MV4 = creature("test-14352-mv4", 3);

/** Activates the font with `gainedBefore` life already gained this turn, and
 *  resolves the ability: its reflexive trigger is then choosing a target. */
function activate(gainedBefore: number): GameState {
    const card = (def: string, id: string) =>
        makeInstance(def, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(SOURCE_ID, { id: "font", controllerId: "p1" }),
                ],
                graveyard: [
                    card(MV2, "two"),
                    card(MV3, "three"),
                    card(MV4, "four"),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    if (gainedBefore > 0) state.lifeGainedThisTurn = { p1: gainedBefore };
    activateAbilityOnState(state, {
        playerId: "p1",
        cardInstanceId: "font",
        abilityId: ABILITY_ID,
    });
    resolveTopOfStack(state);
    return state;
}

function choose(state: GameState, id: string): void {
    state.pendingTarget!.selected = [
        { type: "graveyard-card", id, playerId: "p1" } as never,
    ];
    finalizeTargetSelection(
        state,
        state.pendingTarget!,
        state.pendingTarget!.playerId
    );
}

const onBattlefield = (state: GameState, id: string) =>
    state.players[0]!.battlefield.some((c) => c.id === id);

describe("a mana value bounded by the life gained this turn (CR 119.3, CR 603.3d, issue #14352)", () => {
    it("reads the whole tally as the target is chosen, earlier gains included", () => {
        withTemporaryDefinition(FONT, () => {
            const state = activate(1);
            expect(state.pendingTarget?.mvFilter).toEqual({ max: 3 });
            // The client reads the bound as a plain number.
            expect(
                projectPublicState(state, 1, "p1").pendingTarget?.mvFilter
            ).toEqual({ max: 3 });
        });
    });

    it("a card within the tally returns to the battlefield", () => {
        withTemporaryDefinition(FONT, () => {
            const state = activate(1);
            choose(state, "three");
            resolveTopOfStack(state);
            expect(onBattlefield(state, "three")).toBe(true);
        });
    });

    it("re-reads the tally at resolution: a smaller one makes the target illegal (CR 608.2b)", () => {
        withTemporaryDefinition(FONT, () => {
            const state = activate(1);
            choose(state, "three");
            state.lifeGainedThisTurn = { p1: 2 };
            resolveTopOfStack(state);
            expect(onBattlefield(state, "three")).toBe(false);
            expect(state.players[0]!.graveyard.map((c) => c.id)).toContain(
                "three"
            );
        });
    });
});
