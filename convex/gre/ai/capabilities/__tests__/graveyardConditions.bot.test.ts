// What an activated ability's "Activate only if …" restriction counts in its
// controller's graveyard (CR 602.1b, threshold): `graveyardConditions` reads
// each comparison of an `activationCondition`, including those inside an
// `anyOf` ("Activate only if A or if B").

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import type {
    ActivationCondition,
    ExpandedCardDefinition,
} from "../../../../cards/types";
import { graveyardConditions } from "../rules/reads";

const THRESHOLD = {
    left: { count: { zone: "graveyard", controller: "controller" } },
    op: "ge",
    right: 7,
} as const;

const LEFT_THREE = {
    left: { cardsLeftGraveyardThisTurn: { of: "controller" } },
    op: "ge",
    right: 3,
} as const;

/** Barbarian Ring with its threshold ability's condition replaced. */
function ringWith(condition: ActivationCondition): ExpandedCardDefinition {
    const ring = getDefinition(getCardByName("Barbarian Ring").id);
    return {
        ...ring,
        activatedAbilities: ring.activatedAbilities!.map((a) =>
            a.activationCondition !== undefined
                ? { ...a, activationCondition: condition }
                : a
        ),
    };
}

describe("graveyardConditions — activation conditions (CR 602.1b)", () => {
    it("reads a graveyard count inside an anyOf", () => {
        expect(
            graveyardConditions(ringWith({ anyOf: [LEFT_THREE, THRESHOLD] }))
        ).toEqual([{}]);
    });

    it("an anyOf with no graveyard count reads nothing", () => {
        expect(
            graveyardConditions(ringWith({ anyOf: [LEFT_THREE, LEFT_THREE] }))
        ).toEqual([]);
    });
});
