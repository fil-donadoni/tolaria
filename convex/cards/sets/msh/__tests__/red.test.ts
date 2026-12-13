// msh red — Thor, God of Thunder: the cast trigger deals damage equal to the
// cast spell's mana value (CR 202.3e, CR 603.2, CR 601.2i) and the ETB exiles
// a graveyard Equipment/instant/sorcery with a play window (CR 406.1,
// CR 205.3).
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { preloadDefinitions } from "../../../registry";
import { armageddon } from "../../lea/white.cards";
import { grizzlyBears } from "../../lea/green.cards";
import { thorGodOfThunder } from "../red.cards";
import {
    finalizeTargetSelection,
    tryAutoCommitPendingCast,
} from "../../../../game";
import { raiseTriggerTargetSelection } from "../../../../gre/rules";
import { resolveTopOfStack } from "../../../../gre/state";
import { collectTriggers } from "../../../../gre/triggers";
import type { GameEvent } from "../../../types";
import type { GameState } from "../../../../gre/state";

preloadDefinitions([thorGodOfThunder(), armageddon(), grizzlyBears()]);
const THOR = thorGodOfThunder().id;
const SORCERY = armageddon().id; // {3}{W} sorcery, MV 4
const GRIZZLY_BEARS = grizzlyBears().id; // creature

function castState(spellDef: string, manaCost: Record<string, number>) {
    const thor = makeInstance(THOR, {
        id: "thor",
        controllerId: "p1",
        ownerId: "p1",
    });
    const spell = makeInstance(spellDef, {
        id: "spell",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [thor],
                hand: [spell],
                manaPool: { W: 2, U: 0, B: 0, R: 0, G: 2, C: 2 },
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        pendingCast: {
            playerId: "p1",
            cardInstanceId: "spell",
            manaCost,
            tappedLandIds: [],
        },
    });
}

describe("Thor, God of Thunder — cast trigger (CR 202.3e)", () => {
    it("deals damage equal to the noncreature spell's mana value to the chosen target", () => {
        const state = castState(SORCERY, { W: 1, generic: 3 });
        const before = state.players[1].life;
        tryAutoCommitPendingCast(state, "p1");
        raiseTriggerTargetSelection(state);
        const pt = state.pendingTarget!;
        expect(pt, "any target is a real choice").toBeDefined();
        pt.selected = [{ type: "player", id: "p2" }];
        finalizeTargetSelection(state, pt, "p1");
        resolveTopOfStack(state); // Thor's trigger, above the spell
        expect(state.players[1].life).toBe(before - 4);
    });

    it("does not trigger on a creature spell", () => {
        const state = castState(GRIZZLY_BEARS, { G: 1, generic: 1 });
        tryAutoCommitPendingCast(state, "p1");
        expect(state.stack.map((s) => s.id)).toEqual(["spell"]);
        expect(state.pendingTarget).toBeUndefined();
    });
});

describe("Thor, God of Thunder — enters (CR 406.1, CR 205.3)", () => {
    it("exiles the targeted graveyard sorcery and grants a play window", () => {
        const sorcery = makeInstance(SORCERY, {
            id: "gy-sorcery",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const creature = makeInstance(GRIZZLY_BEARS, {
            id: "gy-bear",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const thor = makeInstance(THOR, {
            id: "thor",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state: GameState = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [thor],
                    graveyard: [sorcery, creature],
                }),
                makePlayer("p2"),
            ],
        });
        const triggers = collectTriggers(state, [
            {
                type: "PERMANENT_ENTERED",
                instanceId: "thor",
                controllerId: "p1",
                types: ["Creature"],
            } as GameEvent,
        ]);
        expect(triggers).toHaveLength(1);
        state.stack.push({ ...triggers[0]!, targets: undefined });
        // Only the sorcery is a legal target (the creature card is not), so
        // the sole mandatory target locks without a prompt (CR 603.3d).
        expect(raiseTriggerTargetSelection(state)).toBe(false);
        expect(state.stack[state.stack.length - 1]!.targets).toEqual([
            { type: "graveyard-card", id: "gy-sorcery", playerId: "p1" },
        ]);
        resolveTopOfStack(state);
        const p1 = state.players[0];
        expect(p1.graveyard.map((c) => c.id)).toEqual(["gy-bear"]);
        const exiled = p1.exile.find((c) => c.id === "gy-sorcery");
        expect(exiled).toBeDefined();
        expect(exiled!.castableFromExileBy).toBe("p1");
    });
});
