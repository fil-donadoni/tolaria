// The group descriptor — "nontoken creature", "non-<subtype> creature",
// "creatures with flying" — read ONCE by the shared object descriptor and
// offered to every position that names a group (issue #14498):
//
//   damage sweep       "deals 2 damage to each non-Dragon creature"   CR 205.3
//   target             "Destroy target non-outlaw creature"           CR 700.12
//   trigger subject    "Whenever a nontoken creature you control dies" CR 111.1
//   blocker group      "can't be blocked [except] by creatures with flying"
//                                                                      CR 509.1b
//
// Per form: GOLDEN (a real corpus card compiled whole), REFUSALS (the printed
// neighbours stay unparsed), BEHAVIOUR (the compiled definition at the real
// engine seam), and one test showing the same descriptor read behind three
// positions.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, GameEvent } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { validateBlockerEligibility } from "../../gre/combat";
import { projectPublicState } from "../../gameProjections";
import type { CardInstanceState, GameState } from "../../gre/state";
import {
    getPlayer,
    removePermanentTo,
    resolveTopOfStack,
} from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const BREATH_WEAPON = oracleCard({
    oracleId: "f3dd1f6d-f7d7-4358-8139-7495404f29c7",
    name: "Breath Weapon",
    manaCost: "{2}{R}",
    typeLine: "Instant",
    oracleText: "Breath Weapon deals 2 damage to each non-Dragon creature.",
});

const FIERY_CANNONADE = oracleCard({
    oracleId: "7e108b31-2ea3-4129-b324-a2d31c78bbe6",
    name: "Fiery Cannonade",
    manaCost: "{2}{R}",
    typeLine: "Instant",
    oracleText: "Fiery Cannonade deals 2 damage to each non-Pirate creature.",
});

const SHOOT_THE_SHERIFF = oracleCard({
    oracleId: "2038138e-2e52-41e4-90fc-443fa054c5c0",
    name: "Shoot the Sheriff",
    manaCost: "{1}{B}",
    typeLine: "Instant",
    oracleText:
        "Destroy target non-outlaw creature. (Assassins, Mercenaries, Pirates, Rogues, and Warlocks are outlaws. Everyone else is fair game.)",
});

const GOLGARI_GERMINATION = oracleCard({
    oracleId: "3f9cf871-7df6-49d5-aab3-ad945571b707",
    name: "Golgari Germination",
    manaCost: "{1}{B}{G}",
    typeLine: "Enchantment",
    oracleText:
        "Whenever a nontoken creature you control dies, create a 1/1 green Saproling creature token.",
});

const SEK_KUAR = oracleCard({
    oracleId: "94426127-65c2-435e-ba92-423a3c102061",
    name: "Sek'Kuar, Deathkeeper",
    manaCost: "{2}{B}{R}{G}",
    typeLine: "Legendary Creature — Orc Shaman",
    oracleText:
        "Whenever another nontoken creature you control dies, create a 3/1 black and red Graveborn creature token with haste.",
    power: "4",
    toughness: "3",
});

const SILHANA_LEDGEWALKER = oracleCard({
    oracleId: "5b15dcac-38dc-4957-bc01-40153ea07559",
    name: "Silhana Ledgewalker",
    manaCost: "{1}{G}",
    typeLine: "Creature — Elf Rogue",
    oracleText:
        "Hexproof (This creature can't be the target of spells or abilities your opponents control.)\nThis creature can't be blocked except by creatures with flying.",
    power: "1",
    toughness: "1",
});

const STONE_SPIRIT = oracleCard({
    oracleId: "63bc0a02-0d6c-4a00-8b17-1b024f830219",
    name: "Stone Spirit",
    manaCost: "{4}{R}",
    typeLine: "Creature — Elemental Spirit",
    oracleText: "This creature can't be blocked by creatures with flying.",
    power: "4",
    toughness: "3",
});

function compiled(card: OracleCard): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name} ${outcome.state}`);
    return outcome.definition as CardDefinition;
}

/** The compiled definition under a private id, so a hand-written card of the
 *  same name never answers for it. */
function registered(card: OracleCard, id: string): CardDefinition {
    return { ...compiled(card), id, rarity: "common" } as CardDefinition;
}

const spell = (oracleText: string) =>
    oracleCard({ name: "Probe", typeLine: "Instant", oracleText });

const OUTLAWS = ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"];

// ── Goldens ────────────────────────────────────────────────────────────────

describe("group descriptor goldens (real corpus cards, compiled whole)", () => {
    it("Breath Weapon: the damage sweep minus one creature type (CR 205.3)", () => {
        expect(sortKeys(compileCard(BREATH_WEAPON))).toEqual(
            sortKeys({
                state: "ready",
                slots: ["spell"],
                opsUsed: ["dealDamage", "forEach"],
                definition: {
                    name: "Breath Weapon",
                    types: ["Instant"],
                    manaCost: { X: 2, R: 1 },
                    oracleText: BREATH_WEAPON.oracleText,
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: {
                                    type: "Creature",
                                    excludeSubtype: "Dragon",
                                },
                            },
                            effects: [
                                {
                                    op: "dealDamage",
                                    amount: 2,
                                    to: { ref: "$each" },
                                },
                            ],
                        },
                    ],
                },
            })
        );
    });

    it("Fiery Cannonade: the same form on another subtype", () => {
        const definition = compiled(FIERY_CANNONADE);
        expect(definition.effects).toEqual([
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { type: "Creature", excludeSubtype: "Pirate" },
                },
                effects: [
                    { op: "dealDamage", amount: 2, to: { ref: "$each" } },
                ],
            },
        ]);
    });

    it("Shoot the Sheriff: non-outlaw is none of the five outlaw types (CR 700.12)", () => {
        expect(sortKeys(compileCard(SHOOT_THE_SHERIFF))).toEqual(
            sortKeys({
                state: "ready",
                slots: ["spell"],
                opsUsed: ["destroy"],
                definition: {
                    name: "Shoot the Sheriff",
                    types: ["Instant"],
                    manaCost: { X: 1, B: 1 },
                    oracleText: SHOOT_THE_SHERIFF.oracleText,
                    effects: [{ op: "destroy", target: { target: 0 } }],
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        excludeSubtypes: OUTLAWS,
                    },
                },
            })
        );
    });

    it("Golgari Germination: a nontoken creature you control dies (CR 111.1)", () => {
        expect(sortKeys(compileCard(GOLGARI_GERMINATION))).toEqual(
            sortKeys({
                state: "ready",
                slots: ["triggered"],
                opsUsed: ["createToken"],
                definition: {
                    name: "Golgari Germination",
                    types: ["Enchantment"],
                    manaCost: { X: 1, B: 1, G: 1 },
                    oracleText: GOLGARI_GERMINATION.oracleText,
                    triggerDescriptors: [
                        {
                            id: "golgari-germination-trigger",
                            oracleText: GOLGARI_GERMINATION.oracleText,
                            head: {
                                kind: "died",
                                scope: "yours",
                                filter: { isToken: false },
                            },
                            effects: [
                                {
                                    op: "createToken",
                                    controller: "controller",
                                    token: {
                                        name: "Saproling",
                                        types: ["Creature"],
                                        subtypes: ["Saproling"],
                                        colors: ["G"],
                                        power: 1,
                                        toughness: 1,
                                    },
                                },
                            ],
                        },
                    ],
                },
            })
        );
    });

    it("Sek'Kuar: ANOTHER nontoken creature you control dies", () => {
        const [trigger] = compiled(SEK_KUAR).triggerDescriptors!;
        expect(trigger!.head).toEqual({
            kind: "died",
            scope: "another-yours",
            filter: { isToken: false },
        });
    });

    it("Silhana Ledgewalker: only a flyer may block it (CR 509.1b)", () => {
        expect(sortKeys(compileCard(SILHANA_LEDGEWALKER))).toEqual(
            sortKeys({
                state: "ready",
                slots: ["keyword-line", "static"],
                opsUsed: [],
                definition: {
                    name: "Silhana Ledgewalker",
                    types: ["Creature"],
                    subtypes: ["Elf", "Rogue"],
                    manaCost: { X: 1, G: 1 },
                    power: 1,
                    toughness: 1,
                    oracleText: SILHANA_LEDGEWALKER.oracleText,
                    staticAbilities: ["hexproof"],
                    compiledStaticEffects: [
                        {
                            kind: "block-restriction",
                            id: "silhana-ledgewalker-cant-be-blocked-by",
                            oracleText:
                                "This creature can't be blocked except by creatures with flying.",
                            onlyBlockedBy: { keyword: "flying" },
                        },
                    ],
                },
            })
        );
    });

    it("Stone Spirit: a flyer may NOT block it (CR 509.1b)", () => {
        expect(compiled(STONE_SPIRIT).compiledStaticEffects).toEqual([
            {
                kind: "block-restriction",
                id: "stone-spirit-cant-be-blocked-by",
                oracleText: STONE_SPIRIT.oracleText,
                neverAgainst: { keyword: "flying" },
            },
        ]);
    });
});

// ── One descriptor, every position ─────────────────────────────────────────

describe("the group descriptor is read once, behind every position", () => {
    it("non-outlaw: the same five exclusions as a target, a destroy sweep and a damage sweep", () => {
        expect(
            compiled(spell("Destroy target non-outlaw creature."))
                .targetRequirement
        ).toMatchObject({ type: "Creature", excludeSubtypes: OUTLAWS });
        const sweepFilter = {
            type: "Creature",
            excludeSubtype: OUTLAWS,
        };
        expect(
            compiled(spell("Destroy each non-outlaw creature.")).effects
        ).toMatchObject([{ op: "forEach", select: { filter: sweepFilter } }]);
        expect(
            compiled(
                spell("{self} deals 2 damage to each non-outlaw creature.")
            ).effects
        ).toMatchObject([{ op: "forEach", select: { filter: sweepFilter } }]);
    });

    it("nontoken: the same token exclusion as a target, an enters head and a dies head", () => {
        expect(
            compiled(spell("Destroy target nontoken creature."))
                .targetRequirement
        ).toMatchObject({ type: "Creature", isToken: false });
        for (const verb of ["enters", "dies"]) {
            const head = triggerHeadRule.run(
                `Whenever a nontoken creature you control ${verb}`,
                parseContext()
            );
            expect(head.ok).toBe(true);
            if (!head.ok) continue;
            expect(head.value).toMatchObject({
                scope: "yours",
                filter: { isToken: false },
            });
        }
        // CR 603.2c — the batched head reads the same narrowing.
        const batched = triggerHeadRule.run(
            "Whenever one or more nontoken creatures you control die",
            parseContext()
        );
        expect(batched.ok && batched.value).toMatchObject({
            kind: "dies",
            scope: "yours",
            oneOrMore: true,
            filter: { isToken: false },
        });
    });

    it("creatures with flying: a damage sweep and both blocker-group directions", () => {
        expect(
            compiled(
                spell("{self} deals 2 damage to each creature with flying.")
            ).effects
        ).toMatchObject([
            {
                op: "forEach",
                select: {
                    filter: { type: "Creature", hasAbility: "flying" },
                },
            },
        ]);
        expect(compiled(STONE_SPIRIT).compiledStaticEffects).toMatchObject([
            { neverAgainst: { keyword: "flying" } },
        ]);
        expect(
            compiled(SILHANA_LEDGEWALKER).compiledStaticEffects
        ).toMatchObject([{ onlyBlockedBy: { keyword: "flying" } }]);
    });
});

// ── Refusals ───────────────────────────────────────────────────────────────

describe("refused neighbours stay unparsed (fail-closed)", () => {
    it.each([
        // A second qualifier beside the excluded subtype: a scope no fixture
        // answers.
        "{self} deals 2 damage to each non-Dragon creature you control.",
        "{self} deals 2 damage to each non-Dragon creature with flying.",
        // A word that is not a creature type, nor the outlaw group.
        "{self} deals 2 damage to each non-Sheriff creature.",
        // "all" with a damage verb: the sweep is "each".
        "{self} deals 2 damage to all non-Dragon creatures.",
    ])("damage sweep: %s", (line) => {
        expect(compileCard(spell(line)).state).toBe("unparsed");
    });

    it.each([
        // A group of the blockers the combat validator cannot test.
        "This creature can't be blocked except by creatures with flying or reach.",
        "This creature can't be blocked except by creatures with defender.",
        "This creature can't be blocked by Walls.",
        "This creature can't be blocked by artifact creatures.",
        "This creature can't be blocked by more than one creature.",
        "This creature can't be blocked by blue creatures with flying.",
        // Not the source itself.
        "Enchanted creature can't be blocked except by creatures with flying.",
        "Target creature can't be blocked except by creatures with flying.",
    ])("blocker group: %s", (line) => {
        expect(staticSlot.run(line, parseContext()).ok).toBe(false);
    });
});

// ── Behaviour at the engine seams ──────────────────────────────────────────

describe("the compiled definitions at the engine seams", () => {
    const DRAGON = "test-14498-dragon";
    const CHANGELING = "test-14498-changeling";
    const BEAR = "test-14498-bear";
    const FLYER = "test-14498-flyer";
    const REACHER = "test-14498-reacher";
    const body = (
        id: string,
        extra: Partial<CardDefinition> = {}
    ): CardDefinition =>
        ({
            id,
            name: id,
            rarity: "common",
            types: ["Creature"],
            subtypes: [],
            manaCost: { X: 2 },
            power: 3,
            toughness: 3,
            ...extra,
        }) as CardDefinition;
    const withBodies = <T>(fn: () => T): T =>
        withTemporaryDefinition(body(DRAGON, { subtypes: ["Dragon"] }), () =>
            withTemporaryDefinition(
                body(CHANGELING, { staticAbilities: ["changeling"] }),
                () =>
                    withTemporaryDefinition(body(BEAR), () =>
                        withTemporaryDefinition(
                            body(FLYER, { staticAbilities: ["flying"] }),
                            () =>
                                withTemporaryDefinition(
                                    body(REACHER, {
                                        staticAbilities: ["reach"],
                                    }),
                                    fn
                                )
                        )
                    )
            )
        );
    const perm = (
        defId: string,
        id: string,
        controllerId: string,
        extra: Partial<CardInstanceState> = {}
    ) =>
        makeInstance(defId, {
            id,
            controllerId,
            ownerId: controllerId,
            zone: "battlefield",
            ...extra,
        });

    it("Breath Weapon spares a Dragon and a changeling, and hits every other creature (CR 702.73a)", () => {
        const WEAPON = "test-14498-breath-weapon";
        withBodies(() =>
            withTemporaryDefinition(registered(BREATH_WEAPON, WEAPON), () => {
                const state = makeState({
                    players: [
                        makePlayer("p1", {}),
                        makePlayer("p2", {
                            battlefield: [
                                perm(DRAGON, "dragon", "p2"),
                                perm(CHANGELING, "changeling", "p2"),
                                perm(BEAR, "bear", "p2"),
                            ],
                        }),
                    ],
                });
                pushSpell(state, WEAPON, "p1");
                resolveTopOfStack(state);
                const damage = Object.fromEntries(
                    getPlayer(state, "p2").battlefield.map((c) => [
                        c.id,
                        c.damageMarked ?? 0,
                    ])
                );
                expect(damage).toEqual({ dragon: 0, changeling: 0, bear: 2 });
            })
        );
    });

    it("Golgari Germination triggers on a nontoken death, never on a token's (CR 111.1, CR 603.10a)", () => {
        const GERMINATION = "test-14498-germination";
        withBodies(() => {
            registerTokenDefinition(
                registered(GOLGARI_GERMINATION, GERMINATION)
            );
            const deathsOf = (isToken: boolean): GameEvent[] => {
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                perm(GERMINATION, "germination", "p1"),
                                perm(BEAR, "bear", "p1", {
                                    ...(isToken ? { isToken: true } : {}),
                                }),
                            ],
                        }),
                        makePlayer("p2", {}),
                    ],
                });
                removePermanentTo(state, "bear", "graveyard", "destroy");
                return state.pendingEvents ?? [];
            };
            const fired = (isToken: boolean) => {
                const events = deathsOf(isToken);
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                perm(GERMINATION, "germination", "p1"),
                            ],
                        }),
                        makePlayer("p2", {}),
                    ],
                });
                return collectTriggers(state, events).length;
            };
            expect(fired(false)).toBe(1);
            expect(fired(true)).toBe(0);
        });
    });

    /** Attacker and blocker by definition id, on the engine's board and the
     *  projected one the client evaluates. */
    function canBlock(attackerDef: string, blockerDef: string): boolean {
        const attacker = perm(attackerDef, "attacker", "p1");
        const blocker = perm(blockerDef, "blocker", "p2");
        const state: GameState = makeState({
            players: [
                makePlayer("p1", { battlefield: [attacker] }),
                makePlayer("p2", { battlefield: [blocker] }),
            ],
        });
        const engine = validateBlockerEligibility(
            attacker,
            blocker,
            [blocker],
            state
        ).eligible;
        const projected = projectPublicState(state, 1, "p2");
        const slim = (id: string) =>
            projected.players
                .flatMap((p) => p.battlefield)
                .find((c) => c.id === id) as never;
        const wire = validateBlockerEligibility(
            slim("attacker"),
            slim("blocker"),
            [slim("blocker")],
            projected as never
        ).eligible;
        expect(wire).toBe(engine);
        return engine;
    }

    it("Silhana Ledgewalker: a flyer blocks it; reach and a plain creature do not (CR 509.1b, CR 702.9b)", () => {
        const SILHANA = "test-14498-silhana";
        withBodies(() =>
            withTemporaryDefinition(
                registered(SILHANA_LEDGEWALKER, SILHANA),
                () => {
                    expect(canBlock(SILHANA, FLYER)).toBe(true);
                    expect(canBlock(SILHANA, REACHER)).toBe(false);
                    expect(canBlock(SILHANA, BEAR)).toBe(false);
                    // Attacker side only: it may block anything itself.
                    expect(canBlock(BEAR, SILHANA)).toBe(true);
                }
            )
        );
    });

    it("Stone Spirit: a flyer may not block it, anything else may (CR 509.1b)", () => {
        const SPIRIT = "test-14498-stone-spirit";
        withBodies(() =>
            withTemporaryDefinition(registered(STONE_SPIRIT, SPIRIT), () => {
                expect(canBlock(SPIRIT, FLYER)).toBe(false);
                expect(canBlock(SPIRIT, REACHER)).toBe(true);
                expect(canBlock(SPIRIT, BEAR)).toBe(true);
            })
        );
    });
});
