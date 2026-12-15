// The `card-left-your-graveyard-this-turn` trigger condition (ADR 0182 §3):
// "At the beginning of each end step, if a card left your graveyard this turn"
// — Gau, Feral Youth.
//
// CR 603.4 — an intervening "if": checked as the end step begins and again as
// the ability resolves. It reads the ability controller's own per-turn tally
// of graveyard departures. The cases drive the EXPANDED ability: the
// descriptor goes through `expandCompiledTriggers`, a card really leaves the
// graveyard (`moveCard`), and the real trigger scan (`collectTriggers`) says
// whether the ability fires.

import { describe, expect, it } from "vitest";
import { moveCard, type GameState } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { expandCompiledTriggers } from "../compiledTriggers";
import {
    getCardByName,
    getDefinition,
    withTemporaryDefinition,
} from "../index";
import type { ExpandedCardDefinition, GameEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const BEARS_ID = getCardByName("Grizzly Bears")!.id;
const WATCHER_ID = "test-12794-graveyard-departure-watcher";
const ABILITY_ID = "test-12794-graveyard-departure";
const SOURCE = "src";

/** One card carrying the condition behind "each end step", expanded. */
const WATCHER: ExpandedCardDefinition = expandCompiledTriggers({
    ...getDefinition(BEARS_ID),
    id: WATCHER_ID,
    name: "Graveyard Departure Watcher",
    triggerDescriptors: [
        {
            id: ABILITY_ID,
            oracleText: "test graveyard-departure condition",
            head: { kind: "phase", phase: "END_STEP", scope: "each" },
            condition: { kind: "card-left-your-graveyard-this-turn" },
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
});

const endStep = (activePlayerId: string): GameEvent => ({
    type: "PHASE_BEGIN",
    phase: "END_STEP",
    activePlayerId,
});

/** p1 controls the watcher; each player has one card in their graveyard. */
function board(): GameState {
    const buried = (id: string, playerId: string) =>
        makeInstance(BEARS_ID, {
            id,
            controllerId: playerId,
            ownerId: playerId,
            zone: "graveyard",
        });
    return makeState({
        phase: "END_STEP",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(WATCHER_ID, {
                        id: SOURCE,
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
                graveyard: [buried("mine", "p1")],
            }),
            makePlayer("p2", { graveyard: [buried("theirs", "p2")] }),
        ],
    });
}

function firings(state: GameState, activePlayerId: string): number {
    return collectTriggers(state, [endStep(activePlayerId)]).filter(
        (item) => item.triggeredAbilityId === ABILITY_ID
    ).length;
}

describe("card-left-your-graveyard-this-turn condition (CR 603.4)", () => {
    it("fires at the end step once a card left the controller's graveyard", () => {
        withTemporaryDefinition(WATCHER, () => {
            const state = board();
            moveCard(state.players[0], "mine", "graveyard", "exile", state);
            expect(firings(state, "p1")).toBe(1);
        });
    });

    it("does not fire when no card left it", () => {
        withTemporaryDefinition(WATCHER, () => {
            expect(firings(board(), "p1")).toBe(0);
        });
    });

    it("'your' is the ability's controller: not the opponent's graveyard, and not the player whose end step it is (CR 109.5)", () => {
        withTemporaryDefinition(WATCHER, () => {
            const theirs = board();
            moveCard(theirs.players[1], "theirs", "graveyard", "exile", theirs);
            expect(firings(theirs, "p1")).toBe(0);
            expect(firings(theirs, "p2")).toBe(0);
            const mine = board();
            moveCard(mine.players[0], "mine", "graveyard", "exile", mine);
            expect(firings(mine, "p2")).toBe(1);
        });
    });

    it("is checked again as the ability resolves, and fails closed with no state", () => {
        withTemporaryDefinition(WATCHER, () => {
            const recheck = WATCHER.triggeredAbilities!.find(
                (a) => a.id === ABILITY_ID
            )!.interveningIf;
            expect(recheck).toBeDefined();
            const state = board();
            const self = state.players[0].battlefield[0]!;
            expect(recheck!(endStep("p1"), self, state)).toBe(false);
            moveCard(state.players[0], "mine", "graveyard", "exile", state);
            expect(recheck!(endStep("p1"), self, state)).toBe(true);
            expect(recheck!(endStep("p1"), self, undefined)).toBe(false);
        });
    });
});
