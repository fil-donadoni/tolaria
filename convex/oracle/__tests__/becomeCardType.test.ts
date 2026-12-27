// "it becomes an enchantment" / "Until your next turn, he becomes a land and
// gains "{T}: Add {U}."" — the source's card types replaced by ONE noncreature
// type (CR 205.1a, CR 613.1d), so it stops being a creature and loses its
// creature types with it.
import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveActivated,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { ActivatedAbility, CardDefinition } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { getManaTapOptionsDetailed } from "../../gre/constants";
import { advancePhase } from "../../gre/phases";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const SOURCE = { ref: "$source" };
const UNTIL_YOUR_NEXT_TURN = { phase: "untap", player: "controller" };

const hydroMan = (oracleText: string) =>
    compileCard(
        oracleCard({
            name: "Hydro-Man, Fluid Felon",
            manaCost: "{U}{U}",
            typeLine: "Legendary Creature — Elemental Villain",
            oracleText,
            power: "2",
            toughness: "2",
        })
    );

const definitionOf = (outcome: ReturnType<typeof compileCard>) => {
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
};

const END_STEP = "At the beginning of your end step, untap Hydro-Man.";
const LAND = `${END_STEP} Until your next turn, he becomes a land and gains "{T}: Add {U}."`;

describe("become a noncreature card type (CR 205.1a, CR 613.1d)", () => {
    it("Hydro-Man: a land until your next turn, with the quoted mana ability", () => {
        const definition = definitionOf(
            hydroMan(`${LAND} (He's not a creature during that time.)`)
        );
        const [template] = definition.grantTemplates ?? [];
        expect(definition.grantTemplates).toHaveLength(1);
        expect(template).toMatchObject({
            oracleText: "{T}: Add {U}.",
            cost: { tap: true },
            manaProduced: { U: 1 },
            useStack: false,
        });
        expect(definition.triggerDescriptors).toHaveLength(1);
        expect(definition.triggerDescriptors![0]).toMatchObject({
            head: { kind: "phase", phase: "END_STEP", scope: "your" },
            effects: [
                { op: "tapUntap", action: "untap", target: SOURCE },
                {
                    op: "setCardTypes",
                    target: SOURCE,
                    types: ["Land"],
                    duration: UNTIL_YOUR_NEXT_TURN,
                },
                {
                    op: "grantAbility",
                    target: SOURCE,
                    grantedActivatedId: template!.id,
                    duration: UNTIL_YOUR_NEXT_TURN,
                },
            ],
        });
    });

    it("Hydro-Man: 'if {self} is a creature, he gets +1/+1' pumps the source", () => {
        const definition = definitionOf(
            hydroMan(
                "Whenever you cast a blue spell, if Hydro-Man is a creature, he gets +1/+1 until end of turn."
            )
        );
        expect(definition.triggerDescriptors).toHaveLength(1);
        expect(definition.triggerDescriptors![0]).toMatchObject({
            head: { kind: "spell-cast" },
            condition: { kind: "self-has-type", type: "Creature" },
            effects: [
                {
                    op: "pump",
                    target: SOURCE,
                    power: 1,
                    toughness: 1,
                    duration: { phase: "end-of-turn" },
                },
            ],
        });
    });

    it("Opal Acrolith: 'This permanent becomes an enchantment' has no duration", () => {
        const definition = definitionOf(
            compileCard(
                oracleCard({
                    name: "Opal Acrolith",
                    manaCost: "{2}{W}",
                    typeLine: "Enchantment",
                    oracleText:
                        "Whenever an opponent casts a creature spell, if this permanent is an enchantment, it becomes a 2/4 Soldier creature.\n{0}: This permanent becomes an enchantment.",
                    power: undefined,
                    toughness: undefined,
                })
            )
        );
        expect(definition.activatedAbilities![0]!.effects).toEqual([
            { op: "setCardTypes", target: SOURCE, types: ["Enchantment"] },
        ]);
    });

    it("Roadside Assistance: a trigger may end on a quoted ability's full stop", () => {
        const definition = definitionOf(
            compileCard(
                oracleCard({
                    name: "Roadside Assistance",
                    manaCost: "{2}{W}",
                    typeLine: "Enchantment — Aura",
                    oracleText:
                        'Enchant creature or Vehicle\nWhen this Aura enters, create a 1/1 colorless Pilot creature token with "This token saddles Mounts and crews Vehicles as though its power were 2 greater."\nEnchanted permanent gets +1/+1 and has lifelink.',
                    power: undefined,
                    toughness: undefined,
                })
            )
        );
        expect(definition.triggerDescriptors![0]!.effects).toMatchObject([
            {
                op: "createToken",
                token: {
                    name: "Pilot",
                    crewPowerBonus: 2,
                    saddlePowerBonus: 2,
                },
            },
        ]);
    });

    it("refuses the neighbours", () => {
        for (const text of [
            // The pronoun with no sentence on the source before it.
            'At the beginning of your end step, until your next turn, he becomes a land and gains "{T}: Add {U}."',
            // An announced target is the nearer antecedent (CR 608.2c).
            'At the beginning of your end step, untap target creature. Until your next turn, he becomes a land and gains "{T}: Add {U}."',
            'At the beginning of your end step, tap target creature. Untap Hydro-Man. Until your next turn, he becomes a land and gains "{T}: Add {U}."',
            // Another type, another duration, no duration, a non-mana quote.
            `${END_STEP} Until your next turn, he becomes an artifact and gains "{T}: Add {U}."`,
            `${END_STEP} Until end of turn, he becomes a land and gains "{T}: Add {U}."`,
            `${END_STEP} He becomes a land and gains "{T}: Add {U}."`,
            `${END_STEP} Until your next turn, he becomes a land and gains "{T}: Draw a card."`,
            `${END_STEP} Until your next turn, he becomes a land and gains flying.`,
            // CR 205.1b — the retaining form keeps the other types.
            `${END_STEP} Until your next turn, he becomes a land in addition to its other types and gains "{T}: Add {U}."`,
            "At the beginning of your end step, target creature becomes an enchantment.",
            "Whenever you cast a blue spell, if Hydro-Man is a creature, he deals 1 damage to target player.",
        ])
            expect(hydroMan(text).state, text).toBe("unparsed");
    });
});

describe("the replaced type line on the board (CR 205.1a, CR 611.2a)", () => {
    const withCard = (
        oracle: Parameters<typeof oracleCard>[0],
        run: (id: string) => void,
        extra: ActivatedAbility[] = []
    ) => {
        const id = "probe-become-card-type";
        const definition = definitionOf(compileCard(oracleCard(oracle)));
        withTemporaryDefinition(
            {
                ...definition,
                id,
                activatedAbilities: [
                    ...(definition.activatedAbilities ?? []),
                    ...extra,
                ],
            } as CardDefinition,
            () => run(id)
        );
    };
    const boardOf = (id: string, over: Partial<GameState> = {}) =>
        makeState({
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(id, {
                            id: "src",
                            controllerId: "p1",
                            ownerId: "p1",
                            isTapped: true,
                            isSummoningSick: false,
                        }),
                    ],
                    library: [makeInstance(id, { id: "l1", ownerId: "p1" })],
                }),
                makePlayer("p2", {
                    library: [
                        makeInstance(id, {
                            id: "l2",
                            ownerId: "p2",
                            controllerId: "p2",
                        }),
                    ],
                }),
            ],
            ...over,
        });
    const source = (state: GameState) =>
        state.players[0]!.battlefield.find((c) => c.id === "src")!;
    const manaOf = (state: GameState) =>
        getManaTapOptionsDetailed(
            source(state),
            "p1",
            state.players.map((p) => ({
                playerId: p.id,
                battlefield: p.battlefield,
            }))
        );

    it("Hydro-Man is an untapped blue-mana land until its controller's next turn", () => {
        withCard(
            {
                name: "Hydro-Man, Fluid Felon",
                manaCost: "{U}{U}",
                typeLine: "Legendary Creature — Elemental Villain",
                oracleText: LAND,
                power: "2",
                toughness: "2",
            },
            (id) => {
                const state = boardOf(id, { phase: "POSTCOMBAT_MAIN" });
                expect(manaOf(state)).toEqual([]);
                advancePhase(state);
                expect(state.phase).toBe("END_STEP");
                expect(state.stack).toHaveLength(1);
                resolveTopOfStack(state);

                expect(source(state).types).toEqual(["Land"]);
                expect(source(state).subtypes).toEqual([]);
                expect(source(state).isTapped).toBe(false);
                expect(manaOf(state)).toHaveLength(1);
                expect(manaOf(state)[0]).toMatchObject({ mana: { U: 1 } });
                // The client sees the same type line.
                const seen = projectPublicState(
                    state,
                    1,
                    "p2"
                ).players[0]!.battlefield.find((c) => c.id === "src")!;
                expect(seen.types).toEqual(["Land"]);

                const until = (player: string) => {
                    for (
                        let i = 0;
                        i < 40 && state.activePlayerId !== player;
                        i++
                    ) {
                        state.stack = [];
                        advancePhase(state);
                    }
                    expect(state.activePlayerId).toBe(player);
                };
                until("p2");
                expect(source(state).types).toEqual(["Land"]);
                expect(manaOf(state)).toHaveLength(1);
                until("p1");
                expect(source(state).types).toEqual(["Creature"]);
                expect(source(state).subtypes).toEqual([
                    "Elemental",
                    "Villain",
                ]);
                expect(manaOf(state)).toEqual([]);
            }
        );
    });

    it("Hydro-Man made a creature again while a land has his creature types back", () => {
        const ANIMATE = "probe-animate";
        withCard(
            {
                name: "Hydro-Man, Fluid Felon",
                manaCost: "{U}{U}",
                typeLine: "Legendary Creature — Elemental Villain",
                oracleText: LAND,
                power: "2",
                toughness: "2",
            },
            (id) => {
                const state = boardOf(id, { phase: "POSTCOMBAT_MAIN" });
                advancePhase(state);
                resolveTopOfStack(state);
                expect(source(state).subtypes).toEqual([]);
                resolveActivated(state, source(state), ANIMATE);
                expect(source(state).types).toEqual(["Land", "Creature"]);
                expect(source(state).subtypes).toEqual([
                    "Elemental",
                    "Villain",
                ]);
            },
            [
                {
                    id: ANIMATE,
                    oracleText: "probe",
                    cost: {},
                    useStack: true,
                    effects: [
                        {
                            op: "addCardType",
                            target: { ref: "$source" },
                            cardType: "Creature",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ]
        );
    });

    it("Opal Acrolith becomes an enchantment and loses its creature type for good", () => {
        withCard(
            {
                name: "Opal Acrolith",
                manaCost: "{2}{W}",
                typeLine: "Creature — Soldier",
                oracleText: "{0}: This permanent becomes an enchantment.",
                power: "2",
                toughness: "4",
            },
            (id) => {
                const state = boardOf(id, { phase: "PRECOMBAT_MAIN" });
                resolveActivated(state, source(state), "opal-acrolith-ability");
                expect(source(state).types).toEqual(["Enchantment"]);
                expect(source(state).subtypes).toEqual([]);
            }
        );
    });
});
