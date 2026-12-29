// "You may exert this creature as it attacks. When you do, <effect>."
// (CR 701.43a, CR 701.43d, CR 607.2h): the attack option is a static ability,
// and "When you do" is the head of the triggered ability linked to it.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const OFFER = "You may exert this creature as it attacks.";

function outcomeOf(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Test Card",
            typeLine: "Creature — Bear",
            oracleText,
        })
    );
}

describe("the exert offer (CR 701.43d)", () => {
    it("Gust Walker — the offer, and the linked ability on the creature exerted", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Gust Walker",
                manaCost: "{1}{W}",
                typeLine: "Creature — Human Wizard",
                oracleText: `${OFFER} When you do, it gets +1/+1 and gains flying until end of turn. (An exerted creature won't untap during your next untap step.)`,
                power: "2",
                toughness: "2",
            })
        );
        if (outcome.state !== "ready") throw new Error(JSON.stringify(outcome));
        expect(outcome.definition.compiledStaticEffects).toEqual([
            {
                kind: "may-exert-as-attacks",
                id: "gust-walker-exert-offer",
                oracleText: OFFER,
            },
        ]);
        const [linked, ...more] = outcome.definition.triggerDescriptors!;
        expect(more).toEqual([]);
        expect(linked).toMatchObject({
            head: { kind: "exerted", scope: "self" },
            oracleText:
                "When you do, it gets +1/+1 and gains flying until end of turn.",
        });
        expect(linked!.effects).toMatchObject([
            { op: "pump", power: 1, toughness: 1 },
            { op: "grantAbility", ability: "flying" },
        ]);
    });

    it("the offer alone is an ability", () => {
        const outcome = outcomeOf(OFFER);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "ready")
            expect(outcome.definition.triggerDescriptors).toBeUndefined();
    });

    it.each([
        [
            "a condition on the offer",
            `If this creature hasn't been exerted this turn, you may exert it as it attacks. When you do, draw a card.`,
        ],
        [
            "an exert as another permanent attacks",
            "You may exert target creature as it attacks.",
        ],
        ["a sentence that is no linked ability", `${OFFER} Draw a card.`],
        [
            "a linked ability with no offer before it",
            "When you do, draw a card.",
        ],
    ])("refuses %s", (_name, text) => {
        expect(outcomeOf(text).state).toBe("unparsed");
    });
});
