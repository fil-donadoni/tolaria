// The `entered-or-cast-from-graveyard` trigger condition (ADR 0182 §3):
// "Whenever one or more other creatures you control enter, if they entered or
// were cast from a graveyard" — Twilight Diviner.
//
// CR 603.4 — an intervening "if": checked as the trigger event occurs and again
// as the ability resolves. It reads the entering permanent's provenance flag
// (`PERMANENT_ENTERED.enteredFromGraveyard`), which the event fixes as the
// permanent enters, so the resolution re-check reads the same answer. The case
// drives the EXPANDED ability: the descriptor goes through
// `expandCompiledTriggers` and the real trigger scan (`collectTriggers`) says
// whether, and on which members of the batch, it fires.

import { describe, expect, it } from "vitest";
import { collectTriggers } from "../../gre/triggers";
import {
    expandCompiledTriggers,
    type TriggerCondition,
    type TriggerHead,
} from "../compiledTriggers";
import {
    getCardByName,
    getDefinition,
    withTemporaryDefinition,
} from "../index";
import type {
    ExpandedCardDefinition,
    GameEvent,
    PermanentView,
} from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const BEARS_ID = getCardByName("Grizzly Bears")!.id;
const WATCHER_ID = "test-12722-graveyard-entry-watcher";
const ABILITY_ID = "test-12722-graveyard-entry";
const SOURCE = "src";

const OTHERS_ENTER: TriggerHead = {
    kind: "entered",
    scope: "another-yours",
    filter: { types: ["Creature"] },
    oncePerEventBatch: true,
};

const FROM_GRAVEYARD: TriggerCondition = {
    kind: "entered-or-cast-from-graveyard",
};

/** One card carrying ONE `entered` descriptor, expanded through the seam. */
function watcher(
    condition: TriggerCondition | undefined
): ExpandedCardDefinition {
    return expandCompiledTriggers({
        ...getDefinition(BEARS_ID),
        id: WATCHER_ID,
        name: "Graveyard Entry Watcher",
        triggerDescriptors: [
            {
                id: ABILITY_ID,
                oracleText: "test graveyard-entry condition",
                head: OTHERS_ENTER,
                ...(condition !== undefined ? { condition } : {}),
                effects: [{ op: "draw", player: "controller", count: 1 }],
            },
        ],
    });
}

/** A creature of p1's entering; its provenance as the event stamps it. */
function entered(
    id: string,
    provenance: { enteredFromGraveyard?: true; wasCast?: true } = {}
): GameEvent {
    return {
        type: "PERMANENT_ENTERED",
        instanceId: id,
        controllerId: "p1",
        types: ["Creature"],
        ...provenance,
    };
}

/** The firing items the trigger scan builds for this batch. */
function fired(condition: TriggerCondition | undefined, events: GameEvent[]) {
    return withTemporaryDefinition(watcher(condition), () => {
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
        );
    });
}

describe("entered-or-cast-from-graveyard condition (CR 603.4)", () => {
    it("fires on a creature put onto the battlefield from a graveyard", () => {
        expect(
            fired(FROM_GRAVEYARD, [
                entered("a", { enteredFromGraveyard: true }),
            ]).length
        ).toBe(1);
    });

    it("fires on a creature cast from a graveyard (CR 601.2a)", () => {
        expect(
            fired(FROM_GRAVEYARD, [
                entered("a", { enteredFromGraveyard: true, wasCast: true }),
            ]).length
        ).toBe(1);
    });

    it("does not fire on a creature that entered from anywhere else", () => {
        expect(fired(FROM_GRAVEYARD, [entered("a")]).length).toBe(0);
        expect(
            fired(FROM_GRAVEYARD, [entered("a", { wasCast: true })]).length
        ).toBe(0);
    });

    it("fires once for a batch and carries only the graveyard entrants (CR 603.2c)", () => {
        const items = fired(FROM_GRAVEYARD, [
            entered("a", { enteredFromGraveyard: true }),
            entered("b"),
            entered("c", { enteredFromGraveyard: true }),
        ]);
        expect(items.length).toBe(1);
        const batch = items[0]!.triggerEventBatch ?? [items[0]!.triggerEvent];
        expect(
            batch.map((e) =>
                e?.type === "PERMANENT_ENTERED" ? e.instanceId : ""
            )
        ).toEqual(["a", "c"]);
    });

    it("re-checks the same event as the ability resolves", () => {
        const ability = watcher(FROM_GRAVEYARD).triggeredAbilities!.find(
            (a) => a.id === ABILITY_ID
        )!;
        const self = { id: SOURCE, controllerId: "p1" } as PermanentView;
        expect(ability.interveningIf).toBeDefined();
        expect(
            ability.interveningIf!(
                entered("a", { enteredFromGraveyard: true }),
                self
            )
        ).toBe(true);
        expect(ability.interveningIf!(entered("a"), self)).toBe(false);
    });

    it("without the condition, the same head fires on every entry", () => {
        expect(fired(undefined, [entered("a")]).length).toBe(1);
    });

    it("Twilight Diviner's copy ability fires only on graveyard entrants", () => {
        const diviner = makeInstance(getCardByName("Twilight Diviner")!.id, {
            id: SOURCE,
            controllerId: "p1",
            ownerId: "p1",
        });
        const firings = (events: GameEvent[]) =>
            collectTriggers(
                makeState({
                    players: [
                        makePlayer("p1", { battlefield: [diviner] }),
                        makePlayer("p2"),
                    ],
                }),
                events
            ).filter(
                (item) =>
                    item.triggeredAbilityId ===
                    "twilight-diviner-graveyard-copy"
            ).length;
        expect(firings([entered("a")])).toBe(0);
        expect(firings([entered("a", { enteredFromGraveyard: true })])).toBe(1);
    });
});
