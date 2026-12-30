// Bot-play sweep (issue #4821) — a card that targets a SPELL is posed against
// a stacked object its requirement can name (CR 115.1, CR 601.2c). Before, the
// opponent's one plain creature spell was the only stack, so every narrowed
// counterspell read `position-unmodelled`: the engine refused a human the cast
// too. Each verdict goes through the real `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import { getCardColors } from "../../../cards/colors";
import { manaValue } from "../../constants";
import { checkStateBasedActions } from "../../sba";
import { resolveTopOfStack } from "../../state";
import { buildBotReachState, playBotReach } from "../botReach";
import { stackPose } from "../botReachStack";

describe("stackPose", () => {
    it("stacks a noncreature spell for 'target noncreature spell' (CR 601.2c)", () => {
        const pose = stackPose(getCardByName("Spell Pierce")!, "Island");
        expect(pose?.stack).toEqual([
            { kind: "spell", name: "Glorious Anthem", controller: "opp" },
        ]);
    });

    it("stacks an artifact or enchantment spell for 'artifact or enchantment spell'", () => {
        const pose = stackPose(getCardByName("Annul")!, "Island");
        expect(pose?.stack[0]).toMatchObject({
            kind: "spell",
            name: "Glorious Anthem",
        });
    });

    it("stacks an ability, with its source on the opponent's battlefield (CR 113.1c)", () => {
        const pose = stackPose(getCardByName("Stifle")!, "Island");
        expect(pose?.stack[0]).toMatchObject({
            kind: "ability",
            controller: "opp",
            targets: [{ kind: "permanent", name: "Grizzly Bears", seat: "me" }],
        });
        expect(pose?.cards).toEqual([
            { name: "Visara the Dreadful", owner: "opp", zone: "battlefield" },
        ]);
    });

    it("stacks a spell aimed at the holder's land for 'targets a land you control'", () => {
        const pose = stackPose(getCardByName("Teferi's Response")!, "Island");
        expect(pose?.stack[0]).toMatchObject({
            kind: "spell",
            controller: "opp",
            targets: [{ kind: "permanent", name: "Island", seat: "me" }],
        });
    });

    it("keeps the plain creature spell for an unfiltered counterspell", () => {
        const pose = stackPose(getCardByName("Counterspell")!, "Island");
        expect(pose?.stack).toEqual([
            { kind: "spell", name: "Grizzly Bears", controller: "opp" },
        ]);
    });

    // Three damage to a player at 20 life is a spell the counter is rightly
    // held against, and so is a sweep on a board where the opponent has more
    // creatures: a counter narrowed to a card type or a mana value is posed
    // against a spell that removes the holder's creature (issue #15337).
    it.each([
        ["Miscast", "Flame Slash"],
        ["Warping Wail", "Flame Slash"],
        ["Mental Misstep", "Flame Slash"],
        ["Dispel", "Swords to Plowshares"],
        ["Flash Counter", "Swords to Plowshares"],
    ])(
        "stacks removal aimed at the holder's creature for %s",
        (name, spell) => {
            const pose = stackPose(getCardByName(name)!, "Island");
            expect(pose?.stack).toEqual([
                {
                    kind: "spell",
                    name: spell,
                    controller: "opp",
                    targets: [
                        {
                            kind: "permanent",
                            name: "Grizzly Bears",
                            seat: "me",
                        },
                    ],
                },
            ]);
        }
    );

    // The position gives the holder's untapped creatures +0/+2, so the posed
    // removal must outsize the printed toughness: resolved, the creature is
    // gone. Otherwise the counter answers a spell that does nothing.
    it.each(["Mental Misstep", "Dispel", "Warping Wail", "Confound"])(
        "the spell posed for %s removes the holder's creature when it resolves",
        (name) => {
            const { state, holderId } = buildBotReachState(
                getCardByName(name)!,
                0
            );
            const targetId = state.stack[0]!.targets![0]!.id;
            const holds = () =>
                state.players
                    .find((p) => p.id === holderId)!
                    .battlefield.some((c) => c.id === targetId);
            expect(holds()).toBe(true);
            resolveTopOfStack(state);
            checkStateBasedActions(state);
            expect(holds()).toBe(false);
        }
    );

    // CR 111.2 — "Its controller creates a 2/2 blue Bird creature token with
    // flying": against the plain 2/2 creature spell the counter trades it for
    // a 2/2 flier, a play a player declines, so the position stacks a threat
    // worth more than the compensation (issue #11109).
    it("stacks a threat for a counter that gives the countered spell's controller a token", () => {
        const pose = stackPose(getCardByName("Strix Serenade")!, "Island");
        expect(pose?.stack).toEqual([
            { kind: "spell", name: "Craw Wurm", controller: "opp" },
        ]);
    });

    // CR 603.6a, CR 603.3d — a flash creature's ETB trigger names its target
    // on the stack, so the stack is shaped by the TRIGGER's requirement.
    it("stacks an ability for a flash creature whose ETB counters one", () => {
        const pose = stackPose(
            getCardByName("Tishana's Tidebinder")!,
            "Island"
        );
        expect(pose?.stack[0]).toMatchObject({
            kind: "ability",
            controller: "opp",
        });
    });

    // CR 109.5, CR 707.10 — "target instant or sorcery spell you control".
    it("stacks the holder's own instant for a flash creature that copies it", () => {
        const pose = stackPose(
            getCardByName("Lutri, the Spellchaser")!,
            "Island"
        );
        expect(pose?.stack).toEqual([
            {
                kind: "spell",
                name: "Lightning Bolt",
                controller: "me",
                targets: [{ kind: "player", seat: "opp" }],
            },
        ]);
    });

    // CR 202.3 — "target spell with mana value 1 or less" / "mana value 2".
    it.each([
        ["Minor Misstep", 0, 1],
        ["Spell Snare", 2, 2],
    ])(
        "stacks a spell whose mana value %s can name (CR 202.3)",
        (name, min, max) => {
            const pose = stackPose(getCardByName(name)!, "Island");
            const mv = manaValue(getCardByName(pose!.stack[0]!.name)!.manaCost);
            expect(mv).toBeGreaterThanOrEqual(min);
            expect(mv).toBeLessThanOrEqual(max);
        }
    );

    // CR 202.2 — "target white or black spell" / "target blue spell".
    it.each([
        ["Precise Redaction", ["W", "B"]],
        ["Gainsay", ["U"]],
    ])("stacks a spell of a colour %s can name (CR 202.2)", (name, wanted) => {
        const pose = stackPose(getCardByName(name)!, "Island");
        const colors = getCardColors(
            getCardByName(pose!.stack[0]!.name)!
        ) as string[];
        expect(colors.some((c) => wanted.includes(c))).toBe(true);
    });

    // CR 105.2c — "triggered ability or colorless spell": the colourless
    // filter narrows the spell half, so the stacked spell has no colour.
    it("stacks a colourless spell for 'colorless spell' (CR 105.2c)", () => {
        const pose = stackPose(getCardByName("Consign to Memory")!, "Island");
        expect(pose?.stack[0]).toMatchObject({
            kind: "spell",
            controller: "opp",
        });
        expect(getCardColors(getCardByName(pose!.stack[0]!.name)!)).toEqual([]);
    });

    // CR 115.7 — "target spell with a single target": the stacked spell
    // announces exactly one target.
    it("stacks a spell with one target for 'spell with a single target' (CR 115.7)", () => {
        const pose = stackPose(getCardByName("Misdirection")!, "Island");
        // Aimed at the holder, which also meets "if that target is you".
        expect(pose?.stack[0]?.targets).toEqual([
            { kind: "player", seat: "me" },
        ]);
    });

    // CR 202.3e — the holder announces X, so a bound of X narrows nothing.
    it("keeps the plain creature spell for 'mana value X'", () => {
        const pose = stackPose(getCardByName("Spell Blast")!, "Island");
        expect(pose?.stack[0]).toMatchObject({ name: "Grizzly Bears" });
    });

    it("poses nothing for a card with no spell target", () => {
        expect(stackPose(getCardByName("Lightning Bolt")!, "Mountain")).toBe(
            undefined
        );
    });
});

describe("playBotReach on narrowed counterspells", () => {
    it.each([
        "Annul",
        "Force of Negation",
        "Spell Pierce",
        "Minor Misstep",
        "Precise Redaction",
        "Gainsay",
        "Miscast",
        "Dispel",
        "Flash Counter",
        "Mental Misstep",
        "Warping Wail",
        "Spider-Sense",
        "Consign to Memory",
        "Misdirection",
    ])("%s is posed and played", (name) => {
        expect(playBotReach(getCardByName(name)!)).toEqual({
            outcome: "played",
        });
    });

    // CR 113.1c — an ability on the stack is an object a counter can target.
    // The posed one destroys the holder's creature, so a player counters it.
    // Against a 1-damage ping every seat held the counter.
    it.each(["Bind", "Squelch", "Stifle"])(
        "%s counters an ability that destroys the holder's creature",
        (name) => {
            expect(playBotReach(getCardByName(name)!)).toEqual({
                outcome: "played",
            });
        }
    );

    it.each(["Bind", "Confound", "Fork", "Stifle"])(
        "%s is posed — never a harness refusal",
        (name) => {
            const verdict = playBotReach(getCardByName(name)!);
            expect(verdict.cause).not.toBe("position-unmodelled");
        }
    );

    it("Teferi's Response is posed — the Bot weighs it, never a harness refusal", () => {
        const verdict = playBotReach(getCardByName("Teferi's Response")!);
        expect(verdict.cause).not.toBe("position-unmodelled");
    });
});

describe("playBotReach on flash creatures whose ETB targets the stack", () => {
    it.each(["Tishana's Tidebinder", "Lutri, the Spellchaser"])(
        "%s is posed and played",
        (name) => {
            expect(playBotReach(getCardByName(name)!)).toEqual({
                outcome: "played",
            });
        }
    );
});

/** A flash Faerie whose ETB counters a spell bounded by the Faeries its
 *  controller controls (CR 109.5): the bound is read off the board as the
 *  trigger's target is chosen, so the stack holds a spell the Faerie alone
 *  can name. */
const COUNTED_BOUND_FAERIE: CardDefinition = {
    id: "test-15326-counted-bound-faerie",
    name: "Counted Bound Faerie",
    rarity: "common",
    manaCost: { X: 1, U: 1 },
    types: ["Creature"],
    subtypes: ["Faerie", "Wizard"],
    power: 1,
    toughness: 1,
    staticAbilities: ["flash", "flying"],
    triggerDescriptors: [
        {
            id: "counted-bound-faerie-trigger",
            oracleText:
                "When this creature enters, counter target spell with mana value X or less, where X is the number of Faeries you control.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: "spell",
                count: 1,
                mvFilter: {
                    max: { controlledCount: { subtypes: ["Faerie"] } },
                },
            },
            effects: [{ op: "counter", target: { target: 0 } }],
        },
    ],
};

describe("a spell bound counted from the board (issue #15326)", () => {
    it("stacks a spell of mana value 0, within any count", () => {
        const pose = stackPose(COUNTED_BOUND_FAERIE, "Island");
        const mv = manaValue(getCardByName(pose!.stack[0]!.name)!.manaCost);
        expect(mv).toBe(0);
    });

    it("is posed and played", () => {
        withTemporaryDefinition(COUNTED_BOUND_FAERIE, () => {
            expect(playBotReach(COUNTED_BOUND_FAERIE)).toEqual({
                outcome: "played",
            });
        });
    });
});
