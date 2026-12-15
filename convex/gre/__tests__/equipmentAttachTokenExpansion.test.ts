// Three Equipment keywords on a compiled Equipment that declares only the
// bare keyword string (issue #12103).
// Living weapon is CR 702.92a.
// For Mirrodin! is CR 702.163a.
// Job select is CR 702.182a.
//
// CR 702.92a — "Living weapon" means "When this Equipment enters, create a
// 0/0 black Phyrexian Germ creature token, then attach this Equipment to it."
// CR 702.163a — "For Mirrodin!" means "When this Equipment enters, create a
// 2/2 red Rebel creature token, then attach this Equipment to it."
// CR 702.182a — "Job select" means "When this Equipment enters, create a 1/1
// colorless Hero creature token, then attach this Equipment to it."
//
// The trigger is built from the string at the `getDefinition` seam
// (`expandEquipmentAttachTokens`, `convex/cards/abilities/equipment.ts`).
// Every board goes through the production funnel: `pushSpell` →
// `resolveTopOfStack` puts the Equipment onto the battlefield and its ETB
// trigger on the stack, a second `resolveTopOfStack` resolves the trigger.

import { describe, expect, it } from "vitest";
import {
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    expandEquipmentAttachTokens,
    livingWeapon,
} from "../../cards/abilities/equipment";
import { withTemporaryDefinition } from "../../cards/registry";
import type { ExpandedCardDefinition } from "../../cards/types";
import { getEffectivePower, getEffectiveToughness } from "../layers";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

/** Flayer Husk — compiled: `staticAbilities: ["living weapon"]`, equipped
 *  creature gets +1/+1. */
const FLAYER_HUSK = "cbd47a02-5a6e-4daa-9877-f65c8639c569";
/** Mirran Bardiche — compiled: `staticAbilities: ["for mirrodin!"]`. */
const MIRRAN_BARDICHE = "3006ea5a-5391-41eb-b0c8-092741dca2eb";

/** No compiled card in the pool prints Job select bare: a test-only one. */
const JOB_SELECT_EQUIPMENT: ExpandedCardDefinition = {
    id: "test-only-job-select-equipment",
    rarity: "common",
    name: "Test Job Select Equipment",
    oracleText: "Job select",
    manaCost: { generic: 2 },
    types: ["Artifact"],
    subtypes: ["Equipment"],
    staticAbilities: ["job select"],
};

function board(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [makePlayer("p1"), makePlayer("p2")],
    });
}

function cardId(c: CardInstanceState): string | undefined {
    return (c.card as { id?: string }).id;
}

/** Casts and resolves the Equipment, then resolves its ETB trigger; returns
 *  the Equipment and the token it is attached to. */
function castAndResolve(defId: string): {
    state: GameState;
    equipment: CardInstanceState;
    token: CardInstanceState | undefined;
} {
    const state = board();
    pushSpell(state, defId, "p1");
    resolveTopOfStack(state);
    expect(state.stack).toHaveLength(1);
    resolveTopOfStack(state);
    const bf = state.players[0].battlefield;
    const equipment = bf.find((c) => cardId(c) === defId)!;
    const token = bf.find((c) => c.id === equipment.attachedTo);
    return { state, equipment, token };
}

describe("expandEquipmentAttachTokens", () => {
    it("adds one trigger per declared instance, once", () => {
        const def: ExpandedCardDefinition = {
            ...JOB_SELECT_EQUIPMENT,
            staticAbilities: ["living weapon", "living weapon"],
        };
        const once = expandEquipmentAttachTokens(def);
        expect(once.triggeredAbilities?.map((t) => t.keyword)).toEqual([
            "living weapon",
            "living weapon",
        ]);
        expect(expandEquipmentAttachTokens(once)).toBe(once);
    });

    it("a hand-built factory trigger stands for the declared instance", () => {
        const def: ExpandedCardDefinition = {
            ...JOB_SELECT_EQUIPMENT,
            staticAbilities: ["living weapon"],
            triggeredAbilities: [livingWeapon({ id: "hand-living-weapon" })],
        };
        expect(expandEquipmentAttachTokens(def)).toBe(def);
    });
});

describe("Compiled equipment creates its token and attaches (issue #12103)", () => {
    it("Living weapon (CR 702.92a): a 0/0 black Germ, carrying the Equipment", () => {
        const { state, equipment, token } = castAndResolve(FLAYER_HUSK);
        expect(token).toBeDefined();
        expect(token!.isToken).toBe(true);
        expect(cardId(token!)).toMatch(/germ/i);
        expect(equipment.attachedTo).toBe(token!.id);
        // Flayer Husk's +1/+1 keeps the 0/0 Germ alive.
        expect(getEffectivePower(state, token!)).toBe(1);
        expect(getEffectiveToughness(state, token!)).toBe(1);
    });

    it("For Mirrodin! (CR 702.163a): a 2/2 red Rebel, carrying the Equipment", () => {
        const { equipment, token } = castAndResolve(MIRRAN_BARDICHE);
        expect(token).toBeDefined();
        expect(token!.isToken).toBe(true);
        expect(cardId(token!)).toMatch(/rebel/i);
        expect(equipment.attachedTo).toBe(token!.id);
    });

    it("Job select (CR 702.182a): a 1/1 colorless Hero, carrying the Equipment", () => {
        withTemporaryDefinition(JOB_SELECT_EQUIPMENT, () => {
            const { state, equipment, token } = castAndResolve(
                JOB_SELECT_EQUIPMENT.id
            );
            expect(token).toBeDefined();
            expect(cardId(token!)).toMatch(/hero/i);
            expect(equipment.attachedTo).toBe(token!.id);
            expect(getEffectivePower(state, token!)).toBe(1);
            expect(getEffectiveToughness(state, token!)).toBe(1);
        });
    });
});
