// "It gains haste" after a targeted return to the battlefield, and the delayed
// return to hand at "your next end step" (issue #11596).
//
//  1. GOLDEN — Greasefang, Okiba Boss compiled whole: CR 400.7j — the returned
//     card is a new object, so the move binds it; CR 611.2a — a grant printing
//     no duration is indefinite; CR 603.7a — the delayed return captures it.
//  2. A non-creature card (a Vehicle) is named by "It" as readily as a creature.
//  3. REFUSALS — "your next end step" is the next end step only behind a head
//     that fires on the controller's own turn before it; a spell, or an
//     end-step head, stays unparsed.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

const BODY =
    "return target Vehicle card from your graveyard to the battlefield. It gains haste. Return it to its owner's hand at the beginning of your next end step.";

function creature(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{1}{B}{G}",
            typeLine: "Legendary Creature — Orc",
            oracleText,
            power: "3",
            toughness: "3",
        })
    );
}

describe("It gains haste after a return (CR 400.7j, CR 611.2a, CR 603.7a)", () => {
    it("Greasefang: the Vehicle card is bound, hasted, and returned to hand", () => {
        const fixture = GOLDEN_FIXTURES.find(
            (f) => f.card.oracleId === "0129ffe2-389f-4e05-8a04-96461bac39a5"
        )!;
        const out = compileCard(fixture.card);
        expect(out.state).toBe("ready");
        if (out.state === "unparsed") return;
        expect(sortKeys(out.definition)).toEqual(sortKeys(fixture.expected));
    });

    it("a subtype outside the artifact types is no reanimation target (an Aura)", () => {
        // "Aura" is an enchantment subtype, outside the artifact reading.
        expect(
            creature(
                "At the beginning of combat on your turn, return target Aura card from your graveyard to the battlefield. It gains haste."
            ).state
        ).toBe("unparsed");
    });

    it('refuses "your next end step" behind a head that is not your own turn', () => {
        expect(creature(`When this creature enters, ${BODY}`).state).toBe(
            "unparsed"
        );
        expect(
            creature(`At the beginning of your end step, ${BODY}`).state
        ).toBe("unparsed");
    });

    it('refuses "It gains haste" when no earlier sentence put an object onto the battlefield', () => {
        expect(
            creature(
                "At the beginning of combat on your turn, draw a card. It gains haste."
            ).state
        ).toBe("unparsed");
    });
});
