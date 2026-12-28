// "This land enters tapped unless you control <a condition>" (CR 614.1d) — the
// entry gate reads its object through the shared controls clause: the check
// lands' "a Forest or a Plains" (a union of two subtypes, either one counts), a
// planeswalker, a legendary creature, "a Mount or Vehicle", and the count "two or
// more basic lands" (the Battle for Zendikar tango lands). The land itself is
// never counted: it is not on the battlefield while the replacement is checked.

import { describe, expect, it } from "vitest";
import { glacialFortress } from "../../cards/sets/m10/colorless.cards";
import { dalkovanEncampment } from "../../cards/sets/tdm/colorless.cards";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const ctx = parseContext();

function land(name: string, oracleText: string, typeLine = "Land") {
    return oracleCard({
        name,
        manaCost: "",
        typeLine,
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

function gate(line: string) {
    const parsed = staticSlot.run(line, ctx);
    expect(parsed.ok, `expected "${line}" to parse`).toBe(true);
    if (!parsed.ok || parsed.value.kind !== "static")
        throw new Error("not a static clause");
    const clause = parsed.value.clause;
    if (clause.kind !== "enters-tapped-unless-controls")
        throw new Error(`not the entry gate: ${clause.kind}`);
    return clause.condition;
}

describe("enters tapped unless you control a <type> or a <type> (CR 614.1d / 305.6)", () => {
    it.each([
        ["a Forest or a Plains", ["Forest", "Plains"]],
        ["an Island or a Swamp", ["Island", "Swamp"]],
        ["a Plains or an Island", ["Plains", "Island"]],
        ["a Swamp or a Mountain", ["Swamp", "Mountain"]],
    ])(
        "reads %s as one controls count over either subtype",
        (object, subtypes) => {
            expect(
                gate(`This land enters tapped unless you control ${object}.`)
            ).toEqual({ kind: "controls", filter: { subtypes }, atLeast: 1 });
        }
    );

    it("golden — Drowned Catacomb compiles whole, the subtype union as data", () => {
        const oracleText =
            "This land enters tapped unless you control an Island or a Swamp.\n{T}: Add {U} or {B}.";
        const outcome = compileCard(land("Drowned Catacomb", oracleText));
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Drowned Catacomb",
                types: ["Land"],
                oracleText,
                entersTappedUnlessControls: {
                    kind: "controls",
                    filter: { subtypes: ["Island", "Swamp"] },
                    atLeast: 1,
                },
                activatedAbilities: [
                    {
                        id: "drowned-catacomb-mana",
                        oracleText: "{T}: Add {U} or {B}.",
                        cost: { tap: true },
                        useStack: false,
                        manaChoices: [{ U: 1 }, { B: 1 }],
                    },
                ],
            })
        );
    });

    it("Great Arashin City compiles ready, its gate the Forest-or-Plains count", () => {
        const outcome = compileCard(
            land(
                "Great Arashin City",
                "This land enters tapped unless you control a Forest or a Plains.\n{T}: Add {B}.\n{1}{B}, {T}, Exile a creature card from your graveyard: Create a 1/1 white Spirit creature token."
            )
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.entersTappedUnlessControls).toEqual({
            kind: "controls",
            filter: { subtypes: ["Forest", "Plains"] },
            atLeast: 1,
        });
    });

    it("gold — the hand-written check lands declare exactly what the rule reads", () => {
        expect(glacialFortress().entersTappedUnlessControls).toEqual(
            gate(
                "This land enters tapped unless you control a Plains or an Island."
            )
        );
        expect(dalkovanEncampment().entersTappedUnlessControls).toEqual(
            gate(
                "This land enters tapped unless you control a Swamp or a Mountain."
            )
        );
    });

    it("the union is the shared controls object: an 'as long as' static reads it too", () => {
        const parsed = staticSlot.run(
            "This creature gets +1/+1 as long as you control a Forest or a Plains.",
            ctx
        );
        expect(parsed.ok).toBe(true);
        expect(JSON.stringify(parsed.ok ? parsed.value : null)).toContain(
            '"subtypes":["Forest","Plains"]'
        );
    });

    it("the union is the shared controls object: an intervening 'if' reads it too", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Union Probe",
                manaCost: "{1}{G}",
                typeLine: "Creature — Bear",
                oracleText:
                    "When this creature enters, if you control a Forest or a Plains, draw a card.",
                power: "2",
                toughness: "2",
            })
        );
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(JSON.stringify(outcome.definition)).toContain(
            '"subtypes":["Forest","Plains"]'
        );
    });

    it.each([
        [
            "an article mismatch",
            "This land enters tapped unless you control an Plains or a Swamp.",
        ],
        [
            "a subtype beside a card type",
            "This land enters tapped unless you control a Forest or a creature.",
        ],
        [
            "a plural side",
            "This land enters tapped unless you control a Forests or a Plains.",
        ],
        [
            "a supertyped side",
            "This land enters tapped unless you control a basic land or a Forest.",
        ],
        [
            "three subtypes",
            "This land enters tapped unless you control a Plains, an Island, or a Swamp.",
        ],
        [
            "another controller",
            "This land enters tapped unless an opponent controls a Forest or a Plains.",
        ],
    ])("REFUSES %s", (_label, line) => {
        expect(staticSlot.run(line, ctx).ok).toBe(false);
    });
});

describe("enters tapped unless you control <any singular descriptor> (CR 614.1d)", () => {
    it("golden — Dedicated Commons compiles whole, the planeswalker gate as data", () => {
        const oracleText =
            "This land enters tapped unless you control a planeswalker.\n{T}: Add {R} or {W}.";
        const outcome = compileCard(land("Dedicated Commons", oracleText));
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Dedicated Commons",
                types: ["Land"],
                oracleText,
                entersTappedUnlessControls: {
                    kind: "controls",
                    filter: { types: ["Planeswalker"] },
                    atLeast: 1,
                },
                activatedAbilities: [
                    {
                        id: "dedicated-commons-mana",
                        oracleText: "{T}: Add {R} or {W}.",
                        cost: { tap: true },
                        useStack: false,
                        manaChoices: [{ R: 1 }, { W: 1 }],
                    },
                ],
            })
        );
    });

    it("reads a supertyped creature (CR 205.4c), under the card's own name", () => {
        const outcome = compileCard(
            land(
                "Mines of Moria",
                "Mines of Moria enters tapped unless you control a legendary creature.\n{T}: Add {R}.",
                "Legendary Land"
            )
        );
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.entersTappedUnlessControls).toEqual({
            kind: "controls",
            filter: { types: ["Creature"], supertypes: ["Legendary"] },
            atLeast: 1,
        });
    });

    it("reads a bare subtype or-list (Country Roads)", () => {
        expect(
            gate(
                "This land enters tapped unless you control a Mount or Vehicle."
            )
        ).toEqual({
            kind: "controls",
            filter: { subtypes: ["Mount", "Vehicle"] },
            atLeast: 1,
        });
    });

    it.each([
        [
            "another permanent (the land is never on the battlefield to exclude)",
            "This land enters tapped unless you control another land.",
        ],
        [
            "a life total",
            "This land enters tapped unless a player has 13 or less life.",
        ],
        [
            "an opponent count",
            "This land enters tapped unless you have two or more opponents.",
        ],
        [
            "your opponents' count",
            "This land enters tapped unless your opponents control eight or more lands.",
        ],
    ])("REFUSES %s", (_label, line) => {
        expect(staticSlot.run(line, ctx).ok).toBe(false);
    });
});

describe("enters tapped unless you control N or more <permanents> (CR 614.1d)", () => {
    it("golden — Canopy Vista compiles whole, the basic-land count as data", () => {
        const oracleText =
            "({T}: Add {G} or {W}.)\nThis land enters tapped unless you control two or more basic lands.";
        const outcome = compileCard(
            land("Canopy Vista", oracleText, "Land — Forest Plains")
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Canopy Vista",
                types: ["Land"],
                subtypes: ["Forest", "Plains"],
                oracleText,
                entersTappedUnlessControls: {
                    kind: "controls",
                    filter: { types: ["Land"], supertypes: ["Basic"] },
                    atLeast: 2,
                },
            })
        );
    });

    it("REFUSES a numeral count", () => {
        expect(
            staticSlot.run(
                "This land enters tapped unless you control 2 or more basic lands.",
                ctx
            ).ok
        ).toBe(false);
    });
});
