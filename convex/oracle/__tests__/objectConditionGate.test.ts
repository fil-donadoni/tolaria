// A second sentence with a condition on the object: "If it's a Spider, …",
// "If that creature has infect, …", "If it was a Soldier, …" (issue #14346;
// CR 608.2c, CR 608.2h).
//
// One gate (`thatCreatureGateRule`) reads the condition; the lowering says
// which object it is about. The forms whose outcome only a runtime binding or a
// counter tally knows have a GOLDEN_FIXTURES row each
// (`goldenFixtures.test.ts`); the ones the smoke planner proves are here.
//
//  1. GOLDENS — real corpus cards compiled whole, one per accepted form.
//  2. POSITIONS — the same condition behind a spell, a trigger and an
//     activated ability.
//  3. REFUSALS — two objects the words could name, an object the engine keeps
//     no last known information of, a quality outside the closed set.
//  4. BEHAVIOUR — the compiled scripts through the real interpreter, both
//     outcomes of each condition.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards/catalogue";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
} from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const EOT = { phase: "end-of-turn" };

function spell(
    name: string,
    manaCost: string,
    oracleText: string,
    typeLine = "Instant"
): OracleCard {
    return oracleCard({
        name,
        manaCost,
        typeLine,
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

function ready(card: OracleCard): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name}: ${JSON.stringify(outcome)}`);
    return outcome.definition as unknown as CardDefinition;
}

interface Golden {
    readonly form: string;
    readonly card: OracleCard;
    readonly expected: Record<string, unknown>;
}

const FULL_BORE = spell(
    "Full Bore",
    "{R}",
    "Target creature you control gets +3/+2 until end of turn. If that creature was cast for its warp cost, it also gains trample and haste until end of turn."
);
const LIGHTNING_DART = spell(
    "Lightning Dart",
    "{1}{R}",
    "Lightning Dart deals 1 damage to target creature. If that creature is white or blue, Lightning Dart deals 4 damage to it instead."
);

const GOLDENS: readonly Golden[] = [
    {
        form: "was cast for its warp cost (CR 702.185a)",
        card: FULL_BORE,
        expected: {
            name: "Full Bore",
            types: ["Instant"],
            manaCost: { R: 1 },
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
            effects: [
                {
                    op: "pump",
                    target: { target: 0 },
                    power: 3,
                    toughness: 2,
                    duration: EOT,
                },
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { target: 0 },
                        filter: { warped: true },
                    },
                    then: [
                        {
                            op: "grantAbility",
                            target: { target: 0 },
                            ability: "trample",
                            duration: EOT,
                        },
                        {
                            op: "grantAbility",
                            target: { target: 0 },
                            ability: "haste",
                            duration: EOT,
                        },
                    ],
                },
            ],
        },
    },
    {
        form: "a card type (CR 205.2)",
        card: spell(
            "Topple the Statue",
            "{2}{W}",
            "Tap target permanent. If it's an artifact, destroy it.\nDraw a card."
        ),
        expected: {
            name: "Topple the Statue",
            types: ["Instant"],
            manaCost: { X: 2, W: 1 },
            targetRequirement: {
                type: [
                    "Artifact",
                    "Battle",
                    "Creature",
                    "Enchantment",
                    "Land",
                    "Planeswalker",
                ],
                count: 1,
            },
            effects: [
                { op: "tapUntap", action: "tap", target: { target: 0 } },
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { target: 0 },
                        filter: { type: ["Artifact"] },
                    },
                    then: [{ op: "destroy", target: { target: 0 } }],
                },
                { op: "draw", player: "controller", count: 1 },
            ],
        },
    },
    {
        form: "a keyword (CR 702)",
        card: spell(
            "Burn the Impure",
            "{1}{R}",
            "Burn the Impure deals 3 damage to target creature. If that creature has infect, Burn the Impure deals 3 damage to that creature's controller."
        ),
        expected: {
            name: "Burn the Impure",
            types: ["Instant"],
            manaCost: { X: 1, R: 1 },
            targetRequirement: { type: "Creature", count: 1 },
            effects: [
                { op: "dealDamage", amount: 3, to: { target: 0 } },
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { target: 0 },
                        filter: { hasAbility: "infect" },
                    },
                    then: [
                        {
                            op: "dealDamage",
                            amount: 3,
                            to: { player: { controllerOf: { target: 0 } } },
                        },
                    ],
                },
            ],
        },
    },
    {
        form: "one of two colours, the replaced effect trailing (CR 105.2)",
        card: LIGHTNING_DART,
        expected: {
            name: "Lightning Dart",
            types: ["Instant"],
            manaCost: { X: 1, R: 1 },
            targetRequirement: { type: "Creature", count: 1 },
            effects: [
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { target: 0 },
                        filter: { color: ["W", "U"] },
                    },
                    then: [{ op: "dealDamage", amount: 4, to: { target: 0 } }],
                    else: [{ op: "dealDamage", amount: 1, to: { target: 0 } }],
                },
            ],
        },
    },
    {
        form: "an instead whose recipient is elided",
        card: spell(
            "Burning Hands",
            "{1}{R}",
            "Burning Hands deals 2 damage to target creature or planeswalker. If that permanent is green, Burning Hands deals 6 damage instead."
        ),
        expected: {
            name: "Burning Hands",
            types: ["Instant"],
            manaCost: { X: 1, R: 1 },
            targetRequirement: { type: ["Creature", "Planeswalker"], count: 1 },
            effects: [
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { target: 0 },
                        filter: { color: ["G"] },
                    },
                    then: [{ op: "dealDamage", amount: 6, to: { target: 0 } }],
                    else: [{ op: "dealDamage", amount: 2, to: { target: 0 } }],
                },
            ],
        },
    },
    {
        form: "an instead leading its clause",
        card: spell(
            "Flare of Faith",
            "{1}{W}",
            "Target creature gets +2/+2 until end of turn. If it's a Human, instead it gets +3/+3 and gains indestructible until end of turn."
        ),
        expected: {
            name: "Flare of Faith",
            types: ["Instant"],
            manaCost: { X: 1, W: 1 },
            targetRequirement: { type: "Creature", count: 1 },
            effects: [
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { target: 0 },
                        filter: { subtype: "Human" },
                    },
                    then: [
                        {
                            op: "pump",
                            target: { target: 0 },
                            power: 3,
                            toughness: 3,
                            duration: EOT,
                        },
                        {
                            op: "grantAbility",
                            target: { target: 0 },
                            ability: "indestructible",
                            duration: EOT,
                        },
                    ],
                    else: [
                        {
                            op: "pump",
                            target: { target: 0 },
                            power: 2,
                            toughness: 2,
                            duration: EOT,
                        },
                    ],
                },
            ],
        },
    },
];

describe("object condition — goldens (CR 608.2c)", () => {
    it.each(GOLDENS)("$form: $card.name", ({ card, expected }) => {
        expect(sortKeys(ready(card))).toEqual(
            sortKeys({ ...expected, oracleText: card.oracleText })
        );
    });
});

describe("object condition — one gate behind every position", () => {
    const ZOMBIE_GATE = {
        op: "if",
        predicate: {
            objectMatchesFilter: { target: 0 },
            filter: { subtype: "Zombie" },
        },
        then: [{ op: "exile", target: { target: 0 } }],
    };
    const TEXT = "ap target creature. If that creature is a Zombie, exile it.";

    it("a spell", () => {
        const effects = ready(spell("Probe", "{W}", `T${TEXT}`)).effects;
        expect(effects?.[1]).toEqual(ZOMBIE_GATE);
    });

    it("a triggered ability", () => {
        const [trigger] = ready(
            oracleCard({
                name: "Probe",
                oracleText: `When this creature enters, t${TEXT}`,
            })
        ).triggerDescriptors!;
        expect((trigger as { effects?: EffectOp[] }).effects?.[1]).toEqual(
            ZOMBIE_GATE
        );
    });

    it("an activated ability (Holy Justiciar)", () => {
        const [ability] = ready(
            oracleCard({
                name: "Holy Justiciar",
                oracleText: `{2}{W}, {T}: T${TEXT}`,
            })
        ).activatedAbilities!;
        expect(ability!.effects?.[1]).toEqual(ZOMBIE_GATE);
    });
});

describe("object condition — refusals", () => {
    const creature = (oracleText: string) =>
        oracleCard({ name: "Probe", oracleText });
    it.each<[string, OracleCard]>([
        [
            "two announced targets either word could name",
            spell(
                "Probe",
                "{W}",
                "Tap two target creatures. If that creature is a Zombie, draw a card."
            ),
        ],
        [
            "a target and the head's object, both creatures",
            creature(
                "Whenever another creature you control enters, tap target creature. If that creature is a Zombie, draw a card."
            ),
        ],
        [
            "the head's object behind a sentence that acted on the source",
            creature(
                "Whenever another creature you control enters, put a +1/+1 counter on this creature. If it's a Spider, put a +1/+1 counter on it."
            ),
        ],
        [
            // CR 608.2h — a creature gone by resolution still was a Spider, and
            // no last known information answers for an event's object.
            "the head's object gating an effect on something else",
            creature(
                "Whenever another creature you control enters, you gain 1 life. If it's a Spider, draw a card."
            ),
        ],
        [
            "the head's object behind a batch, which names no one (CR 603.2c)",
            creature(
                "Whenever one or more other creatures you control enter, you gain 1 life. If it's a Spider, put a +1/+1 counter on it."
            ),
        ],
        [
            // CR 603.4 — an intervening "if" is checked on triggering too.
            "the head's object in the first sentence",
            creature(
                "Whenever another creature you control enters, if it's a Spider, put a +1/+1 counter on it."
            ),
        ],
        [
            "a land word for a target that may be no land",
            spell(
                "Probe",
                "{W}",
                "Tap target permanent. If that land is a Mountain, draw a card."
            ),
        ],
        [
            // CR 400.7 — the slot points at no permanent any more.
            "a present-tense question about a destroyed target",
            spell(
                "Probe",
                "{B}",
                "Destroy target creature. If that creature is a Zombie, draw a card."
            ),
        ],
        [
            "a past-tense question about a target still there",
            spell(
                "Probe",
                "{W}",
                "Tap target creature. If it was a Zombie, draw a card."
            ),
        ],
        [
            "a colour as last known, which the snapshot does not keep",
            spell(
                "Probe",
                "{B}",
                "Destroy target creature. If that creature was green or white, draw a card."
            ),
        ],
        [
            // Stored as "ward {2}": the bare name would never match.
            "a parameterised keyword",
            spell(
                "Probe",
                "{W}",
                "Tap target creature. If that creature has ward, draw a card."
            ),
        ],
        [
            "a keyword the engine does not implement (Compleat Devotion)",
            spell(
                "Compleat Devotion",
                "{1}{W}",
                "Target creature you control gets +2/+2 until end of turn. If that creature has toxic, draw a card."
            ),
        ],
        [
            "a past-tense question about a card put onto the battlefield",
            spell(
                "Probe",
                "{B}",
                "Return target creature card from your graveyard to the battlefield. If it was a Zombie, draw a card."
            ),
        ],
        [
            "a number of counters, which this gate does not count",
            spell(
                "Probe",
                "{W}",
                "Tap target creature. If it has three or more +1/+1 counters on it, draw a card."
            ),
        ],
        [
            "an article that does not agree",
            spell(
                "Probe",
                "{W}",
                "Tap target permanent. If it's a artifact, draw a card."
            ),
        ],
        [
            "an instead that replaces nothing",
            spell("Probe", "{W}", "If it's a Human, draw two cards instead."),
        ],
        [
            "an instead announcing a target of its own (CR 601.2c)",
            spell(
                "Probe",
                "{W}",
                "Tap target creature. If it's a Human, untap target land instead."
            ),
        ],
        [
            "an instead behind a sentence that moved the object",
            spell(
                "Probe",
                "{W}",
                "Exile target creature. You gain 2 life. If it's a Human, you gain 4 life instead."
            ),
        ],
        [
            // Replacing the life gain alone would give a white creature -8/-5.
            "an instead behind a sentence that is not the effect it upgrades",
            spell(
                "Probe",
                "{W}",
                "Target creature gets -4/-1 until end of turn. You gain 2 life. If that creature is white, it gets -4/-4 until end of turn instead."
            ),
        ],
        [
            "an instead behind a second sentence about the same target",
            spell(
                "Probe",
                "{W}",
                "Target creature gets +2/+2 until end of turn. Untap it. If it's a Human, it gets +3/+3 until end of turn instead."
            ),
        ],
        [
            "an instead behind a sentence with two effects",
            spell(
                "Probe",
                "{W}",
                "Target creature gets +2/+2 and gains flying until end of turn. If it's a Human, it gets +3/+3 until end of turn instead."
            ),
        ],
        [
            "a past-tense question with the head's own creature in play",
            creature(
                "Whenever another creature you control dies, exile target artifact. If it was a Human, draw a card."
            ),
        ],
        [
            "a past-tense question behind an object handled since",
            spell(
                "Probe",
                "{W}",
                "Destroy target creature. Sacrifice a land. If it was a Mountain, draw a card."
            ),
        ],
        [
            "a returned card behind an object handled since",
            spell(
                "Probe",
                "{W}",
                "Return target creature card from your graveyard to the battlefield. Sacrifice a creature. If it's an Angel, draw a card."
            ),
        ],
        [
            "a cost keyword, which no permanent carries as an ability string",
            spell(
                "Probe",
                "{W}",
                "Tap target creature. If that creature has cycling, draw a card."
            ),
        ],
        [
            // A Griffin may be no creature: the target was read too narrowly.
            "a card type the announcement already settles (Griffin Canyon)",
            spell(
                "Probe",
                "{W}",
                "Untap target Griffin. If it's a creature, it gets +1/+1 until end of turn."
            ),
        ],
    ])("%s", (_why, card) => {
        expect(compileCard(card).state).toBe("unparsed");
    });
});

// ── Behaviour ──────────────────────────────────────────────────────────────

const BEAR = getCardByName("Grizzly Bears")!;

/** Resolves `card` cast by p1 on `target`, on p1's side. */
function cast(card: OracleCard, target: CardInstanceState) {
    const definition = {
        ...ready(card),
        id: "object-condition-probe",
        rarity: "common",
    } as CardDefinition;
    return withTemporaryDefinition(definition, () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: target.zone === "battlefield" ? [target] : [],
                    graveyard: target.zone === "graveyard" ? [target] : [],
                    library: ["l1", "l2", "l3"].map((id) =>
                        makeInstance(BEAR.id, { id, zone: "library" })
                    ),
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, definition.id, "p1", [
            {
                type:
                    target.zone === "graveyard"
                        ? "graveyard-card"
                        : "permanent",
                id: target.id,
                playerId: "p1",
            },
        ]);
        resolveTopOfStack(state);
        const me = getPlayer(state, "p1")!;
        return { me, permanent: me.battlefield.find((c) => c.id === "t") };
    });
}

const bear = (overrides: Partial<CardInstanceState> = {}) =>
    makeInstance(BEAR.id, { id: "t", ...overrides });
const fixture = (name: string) =>
    GOLDEN_FIXTURES.find((row) => row.card.name === name)!.card;

describe("object condition — behaviour", () => {
    it("Full Bore grants trample and haste to a warped creature only", () => {
        const warped = cast(FULL_BORE, bear({ warped: true })).permanent!;
        expect(warped.staticAbilities).toEqual(
            expect.arrayContaining(["trample", "haste"])
        );
        const plain = cast(FULL_BORE, bear()).permanent!;
        expect(plain.staticAbilities).not.toContain("trample");
    });

    it("an instead happens in place of the sentence before, never beside it", () => {
        const tough = { toughness: 9 };
        const green = cast(LIGHTNING_DART, bear(tough)).permanent!;
        expect(green.damageMarked).toBe(1);
        const blue = cast(
            LIGHTNING_DART,
            bear({ ...tough, colorOverride: ["U"] })
        ).permanent!;
        expect(blue.damageMarked).toBe(4);
    });

    it("a counter condition reads the target's own counters (Bring Low)", () => {
        const card = fixture("Bring Low");
        const tough = { toughness: 9 };
        expect(cast(card, bear(tough)).permanent!.damageMarked).toBe(3);
        expect(
            cast(card, bear({ ...tough, counters: { "+1/+1": 1 } })).permanent!
                .damageMarked
        ).toBe(5);
    });

    it("a past-tense condition reads the target as it last existed (Death's Caress)", () => {
        const card = fixture("Death's Caress");
        // A type an effect gave it: the graveyard card is no Human.
        expect(cast(card, bear({ subtypes: ["Human"] })).me.life).toBe(22);
        expect(cast(card, bear()).me.life).toBe(20);
    });

    it("a returned card is asked about as the permanent it became (Defy Death)", () => {
        const card = fixture("Defy Death");
        const angel = getCardByName("Serra Angel")!;
        const back = cast(
            card,
            makeInstance(angel.id, { id: "t", zone: "graveyard" })
        ).permanent!;
        expect(back.counters).toEqual({ "+1/+1": 2 });
        const other = cast(card, bear({ zone: "graveyard" })).permanent!;
        expect(other.counters ?? {}).toEqual({});
    });

    it("Aunt May grows a Spider that enters, and no other creature", () => {
        const definition = {
            ...ready(fixture("Aunt May")),
            id: "aunt-may-probe",
            rarity: "common",
        } as CardDefinition;
        withTemporaryDefinition(definition, () => {
            for (const [name, grown] of [
                ["Giant Spider", 1],
                ["Grizzly Bears", 0],
            ] as const) {
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                makeInstance(definition.id, { id: "may" }),
                            ],
                        }),
                        makePlayer("p2"),
                    ],
                });
                const entering = getCardByName(name)!;
                pushSpell(state, entering.id, "p1");
                resolveTopOfStack(state);
                resolveTopOfStack(state);
                const me = getPlayer(state, "p1")!;
                expect(me.life).toBe(21);
                const creature = me.battlefield.find((c) => c.id !== "may")!;
                expect(creature.counters?.["+1/+1"] ?? 0).toBe(grown);
                expect(
                    me.battlefield.find((c) => c.id === "may")!.counters ?? {}
                ).toEqual({});
            }
        });
    });
});
