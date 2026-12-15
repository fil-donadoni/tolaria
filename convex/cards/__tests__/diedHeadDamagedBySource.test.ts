// The `died` head's "dealt damage by this creature this turn" field
// (ADR 0182 §3): "Whenever a creature dealt damage by this creature this turn
// dies" — Sengir Vampire, Seraph, Krovikan Vampire.
//
// CR 603.2 + CR 700.4 — the damage history is part of the trigger event, so
// the head tests it once, as the creature dies, against the death's own
// record of the sources that dealt it damage this turn
// (`CREATURE_DIED.damagedBySources`). The case drives the EXPANDED ability:
// the descriptor goes through `expandCompiledTriggers` and the real trigger
// scan (`collectTriggers`) says how many times it fires.

import { describe, expect, it } from "vitest";
import { collectTriggers } from "../../gre/triggers";
import { expandCompiledTriggers, type TriggerHead } from "../compiledTriggers";
import {
    getCardByName,
    getDefinition,
    withTemporaryDefinition,
} from "../index";
import type { CardDefinition, GameEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const BEARS_ID = getCardByName("Grizzly Bears")!.id;
const WATCHER_ID = "test-12721-damaged-by-source-watcher";
const ABILITY_ID = "test-12721-damaged-by-source";
const SOURCE = "src";

const DAMAGED_BY_SOURCE: TriggerHead = {
    kind: "died",
    scope: "any",
    damagedBySourceThisTurn: true,
};

/** One card carrying ONE `died` descriptor, expanded through the seam. */
function watcher(head: TriggerHead): CardDefinition {
    return expandCompiledTriggers({
        ...getDefinition(BEARS_ID),
        id: WATCHER_ID,
        name: "Damage Watcher",
        triggerDescriptors: [
            {
                id: ABILITY_ID,
                oracleText: "test damaged-by-source head",
                head,
                effects: [{ op: "draw", player: "controller", count: 1 }],
            },
        ],
    });
}

/** A creature of p2's dying, its damage history this turn `damagedBy`. */
function died(damagedBy: readonly string[], id = "victim"): GameEvent {
    return {
        type: "CREATURE_DIED",
        creatureInstanceId: id,
        creatureControllerId: "p2",
        creatureTypes: ["Creature"],
        damagedBySources: damagedBy,
        creaturePower: 2,
        creatureToughness: 2,
    };
}

function firings(head: TriggerHead, events: GameEvent[]): number {
    return withTemporaryDefinition(watcher(head), () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(WATCHER_ID, {
                            id: SOURCE,
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        return collectTriggers(state, events).filter(
            (item) => item.triggeredAbilityId === ABILITY_ID
        ).length;
    });
}

describe("died head — dealt damage by this creature this turn (CR 603.2 + CR 700.4)", () => {
    it("fires on the death of a creature this source dealt damage to this turn", () => {
        expect(firings(DAMAGED_BY_SOURCE, [died([SOURCE])])).toBe(1);
        expect(firings(DAMAGED_BY_SOURCE, [died(["other", SOURCE])])).toBe(1);
    });

    it("does not fire on the death of a creature only another source damaged", () => {
        expect(firings(DAMAGED_BY_SOURCE, [died(["other"])])).toBe(0);
    });

    it("does not fire on the death of an undamaged creature", () => {
        expect(firings(DAMAGED_BY_SOURCE, [died([])])).toBe(0);
    });

    it("fires once per qualifying death in one event batch (CR 603.2c)", () => {
        expect(
            firings(DAMAGED_BY_SOURCE, [
                died([SOURCE], "a"),
                died(["other"], "b"),
                died([SOURCE], "c"),
            ])
        ).toBe(2);
    });

    it("fires on the source's own death when it dealt itself damage (CR 603.10a)", () => {
        expect(firings(DAMAGED_BY_SOURCE, [died([SOURCE], SOURCE)])).toBe(1);
        expect(
            firings({ ...DAMAGED_BY_SOURCE, scope: "any-other" }, [
                died([SOURCE], SOURCE),
            ])
        ).toBe(0);
    });

    it("without the field, the same head fires on every death", () => {
        expect(firings({ kind: "died", scope: "any" }, [died([])])).toBe(1);
    });
});
