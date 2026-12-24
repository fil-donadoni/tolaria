// "You may cast creature spells from your graveyard by foraging in addition to
// paying their other costs" and its finality rider (CR 601.2b, CR 701.61a,
// CR 122.1h). Golden on Osteomancer Adept, refusals on the neighbours.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const PERMISSION =
    "Until end of turn, you may cast creature spells from your graveyard by foraging in addition to paying their other costs.";
const RIDER =
    "If you cast a spell this way, that creature enters with a finality counter on it.";

const effectsOf = (text: string) => {
    const outcome = compileCard(
        oracleCard({
            name: "Osteomancer Adept",
            manaCost: "{1}{B}",
            typeLine: "Creature — Squirrel Warlock",
            power: "2",
            toughness: "2",
            oracleText: `Deathtouch\n{T}: ${text} (To forage, exile three cards from your graveyard or sacrifice a Food.)`,
        })
    );
    return outcome.state === "ready"
        ? outcome.definition.activatedAbilities?.[0]?.effects
        : outcome.state;
};

describe("graveyard cast by foraging — golden fixture", () => {
    it("Osteomancer Adept: the permission with its finality rider", () => {
        expect(sortKeys(effectsOf(`${PERMISSION} ${RIDER}`))).toEqual(
            sortKeys([
                {
                    op: "grantGraveyardPlay",
                    player: "controller",
                    actions: ["cast"],
                    cardTypes: ["Creature"],
                    additionalCost: "forage",
                    entersWithCounter: "finality",
                },
            ])
        );
    });
});

describe("graveyard cast by foraging — refused neighbours (fail-closed)", () => {
    it("the rider without its permission", () => {
        expect(effectsOf(`Draw a card. ${RIDER}`)).toBe("unparsed");
    });

    it("a permission paid with life is not this one", () => {
        expect(effectsOf(PERMISSION.replace("foraging", "paying 1 life"))).toBe(
            "unparsed"
        );
    });
});
