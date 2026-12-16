// "Until end of turn, whenever …" — a spell-created trigger with a stated
// duration (CR 603.7a / 603.7b, issue #12803).
//
// The descriptor's `untilEndOfTurn` is the vocabulary item: the spell's own
// resolution creates the ability (CR 603.7a), it functions from the graveyard
// the spell lands in, and it fires only during the turn the spell resolved
// (CR 603.7b). Driven through the EXPANDED ability: the real trigger scan, the
// real stack resolution and the real cleanup.

import { describe, expect, it } from "vitest";
import { finalizeCleanup } from "../../gre/phases";
import { resolveTopOfStack } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { expandCompiledTriggers } from "../compiledTriggers";
import { getDefinition, withTemporaryDefinition } from "../index";
import type { CardDefinition } from "../types";
import { makeInstance, makePlayer, makeState, pushSpell } from "./setup.helper";

const BEARS_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const SPELL_ID = "test-12803-until-eot-spell";
const ABILITY_ID = "test-12803-until-eot";

function spell(untilEndOfTurn: boolean): CardDefinition {
    return expandCompiledTriggers({
        ...getDefinition(BEARS_ID),
        id: SPELL_ID,
        name: "Until End Of Turn Spell",
        types: ["Sorcery"],
        subtypes: [],
        triggerDescriptors: [
            {
                id: ABILITY_ID,
                oracleText:
                    "whenever a creature you control attacks and isn't blocked, draw a card.",
                zone: "graveyard",
                head: { kind: "attacks-unblocked", scope: "yours" },
                ...(untilEndOfTurn ? { untilEndOfTurn: true as const } : {}),
                effects: [{ op: "draw", player: "controller", count: 1 }],
            },
        ],
    });
}

const unblocked = (controllerId: string) => ({
    type: "ATTACKER_UNBLOCKED" as const,
    attackerId: "atk",
    attackerControllerId: controllerId,
    attackerTypes: ["Creature" as const],
    attackerSubtypes: [] as string[],
});

function firings(state: ReturnType<typeof makeState>, controllerId = "p1") {
    return collectTriggers(state, [unblocked(controllerId)]).filter(
        (item) => item.triggeredAbilityId === ABILITY_ID
    ).length;
}

/** The spell resolved by `p1`, now in their graveyard. */
function resolved() {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(BEARS_ID, { id: "atk", controllerId: "p1" }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, SPELL_ID, "p1");
    resolveTopOfStack(state);
    return state;
}

describe("untilEndOfTurn trigger descriptor (CR 603.7a, 603.7b)", () => {
    it("fires on an unblocked attacker its controller controls the turn the spell resolved", () => {
        withTemporaryDefinition(spell(true), () => {
            const state = resolved();
            expect(state.turnScopedTriggerGrants).toEqual(["p1"]);
            expect(firings(state)).toBe(1);
            // CR 508.1 — an opponent's attacker is not "a creature you control".
            expect(firings(state, "p2")).toBe(0);
        });
    });

    it("does not fire before the spell resolved: the spell in the graveyard alone is not the delayed trigger", () => {
        withTemporaryDefinition(spell(true), () => {
            const state = resolved();
            state.turnScopedTriggerGrants = undefined;
            expect(firings(state)).toBe(0);
        });
    });

    it("does not fire on a later turn (CR 603.7b)", () => {
        withTemporaryDefinition(spell(true), () => {
            const state = resolved();
            // CR 514.2 — "until end of turn" ends at the cleanup step.
            state.phase = "CLEANUP";
            finalizeCleanup(state);
            expect(firings(state)).toBe(0);
        });
    });

    it("a graveyard ability without the duration is not turn-scoped", () => {
        withTemporaryDefinition(spell(false), () => {
            const state = resolved();
            expect(state.turnScopedTriggerGrants ?? []).toEqual([]);
            expect(firings(state)).toBe(1);
        });
    });
});
