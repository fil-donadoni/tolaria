// An "at the beginning of" head that functions from the graveyard behind an
// intervening "if" — "At the beginning of your end step, if you gained 3 or
// more life this turn, return this card from your graveyard to the
// battlefield tapped." (Silversmote Ghoul).
//
// CR 113.6m — an ability whose effect moves its object out of a zone functions
// only in that zone. CR 603.4 — the intervening "if" is checked as the end step
// begins and again as the ability resolves; it reads the ability controller's
// own life gained this turn. Every case drives the EXPANDED descriptor through
// the real trigger scan (`collectTriggers`) and the real stack resolution.

import { describe, expect, it } from "vitest";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { expandCompiledTriggers } from "../compiledTriggers";
import { getDefinition, withTemporaryDefinition } from "../index";
import type { GameEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

// Grizzly Bears, through the registry seam (ADR 0114).
const BEARS_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const GHOUL_ID = "test-14438-graveyard-end-step-return";
const ABILITY_ID = "test-14438-life-gained-return";
const SOURCE = "ghoul";

/** The descriptor the grammar compiles Silversmote Ghoul's line into. */
const GHOUL = expandCompiledTriggers({
    ...getDefinition(BEARS_ID),
    id: GHOUL_ID,
    name: "Graveyard End Step Returner",
    triggerDescriptors: [
        {
            id: ABILITY_ID,
            oracleText:
                "At the beginning of your end step, if you gained 3 or more life this turn, return this card from your graveyard to the battlefield tapped.",
            head: { kind: "phase", phase: "END_STEP", scope: "your" },
            condition: {
                kind: "life-changed-this-turn",
                player: "you",
                directions: ["gained"],
                combine: "any",
                atLeast: 3,
            },
            zone: "graveyard",
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    to: "battlefield",
                    tapped: true,
                },
            ],
        },
    ],
});

const endStep = (activePlayerId: string): GameEvent => ({
    type: "PHASE_BEGIN",
    phase: "END_STEP",
    activePlayerId,
});

/** p1 holds the card in `zone`, having gained `gained` life this turn. */
function board(zone: "graveyard" | "battlefield", gained: number): GameState {
    const card = makeInstance(GHOUL_ID, {
        id: SOURCE,
        controllerId: "p1",
        ownerId: "p1",
        zone,
    });
    return makeState({
        phase: "END_STEP",
        lifeGainedThisTurn: { p1: gained },
        players: [makePlayer("p1", { [zone]: [card] }), makePlayer("p2")],
    });
}

function firings(state: GameState, activePlayerId = "p1") {
    return collectTriggers(state, [endStep(activePlayerId)]).filter(
        (item) => item.triggeredAbilityId === ABILITY_ID
    );
}

function where(state: GameState): {
    zone: string;
    card: CardInstanceState;
} | null {
    for (const zone of ["graveyard", "battlefield", "exile"] as const) {
        const card = state.players[0]![zone].find((c) => c.id === SOURCE);
        if (card !== undefined) return { zone, card };
    }
    return null;
}

describe("phase head from the graveyard behind a life-gained if (CR 113.6m + CR 603.4)", () => {
    it("fires at its controller's end step from the graveyard once 3 life was gained", () => {
        withTemporaryDefinition(GHOUL, () => {
            expect(firings(board("graveyard", 3)).length).toBe(1);
        });
    });

    it("does not fire below the threshold, or on the opponent's end step", () => {
        withTemporaryDefinition(GHOUL, () => {
            expect(firings(board("graveyard", 2)).length).toBe(0);
            expect(firings(board("graveyard", 5), "p2").length).toBe(0);
        });
    });

    it("the card on the battlefield does not fire it (CR 113.6m)", () => {
        withTemporaryDefinition(GHOUL, () => {
            expect(firings(board("battlefield", 3)).length).toBe(0);
        });
    });

    it("resolves by returning the card to the battlefield tapped", () => {
        withTemporaryDefinition(GHOUL, () => {
            const state = board("graveyard", 3);
            const [item] = firings(state);
            state.stack.push(item!);
            resolveTopOfStack(state);
            const now = where(state);
            expect(now?.zone).toBe("battlefield");
            expect(now?.card.isTapped).toBe(true);
        });
    });

    it("does nothing when the card has left the graveyard by resolution (CR 400.7)", () => {
        withTemporaryDefinition(GHOUL, () => {
            const state = board("graveyard", 3);
            const [item] = firings(state);
            state.stack.push(item!);
            const p1 = state.players[0]!;
            p1.exile.push(p1.graveyard.splice(0, 1)[0]!);
            resolveTopOfStack(state);
            expect(where(state)?.zone).toBe("exile");
        });
    });

    it("re-checks the condition as it resolves (CR 603.4)", () => {
        withTemporaryDefinition(GHOUL, () => {
            const recheck = GHOUL.triggeredAbilities!.find(
                (a) => a.id === ABILITY_ID
            )!.interveningIf;
            const state = board("graveyard", 3);
            const self = state.players[0]!.graveyard[0]!;
            expect(recheck!(endStep("p1"), self, state)).toBe(true);
            state.lifeGainedThisTurn = { p1: 2 };
            expect(recheck!(endStep("p1"), self, state)).toBe(false);
        });
    });
});
