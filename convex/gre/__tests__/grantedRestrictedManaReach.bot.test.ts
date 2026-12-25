// Bot reachability of a mana ability GRANTED to a set with a spending
// restriction (issue #14675): the enumerator plans a cast through the
// recipient, and only for a spell the restriction admits (CR 106.6).

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { syncLayer6 } from "../layer6";
import { enumerateMoves } from "../moves";
import {
    CREATURE_SPELL,
    FROG,
    GRANTED_MANA_DEFINITIONS,
    GRANTER,
    NONCREATURE_SPELL,
} from "./grantedRestrictedMana.fixture";

function withDefinitions<T>(run: () => T): T {
    return GRANTED_MANA_DEFINITIONS.reduceRight<() => T>(
        (inner, def) => () => withTemporaryDefinition(def, inner),
        run
    )();
}

function castPlans(spell: CardDefinition) {
    return withDefinitions(() => {
        const mine = { controllerId: "p1", ownerId: "p1" };
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(GRANTER.id, {
                            id: "granter",
                            staticSeq: 1,
                            ...mine,
                        }),
                        makeInstance(FROG.id, { id: "frog", ...mine }),
                    ],
                    hand: [
                        makeInstance(spell.id, {
                            id: "spell",
                            zone: "hand",
                            ...mine,
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
        });
        syncLayer6(state);
        return enumerateMoves(state, "p1").filter(
            (m) => m.kind === "cast-spell"
        );
    });
}

describe("the Bot casts with mana from a granted, restricted ability", () => {
    it("a creature spell is paid by tapping the recipient", () => {
        const plans = castPlans(CREATURE_SPELL);
        expect(plans.length).toBeGreaterThan(0);
        expect(JSON.stringify(plans[0])).toContain('"frog"');
    });

    it("a noncreature spell is not castable with it", () => {
        expect(castPlans(NONCREATURE_SPELL)).toEqual([]);
    });
});
