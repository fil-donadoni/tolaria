// CR 603.7b / 707.10 (issue #11607) — "When you next cast an instant or sorcery
// spell this turn, copy that spell. You may choose new targets for the copy."
import { describe, it, expect } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";
import { finalizeCleanup } from "../phases";
import {
    emitSpellCastEvent,
    getPlayer,
    processPendingActionTriggers,
    resolveTopOfStack,
} from "../state";
import type { GameState, StackItem } from "../state";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { persisted } from "./reservedFieldNames.helper";

const SCRIPT: EffectOp[] = [
    {
        op: "delayedTrigger",
        timing: "this-turn-next-instant-sorcery-cast",
        oracleText:
            "When you next cast an instant or sorcery spell this turn, copy that spell. You may choose new targets for the copy.",
        effects: [
            {
                op: "copySpell",
                target: { ref: "$event.spell" },
                newTargets: true,
            },
        ],
    },
];

const card = (
    id: string,
    types: CardDefinition["types"],
    effects: EffectOp[]
): CardDefinition => ({
    id,
    name: id,
    rarity: "common",
    manaCost: { U: 1 },
    types,
    effects,
});

const ITERATION = card("test-next-cast-iteration", ["Instant"], SCRIPT);
const GAIN = card(
    "test-next-cast-gain",
    ["Sorcery"],
    [{ op: "gainLife", player: "controller", amount: 3 }]
);
const DRAIN: CardDefinition = {
    ...card(
        "test-next-cast-drain",
        ["Sorcery"],
        [{ op: "loseLife", player: { target: 0 }, amount: 3 }]
    ),
    targetRequirement: { type: "player", count: 1 },
};
registerTokenDefinition(DRAIN);
const BEAR = card("test-next-cast-creature", ["Creature"], []);
registerTokenDefinition(ITERATION);
registerTokenDefinition(GAIN);
registerTokenDefinition(BEAR);

function armed(): GameState {
    const state = makeState({ players: [makePlayer("p1"), makePlayer("p2")] });
    pushSpell(state, ITERATION.id, "p1");
    resolveTopOfStack(state);
    return state;
}

function cast(state: GameState, id: string, by: string): StackItem {
    const spell = pushSpell(state, id, by);
    emitSpellCastEvent(state, spell);
    processPendingActionTriggers(state);
    return spell;
}

const life = (state: GameState) => getPlayer(state, "p1").life;

describe("when you next cast an instant or sorcery spell this turn (CR 603.7b, CR 707.10)", () => {
    it("validates", () => {
        expect(validateEffectScript(ITERATION)).toEqual([]);
    });

    it("copies the next instant or sorcery, once", () => {
        const state = armed();
        const before = life(state);
        cast(state, GAIN.id, "p1");
        expect(state.stack).toHaveLength(2);
        expect(state.delayedTriggers).toBeUndefined();
        while (state.stack.length > 0) resolveTopOfStack(state);
        expect(life(state)).toBe(before + 6);
    });

    it("offers new targets for the copy (CR 707.10c)", () => {
        const state = armed();
        const spell = pushSpell(state, DRAIN.id, "p1", [
            { type: "player", id: "p2" },
        ]);
        emitSpellCastEvent(state, spell);
        processPendingActionTriggers(state);
        resolveTopOfStack(state);
        expect(state.pendingTarget?.kind).toBe("copy-retarget");
    });

    it("waits past a creature spell and an opponent's sorcery", () => {
        const state = armed();
        cast(state, BEAR.id, "p1");
        cast(state, GAIN.id, "p2");
        expect(state.delayedTriggers).toHaveLength(1);
        expect(state.stack.some((s) => s.delayedTriggerId)).toBe(false);
    });

    it("copies a spell countered before the trigger resolves (CR 608.2h)", () => {
        const state = armed();
        const before = life(state);
        const spell = cast(state, GAIN.id, "p1");
        state.stack = state.stack.filter((s) => s.id !== spell.id);
        const reloaded = persisted(state);
        while (reloaded.stack.length > 0) resolveTopOfStack(reloaded);
        expect(life(reloaded)).toBe(before + 3);
    });

    it("expires at cleanup (CR 514.2)", () => {
        const state = armed();
        finalizeCleanup(state);
        expect(state.delayedTriggers).toBeUndefined();
    });

    it("survives projection to the client", () => {
        const state = armed();
        expect(
            projectPublicState(persisted(state), 1, "p1").delayedTriggers
        ).toHaveLength(1);
    });
});
