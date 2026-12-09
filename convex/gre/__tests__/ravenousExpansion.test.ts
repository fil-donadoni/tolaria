// CR 702.156a — Ravenous from the bare `staticAbilities` string. A compiled
// Ravenous card carries only `"ravenous"`; `expandRavenous` (the
// `getDefinition` keyword expansion) declares the `"X"` entry-counter clause
// and the intervening-if draw trigger. Without it the compiled Zoanthrope, a
// printed 0/0, entered with no counters and died to state-based actions.
//
// Driven through the real cast kernel (`commitCast`), `resolveTopOfStack`
// (entry counters, trigger scan) and `checkStateBasedActions` — no
// hand-placed counter, no hand-built trigger.

import { describe, expect, it } from "vitest";
import {
    getAllCatalogueCards,
    getCardByName,
    getDefinition,
} from "../../cards";
import {
    countRavenous,
    expandRavenous,
    RAVENOUS_TRIGGER_ID,
} from "../../cards/abilities/ravenous";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveTriggerOrder,
} from "../../cards/__tests__/setup.helper";
import { commitCast } from "../castCommit";
import { getEffectivePower, getEffectiveToughness } from "../layers";
import { checkStateBasedActions } from "../sba";
import { getPlayer, resolveTopOfStack, type GameState } from "../state";

const ZOANTHROPE = "3540411d-8611-4c74-9deb-e13dae25bbd6";

/** Zoanthrope in p1's hand with `{X}{U}{R}` floating for `x`, two cards in
 *  p1's library to draw, p1 with priority in its main phase. */
function position(x: number): GameState {
    const spell = makeInstance(ZOANTHROPE, {
        id: "spell",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const bears = getCardByName("Grizzly Bears")!.id;
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [spell],
                library: ["lib-1", "lib-2"].map((id) =>
                    makeInstance(bears, {
                        id,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    Object.assign(state.players[0].manaPool, { C: x, U: 1, R: 1 });
    return state;
}

/** Cast Zoanthrope for `x` through the Cast Commit kernel, resolve it, run
 *  state-based actions. */
function castForX(x: number): GameState {
    const state = position(x);
    const item = commitCast(state, {
        casterId: "p1",
        cardInstanceId: "spell",
        cardDef: getDefinition(ZOANTHROPE),
        manaCost: { X: x, U: 1, R: 1 },
        source: { zone: "hand" },
        legs: {},
        record: {},
        mode: {},
        placement: { kind: "announce" },
        chosenX: x,
    });
    expect(item).not.toBeNull();
    resolveTopOfStack(state);
    checkStateBasedActions(state);
    // CR 603.3b — two simultaneous ETBs (Warp Blast + the Ravenous draw) hold
    // the batch off-stack on a trigger-order choice; land it in collection
    // order so the triggers reach the stack.
    if (state.pendingChoices?.[0]?.kind === "trigger-order") {
        resolveTriggerOrder(state);
    }
    return state;
}

function zoanthrope(state: GameState) {
    return getPlayer(state, "p1").battlefield.find((c) => c.id === "spell");
}

function ravenousTriggers(state: GameState) {
    return state.stack.filter(
        (s) => s.triggeredAbilityId === RAVENOUS_TRIGGER_ID
    );
}

describe("Zoanthrope — compiled Ravenous (CR 702.156a)", () => {
    it("X=5: enters as a 5/5 and its controller draws one card", () => {
        const state = castForX(5);
        const z = zoanthrope(state);
        expect(z, "a 0/0 with no counters dies to SBA").toBeDefined();
        expect(z!.counters?.["+1/+1"]).toBe(5);
        expect(getEffectivePower(state, z!)).toBe(5);
        expect(getEffectiveToughness(state, z!)).toBe(5);

        // CR 603.4 — X is 5 or more as it enters, so the draw triggers once.
        expect(ravenousTriggers(state)).toHaveLength(1);
        const handBefore = getPlayer(state, "p1").hand.length;
        // Resolve the draw trigger wherever it sits among Zoanthrope's ETBs.
        while (ravenousTriggers(state).length > 0) {
            const top = state.stack[state.stack.length - 1];
            if (top.triggeredAbilityId !== RAVENOUS_TRIGGER_ID) {
                state.stack.splice(state.stack.length - 1, 1);
                continue;
            }
            resolveTopOfStack(state);
        }
        expect(getPlayer(state, "p1").hand.length).toBe(handBefore + 1);
        expect(getPlayer(state, "p1").library).toHaveLength(1);
    });

    it("X=4: enters as a 4/4, and the intervening-if keeps the draw off the stack", () => {
        const state = castForX(4);
        const z = zoanthrope(state);
        expect(z).toBeDefined();
        expect(z!.counters?.["+1/+1"]).toBe(4);
        expect(ravenousTriggers(state)).toHaveLength(0);
    });
});

describe("expandRavenous is idempotent", () => {
    it("an already-expanded definition gains no second clause or trigger", () => {
        const once = getDefinition(ZOANTHROPE);
        expect(expandRavenous(once)).toBe(once);
    });
});

describe("catalogue guard: every Ravenous definition resolves enforced (CR 702.156a)", () => {
    it("each resolved definition carrying ravenous has one X entry clause and one draw trigger per instance", () => {
        const ravenous = getAllCatalogueCards().filter(
            (d) => countRavenous(d.staticAbilities) > 0
        );
        expect(ravenous.map((d) => d.name)).toContain("Zoanthrope");
        const offenders = ravenous
            .filter((d) => {
                const n = countRavenous(d.staticAbilities);
                const entries = (d.entersWith?.counters ?? []).filter(
                    (c) => c.type === "+1/+1" && c.count === "X"
                ).length;
                const triggers = (d.triggeredAbilities ?? []).filter(
                    (t) => t.keyword === "ravenous"
                ).length;
                return entries !== n || triggers !== n;
            })
            .map((d) => d.name);
        expect(offenders).toEqual([]);
    });
});
