// The reflexive triggered ability (CR 603.12) in the forms Oracle prints beyond
// "you may <effect>. When you do" (`reflexiveTrigger.test.ts`): behind a hand
// cost or an instruction, and spelled "When you discard a card this way". One reader and one lowering serve every slot, so the same
// sentences are read here in four of them.

import { describe, expect, it } from "vitest";
import type { EffectOp } from "../../cards/types";
import { validateAbilityEffectScript } from "../../gre/effects/validate";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function compiled(oracleText: string, typeLine = "Creature — Bear") {
    const outcome = compileCard(
        oracleCard({ name: "Test Card", typeLine, oracleText })
    );
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}

function refused(oracleText: string): boolean {
    return (
        compileCard(oracleCard({ name: "Test Card", oracleText })).state ===
        "unparsed"
    );
}

const enters = (rest: string): readonly EffectOp[] =>
    compiled(`When this creature enters, ${rest}`).triggerDescriptors![0]!
        .effects;

/** The one reflexive ability a script creates, wherever it is nested. */
function reflexiveOf(
    script: unknown
): Extract<EffectOp, { op: "reflexiveTrigger" }> {
    const found: unknown[] = [];
    JSON.stringify(script, (_key, value: unknown) => {
        if ((value as { op?: string } | null)?.op === "reflexiveTrigger")
            found.push(value);
        return value;
    });
    expect(found).toHaveLength(1);
    return found[0] as Extract<EffectOp, { op: "reflexiveTrigger" }>;
}

const DISCARDED_MANA_VALUE = (ref: string) => ({
    sum: {
        of: { ref },
        read: "manaValue",
        zone: "discarded",
        player: "controller",
    },
});

describe('"When you discard a card this way" (CR 603.12, CR 701.9a)', () => {
    const LOOT =
        "Draw a card, then discard a card. When you discard a nonland card this way, tap target creature.";
    const EXPECTED = [
        { op: "draw", player: "controller", count: 1 },
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zone: "hand",
            count: 1,
            prompt: "Discard a card.",
            bind: "$discard1",
        },
        { op: "discard", player: "controller", cards: { ref: "$discard1" } },
        {
            op: "if",
            predicate: {
                picksMatchFilter: { ref: "$discard1" },
                player: "controller",
                filter: { excludeType: "Land" },
                zone: "discarded",
            },
            then: [
                {
                    op: "reflexiveTrigger",
                    oracleText:
                        "When you discard a nonland card this way, tap target creature.",
                    targetRequirement: { type: "Creature", count: 1 },
                    effects: [
                        {
                            op: "tapUntap",
                            action: "tap",
                            target: { target: 0 },
                        },
                    ],
                },
            ],
        },
    ];

    it("is read the same in a triggered, an activated, a spell and a chapter slot", () => {
        expect(enters(LOOT.replace("Draw", "draw"))).toEqual(EXPECTED);
        expect(
            compiled(`{T}: ${LOOT}`).activatedAbilities![0]!.effects
        ).toEqual(EXPECTED);
        expect(compiled(LOOT, "Sorcery").effects).toEqual(EXPECTED);
        expect(
            compiled(`I — ${LOOT}`, "Enchantment — Saga").chapterAbilities![0]!
                .effects
        ).toEqual(EXPECTED);
    });

    it("asks nothing of the card when no class is printed", () => {
        expect(
            enters(
                "draw a card, then discard a card. When you discard a card this way, tap target creature."
            )[3]
        ).toMatchObject({ predicate: { picksNonEmpty: { ref: "$discard1" } } });
    });

    it("captures the card's mana value as the ability is created (CR 608.2h)", () => {
        const reflexive = reflexiveOf(
            compiled(
                "Discard a card, then draw a card. When you discard a nonland card this way, Test Card deals damage equal to that card's mana value to target creature.",
                "Sorcery"
            )
        );
        const [name] = Object.keys(reflexive.capture ?? {});
        expect(reflexive.capture).toEqual({
            [name!]: { value: DISCARDED_MANA_VALUE("$discard1") },
        });
        expect(reflexive.effects).toEqual([
            { op: "dealDamage", amount: { ref: name }, to: { target: 0 } },
        ]);
    });

    it("mills by the card's mana value", () => {
        const reflexive = reflexiveOf(
            enters(
                "draw a card, then discard a card. When you discard a card this way, target player mills cards equal to its mana value."
            )
        );
        const [name] = Object.keys(reflexive.capture ?? {});
        expect(reflexive.effects).toEqual([
            { op: "mill", player: { target: 0 }, count: { ref: name } },
        ]);
    });

    it("an optional discard is a pick that may take none, so the card has a name", () => {
        const effects = compiled(
            "Draw a card, then you may discard a card. When you discard a nonland card this way, Test Card deals 3 damage to target creature.",
            "Sorcery"
        ).effects!;
        expect(effects.map((op) => op.op)).toEqual([
            "draw",
            "choice",
            "discard",
            "if",
        ]);
        expect(effects[1]).toMatchObject({ count: { min: 0, max: 1 } });
    });

    it("behind an unless-payment: the discard triggers it, no discard sacrifices, and the target is capped by the card's mana value (CR 118.12a, CR 202.3)", () => {
        const effects = compiled(
            "At the beginning of your upkeep, sacrifice this creature unless you discard a card. When you discard a card this way, destroy target nonland permanent an opponent controls with mana value less than or equal to the mana value of the discarded card."
        ).triggerDescriptors![0]!.effects;
        const [pick, discard, gate] = effects as [
            Extract<EffectOp, { op: "choice" }>,
            EffectOp,
            Extract<EffectOp, { op: "if" }>,
        ];
        expect(effects).toHaveLength(3);
        expect(pick).toMatchObject({
            op: "choice",
            zone: "hand",
            count: { min: 0, max: 1 },
        });
        expect(discard).toMatchObject({ cards: { ref: pick.bind } });
        expect(gate.predicate).toEqual({ picksNonEmpty: { ref: pick.bind } });
        expect(gate.else).toEqual([
            { op: "sacrifice", target: { ref: "$source" } },
        ]);
        expect(reflexiveOf(gate)).toMatchObject({
            targetManaValueAtMost: DISCARDED_MANA_VALUE(pick.bind),
            targetRequirement: {
                count: 1,
                controller: "opponent",
                excludeTypes: ["Land"],
            },
            effects: [{ op: "destroy", target: { target: 0 } }],
        });
        expect(
            validateAbilityEffectScript(
                { id: "masticore-upkeep", effects: [...effects] },
                "Test Card"
            )
        ).toEqual([]);
    });

    it.each([
        ["no discard before it", "draw a card."],
        [
            "a discard of several cards",
            "draw two cards, then discard two cards.",
        ],
        ["another player's discard", "each opponent discards a card."],
    ])("refuses %s", (_name, before) => {
        expect(
            refused(
                `When this creature enters, ${before} When you discard a card this way, tap target creature.`
            )
        ).toBe(true);
    });

    it("refuses the plural spelling, whose body counts the cards", () => {
        expect(
            refused(
                "When this creature enters, draw two cards, then discard two cards. When you discard one or more nonland cards this way, tap target creature."
            )
        ).toBe(true);
    });

    it('refuses "that card\'s mana value" behind a "When you do" that discarded nothing', () => {
        expect(
            refused(
                "When this creature enters, you may pay {2}. When you do, this creature deals damage equal to that card's mana value to any target."
            )
        ).toBe(true);
    });
});

describe('"When you do" behind a hand cost (CR 118.12, CR 701.9a)', () => {
    const paidFor = (cost: string) =>
        enters(
            `you may ${cost}. When you do, this creature deals 2 damage to any target.`
        );

    it.each([
        ["discard a card", { count: 1, filter: {} }],
        ["discard two cards", { count: 2, filter: {} }],
        ["discard a creature card", { count: 1, filter: { type: "Creature" } }],
        [
            "discard a nonland card",
            { count: 1, filter: { excludeType: "Land" } },
        ],
    ])("%s", (cost, requirement) => {
        const effects = paidFor(cost);
        expect(effects[0]).toMatchObject({
            op: "mayPay",
            cost: { hand: { action: "discard", requirements: [requirement] } },
        });
        expect(effects[1]).toMatchObject({
            op: "if",
            predicate: { binding: (effects[0] as { bind: string }).bind },
            then: [{ op: "reflexiveTrigger" }],
        });
    });

    it("is read at a chapter, and in a spell behind another instruction", () => {
        const chapter = compiled(
            "III — You may discard a card. When you do, return target creature or land card from your graveyard to your hand.",
            "Enchantment — Saga"
        ).chapterAbilities![0]!.effects!;
        expect(chapter.map((op) => op.op)).toEqual(["mayPay", "if"]);
        const spell = compiled(
            "Draw two cards. Then you may discard a nonland card. When you do, Test Card deals 4 damage to target creature.",
            "Instant"
        ).effects!;
        expect(spell.map((op) => op.op)).toEqual(["draw", "mayPay", "if"]);
    });

    it("refuses a class of card that is not a card type", () => {
        expect(
            refused(
                "When this creature enters, you may discard a Goblin card. When you do, tap target creature."
            )
        ).toBe(true);
    });
});

describe('"When you do" behind an instruction (CR 603.12)', () => {
    it("tokens the controller creates", () => {
        const effects = compiled(
            "Create two 1/1 blue Faerie creature tokens with flying. When you do, tap target creature an opponent controls.",
            "Instant"
        ).effects!;
        expect(effects.map((op) => op.op)).toEqual([
            "createToken",
            "reflexiveTrigger",
        ]);
        expect(effects[1]).toMatchObject({
            targetRequirement: { type: "Creature", controller: "opponent" },
        });
    });

    it("the exile of the one target, which announces its own (CR 603.3d)", () => {
        const [ability] = compiled(
            "{1}: Exile target creature card from a graveyard. When you do, put a +1/+1 counter on target creature you control."
        ).activatedAbilities!;
        expect(ability!.targetRequirement).toMatchObject({ zone: "graveyard" });
        expect(reflexiveOf(ability).targetRequirement).toMatchObject({
            type: "Creature",
            controller: "you",
        });
    });

    it("a permanent returned to hand, if one was (CR 118.3)", () => {
        const [, offer] = enters(
            "you may return a land you control to its owner's hand. When you do, this creature deals 2 damage to each opponent."
        ) as [EffectOp, Extract<EffectOp, { op: "if" }>];
        expect(offer.then[offer.then.length - 1]).toMatchObject({
            op: "if",
            predicate: { picksNonEmpty: { ref: expect.any(String) } },
            then: [{ op: "reflexiveTrigger" }],
        });
    });

    it("a move that may take no target triggers it only if something moved", () => {
        const [move, gate] = enters(
            "exile up to one target card from a graveyard. When you do, tap target creature."
        ) as [EffectOp & { bind?: string }, EffectOp];
        expect(gate).toMatchObject({
            op: "if",
            predicate: { boundMatchesFilter: { ref: move.bind }, filter: {} },
            then: [{ op: "reflexiveTrigger" }],
        });
    });

    it.each([
        ["an effect that leaves no trace", "gain 2 life"],
        [
            "an earlier move that is not the last instruction",
            "exile target creature and draw a card",
        ],
    ])("refuses %s", (_name, action) => {
        expect(
            refused(
                `When this creature enters, ${action}. When you do, tap target creature.`
            )
        ).toBe(true);
    });
});

describe("what a reflexive body captures (CR 608.2h)", () => {
    it.each(["that creature's", "the sacrificed creature's"])(
        "%s power is the sacrificed creature's snapshot",
        (whose) => {
            const reflexive = reflexiveOf(
                enters(
                    `you may sacrifice another creature. When you do, this creature deals damage equal to ${whose} power to any target.`
                )
            );
            const [name] = Object.keys(reflexive.capture ?? {});
            expect(reflexive.capture).toEqual({ [name!]: { ref: name } });
            expect(reflexive.effects).toEqual([
                {
                    op: "dealDamage",
                    amount: { ref: `${name}.power` },
                    to: { target: 0 },
                },
            ]);
        }
    );

    // Paying {0} is paying (CR 118.5), and the Op's one answer cannot tell it
    // from declining, which triggers nothing.
    it("refuses a payment of {X}", () => {
        expect(
            refused(
                "When this creature enters, you may pay {X}. When you do, this creature deals X damage to any target."
            )
        ).toBe(true);
    });
});

describe("what a reflexive ability must not read (CR 603.12, CR 608.2h)", () => {
    const etb = (rest: string) => `When this creature enters, ${rest}`;

    it.each([
        [
            "another player's sacrifice",
            etb(
                "target opponent sacrifices a creature. When you do, draw a card."
            ),
        ],
        [
            "each opponent's sacrifice",
            etb(
                "each opponent sacrifices a creature. When you do, draw a card."
            ),
        ],
        [
            "another player's exile",
            etb(
                "target player exiles a card from their graveyard. When you do, draw a card."
            ),
        ],
        [
            '"it" behind a token',
            etb(
                "create a 1/1 white Soldier creature token. When you do, put a +1/+1 counter on it."
            ),
        ],
        [
            '"it" behind a returned creature',
            etb(
                "return another target creature you control to its owner's hand. When you do, put a +1/+1 counter on it."
            ),
        ],
        [
            '"it" behind a sacrifice',
            etb(
                "sacrifice a creature. When you do, return it to its owner's hand."
            ),
        ],
        [
            "the creature the activation cost sacrificed",
            "{1}, Sacrifice a creature: You may discard a card. When you do, this creature deals damage equal to the sacrificed creature's power to any target.",
        ],
        [
            "the X of the activation cost",
            "{X}, {T}: You may discard a card. When you do, this creature deals X damage to any target.",
        ],
        [
            "a target the resolving ability announced",
            etb(
                "tap target creature. You may discard a card. When you do, destroy that creature."
            ),
        ],
        [
            "another player's unless-discard",
            etb(
                "target opponent loses 3 life unless they discard a card. When you discard a card this way, you gain 3 life."
            ),
        ],
        [
            "a second discard behind a condition",
            etb(
                "discard a card. If you control an artifact, discard a card. When you discard a card this way, you gain 3 life."
            ),
        ],
    ])("refuses %s", (_name, text) => {
        expect(refused(text)).toBe(true);
    });

    it("the source by name behind a token, and by pronoun behind a payment", () => {
        for (const text of [
            "create a 1/1 white Soldier creature token. When you do, put a +1/+1 counter on this creature.",
            "you may pay {1}. When you do, put a +1/+1 counter on it.",
        ])
            expect(reflexiveOf(enters(text)).effects).toMatchObject([
                { op: "counters", target: { ref: "$source" } },
            ]);
    });
});
