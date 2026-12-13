// Storm granted by an emblem (CR 702.40, 114.4) — Ral, Crackling Wit's −10:
// "Instant and sorcery spells you cast have storm." The grant is read at the
// cast choke point (`emitSpellCastEvent` → `collectCastTriggers`).
import { describe, it, expect } from "vitest";
import {
    makeState,
    makePlayer,
    makeInstance,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { emitSpellCastEvent, resolveTopOfStack } from "../state";
import { getDefinition } from "../../cards";
import { lightningBolt } from "../../cards/sets/lea/index.cards";
import { RAL_CRACKLING_WIT_EMBLEM_ID } from "../../cards/emblems";

const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const brainFreeze = () => getDefinition("59a43ef5-08f0-44fc-802d-b6cfd56b7d1f");

function emblem(ownerId: string, n = 1) {
    return {
        id: `emblem-${ownerId}-${n}`,
        ownerId,
        emblemId: RAL_CRACKLING_WIT_EMBLEM_ID,
        name: "Ral, Crackling Wit emblem",
        text: "Instant and sorcery spells you cast have storm.",
    };
}

function stormTriggers(state: ReturnType<typeof makeState>) {
    return state.stack.filter((s) => s.triggeredAbilityId === "storm");
}

function setup(emblems: ReturnType<typeof emblem>[]) {
    const lib = (id: string) =>
        Array.from({ length: 10 }, (_, i) =>
            makeInstance(grizzlyBears().id, {
                id: `lib-${id}-${i}`,
                controllerId: id,
                ownerId: id,
                zone: "library",
            })
        );
    return makeState({
        players: [
            makePlayer("p1", { library: lib("p1") }),
            makePlayer("p2", { library: lib("p2") }),
        ],
        emblems,
    });
}

describe("emblem-granted storm (CR 702.40, 114.4)", () => {
    it("an instant its owner casts gets a storm trigger counting prior spells", () => {
        const state = setup([emblem("p1")]);
        emitSpellCastEvent(
            state,
            pushSpell(state, lightningBolt().id, "p1", [
                { type: "player", id: "p2" },
            ])
        );
        emitSpellCastEvent(
            state,
            pushSpell(state, lightningBolt().id, "p1", [
                { type: "player", id: "p2" },
            ])
        );
        const triggers = stormTriggers(state);
        // First cast: storm count 0 still triggers (CR 702.40a); second: 1.
        expect(triggers.map((t) => t.castCopiesRemaining)).toEqual([0, 1]);
        resolveTopOfStack(state);
        // The top trigger (the second bolt's, count 1) resolves into ONE copy.
        expect(
            state.stack.filter(
                (s) =>
                    !s.triggeredAbilityId && s.card?.id === lightningBolt().id
            )
        ).toHaveLength(3);
    });

    it("does not reach the opponent's spells, nor a creature spell", () => {
        const state = setup([emblem("p1")]);
        emitSpellCastEvent(
            state,
            pushSpell(state, lightningBolt().id, "p2", [
                { type: "player", id: "p1" },
            ])
        );
        emitSpellCastEvent(state, pushSpell(state, grizzlyBears().id, "p1"));
        expect(stormTriggers(state)).toHaveLength(0);
    });

    it("two emblems are two storm instances, each triggering (CR 702.40b)", () => {
        const state = setup([emblem("p1", 1), emblem("p1", 2)]);
        emitSpellCastEvent(
            state,
            pushSpell(state, lightningBolt().id, "p1", [
                { type: "player", id: "p2" },
            ])
        );
        expect(stormTriggers(state)).toHaveLength(2);
    });

    it("a printed-storm spell with the emblem out triggers twice (CR 702.40b)", () => {
        const state = setup([emblem("p1")]);
        emitSpellCastEvent(
            state,
            pushSpell(state, brainFreeze().id, "p1", [
                { type: "player", id: "p2" },
            ])
        );
        expect(stormTriggers(state)).toHaveLength(2);
    });
});
