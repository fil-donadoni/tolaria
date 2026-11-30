// Ward keyword lines (CR 702.21a, issue #7769): "Ward {N}" alone or inside a
// keyword run, and the dashed "Ward—Pay N life.", "Ward—Discard a card.",
// "Ward—Sacrifice a Food." and "Ward—Sacrifice three nonland permanents." lines.
//
//  1. GOLDEN fixtures — a real corpus card compiled whole produces the keyword
//     string and nothing else; the trigger is `expandWard`'s (ADR 0054).
//  2. The compiled string reaches the ENGINE: a compiled definition, registered,
//     counters an opponent's spell. A string alone would be a ward that never
//     counters anything (the Guard A shape), so the golden does not prove this.
//  3. REFUSALS — every printed neighbour with no `MayPayCost` reading.
//     Fail-closed is pinned, not assumed (ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { applyMayPaySubmit } from "../../gre/pendingChoiceSubmit";
import {
    emitBecameTargetEvents,
    processPendingActionTriggers,
    resolveTopOfStack,
} from "../../gre/state";
import { parseWard } from "../../cards/abilities/ward";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { keywordLineSlot } from "../grammar/slots/keywordLine";
import { oracleCard, parseContext } from "./oracle.fixture";

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

function readLine(line: string) {
    return keywordLineSlot.run(line, parseContext());
}

const TOMAKUL_TEXT =
    "Ward {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)";
const LORD_OF_CHANGE_TEXT =
    "Flying, ward {3}\nArchitect of Deception — When this creature enters, draw three cards.";
const SUNSET_SABOTEUR_TEXT =
    "Menace\nWard—Discard a card.\nWhenever this creature attacks, put a +1/+1 counter on target creature an opponent controls.";
const SIRE_TEXT =
    "Reach, first strike\nVigilance, menace\nTrample, lifelink\nWard—Pay 7 life.";

describe("Ward keyword lines — goldens (CR 702.21a)", () => {
    it('reads "Ward {2}" alone, past its reminder (Tomakul Honor Guard)', () => {
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Tomakul Honor Guard",
                        manaCost: "{1}{G}",
                        typeLine: "Creature — Human Soldier",
                        oracleText: TOMAKUL_TEXT,
                        power: "3",
                        toughness: "1",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Tomakul Honor Guard",
                types: ["Creature"],
                subtypes: ["Human", "Soldier"],
                manaCost: { X: 1, G: 1 },
                power: 3,
                toughness: 1,
                oracleText: TOMAKUL_TEXT,
                staticAbilities: ["ward {2}"],
            })
        );
    });

    it('reads "ward {N}" inside a keyword run (Lord of Change)', () => {
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Lord of Change",
                        manaCost: "{6}{U}",
                        typeLine: "Creature — Demon",
                        oracleText: LORD_OF_CHANGE_TEXT,
                        power: "6",
                        toughness: "6",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Lord of Change",
                types: ["Creature"],
                subtypes: ["Demon"],
                manaCost: { X: 6, U: 1 },
                power: 6,
                toughness: 6,
                oracleText: LORD_OF_CHANGE_TEXT,
                staticAbilities: ["flying", "ward {3}"],
                compiledTriggeredAbilities: [
                    {
                        id: "lord-of-change-trigger",
                        oracleText:
                            "Architect of Deception — When this creature enters, draw three cards.",
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            { op: "draw", player: "controller", count: 3 },
                        ],
                    },
                ],
            })
        );
    });

    it('reads a dashed "Ward—Pay N life." line (Sire of Seven Deaths)', () => {
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Sire of Seven Deaths",
                        manaCost: "{7}",
                        typeLine: "Creature — Eldrazi",
                        oracleText: SIRE_TEXT,
                        power: "7",
                        toughness: "7",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Sire of Seven Deaths",
                types: ["Creature"],
                subtypes: ["Eldrazi"],
                manaCost: { X: 7 },
                power: 7,
                toughness: 7,
                oracleText: SIRE_TEXT,
                staticAbilities: [
                    "reach",
                    "first strike",
                    "vigilance",
                    "menace",
                    "trample",
                    "lifelink",
                    "ward—pay 7 life",
                ],
            })
        );
    });
});

describe("Ward dashed action costs — goldens (CR 702.21a)", () => {
    it('reads a dashed "Ward—Discard a card." line (Sunset Saboteur)', () => {
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Sunset Saboteur",
                        manaCost: "{1}{B}",
                        typeLine: "Creature — Human Rogue",
                        oracleText: SUNSET_SABOTEUR_TEXT,
                        power: "4",
                        toughness: "1",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Sunset Saboteur",
                types: ["Creature"],
                subtypes: ["Human", "Rogue"],
                manaCost: { X: 1, B: 1 },
                power: 4,
                toughness: 1,
                oracleText: SUNSET_SABOTEUR_TEXT,
                staticAbilities: ["menace", "ward—discard a card"],
                compiledTriggeredAbilities: [
                    {
                        id: "sunset-saboteur-trigger",
                        oracleText:
                            "Whenever this creature attacks, put a +1/+1 counter on target creature an opponent controls.",
                        head: { kind: "attacks" },
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            controller: "opponent",
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { target: 0 },
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });

    // Ygra, Eater of All prints the line beside clauses outside this rule, so
    // the slot is read on its real line alone.
    it('reads a dashed "Ward—Sacrifice a Food." line (Ygra, Eater of All)', () => {
        const read = readLine("Ward—Sacrifice a Food.");
        expect(read.ok && read.value).toMatchObject({
            kind: "keywords",
            keywords: [{ ability: "ward—sacrifice a food" }],
        });
    });

    // Valgavoth, Terror Eater prints it beside clauses outside this rule.
    it('reads a dashed "Ward—Sacrifice three nonland permanents." line (Valgavoth, Terror Eater)', () => {
        const read = readLine("Ward—Sacrifice three nonland permanents.");
        expect(read.ok && read.value).toMatchObject({
            kind: "keywords",
            keywords: [{ ability: "ward—sacrifice three nonland permanents" }],
        });
    });

    it("expands each dashed action cost into the payment `that player` makes", () => {
        expect(parseWard("ward—discard a card")?.cost).toEqual({
            hand: {
                action: "discard",
                requirements: [{ filter: {}, count: 1 }],
            },
        });
        expect(parseWard("ward—sacrifice a food")?.cost).toEqual({
            permanent: {
                action: "sacrifice",
                filter: { subtypes: ["Food"] },
                count: 1,
            },
        });
        expect(
            parseWard("ward—sacrifice three nonland permanents")?.cost
        ).toEqual({
            permanent: {
                action: "sacrifice",
                filter: { excludeTypes: "Land" },
                count: 3,
            },
        });
    });
});

describe("a compiled ward counters in the engine (CR 702.21a)", () => {
    const REMOVAL_ID = "ward-line-removal";
    registerTokenDefinition({
        id: REMOVAL_ID,
        name: REMOVAL_ID,
        rarity: "common",
        manaCost: { X: 1 },
        types: ["Instant"],
        targetRequirement: { type: "Creature", count: 1 },
        effects: [{ op: "destroy", target: { target: 0 } }],
    });

    const FOOD_ID = "ward-line-food-token";
    registerTokenDefinition({
        id: FOOD_ID,
        name: "Food",
        rarity: "common",
        types: ["Artifact"],
        subtypes: ["Food"],
    });

    /** What the targeting player holds that could pay the cost: an action
     *  cost nobody can pay never asks (CR 118.3), so the decline is a choice
     *  only with something to give up. */
    function targeter(form: string) {
        if (form === "discard")
            return makePlayer("p1", {
                hand: [makeInstance(REMOVAL_ID, { id: "spare1" })],
            });
        if (form === "sacrifice")
            return makePlayer("p1", {
                battlefield: [makeInstance(FOOD_ID, { id: "food1" })],
            });
        return makePlayer("p1");
    }

    it.each([
        ["mana", "ward-line-mana", "Ward {2}"],
        ["life", "ward-line-life", "Ward—Pay 2 life."],
        ["discard", "ward-line-discard", "Ward—Discard a card."],
        ["sacrifice", "ward-line-food", "Ward—Sacrifice a Food."],
    ])(
        "the %s form: declined, the targeting spell is countered",
        (form, id, oracleText) => {
            registerTokenDefinition({
                ...compiled(oracleCard({ name: id, oracleText })),
                id,
                rarity: "common",
            });
            const warded = makeInstance(id, {
                id: "warded1",
                controllerId: "p2",
                ownerId: "p2",
            });
            const state = makeState({
                players: [
                    targeter(form),
                    makePlayer("p2", { battlefield: [warded] }),
                ],
            });
            const spell = pushSpell(state, REMOVAL_ID, "p1", [
                { type: "permanent", id: "warded1" },
            ]);
            emitBecameTargetEvents(
                state,
                spell.targets,
                "p1",
                spell.id,
                "spell"
            );
            processPendingActionTriggers(state);
            expect(
                state.stack[state.stack.length - 1]?.triggeredAbilityId
            ).toBe("ward");
            expect(resolveTopOfStack(state)).toBeNull();
            applyMayPaySubmit(state, { playerId: "p1", accept: false });
            expect(state.stack).toHaveLength(0);
            expect(
                state.players[0].graveyard.some((c) => c.id === spell.id)
            ).toBe(true);
        }
    );
});

describe("a compiled dashed action ward is paid by the targeting player (CR 702.21a)", () => {
    const REMOVAL_ID = "ward-line-paid-removal";
    const FOOD_ID = "ward-line-paid-food";
    registerTokenDefinition({
        id: REMOVAL_ID,
        name: REMOVAL_ID,
        rarity: "common",
        manaCost: { X: 1 },
        types: ["Instant"],
        targetRequirement: { type: "Creature", count: 1 },
        effects: [{ op: "destroy", target: { target: 0 } }],
    });
    registerTokenDefinition({
        id: FOOD_ID,
        name: "Food",
        rarity: "common",
        types: ["Artifact"],
        subtypes: ["Food"],
    });

    it.each([
        ["discard", "ward-paid-discard", "Ward—Discard a card.", "spare1"],
        ["sacrifice", "ward-paid-food", "Ward—Sacrifice a Food.", "food1"],
    ])(
        "the %s form: accepted, the payer gives the card up and the spell stays",
        (_form, id, oracleText, paidId) => {
            registerTokenDefinition({
                ...compiled(oracleCard({ name: id, oracleText })),
                id,
                rarity: "common",
            });
            const warded = makeInstance(id, {
                id: "warded1",
                controllerId: "p2",
                ownerId: "p2",
            });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        hand: [makeInstance(REMOVAL_ID, { id: "spare1" })],
                        battlefield: [makeInstance(FOOD_ID, { id: "food1" })],
                    }),
                    makePlayer("p2", { battlefield: [warded] }),
                ],
            });
            const spell = pushSpell(state, REMOVAL_ID, "p1", [
                { type: "permanent", id: "warded1" },
            ]);
            emitBecameTargetEvents(
                state,
                spell.targets,
                "p1",
                spell.id,
                "spell"
            );
            processPendingActionTriggers(state);
            expect(resolveTopOfStack(state)).toBeNull();
            applyMayPaySubmit(state, { playerId: "p1", accept: true });
            expect(state.players[0].graveyard.map((c) => c.id)).toContain(
                paidId
            );
            expect(state.stack.map((item) => item.id)).toEqual([spell.id]);
        }
    );
});

describe("a compiled three-nonland sacrifice ward is paid with nonland permanents only (CR 702.21a, CR 701.21a)", () => {
    const REMOVAL_ID = "ward-line-nonland-removal";
    const RELIC_ID = "ward-line-nonland-relic";
    const LAND_ID = "ward-line-nonland-land";
    const WARDED_ID = "ward-line-nonland-warded";
    registerTokenDefinition({
        id: REMOVAL_ID,
        name: REMOVAL_ID,
        rarity: "common",
        manaCost: { X: 1 },
        types: ["Instant"],
        targetRequirement: { type: "Creature", count: 1 },
        effects: [{ op: "destroy", target: { target: 0 } }],
    });
    registerTokenDefinition({
        id: RELIC_ID,
        name: RELIC_ID,
        rarity: "common",
        types: ["Artifact"],
    });
    registerTokenDefinition({
        id: LAND_ID,
        name: LAND_ID,
        rarity: "common",
        types: ["Land"],
    });
    registerTokenDefinition({
        ...compiled(
            oracleCard({
                name: WARDED_ID,
                oracleText: "Ward—Sacrifice three nonland permanents.",
            })
        ),
        id: WARDED_ID,
        rarity: "common",
    });

    function targetedState(relics: number) {
        const warded = makeInstance(WARDED_ID, {
            id: "warded1",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        ...Array.from({ length: relics }, (_, i) =>
                            makeInstance(RELIC_ID, { id: `relic${i + 1}` })
                        ),
                        makeInstance(LAND_ID, { id: "land1" }),
                        makeInstance(LAND_ID, { id: "land2" }),
                    ],
                }),
                makePlayer("p2", { battlefield: [warded] }),
            ],
        });
        const spell = pushSpell(state, REMOVAL_ID, "p1", [
            { type: "permanent", id: "warded1" },
        ]);
        emitBecameTargetEvents(state, spell.targets, "p1", spell.id, "spell");
        processPendingActionTriggers(state);
        return { state, spell };
    }

    it("accepted, the payer sacrifices three nonland permanents and the spell stays", () => {
        const { state, spell } = targetedState(3);
        expect(resolveTopOfStack(state)).toBeNull();
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        expect(state.players[0].graveyard.map((c) => c.id).sort()).toEqual([
            "relic1",
            "relic2",
            "relic3",
        ]);
        expect(state.players[0].battlefield.map((c) => c.id).sort()).toEqual([
            "land1",
            "land2",
        ]);
        expect(state.stack.map((item) => item.id)).toEqual([spell.id]);
    });

    it("lands do not count: with two nonland permanents the spell is countered", () => {
        const { state, spell } = targetedState(2);
        resolveTopOfStack(state);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].graveyard.some((c) => c.id === spell.id)).toBe(
            true
        );
        expect(state.players[0].battlefield).toHaveLength(4);
    });
});

describe("Ward refusals — no `MayPayCost` reading (ADR 0105 § 2)", () => {
    it.each([
        ["a coloured mana ward", "Ward {W}"],
        ["a multi-symbol mana ward", "Ward {2}{B}"],
        ["a variable mana ward", "Ward {X}"],
        ["a free ward", "Ward {0}"],
        ["an unbraced number", "Ward 2"],
        ["a random discard ward", "Ward—Discard a card at random."],
        ["a discard-or-pay ward", "Ward—Discard a card or pay {3}."],
        ["a sacrifice ward of another kind", "Ward—Sacrifice a creature."],
        ["a two-Food sacrifice ward", "Ward—Sacrifice two Foods."],
        [
            "a sacrifice ward of another count",
            "Ward—Sacrifice two nonland permanents.",
        ],
        ["a mana-and-life pair", "Ward—{2}, Pay 2 life."],
        [
            "a life amount the card computes",
            "Ward—Pay life equal to this creature's power.",
        ],
        ["a free life ward", "Ward—Pay 0 life."],
        ["a dashed ward with no full stop", "Ward—Pay 2 life"],
        ["a dashed ward inside a run", "Flying, ward—pay 2 life"],
    ])("REFUSES %s", (_why, line) => {
        expect(readLine(line).ok).toBe(false);
    });

    it("REFUSES a whole card on a ward it cannot read", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Discard Warded",
                oracleText: "Ward—Discard a card at random.",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
