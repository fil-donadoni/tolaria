// CR 106.1b + CR 605.4a — the `addManaOfProducedType` Op: "one mana of any
// type that land produced". The firing PERMANENT_TAPPED event's `manaProduced`
// is the set of types the player may pick from; one type is no choice, several
// raise an option pick for the player who receives the mana.
//
// Driven through Mana Flare's real tap trigger (a triggered mana ability that
// resolves off the stack, CR 605.4a) and the real pending-choice submit path.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { getDefinition } from "../../cards/index";
import { projectPublicState } from "../../gameProjections";
import { emitPermanentTapped, processPendingActionTriggers } from "../state";
import type { ManaCost as CardManaCost } from "../../cards/types";
import { validateEffectScript } from "../effects/validate";
import { tapManaBonusUnits } from "../tapManaBonus";
import type { EffectOp } from "../../cards/types";

const validate = (effects: EffectOp[]) =>
    validateEffectScript({ id: "test-host", name: "Test Host", effects });

const manaFlare = getDefinition("7fb99a26-beeb-4aca-bb02-b2d2ce0595f9");
const taiga = getDefinition("60df6592-0b3b-4b87-aeb2-8fa94b4fb7be");

/** p2 controls Mana Flare; p1 taps a land for `produced`. */
function tapUnderFlare(produced: CardManaCost) {
    const flare = makeInstance(manaFlare.id, {
        id: "flare",
        controllerId: "p2",
        ownerId: "p2",
    });
    const land = makeInstance(taiga.id, {
        id: "land",
        controllerId: "p1",
        ownerId: "p1",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [land] }),
            makePlayer("p2", { battlefield: [flare] }),
        ],
    });
    emitPermanentTapped(state, land, true, produced);
    processPendingActionTriggers(state);
    return state;
}

describe("addManaOfProducedType (CR 106.1b, CR 605.4a)", () => {
    it("one produced type: adds one more of it, with no choice", () => {
        const state = tapUnderFlare({ C: 2 });
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        // The tapping player receives it, never the enchantment's controller.
        expect(state.players[0].manaPool.C).toBe(1);
        expect(state.players[1].manaPool.C ?? 0).toBe(0);
    });

    it("several produced types: the tapping player picks one of THOSE types", () => {
        const state = tapUnderFlare({ W: 1, U: 1 });
        const head = state.pendingChoices?.[0];
        expect(head?.playerId).toBe("p1");
        // CR 106.1b — only the types the land produced are offered.
        const projected = projectPublicState(state, 1, "p1");
        const offered = (projected.pendingChoices?.[0]?.options ?? []).map(
            (o) => o.id
        );
        expect(offered).toEqual(["W", "U"]);
        submitChoice(state, ["U"]);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].manaPool.U).toBe(1);
        expect(state.players[0].manaPool.W ?? 0).toBe(0);
    });

    it("a tap that produced nothing adds nothing", () => {
        const state = tapUnderFlare({});
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(
            Object.values(state.players[0].manaPool).reduce(
                (a, b) => a + (b ?? 0),
                0
            )
        ).toBe(0);
    });

    it("validates with and without an explicit recipient", () => {
        expect(validate([{ op: "addManaOfProducedType" }])).toEqual([]);
        expect(
            validate([
                {
                    op: "addManaOfProducedType",
                    player: "controller",
                },
            ])
        ).toEqual([]);
        expect(
            validate([{ op: "addManaOfProducedType", amount: 2 } as never])
                .length
        ).toBeGreaterThan(0);
    });

    // CR 605.4 — the castability gate and the auto-tap solver are told of the
    // bonus: a Mana Flare beside a Taiga makes one more unit of the land's own
    // colours, derived from the script (no hand-declared descriptor).
    it("the predictive potential-mana models see the produced-type bonus", () => {
        const flare = makeInstance(manaFlare.id, {
            id: "flare",
            controllerId: "p1",
            ownerId: "p1",
        });
        const land = makeInstance(taiga.id, {
            id: "land",
            controllerId: "p1",
            ownerId: "p1",
        });
        const units = tapManaBonusUnits([flare, land], land);
        expect(units.map((unit) => [...unit].sort())).toEqual([["G", "R"]]);
    });
});
