// CR 603.4 + CR 109.5 — an intervening "if" is checked as the ability triggers
// and again as it resolves, and at that second check "you" is still the
// ABILITY's controller, fixed as it triggered (CR 603.3a), not whoever controls
// the source now. Each board fires a real end-step trigger through
// `advancePhase`, hands the source to the opponent with the ability on the
// stack, and resolves it through `resolveTopOfStack`.

import { describe, expect, it } from "vitest";
import { makeInstance, makePlayer, makeState } from "./setup.helper";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { advancePhase } from "../../gre/phases";
import { withTemporaryDefinition } from "../registry";
import type { ExpandedCardDefinition } from "../types";
import type { TriggerCondition } from "../compiledTriggers";

const SOURCE_ID = "test-only-intervening-if-source";
const LAND_ID = "test-only-intervening-if-land";

const LAND: ExpandedCardDefinition = {
    id: LAND_ID,
    rarity: "common",
    name: "Test Intervening-If Land",
    oracleText: "",
    manaCost: {},
    types: ["Land"],
};

/** "At the beginning of your end step, if <condition>, each opponent loses 1
 *  life." — Lunar Convocation's first line when `condition` is its own. */
function source(condition: TriggerCondition): ExpandedCardDefinition {
    return {
        id: SOURCE_ID,
        rarity: "common",
        name: "Test Intervening-If Source",
        oracleText: "",
        manaCost: { W: 1, B: 1 },
        types: ["Enchantment"],
        triggerDescriptors: [
            {
                id: "test-only-end-step",
                oracleText: "",
                head: { kind: "phase", phase: "END_STEP", scope: "your" },
                condition,
                effects: [{ op: "loseLife", player: "opponent", amount: 1 }],
            },
        ],
    } as unknown as ExpandedCardDefinition;
}

function board(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "POSTCOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(SOURCE_ID, {
                        id: "source",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

/** Into p1's end step: the trigger is checked and goes on the stack. */
function reachEndStep(state: GameState): void {
    advancePhase(state);
    expect(state.phase).toBe("END_STEP");
    expect(state.stack).toHaveLength(1);
}

/** p2 gains control of the source in response. */
function stealSource(state: GameState): void {
    const [p1, p2] = state.players;
    const at = p1!.battlefield.findIndex((c) => c.id === "source");
    const [card] = p1!.battlefield.splice(at, 1);
    card!.controllerId = "p2";
    p2!.battlefield.push(card!);
}

function lifeOfP2After(
    condition: TriggerCondition,
    arrange: (state: GameState) => void,
    steal: boolean
): number {
    let life = Number.NaN;
    withTemporaryDefinition(LAND, () =>
        withTemporaryDefinition(source(condition), () => {
            const state = board();
            arrange(state);
            reachEndStep(state);
            if (steal) stealSource(state);
            resolveTopOfStack(state);
            life = state.players[1]!.life;
        })
    );
    return life;
}

function lands(count: number, controllerId: string) {
    return Array.from({ length: count }, (_, i) =>
        makeInstance(LAND_ID, {
            id: `${controllerId}-land-${i}`,
            controllerId,
            ownerId: controllerId,
        })
    );
}

const FAMILIES: {
    name: string;
    condition: TriggerCondition;
    arrange: (state: GameState) => void;
}[] = [
    {
        // Lunar Convocation: p1 gained 3 life this turn, p2 gained none.
        name: "a player's turn record (you gained life this turn)",
        condition: {
            kind: "life-changed-this-turn",
            player: "you",
            directions: ["gained"],
            combine: "any",
        } as TriggerCondition,
        arrange: (state) => {
            state.lifeGainedThisTurn = { p1: 3 };
        },
    },
    {
        name: "a zone count (seven or more cards in your graveyard)",
        condition: { kind: "graveyard-count", atLeast: 7 },
        arrange: (state) => {
            state.players[0]!.graveyard = Array.from({ length: 7 }, (_, i) =>
                makeInstance(LAND_ID, { id: `gy-${i}` })
            );
        },
    },
    {
        name: "permanents controlled (you control three or more lands)",
        condition: {
            kind: "controls",
            filter: { types: ["Land"] },
            atLeast: 3,
        } as TriggerCondition,
        arrange: (state) => {
            state.players[0]!.battlefield.push(...lands(3, "p1"));
        },
    },
    {
        name: "a comparison (an opponent controls more lands than you)",
        condition: {
            kind: "controls-more",
            subject: { kind: "opponent" },
            than: "you",
            filter: { types: ["Land"] },
        } as TriggerCondition,
        arrange: (state) => {
            state.players[1]!.battlefield.push(...lands(2, "p2"));
        },
    },
    {
        // The count reads every player; "an opponent" is the filter's own
        // relation to "you", decided inside the count.
        name: "a filter relative to you (an opponent controls a land)",
        condition: {
            kind: "controls",
            player: "any-player",
            filter: { types: ["Land"], controllerRelation: "opponents" },
            atLeast: 1,
        } as TriggerCondition,
        arrange: (state) => {
            state.players[1]!.battlefield.push(...lands(1, "p2"));
        },
    },
];

describe("intervening-if re-check reads the ability's controller (CR 603.4, CR 109.5)", () => {
    it.each(FAMILIES)(
        "$name: the source stolen in response, p2 still loses 1",
        ({ condition, arrange }) => {
            expect(lifeOfP2After(condition, arrange, false)).toBe(19);
            expect(lifeOfP2After(condition, arrange, true)).toBe(19);
        }
    );
});
