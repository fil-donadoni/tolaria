// Per-card behavior tests for `convex/cards/sets/dft/green.cards.ts`
// (Aetherdrift, split by colour per ADR 0043).

import { describe, it, expect } from "vitest";
import { getDefinition } from "../../../index";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveActivated,
} from "../../../__tests__/setup.helper";
import { beginApplyingStaticEffects } from "../../../../gre/state";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import { projectPublicState } from "../../../../gameProjections";
import { preloadDefinitions } from "../../../registry";
import { resolveCardExport } from "../../../defineCard";
import { lumberingWorldwagon as worldwagonExport } from "../green.cards";

// The PR head carries no `definition-index.json` row for the card (derived
// state is regenerated post-merge), so register the module's own definition.
preloadDefinitions([resolveCardExport(worldwagonExport)!]);
const worldwagonDef = getDefinition("9f989c59-7b2a-4036-9ea2-cd0c7e85c15b");
const forest = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");

function board(mine: number, theirs: number) {
    const wagon = makeInstance(worldwagonDef.id, {
        id: "wagon",
        controllerId: "p1",
        ownerId: "p1",
    });
    const lands = (owner: string, n: number) =>
        Array.from({ length: n }, (_, i) =>
            makeInstance(forest.id, {
                id: `${owner}-land-${i}`,
                controllerId: owner,
                ownerId: owner,
            })
        );
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [wagon, ...lands("p1", mine)] }),
            makePlayer("p2", { battlefield: lands("p2", theirs) }),
        ],
    });
    beginApplyingStaticEffects(state, wagon);
    return { state, wagon };
}

describe("Lumbering Worldwagon (CR 604.3, CR 301.7)", () => {
    it("crewed, its power counts only the lands its controller controls", () => {
        const { state, wagon } = board(3, 2);
        resolveActivated(state, wagon, "lumbering-worldwagon-crew", []);
        expect(wagon.types).toContain("Creature");
        expect(getEffectivePower(state, wagon)).toBe(3);
        expect(getEffectiveToughness(state, wagon)).toBe(4);
    });

    it("survives projectPublicState (wire format)", () => {
        const { state, wagon } = board(2, 5);
        resolveActivated(state, wagon, "lumbering-worldwagon-crew", []);
        const projected = projectPublicState(state, 1, "p2");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "wagon"
        )!;
        expect(getEffectivePower(projected, slim)).toBe(2);
        expect(getEffectiveToughness(projected, slim)).toBe(4);
    });
});
