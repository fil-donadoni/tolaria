// A quoted ability — the text between quotation marks (CR 113.1a), read by ONE
// reader (`grammar/shared/quotedAbilityReader.ts`) with its host as the
// argument: a set ('Other creatures you control have "…"', CR 613.1f) or a
// created token ('create a … creature token with "…"', CR 111.3).
//
//  1. GOLDEN fixtures — a real corpus card per accepted form, compiled whole.
//  2. ONE PIECE — the same quote behind both positions lowers to one ability.
//  3. REFUSALS — the neighbours each position must not read.
//  4. ENGINE — what the compiled definitions do once in play.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { getManaTapOptionsDetailed } from "../../gre/constants";
import {
    beginApplyingStaticEffects,
    resolveTopOfStack,
    type GameState,
} from "../../gre/state";
import { validateBlockerEligibility } from "../../gre/combat";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const NO_PT = { power: undefined, toughness: undefined };

function compiled(card: Partial<OracleCard>): CompiledDefinition {
    const outcome = compileCard(oracleCard(card));
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

function stateOf(oracleText: string, typeLine = "Enchantment"): string {
    return compileCard(
        oracleCard({ name: "Probe", typeLine, ...NO_PT, oracleText })
    ).state;
}

/** The one token a sorcery printing `sentence` creates. */
function tokenOf(sentence: string): unknown {
    const { effects } = compiled({
        name: "Probe",
        typeLine: "Sorcery",
        ...NO_PT,
        oracleText: sentence,
    });
    const op = effects?.find((e) => e.op === "createToken");
    if (op?.op !== "createToken") throw new Error("no token created");
    return op.token;
}

describe("quoted ability on a set — golden fixtures", () => {
    it('a quoted keyword and "Spells you control can\'t be countered": Hexing Squelcher', () => {
        const oracleText =
            "This spell can't be countered.\nWard—Pay 2 life.\nSpells you control can't be countered.\nOther creatures you control have \"Ward—Pay 2 life.\"";
        expect(
            sortKeys(
                compiled({
                    name: "Hexing Squelcher",
                    manaCost: "{1}{R}",
                    typeLine: "Creature — Goblin Sorcerer",
                    oracleText,
                })
            )
        ).toEqual(
            sortKeys({
                name: "Hexing Squelcher",
                types: ["Creature"],
                subtypes: ["Goblin", "Sorcerer"],
                manaCost: { X: 1, R: 1 },
                power: 2,
                toughness: 2,
                oracleText,
                cantBeCountered: true,
                staticAbilities: ["ward—pay 2 life"],
                compiledStaticEffects: [
                    {
                        kind: "spell-counter-immunity",
                        id: "hexing-squelcher-spell-counter-immunity",
                        oracleText: "Spells you control can't be countered.",
                        controlledBy: "controller",
                    },
                    {
                        kind: "keyword-grant",
                        filter: {
                            types: ["Creature"],
                            controllerRelation: "you",
                            excludeSource: true,
                        },
                        keyword: "ward—pay 2 life",
                    },
                ],
            })
        );
    });

    it("an activated ability that uses the stack: Resplendent Mentor", () => {
        const oracleText =
            'White creatures you control have "{T}: You gain 1 life."';
        expect(
            sortKeys(
                compiled({
                    name: "Resplendent Mentor",
                    manaCost: "{4}{W}",
                    typeLine: "Creature — Kithkin Cleric",
                    oracleText,
                })
            )
        ).toEqual(
            sortKeys({
                name: "Resplendent Mentor",
                types: ["Creature"],
                subtypes: ["Kithkin", "Cleric"],
                manaCost: { X: 4, W: 1 },
                power: 2,
                toughness: 2,
                oracleText,
                compiledStaticEffects: [
                    {
                        kind: "activated-grant",
                        filter: {
                            types: ["Creature"],
                            colors: ["W"],
                            controllerRelation: "you",
                        },
                        abilityId: "resplendent-mentor-granted",
                    },
                ],
                grantTemplates: [
                    {
                        id: "resplendent-mentor-granted",
                        oracleText: "{T}: You gain 1 life.",
                        cost: { tap: true },
                        useStack: true,
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ],
            })
        );
    });

    it("a mana ability paid with the recipient itself: Basal Sliver", () => {
        const { compiledStaticEffects, grantTemplates } = compiled({
            name: "Basal Sliver",
            manaCost: "{2}{B}",
            typeLine: "Creature — Sliver",
            oracleText:
                'All Slivers have "Sacrifice this permanent: Add {B}{B}."',
        });
        expect(compiledStaticEffects).toEqual([
            {
                kind: "activated-grant",
                filter: { types: ["Creature"], subtypes: ["Sliver"] },
                abilityId: "basal-sliver-granted",
            },
        ]);
        expect(grantTemplates).toEqual([
            {
                id: "basal-sliver-granted",
                oracleText: "Sacrifice this permanent: Add {B}{B}.",
                cost: { sacrifice: true },
                useStack: false,
                manaProduced: { B: 2 },
            },
        ]);
    });
});

describe("spells that can't be countered (CR 101.2) — golden fixtures", () => {
    it.each([
        [
            "every player's, one card type: Gaea's Herald",
            "Creature spells can't be countered.",
            { spells: { types: ["Creature"] }, controlledBy: "any-player" },
        ],
        [
            "yours, a union of card types: Sphinx of the Final Word",
            "Instant and sorcery spells you control can't be countered.",
            {
                spells: { types: ["Instant", "Sorcery"] },
                controlledBy: "controller",
            },
        ],
        [
            "a creature type: Root Sliver",
            "Sliver spells can't be countered.",
            { spells: { subtypes: ["Sliver"] }, controlledBy: "any-player" },
        ],
    ])("%s", (_label, oracleText, expected) => {
        expect(
            compiled({ name: "Probe", oracleText }).compiledStaticEffects
        ).toEqual([
            {
                kind: "spell-counter-immunity",
                id: "probe-spell-counter-immunity",
                oracleText,
                ...expected,
            },
        ]);
    });
});

describe("quoted ability on a created token — golden fixtures", () => {
    it("a triggered ability: Pest Summoning", () => {
        const oracleText =
            'Create two 1/1 black and green Pest creature tokens with "When this token dies, you gain 1 life."';
        expect(
            sortKeys(
                compiled({
                    name: "Pest Summoning",
                    manaCost: "{B/G}{B/G}",
                    typeLine: "Sorcery — Lesson",
                    ...NO_PT,
                    oracleText,
                }).effects
            )
        ).toEqual(
            sortKeys([
                {
                    op: "createToken",
                    controller: "controller",
                    count: 2,
                    token: {
                        name: "Pest",
                        types: ["Creature"],
                        subtypes: ["Pest"],
                        power: 1,
                        toughness: 1,
                        colors: ["B", "G"],
                        triggeredAbilities: [
                            {
                                id: "pest-token-ability",
                                oracleText:
                                    "When this token dies, you gain 1 life.",
                                event: "CREATURE_DIED",
                                effects: [
                                    {
                                        op: "gainLife",
                                        player: "controller",
                                        amount: 1,
                                    },
                                ],
                            },
                        ],
                    },
                },
            ])
        );
    });

    it.each([
        ["When this token enters", "PERMANENT_ENTERED"],
        ["Whenever this token attacks", "ATTACKERS_DECLARED"],
        ["When this token leaves the battlefield", "PERMANENT_LEFT"],
    ])('the head "%s"', (head, event) => {
        expect(
            tokenOf(
                `Create a 1/1 green Pest creature token with "${head}, you gain 1 life."`
            )
        ).toMatchObject({ triggeredAbilities: [{ event }] });
    });

    it("two sentences inside the quote are one ability: Prickly Pair", () => {
        const { triggerDescriptors } = compiled({
            name: "Prickly Pair",
            manaCost: "{2}{R}",
            typeLine: "Creature — Plant Mercenary",
            oracleText:
                'When this creature enters, create a 1/1 red Mercenary creature token with "{T}: Target creature you control gets +1/+0 until end of turn. Activate only as a sorcery."',
        });
        expect(triggerDescriptors?.[0]?.effects).toEqual([
            {
                op: "createToken",
                controller: "controller",
                token: {
                    name: "Mercenary",
                    types: ["Creature"],
                    subtypes: ["Mercenary"],
                    power: 1,
                    toughness: 1,
                    colors: ["R"],
                    activatedAbilities: [
                        {
                            id: "mercenary-token-ability",
                            oracleText:
                                "{T}: Target creature you control gets +1/+0 until end of turn. Activate only as a sorcery.",
                            cost: { tap: true },
                            useStack: true,
                            effects: [
                                {
                                    op: "pump",
                                    target: { target: 0 },
                                    power: 1,
                                    toughness: 0,
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                            targetRequirement: {
                                type: "Creature",
                                count: 1,
                                controller: "you",
                            },
                            sorcerySpeedOnly: true,
                        },
                    ],
                },
            },
        ]);
    });

    it.each([
        [
            "one token: Blisterpod",
            'Create a 1/1 colorless Eldrazi Scion creature token. It has "Sacrifice this token: Add {C}."',
            "Scion",
        ],
        [
            "several: Skittering Invasion",
            'Create five 0/1 colorless Eldrazi Spawn creature tokens. They have "Sacrifice this token: Add {C}."',
            "Spawn",
        ],
        [
            "printed in the same sentence: Malevolent Rumble",
            'Create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}."',
            "Spawn",
        ],
    ])("a mana ability, %s", (_label, sentence, subtype) => {
        expect(tokenOf(sentence)).toEqual({
            name: `Eldrazi ${subtype}`,
            types: ["Creature"],
            subtypes: ["Eldrazi", subtype],
            power: subtype === "Scion" ? 1 : 0,
            toughness: 1,
            colors: [],
            activatedAbilities: [
                {
                    id: `eldrazi-${subtype.toLowerCase()}-token-ability`,
                    oracleText: "Sacrifice this token: Add {C}.",
                    cost: { sacrifice: true },
                    useStack: false,
                    manaProduced: { C: 1 },
                },
            ],
        });
    });

    it.each([
        [
            "Edgewall Pack",
            'Create a 1/1 black Rat creature token with "This token can\'t block."',
            { staticEffectKeys: ["cant-block-self"] },
        ],
        [
            "Into the Fae Court, a keyword before the quote",
            'Create a 1/1 blue Faerie creature token with flying and "This token can block only creatures with flying."',
            {
                staticAbilities: ["flying"],
                staticEffectKeys: ["can-block-only-flying-self"],
            },
        ],
        [
            "Expendable Lackey",
            'Create a 1/1 blue Fish creature token with "This token can\'t be blocked."',
            { staticAbilities: ["unblockable"] },
        ],
        [
            "Simulacrum Synthesizer",
            'Create a 0/0 colorless Construct artifact creature token with "This token gets +1/+1 for each artifact you control."',
            { staticEffectKeys: ["pt-cda-artifacts-you-control"] },
        ],
    ])("a static ability: %s", (_label, sentence, fields) => {
        expect(tokenOf(sentence)).toMatchObject(fields);
    });

    it("a colorless token that is no artifact, no ability: Searchlight Companion", () => {
        expect(
            tokenOf("Create a 1/1 colorless Spirit creature token.")
        ).toEqual({
            name: "Spirit",
            types: ["Creature"],
            subtypes: ["Spirit"],
            power: 1,
            toughness: 1,
            colors: [],
        });
    });
});

describe("one reader behind both positions", () => {
    const withoutId = (ability: object) => {
        const { id: _id, ...rest } = ability as { id: string };
        return rest;
    };

    it.each([
        "{T}: You gain 1 life.",
        "Sacrifice this creature: Add {C}.",
        "{2}, Sacrifice this permanent: Draw a card.",
    ])("%s", (quote) => {
        const onSet = compiled({
            name: "Probe",
            typeLine: "Enchantment",
            ...NO_PT,
            oracleText: `Creatures you control have "${quote}"`,
        }).grantTemplates;
        const onToken = tokenOf(
            `Create a 1/1 green Elf creature token with "${quote}"`
        ) as { activatedAbilities: object[] };
        expect(onSet).toHaveLength(1);
        expect(onToken.activatedAbilities.map(withoutId)).toEqual(
            onSet!.map(withoutId)
        );
    });

    it("a triggered quote says the same on both", () => {
        const quote = "Whenever this creature attacks, you gain 1 life.";
        const [onSet] = compiled({
            name: "Probe",
            typeLine: "Enchantment",
            ...NO_PT,
            oracleText: `Creatures you control have "${quote}"`,
        }).triggerGrantDescriptors!;
        const onToken = tokenOf(
            `Create a 1/1 green Pest creature token with "${quote}"`
        ) as { triggeredAbilities: { effects: unknown }[] };
        expect(onSet!.head).toMatchObject({ kind: "attacks" });
        expect(onToken.triggeredAbilities[0]!.effects).toEqual(onSet!.effects);
    });
});

describe("quoted ability — refusals", () => {
    it.each([
        [
            "a quoted line the grammar refuses refuses the whole line",
            'Creatures you control have "{T}: Frobnicate target creature."',
        ],
        [
            "a static ability granted to a set",
            'Creatures you control have "This creature can\'t block."',
        ],
        [
            "the granting card named inside the quote",
            'Creatures you control have "{T}, Sacrifice this enchantment: Draw a card."',
        ],
        [
            "a stack ability on a set naming no single card type",
            'Permanents you control have "{T}: You gain 1 life."',
        ],
        [
            "spells and abilities",
            "Spells and abilities you control can't be countered.",
        ],
        [
            "a class with a power (Spellbreaker Behemoth)",
            "Creature spells you control with power 5 or greater can't be countered.",
        ],
        [
            "a colour class of spells",
            "Red spells you control can't be countered.",
        ],
        [
            "a class two card types name together",
            "Artifact creature spells you control can't be countered.",
        ],
        [
            "a class named by what it is not",
            "Noncreature spells you control can't be countered.",
        ],
        [
            "a gated ability on a set",
            'Creatures you control have "Exhaust — {2}: You gain 1 life."',
        ],
        [
            "a duration on a permanent's line",
            "Spells you control can't be countered this turn.",
        ],
    ])("on a permanent: %s", (_label, oracleText) => {
        expect(stateOf(oracleText)).toBe("unparsed");
    });

    it.each([
        ["target creature", "ready"],
        // "That player" is the outer head's word: the token never saw it.
        ["target creature that player controls", "unparsed"],
    ])("inside a combat-damage trigger, on a token: %s", (object, state) => {
        const { state: got } = compileCard(
            oracleCard({
                name: "Probe",
                typeLine: "Creature — Monk",
                oracleText: `Whenever this creature deals combat damage to a player, create a 1/1 green Monk creature token with "{T}: Destroy ${object}."`,
            })
        );
        expect(got).toBe(state);
    });

    it.each([
        [
            "a quoted line the grammar refuses",
            'Create a 1/1 green Elf creature token with "{T}: Frobnicate target creature."',
        ],
        [
            "a head that watches other objects (Gysahl Greens)",
            'Create a 2/2 green Bird creature token with "Whenever a land you control enters, this token gets +1/+0 until end of turn."',
        ],
        [
            "a head a token spec has no event for (Circle of Power)",
            'Create a 0/1 black Wizard creature token with "Whenever you cast a noncreature spell, this token deals 1 damage to each opponent."',
        ],
        [
            "a trigger with a condition",
            'Create a 1/1 green Pest creature token with "When this token dies, if you control a Swamp, you gain 1 life."',
        ],
        [
            "an activation limit the token spec has no field for",
            'Create a 1/1 green Elf creature token with "{1}: You gain 1 life. Activate only once each turn."',
        ],
        [
            "a static ability with no token key",
            'Create a 1/1 red Alien creature token with "This token attacks each combat if able."',
        ],
        [
            "the pronoun disagrees with the count",
            'Create a 1/1 green Pest creature token. They have "When this token dies, you gain 1 life."',
        ],
        [
            "no token created just before",
            'Draw a card. It has "When this token dies, you gain 1 life."',
        ],
        [
            "a sentence between the creation and its abilities",
            'Create a 1/1 green Pest creature token. Draw a card. It has "When this token dies, you gain 1 life."',
        ],
        [
            "another object named inside the quote",
            'Create a 1/1 green Elf creature token with "{T}, Sacrifice this artifact: Draw a card."',
        ],
    ])("on a token: %s", (_label, oracleText) => {
        expect(stateOf(oracleText, "Sorcery")).toBe("unparsed");
    });
});

describe("quoted ability — in play", () => {
    const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
    const COUNTERSPELL = "0df55e3f-14de-46ef-b6b1-616618724d9e";

    /** Runs `fn` with the compiled card registered as a real one. */
    function inPlay<T>(
        card: Partial<OracleCard>,
        fn: (cardId: string) => T
    ): T {
        const id = "test-quoted-ability";
        return withTemporaryDefinition(
            expandDefinition({
                ...(compiled(card) as unknown as CardDefinition),
                id,
                rarity: "common",
            }),
            () => fn(id)
        );
    }

    function board(sourceId: string): GameState {
        const at = (id: string, cardId: string, player: string) =>
            makeInstance(cardId, {
                id,
                controllerId: player,
                ownerId: player,
            });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        at("source", sourceId, "p1"),
                        at("mine", BEARS, "p1"),
                    ],
                }),
                makePlayer("p2", { battlefield: [at("theirs", BEARS, "p2")] }),
            ],
        });
        beginApplyingStaticEffects(state, state.players[0]!.battlefield[0]!);
        return state;
    }

    const SQUELCHER: Partial<OracleCard> = {
        name: "Probe",
        typeLine: "Creature — Goblin Sorcerer",
        oracleText:
            'Spells you control can\'t be countered.\nOther creatures you control have "Ward—Pay 2 life."',
    };

    it("the quoted ward reaches the controller's other creatures only", () => {
        inPlay(SQUELCHER, (id) => {
            const [mine, theirs] = board(id).players.map((p) => p.battlefield);
            const has = (c: { staticAbilities: string[] }) =>
                c.staticAbilities.includes("ward—pay 2 life");
            expect(mine!.map((c) => [c.id, has(c)])).toEqual([
                ["source", false],
                ["mine", true],
            ]);
            expect(theirs!.some(has)).toBe(false);
        });
    });

    it.each([
        ["p1", "p2", true],
        ["p2", "p1", false],
    ])(
        "a spell of %s against a counterspell of %s: survives %s",
        (caster, other, survives) => {
            inPlay(SQUELCHER, (id) => {
                const state = board(id);
                const spell = pushSpell(state, BEARS, caster, []);
                pushSpell(state, COUNTERSPELL, other, [
                    { type: "spell", id: spell.id },
                ]);
                resolveTopOfStack(state);
                expect(state.stack.some((s) => s.id === spell.id)).toBe(
                    survives
                );
            });
        }
    );

    it("a granted sacrifice mana ability is a mana source of the recipient", () => {
        inPlay(
            {
                name: "Probe",
                typeLine: "Enchantment",
                ...NO_PT,
                oracleText:
                    'Creatures you control have "Sacrifice this permanent: Add {B}{B}."',
            },
            (id) => {
                const state = board(id);
                const mine = state.players[0]!.battlefield[1]!;
                expect(
                    JSON.stringify(
                        getManaTapOptionsDetailed(
                            mine,
                            "p1",
                            state.players.map((p) => ({
                                playerId: p.id,
                                battlefield: p.battlefield,
                            }))
                        )
                    )
                ).toContain('"B":2');
            }
        );
    });
    it("the created token can't block (CR 509.1b)", () => {
        inPlay(
            {
                name: "Probe",
                typeLine: "Sorcery",
                ...NO_PT,
                oracleText:
                    'Create a 1/1 black Rat creature token with "This token can\'t block."',
            },
            (id) => {
                const state = board(BEARS);
                pushSpell(state, id, "p1", []);
                resolveTopOfStack(state);
                const [own] = state.players;
                const attacker = state.players[1]!.battlefield[0]!;
                const rat = own!.battlefield.find((c) => c.isToken)!;
                const bears = own!.battlefield.find((c) => c.id === "mine")!;
                const allowed = (blocker: typeof rat) =>
                    validateBlockerEligibility(
                        attacker,
                        blocker,
                        own!.battlefield,
                        state
                    );
                expect(allowed(bears).eligible).toBe(true);
                expect(allowed(rat).eligible).toBe(false);
            }
        );
    });
});
