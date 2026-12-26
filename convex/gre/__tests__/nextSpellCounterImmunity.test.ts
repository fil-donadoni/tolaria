// "The next spell you cast this turn can't be countered" — the `next` form of
// the `grantSpellCounterImmunity` Op (CR 611.2a / 611.2c / 101.2):
//
//  1. the Op lists the player on `GameState.nextSpellCounterImmunityThisTurn`
//     (not on the all-spells list);
//  2. the player's NEXT cast consumes the entry and stamps the spell, so a
//     counter aimed at it does nothing — the spell stays a legal target;
//  3. only that one spell: a second cast, and an opponent's cast, are not
//     covered; an unused grant lapses at CLEANUP (CR 514.2);
//  4. the pending grant rides the public projection (wire format).
import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { commitCast, type CastCommitPlan } from "../castCommit";
import { counterspell } from "../../cards/sets/lea/blue.cards";
import { getCardByName, getDefinition } from "../../cards";
import { resolveTopOfStack, type GameState } from "../state";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";

const GRANT: CardDefinition = {
    id: "test-next-spell-counter-immunity",
    name: "test-next-spell-counter-immunity",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Instant"],
    oracleText: "",
    effects: [
        { op: "grantSpellCounterImmunity", player: "controller", next: true },
    ],
};

function bearsInHand(owner: string, id: string) {
    return makeInstance(getCardByName("Grizzly Bears").id, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone: "hand",
    });
}

function freshState(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    bearsInHand("p1", "bears-1"),
                    bearsInHand("p1", "bears-2"),
                ],
            }),
            makePlayer("p2", { hand: [bearsInHand("p2", "opp-bears")] }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

function granted(): GameState {
    return withTemporaryDefinition(GRANT, () => {
        const state = freshState();
        pushSpell(state, GRANT.id, "p1");
        resolveTopOfStack(state);
        return state;
    });
}

function cast(state: GameState, casterId: string, cardInstanceId: string) {
    const plan: CastCommitPlan = {
        casterId,
        cardInstanceId,
        cardDef: getDefinition(getCardByName("Grizzly Bears").id),
        manaCost: {},
        source: { zone: "hand" },
        legs: {},
        record: {},
        mode: {},
        placement: { kind: "announce" },
    };
    return commitCast(state, plan)!;
}

/** `caster`'s Counterspell aimed at the spell `id` on the stack, resolved. */
function counter(state: GameState, id: string, caster: string): boolean {
    pushSpell(state, counterspell().id, caster, [{ type: "spell", id }]);
    resolveTopOfStack(state);
    return state.stack.some((s) => s.id === id);
}

describe("grantSpellCounterImmunity next (CR 611.2a / 611.2c / 101.2)", () => {
    it("lists the controller as pending, not on the all-spells list", () => {
        const state = granted();
        expect(state.nextSpellCounterImmunityThisTurn).toEqual(["p1"]);
        expect(state.spellCounterImmunityThisTurn).toBeUndefined();
    });

    it("the next cast is stamped and survives a counterspell", () => {
        const state = granted();
        const item = cast(state, "p1", "bears-1");
        expect(item.dynamicCantBeCountered).toBe(true);
        expect(state.nextSpellCounterImmunityThisTurn).toBeUndefined();
        expect(counter(state, "bears-1", "p2")).toBe(true);
    });

    it("only the next spell: the second cast stays counterable", () => {
        const state = granted();
        cast(state, "p1", "bears-1");
        const second = cast(state, "p1", "bears-2");
        expect(second.dynamicCantBeCountered).toBeUndefined();
        expect(counter(state, "bears-2", "p2")).toBe(false);
    });

    it("an opponent's cast neither uses nor gets the grant", () => {
        const state = granted();
        const theirs = cast(state, "p2", "opp-bears");
        expect(theirs.dynamicCantBeCountered).toBeUndefined();
        expect(state.nextSpellCounterImmunityThisTurn).toEqual(["p1"]);
    });

    it("validates `next` as an optional boolean", () => {
        const script = (extra: object) => ({
            ...GRANT,
            effects: [
                {
                    op: "grantSpellCounterImmunity",
                    player: "controller",
                    ...extra,
                },
            ],
        });
        expect(validateEffectScript(script({ next: true }) as never)).toEqual(
            []
        );
        expect(
            validateEffectScript(script({ next: "yes" }) as never)
        ).not.toEqual([]);
    });

    it("rides the public projection (wire format)", () => {
        const wire = projectPublicState(granted(), 1, "p2");
        expect(wire.nextSpellCounterImmunityThisTurn).toEqual(["p1"]);
    });
});
