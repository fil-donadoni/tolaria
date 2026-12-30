// A counted set read live by a static ability, or once by an enters-with
// replacement (CR 613.4c, CR 614.12): "+N/+N for each <set>" on the permanent
// itself or on its host, and "enters with a counter for each <set>", read by
// the same static counted set a characteristic-defining size reads.
//
//  1. ONE PIECE — the same set phrase in every position gives the same count.
//  2. GOLDENS — real corpus cards, one per accepted form.
//  3. REFUSALS — the neighbours the construct must not read.
//  4. ENGINE — compiled cards on a real board, through the real entry paths
//     and the wire projection.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards/catalogue";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const creature = (text: string, name = "Probe", typeLine = "Creature — Elf") =>
    oracleCard({ name, manaCost: "{2}{G}", typeLine, oracleText: text });
const aura = (line: string, name = "Probe Aura") =>
    oracleCard({
        name,
        manaCost: "{1}{W}",
        typeLine: "Enchantment — Aura",
        oracleText: `Enchant creature\n${line}`,
        power: undefined,
        toughness: undefined,
    });
const equipment = (line: string, name = "Probe Equipment") =>
    oracleCard({
        name,
        manaCost: "{2}",
        typeLine: "Artifact — Equipment",
        oracleText: `${line}\nEquip {2}`,
        power: undefined,
        toughness: undefined,
    });

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.oracleText}: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}
const refused = (card: OracleCard): boolean =>
    compileCard(card).state === "unparsed";

const GRAVEYARD_CREATURES = {
    kind: "controller-graveyard-cards",
    types: ["Creature"],
};

describe("counted set — one reader behind every position (CR 613.4c, 614.12, 604.3)", () => {
    it("reads one set the same as a self bonus, a host bonus, an entry count and a size", () => {
        const self = compiled(
            creature(
                "This creature gets +1/+0 for each creature card in your graveyard."
            )
        ).compiledStaticEffects?.[0];
        const host = compiled(
            aura(
                "Enchanted creature gets +1/+0 for each creature card in your graveyard."
            )
        ).compiledStaticEffects?.[0];
        const equipped = compiled(
            equipment(
                "Equipped creature gets +1/+0 for each creature card in your graveyard."
            )
        ).compiledStaticEffects?.[0];
        const entry = compiled(
            creature(
                "This creature enters with a +1/+1 counter on it for each creature card in your graveyard."
            )
        ).entersWith?.counters?.[0]?.count;
        const size = compiled(
            oracleCard({
                name: "Probe",
                manaCost: "{2}{G}",
                typeLine: "Creature — Elf",
                power: "*",
                toughness: "*",
                oracleText:
                    "Probe's power and toughness are each equal to the number of creature cards in your graveyard.",
            })
        ).compiledStaticEffects?.[0];
        expect(self).toMatchObject({ count: GRAVEYARD_CREATURES });
        expect(host).toMatchObject({ count: GRAVEYARD_CREATURES });
        expect(equipped).toMatchObject({ count: GRAVEYARD_CREATURES });
        expect(entry).toEqual({ countedSet: GRAVEYARD_CREATURES });
        expect(size).toMatchObject({ count: GRAVEYARD_CREATURES });
    });
});

describe("counted set — goldens, real corpus cards", () => {
    it("Golgari Grave-Troll — enters with a counter per creature card in your graveyard", () => {
        const def = compiled(
            oracleCard({
                name: "Golgari Grave-Troll",
                manaCost: "{4}{G}",
                typeLine: "Creature — Troll Skeleton",
                power: "0",
                toughness: "0",
                oracleText:
                    "This creature enters with a +1/+1 counter on it for each creature card in your graveyard.",
            })
        );
        expect(def.entersWith).toEqual({
            counters: [
                {
                    type: "+1/+1",
                    count: { countedSet: GRAVEYARD_CREATURES },
                },
            ],
        });
    });

    it("Ethereal Armor — a host bonus per enchantment you control, and first strike", () => {
        const def = compiled(
            aura(
                "Enchanted creature gets +1/+1 for each enchantment you control and has first strike.",
                "Ethereal Armor"
            )
        );
        expect(def.compiledStaticEffects).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "host",
                power: 1,
                toughness: 1,
                count: {
                    kind: "controlled-permanents",
                    filter: {
                        types: ["Enchantment"],
                        controllerRelation: "you",
                    },
                },
            },
            {
                kind: "keyword-grant",
                appliesTo: "host",
                keyword: "first strike",
            },
        ]);
    });

    it("Ancestral Mask — every other enchantment, on either side", () => {
        const def = compiled(
            aura(
                "Enchanted creature gets +2/+2 for each other enchantment on the battlefield.",
                "Ancestral Mask"
            )
        );
        expect(def.compiledStaticEffects).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "host",
                power: 2,
                toughness: 2,
                count: {
                    kind: "battlefield-permanents",
                    filter: { types: ["Enchantment"], excludeSource: true },
                },
            },
        ]);
    });

    it("Nettlecyst — an Equipment's bonus per artifact and/or enchantment you control", () => {
        const def = compiled(
            equipment(
                "Equipped creature gets +1/+1 for each artifact and/or enchantment you control.",
                "Nettlecyst"
            )
        );
        expect(def.compiledStaticEffects).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "host",
                power: 1,
                toughness: 1,
                count: {
                    kind: "controlled-permanents",
                    filter: {
                        types: ["Artifact", "Enchantment"],
                        controllerRelation: "you",
                    },
                },
            },
        ]);
    });

    it("Dread Slag — its own bonus per card in your hand", () => {
        const def = compiled(
            creature(
                "This creature gets -4/-4 for each card in your hand.",
                "Dread Slag",
                "Creature — Horror"
            )
        );
        expect(def.compiledStaticEffects).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "self",
                power: -4,
                toughness: -4,
                count: { kind: "controller-hand-cards" },
            },
        ]);
    });
});

describe("counted set — the narrower frames' old neighbours, now forms of the set", () => {
    it.each([
        [
            "This creature gets +1/+1 for each land card in your graveyard.",
            {
                power: 1,
                count: { kind: "controller-graveyard-cards", types: ["Land"] },
            },
        ],
        [
            "This creature gets +1/+1 for each creature card in your opponents' graveyards.",
            {
                power: 1,
                count: {
                    kind: "graveyard-cards",
                    whose: "opponents",
                    types: ["Creature"],
                },
            },
        ],
        [
            "Probe gets +1/+1 for each creature card in your graveyard.",
            { power: 1, count: GRAVEYARD_CREATURES },
        ],
        [
            "This creature gets -1/-1 for each creature card in your graveyard.",
            { power: -1, count: GRAVEYARD_CREATURES },
        ],
        [
            "This creature gets +1/+0 for each Rat an opponent controls.",
            {
                power: 1,
                count: {
                    kind: "battlefield-permanents",
                    filter: {
                        subtypes: ["Rat"],
                        controllerRelation: "opponents",
                    },
                },
            },
        ],
        [
            "This creature gets +1/+0 for each other Rat on the battlefield.",
            {
                power: 1,
                count: {
                    kind: "battlefield-permanents",
                    filter: { subtypes: ["Rat"], excludeSource: true },
                },
            },
        ],
    ])("%s", (text, expected) => {
        const [effect, ...rest] =
            compiled(creature(text, "Probe", "Creature — Rat"))
                .compiledStaticEffects ?? [];
        expect(rest).toEqual([]);
        expect(effect).toMatchObject({
            kind: "pt-buff",
            appliesTo: "self",
            ...expected,
        });
    });

    it("Pennon Blade — an Equipment's bonus per creature you control", () => {
        expect(
            compiled(
                equipment(
                    "Equipped creature gets +1/+1 for each creature you control.",
                    "Pennon Blade"
                )
            ).compiledStaticEffects
        ).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "host",
                power: 1,
                toughness: 1,
                count: {
                    kind: "controlled-permanents",
                    filter: { types: ["Creature"], controllerRelation: "you" },
                },
            },
        ]);
    });
});

describe("counted set — refused neighbours (fail-closed)", () => {
    it.each([
        [
            "two counters per member",
            creature(
                "This creature enters with two +1/+1 counters on it for each creature card in your graveyard."
            ),
        ],
        [
            "a graveyard of a player the line has not got",
            creature(
                "This creature gets +1/+1 for each creature card in target player's graveyard."
            ),
        ],
        [
            "a rider after the set",
            creature(
                "This creature gets +1/+1 for each Forest you control as long as it's your turn."
            ),
        ],
        [
            '"other creature" on a host sets apart the host (Vampirism, Bravado)',
            aura(
                "Enchanted creature gets +1/+1 for each other creature you control."
            ),
        ],
        [
            '"other creature" on an Equipment, likewise',
            equipment(
                "Equipped creature gets +1/+1 for each other creature you control."
            ),
        ],
        [
            "a second count joined to the first",
            aura(
                "Enchanted creature gets +1/+1 for each Forest you control and -1/-1 for each Island you control."
            ),
        ],
    ])("%s", (_, card) => {
        expect(refused(card)).toBe(true);
    });
});

const registrable = (card: OracleCard, id: string) =>
    ({ ...compiled(card), id, rarity: "common" }) as unknown as CardDefinition;
const own = (name: string, id: string, controllerId = "p1") =>
    makeInstance(getCardByName(name).id, {
        id,
        controllerId,
        ownerId: controllerId,
    });
const buried = (name: string, id: string, controllerId = "p1") => ({
    ...own(name, id, controllerId),
    zone: "graveyard" as const,
});

const TROLL = oracleCard({
    name: "Golgari Grave-Troll",
    manaCost: "{4}{G}",
    typeLine: "Creature — Troll Skeleton",
    power: "0",
    toughness: "0",
    oracleText:
        "This creature enters with a +1/+1 counter on it for each creature card in your graveyard.",
});
const REANIMATE = oracleCard({
    name: "Probe Reanimation",
    manaCost: "{B}",
    typeLine: "Sorcery",
    oracleText:
        "Return target creature card from your graveyard to the battlefield.",
    power: undefined,
    toughness: undefined,
});

describe("counted set — on a real board", () => {
    it("Grave-Troll cast from hand counts the creature cards in your graveyard only (CR 614.12)", () => {
        const troll = registrable(TROLL, "test-14439-troll");
        withTemporaryDefinition(troll, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [own("Llanowar Elves", "alive")],
                        graveyard: [
                            buried("Llanowar Elves", "d1"),
                            buried("Serra Angel", "d2"),
                            buried("Forest", "land"),
                        ],
                    }),
                    makePlayer("p2", {
                        graveyard: [buried("Llanowar Elves", "theirs", "p2")],
                    }),
                ],
            });
            pushSpell(state, troll.id, "p1", []);
            resolveTopOfStack(state);
            const entered = state.players[0].battlefield.find(
                (c) => c.card.id === troll.id
            )!;
            expect(entered.counters?.["+1/+1"]).toBe(2);
            // Counted once: a creature card arriving later adds nothing.
            state.players[0].graveyard.push(buried("Serra Angel", "late"));
            expect(entered.counters?.["+1/+1"]).toBe(2);
        });
    });

    it("an entering creature is not on the board it counts (CR 614.12)", () => {
        const probe = registrable(
            creature(
                "This creature enters with a +1/+1 counter on it for each creature you control."
            ),
            "test-14439-own-creatures"
        );
        withTemporaryDefinition(probe, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            own("Llanowar Elves", "e1"),
                            own("Llanowar Elves", "e2"),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [own("Llanowar Elves", "e3", "p2")],
                    }),
                ],
            });
            pushSpell(state, probe.id, "p1", []);
            resolveTopOfStack(state);
            const entered = state.players[0].battlefield.find(
                (c) => c.card.id === probe.id
            )!;
            expect(entered.counters?.["+1/+1"]).toBe(2);
        });
    });

    it("Grave-Troll returned from your graveyard counts itself (CR 614.12)", () => {
        const troll = registrable(TROLL, "test-14439-troll-back");
        const reanimate = registrable(REANIMATE, "test-14439-reanimate");
        withTemporaryDefinition(troll, () =>
            withTemporaryDefinition(reanimate, () => {
                const corpse = {
                    ...makeInstance(troll.id, {
                        id: "troll",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    zone: "graveyard" as const,
                };
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            graveyard: [corpse, buried("Llanowar Elves", "d1")],
                        }),
                        makePlayer("p2", {}),
                    ],
                });
                pushSpell(state, reanimate.id, "p1", [
                    { type: "graveyard-card", id: "troll", playerId: "p1" },
                ]);
                resolveTopOfStack(state);
                const entered = state.players[0].battlefield.find(
                    (c) => c.id === "troll"
                )!;
                expect(entered).toBeDefined();
                expect(entered.counters?.["+1/+1"]).toBe(2);
            })
        );
    });

    it("Ethereal Armor counts your enchantments live, itself included; Ancestral Mask every other one", () => {
        const armor = registrable(
            aura(
                "Enchanted creature gets +1/+1 for each enchantment you control and has first strike.",
                "Ethereal Armor"
            ),
            "test-14439-armor"
        );
        const mask = registrable(
            aura(
                "Enchanted creature gets +2/+2 for each other enchantment on the battlefield.",
                "Ancestral Mask"
            ),
            "test-14439-mask"
        );
        withTemporaryDefinition(armor, () =>
            withTemporaryDefinition(mask, () => {
                const host = own("Llanowar Elves", "host");
                const armorOn = makeInstance(armor.id, {
                    id: "armor",
                    controllerId: "p1",
                    ownerId: "p1",
                    attachedTo: "host",
                });
                const maskOn = makeInstance(mask.id, {
                    id: "mask",
                    controllerId: "p1",
                    ownerId: "p1",
                    attachedTo: "host",
                });
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [host, armorOn, maskOn],
                        }),
                        makePlayer("p2", {
                            battlefield: [
                                makeInstance(armor.id, {
                                    id: "theirs",
                                    controllerId: "p2",
                                    ownerId: "p2",
                                }),
                            ],
                        }),
                    ],
                });
                // Elves 1/1; Armor: 2 enchantments of p1 → +2/+2; Mask: the
                // Armor and p2's enchantment → +4/+4.
                expect(getEffectivePower(state, host)).toBe(7);
                expect(getEffectiveToughness(state, host)).toBe(7);
                // CR 613.4c — live: p2's enchantment leaves, Mask drops by 2.
                state.players[1].battlefield = [];
                expect(getEffectivePower(state, host)).toBe(5);
                const wire = projectPublicState(state, 1, "p2");
                const slim = wire.players[0]!.battlefield.find(
                    (c) => c.id === "host"
                );
                expect(getEffectivePower(wire as never, slim as never)).toBe(5);
            })
        );
    });
});
