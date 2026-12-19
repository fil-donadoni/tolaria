// CR 508.1a, 509.1a — a delayed trigger that destroys the creatures across the
// combat from the creature it names: an opponent's creatures when the named
// creature can be the controller's own (Venomous Breath, any target
// creature); the controller's own when it can only be an opponent's.
import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import type { ExpandedCardDefinition } from "../../../../cards/types";
import { removalAnswersOf } from "../rules/removal";

const venomousBreath = (): ExpandedCardDefinition =>
    getDefinition(getCardByName("Venomous Breath").id);

describe("removal: a creature's combat partners destroyed", () => {
    it("answers a creature when the named creature can be the controller's", () => {
        expect([...removalAnswersOf(venomousBreath())]).toEqual(["creature"]);
    });

    it("answers nothing when the named creature can only be an opponent's", () => {
        const def = venomousBreath();
        const opponentsOnly: ExpandedCardDefinition = {
            ...def,
            targetRequirement: {
                ...def.targetRequirement!,
                controller: "opponent",
            },
        };
        expect([...removalAnswersOf(opponentsOnly)]).toEqual([]);
    });
});
