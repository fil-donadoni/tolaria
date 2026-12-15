// CR 603.10a — a leaves-the-battlefield ability looks back in time: it
// triggers only if it existed immediately BEFORE the departure. A permanent
// that enters the battlefield later in the same resolution did not exist then,
// so it never sees that departure, even though the trigger scan runs once, over
// the whole batch, after the resolution is over (issue #12083).
//
// Driven through the real entry points (`resolveTopOfStack`,
// `applyPendingChoiceSubmit`) with Birthing Ritual's OWN end-step script
// wrapped in a probe sorcery: sacrifice a Cat, THEN put Ajani, Nacatl Pariah
// onto the battlefield. The second case (a Cat dies, Ajani enters, another
// Cat dies, in one resolution) proves the cutoff is positional, not a blanket
// "entered this batch → blind": the flip sees the second death only.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { expandCompiledTriggers } from "../../cards/compiledTriggers";
import { processPendingActionTriggers, resolveTopOfStack } from "../state";
import type { GameState } from "../state";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";

const FOREST = getCardByName("Forest").id;
const FAMILIAR = getCardByName("Cauldron Familiar").id; // Cat, MV 1
const AJANI = getCardByName("Ajani, Nacatl Pariah").id; // Cat Warrior, MV 2

const AJANI_ETB = "ajani-nacatl-pariah-etb-token";
const AJANI_CATS_DIE = "ajani-nacatl-pariah-cats-die-transform";

/** Birthing Ritual's end-step script, read off the shipped card. */
function birthingRitualScript(): EffectOp[] {
    const ritual = expandCompiledTriggers(getCardByName("Birthing Ritual"));
    const effects = ritual.triggeredAbilities?.[0]?.effects;
    if (!effects) throw new Error("Birthing Ritual has no end-step script");
    return effects;
}

/** A sacrifice, Ajani onto the battlefield from the top card, then a SECOND
 *  sacrifice — one resolution, a death on each side of the entry. */
const SACRIFICE_ENTER_SACRIFICE: EffectOp[] = [
    {
        op: "choice",
        kind: "sacrifice-permanents",
        player: "controller",
        zone: "battlefield",
        filter: { type: "Creature" },
        count: { min: 1, max: 1 },
        prompt: "Sacrifice a creature.",
        bind: "$firstPick",
    },
    { op: "sacrifice", permanents: { ref: "$firstPick" } },
    {
        op: "libraryLook",
        action: "look",
        player: "controller",
        count: 1,
        bind: "$window",
    },
    {
        op: "choice",
        kind: "choose-library-card",
        player: "controller",
        zone: "library",
        candidates: [{ ref: "$window" }],
        filter: { type: "Creature" },
        count: { min: 1, max: 1 },
        prompt: "Put a creature card onto the battlefield.",
        bind: "$put",
    },
    {
        op: "moveZone",
        cards: { ref: "$put" },
        player: "controller",
        from: "library",
        to: "battlefield",
    },
    {
        op: "choice",
        kind: "sacrifice-permanents",
        player: "controller",
        zone: "battlefield",
        filter: { type: "Creature" },
        count: { min: 1, max: 1 },
        prompt: "Sacrifice a creature.",
        bind: "$sacPick",
    },
    { op: "sacrifice", permanents: { ref: "$sacPick" } },
];

function probe(effects: EffectOp[]): CardDefinition {
    return {
        id: "test-entered-after-departure",
        name: "Entered After Departure Probe",
        rarity: "common",
        oracleText: "",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        effects,
    } as CardDefinition;
}

/** p1: two Cauldron Familiars on the battlefield, Ajani on top of the
 *  library. */
function board(): GameState {
    const library = [AJANI, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST];
    return makeState({
        players: [
            makePlayer("p1", {
                library: library.map((cardId, i) =>
                    makeInstance(cardId, {
                        id: i === 0 ? "ajani" : `lib${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    })
                ),
                battlefield: ["familiar", "familiar2"].map((id) =>
                    makeInstance(FAMILIAR, {
                        id,
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
    });
}

function answer(state: GameState, ids: string[]): void {
    const h = (state.pendingChoices ?? [])[0];
    applyPendingChoiceSubmit(state, {
        playerId: h.playerId,
        stackItemId: h.stackItemId,
        step: h.step,
        choiceId: h.choiceId,
        cardInstanceIds: ids,
    });
}

/** The triggers the flush produced — on the stack, or parked off-stack while
 *  their controller orders them (CR 603.3b). */
const stackAbilityIds = (state: GameState) =>
    [...state.stack, ...(state.pendingTriggerBatch ?? [])]
        .map((item) => item.triggeredAbilityId)
        .filter(Boolean);

function run(effects: EffectOp[], answers: string[][]): GameState {
    const def = probe(effects);
    let out: GameState | undefined;
    withTemporaryDefinition(def, () => {
        const state = board();
        pushSpell(state, def.id, "p1", []);
        resolveTopOfStack(state);
        for (const ids of answers) answer(state, ids);
        // The mutation boundary's flush: the batch this resolution emitted is
        // scanned ONCE, now that the resolution is over.
        processPendingActionTriggers(state);
        out = state;
    });
    return out!;
}

describe("a permanent entering after a departure in the same resolution (CR 603.10a)", () => {
    it("Birthing Ritual: the Cat sacrificed BEFORE Ajani enters does not trigger Ajani's flip", () => {
        const state = run(birthingRitualScript(), [["familiar"], ["ajani"]]);
        const p1 = state.players.find((p) => p.id === "p1")!;
        expect(p1.battlefield.map((c) => c.id)).toContain("ajani");
        expect(p1.graveyard.map((c) => c.id)).toContain("familiar");
        expect(stackAbilityIds(state)).toEqual([AJANI_ETB]);
    });

    it("a Cat dying AFTER Ajani entered, in the same resolution, triggers the flip; the one BEFORE does not", () => {
        const state = run(SACRIFICE_ENTER_SACRIFICE, [
            ["familiar"],
            ["ajani"],
            ["familiar2"],
        ]);
        expect([...stackAbilityIds(state)].sort()).toEqual(
            [AJANI_CATS_DIE, AJANI_ETB].sort()
        );
        const flip = [
            ...state.stack,
            ...(state.pendingTriggerBatch ?? []),
        ].find((item) => item.triggeredAbilityId === AJANI_CATS_DIE)!;
        const seen = (flip.triggerEventBatch ?? [flip.triggerEvent!]).map(
            (ev) => (ev.type === "CREATURE_DIED" ? ev.creatureInstanceId : null)
        );
        expect(seen).toEqual(["familiar2"]);
    });
});
