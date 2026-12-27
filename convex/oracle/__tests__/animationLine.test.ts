// One object becomes a creature (issue #14304): "<subject> becomes a N/N
// [colours] [creature types] [artifact] creature [with <tail>]", read ONCE by
// `readAnimationLine` behind every subject `readOneAnimation` accepts:
//
//   the source       "This land becomes …", "This artifact becomes …"
//   a target         "Target land becomes …", "target noncreature artifact …"
//
// Three layers:
//  1. GOLDEN — one real corpus card per accepted form, compiled to exactly the
//     `animate` Op it must lower to.
//  2. THE SHARED PIECE — the same type line reads the same behind both
//     subjects.
//  3. REFUSALS — the neighbours the rule must NOT read (fail-closed): an
//     animation that keeps no type (CR 205.1a replaces them), a keyword the
//     registry does not name, a keyword beside a quoted ability, an artifact
//     target that may already carry creature types, a wrong article.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const EOT = { phase: "end-of-turn" };

type Card = ReturnType<typeof oracleCard>;

/** The whole definition of a card, failing the test if it is refused. */
function compiled(card: Card) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

/** The spans a refused card's lines stopped at. */
function refusedSpans(card: Card) {
    const outcome = compileCard(card);
    if (outcome.state !== "unparsed")
        throw new Error(`${card.name} parsed, but should not have`);
    return outcome.gaps.map((gap) => gap.attribution?.span ?? gap.reason);
}

/** The effects of the first activated ability that animates. */
function animateEffects(card: Card) {
    const def = compiled(card);
    return (def.activatedAbilities ?? []).find(
        (a) => a.effects?.[0]?.op === "animate"
    )?.effects;
}

function land(name: string, oracleText: string, oracleId = "x") {
    return oracleCard({
        oracleId,
        name,
        manaCost: "",
        typeLine: "Land",
        oracleText,
    });
}

describe("a land animating itself, read by the shared type line (CR 205.1b, 611.2a)", () => {
    // CR 105.1 — a colour PAIR, the duration printed first (CR 611.2a).
    it("compiles the whole card — Restless Reef", () => {
        const text =
            "This land enters tapped.\n{T}: Add {U} or {B}.\n{2}{U}{B}: Until end of turn, this land becomes a 4/4 blue and black Shark creature with deathtouch. It's still a land.\nWhenever this land attacks, target player mills four cards.";
        const ANIMATE_TEXT =
            "{2}{U}{B}: Until end of turn, this land becomes a 4/4 blue and black Shark creature with deathtouch. It's still a land.";
        expect(
            sortKeys(
                compiled(
                    land(
                        "Restless Reef",
                        text,
                        "df20f85b-5f81-4ee4-8487-55d90109ac36"
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Restless Reef",
                types: ["Land"],
                oracleText: text,
                entersTapped: true,
                activatedAbilities: [
                    {
                        id: "restless-reef-mana",
                        oracleText: "{T}: Add {U} or {B}.",
                        cost: { tap: true },
                        useStack: false,
                        manaChoices: [{ U: 1 }, { B: 1 }],
                    },
                    {
                        id: "restless-reef-ability-2",
                        oracleText: ANIMATE_TEXT,
                        cost: { mana: { X: 2, U: 1, B: 1 } },
                        useStack: true,
                        animatesSelf: true,
                        effects: [
                            {
                                op: "animate",
                                target: { ref: "$source" },
                                power: 4,
                                toughness: 4,
                                subtype: "Shark",
                                colors: ["U", "B"],
                                grantedAbilities: ["deathtouch"],
                                duration: EOT,
                            },
                        ],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "restless-reef-trigger",
                        oracleText:
                            "Whenever this land attacks, target player mills four cards.",
                        head: { kind: "attacks" },
                        targetRequirement: { type: "player", count: 1 },
                        effects: [
                            {
                                op: "mill",
                                player: { target: 0 },
                                count: 4,
                            },
                        ],
                    },
                ],
            })
        );
    });

    // CR 205.3m + CR 611.2a — no creature type but ALL of them after a
    // keyword, and no duration: the animation lasts as long as the land does.
    it("compiles the whole card — Soulstone Sanctuary", () => {
        const text =
            "{T}: Add {C}.\n{4}: This land becomes a 3/3 creature with vigilance and all creature types. It's still a land.";
        expect(
            sortKeys(
                compiled(
                    land(
                        "Soulstone Sanctuary",
                        text,
                        "3c0f99b8-0222-4fac-932a-eb5d77826564"
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Soulstone Sanctuary",
                types: ["Land"],
                oracleText: text,
                activatedAbilities: [
                    {
                        id: "soulstone-sanctuary-mana",
                        oracleText: "{T}: Add {C}.",
                        cost: { tap: true },
                        useStack: false,
                        manaProduced: { C: 1 },
                    },
                    {
                        id: "soulstone-sanctuary-ability-2",
                        oracleText:
                            "{4}: This land becomes a 3/3 creature with vigilance and all creature types. It's still a land.",
                        cost: { mana: { X: 4 } },
                        useStack: true,
                        animatesSelf: true,
                        effects: [
                            {
                                op: "animate",
                                target: { ref: "$source" },
                                power: 3,
                                toughness: 3,
                                allCreatureTypes: true,
                                grantedAbilities: ["vigilance"],
                            },
                        ],
                    },
                ],
            })
        );
    });

    // CR 205.3m — "with all creature types" alone, with a trailing duration.
    it("compiles all creature types alone — Mutavault", () => {
        const text =
            "{T}: Add {C}.\n{1}: This land becomes a 2/2 creature with all creature types until end of turn. It's still a land.";
        expect(sortKeys(animateEffects(land("Mutavault", text)))).toEqual(
            sortKeys([
                {
                    op: "animate",
                    target: { ref: "$source" },
                    power: 2,
                    toughness: 2,
                    allCreatureTypes: true,
                    duration: EOT,
                },
            ])
        );
    });

    // CR 702 — a list of two keywords.
    it("compiles a keyword pair — Celestial Colonnade", () => {
        const text =
            "This land enters tapped.\n{T}: Add {W} or {U}.\n{3}{W}{U}: Until end of turn, this land becomes a 4/4 white and blue Elemental creature with flying and vigilance. It's still a land.";
        expect(
            sortKeys(animateEffects(land("Celestial Colonnade", text)))
        ).toEqual(
            sortKeys([
                {
                    op: "animate",
                    target: { ref: "$source" },
                    power: 4,
                    toughness: 4,
                    subtype: "Elemental",
                    colors: ["W", "U"],
                    grantedAbilities: ["flying", "vigilance"],
                    duration: EOT,
                },
            ])
        );
    });

    // CR 205.3m — two creature types: the first `subtype`, the rest `subtypes`.
    it("compiles two creature types — Nantuko Monastery", () => {
        const text =
            "{T}: Add {C}.\nThreshold — {G}{W}: This land becomes a 4/4 green and white Insect Monk creature with first strike until end of turn. It's still a land. Activate only if there are seven or more cards in your graveyard.";
        expect(
            sortKeys(animateEffects(land("Nantuko Monastery", text)))
        ).toEqual(
            sortKeys([
                {
                    op: "animate",
                    target: { ref: "$source" },
                    power: 4,
                    toughness: 4,
                    subtype: "Insect",
                    subtypes: ["Monk"],
                    colors: ["G", "W"],
                    grantedAbilities: ["first strike"],
                    duration: EOT,
                },
            ])
        );
    });
});

describe('an artifact animating itself (CR 205.1b — "artifact creature" keeps its types)', () => {
    it("compiles a Keyrune with no rider — Golgari Keyrune", () => {
        const card = oracleCard({
            oracleId: "ec970eba-230a-4c41-874a-4a74abf3214e",
            name: "Golgari Keyrune",
            manaCost: "{3}",
            typeLine: "Artifact",
            oracleText:
                "{T}: Add {B} or {G}.\n{B}{G}: This artifact becomes a 2/2 black and green Insect artifact creature with deathtouch until end of turn.",
        });
        expect(sortKeys(animateEffects(card))).toEqual(
            sortKeys([
                {
                    op: "animate",
                    target: { ref: "$source" },
                    power: 2,
                    toughness: 2,
                    subtype: "Insect",
                    additionalTypes: ["Artifact"],
                    colors: ["B", "G"],
                    grantedAbilities: ["deathtouch"],
                    duration: EOT,
                },
            ])
        );
    });

    it('refuses a type line that drops "artifact" (CR 205.1a replaces the types)', () => {
        const card = oracleCard({
            oracleId: "x",
            name: "Golgari Keyrune",
            manaCost: "{3}",
            typeLine: "Artifact",
            oracleText:
                "{B}{G}: This artifact becomes a 2/2 black and green Insect creature with deathtouch until end of turn.",
        });
        expect(() => compiled(card)).toThrow(/unparsed/);
    });
});

describe("a target animated, read by the same type line (CR 115.1, 205.1b)", () => {
    // CR 611.2a — led duration, the types kept by "that's still a land".
    it("compiles an inline rider on a spell — Animate Land", () => {
        const def = compiled(
            oracleCard({
                oracleId: "b2bd58ea-b2c6-47f1-b082-7969f093bbc6",
                name: "Animate Land",
                manaCost: "{G}",
                typeLine: "Instant",
                oracleText:
                    "Until end of turn, target land becomes a 3/3 creature that's still a land.",
            })
        );
        expect(sortKeys(def.targetRequirement)).toEqual(
            sortKeys({ type: "Land", count: 1 })
        );
        expect(sortKeys(def.effects)).toEqual(
            sortKeys([
                {
                    op: "animate",
                    target: { target: 0 },
                    power: 3,
                    toughness: 3,
                    duration: EOT,
                },
            ])
        );
    });

    // CR 205.1b — "It's still a land." after a TARGET land.
    it("compiles the rider sentence after a target — Hydroform", () => {
        const def = compiled(
            oracleCard({
                oracleId: "d8b6ea82-da4e-4763-84b1-4caa214ed945",
                name: "Hydroform",
                manaCost: "{G}{U}",
                typeLine: "Instant",
                oracleText:
                    "Target land becomes a 3/3 Elemental creature with flying until end of turn. It's still a land.",
            })
        );
        expect(sortKeys(def.effects)).toEqual(
            sortKeys([
                {
                    op: "animate",
                    target: { target: 0 },
                    power: 3,
                    toughness: 3,
                    subtype: "Elemental",
                    grantedAbilities: ["flying"],
                    duration: EOT,
                },
            ])
        );
    });

    // CR 611.2a — no duration on a target: indefinite.
    it("compiles an indefinite target animation — Quirion Druid", () => {
        const card = oracleCard({
            oracleId: "cdc0621a-5a88-46a0-90fa-87ba1e7e1eb2",
            name: "Quirion Druid",
            manaCost: "{2}{G}",
            typeLine: "Creature — Elf Druid",
            oracleText:
                "{G}, {T}: Target land becomes a 2/2 green creature that's still a land. (This effect lasts indefinitely.)",
            power: "1",
            toughness: "2",
        });
        expect(sortKeys(animateEffects(card))).toEqual(
            sortKeys([
                {
                    op: "animate",
                    target: { target: 0 },
                    power: 2,
                    toughness: 2,
                    colors: ["G"],
                },
            ])
        );
    });

    // CR 205.1b — a NONCREATURE artifact target keeps its types by
    // "artifact creature".
    it("compiles a noncreature artifact target — Alloy Animist", () => {
        const card = oracleCard({
            oracleId: "4acacdd2-a736-43a2-ad67-891b9bd124f8",
            name: "Alloy Animist",
            manaCost: "{G}",
            typeLine: "Creature — Human Druid",
            oracleText:
                "{2}{G}: Until end of turn, target noncreature artifact you control becomes a 4/4 artifact creature.",
            power: "1",
            toughness: "1",
        });
        const ability = compiled(card).activatedAbilities?.[0];
        expect(sortKeys(ability?.targetRequirement)).toEqual(
            sortKeys({
                type: "Artifact",
                count: 1,
                excludeTypes: ["Creature"],
                controller: "you",
            })
        );
        expect(sortKeys(ability?.effects)).toEqual(
            sortKeys([
                {
                    op: "animate",
                    target: { target: 0 },
                    power: 4,
                    toughness: 4,
                    additionalTypes: ["Artifact"],
                    duration: EOT,
                },
            ])
        );
    });
});

describe("the shared type line reads the same behind both subjects", () => {
    const LINE =
        "a 3/3 green and blue Elemental Plant creature with reach and haste";
    const STRIP = (ops: readonly Record<string, unknown>[] | undefined) =>
        (ops ?? []).map(({ target: _target, ...rest }) => rest);

    it("source and target lower to the same characteristics", () => {
        const self = animateEffects(
            land(
                "Probe Land",
                `{1}: This land becomes ${LINE} until end of turn. It's still a land.`
            )
        );
        const target = compiled(
            oracleCard({
                oracleId: "x",
                name: "Probe Spell",
                manaCost: "{1}",
                typeLine: "Instant",
                oracleText: `Target land becomes ${LINE} until end of turn. It's still a land.`,
            })
        ).effects;
        expect(STRIP(self)).toEqual(STRIP(target));
        expect(sortKeys(STRIP(self))).toEqual(
            sortKeys([
                {
                    op: "animate",
                    power: 3,
                    toughness: 3,
                    subtype: "Elemental",
                    subtypes: ["Plant"],
                    colors: ["G", "U"],
                    grantedAbilities: ["reach", "haste"],
                    duration: EOT,
                },
            ])
        );
    });
});

describe("refused neighbours (fail-closed, ADR 0105 § 2)", () => {
    it("refuses a target animation that keeps no type — CR 205.1a", () => {
        const card = oracleCard({
            oracleId: "x",
            name: "Vivify",
            manaCost: "{2}{G}",
            typeLine: "Instant",
            oracleText: "Target land becomes a 3/3 creature until end of turn.",
        });
        expect(() => compiled(card)).toThrow(/unparsed/);
    });

    it("refuses a keyword the registry does not name bare — ward {3}", () => {
        const text =
            "{T}: Add {U}.\n{5}{U}: Until end of turn, this land becomes a 7/7 blue Giant creature with ward {3}. It's still a land.";
        expect(refusedSpans(land("Hall of Storm Giants", text))).toEqual([
            "Until end of turn, this land becomes a 7/7 blue Giant creature with ward {3}",
        ]);
    });

    it("refuses a keyword beside a quoted ability — Hive of the Eye Tyrant", () => {
        const text =
            "{T}: Add {B}.\n{3}{B}: Until end of turn, this land becomes a 3/3 black Beholder creature with menace and \"Whenever this creature attacks, exile target card from defending player's graveyard.\" It's still a land.";
        expect(refusedSpans(land("Hive of the Eye Tyrant", text)).length).toBe(
            1
        );
    });

    it("refuses an artifact target that may already be a creature", () => {
        const card = oracleCard({
            oracleId: "x",
            name: "The Mechanist, Aerial Artisan",
            manaCost: "{2}{U}",
            typeLine: "Legendary Creature — Human Artificer",
            oracleText:
                "{T}: Until end of turn, target artifact token you control becomes a 3/1 Construct artifact creature with flying.",
            power: "1",
            toughness: "3",
        });
        expect(() => compiled(card)).toThrow(/unparsed/);
    });

    // CR 205.1b — "[creature types] artifact creature" replaces the creature
    // types the target had (a Kindred artifact keeps some); the Op only adds.
    it("refuses creature types on an artifact-creature target with no rider", () => {
        const card = oracleCard({
            oracleId: "x",
            name: "Probe",
            manaCost: "{G}",
            typeLine: "Instant",
            oracleText:
                "Until end of turn, target noncreature artifact you control becomes a 4/4 Construct artifact creature.",
        });
        expect(() => compiled(card)).toThrow(/unparsed/);
    });

    it("refuses a colour word after the creature types", () => {
        const text =
            "{1}: This land becomes a 2/2 Elemental blue creature until end of turn. It's still a land.";
        expect(refusedSpans(land("Probe Land", text)).length).toBe(1);
    });

    it("refuses an article that does not agree with the P/T", () => {
        const text =
            "{1}: This land becomes an 2/2 Elemental creature until end of turn. It's still a land.";
        expect(refusedSpans(land("Probe Land", text)).length).toBe(1);
    });

    it('refuses "that\'s still a land" after a subject that is no land', () => {
        const card = oracleCard({
            oracleId: "x",
            name: "Probe",
            manaCost: "{G}",
            typeLine: "Instant",
            oracleText:
                "Until end of turn, target noncreature artifact you control becomes a 4/4 artifact creature that's still a land.",
        });
        expect(() => compiled(card)).toThrow(/unparsed/);
    });
});
