// "You may cast any number of spells with total mana value N or less from among
// the copies" (CR 202.3, CR 707.12, CR 608.2g): the any-number loop of
// `castDuringResolution` made to cast COPIES under a running mana value cap.
// Every case runs the real Op through `resolveTopOfStack` and answers the
// parked choices the way a player does.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { resolveTopOfStack } from "../state";
import type { GameState } from "../state";

const HILL_GIANT = getCardByName("Hill Giant"); // {3}{R}: mana value 4
const BEARS = getCardByName("Grizzly Bears"); // {1}{G}: mana value 2
const WURM = getCardByName("Craw Wurm"); // {4}{G}{G}: mana value 6

function script(id: string, withCap: boolean): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        effects: [
            {
                op: "exileTopOfLibrary",
                player: "controller",
                count: 3,
                bindAll: "$exiled",
            },
            {
                op: "castDuringResolution",
                player: "controller",
                card: { ref: "$exiled" },
                source: "exile",
                free: true,
                anyNumber: true,
                asCopy: true,
                ...(withCap ? { totalManaValueAtMost: 6 } : {}),
            },
        ],
    });
    return id;
}

function board(): GameState {
    const at = (def: { id: string }, id: string) =>
        makeInstance(def.id, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        });
    return makeState({
        players: [
            makePlayer("p1", {
                library: [
                    at(HILL_GIANT, "giant"),
                    at(BEARS, "bears"),
                    at(WURM, "wurm"),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

function offered(state: GameState): string[] {
    const head = state.pendingChoices?.[0] as
        | { options?: { id: string }[] }
        | undefined;
    return (head?.options ?? []).map((o) => o.id);
}

function pick(state: GameState, id: string): void {
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: [id],
    });
}

describe("any number of copies with total mana value N or less (CR 202.3)", () => {
    it("drops the cards that no longer fit under the total as spells are cast", () => {
        const state = board();
        pushSpell(state, script("test-14313-capped", true), "p1");
        resolveTopOfStack(state);
        expect(offered(state).sort()).toEqual(
            ["bears", "giant", "stop", "wurm"].sort()
        );

        pick(state, "giant"); // 4 spent, 2 left
        expect(offered(state).sort()).toEqual(["bears", "stop"]);

        pick(state, "bears"); // 6 spent, nothing left
        expect(state.pendingChoices ?? []).toHaveLength(0);
    });

    it("casts a copy and leaves the exiled card where it was (CR 707.12)", () => {
        const state = board();
        pushSpell(state, script("test-14313-copies", true), "p1");
        resolveTopOfStack(state);
        pick(state, "giant");
        pick(state, "stop");

        const [p1] = state.players;
        expect(p1.exile.map((c) => c.id)).toContain("giant");
        const copies = state.stack.filter((s) => s.isCopy === true);
        expect(copies).toHaveLength(1);
        expect(copies[0].id).not.toBe("giant");
    });

    it("offers every card when no total is named", () => {
        const state = board();
        pushSpell(state, script("test-14313-uncapped", false), "p1");
        resolveTopOfStack(state);
        pick(state, "wurm");
        expect(offered(state).sort()).toEqual(["bears", "giant", "stop"]);
    });
});
