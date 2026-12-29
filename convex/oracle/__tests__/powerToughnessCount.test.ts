// "<self>'s power and toughness are each / power is / toughness is equal to
// [N plus] [twice] <count> [plus <count>]" (CR 604.3, 208.2a, issue #15222).
//
//  1. GOLDENS — a real corpus card per side, count and arithmetic form.
//  2. REFUSALS — the neighbours it must not read, fail-closed.
//  3. BEHAVIOUR — compiled cards, registered as-is, sized by the engine off a
//     real board and off the projection the client reads.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import {
    offBattlefieldPower,
    offBattlefieldToughness,
} from "../../gre/zoneCharacteristics";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function definitionOf(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.name}: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

/** A creature printed `power`/`toughness` with this rules text. */
const creature = (
    name: string,
    box: string,
    oracleText: string,
    row: Partial<OracleCard> = {}
): OracleCard => {
    const [power, toughness] = box.split("/");
    return oracleCard({ name, power, toughness, oracleText, ...row });
};

const both = (name: string, amount: string) =>
    `${name}'s power and toughness are each equal to ${amount}.`;
const power = (name: string, amount: string) =>
    `${name}'s power is equal to ${amount}.`;
const toughness = (name: string, amount: string) =>
    `${name}'s toughness is equal to ${amount}.`;

const YOUR_CREATURES = {
    kind: "controlled-permanents",
    filter: { types: ["Creature"], controllerRelation: "you" },
};
const YOUR_LANDS = {
    kind: "controlled-permanents",
    filter: { types: ["Land"], controllerRelation: "you" },
};
const SPELLS_IN_YOUR_GRAVEYARD = {
    kind: "controller-graveyard-cards",
    types: ["Instant", "Sorcery"],
};
const YOUR_HAND = { kind: "controller-hand-cards" };

const ALLOSAURUS_RIDER = creature(
    "Allosaurus Rider",
    "1+*/1+*",
    both("Allosaurus Rider", "1 plus the number of lands you control")
);
const MARO = creature(
    "Maro",
    "*/*",
    both("Maro", "the number of cards in your hand")
);
const BRONZE_GUARDIAN = creature(
    "Bronze Guardian",
    "*/5",
    power("Bronze Guardian", "the number of artifacts you control")
);
const YAVIMAYA_KAVU = creature(
    "Yavimaya Kavu",
    "*/*",
    [
        power(
            "Yavimaya Kavu",
            "the number of red creatures on the battlefield"
        ),
        toughness(
            "Yavimaya Kavu",
            "the number of green creatures on the battlefield"
        ),
    ].join("\n")
);

describe("power and/or toughness equal to a count — goldens", () => {
    it("Snow Villiers: the whole definition, toughness printed", () => {
        const text = power(
            "Snow Villiers",
            "the number of creatures you control"
        );
        expect(
            definitionOf(
                creature("Snow Villiers", "*/3", text, {
                    manaCost: "{2}{W}",
                    typeLine: "Legendary Creature — Human Rebel Monk",
                })
            )
        ).toEqual({
            name: "Snow Villiers",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Human", "Rebel", "Monk"],
            manaCost: { X: 2, W: 1 },
            power: 0,
            toughness: 3,
            oracleText: text,
            compiledStaticEffects: [
                {
                    kind: "pt-cda",
                    appliesTo: "self",
                    defines: "power",
                    count: YOUR_CREATURES,
                },
            ],
        });
    });

    it.each([
        // One side, the other printed.
        [
            "People of the Woods",
            "1/*",
            toughness(
                "People of the Woods",
                "the number of Forests you control"
            ),
            {
                defines: "toughness",
                count: {
                    kind: "controlled-permanents",
                    filter: {
                        types: ["Land"],
                        subtypes: ["Forest"],
                        controllerRelation: "you",
                    },
                },
            },
            [1, 0],
        ],
        [
            "Haughty Djinn",
            "*/4",
            power(
                "Haughty Djinn",
                "the number of instant and sorcery cards in your graveyard"
            ),
            { defines: "power", count: SPELLS_IN_YOUR_GRAVEYARD },
            [0, 4],
        ],
        // Counts.
        ["Maro", "*/*", MARO.oracleText, { count: YOUR_HAND }, [0, 0]],
        [
            "Beast of Burden",
            "*/*",
            both(
                "Beast of Burden",
                "the number of creatures on the battlefield"
            ),
            {
                count: {
                    kind: "battlefield-permanents",
                    filter: { types: ["Creature"] },
                },
            },
            [0, 0],
        ],
        [
            "Pestilence Rats",
            "*/3",
            power(
                "Pestilence Rats",
                "the number of other Rats on the battlefield"
            ),
            {
                defines: "power",
                count: {
                    kind: "battlefield-permanents",
                    filter: {
                        subtypes: ["Rat"],
                        excludeSource: true,
                    },
                },
            },
            [0, 3],
        ],
        [
            "Wilderness Elemental",
            "*/3",
            power(
                "Wilderness Elemental",
                "the number of nonbasic lands your opponents control"
            ),
            {
                defines: "power",
                count: {
                    kind: "battlefield-permanents",
                    filter: {
                        types: ["Land"],
                        excludeSupertypes: ["Basic"],
                        controllerRelation: "opponents",
                    },
                },
            },
            [0, 3],
        ],
        [
            "Lord of Extinction",
            "*/*",
            both("Lord of Extinction", "the number of cards in all graveyards"),
            { count: { kind: "graveyard-cards" } },
            [0, 0],
        ],
        [
            "Consuming Aberration",
            "*/*",
            both(
                "Consuming Aberration",
                "the number of cards in your opponents' graveyards"
            ),
            { count: { kind: "graveyard-cards", whose: "opponents" } },
            [0, 0],
        ],
        // Arithmetic.
        [
            "Allosaurus Rider",
            "1+*/1+*",
            ALLOSAURUS_RIDER.oracleText,
            { plus: 1, count: YOUR_LANDS },
            [0, 0],
        ],
        [
            "Aysen Crusader",
            "2+*/2+*",
            both(
                "Aysen Crusader",
                "2 plus the number of Soldiers and Warriors you control"
            ),
            {
                plus: 2,
                count: {
                    kind: "controlled-permanents",
                    filter: {
                        subtypes: ["Soldier", "Warrior"],
                        controllerRelation: "you",
                    },
                },
            },
            [0, 0],
        ],
        [
            "Nighthawk Scavenger",
            "1+*/3",
            power(
                "Nighthawk Scavenger",
                "1 plus the number of card types among cards in your opponents' graveyards"
            ),
            {
                defines: "power",
                plus: 1,
                count: { kind: "graveyard-card-types", whose: "opponents" },
            },
            [0, 3],
        ],
        [
            "Masumaro, First to Live",
            "*/*",
            both("Masumaro", "twice the number of cards in your hand"),
            { times: 2, count: YOUR_HAND },
            [0, 0],
        ],
        [
            "Abomination of Llanowar",
            "*/*",
            both(
                "Abomination of Llanowar",
                "the number of Elves you control plus the number of Elf cards in your graveyard"
            ),
            {
                count: {
                    kind: "sum",
                    of: [
                        {
                            kind: "controlled-permanents",
                            filter: {
                                subtypes: ["Elf"],
                                controllerRelation: "you",
                            },
                        },
                        {
                            kind: "controller-graveyard-cards",
                            subtypes: ["Elf"],
                        },
                    ],
                },
            },
            [0, 0],
        ],
        [
            "Dauntless Dourbark",
            "*/*",
            both(
                "Dauntless Dourbark",
                "the number of Forests you control plus the number of Treefolk you control"
            ),
            {
                count: {
                    kind: "sum",
                    of: [
                        {
                            kind: "controlled-permanents",
                            filter: {
                                types: ["Land"],
                                subtypes: ["Forest"],
                                controllerRelation: "you",
                            },
                        },
                        {
                            kind: "controlled-permanents",
                            filter: {
                                subtypes: ["Treefolk"],
                                controllerRelation: "you",
                            },
                        },
                    ],
                },
            },
            [0, 0],
        ],
    ])("%s (%s)", (name, box, text, size, base) => {
        const definition = definitionOf(
            creature(name, box, text, {
                typeLine: name.includes(",")
                    ? "Legendary Creature — Spirit"
                    : "Creature — Spirit",
            })
        );
        expect(definition.compiledStaticEffects).toEqual([
            { kind: "pt-cda", appliesTo: "self", ...size },
        ]);
        expect([definition.power, definition.toughness]).toEqual(base);
    });

    it("Yavimaya Kavu: each line defines its own side", () => {
        const on = (color: string) => ({
            kind: "battlefield-permanents",
            filter: { types: ["Creature"], colors: [color] },
        });
        expect(definitionOf(YAVIMAYA_KAVU).compiledStaticEffects).toEqual([
            {
                kind: "pt-cda",
                appliesTo: "self",
                defines: "power",
                count: on("R"),
            },
            {
                kind: "pt-cda",
                appliesTo: "self",
                defines: "toughness",
                count: on("G"),
            },
        ]);
    });

    it("Brotherhood Vertibird: a Vehicle crews onto the printed 0/4 the ability adds to", () => {
        const definition = definitionOf(
            creature(
                "Brotherhood Vertibird",
                "*/4",
                `Flying\n${power("Brotherhood Vertibird", "the number of artifacts you control")}\nCrew 2`,
                { manaCost: "{3}", typeLine: "Artifact — Vehicle" }
            )
        );
        expect([definition.power, definition.toughness]).toEqual([0, 4]);
        expect(definition.compiledStaticEffects).toEqual([
            {
                kind: "pt-cda",
                appliesTo: "self",
                defines: "power",
                count: {
                    kind: "controlled-permanents",
                    filter: {
                        types: ["Artifact"],
                        controllerRelation: "you",
                    },
                },
            },
        ]);
    });
});

describe("power and/or toughness equal to a count — refusals", () => {
    const state = (box: string, text: string) =>
        compileCard(creature("Test Star", box, text)).state;

    it.each([
        // Quantities that are not these counts.
        ["*/*", both("Test Star", "your life total")],
        ["*/5", power("Test Star", "your devotion to red")],
        [
            "*/5",
            power(
                "Test Star",
                "the greatest mana value among artifacts you control"
            ),
        ],
        ["*/*", both("Test Star", "the number of fade counters on it")],
        ["*/*", both("Test Star", "the number of creatures")],
        ["*/*", both("Test Star", "the number of cards in your library")],
        ["*/*", both("Test Star", "the number of creatures they control")],
        [
            "*/*",
            both("Test Star", "the number of cards in target opponent's hand"),
        ],
        [
            "*/*",
            both(
                "Test Star",
                "the number of other creature cards in your graveyard"
            ),
        ],
        [
            "*/3",
            power(
                "Test Star",
                "the number of noncreature, nonland cards in your graveyard"
            ),
        ],
        [
            "*/*",
            both(
                "Test Star",
                "the number of nonbasic land cards in your opponents' graveyards"
            ),
        ],
        // Arithmetic nobody prints with these counts.
        [
            "1+*/1+*",
            both("Test Star", "1 plus twice the number of lands you control"),
        ],
        [
            "*/*",
            both("Test Star", "three times the number of lands you control"),
        ],
        [
            "*/*",
            both(
                "Test Star",
                "twice the number of lands you control plus the number of cards in your hand"
            ),
        ],
        ["*/*", both("Test Star", "the number of lands you control minus 1")],
        // Another card's name.
        ["*/*", both("Maro", "the number of cards in your hand")],
    ])("refuses %s %s", (box, text) => {
        expect(state(box, text)).toBe("unparsed");
    });

    it("refuses a printed box the text does not define", () => {
        const lands = "the number of lands you control";
        expect(state("*/3", power("Test Star", lands))).not.toBe("unparsed");
        // The side the line leaves alone needs a printed number …
        expect(state("*/*", power("Test Star", lands))).toBe("unparsed");
        // … and the side it defines a star, plus the N it adds.
        expect(state("2/3", power("Test Star", lands))).toBe("unparsed");
        expect(state("1+*/3", power("Test Star", lands))).toBe("unparsed");
        expect(state("*/3", power("Test Star", `1 plus ${lands}`))).toBe(
            "unparsed"
        );
        expect(state("2+*/2+*", both("Test Star", `1 plus ${lands}`))).toBe(
            "unparsed"
        );
        // Two lines over one side define it twice.
        expect(
            state(
                "*/3",
                `${power("Test Star", lands)}\n${power("Test Star", "the number of cards in your hand")}`
            )
        ).toBe("unparsed");
    });

    it("refuses a token carrying a one-sided or modified line: its key holds a bare count", () => {
        const token = (line: string) =>
            state(
                "1/1",
                `When this creature enters, create a green Ooze creature token with "${line}"`
            );
        expect(
            token(both("This token", "the number of cards in your hand"))
        ).not.toBe("unparsed");
        expect(
            token(both("This token", "twice the number of cards in your hand"))
        ).toBe("unparsed");
        expect(
            token(both("This token", "1 plus the number of lands you control"))
        ).toBe("unparsed");
        expect(
            token(power("This token", "the number of lands you control"))
        ).toBe("unparsed");
    });
});

describe("sized by the engine (CR 604.3, 613.4a)", () => {
    const ID = "compiled-sized-15222";

    type Side = {
        battlefield?: string[];
        graveyard?: string[];
        hand?: string[];
    };

    /** The P/T of `card` under p1, on the server's board and on the client's. */
    function size(
        card: OracleCard,
        mine: Side,
        theirs: Side = {},
        owner: "p1" | "p2" = "p1"
    ): string {
        const cards = (
            owner: string,
            zone: "battlefield" | "graveyard" | "hand",
            names: string[] = []
        ) =>
            names.map((name, i) =>
                makeInstance(getCardByName(name).id, {
                    id: `${owner}-${zone}-${i}`,
                    zone,
                    controllerId: owner,
                    ownerId: owner,
                })
            );
        const player = (id: string, side: Side) => ({
            graveyard: cards(id, "graveyard", side.graveyard),
            hand: cards(id, "hand", side.hand),
        });
        let read = "";
        withTemporaryDefinition(
            { ...definitionOf(card), id: ID, rarity: "rare" },
            () => {
                const subject = makeInstance(ID, {
                    id: "subject",
                    controllerId: "p1",
                    ownerId: owner,
                });
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            ...player("p1", mine),
                            battlefield: [
                                subject,
                                ...cards("p1", "battlefield", mine.battlefield),
                            ],
                        }),
                        makePlayer("p2", {
                            ...player("p2", theirs),
                            battlefield: cards(
                                "p2",
                                "battlefield",
                                theirs.battlefield
                            ),
                        }),
                    ],
                });
                read = `${getEffectivePower(state, subject)}/${getEffectiveToughness(state, subject)}`;
                const wire = projectPublicState(state, 1, "p2");
                const slim = wire.players[0].battlefield.find(
                    (c) => c.id === "subject"
                )!;
                expect(
                    `${getEffectivePower(wire, slim)}/${getEffectiveToughness(wire, slim)}`
                ).toBe(read);
            }
        );
        return read;
    }

    it("1 plus: Allosaurus Rider counts its controller's lands", () => {
        expect(size(ALLOSAURUS_RIDER, {})).toBe("1/1");
        expect(
            size(
                ALLOSAURUS_RIDER,
                { battlefield: ["Forest", "Island"] },
                { battlefield: ["Swamp"] }
            )
        ).toBe("3/3");
    });

    it("power alone: Bronze Guardian keeps its printed toughness", () => {
        expect(
            size(BRONZE_GUARDIAN, { battlefield: ["Ornithopter", "Forest"] })
        ).toBe("1/5");
    });

    it("cards in hand: Maro, read by the opponent's client too", () => {
        expect(
            size(MARO, { hand: ["Forest", "Forest"] }, { hand: ["Island"] })
        ).toBe("2/2");
    });

    it("twice: Masumaro", () => {
        const masumaro = creature(
            "Masumaro",
            "*/*",
            both("Masumaro", "twice the number of cards in your hand")
        );
        expect(size(masumaro, { hand: ["Forest", "Forest", "Forest"] })).toBe(
            "6/6"
        );
    });

    it("two lines, two sides: Yavimaya Kavu counts red and green everywhere", () => {
        expect(
            size(
                { ...YAVIMAYA_KAVU, manaCost: "{2}{R}{G}" },
                { battlefield: ["Grizzly Bears"] },
                { battlefield: ["Goblin King", "Grizzly Bears"] }
            )
        ).toBe("2/3");
    });

    it("a permanent counted by two terms counts twice: Dauntless Dourbark", () => {
        const dourbark = creature(
            "Dauntless Dourbark",
            "*/*",
            both(
                "Dauntless Dourbark",
                "the number of Forests you control plus the number of Treefolk you control"
            ),
            { typeLine: "Creature — Treefolk Warrior" }
        );
        expect(size(dourbark, { battlefield: ["Forest", "Forest"] })).toBe(
            "3/3"
        );
    });

    it("graveyards: all of them, or your opponents' alone", () => {
        const mine = { graveyard: ["Forest", "Lightning Bolt"] };
        const theirs = { graveyard: ["Grizzly Bears"] };
        const sized = (amount: string, box = "*/*") =>
            size(
                creature("Test Star", box, both("Test Star", amount)),
                mine,
                theirs
            );
        expect(sized("the number of cards in all graveyards")).toBe("3/3");
        expect(sized("the number of cards in your opponents' graveyards")).toBe(
            "1/1"
        );
        expect(
            sized(
                "1 plus the number of card types among cards in your opponents' graveyards",
                "1+*/1+*"
            )
        ).toBe("2/2");
    });

    it("other: Pestilence Rats does not count itself", () => {
        const rats = creature(
            "Pestilence Rats",
            "*/3",
            power(
                "Pestilence Rats",
                "the number of other Rats on the battlefield"
            ),
            { typeLine: "Creature — Rat" }
        );
        expect(size(rats, {}, { battlefield: ["Plague Rats"] })).toBe("1/3");
    });

    it("a stolen permanent reads its controller, not its owner (CR 109.5)", () => {
        const mine = { hand: ["Forest"], graveyard: ["Forest", "Forest"] };
        const theirs = { hand: ["Island", "Island", "Island"] };
        expect(size(MARO, mine, theirs, "p2")).toBe("1/1");
        const counted = creature(
            "Test Star",
            "*/*",
            both(
                "Test Star",
                "the number of cards in your opponents' graveyards"
            )
        );
        expect(size(counted, mine, theirs, "p2")).toBe("0/0");
    });

    it("a creature type counts a Kindred permanent that is no creature (CR 109.2, 308.2)", () => {
        const dourbark = creature(
            "Dauntless Dourbark",
            "*/*",
            both("Dauntless Dourbark", "the number of Treefolk you control"),
            { typeLine: "Creature — Treefolk Warrior" }
        );
        expect(size(dourbark, { battlefield: ["Lignify"] })).toBe("2/2");
    });

    it("outside the battlefield only the counted side is unknown (CR 208.2a)", () => {
        const sidesOf = (card: OracleCard) => {
            let read: (number | undefined)[] = [];
            withTemporaryDefinition(
                { ...definitionOf(card), id: ID, rarity: "rare" },
                () => {
                    const def = getDefinition(ID);
                    read = [
                        offBattlefieldPower(def, null),
                        offBattlefieldToughness(def, null),
                    ];
                }
            );
            return read;
        };
        const commander = creature(
            "Wintermoor Commander",
            "2/*",
            toughness(
                "Wintermoor Commander",
                "the number of Knights you control"
            )
        );
        expect(sidesOf(BRONZE_GUARDIAN)).toEqual([undefined, 5]);
        expect(sidesOf(commander)).toEqual([2, undefined]);
        expect(sidesOf(MARO)).toEqual([undefined, undefined]);
    });
});
