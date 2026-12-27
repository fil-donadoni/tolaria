// Heal (CR 701.69a): "To heal damage already dealt to a permanent, remove that
// marked damage from that permanent." The engine primitive `healPermanent` and
// the replacement-body mutator `ReplacementApplyContext.heal` that reaches it.

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { healPermanent } from "../state";
import { buildApplyCtx } from "../replacements";

const BEAR_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";

describe("heal (CR 701.69a)", () => {
    it("removes all marked damage and reports how much it removed", () => {
        const bear = makeInstance(BEAR_ID, { damageMarked: 2 });
        expect(healPermanent(bear)).toBe(2);
        expect(bear.damageMarked).toBeUndefined();
    });

    it("an undamaged permanent heals nothing", () => {
        const bear = makeInstance(BEAR_ID);
        expect(healPermanent(bear)).toBe(0);
        expect(bear.damageMarked).toBeUndefined();
    });

    it("a replacement body heals any battlefield permanent through its context", () => {
        const source = makeInstance(BEAR_ID, { controllerId: "p1" });
        const hurt = makeInstance(BEAR_ID, {
            controllerId: "p2",
            damageMarked: 1,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [source] }),
                makePlayer("p2", { battlefield: [hurt] }),
            ],
        });
        const ctx = buildApplyCtx(state, source);
        expect(ctx.heal(hurt.id)).toBe(1);
        expect(state.players[1].battlefield[0].damageMarked).toBeUndefined();
        // A permanent that is not on the battlefield heals nothing.
        expect(ctx.heal("gone")).toBe(0);
    });
});
