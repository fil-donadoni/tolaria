// CR 701.13a + CR 601.2c — "Exile any number of target spells.": a variable
// number of spells announced into ONE requirement, each moved off the stack
// into its owner's exile. `forEach { set: "targets", zone: "stack" }` iterates
// the announced spells; `moveSpellFromStack` reads each as `$each`. Exiling is
// not countering (CR 701.6a), so a spell that can't be countered still goes.
import { describe, it, expect } from "vitest";
import {
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";
import { getLegalTargets, NO_TARGETING_SOURCE } from "../../rules";
import { registerTokenDefinition } from "../../../cards";
import type { CardDefinition } from "../../../cards/types";
import { validateEffectScript } from "../validate";
import type { GameState, StackItem } from "../../types";

const EXILER_ID = "test:exile-announced-spells";
const SPELL_ID = "test:exile-announced-spells-victim";
const UNCOUNTERABLE_ID = "test:exile-announced-spells-uncounterable";

const exiler = {
    id: EXILER_ID,
    rarity: "rare",
    name: "Exile Announced Spells Probe",
    manaCost: { X: 2, U: 2 },
    types: ["Instant"],
    targetRequirement: { type: "spell", count: { min: 0 } },
    effects: [
        {
            op: "forEach",
            select: { set: "targets", zone: "stack" },
            effects: [
                {
                    op: "moveSpellFromStack",
                    target: { ref: "$each" },
                    destination: "exile",
                },
            ],
        },
    ],
} satisfies CardDefinition;
registerTokenDefinition(exiler);
registerTokenDefinition({
    id: SPELL_ID,
    rarity: "common",
    name: "Exile Announced Spells Victim",
    manaCost: { U: 1 },
    types: ["Instant"],
    effects: [{ op: "draw", player: "controller", count: 1 }],
} satisfies CardDefinition);
registerTokenDefinition({
    id: UNCOUNTERABLE_ID,
    rarity: "common",
    name: "Exile Announced Spells Uncounterable",
    manaCost: { G: 1 },
    types: ["Sorcery"],
    cantBeCountered: true,
    effects: [{ op: "draw", player: "controller", count: 1 }],
} satisfies CardDefinition);

function board() {
    return makeState({
        players: [makePlayer("p1"), makePlayer("p2")],
        activePlayerId: "p2",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

function exileAt(state: GameState, ...victims: StackItem[]) {
    return pushSpell(
        state,
        EXILER_ID,
        "p1",
        victims.map((v) => ({ type: "spell" as const, id: v.id }))
    );
}

describe("exile any number of target spells (CR 701.13a, CR 601.2c)", () => {
    it("the script validates: a stack sweep feeding a stack verb", () => {
        expect(validateEffectScript(exiler)).toEqual([]);
        // The sweep's `$each` is a spell: a battlefield verb cannot read it.
        expect(
            validateEffectScript({
                ...exiler,
                effects: [
                    {
                        op: "forEach",
                        select: { set: "targets", zone: "stack" },
                        effects: [{ op: "exile", target: { ref: "$each" } }],
                    },
                ],
            })
        ).not.toEqual([]);
    });

    it("exiles every announced spell to its owner's exile", () => {
        const state = board();
        const a = pushSpell(state, SPELL_ID, "p2");
        const b = pushSpell(state, SPELL_ID, "p2");
        exileAt(state, a, b);
        resolveTopOfStack(state);
        expect(state.stack).toHaveLength(0);
        expect(state.players[1].exile.map((c) => c.id).sort()).toEqual(
            [a.id, b.id].sort()
        );
        expect(state.players[1].graveyard.map((c) => c.id)).not.toContain(a.id);
    });

    it("leaves an unannounced spell on the stack", () => {
        const state = board();
        const a = pushSpell(state, SPELL_ID, "p2");
        const kept = pushSpell(state, SPELL_ID, "p2");
        exileAt(state, a);
        resolveTopOfStack(state);
        expect(state.stack.map((s) => s.id)).toEqual([kept.id]);
        expect(state.players[1].exile.map((c) => c.id)).toEqual([a.id]);
    });

    it("exiles a spell that can't be countered (exiling is not countering, CR 701.6a)", () => {
        const state = board();
        const a = pushSpell(state, UNCOUNTERABLE_ID, "p2");
        exileAt(state, a);
        resolveTopOfStack(state);
        expect(state.stack).toHaveLength(0);
        expect(state.players[1].exile.map((c) => c.id)).toEqual([a.id]);
    });

    it("zero targets is a legal announcement and does nothing", () => {
        const state = board();
        const a = pushSpell(state, SPELL_ID, "p2");
        exileAt(state);
        resolveTopOfStack(state);
        expect(state.stack.map((s) => s.id)).toEqual([a.id]);
        expect(state.players[1].exile).toHaveLength(0);
    });

    it("an ability on the stack is never a target of a spell requirement (CR 115.1)", () => {
        const state = board();
        const a = pushSpell(state, SPELL_ID, "p2");
        const ability = pushSpell(state, SPELL_ID, "p2");
        ability.abilityId = "some-ability";
        const legal = getLegalTargets(
            state,
            { type: "spell", count: { min: 0 } },
            NO_TARGETING_SOURCE,
            "p1"
        ).map((t) => t.id);
        expect(legal).toContain(a.id);
        expect(legal).not.toContain(ability.id);
    });
});
