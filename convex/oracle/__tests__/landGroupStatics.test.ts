// Statics over a group of permanents: "<group> enter tapped" (CR 614.1d) and
// "<lands> are <basic land type>" (CR 305.7), and the "As long as <self> has a
// <kind> counter on it" gate in front of a static (CR 122.1 + CR 611.3a).
//
// The group is the shared static-subject descriptor: "nonbasic lands",
// "creatures and nonbasic lands your opponents control", "artifacts, creatures,
// and lands …". Four layers:
//
//  1. GOLDEN fixtures — real Oracle cards compiled whole (Zhao, the Moon Slayer;
//     Blood Moon; Harbinger of the Seas; Kismet; Thalia, Heretic Cathar;
//     Archon of Emeria).
//  2. The shared group read the same behind every position that prints it.
//  3. REFUSALS — the neighbours stay unparsed.
//  4. BEHAVIOUR — the compiled definitions at the real land play and layer
//     derivation, each against a control that tells the two apart.

import { describe, expect, it } from "vitest";
import { getDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { abilitiesSuppressed } from "../../gre/constants";
import { applyPlayLand } from "../../gre/playLand";
import { checkStateBasedActions } from "../../gre/sba";
import { beginApplyingStaticEffects } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const ZHAO = oracleCard({
    oracleId: "94c64d41-d756-42b6-b0e7-0a351d64a68c",
    name: "Zhao, the Moon Slayer",
    manaCost: "{1}{R}",
    typeLine: "Legendary Creature — Human Soldier",
    oracleText:
        'Menace\nNonbasic lands enter tapped.\n{7}: Put a conqueror counter on Zhao.\nAs long as Zhao has a conqueror counter on him, nonbasic lands are Mountains. (They lose all other land types and abilities and have "{T}: Add {R}.")',
    power: "2",
    toughness: "2",
});

const BLOOD_MOON = oracleCard({
    oracleId: "94fac5fe-97d5-4c12-a80c-8efff9d853ae",
    name: "Blood Moon",
    manaCost: "{2}{R}",
    typeLine: "Enchantment",
    oracleText: "Nonbasic lands are Mountains.",
    power: undefined,
    toughness: undefined,
});

const HARBINGER = oracleCard({
    oracleId: "84910453-e5dc-4bff-8554-86a5f4ab2746",
    name: "Harbinger of the Seas",
    manaCost: "{1}{U}{U}",
    typeLine: "Creature — Merfolk Wizard",
    oracleText: "Nonbasic lands are Islands.",
    power: "2",
    toughness: "2",
});

const KISMET = oracleCard({
    oracleId: "81fdd1c4-d43b-4f8b-8712-7c2bf45a3e0b",
    name: "Kismet",
    manaCost: "{3}{W}",
    typeLine: "Enchantment",
    oracleText:
        "Artifacts, creatures, and lands your opponents control enter tapped.",
    power: undefined,
    toughness: undefined,
});

const THALIA = oracleCard({
    oracleId: "13be47e4-9da2-4f9e-baf0-db96f7777ccb",
    name: "Thalia, Heretic Cathar",
    manaCost: "{2}{W}",
    typeLine: "Legendary Creature — Human Soldier",
    oracleText:
        "First strike\nCreatures and nonbasic lands your opponents control enter tapped.",
    power: "3",
    toughness: "2",
});

const ARCHON = oracleCard({
    oracleId: "ceef2d5a-77ea-4e56-9806-fd1a2d5be400",
    name: "Archon of Emeria",
    manaCost: "{2}{W}",
    typeLine: "Creature — Archon",
    oracleText:
        "Flying\nEach player can't cast more than one spell each turn.\nNonbasic lands your opponents control enter tapped.",
    power: "2",
    toughness: "3",
});

const NONBASIC_LANDS = { types: ["Land"], excludeSupertypes: ["Basic"] };
const CONQUEROR_GATE = {
    kind: "source-has-counter",
    counterType: "conqueror",
} as const;

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(
            `${card.name} ${outcome.state}: ${JSON.stringify(outcome)}`
        );
    return outcome.definition;
}

describe("statics over a group — golden fixtures", () => {
    it("Zhao, the Moon Slayer: nonbasic lands enter tapped; a counter-gated Moon (CR 614.1d, 305.7, 611.3a)", () => {
        expect(sortKeys(compiled(ZHAO))).toEqual(
            sortKeys({
                name: "Zhao, the Moon Slayer",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Human", "Soldier"],
                manaCost: { X: 1, R: 1 },
                power: 2,
                toughness: 2,
                oracleText: ZHAO.oracleText,
                staticAbilities: ["menace"],
                activatedAbilities: [
                    {
                        id: "zhao-the-moon-slayer-ability",
                        oracleText: "{7}: Put a conqueror counter on Zhao.",
                        cost: { mana: { X: 7 } },
                        useStack: true,
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "conqueror",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    },
                ],
                compiledStaticEffects: [
                    {
                        kind: "enters-tapped-restriction",
                        id: "zhao-the-moon-slayer-enters-tapped-lock",
                        oracleText: "Nonbasic lands enter tapped.",
                        filter: {
                            types: "Land",
                            excludeSupertypes: ["Basic"],
                        },
                    },
                    {
                        kind: "ability-loss",
                        filter: NONBASIC_LANDS,
                        condition: CONQUEROR_GATE,
                    },
                    {
                        kind: "subtype-set",
                        filter: NONBASIC_LANDS,
                        subtypes: ["Mountain"],
                        condition: CONQUEROR_GATE,
                    },
                ],
            })
        );
    });

    it("Blood Moon: nonbasic lands are Mountains — the strip, then the land type (CR 305.7)", () => {
        expect(sortKeys(compiled(BLOOD_MOON))).toEqual(
            sortKeys({
                name: "Blood Moon",
                types: ["Enchantment"],
                manaCost: { X: 2, R: 1 },
                oracleText: "Nonbasic lands are Mountains.",
                compiledStaticEffects: [
                    { kind: "ability-loss", filter: NONBASIC_LANDS },
                    {
                        kind: "subtype-set",
                        filter: NONBASIC_LANDS,
                        subtypes: ["Mountain"],
                    },
                ],
            })
        );
    });

    it("Harbinger of the Seas: the plural Islands reads to the Island subtype (CR 305.6)", () => {
        expect(compiled(HARBINGER).compiledStaticEffects).toEqual([
            { kind: "ability-loss", filter: NONBASIC_LANDS },
            {
                kind: "subtype-set",
                filter: NONBASIC_LANDS,
                subtypes: ["Island"],
            },
        ]);
    });

    it("Kismet: a list of three bare types is their union, bound to opponents (CR 205.2a, 109.5)", () => {
        expect(sortKeys(compiled(KISMET))).toEqual(
            sortKeys({
                name: "Kismet",
                types: ["Enchantment"],
                manaCost: { X: 3, W: 1 },
                oracleText: KISMET.oracleText,
                compiledStaticEffects: [
                    {
                        kind: "enters-tapped-restriction",
                        id: "kismet-enters-tapped-lock",
                        oracleText: KISMET.oracleText,
                        filter: {
                            types: ["Artifact", "Creature", "Land"],
                            controllerRelation: "opponents",
                        },
                    },
                ],
            })
        );
    });

    it("Thalia, Heretic Cathar: a qualified member keeps its qualifier — a disjunction, not a union", () => {
        expect(compiled(THALIA).compiledStaticEffects).toEqual([
            {
                kind: "enters-tapped-restriction",
                id: "thalia-heretic-cathar-enters-tapped-lock",
                oracleText:
                    "Creatures and nonbasic lands your opponents control enter tapped.",
                filter: {
                    any: [{ types: ["Creature"] }, NONBASIC_LANDS],
                    controllerRelation: "opponents",
                },
            },
        ]);
    });

    it("Archon of Emeria: one qualified group under the controller clause", () => {
        expect(compiled(ARCHON).compiledStaticEffects).toContainEqual({
            kind: "enters-tapped-restriction",
            id: "archon-of-emeria-enters-tapped-lock",
            oracleText: "Nonbasic lands your opponents control enter tapped.",
            filter: {
                types: "Land",
                excludeSupertypes: ["Basic"],
                controllerRelation: "opponents",
            },
        });
    });
});

/** The clause alone, through the static slot. */
function clause(line: string) {
    const parsed = staticSlot.run(line, parseContext());
    expect(parsed.ok, `expected "${line}" to parse`).toBe(true);
    if (!parsed.ok || parsed.value.kind !== "static")
        throw new Error("not a static clause");
    return parsed.value.clause;
}

describe("the shared group — one reading behind every position", () => {
    it("'nonbasic lands' reads the same over lands, beside creatures, and behind a gate", () => {
        const lands = clause("Nonbasic lands are Mountains.");
        const listed = clause(
            "Creatures and nonbasic lands your opponents control enter tapped."
        );
        const gated = clause(
            "As long as this creature has a conqueror counter on it, nonbasic lands are Mountains."
        );
        if (lands.kind !== "set-characteristics") throw new Error(lands.kind);
        if (listed.kind !== "enters-tapped-lock") throw new Error(listed.kind);
        if (gated.kind !== "as-long-as") throw new Error(gated.kind);
        expect(lands.filter).toEqual(NONBASIC_LANDS);
        expect(listed.filter.any?.[1]).toEqual(NONBASIC_LANDS);
        expect(gated.condition).toEqual(CONQUEROR_GATE);
        expect(gated.others).toEqual([lands]);
    });
});

describe("statics over a group — refusals (fail-closed neighbours)", () => {
    const refused = [
        // Enters tapped: a group the entering permanent cannot answer.
        "Creatures played by your opponents enter tapped.",
        "Creatures enchanted player controls enter tapped.",
        "Tapped creatures your opponents control enter tapped.",
        "Attacking creatures enter tapped.",
        "Artifacts and lands you control enter tapped.",
        "As long as this creature is tapped, other permanents enter tapped.",
        // Land type: one basic land type, set over a group of lands only.
        "All Mountains are Plains.",
        "Nonbasic creatures are Mountains.",
        "Nonbasic lands are Wastes.",
        "Nonbasic lands are Mountains and Forests.",
        "Each land is a Swamp in addition to its other land types.",
        // The counter gate: this permanent, one named kind of counter.
        "As long as an opponent has a conqueror counter on them, nonbasic lands are Mountains.",
        "As long as this creature has a +1/+1 counter on it, nonbasic lands are Mountains.",
        "As long as this creature has a counter on it, nonbasic lands are Mountains.",
    ];
    for (const line of refused) {
        it(`REFUSES "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });
    }

    it("a gate with no condition slot is refused at lowering, never shipped ungated", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                typeLine: "Creature — Bear",
                oracleText:
                    "As long as this creature has a quest counter on it, players can't gain life.",
            })
        );
        expect(outcome.state).not.toBe("ready");
    });
});

// ── Behaviour ─────────────────────────────────────────────────────────────

const PLAINS_ID = "b1623d57-4729-4796-b3f7-f1837a05c6ed";
const TROPICAL_ISLAND_ID = "a9c6c759-aabf-44e7-ba8c-33c5df232b56";
const URBORG_ID = "19e1224f-82cb-4f41-8739-f880cba61bbb";

function asDefinition(
    card: ReturnType<typeof oracleCard>,
    id: string
): CardDefinition {
    return { ...compiled(card), id, rarity: "rare" };
}

/** p1 controls `sourceId`; `player` plays `landId` from hand. Whether the
 *  land entered tapped. */
function playLandBeside(
    definition: CardDefinition,
    landId: string,
    player: "p1" | "p2",
    onBoard = true
): boolean {
    return withTemporaryDefinition(definition, () => {
        const source = makeInstance(definition.id, {
            id: "source",
            controllerId: "p1",
            ownerId: "p1",
        });
        const land = makeInstance(getDefinition(landId).id, {
            id: "land",
            zone: "hand",
            controllerId: player,
            ownerId: player,
        });
        const state = makeState({
            activePlayerId: player,
            priorityPlayerId: player,
            players: [
                makePlayer("p1", {
                    battlefield: onBoard ? [source] : [],
                    hand: player === "p1" ? [land] : [],
                }),
                makePlayer("p2", { hand: player === "p2" ? [land] : [] }),
            ],
        });
        const mover = state.players.find((p) => p.id === player)!;
        applyPlayLand(state, mover, "land");
        return mover.battlefield.find((c) => c.id === "land")!.isTapped;
    });
}

describe("enters tapped over a group — the compiled definition at the real land play (CR 614.1d)", () => {
    const zhao = () => asDefinition(ZHAO, "compiled-zhao");
    const thalia = () => asDefinition(THALIA, "compiled-thalia");

    it("Zhao: a nonbasic land enters tapped, whoever plays it", () => {
        expect(playLandBeside(zhao(), TROPICAL_ISLAND_ID, "p2")).toBe(true);
        expect(playLandBeside(zhao(), TROPICAL_ISLAND_ID, "p1")).toBe(true);
    });

    it("Zhao control: a basic land enters untapped, and so does a nonbasic with no Zhao", () => {
        expect(playLandBeside(zhao(), PLAINS_ID, "p2")).toBeFalsy();
        expect(
            playLandBeside(zhao(), TROPICAL_ISLAND_ID, "p2", false)
        ).toBeFalsy();
    });

    it("Thalia: an opponent's nonbasic land enters tapped, their basic does not", () => {
        expect(playLandBeside(thalia(), TROPICAL_ISLAND_ID, "p2")).toBe(true);
        expect(playLandBeside(thalia(), PLAINS_ID, "p2")).toBeFalsy();
    });

    it("Thalia: her controller's own nonbasic land enters untapped (CR 109.5)", () => {
        expect(playLandBeside(thalia(), TROPICAL_ISLAND_ID, "p1")).toBeFalsy();
    });
});

describe("the counter-gated land type set — layer derivation (CR 305.7, 611.3a)", () => {
    const zhao = () => asDefinition(ZHAO, "compiled-zhao");

    function board(counters: Record<string, number>) {
        const source = makeInstance("compiled-zhao", {
            id: "zhao",
            controllerId: "p1",
            ownerId: "p1",
            counters,
        });
        const dual = makeInstance(getDefinition(TROPICAL_ISLAND_ID).id, {
            id: "dual",
            controllerId: "p2",
            ownerId: "p2",
        });
        const basic = makeInstance(getDefinition(PLAINS_ID).id, {
            id: "basic",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [source] }),
                makePlayer("p2", { battlefield: [dual, basic] }),
            ],
        });
        beginApplyingStaticEffects(state, source);
        checkStateBasedActions(state);
        return { state, source, dual, basic };
    }

    it("with no conqueror counter the nonbasic land keeps its types and abilities", () => {
        withTemporaryDefinition(zhao(), () => {
            const { dual } = board({});
            expect(dual.subtypes).toEqual(["Forest", "Island"]);
            expect(abilitiesSuppressed(dual)).toBe(false);
        });
    });

    it("with a conqueror counter it is a Mountain with no other abilities; a basic is untouched", () => {
        withTemporaryDefinition(zhao(), () => {
            const { dual, basic } = board({ conqueror: 1 });
            expect(dual.subtypes).toEqual(["Mountain"]);
            expect(abilitiesSuppressed(dual)).toBe(true);
            expect(basic.subtypes).toEqual(["Plains"]);
            expect(abilitiesSuppressed(basic)).toBe(false);
        });
    });

    it("Urborg, Tomb of Yawgmoth becomes a Mountain and its Swamp grant stops (CR 613.8a)", () => {
        withTemporaryDefinition(zhao(), () => {
            const { state, basic } = board({ conqueror: 1 });
            const urborg = makeInstance(getDefinition(URBORG_ID).id, {
                id: "urborg",
                controllerId: "p2",
                ownerId: "p2",
            });
            state.players[1].battlefield.push(urborg);
            beginApplyingStaticEffects(state, urborg);
            checkStateBasedActions(state);
            expect(urborg.subtypes).toEqual(["Mountain"]);
            expect(basic.subtypes).toEqual(["Plains"]);
        });
    });

    it("the counter arriving later turns the Moon on at the next derivation", () => {
        withTemporaryDefinition(zhao(), () => {
            const { state, source, dual } = board({});
            source.counters = { conqueror: 1 };
            checkStateBasedActions(state);
            expect(dual.subtypes).toEqual(["Mountain"]);
            expect(abilitiesSuppressed(dual)).toBe(true);
        });
    });
});
