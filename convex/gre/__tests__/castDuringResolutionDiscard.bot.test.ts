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
import { mandatoryOwnHandDiscardAnswer } from "../ai/choiceCandidates";
import { enumerateMoves } from "../moves";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { resolveTopOfStack } from "../state";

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
    it("takes the offer and discards its least valuable card", () => {
        const mine = { ownerId: "p1", controllerId: "p1" } as const;
        const inHand = (name: string, id: string) =>
            makeInstance(getCardByName(name).id, { id, zone: "hand", ...mine });
        const start = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [0, 1, 2, 3, 4, 5].map((i) =>
                        makeInstance(getCardByName("Swamp").id, {
                            id: `swamp-${i}`,
                            ...mine,
                        })
                    ),
                    hand: [
                        inHand("Serra Angel", "bomb"),
                        inHand("Swamp", "spare"),
                    ],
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

        const offer = enumerateMoves(start, "p1").find(
            (m) =>
                m.kind === "resolution-choice" &&
                m.cardInstanceIds[0] === "cast"
        );
        if (offer?.kind !== "resolution-choice") throw new Error("no offer");
        applyPendingChoiceSubmit(start, { playerId: "p1", ...offer });

        // The discard is answered by the one shed order every levy reads: the
        // least valuable card, not the first in hand.
        const shed = mandatoryOwnHandDiscardAnswer(
            start,
            start.pendingChoices![0]!
        );
        if (shed?.kind !== "resolution-choice") throw new Error("no answer");
        expect(shed.cardInstanceIds).toEqual(["spare"]);
        applyPendingChoiceSubmit(start, { playerId: "p1", ...shed });
        expect(start.stack.some((s) => s.id === "top")).toBe(true);
        expect(start.players[0].hand.map((c) => c.id)).toEqual(["bomb"]);
    });
});
