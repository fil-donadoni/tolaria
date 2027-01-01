// The graveyard exile replacement (CR 614.1a), printed three ways:
//   "If a creature an opponent controls would die, exile it instead."
//   (Misery's Shadow, Stone of Erech, Vren, the Relentless) — CR 700.4
//   "If a card or token would be put into your graveyard from anywhere, exile
//   it instead." (Festival of Embers, Necrodominance) — CR 400.3
//   "If a card would be put into <an opponent's | your> graveyard from
//   anywhere, exile it instead." (Leyline of the Void, Yawgmoth's Agenda) —
//   CR 108.2b: a token is not a card, so it still reaches the graveyard
//
//  1. GOLDENS — real corpus rows, the whole Compiled Definition.
//  2. REFUSALS — the neighbours the anchored frames do not read.
//  3. ENGINE — the descriptor rebuilt by `expandDefinition` into a
//     `graveyard-bound` replacement at the zone-change chokepoints: the death
//     path reads the dying creature's controller and live types, the
//     from-anywhere forms read the owner from every zone, and the card-only
//     one reads whether the object is a token.

import { describe, expect, it } from "vitest";
import {
    expandDefinition,
    getDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    discardToGraveyard,
    removePermanentTo,
    resolveTopOfStack,
} from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const DIES = "If a creature an opponent controls would die, exile it instead.";
const YOUR_GRAVEYARD =
    "If a card or token would be put into your graveyard from anywhere, exile it instead.";
const OPPONENT_GRAVEYARD_CARD =
    "If a card would be put into an opponent's graveyard from anywhere, exile it instead.";
const YOUR_GRAVEYARD_CARD =
    "If a card would be put into your graveyard from anywhere, exile it instead.";

const LEYLINE_OF_THE_VOID = oracleCard({
    oracleId: "f4e32fc1-1b8d-441e-8e76-71f19f98e925",
    name: "Leyline of the Void",
    manaCost: "{2}{B}{B}",
    typeLine: "Enchantment",
    oracleText: `If this card is in your opening hand, you may begin the game with it on the battlefield.\n${OPPONENT_GRAVEYARD_CARD}`,
    power: undefined,
    toughness: undefined,
});

const YAWGMOTHS_AGENDA = oracleCard({
    oracleId: "72177c93-ed1f-47bd-99a6-ad229a292d46",
    name: "Yawgmoth's Agenda",
    manaCost: "{3}{B}{B}",
    typeLine: "Enchantment",
    oracleText: `You can't cast more than one spell each turn.\nYou may play lands and cast spells from your graveyard.\n${YOUR_GRAVEYARD_CARD}`,
    power: undefined,
    toughness: undefined,
});

const MISERYS_SHADOW = oracleCard({
    oracleId: "928c62fe-9c4d-4e89-bd7a-0d3b6a81f393",
    name: "Misery's Shadow",
    manaCost: "{1}{B}",
    typeLine: "Creature — Shade",
    oracleText: `${DIES}\n{1}: This creature gets +1/+1 until end of turn.`,
    power: "2",
    toughness: "2",
});

const NECRODOMINANCE = oracleCard({
    oracleId: "a10b3e35-8cc4-450e-9e30-0fce8df0fea4",
    name: "Necrodominance",
    manaCost: "{B}{B}{B}",
    typeLine: "Legendary Enchantment",
    oracleText: `Skip your draw step.\nAt the beginning of your end step, you may pay any amount of life. If you do, draw that many cards.\nYour maximum hand size is five.\n${YOUR_GRAVEYARD}`,
    power: undefined,
    toughness: undefined,
});

describe("the graveyard exile replacement compiles (CR 614.1a)", () => {
    it('golden: Misery\'s Shadow — "a creature an opponent controls would die"', () => {
        const outcome = compileCard(MISERYS_SHADOW);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        const { activatedAbilities, ...rest } = outcome.definition;
        expect(activatedAbilities).toHaveLength(1);
        expect(sortKeys(rest)).toEqual(
            sortKeys({
                name: "Misery's Shadow",
                types: ["Creature"],
                subtypes: ["Shade"],
                manaCost: { X: 1, B: 1 },
                power: 2,
                toughness: 2,
                oracleText: MISERYS_SHADOW.oracleText,
                compiledReplacements: [
                    {
                        kind: "graveyard-exile",
                        id: "misery-s-shadow-graveyard-exile",
                        oracleText: DIES,
                        scope: {
                            kind: "creature-dies",
                            controller: "opponent",
                        },
                    },
                ],
            })
        );
    });

    it('golden: a lone "card or token would be put into your graveyard from anywhere" line', () => {
        const outcome = compileCard(
            oracleCard({
                name: "Exile Instead Probe",
                manaCost: "{4}{R}",
                typeLine: "Enchantment",
                oracleText: YOUR_GRAVEYARD,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Exile Instead Probe",
                types: ["Enchantment"],
                manaCost: { X: 4, R: 1 },
                oracleText: YOUR_GRAVEYARD,
                compiledReplacements: [
                    {
                        kind: "graveyard-exile",
                        id: "exile-instead-probe-graveyard-exile",
                        oracleText: YOUR_GRAVEYARD,
                        scope: { kind: "into-graveyard", owner: "you" },
                    },
                ],
            })
        );
    });

    it('golden: Leyline of the Void — "a card would be put into an opponent\'s graveyard"', () => {
        const outcome = compileCard(LEYLINE_OF_THE_VOID);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Leyline of the Void",
                types: ["Enchantment"],
                manaCost: { X: 2, B: 2 },
                oracleText: LEYLINE_OF_THE_VOID.oracleText,
                // CR 103.6a — the opening-hand line.
                openingHandAction: "begin-on-battlefield",
                compiledReplacements: [
                    {
                        kind: "graveyard-exile",
                        id: "leyline-of-the-void-graveyard-exile",
                        oracleText: OPPONENT_GRAVEYARD_CARD,
                        scope: {
                            kind: "into-graveyard",
                            owner: "opponent",
                            cardsOnly: true,
                        },
                    },
                ],
            })
        );
    });

    it('golden: a lone "card would be put into your graveyard from anywhere" line', () => {
        const outcome = compileCard(
            oracleCard({
                name: "Card Exile Probe",
                manaCost: "{3}{B}",
                typeLine: "Enchantment",
                oracleText: YOUR_GRAVEYARD_CARD,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition.compiledReplacements).toEqual([
            {
                kind: "graveyard-exile",
                id: "card-exile-probe-graveyard-exile",
                oracleText: YOUR_GRAVEYARD_CARD,
                scope: {
                    kind: "into-graveyard",
                    owner: "you",
                    cardsOnly: true,
                },
            },
        ]);
    });

    it("golden: Yawgmoth's Agenda, whole — the spell cap, the graveyard play permission (ADR 0093) and the card-only exile", () => {
        const outcome = compileCard(YAWGMOTHS_AGENDA);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Yawgmoth's Agenda",
                types: ["Enchantment"],
                manaCost: { X: 3, B: 2 },
                oracleText: YAWGMOTHS_AGENDA.oracleText,
                graveyardPlayPermission: { actions: ["play-land", "cast"] },
                compiledStaticEffects: [
                    {
                        kind: "cast-restriction",
                        id: "yawgmoth-s-agenda-spell-cap",
                        oracleText:
                            "You can't cast more than one spell each turn.",
                        maxSpellsEachTurn: 1,
                        controllerOnly: true,
                    },
                ],
                compiledReplacements: [
                    {
                        kind: "graveyard-exile",
                        id: "yawgmoth-s-agenda-graveyard-exile",
                        oracleText: YOUR_GRAVEYARD_CARD,
                        scope: {
                            kind: "into-graveyard",
                            owner: "you",
                            cardsOnly: true,
                        },
                    },
                ],
            })
        );
    });

    it("Necrodominance: the your-graveyard line is read, it is not among the gaps", () => {
        const outcome = compileCard(NECRODOMINANCE);
        expect(outcome.state).toBe("unparsed");
        if (outcome.state !== "unparsed") return;
        const lines = outcome.gaps.map((g) => g.line);
        expect(lines.length).toBeGreaterThan(0);
        expect(lines).not.toContain(YOUR_GRAVEYARD);
    });
});

describe("the graveyard exile frames refuse their neighbours (fail-closed)", () => {
    const REFUSED: readonly [string, string][] = [
        [
            "another subject (any other creature)",
            "If another creature would die, exile it instead.",
        ],
        [
            "a nontoken subject",
            "If a nontoken creature an opponent controls would die, exile it instead.",
        ],
        [
            "a subtype you control",
            "If a Warlock you control would die, exile it instead.",
        ],
        [
            "a damage history",
            "If a creature dealt damage this turn by a source you controlled would die, exile it instead.",
        ],
        [
            "a reflexive rider",
            "If a creature an opponent controls would die, exile it instead. When you do, create a 1/1 green Saproling creature token.",
        ],
        [
            "any graveyard (every player's)",
            "If a card or token would be put into a graveyard from anywhere, exile it instead.",
        ],
        [
            "a card or token into an opponent's graveyard (printed on no card)",
            "If a card or token would be put into an opponent's graveyard from anywhere, exile it instead.",
        ],
        [
            "the card-only wording over every graveyard",
            "If a card would be put into a graveyard from anywhere, exile it instead.",
        ],
        [
            "a card's previous controller",
            "If a card you didn't control would be put into an opponent's graveyard from anywhere, exile it instead.",
        ],
        [
            "a counter on the exiled card",
            "If a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it.",
        ],
        [
            "a card type",
            "If an instant or sorcery card would be put into an opponent's graveyard from anywhere, exile it instead.",
        ],
        [
            "a turn-long duration",
            "If a card would be put into your graveyard from anywhere this turn, exile it instead.",
        ],
    ];
    for (const [why, text] of REFUSED)
        it(`refuses ${why}`, () => {
            expect(
                compileCard(
                    oracleCard({
                        name: "Test Card",
                        typeLine: "Enchantment",
                        oracleText: text,
                        power: undefined,
                        toughness: undefined,
                    })
                ).state
            ).toBe("unparsed");
        });
});

describe("the rebuilt graveyard exile replacement at the zone-change chokepoints (CR 614.1a)", () => {
    function compiled(name: string, oracleText: string): CardDefinition {
        const outcome = compileCard(
            oracleCard({
                name,
                manaCost: "{1}{B}",
                typeLine: "Enchantment",
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        );
        if (outcome.state !== "ready")
            throw new Error(`${name} ${outcome.state}`);
        return {
            ...outcome.definition,
            id: `test-${name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
            rarity: "rare",
        } as CardDefinition;
    }

    const DIES_EXILER = compiled("Dies Exiler Probe", DIES);
    const GRAVEYARD_EXILER = compiled("Graveyard Exiler Probe", YOUR_GRAVEYARD);

    const OPPONENT_CARD_EXILER = compiled(
        "Opponent Card Exiler Probe",
        OPPONENT_GRAVEYARD_CARD
    );
    const YOUR_CARD_EXILER = compiled(
        "Your Card Exiler Probe",
        YOUR_GRAVEYARD_CARD
    );

    /** A board with `def` on p1's battlefield and a Grizzly Bears on each
     *  side, run under the rebuilt definition. */
    function onBoard<T>(
        def: CardDefinition,
        act: (state: ReturnType<typeof makeState>) => T
    ): T {
        return withTemporaryDefinition(expandDefinition(def), () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(def.id, {
                                id: "exiler",
                                controllerId: "p1",
                                ownerId: "p1",
                            }),
                            makeInstance(grizzlyBears.id, {
                                id: "my-bears",
                                controllerId: "p1",
                                ownerId: "p1",
                            }),
                        ],
                        hand: [
                            makeInstance(grizzlyBears.id, {
                                id: "my-hand-bears",
                                controllerId: "p1",
                                ownerId: "p1",
                            }),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [
                            makeInstance(grizzlyBears.id, {
                                id: "their-bears",
                                controllerId: "p2",
                                ownerId: "p2",
                            }),
                        ],
                        hand: [
                            makeInstance(grizzlyBears.id, {
                                id: "their-hand-bears",
                                controllerId: "p2",
                                ownerId: "p2",
                            }),
                        ],
                    }),
                ],
            });
            return act(state);
        });
    }

    const zoneOf = (state: ReturnType<typeof makeState>, id: string) => {
        for (const p of state.players) {
            if (p.graveyard.some((c) => c.id === id)) return "graveyard";
            if (p.exile.some((c) => c.id === id)) return "exile";
        }
        return "elsewhere";
    };

    it("expandDefinition rebuilds the descriptor and drops the field", () => {
        const expanded = expandDefinition(DIES_EXILER);
        expect(expanded.compiledReplacements).toBeUndefined();
        expect(
            expanded.replacementEffects?.map((r) => [r.id, r.eventKind])
        ).toEqual([["dies-exiler-probe-graveyard-exile", "graveyard-bound"]]);
    });

    it("dies: an opponent's creature is exiled, my own creature reaches the graveyard (CR 700.4)", () => {
        expect(
            onBoard(DIES_EXILER, (state) => {
                removePermanentTo(state, "their-bears", "graveyard");
                removePermanentTo(state, "my-bears", "graveyard");
                return [
                    zoneOf(state, "their-bears"),
                    zoneOf(state, "my-bears"),
                ];
            })
        ).toEqual(["exile", "graveyard"]);
    });

    it("dies: an opponent's noncreature permanent and an opponent's discard are untouched", () => {
        expect(
            onBoard(DIES_EXILER, (state) => {
                state.players[1].battlefield[0].types = ["Artifact"];
                removePermanentTo(state, "their-bears", "graveyard");
                discardToGraveyard(state, "p2", "their-hand-bears", {
                    kind: "effect",
                    controllerId: "p1",
                });
                return [
                    zoneOf(state, "their-bears"),
                    zoneOf(state, "their-hand-bears"),
                ];
            })
        ).toEqual(["graveyard", "graveyard"]);
    });

    it("your graveyard: my permanent and my discard are exiled, an opponent's reach their graveyard (CR 400.3)", () => {
        expect(
            onBoard(GRAVEYARD_EXILER, (state) => {
                removePermanentTo(state, "my-bears", "graveyard");
                discardToGraveyard(state, "p1", "my-hand-bears", {
                    kind: "effect",
                    controllerId: "p1",
                });
                removePermanentTo(state, "their-bears", "graveyard");
                discardToGraveyard(state, "p2", "their-hand-bears", {
                    kind: "effect",
                    controllerId: "p1",
                });
                return [
                    zoneOf(state, "my-bears"),
                    zoneOf(state, "my-hand-bears"),
                    zoneOf(state, "their-bears"),
                    zoneOf(state, "their-hand-bears"),
                ];
            })
        ).toEqual(["exile", "exile", "graveyard", "graveyard"]);
    });

    it("an opponent's graveyard: their permanent and their discard are exiled, mine reach my graveyard (CR 400.3)", () => {
        expect(
            onBoard(OPPONENT_CARD_EXILER, (state) => {
                removePermanentTo(state, "their-bears", "graveyard");
                discardToGraveyard(state, "p2", "their-hand-bears", {
                    kind: "effect",
                    controllerId: "p1",
                });
                removePermanentTo(state, "my-bears", "graveyard");
                discardToGraveyard(state, "p1", "my-hand-bears", {
                    kind: "effect",
                    controllerId: "p1",
                });
                return [
                    zoneOf(state, "their-bears"),
                    zoneOf(state, "their-hand-bears"),
                    zoneOf(state, "my-bears"),
                    zoneOf(state, "my-hand-bears"),
                ];
            })
        ).toEqual(["exile", "exile", "graveyard", "graveyard"]);
    });

    it("an opponent's graveyard: the OWNER decides, not the controller (CR 400.3)", () => {
        expect(
            onBoard(OPPONENT_CARD_EXILER, (state) => {
                // I control a creature the opponent owns, and the reverse.
                state.players[0].battlefield[1].ownerId = "p2";
                state.players[1].battlefield[0].ownerId = "p1";
                removePermanentTo(state, "my-bears", "graveyard");
                removePermanentTo(state, "their-bears", "graveyard");
                return [
                    zoneOf(state, "my-bears"),
                    zoneOf(state, "their-bears"),
                ];
            })
        ).toEqual(["exile", "graveyard"]);
    });

    it("an opponent's graveyard: their resolved sorcery is exiled, mine is not", () => {
        const sorcery = {
            id: "test-graveyard-exile-sorcery",
            name: "Inert Sorcery",
            rarity: "common",
            types: ["Sorcery"],
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        } as unknown as CardDefinition;
        expect(
            withTemporaryDefinition(sorcery, () =>
                onBoard(OPPONENT_CARD_EXILER, (state) => {
                    const theirs = pushSpell(state, sorcery.id, "p2").id;
                    resolveTopOfStack(state);
                    const mine = pushSpell(state, sorcery.id, "p1").id;
                    resolveTopOfStack(state);
                    return [zoneOf(state, theirs), zoneOf(state, mine)];
                })
            )
        ).toEqual(["exile", "graveyard"]);
    });

    it("the card-only wording leaves a token alone; the card-or-token wording exiles it (CR 108.2b)", () => {
        const tokenZone = (def: CardDefinition, id: string, seat: number) =>
            onBoard(def, (state) => {
                const token = state.players[seat].battlefield.find(
                    (c) => c.id === id
                )!;
                token.isToken = true;
                removePermanentTo(state, id, "graveyard");
                return zoneOf(state, id);
            });
        expect(tokenZone(OPPONENT_CARD_EXILER, "their-bears", 1)).toBe(
            "graveyard"
        );
        expect(tokenZone(YOUR_CARD_EXILER, "my-bears", 0)).toBe("graveyard");
        expect(tokenZone(GRAVEYARD_EXILER, "my-bears", 0)).toBe("exile");
    });
});
