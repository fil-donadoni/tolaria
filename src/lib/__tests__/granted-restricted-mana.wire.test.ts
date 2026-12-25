// The CLIENT half of a mana ability granted to a set with a spending
// restriction (issue #14675, CR 106.6, CR 113.1a): the recipient's click menu
// offers the granted ability as a row of its own, whose text states what the
// mana may pay for, beside the recipient's own ability.
//
// Driven through `projectPublicState`: the client only ever sees the projection.

import { describe, expect, it } from "vitest";
import { planCardClick } from "../card-click-plan";
import type { CardInstance } from "~/types/game";
import { withTemporaryDefinition } from "@convex/cards/registry";
import type { CardDefinition } from "@convex/cards/types";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import {
    FROG,
    GRANTED_MANA_DEFINITIONS,
    GRANTER,
    MANA_FROG,
} from "@convex/gre/__tests__/grantedRestrictedMana.fixture";
import { syncLayer6 } from "@convex/gre/layer6";

function menuOf(source: CardDefinition) {
    const run = () => {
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
                        makeInstance(source.id, { id: "source", ...mine }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        syncLayer6(state);
        const players = projectPublicState(state, 1, "p1").players.map((p) => ({
            id: p.id,
            battlefield: p.battlefield as unknown as CardInstance[],
        }));
        const card = players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === "source")!;
        const plan = planCardClick({
            card,
            activatable: [],
            canTapForMana: true,
            players,
        });
        return plan.kind === "menu"
            ? plan.items.map(({ oracleText, mana }) => ({
                  oracleText,
                  mana: mana?.map((option) => option.mana),
              }))
            : plan.kind;
    };
    return GRANTED_MANA_DEFINITIONS.reduceRight<() => ReturnType<typeof run>>(
        (inner, def) => () => withTemporaryDefinition(def, inner),
        run
    )();
}

const GRANTED_ROW = {
    oracleText:
        "{T}: Add {G} or {U}. Spend this mana only to cast a creature spell.",
    mana: [{ G: 1 }, { U: 1 }],
};

describe("a granted, restricted mana ability on the client", () => {
    it("a recipient with no ability of its own offers the granted row", () => {
        expect(menuOf(FROG)).toEqual([GRANTED_ROW]);
    });

    it("a recipient that makes the same {G} itself keeps the two apart", () => {
        expect(menuOf(MANA_FROG)).toEqual([
            { oracleText: "{T}: Add {G}.", mana: undefined },
            GRANTED_ROW,
        ]);
    });
});
