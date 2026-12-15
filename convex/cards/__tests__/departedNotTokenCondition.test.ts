// The `departed-not-token` trigger condition (ADR 0182 §3): "When this
// creature dies, if it isn't a token, create a token that's a copy of it" —
// Sphinx of False Conclusions, Vaultborn Tyrant.
//
// CR 603.4 — an intervening "if": checked as the trigger event occurs and again
// as the ability resolves. It reads the dying object's token status off the
// `CREATURE_DIED` event, which fixes it as the creature leaves (CR 603.10a), so
// the resolution re-check reads the same answer. Each case drives the EXPANDED
// ability: the descriptor goes through `expandCompiledTriggers`, the real
// departure path raises the event, and `resolveTopOfStack` re-checks the
// condition.

import { describe, expect, it } from "vitest";
import {
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type GameState,
} from "../../gre/state";
import { expandCompiledTriggers } from "../compiledTriggers";
import {
    getCardByName,
    getDefinition,
    withTemporaryDefinition,
} from "../index";
import type {
    CreatureDiedEvent,
    ExpandedCardDefinition,
    GameEvent,
    PermanentView,
} from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const BEARS_ID = getCardByName("Grizzly Bears")!.id;
const WATCHER_ID = "test-12776-not-token-watcher";
const ABILITY_ID = "test-12776-not-token";

/** A creature carrying ONE gated death descriptor over `scope`: gain 1 life. */
function watcher(scope: "self" | "yours"): ExpandedCardDefinition {
    return expandCompiledTriggers({
        ...getDefinition(BEARS_ID),
        id: WATCHER_ID,
        name: "Not-Token Watcher",
        triggerDescriptors: [
            {
                id: ABILITY_ID,
                oracleText: "test not-token condition",
                head: { kind: "died", scope },
                condition: { kind: "departed-not-token" },
                effects: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ],
    });
}

/** Firings on the stack once `dying` has died, and the life gained once every
 *  one of them has resolved. */
function play(
    scope: "self" | "yours",
    dying: "src" | "other",
    isToken: boolean
) {
    return withTemporaryDefinition(watcher(scope), () => {
        const mine = { controllerId: "p1", ownerId: "p1" };
        const token = (id: string) =>
            id === dying && isToken ? { isToken: true } : {};
        const state: GameState = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(WATCHER_ID, {
                            id: "src",
                            ...mine,
                            ...token("src"),
                        }),
                        makeInstance(BEARS_ID, {
                            id: "other",
                            ...mine,
                            ...token("other"),
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const before = state.players[0].life;
        removePermanentTo(state, dying, "graveyard");
        processPendingActionTriggers(state);
        const fired = state.stack.filter(
            (item) => item.triggeredAbilityId === ABILITY_ID
        ).length;
        while (state.stack.length > 0) resolveTopOfStack(state);
        return { fired, gained: state.players[0].life - before };
    });
}

const died = (creatureIsToken?: true): CreatureDiedEvent => ({
    type: "CREATURE_DIED",
    creatureInstanceId: "src",
    creatureControllerId: "p1",
    creatureTypes: ["Creature"],
    damagedBySources: [],
    creaturePower: 2,
    creatureToughness: 2,
    ...(creatureIsToken !== undefined ? { creatureIsToken } : {}),
});

describe("departed-not-token condition (CR 603.4)", () => {
    it("the death of a token snapshots its token status (CR 603.10a, CR 111.1)", () => {
        withTemporaryDefinition(watcher("self"), () => {
            const deaths = (isToken: boolean) => {
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                makeInstance(BEARS_ID, {
                                    id: "other",
                                    ...(isToken ? { isToken: true } : {}),
                                }),
                            ],
                        }),
                        makePlayer("p2"),
                    ],
                });
                removePermanentTo(state, "other", "graveyard");
                return (state.pendingEvents ?? []).filter(
                    (e): e is CreatureDiedEvent => e.type === "CREATURE_DIED"
                );
            };
            expect(deaths(true).map((e) => e.creatureIsToken)).toEqual([true]);
            expect(deaths(false).map((e) => e.creatureIsToken)).toEqual([
                undefined,
            ]);
        });
    });

    it("fires and resolves when the source itself dies as a nontoken", () => {
        expect(play("self", "src", false)).toEqual({ fired: 1, gained: 1 });
    });

    it("does not fire when the source is a token (CR 707.2 — a copy's own death)", () => {
        expect(play("self", "src", true)).toEqual({ fired: 0, gained: 0 });
    });

    it("reads the DYING creature, not the source, behind another creature's death", () => {
        expect(play("yours", "other", false)).toEqual({ fired: 1, gained: 1 });
        expect(play("yours", "other", true)).toEqual({ fired: 0, gained: 0 });
    });

    it("re-checks the same event as the ability resolves, and fails closed on any other", () => {
        const ability = watcher("self").triggeredAbilities!.find(
            (a) => a.id === ABILITY_ID
        )!;
        const self = { id: "src", controllerId: "p1" } as PermanentView;
        expect(ability.interveningIf).toBeDefined();
        expect(ability.interveningIf!(died(), self)).toBe(true);
        expect(ability.interveningIf!(died(true), self)).toBe(false);

        const left: GameEvent = {
            type: "PERMANENT_LEFT",
            instanceId: "src",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Creature"],
            wasAura: false,
            toZone: "graveyard",
        };
        expect(ability.interveningIf!(left, self)).toBe(false);
    });
});

describe("the printed cards: one copy, never a chain (CR 707.2)", () => {
    it.each(["Sphinx of False Conclusions", "Vaultborn Tyrant"])(
        "%s's token copy does not copy itself when it dies",
        (name) => {
            const id = getCardByName(name)!.id;
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [makeInstance(id, { id: "printed" })],
                    }),
                    makePlayer("p2"),
                ],
            });
            const copies = () =>
                state.players[0].battlefield.filter((c) => c.card.id === id);
            removePermanentTo(state, "printed", "graveyard");
            processPendingActionTriggers(state);
            while (state.stack.length > 0) resolveTopOfStack(state);
            const [token] = copies();
            expect(token?.isToken).toBe(true);

            removePermanentTo(state, token!.id, "graveyard");
            processPendingActionTriggers(state);
            expect(state.stack).toEqual([]);
            expect(copies()).toEqual([]);
        }
    );
});
