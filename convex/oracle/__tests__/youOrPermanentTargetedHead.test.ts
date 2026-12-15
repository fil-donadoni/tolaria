// "Whenever you or a permanent you control becomes the target of a spell or
// ability an opponent controls" (issue #12778, ADR 0182 §3).
//
// CR 115.1 — a target is an object or a player, so the head watches its
// controller ("you", CR 109.5) beside every permanent they control, of any
// type and the source included.
//
//  1. GOLDEN — Leovold, Emissary of Trest's own line, compiled and compared
//     whole. The card's other line has no rule, so the line is read alone.
//  2. The compiled head reaches the ENGINE through the target-announcement
//     emitter (`emitBecameTargetEvents`).
//  3. REFUSALS — the printed neighbours stay unread.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition, TargetSelection } from "../../cards/types";
import {
    emitBecameTargetEvents,
    processPendingActionTriggers,
} from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import type { CompiledDefinition } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const LEOVOLD_LINE =
    "Whenever you or a permanent you control becomes the target of a spell or ability an opponent controls, you may draw a card.";

function compiled(): CompiledDefinition {
    const outcome = compileCard(
        oracleCard({ name: "Emissary", oracleText: LEOVOLD_LINE })
    );
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

describe("you-or-a-permanent became-target head — golden (CR 603.2, CR 115.1)", () => {
    it("reads Leovold's line whole, one firing per target (CR 603.2c)", () => {
        expect(sortKeys(compiled().triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "emissary-trigger",
                    oracleText: LEOVOLD_LINE,
                    head: {
                        kind: "became-target",
                        scope: "you-or-yours",
                        by: "opponent",
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Draw a card?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                { op: "draw", player: "controller", count: 1 },
                            ],
                        },
                    ],
                },
            ])
        );
    });
});

describe("the compiled head fires in the engine (CR 603.2c)", () => {
    const id = "test-you-or-yours-became-target";

    /** Triggers put on the stack by one `by` spell naming `targets`. */
    function firings(targets: TargetSelection[], by: string): number {
        registerTokenDefinition({
            id,
            rarity: "common",
            ...compiled(),
        } as unknown as CardDefinition);
        const permanent = (card: string, name: string, owner: string) =>
            makeInstance(card, {
                id: name,
                controllerId: owner,
                ownerId: owner,
            });
        const forest = getCardByName("Forest").id;
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent(id, "watcher", "p1"),
                        permanent(forest, "myLand", "p1"),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [permanent(forest, "theirLand", "p2")],
                }),
            ],
        });
        emitBecameTargetEvents(state, targets, by, "spell", "spell");
        processPendingActionTriggers(state);
        return state.stack.filter((i) => i.triggeredAbilityId !== undefined)
            .length;
    }

    it.each<[string, TargetSelection[], string, number]>([
        ["you", [{ type: "player", id: "p1" }], "p2", 1],
        ["the source", [{ type: "permanent", id: "watcher" }], "p2", 1],
        ["a noncreature", [{ type: "permanent", id: "myLand" }], "p2", 1],
        ["the opponent", [{ type: "player", id: "p2" }], "p2", 0],
        ["their permanent", [{ type: "permanent", id: "theirLand" }], "p2", 0],
        ["you, by your spell", [{ type: "player", id: "p1" }], "p1", 0],
        [
            "you and a permanent of yours",
            [
                { type: "player", id: "p1" },
                { type: "permanent", id: "myLand" },
            ],
            "p2",
            2,
        ],
    ])("%s targeted", (_what, targets, by, count) => {
        expect(firings(targets, by)).toBe(count);
    });
});

describe("you-or-a-permanent became-target head — refusals", () => {
    it.each([
        // No corpus card prints these without the "an opponent controls" tail.
        "Whenever you or a permanent you control becomes the target of a spell or ability",
        "Whenever you or a permanent you control becomes the target of a spell an opponent controls",
        // The player alone, and "another permanent", are other scopes.
        "Whenever you become the target of a spell or ability an opponent controls",
        "Whenever you or another permanent you control becomes the target of a spell or ability an opponent controls",
        // CR 603.2c — once per spell or ability, not once per target.
        "Whenever you and/or at least one permanent you control becomes the target of a spell or ability an opponent controls",
    ])("refuses '%s'", (span) => {
        expect(triggerHeadRule.run(span, parseContext()).ok).toBe(false);
    });

    // CR 608.2h — the event may name a player, so no object antecedent holds.
    it.each(["it gets +1/+1 until end of turn", "destroy that creature"])(
        "refuses a body pointing at the targeted object: '%s'",
        (body) => {
            const oracleText = `Whenever you or a permanent you control becomes the target of a spell or ability an opponent controls, ${body}.`;
            expect(
                compileCard(oracleCard({ name: "Probe", oracleText })).state
            ).toBe("unparsed");
        }
    );
});
