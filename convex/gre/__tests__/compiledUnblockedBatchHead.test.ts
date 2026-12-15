// The "one or more creatures an opponent controls attack you and aren't
// blocked" Trigger Head through the expanded ability's answer to a real block
// declaration (issue #12777, ADR 0182 §3).
//
// It is the `attacks-unblocked` head with three shared fields — whose
// creatures (`scope`), attacking a player rather than a planeswalker
// (`attacking`, the `attacks` head's own field) and one firing for the
// declaration (`oncePerEventBatch`) — never a head of its own. Each case
// registers a definition carrying ONE trigger descriptor, so the registry's
// expansion seam builds the ability; it is driven through the real block
// emitter (`emitBlockersConfirmedEvents`), the real trigger scan and the
// real stack.
//
// The board is fixed: p1 attacks with any of a1, a2, a3; p2 controls b1 and
// the planeswalker pw. The watcher `w` sits on p2's side (the attacked
// player), or on p1's for the "own attackers" case.
//
// The Oracle half is `oracle/__tests__/unblockedBatchHead.test.ts`.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { TriggerHead } from "../../cards/compiledTriggers";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { emitBlockersConfirmedEvents } from "../phases";
import type { GameState } from "../state";

const BEAR = "test-12777-bear";
registerTokenDefinition({
    id: BEAR,
    name: "Test Bear",
    types: ["Creature"],
    subtypes: ["Bear"],
    manaCost: { X: 2 },
    power: 2,
    toughness: 2,
    rarity: "common",
    oracleText: "",
} as unknown as CardDefinition);

const WALKER = "test-12777-walker";
registerTokenDefinition({
    id: WALKER,
    name: "Test Walker",
    types: ["Planeswalker"],
    subtypes: [],
    manaCost: { X: 3 },
    loyalty: 5,
    rarity: "common",
    oracleText: "",
} as unknown as CardDefinition);

let serial = 0;
function watcher(head: TriggerHead): string {
    serial += 1;
    const id = `test-12777-watcher-${serial}`;
    registerTokenDefinition({
        id,
        name: `Test Watcher ${serial}`,
        types: ["Artifact"],
        subtypes: [],
        manaCost: { X: 2 },
        rarity: "common",
        oracleText: "test trigger",
        triggerDescriptors: [
            {
                id: `${id}-trigger`,
                oracleText: "test trigger",
                head,
                effects: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ],
    } as unknown as CardDefinition);
    return id;
}

type Attacker = "a1" | "a2" | "a3";

/** The stack once p2's blocks are final. `walkerAttackers` attack pw. */
function stackAfterBlocks(
    head: TriggerHead,
    opts: {
        attackers: Attacker[];
        blocked?: Attacker;
        walkerAttackers?: Attacker[];
        watcherOf?: "p1" | "p2";
    }
): GameState["stack"] {
    const side = opts.watcherOf ?? "p2";
    const permanent = (definition: string, id: string, owner: string) =>
        makeInstance(definition, {
            id,
            controllerId: owner,
            ownerId: owner,
        });
    const w = permanent(watcher(head), "w", side);
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    permanent(BEAR, "a1", "p1"),
                    permanent(BEAR, "a2", "p1"),
                    permanent(BEAR, "a3", "p1"),
                    ...(side === "p1" ? [w] : []),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    permanent(BEAR, "b1", "p2"),
                    permanent(WALKER, "pw", "p2"),
                    ...(side === "p2" ? [w] : []),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "DECLARE_BLOCKERS",
        combat: {
            attackerIds: opts.attackers,
            confirmed: true,
            blockerAssignments:
                opts.blocked !== undefined ? { b1: [opts.blocked] } : {},
            blockersConfirmed: true,
            ...(opts.walkerAttackers !== undefined
                ? {
                      attackTargets: Object.fromEntries(
                          opts.walkerAttackers.map((id) => [id, "pw"])
                      ),
                  }
                : {}),
        },
        rngSeed: 1,
    });
    emitBlockersConfirmedEvents(state);
    return state.stack;
}

const ATTACK_YOU_UNBLOCKED: TriggerHead = {
    kind: "attacks-unblocked",
    scope: "opponents",
    attacking: "player",
    oncePerEventBatch: true,
};

describe("one or more creatures an opponent controls attack you and aren't blocked (CR 509.1h)", () => {
    it("several unblocked attackers are one firing (CR 603.2c)", () => {
        expect(
            stackAfterBlocks(ATTACK_YOU_UNBLOCKED, {
                attackers: ["a1", "a2", "a3"],
            })
        ).toHaveLength(1);
    });

    it("without the batch field the same block declaration fires once per attacker (CR 603.2c)", () => {
        expect(
            stackAfterBlocks(
                {
                    kind: "attacks-unblocked",
                    scope: "opponents",
                    attacking: "player",
                },
                { attackers: ["a1", "a2", "a3"] }
            )
        ).toHaveLength(3);
    });

    it("fires for the unblocked one of two, and not when the only attacker is blocked (CR 509.3g)", () => {
        expect(
            stackAfterBlocks(ATTACK_YOU_UNBLOCKED, {
                attackers: ["a1", "a2"],
                blocked: "a1",
            })
        ).toHaveLength(1);
        expect(
            stackAfterBlocks(ATTACK_YOU_UNBLOCKED, {
                attackers: ["a1"],
                blocked: "a1",
            })
        ).toHaveLength(0);
    });

    it("the controller's own unblocked attackers never fire it (CR 102.2)", () => {
        expect(
            stackAfterBlocks(ATTACK_YOU_UNBLOCKED, {
                attackers: ["a1", "a2"],
                watcherOf: "p1",
            })
        ).toHaveLength(0);
    });

    it("an attacker aimed at a planeswalker does not attack you (CR 508.3a)", () => {
        expect(
            stackAfterBlocks(ATTACK_YOU_UNBLOCKED, {
                attackers: ["a1", "a2"],
                walkerAttackers: ["a1", "a2"],
            })
        ).toHaveLength(0);
        // The one attacking the player is enough.
        expect(
            stackAfterBlocks(ATTACK_YOU_UNBLOCKED, {
                attackers: ["a1", "a2"],
                walkerAttackers: ["a1"],
            })
        ).toHaveLength(1);
        // The player-attacker blocked, the planeswalker's not: no firing.
        expect(
            stackAfterBlocks(ATTACK_YOU_UNBLOCKED, {
                attackers: ["a1", "a2"],
                walkerAttackers: ["a1"],
                blocked: "a2",
            })
        ).toHaveLength(0);
    });
});
