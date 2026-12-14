// "you may have it deal X damage to <target>, where X is …" — the optional
// spelling of the source's own damage, counted over the
// whole battlefield. Gempalm Incinerator is the card the rule reads (its
// whole compile is the `ready` row in `data/oracle-compiled.json`); this file
// pins the count it lowers to and the neighbours the rule must refuse.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function creatureWith(line: string) {
    return compileCard(
        oracleCard({
            name: "Test Goblin",
            manaCost: "{2}{R}",
            typeLine: "Creature — Goblin",
            oracleText: line,
            power: "2",
            toughness: "1",
        })
    );
}

describe("have it deal damage", () => {
    it("lowers to a whole-board count behind an optional gate", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Gempalm Incinerator",
                manaCost: "{2}{R}",
                typeLine: "Creature — Goblin",
                oracleText:
                    "Cycling {1}{R} ({1}{R}, Discard this card: Draw a card.)\nWhen you cycle this card, you may have it deal X damage to target creature, where X is the number of Goblins on the battlefield.",
                power: "2",
                toughness: "1",
            })
        );
        expect(outcome.state).not.toBe("unparsed");
        const ability = JSON.stringify(
            "definition" in outcome ? outcome.definition : {}
        );
        expect(ability).toContain('"acrossAllPlayers":true');
        expect(ability).not.toContain('"controller":"controller","filter"');
    });

    it("refuses a head whose 'it' is not the source", () => {
        const outcome = creatureWith(
            "Whenever another creature enters, you may have it deal 1 damage to target creature."
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("refuses 'on the battlefield' beside a controller clause", () => {
        const outcome = creatureWith(
            "When you cycle this card, you may have it deal X damage to target creature, where X is the number of Goblins you control on the battlefield."
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("refuses 'on the battlefield' behind a graveyard count", () => {
        const outcome = creatureWith(
            "When you cycle this card, you may have it deal X damage to target creature, where X is the number of creature cards in your graveyard on the battlefield."
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("refuses 'have it' with another verb", () => {
        const outcome = creatureWith(
            "When you cycle this card, you may have it gain 2 life."
        );
        expect(outcome.state).toBe("unparsed");
    });
});
