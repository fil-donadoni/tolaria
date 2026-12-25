// The Bot answers a resolution cast paid with a discard (CR 118.9): it can take
// the offer, and it can pick the card it discards.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { enumerateMoves } from "../moves";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { resolveTopOfStack } from "../state";
import type { GameState } from "../state";

const WALK = "test-cdr-discard-bot-walk";
registerTokenDefinition({
    id: WALK,
    name: WALK,
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { R: 1 },
    effects: [
        {
            op: "castDuringResolution",
            fromTopOfLibrary: true,
            player: "controller",
            alternativeDiscard: 1,
        },
    ],
} satisfies CardDefinition);

describe("Bot — resolution cast paid with a discard", () => {
    it("reaches the cast through the offer and the pick", () => {
        const mine = { ownerId: "p1", controllerId: "p1" } as const;
        const inHand = (name: string, id: string) =>
            makeInstance(getCardByName(name).id, { id, zone: "hand", ...mine });
        const start = makeState({
            players: [
                makePlayer("p1", {
                    hand: [inHand("Swamp", "land"), inHand("Forest", "other")],
                    library: [
                        makeInstance(getCardByName("Hill Giant").id, {
                            id: "top",
                            zone: "library",
                            ...mine,
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(start, WALK, "p1");
        resolveTopOfStack(start);

        const reached: GameState[] = [];
        const walk = (state: GameState, depth: number) => {
            if (state.stack.some((s) => s.id === "top")) reached.push(state);
            else if (depth > 0 && state.pendingChoices?.length)
                enumerateMoves(state, "p1").forEach((move) => {
                    if (move.kind !== "resolution-choice") return;
                    const next = structuredClone(state);
                    applyPendingChoiceSubmit(next, { playerId: "p1", ...move });
                    walk(next, depth - 1);
                });
        };
        walk(start, 3);
        expect(
            reached.map((s) => s.players[0].hand.map((c) => c.id)).sort()
        ).toEqual([["land"], ["other"]]);
    });
});
