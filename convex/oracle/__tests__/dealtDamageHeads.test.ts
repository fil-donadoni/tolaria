// "Is dealt damage" trigger heads — the damage RECEIVER's head, one reader
// over three arguments (issue #14333, CR 120.3 / 120.2a / 120.2b / 603.2c):
// who is dealt the damage (you, an opponent, one or more opponents, the
// source itself, its host), the kind (any, combat, noncombat), and one or
// each ("one or more opponents" fires once per damage batch).
//
//  1. GOLDENS — one real corpus card per argument class, compiled and
//     compared with `sortKeys` equality over its trigger descriptor.
//  2. THE SHARED PIECE — the "dealt [combat | noncombat] damage" words are
//     read once (`readDealtDamage`) and offered to every subject position.
//  3. GROUPS — "a creature you control / an opponent controls is dealt
//     damage" (issue #15029): the shared trigger subject's verb, lowered to a
//     recipient filter the damage event's snapshot of the recipient answers
//     (CR 603.10). The engine half: `gre/__tests__/compiledDealtDamageGroupHeads`.
//  4. REFUSALS — the neighbours the reader must NOT take: an "another"
//     group, "your opponents" with no "one or more", a damage threshold, a
//     first-time-each-turn cap, and "that much" behind a batched head.

import { describe, expect, it } from "vitest";
import type { TriggerDescriptor } from "../../cards/compiledTriggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import {
    matchDealtDamageHead,
    readDealtDamage,
} from "../grammar/shared/dealtDamageHead";
import { matchSubjectHead } from "../grammar/shared/triggerSubjectHeads";
import type { OracleCard } from "../types";

function descriptor(card: OracleCard, opener: string): TriggerDescriptor {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    const found = (outcome.definition.triggerDescriptors ?? []).find((d) =>
        d.oracleText.startsWith(opener)
    );
    if (found === undefined)
        throw new Error(`${card.name}: no descriptor opening "${opener}"`);
    return found;
}

const refused = (card: OracleCard) => compileCard(card).state === "unparsed";

const MASTER_OF_BARBS: OracleCard = {
    oracleId: "e8c36337-135c-460d-a1da-cc01743dda71",
    name: "Master of Barbs",
    manaCost: "{1}{R}",
    typeLine: "Creature — Lizard Bard",
    oracleText:
        "Menace\nWhenever one or more opponents are dealt noncombat damage, creatures you control get +1/+0 until end of turn.",
    power: "2",
    toughness: "1",
    layout: "normal",
};

const CHANDRAS_SPITFIRE: OracleCard = {
    oracleId: "5a0eb270-b142-45da-87a2-2f1c4e25db17",
    name: "Chandra's Spitfire",
    manaCost: "{2}{R}",
    typeLine: "Creature — Elemental",
    oracleText:
        "Flying\nWhenever an opponent is dealt noncombat damage, this creature gets +3/+0 until end of turn.",
    power: "1",
    toughness: "3",
    layout: "normal",
};

/** Swarmborn Giant's trigger line, the rest of the card left out. */
const SWARMBORN_GIANT_TRIGGER: OracleCard = {
    oracleId: "9d09697f-8c5c-4bf9-811f-2f847ee374f0",
    name: "Swarmborn Giant",
    manaCost: "{2}{G}{G}",
    typeLine: "Creature — Giant",
    oracleText: "When you're dealt combat damage, sacrifice this creature.",
    power: "6",
    toughness: "6",
    layout: "normal",
};

const PIOUS_WARRIOR: OracleCard = {
    oracleId: "163e5482-700c-4d91-b70c-9170cc8f1ad2",
    name: "Pious Warrior",
    manaCost: "{3}{W}",
    typeLine: "Creature — Human Rebel Warrior",
    oracleText:
        "Whenever this creature is dealt combat damage, you gain that much life.",
    power: "2",
    toughness: "3",
    layout: "normal",
};

const FROZEN_SOLID: OracleCard = {
    oracleId: "7101f0ab-89ce-4b13-a5a8-4cabd6c8670d",
    name: "Frozen Solid",
    manaCost: "{1}{U}{U}",
    typeLine: "Enchantment — Aura",
    oracleText:
        "Enchant creature\nEnchanted creature doesn't untap during its controller's untap step.\nWhen enchanted creature is dealt damage, destroy it.",
    layout: "normal",
};

const EOT = { phase: "end-of-turn" };

describe("dealt-damage heads — goldens (issue #14333)", () => {
    it("Master of Barbs: 'one or more opponents are dealt noncombat damage' fires once per batch, noncombat only", () => {
        expect(
            sortKeys(descriptor(MASTER_OF_BARBS, "Whenever one or more"))
        ).toEqual(
            sortKeys({
                id: "master-of-barbs-trigger",
                oracleText:
                    "Whenever one or more opponents are dealt noncombat damage, creatures you control get +1/+0 until end of turn.",
                head: {
                    kind: "damage-taken",
                    scope: "player",
                    player: { relation: "opponent" },
                    combat: false,
                    oncePerEventBatch: true,
                },
                effects: [
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: "Creature" },
                        },
                        effects: [
                            {
                                op: "pump",
                                target: { ref: "$each" },
                                power: 1,
                                toughness: 0,
                                duration: EOT,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Chandra's Spitfire: 'an opponent is dealt noncombat damage' fires per event", () => {
        expect(
            sortKeys(descriptor(CHANDRAS_SPITFIRE, "Whenever an opponent"))
        ).toEqual(
            sortKeys({
                id: "chandra-s-spitfire-trigger",
                oracleText:
                    "Whenever an opponent is dealt noncombat damage, this creature gets +3/+0 until end of turn.",
                head: {
                    kind: "damage-taken",
                    scope: "player",
                    player: { relation: "opponent" },
                    combat: false,
                },
                effects: [
                    {
                        op: "pump",
                        target: { ref: "$source" },
                        power: 3,
                        toughness: 0,
                        duration: EOT,
                    },
                ],
            })
        );
    });

    it("Swarmborn Giant: 'you're dealt combat damage' — the trigger line alone (the card's monstrous static is another rule's)", () => {
        expect(
            sortKeys(descriptor(SWARMBORN_GIANT_TRIGGER, "When you're"))
        ).toEqual(
            sortKeys({
                id: "swarmborn-giant-trigger",
                oracleText:
                    "When you're dealt combat damage, sacrifice this creature.",
                head: {
                    kind: "damage-taken",
                    scope: "player",
                    player: { relation: "you" },
                    combat: true,
                },
                effects: [{ op: "sacrifice", target: { ref: "$source" } }],
            })
        );
    });

    it("Pious Warrior: the source 'is dealt combat damage'", () => {
        expect(
            sortKeys(descriptor(PIOUS_WARRIOR, "Whenever this creature"))
        ).toEqual(
            sortKeys({
                id: "pious-warrior-trigger",
                oracleText:
                    "Whenever this creature is dealt combat damage, you gain that much life.",
                head: { kind: "damage-taken", scope: "self", combat: true },
                effects: [
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { ref: "$event.amount" },
                    },
                ],
            })
        );
    });

    it("Frozen Solid: 'when enchanted creature is dealt damage' — 'it' is the host", () => {
        expect(sortKeys(descriptor(FROZEN_SOLID, "When enchanted"))).toEqual(
            sortKeys({
                id: "frozen-solid-trigger",
                oracleText:
                    "When enchanted creature is dealt damage, destroy it.",
                head: { kind: "damage-taken", scope: "host" },
                effects: [{ op: "destroy", target: { ref: "$host" } }],
            })
        );
    });
});

describe("dealt-damage heads — the shared piece, read once behind every position", () => {
    it("reads the three kinds and nothing else", () => {
        expect(readDealtDamage("dealt damage")).toEqual({});
        expect(readDealtDamage("dealt combat damage")).toEqual({
            damage: "combat",
        });
        expect(readDealtDamage("dealt noncombat damage")).toEqual({
            damage: "noncombat",
        });
        expect(readDealtDamage("dealt excess damage")).toBeNull();
        expect(readDealtDamage("dealt 3 or more damage")).toBeNull();
        expect(readDealtDamage("dealt damage this turn")).toBeNull();
    });

    it.each([
        // Smaug the Impenetrable's head (its body is another rule's).
        ["whenever {self} is dealt noncombat damage", "self"],
        ["whenever this creature is dealt noncombat damage", "self"],
        // Fiendlash's head (its body is another rule's).
        ["whenever equipped creature is dealt damage", "host"],
        ["whenever enchanted creature is dealt combat damage", "host"],
        ["whenever an opponent is dealt noncombat damage", "player"],
        ["whenever you're dealt combat damage", "player"],
        ["whenever one or more opponents are dealt noncombat damage", "player"],
    ])("%s → the %s position, kind from the shared reader", (span, scope) => {
        const head = matchDealtDamageHead(span);
        expect(head).not.toBeNull();
        expect(head).toMatchObject({ kind: "damage-taken", scope });
        expect((head as { damage?: string }).damage ?? "any").toBe(
            /noncombat/.test(span)
                ? "noncombat"
                : /combat/.test(span)
                  ? "combat"
                  : "any"
        );
    });

    it("only 'one or more' batches, and only with 'are'", () => {
        expect(
            matchDealtDamageHead(
                "whenever one or more opponents are dealt damage"
            )
        ).toMatchObject({ oneOrMore: true });
        expect(
            matchDealtDamageHead("whenever an opponent is dealt damage")
        ).not.toHaveProperty("oneOrMore");
        expect(
            matchDealtDamageHead(
                "whenever one or more opponents is dealt damage"
            )
        ).toBeNull();
        expect(
            matchDealtDamageHead("whenever an opponent are dealt damage")
        ).toBeNull();
    });
});

describe("dealt-damage heads — a permanent group as the recipient (issue #15029)", () => {
    it("'a creature you control is dealt damage' lowers to a recipient filter", () => {
        expect(
            sortKeys(
                descriptor(
                    {
                        ...PIOUS_WARRIOR,
                        name: "Group Watcher",
                        oracleText:
                            "Whenever a creature you control is dealt damage, you gain 1 life.",
                    },
                    "Whenever a creature"
                ).head
            )
        ).toEqual(
            sortKeys({
                kind: "damage-taken",
                scope: "permanent",
                filter: { types: ["Creature"], controllerRelation: "you" },
            })
        );
    });

    it.each([
        [
            "whenever a creature is dealt damage",
            { scope: "any", filter: { types: ["Creature"] } },
        ],
        [
            "whenever a creature an opponent controls is dealt combat damage",
            {
                scope: "opponents",
                filter: { types: ["Creature"] },
                damage: "combat",
            },
        ],
        [
            "whenever a Dragon you control is dealt noncombat damage",
            {
                scope: "yours",
                filter: { subtypes: ["Dragon"] },
                damage: "noncombat",
            },
        ],
        [
            "whenever a permanent you control is dealt damage",
            { scope: "yours" },
        ],
    ])("%s", (span, expected) => {
        expect(matchSubjectHead(span)).toEqual({
            kind: "damage-taken",
            ...expected,
        });
    });

    it("the group verb leaves the source, its host and players to the receiver reader", () => {
        expect(
            matchSubjectHead(
                "whenever another creature you control is dealt damage"
            )
        ).toBeNull();
        expect(
            matchSubjectHead("whenever enchanted land is dealt damage")
        ).toBeNull();
    });
});

describe("dealt-damage heads — refused neighbours", () => {
    it.each([
        // A group under "another": a scope the group verb does not take.
        "whenever another creature you control is dealt damage",
        // "your opponents" without "one or more": a phrasing with no fixture.
        "whenever your opponents are dealt combat damage",
        // A threshold, an excess, a per-turn cap: arguments this head lacks.
        "whenever this creature is dealt 4 or more damage",
        "whenever this creature is dealt excess damage",
        "whenever {self} is dealt damage for the first time each turn",
        // A host that is not a creature names nothing dealt damage here.
        "whenever enchanted land is dealt damage",
    ])("%s", (span) => {
        expect(matchDealtDamageHead(span)).toBeNull();
    });

    it("'that much' behind a batched head names no one amount (CR 603.2c)", () => {
        expect(
            refused({
                ...MASTER_OF_BARBS,
                name: "Master of Barbs Variant",
                oracleText:
                    "Whenever one or more opponents are dealt noncombat damage, you gain that much life.",
            })
        ).toBe(true);
    });
});
