// The `counter-removed` Trigger Head (ADR 0182 §3): "when the last <counter>
// counter is removed from this permanent / card".
//
// Driven through the EXPANDED ability's answer to events: a compiled
// descriptor through `expandCompiledTriggers`, and the two keyword expanders
// that print the sentence (Vanishing, Suspend) through `getDefinition`; the
// real trigger scan (`collectTriggers`) says how many times each fires. No
// case asserts a descriptor field alone.

import { describe, expect, it } from "vitest";
import { collectTriggers } from "../../gre/triggers";
import type { CardInstanceState, GameState } from "../../gre/state";
import { expandCompiledTriggers, type TriggerHead } from "../compiledTriggers";
import { getDefinition, withTemporaryDefinition } from "../index";
import { SUSPEND_CAST_TRIGGER_ID } from "../abilities/suspend";
import type { CardDefinition, CounterRemovedEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

// Grizzly Bears, through the registry seam (ADR 0114).
const BEARS_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const WATCHER_ID = "test-12291-last-counter-watcher";
const ABILITY_ID = "test-12291-last-counter";
const SOURCE = "src";

const LAST_ORE: TriggerHead = {
    kind: "counter-removed",
    scope: "self",
    counterType: "ore",
    last: true,
};

/** A Bears carrying ONE descriptor on `head`, expanded through the seam. */
function watcher(head: TriggerHead, zone?: "exile"): CardDefinition {
    return expandCompiledTriggers({
        ...getDefinition(BEARS_ID),
        id: WATCHER_ID,
        name: "Last Counter Watcher",
        triggerDescriptors: [
            {
                id: ABILITY_ID,
                oracleText: "test head",
                head,
                ...(zone !== undefined ? { zone } : {}),
                effects: [{ op: "draw", player: "controller", count: 1 }],
            },
        ],
    });
}

/** The source in `where`, beside a second permanent of the same player. */
function board(cardId: string, where: "battlefield" | "exile"): GameState {
    const source = makeInstance(cardId, {
        id: SOURCE,
        controllerId: "p1",
        ownerId: "p1",
        zone: where,
    } as Partial<CardInstanceState>);
    const other = makeInstance(BEARS_ID, { id: "my-bear", controllerId: "p1" });
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield:
                    where === "battlefield" ? [source, other] : [other],
                ...(where === "exile" ? { exile: [source] } : {}),
            }),
            makePlayer("p2"),
        ],
    });
}

const removed = (
    instanceId: string,
    counterType: string,
    remaining: number
): CounterRemovedEvent => ({
    type: "COUNTER_REMOVED",
    instanceId,
    controllerId: "p1",
    counterType,
    removed: 1,
    remaining,
});

function firings(
    def: CardDefinition,
    abilityId: string,
    where: "battlefield" | "exile",
    event: CounterRemovedEvent
): number {
    return withTemporaryDefinition(
        def,
        () =>
            collectTriggers(board(def.id, where), [event]).filter(
                (item) => item.triggeredAbilityId === abilityId
            ).length
    );
}

describe("counter-removed head: a compiled descriptor (CR 122.1, CR 603.2)", () => {
    it("fires on the removal that takes this permanent's named counter to zero", () => {
        const def = watcher(LAST_ORE);
        expect(
            firings(def, ABILITY_ID, "battlefield", removed(SOURCE, "ore", 0))
        ).toBe(1);
    });

    it('a removal that leaves one is not "the last" (CR 603.2)', () => {
        const def = watcher(LAST_ORE);
        expect(
            firings(def, ABILITY_ID, "battlefield", removed(SOURCE, "ore", 1))
        ).toBe(0);
    });

    it("another kind of counter, or another permanent's counter, is not it (CR 122.1)", () => {
        const def = watcher(LAST_ORE);
        expect(
            firings(def, ABILITY_ID, "battlefield", removed(SOURCE, "time", 0))
        ).toBe(0);
        expect(
            firings(
                def,
                ABILITY_ID,
                "battlefield",
                removed("my-bear", "ore", 0)
            )
        ).toBe(0);
    });

    it('"while it\'s exiled" functions from exile only (CR 113.6b)', () => {
        const def = watcher({ ...LAST_ORE, counterType: "time" }, "exile");
        expect(
            firings(def, ABILITY_ID, "exile", removed(SOURCE, "time", 0))
        ).toBe(1);
        expect(
            firings(def, ABILITY_ID, "battlefield", removed(SOURCE, "time", 0))
        ).toBe(0);
    });
});

/** A synthetic card printing `keyword`, expanded at the `getDefinition` seam. */
function keywordCard(id: string, keyword: string): CardDefinition {
    return {
        id,
        name: `Test ${keyword}`,
        rarity: "common",
        manaCost: { X: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
        staticAbilities: [keyword],
        ...(keyword.startsWith("suspend") ? { suspend: { X: 1 } } : {}),
    };
}

/** The keyword ability `abilityId` as the registry expands `card`. */
function expanded(card: CardDefinition, abilityId: string) {
    return withTemporaryDefinition(card, () =>
        (getDefinition(card.id).triggeredAbilities ?? []).find(
            (t) => t.id === abilityId
        )
    );
}

describe("counter-removed head: the keyword expanders build through it", () => {
    it("Vanishing's sacrifice trigger carries the head and fires on the last time counter (CR 702.63a)", () => {
        const card = keywordCard("test-12291-vanishing", "vanishing 2");
        const ability = expanded(card, "vanishing-last-counter");
        expect(ability?.head).toEqual({
            kind: "counter-removed",
            scope: "self",
            counterType: "time",
            last: true,
        });
        expect(ability?.headless).toBeUndefined();
        const fires = (remaining: number) =>
            firings(
                card,
                "vanishing-last-counter",
                "battlefield",
                removed(SOURCE, "time", remaining)
            );
        expect(fires(0)).toBe(1);
        expect(fires(1)).toBe(0);
    });

    it("Suspend's cast trigger carries the head and fires from exile only (CR 702.62a, CR 113.6b)", () => {
        const card = keywordCard("test-12291-suspend", "suspend 2");
        const ability = expanded(card, SUSPEND_CAST_TRIGGER_ID);
        expect(ability?.head).toEqual({
            kind: "counter-removed",
            scope: "self",
            counterType: "time",
            last: true,
        });
        expect(ability?.headless).toBeUndefined();
        expect(ability?.zone).toBe("exile");
        const fires = (where: "battlefield" | "exile", remaining: number) =>
            firings(
                card,
                SUSPEND_CAST_TRIGGER_ID,
                where,
                removed(SOURCE, "time", remaining)
            );
        expect(fires("exile", 0)).toBe(1);
        expect(fires("exile", 1)).toBe(0);
        expect(fires("battlefield", 0)).toBe(0);
    });
});
