// "Return <several target cards> from your graveyard to the battlefield": one
// instruction over the announced cards, so they enter together (CR 603.6a).
//
//  1. GOLDENS — a counted group, an X-wide one, a tapped one, one a promised
//     gift widens (CR 702.174m), and the distributive "each with".
//  2. REFUSALS — the neighbours these rules must not read (ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

const GROUP_RETURN = {
    op: "forEach",
    select: { set: "targets", zone: "graveyard" },
    simultaneous: true,
    effects: [{ op: "moveZone", target: { ref: "$each" }, to: "battlefield" }],
};

const spell = (
    oracleText: string,
    manaCost = "{3}{W}",
    name = "Test Group Return"
) =>
    compileCard(
        oracleCard({
            name,
            manaCost,
            typeLine: "Sorcery",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );

function definitionOf(outcome: ReturnType<typeof compileCard>) {
    expect(outcome.state).not.toBe("unparsed");
    if (outcome.state === "unparsed") throw new Error("unparsed");
    return outcome.definition;
}

describe("Group return — goldens", () => {
    it("Dewdrop Cure: the gift changes the number of targets (CR 702.174m)", () => {
        const fixture = GOLDEN_FIXTURES.find(
            (f) => f.card.name === "Dewdrop Cure"
        );
        const outcome = compileCard(fixture!.card);
        expect(outcome.state).toBe("ready");
        expect(sortKeys(definitionOf(outcome))).toEqual(
            sortKeys(fixture!.expected)
        );
    });

    it("a counted group, its bound printed without 'each'", () => {
        const text =
            "Return up to three target creature cards with mana value 1 or less from your graveyard to the battlefield.";
        const outcome = spell(text);
        expect(outcome.state).toBe("ready");
        const definition = definitionOf(outcome);
        expect(definition.targetRequirement).toEqual({
            type: "Creature",
            count: { min: 0, max: 3 },
            zone: "graveyard",
            controller: "you",
            mvFilter: { max: 1 },
        });
        expect(definition.effects).toEqual([GROUP_RETURN]);
    });

    it("an X-wide group (CR 107.3a)", () => {
        const outcome = spell(
            "Return X target creature cards with mana value 2 or less from your graveyard to the battlefield.",
            "{X}{W}{W}"
        );
        expect(outcome.state).toBe("ready");
        const definition = definitionOf(outcome);
        expect(definition.targetRequirement).toEqual({
            type: "Creature",
            count: "X",
            zone: "graveyard",
            controller: "you",
            mvFilter: { max: 2 },
        });
        expect(definition.effects).toEqual([GROUP_RETURN]);
    });

    it("tapped is part of every member's entry (CR 110.5b)", () => {
        const definition = definitionOf(
            spell(
                "Return up to two target land cards from your graveyard to the battlefield tapped."
            )
        );
        expect(definition.effects).toEqual([
            {
                ...GROUP_RETURN,
                effects: [{ ...GROUP_RETURN.effects[0], tapped: true }],
            },
        ]);
    });

    it("one target still moves by its slot", () => {
        const definition = definitionOf(
            spell(
                "Return target creature card from your graveyard to the battlefield."
            )
        );
        expect(definition.effects).toEqual([
            { op: "moveZone", target: { target: 0 }, to: "battlefield" },
        ]);
    });
});

describe("Group return — refusals (fail-closed, ADR 0105 § 2)", () => {
    it.each([
        // "Each with" distributes over a plural group, never over one card.
        "Return target creature card each with mana value 2 or less from your graveyard to the battlefield.",
        // A bound on the group's TOTAL is another restriction.
        "Return up to two target creature cards with total mana value 3 or less from your graveyard to the battlefield.",
        // A card that is no permanent card cannot enter (CR 110.4).
        "Return up to two target instant cards from your graveyard to the battlefield.",
        // An X nothing announces (CR 107.3).
        "Return X target creature cards from your graveyard to the battlefield.",
        // The sweep would read both graveyard groups (CR 601.2c).
        "Return two target creature cards from your graveyard to the battlefield. Return target artifact card from your graveyard to your hand.",
        "Return up to two target nonland permanent cards from your graveyard to your hand, then return up to two target land cards from your graveyard to the battlefield tapped.",
        // The entry riders of ONE returned card.
        "Return up to two target creature cards from your graveyard to the battlefield with a finality counter on it.",
        "Return two target creature cards from your graveyard to the battlefield tapped and attacking.",
        // A later sentence naming the returned cards reads no announced slot.
        "Return up to two target creature cards from your graveyard to the battlefield. Put a +1/+1 counter on each of them.",
        "Return up to two target creature cards from your graveyard to the battlefield. Put a +1/+1 counter on each of those creatures.",
        // An X-wide graveyard group goes nowhere but the battlefield.
        "Tap X target creature cards from your graveyard.",
    ])("%s", (oracleText) => {
        expect(spell(oracleText).state).toBe("unparsed");
    });

    it("an X-wide graveyard group is not returned to a hand", () => {
        expect(
            spell(
                "Return X target creature cards from your graveyard to your hand.",
                "{X}{B}"
            ).state
        ).toBe("unparsed");
    });
});
