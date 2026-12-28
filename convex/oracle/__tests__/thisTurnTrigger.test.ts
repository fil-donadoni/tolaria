// "Whenever <event> this turn, …" (CR 603.7b) and "When <that | target
// creature> dies this turn, …" (CR 603.7a, CR 700.4), issue #14342.
//
//  1. GOLDEN — real corpus cards compiled whole, from four positions: a
//     chapter, a spell, an activated ability and a triggered ability. The
//     card-dependent forms sit in `grammar/fixtures.ts`.
//  2. ONE PIECE — one sentence compiles to one Op wherever it is printed.
//  3. REFUSALS — the neighbours this rule must NOT read.
//  4. The two sentences The Naked Time's body needed: "it" behind an
//     "enters" head, and "put a counter on X and it gains …".

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import type { CompiledDefinition } from "../types";
import { oracleCard } from "./oracle.fixture";

function compiled(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}

const spell = (oracleText: string, name = "Test Spell") =>
    oracleCard({ name, manaCost: "{R}", typeLine: "Instant", oracleText });
const creature = (oracleText: string) =>
    oracleCard({
        name: "Test Creature",
        manaCost: "{R}",
        typeLine: "Creature — Bear",
        oracleText,
        power: "2",
        toughness: "2",
    });

describe("the golden cards", () => {
    it("Glimpse of Nature — a spell, a cast head", () => {
        const oracleText =
            "Whenever you cast a creature spell this turn, draw a card.";
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Glimpse of Nature",
                        manaCost: "{G}",
                        typeLine: "Sorcery",
                        oracleText,
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Glimpse of Nature",
                types: ["Sorcery"],
                manaCost: { G: 1 },
                oracleText,
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "this-turn-whenever",
                        head: {
                            kind: "spell-cast",
                            scope: "you",
                            filter: { types: ["Creature"] },
                        },
                        oracleText,
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
            })
        );
    });

    it("Showdown of the Skalds — a chapter, a target announced at each firing (CR 603.3d)", () => {
        const sentence =
            "Whenever you cast a spell this turn, put a +1/+1 counter on target creature you control.";
        const definition = compiled(
            oracleCard({
                name: "Showdown of the Skalds",
                manaCost: "{2}{R}{W}",
                typeLine: "Enchantment — Saga",
                layout: "saga",
                oracleText: `(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI — Exile the top four cards of your library. Until the end of your next turn, you may play those cards.\nII, III — ${sentence}`,
            })
        );
        expect(definition.chapterAbilities?.[1]).toEqual({
            chapters: [2, 3],
            oracleText: `II, III — ${sentence}`,
            effects: [
                {
                    op: "delayedTrigger",
                    timing: "this-turn-whenever",
                    head: { kind: "spell-cast", scope: "you" },
                    oracleText: sentence,
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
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
        });
    });

    it("Graceful Reprieve — the watched creature is the spell's target, the body reads the death", () => {
        const oracleText =
            "When target creature dies this turn, return that card to the battlefield under its owner's control.";
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Graceful Reprieve",
                        manaCost: "{1}{W}",
                        typeLine: "Instant",
                        oracleText,
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Graceful Reprieve",
                types: ["Instant"],
                manaCost: { X: 1, W: 1 },
                oracleText,
                targetRequirement: { type: "Creature", count: 1 },
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "dies",
                        oracleText,
                        watch: { target: 0 },
                        effects: [
                            {
                                op: "moveZone",
                                target: { ref: "$event.card" },
                                to: "battlefield",
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Grim Javelineer — a triggered ability, 'that creature' its announced target", () => {
        const definition = compiled(
            oracleCard({
                name: "Grim Javelineer",
                manaCost: "{2}{B}",
                typeLine: "Creature — Human Warrior",
                power: "3",
                toughness: "2",
                oracleText:
                    "Whenever you attack, target attacking creature gets +1/+0 until end of turn. When that creature dies this turn, surveil 1. (Look at the top card of your library. You may put that card into your graveyard.)",
            })
        );
        expect(definition.triggerDescriptors?.[0]?.effects?.[1]).toEqual({
            op: "delayedTrigger",
            timing: "dies",
            oracleText: "When that creature dies this turn, surveil 1.",
            watch: { target: 0 },
            effects: [
                {
                    op: "scryReorder",
                    player: "controller",
                    count: 1,
                    destination: "graveyard",
                },
            ],
        });
    });
});

describe("one sentence, one Op, wherever it is printed", () => {
    const sentence =
        "Whenever a creature you control enters this turn, put a +1/+1 counter on it and it gains haste until end of turn.";
    const op = compiled(spell(sentence)).effects;

    it("reads the spell's Op", () => {
        expect(op).toEqual([
            {
                op: "delayedTrigger",
                timing: "this-turn-whenever",
                head: {
                    kind: "entered",
                    scope: "yours",
                    filter: { types: ["Creature"] },
                },
                oracleText: sentence,
                effects: [
                    {
                        op: "counters",
                        action: "add",
                        counter: "+1/+1",
                        target: { ref: "$event.instanceId" },
                        count: 1,
                    },
                    {
                        op: "grantAbility",
                        target: { ref: "$event.instanceId" },
                        ability: "haste",
                        duration: { phase: "end-of-turn" },
                    },
                ],
            },
        ]);
    });

    it("is the same from a chapter, an activated, a loyalty and a triggered ability", () => {
        const saga = compiled(
            oracleCard({
                name: "Test Saga",
                manaCost: "{R}",
                typeLine: "Enchantment — Saga",
                layout: "saga",
                oracleText: `(As this Saga enters and after your draw step, add a lore counter. Sacrifice after II.)\nI — Draw a card.\nII — ${sentence}`,
            })
        );
        expect(saga.chapterAbilities?.[1]?.effects).toEqual(op);
        const activated = compiled(creature(`{1}{R}: ${sentence}`));
        expect(activated.activatedAbilities?.[0]?.effects).toEqual(op);
        const loyalty = compiled(
            oracleCard({
                name: "Test Walker",
                manaCost: "{R}",
                typeLine: "Legendary Planeswalker — Test",
                loyalty: "3",
                oracleText: `+1: ${sentence}`,
            })
        );
        expect(loyalty.activatedAbilities?.[0]?.effects).toEqual(op);
        const triggered = compiled(
            creature(`When this creature enters, ${sentence.replace("W", "w")}`)
        );
        expect(triggered.triggerDescriptors?.[0]?.effects).toHaveLength(1);
    });
});

describe("the neighbours it refuses", () => {
    it.each([
        [
            '"When" with no "ever": not a repeating trigger',
            spell("When you draw a card this turn, you gain 1 life."),
        ],
        [
            '"When you next cast"',
            spell(
                "When you next cast a creature spell this turn, draw a card."
            ),
        ],
        [
            "an intervening-if (CR 603.4)",
            spell(
                "Whenever a creature you control enters this turn, if you control an artifact, draw a card."
            ),
        ],
        [
            "a sentence after it, whose ability is a guess (CR 608.2c)",
            spell(
                "Whenever you attack this turn, create a 1/1 red Goblin creature token. You gain 1 life."
            ),
        ],
        [
            "an event of its own source",
            creature(
                "{R}: Whenever this creature attacks this turn, draw a card."
            ),
        ],
        [
            "a body acting on the permanent that created it",
            creature(
                "{R}: Whenever a creature dies this turn, put a +1/+1 counter on this creature."
            ),
        ],
        [
            "damage, whose source the script does not carry (CR 603.7d)",
            creature(
                "{R}: Whenever a creature enters this turn, this creature deals 1 damage to it."
            ),
        ],
        [
            "a watched creature leaving, not dying",
            spell(
                "When target creature leaves the battlefield this turn, draw a card."
            ),
        ],
        [
            "two watched creatures",
            spell("When two target creatures dies this turn, draw a card."),
        ],
        [
            "a watched permanent that is no creature",
            spell("When target permanent dies this turn, draw a card."),
        ],
        [
            "a dies watch announcing a target as it fires",
            spell("When target creature dies this turn, tap target creature."),
        ],
        [
            "an event of the permanent its source is attached to",
            oracleCard({
                name: "Test Blade",
                manaCost: "{2}",
                typeLine: "Artifact — Equipment",
                oracleText:
                    "{2}: Whenever equipped creature deals combat damage to a player this turn, draw a card.",
            }),
        ],
        [
            '"other" than a source the script does not carry',
            creature(
                "{R}: Whenever you cast a spell this turn, other creatures you control get +1/+1 until end of turn."
            ),
        ],
        [
            '"another" target, likewise',
            creature(
                "{R}: Whenever you cast a spell this turn, tap another target creature."
            ),
        ],
        [
            "a mana ability (CR 605.1b)",
            spell("Whenever you tap a land for mana this turn, add {R}."),
        ],
        [
            '"that creature" with none announced',
            spell(
                "Draw a card. When that creature dies this turn, draw a card."
            ),
        ],
    ])("%s", (_label, card) => {
        expect(compileCard(card).state).toBe("unparsed");
    });
});

describe("the sentences of the body", () => {
    it('"it" behind an enters head is the creature that entered (CR 603.6a)', () => {
        const definition = compiled(
            oracleCard({
                name: "Aether Flash",
                manaCost: "{2}{R}{R}",
                typeLine: "Enchantment",
                oracleText:
                    "Whenever a creature enters, this enchantment deals 2 damage to it.",
            })
        );
        expect(definition.triggerDescriptors?.[0]?.effects).toEqual([
            {
                op: "dealDamage",
                amount: 2,
                to: { ref: "$event.instanceId" },
            },
        ]);
    });

    it('"it" behind a head naming a set or a noncreature permanent stays unread', () => {
        for (const head of [
            "Whenever one or more creatures you control enter",
            "Whenever an artifact you control enters",
        ])
            expect(
                compileCard(
                    oracleCard({
                        name: "Test Enchantment",
                        manaCost: "{R}",
                        typeLine: "Enchantment",
                        oracleText: `${head}, put a +1/+1 counter on it.`,
                    })
                ).state
            ).toBe("unparsed");
    });

    it("counters and a grant act on the one creature, announced or named", () => {
        expect(
            compiled(
                spell(
                    "Put a +1/+1 counter on target creature you control and it gains deathtouch until end of turn."
                )
            ).effects
        ).toEqual([
            {
                op: "counters",
                action: "add",
                counter: "+1/+1",
                target: { target: 0 },
                count: 1,
            },
            {
                op: "grantAbility",
                target: { target: 0 },
                ability: "deathtouch",
                duration: { phase: "end-of-turn" },
            },
        ]);
        for (const object of [
            "each creature you control",
            "up to two target creatures",
        ])
            expect(
                compileCard(
                    spell(
                        `Put a +1/+1 counter on ${object} and it gains haste until end of turn.`
                    )
                ).state
            ).toBe("unparsed");
    });
});
