// The Ooze's departure trigger reaches the engine as a REAL trigger (issue
// #14343): it fires for a creature of yours that left with +1/+1 counters and
// creates one Mutagen per counter, read off that creature as it last existed
// (CR 603.10a / 608.2h), and stays silent for a creature that left with none.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import {
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type GameState,
} from "../state";

const outcome = compileCard(
    oracleCard({
        name: "The Ooze",
        manaCost: "{2}",
        typeLine: "Legendary Artifact",
        oracleText:
            "Whenever a creature you control with a +1/+1 counter on it leaves the battlefield, create a Mutagen token for each +1/+1 counter on it.",
    })
);
if (outcome.state === "unparsed") throw new Error("The Ooze unparsed");
const OOZE = {
    ...outcome.definition,
    id: "test-14343-the-ooze",
    rarity: "rare" as const,
} as CardDefinition;
registerTokenDefinition(OOZE);

const GRIZZLY_BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

function boardWith(counters: Record<string, number> | undefined): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(OOZE.id, {
                        id: "ooze",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    makeInstance(GRIZZLY_BEARS, {
                        id: "bear",
                        controllerId: "p1",
                        ownerId: "p1",
                        ...(counters === undefined ? {} : { counters }),
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

const mutagens = (state: GameState) =>
    state.players[0].battlefield.filter((c) => c.id !== "ooze");

describe("The Ooze — a departure narrowed by +1/+1 counters (CR 603.10a)", () => {
    it.each(["graveyard", "exile", "hand"] as const)(
        "creates a Mutagen per counter when the creature goes to %s",
        (zone) => {
            const state = boardWith({ "+1/+1": 3 });
            removePermanentTo(state, "bear", zone);
            processPendingActionTriggers(state);
            expect(state.stack).toHaveLength(1);
            resolveTopOfStack(state);
            expect(mutagens(state)).toHaveLength(3);
        }
    );

    it.each([
        ["no counter", undefined],
        ["only another kind of counter", { "-1/-1": 1 }],
    ])("does not trigger for a creature with %s", (_label, counters) => {
        const state = boardWith(counters);
        removePermanentTo(state, "bear", "exile");
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(0);
    });
});
