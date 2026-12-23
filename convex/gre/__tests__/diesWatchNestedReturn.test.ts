// CR 603.7a + CR 700.4 + CR 603.7c — "When it dies this turn, return that card
// to the battlefield under its owner's control with a +1/+1 counter on it at
// the beginning of the next end step." (Dr. Leonard "Bones" McCoy): a dies
// watch whose body, run once when the creature dies, creates a SECOND delayed
// trigger that returns the card it became in the graveyard at the next end
// step, entering with the counter (CR 122.6).
import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { EffectOp } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";
import { fireDelayedTriggers } from "../phases";
import {
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type GameState,
} from "../state";
import { persisted } from "./reservedFieldNames.helper";

const SCRIPT: EffectOp[] = [
    {
        op: "delayedTrigger",
        timing: "dies",
        oracleText:
            "When it dies this turn, return that card to the battlefield under its owner's control with a +1/+1 counter on it at the beginning of the next end step.",
        watch: { target: 0 },
        capture: { $captured: { target: 0 } },
        effects: [
            {
                op: "delayedTrigger",
                timing: "next-end-step",
                oracleText:
                    "Return that card to the battlefield under its owner's control with a +1/+1 counter on it at the beginning of the next end step.",
                capture: { $c: { ref: "$captured" } },
                effects: [
                    {
                        op: "moveZone",
                        target: { ref: "$c" },
                        from: "graveyard",
                        to: "battlefield",
                        entersWithCounters: { "+1/+1": 1 },
                    },
                ],
            },
        ],
    } as EffectOp,
];

const SPELL_ID = "test-dies-watch-nested-return";

function board(): GameState {
    registerTokenDefinition({
        id: SPELL_ID,
        name: SPELL_ID,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Instant"],
        targetRequirement: { type: "Creature", count: 1 },
        effects: SCRIPT,
    });
    const bear = getCardByName("Grizzly Bears");
    return makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(bear.id, {
                        id: "x",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

function watch(state: GameState): void {
    pushSpell(state, SPELL_ID, "p1", [{ type: "permanent", id: "x" }]);
    resolveTopOfStack(state);
}

function drain(state: GameState): GameState {
    let s = state;
    processPendingActionTriggers(s);
    while (s.stack.length > 0) {
        resolveTopOfStack(s);
        s = persisted(s);
    }
    return s;
}

const onBattlefield = (state: GameState, owner: string) =>
    state.players.find((p) => p.id === owner)!.battlefield;

describe("dies watch scheduling a next-end-step return (CR 603.7a, CR 700.4)", () => {
    it("validates: a dies body may schedule ONE delayed trigger", () => {
        expect(
            validateEffectScript({
                id: SPELL_ID,
                name: SPELL_ID,
                effects: SCRIPT,
                targetRequirement: { type: "Creature", count: 1 },
            } as never)
        ).toEqual([]);
    });

    it("returns the card under its owner's control with a +1/+1 counter at the next end step", () => {
        let state = board();
        watch(state);
        state = persisted(state);
        removePermanentTo(state, "x", "graveyard");
        state = drain(state);
        // Nothing back yet: the return waits for the end step.
        expect(onBattlefield(state, "p2")).toHaveLength(0);
        expect(state.delayedTriggers?.map((t) => t.timing) ?? []).toEqual([
            "next-end-step",
        ]);
        fireDelayedTriggers(state, "next-end-step");
        state = drain(state);
        const back = onBattlefield(state, "p2");
        expect(back).toHaveLength(1);
        expect(back[0]!.controllerId).toBe("p2");
        expect(back[0]!.counters?.["+1/+1"]).toBe(1);
        const view = projectPublicState(state, 1, "p1");
        expect(
            view.players.find((p) => p.id === "p2")!.battlefield[0]!.counters?.[
                "+1/+1"
            ]
        ).toBe(1);
    });

    it("a creature exiled instead of dying is never returned (CR 700.4)", () => {
        let state = board();
        watch(state);
        removePermanentTo(state, "x", "exile");
        state = drain(state);
        fireDelayedTriggers(state, "next-end-step");
        state = drain(state);
        expect(onBattlefield(state, "p2")).toHaveLength(0);
    });

    it("a card that left the graveyard before the end step stays where it went (CR 603.7c)", () => {
        let state = board();
        watch(state);
        removePermanentTo(state, "x", "graveyard");
        state = drain(state);
        const p2 = state.players.find((p) => p.id === "p2")!;
        const card = p2.graveyard.splice(0, 1)[0]!;
        p2.exile.push({ ...card, zone: "exile" });
        fireDelayedTriggers(state, "next-end-step");
        state = drain(state);
        expect(onBattlefield(state, "p2")).toHaveLength(0);
        expect(p2.exile).toHaveLength(1);
    });
});
