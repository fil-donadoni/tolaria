// "This spell costs {X} less to cast, where X is the greatest | total power |
// toughness | mana value among | of <permanents> you control" (issue #14880,
// CR 601.2f): the self cost reduction measured over a characteristic of the
// caster's permanents.
//
//  1. GOLDEN fixtures — a real corpus row compiled whole, one per form the
//     corpus prints on a card this line alone keeps out:
//       - greatest mana value, a subtype (Sunderflock)
//       - greatest power, creatures (Molten Monstrosity)
//       - total power, creatures (Ghalta, Primal Hunger)
//       - total power, creatures with a keyword (The Lord of the Eagles)
//       - total mana value, a negated type (Nyxborn Behemoth)
//     The two toughness forms sit on cards with other gaps (Ghalta the
//     Immovable, The Pride of Hull Clade), so their clause is read alone.
//  2. REFUSALS — the printed neighbours the rule must NOT read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { aggregateSelfCostReductionRule } from "../grammar/shared/staticClause";
import { oracleCard, parseContext } from "./oracle.fixture";

/** The compiled `selfCostReduction` of a corpus row, which must be `ready`. */
function reductionOf(card: Parameters<typeof oracleCard>[0]) {
    const outcome = compileCard(oracleCard(card));
    expect(outcome.state).toBe("ready");
    return outcome.state === "ready"
        ? outcome.definition.selfCostReduction
        : undefined;
}

const line = (x: string): string =>
    `This spell costs {X} less to cast, where X is ${x}`;

const read = (x: string) =>
    aggregateSelfCostReductionRule.run(line(x), parseContext());

describe("aggregate self cost reduction — golden fixtures (CR 601.2f)", () => {
    it("Sunderflock: the greatest mana value among Elementals", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "c01b221f-3993-43ab-8cde-b42fb344e2a7",
                name: "Sunderflock",
                manaCost: "{7}{U}{U}",
                typeLine: "Creature — Elemental",
                oracleText:
                    "This spell costs {X} less to cast, where X is the greatest mana value among Elementals you control.\nFlying\nWhen this creature enters, if you cast it, return all non-Elemental creatures to their owners' hands.",
                power: "5",
                toughness: "5",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        const { definition } = outcome;
        expect(definition.manaCost).toEqual({ X: 7, U: 2 });
        expect(definition.staticAbilities).toEqual(["flying"]);
        expect(definition.selfCostReduction).toEqual({
            costReduction: {
                perCount: { X: 1 },
                countFilter: { subtypes: ["Elemental"] },
                measure: { aggregate: "greatest", characteristic: "manaValue" },
            },
        });
    });

    it("Molten Monstrosity: the greatest power among creatures", () => {
        expect(
            reductionOf({
                name: "Molten Monstrosity",
                manaCost: "{7}{R}",
                typeLine: "Creature — Hellion",
                oracleText:
                    "This spell costs {X} less to cast, where X is the greatest power among creatures you control.\nTrample",
                power: "5",
                toughness: "5",
            })
        ).toEqual({
            costReduction: {
                perCount: { X: 1 },
                countFilter: { types: ["Creature"] },
                measure: { aggregate: "greatest", characteristic: "power" },
            },
        });
    });

    it("Ghalta, Primal Hunger: the total power of creatures", () => {
        expect(
            reductionOf({
                name: "Ghalta, Primal Hunger",
                manaCost: "{10}{G}{G}",
                typeLine: "Legendary Creature — Elder Dinosaur",
                oracleText:
                    "This spell costs {X} less to cast, where X is the total power of creatures you control.\nTrample (This creature can deal excess combat damage to the player or planeswalker it's attacking.)",
                power: "12",
                toughness: "12",
            })
        ).toEqual({
            costReduction: {
                perCount: { X: 1 },
                countFilter: { types: ["Creature"] },
                measure: { aggregate: "total", characteristic: "power" },
            },
        });
    });

    it("The Lord of the Eagles: the total power of creatures with flying", () => {
        expect(
            reductionOf({
                name: "The Lord of the Eagles",
                manaCost: "{7}{U}{U}",
                typeLine: "Legendary Creature — Bird Noble",
                oracleText:
                    "Flash\nThis spell costs {X} less to cast, where X is the total power of creatures you control with flying.\nFlying",
                power: "8",
                toughness: "8",
            })
        ).toEqual({
            costReduction: {
                perCount: { X: 1 },
                countFilter: { types: ["Creature"], requireAbility: "flying" },
                measure: { aggregate: "total", characteristic: "power" },
            },
        });
    });

    it("Nyxborn Behemoth: the total mana value of noncreature enchantments", () => {
        expect(
            reductionOf({
                name: "Nyxborn Behemoth",
                manaCost: "{10}{G}{G}",
                typeLine: "Enchantment Creature — Beast",
                oracleText:
                    "This spell costs {X} less to cast, where X is the total mana value of noncreature enchantments you control.\nTrample\n{1}{G}, Sacrifice another enchantment: This creature gains indestructible until end of turn.",
                power: "10",
                toughness: "10",
            })
        ).toEqual({
            costReduction: {
                perCount: { X: 1 },
                countFilter: {
                    types: ["Enchantment"],
                    excludeTypes: ["Creature"],
                },
                measure: { aggregate: "total", characteristic: "manaValue" },
            },
        });
    });

    it.each([
        ["the greatest toughness among creatures you control", "greatest"],
        ["the total toughness of creatures you control", "total"],
    ])("reads %s", (phrase, aggregate) => {
        const result = read(phrase);
        expect(result.ok && result.value).toEqual({
            kind: "aggregate-self-cost-reduction",
            filter: { types: ["Creature"] },
            aggregate,
            characteristic: "toughness",
        });
    });
});

describe("aggregate self cost reduction — refusals", () => {
    it.each([
        // Excalibur, Sword of Eden: no historic predicate on the filter.
        "the total mana value of historic permanents you control",
        // Cavern-Hoard Dragon: a count, over another player's board.
        "the greatest number of artifacts an opponent controls",
        // Chandra's Incinerator: a turn history.
        "the total amount of noncombat damage dealt to your opponents this turn",
        // CR 109.5 — another board, or every board.
        "the greatest power among creatures an opponent controls",
        "the greatest power among creatures",
        // CR 208.3 — a noncreature permanent has no power.
        "the total power of artifacts you control",
        // The preposition belongs to the aggregate.
        "the total power among creatures you control",
        "the greatest power of creatures you control",
    ])("refuses %s", (phrase) => {
        expect(read(phrase).ok).toBe(false);
    });
});
