// FRA — multicolor card behaviour (ADR 0043 colour split).
//
// Uldaros Theorix (issue #14313): the enters trigger, end to end through
// `resolveTopOfStack`: "if you cast him" (CR 603.4), one optional graveyard
// target per nonland card type (CR 601.2c), the exile, and the free cast of
// copies under a total mana value of 6 (CR 202.3, CR 707.12).

import { describe, expect, it } from "vitest";
import { getDefinition, preloadDefinitions } from "../../../index";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import {
    processPendingActionTriggers,
    resolveTopOfStack,
} from "../../../../gre/state";
import {
    advanceTargetGroupOrFinalize,
    applyOneTargetSelection,
} from "../../../../game";
import { applyPendingChoiceSubmit } from "../../../../gre/pendingChoiceSubmit";
import type { GameState } from "../../../../gre/state";
import { uldarosTheorix } from "../multicolor.cards";

preloadDefinitions([uldarosTheorix()]);
const THEORIX = uldarosTheorix().id;
const CARD_IDS: Record<string, string> = {
    "Hill Giant": "0ddb98e8-13fe-4786-83f7-b72c56db135a",
    "Sol Ring": "c4300d24-1cae-4dd5-be7e-38cc677cf5bd",
    "Craw Wurm": "bfed1a95-bd67-4e16-a781-81866028af2f",
    Forest: "6f1c8cb0-38eb-408b-94e8-16db83999b3b",
    "Dryad Arbor": "8cee476d-42e1-4997-87af-73e18f542167",
    Ornithopter: "59cc9bdb-7cf2-4795-bac7-ffff605c9eb0",
};

const at = (name: string, id: string) =>
    makeInstance(getDefinition(CARD_IDS[name]).id, {
        id,
        zone: "graveyard",
        controllerId: "p1",
        ownerId: "p1",
    });

/** Theorix resolved from p1's hand with `graveyard` behind it, up to the
 *  point its enters trigger asks for targets. */
function entered(
    graveyard: string[][],
    how: "cast" | "copy" = "cast"
): GameState {
    const state: GameState = makeState({
        players: [
            makePlayer("p1", {
                graveyard: graveyard.map(([name, id]) => at(name, id)),
            }),
            makePlayer("p2"),
        ],
    });
    const spell = pushSpell(state, THEORIX, "p1");
    spell.castFromZone = "hand";
    if (how === "copy") spell.isCopy = true;
    resolveTopOfStack(state);
    processPendingActionTriggers(state);
    return state;
}

/** Answers every target group: the card named for a group's type, else none.
 *  A pick that fills its group moves the walk on by itself. */
function target(state: GameState, picks: Record<string, string>): void {
    for (let i = 0; i < 12 && state.pendingTarget; i++) {
        const pt = state.pendingTarget;
        const left = pt.remainingRequirements?.length ?? 0;
        const wanted = picks[[pt.targetType].flat().join("")];
        if (wanted !== undefined) {
            applyOneTargetSelection(state, "p1", {
                targetType: "graveyard-card",
                targetId: wanted,
                targetPlayerId: "p1",
            });
            if (
                !state.pendingTarget ||
                (state.pendingTarget.remainingRequirements?.length ?? 0) < left
            ) {
                continue;
            }
        }
        advanceTargetGroupOrFinalize(state, pt, "p1");
    }
}

function offered(state: GameState): string[] {
    const head = state.pendingChoices?.[0] as
        | { options?: { id: string }[] }
        | undefined;
    return (head?.options ?? []).map((o) => o.id).sort();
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

function resolveTrigger(state: GameState): void {
    resolveTopOfStack(state);
}

describe("Uldaros Theorix", () => {
    it("exiles one card of each type and casts copies of them for free, up to 6 in total", () => {
        const state = entered([
            ["Hill Giant", "giant"],
            ["Sol Ring", "ring"],
            ["Forest", "forest"],
        ]);
        target(state, { Creature: "giant", Artifact: "ring" });
        resolveTrigger(state);

        const [p1] = state.players;
        expect(p1.exile.map((c) => c.id).sort()).toEqual(["giant", "ring"]);
        expect(p1.graveyard.map((c) => c.id)).toEqual(["forest"]);
        expect(offered(state)).toEqual(["giant", "ring", "stop"]);
        pick(state, "giant");
        pick(state, "ring");

        // Both are copies on the stack; the exiled cards themselves stay put.
        const copies = state.stack.filter((s) => s.isCopy === true);
        expect(copies).toHaveLength(2);
        expect(p1.exile.map((c) => c.id).sort()).toEqual(["giant", "ring"]);

        // CR 707.10f — a permanent spell copy becomes a token as it resolves.
        resolveTopOfStack(state);
        resolveTopOfStack(state);
        const arrived = p1.battlefield.filter((c) => !c.id.startsWith("inst-"));
        expect(arrived.map((c) => c.isToken)).toEqual([true, true]);
    });

    it("withholds a card that no longer fits under the total mana value of 6", () => {
        const state = entered([
            ["Craw Wurm", "wurm"],
            ["Sol Ring", "ring"],
        ]);
        target(state, { Creature: "wurm", Artifact: "ring" });
        resolveTrigger(state);
        pick(state, "wurm"); // 6 of 6
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack.filter((s) => s.isCopy === true)).toHaveLength(1);
    });

    it("does nothing when it was not cast", () => {
        const state = entered([["Hill Giant", "giant"]], "copy");
        expect(state.pendingTarget).toBeUndefined();
        expect(state.players[0].graveyard.map((c) => c.id)).toEqual(["giant"]);
    });

    it("never offers a land card, even one that is also a creature (nonland)", () => {
        const state = entered([
            ["Forest", "forest"],
            ["Dryad Arbor", "arbor"],
        ]);
        target(state, { Creature: "arbor", Land: "forest" });
        resolveTopOfStack(state);
        expect(state.players[0].exile).toHaveLength(0);
        expect(state.players[0].graveyard).toHaveLength(2);
    });

    it("cannot choose one card for two card types (CR 115.3)", () => {
        const state = entered([["Ornithopter", "thopter"]]);
        target(state, { Artifact: "thopter", Creature: "thopter" });
        expect(state.stack.flatMap((s) => s.targets ?? [])).toHaveLength(1);
        resolveTopOfStack(state);
        expect(state.players[0].exile.map((c) => c.id)).toEqual(["thopter"]);
        expect(offered(state)).toEqual(["stop", "thopter"]);
    });
});
