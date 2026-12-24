// Pawprint modal spells (CR 700.2i / 107.18): "Choose up to five {P} worth of
// modes. You may choose the same mode more than once." — a {P} BUDGET over
// modes printed with one to three pawprints, lowered onto
// `ModeSelection.pawprintBudget` and `ModeOption.pawprints`.
//
//  1. GOLDEN — Season of the Burrow compiled whole, which also exhibits the two
//     mode bodies this cluster reads: "Its controller draws a card" (CR 109.4 +
//     CR 608.2h) and the graveyard return "with an indestructible counter on
//     it" (CR 122.6 + CR 122.1b).
//  2. REFUSALS — the printed neighbours the rules must not read.
//  3. MODE BODIES (issue #11074) — the Season mode bodies past issue #10356's
//     cap: Season of Weaving compiled whole (its `GOLDEN_FIXTURES` row) with
//     the untargeted "Choose <a permanent> you control. Create a token that's
//     a copy of it." pair (CR 608.2d + CR 707.2) and the distributive sweep
//     "Return each <permanent> to its owner's hand" (CR 400.3, also Denizen of
//     the Deep); Season of the Bold's "Until the end of your next turn, you may
//     play them" (CR 601.2 + CR 305.1) and its cast watch "Until the end of
//     your next turn, whenever you cast a spell, …" (CR 603.7b, issue #14320),
//     the card compiled whole. The copy pair is also RESOLVED through the
//     interpreter: the pick offers only the controller's own matching
//     permanents, and the token is a copy of the picked one.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { applyPendingChoiceSubmit } from "../../gre/pendingChoiceSubmit";
import { getPlayer, resolveTopOfStack } from "../../gre/state";
import type { GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { roundTripCard } from "../gold";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { seasonOfLoss } from "../../cards/sets/blb/black.cards";
import { oracleCard } from "./oracle.fixture";

const SEASON_OF_THE_BURROW_TEXT =
    "Choose up to five {P} worth of modes. You may choose the same mode more than once.\n{P} — Create a 1/1 white Rabbit creature token.\n{P}{P} — Exile target nonland permanent. Its controller draws a card.\n{P}{P}{P} — Return target permanent card with mana value 3 or less from your graveyard to the battlefield with an indestructible counter on it.";

const PAWPRINT_HEAD =
    "Choose up to five {P} worth of modes. You may choose the same mode more than once.";

function sorcery(name: string, oracleText: string) {
    return oracleCard({
        name,
        manaCost: "{3}{W}{W}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

describe("pawprint modal spells (CR 700.2i) — golden", () => {
    it("Season of the Burrow: a five-{P} budget over 1/2/3-{P} modes", () => {
        const outcome = compileCard(
            sorcery("Season of the Burrow", SEASON_OF_THE_BURROW_TEXT)
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Season of the Burrow",
                types: ["Sorcery"],
                manaCost: {
                    X: 3,
                    W: 2,
                },
                oracleText: SEASON_OF_THE_BURROW_TEXT,
                modes: [
                    {
                        id: "season-of-the-burrow-mode-1",
                        label: "Create a 1/1 white Rabbit creature token",
                        oracleText: "Create a 1/1 white Rabbit creature token.",
                        effects: [
                            {
                                op: "createToken",
                                token: {
                                    name: "Rabbit",
                                    types: ["Creature"],
                                    subtypes: ["Rabbit"],
                                    power: 1,
                                    toughness: 1,
                                    colors: ["W"],
                                },
                                controller: "controller",
                            },
                        ],
                        pawprints: 1,
                    },
                    {
                        id: "season-of-the-burrow-mode-2",
                        label: "Exile target nonland permanent. Its controller draws a card",
                        oracleText:
                            "Exile target nonland permanent. Its controller draws a card.",
                        effects: [
                            {
                                op: "exile",
                                target: {
                                    target: 0,
                                },
                                bind: "$that1",
                            },
                            {
                                op: "draw",
                                player: {
                                    ref: "$that1.controller",
                                },
                                count: 1,
                            },
                        ],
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
                            excludeTypes: ["Land"],
                        },
                        pawprints: 2,
                    },
                    {
                        id: "season-of-the-burrow-mode-3",
                        label: "Return target permanent card with mana value 3 or less from your graveyard to the battlefield with an indestructible counter on it",
                        oracleText:
                            "Return target permanent card with mana value 3 or less from your graveyard to the battlefield with an indestructible counter on it.",
                        effects: [
                            {
                                op: "moveZone",
                                target: {
                                    target: 0,
                                },
                                to: "battlefield",
                                entersWithCounters: {
                                    indestructible: 1,
                                },
                            },
                        ],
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
                            mvFilter: {
                                max: 3,
                            },
                            zone: "graveyard",
                            controller: "you",
                        },
                        pawprints: 3,
                    },
                ],
                modeSelection: {
                    min: 1,
                    max: 5,
                    repeats: true,
                    pawprintBudget: 5,
                },
            })
        );
    });
});

describe("pawprint modal spells (CR 700.2i) — refusals", () => {
    const refused = (text: string) => compileCard(sorcery("Probe", text)).state;

    it("a pawprint head over bullet modes is not read", () => {
        expect(
            refused(
                `${PAWPRINT_HEAD}\n• Draw a card.\n• Create a 1/1 white Rabbit creature token.`
            )
        ).toBe("unparsed");
    });
    it("a bullet head over pawprint modes is not read", () => {
        expect(
            refused(
                "Choose one —\n{P} — Draw a card.\n{P}{P} — Create a 1/1 white Rabbit creature token."
            )
        ).toBe("unparsed");
    });
    it("a budget head without the repeat sentence is not read", () => {
        expect(
            refused(
                "Choose up to five {P} worth of modes.\n{P} — Draw a card.\n{P}{P} — Create a 1/1 white Rabbit creature token."
            )
        ).toBe("unparsed");
    });
    it('"Its controller draws a card" with no acted-on target is not read', () => {
        expect(refused("Its controller draws a card.")).toBe("unparsed");
    });
    it("an entry counter on a return from any graveyard is not read", () => {
        expect(
            refused(
                "Return target creature card from a graveyard to the battlefield with an indestructible counter on it."
            )
        ).toBe("unparsed");
    });
    it("an entry counter on a bounce is not read", () => {
        expect(
            refused(
                "Return target creature to its owner's hand with an indestructible counter on it."
            )
        ).toBe("unparsed");
    });
    it("a +1/+1 entry counter on a reanimation stays refused", () => {
        expect(
            refused(
                "Return target creature card from your graveyard to the battlefield with a +1/+1 counter on it."
            )
        ).toBe("unparsed");
    });
});

const SEASON_OF_WEAVING = GOLDEN_FIXTURES.find(
    (fixture) => fixture.card.name === "Season of Weaving"
)!;

describe("pawprint mode bodies (issue #11074) — goldens", () => {
    it("Season of Weaving compiles whole and reaches ready", () => {
        const outcome = compileCard(SEASON_OF_WEAVING.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(SEASON_OF_WEAVING.expected)
        );
    });

    it('"Choose an artifact or creature you control. Create a token that\'s a copy of it." picks one own permanent, then copies it', () => {
        const outcome = compileCard(SEASON_OF_WEAVING.card);
        if (outcome.state === "unparsed") throw new Error("unparsed");
        const mode = outcome.definition.modes![1]!;
        expect(mode.effects).toEqual([
            {
                op: "choice",
                kind: "choose-permanents",
                player: "controller",
                zone: "battlefield",
                filter: { type: ["Artifact", "Creature"] },
                count: 1,
                prompt: "Choose an artifact or creature you control.",
                bind: "$chosen1",
            },
            {
                op: "forEach",
                select: { set: "bound", ref: "$chosen1" },
                effects: [
                    {
                        op: "createTokenCopy",
                        source: { ref: "$each" },
                        controller: "controller",
                    },
                ],
            },
        ]);
        expect(mode.targetRequirement).toBeUndefined();
    });

    it('Denizen of the Deep: "return each other creature you control to its owner\'s hand" is the distributive sweep', () => {
        const text =
            "When this creature enters, return each other creature you control to its owner's hand.";
        const outcome = compileCard(
            oracleCard({
                oracleId: "fc1bb5b9-5e36-4154-b683-e62f4f66f2b6",
                name: "Denizen of the Deep",
                manaCost: "{6}{U}{U}",
                typeLine: "Creature — Serpent",
                oracleText: text,
                power: "11",
                toughness: "11",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Denizen of the Deep",
                types: ["Creature"],
                subtypes: ["Serpent"],
                manaCost: { X: 6, U: 2 },
                power: 11,
                toughness: 11,
                oracleText: text,
                triggerDescriptors: [
                    {
                        id: "denizen-of-the-deep-trigger",
                        oracleText: text,
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "forEach",
                                select: {
                                    set: "permanents",
                                    zone: "battlefield",
                                    controller: "controller",
                                    filter: { type: "Creature" },
                                    excludeSource: true,
                                },
                                effects: [
                                    {
                                        op: "moveZone",
                                        target: { ref: "$each" },
                                        to: "hand",
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it('Season of the Bold compiles whole: "… you may play them" and the cast watch', () => {
        const watch =
            "Until the end of your next turn, whenever you cast a spell, Season of the Bold deals 2 damage to up to one target creature.";
        const exile =
            "Exile the top two cards of your library. Until the end of your next turn, you may play them.";
        const text = `${PAWPRINT_HEAD}\n{P} — Create a tapped Treasure token.\n{P}{P} — ${exile}\n{P}{P}{P} — ${watch}`;
        const outcome = compileCard(sorcery("Season of the Bold", text));
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Season of the Bold",
                types: ["Sorcery"],
                manaCost: { X: 3, W: 2 },
                oracleText: text,
                modes: [
                    {
                        id: "season-of-the-bold-mode-1",
                        label: "Create a tapped Treasure token",
                        oracleText: "Create a tapped Treasure token.",
                        effects: [
                            {
                                op: "createToken",
                                token: {
                                    name: "Treasure",
                                    types: ["Artifact"],
                                    subtypes: ["Treasure"],
                                    activatedAbilities: [
                                        {
                                            id: "treasure-token-mana",
                                            oracleText:
                                                "{T}, Sacrifice this artifact: Add one mana of any color.",
                                            cost: {
                                                tap: true,
                                                sacrifice: true,
                                            },
                                            useStack: false,
                                            manaChoices: [
                                                { W: 1 },
                                                { U: 1 },
                                                { B: 1 },
                                                { R: 1 },
                                                { G: 1 },
                                            ],
                                        },
                                    ],
                                    imagePrintId:
                                        "284ec798-2725-4741-8748-578c259d0623",
                                    entersTapped: true,
                                },
                                controller: "controller",
                            },
                        ],
                        pawprints: 1,
                    },
                    {
                        id: "season-of-the-bold-mode-2",
                        label: exile.slice(0, -1),
                        oracleText: exile,
                        effects: [
                            {
                                op: "exileTopOfLibrary",
                                player: "controller",
                                count: 2,
                                bindAll: "$exiled1",
                            },
                            {
                                op: "grantCastFromExile",
                                card: { ref: "$exiled1" },
                                player: "controller",
                                window: "until-end-of-your-next-turn",
                                includesLand: true,
                            },
                        ],
                        pawprints: 2,
                    },
                    {
                        id: "season-of-the-bold-mode-3",
                        label: watch.slice(0, -1),
                        oracleText: watch,
                        // CR 603.3d — the requirement is the DELAYED
                        // ability's, so the mode announces no target.
                        effects: [
                            {
                                op: "delayedTrigger",
                                timing: "until-end-of-your-next-turn-spell-cast",
                                oracleText: watch,
                                targetRequirement: {
                                    type: "Creature",
                                    count: { min: 0, max: 1 },
                                },
                                effects: [
                                    {
                                        op: "dealDamage",
                                        amount: 2,
                                        to: { target: 0 },
                                    },
                                ],
                            },
                        ],
                        pawprints: 3,
                    },
                ],
                modeSelection: {
                    min: 1,
                    max: 5,
                    repeats: true,
                    pawprintBudget: 5,
                },
            })
        );
    });
});

describe("the cast watch until the end of your next turn (issue #14320) — refusals", () => {
    const DEALS = "Probe deals 2 damage to up to one target creature.";
    const HEAD = "Until the end of your next turn, whenever you cast a spell,";
    it.each([
        [
            "another duration",
            `Until end of turn, whenever you cast a spell, ${DEALS}`,
        ],
        [
            "a spell class",
            `Until the end of your next turn, whenever you cast a creature spell, ${DEALS}`,
        ],
        [
            "any player's casts",
            `Until the end of your next turn, whenever a player casts a spell, ${DEALS}`,
        ],
        ["another body", `${HEAD} draw a card.`],
        [
            "damage to no target",
            `${HEAD} Probe deals 2 damage to each opponent.`,
        ],
        ["a sentence after it", `${HEAD} ${DEALS} Draw a card.`],
    ])("refuses %s", (_label, text) => {
        expect(compileCard(sorcery("Probe", text)).state).toBe("unparsed");
    });

    // CR 107.3 — on an {X} cost the spell does announce X, so only the watch's
    // own fixed-amount guard refuses it: the fired ability has no X to read.
    it("refuses an amount the spell announced", () => {
        const probe = (amount: string) =>
            compileCard(
                oracleCard({
                    name: "Probe",
                    manaCost: "{X}{R}",
                    typeLine: "Sorcery",
                    oracleText: `${HEAD} Probe deals ${amount} damage to up to one target creature.`,
                    power: undefined,
                    toughness: undefined,
                })
            ).state;
        expect(probe("2")).toBe("ready");
        expect(probe("X")).toBe("unparsed");
    });

    it("refuses it from a permanent, whose ability names another source", () => {
        const text = `When this creature enters, until the end of your next turn, whenever you cast a spell, this creature deals 2 damage to up to one target creature.`;
        expect(
            compileCard(
                oracleCard({
                    name: "Probe",
                    manaCost: "{R}",
                    typeLine: "Creature — Bear",
                    oracleText: text,
                    power: "2",
                    toughness: "2",
                })
            ).state
        ).toBe("unparsed");
    });
});

describe("pawprint mode bodies (issue #11074) — refusals", () => {
    const refused = (text: string) => compileCard(sorcery("Probe", text)).state;

    it('"them" after a one-card exile is not read', () => {
        expect(
            refused(
                "Exile the top card of your library. Until the end of your next turn, you may play them."
            )
        ).toBe("unparsed");
    });
    it('"all <permanents>" to a singular owner\'s hand is not read', () => {
        expect(
            refused("Return all nonland permanents to its owner's hand.")
        ).toBe("unparsed");
    });
    it("a chosen permanent with no copy after it is not read", () => {
        expect(refused("Choose an artifact or creature you control.")).toBe(
            "unparsed"
        );
        expect(refused("Choose a creature you control. Draw a card.")).toBe(
            "unparsed"
        );
    });
    it("a copy of it with no chosen permanent before it is not read", () => {
        expect(refused("Create a token that's a copy of it.")).toBe("unparsed");
    });
    it("a chosen group, a target, or an opponent's permanent is not read", () => {
        for (const head of [
            "Choose two creatures you control",
            "Choose target creature you control",
            "Choose a creature an opponent controls",
        ])
            expect(
                refused(`${head}. Create a token that's a copy of it.`)
            ).toBe("unparsed");
    });
});

describe("pawprint mode bodies (issue #11074) — the copy pair resolves (CR 608.2d + CR 707.2)", () => {
    const BEAR = "t11074-bear";
    const WALL = "t11074-wall";
    const LAND = "t11074-land";
    registerTokenDefinition({
        id: BEAR,
        name: BEAR,
        rarity: "common",
        manaCost: { G: 2 },
        types: ["Creature"],
        subtypes: ["Bear"],
        power: 2,
        toughness: 2,
    });
    registerTokenDefinition({
        id: WALL,
        name: WALL,
        rarity: "common",
        manaCost: { W: 1 },
        types: ["Creature"],
        power: 0,
        toughness: 4,
    });
    registerTokenDefinition({
        id: LAND,
        name: LAND,
        rarity: "common",
        manaCost: {},
        types: ["Land"],
        power: undefined,
        toughness: undefined,
    });

    /** The copy mode as the COMPILER lowers it, not as the fixture records it. */
    function compiledCopyMode() {
        const outcome = compileCard(SEASON_OF_WEAVING.card);
        if (outcome.state === "unparsed") throw new Error("unparsed");
        return outcome.definition.modes![1]!.effects;
    }

    it("offers only the controller's own creatures and artifacts, and the token copies the pick", () => {
        const spell = {
            id: "t11074-copy-spell",
            name: "t11074-copy-spell",
            rarity: "common",
            manaCost: { U: 2 },
            types: ["Sorcery"],
            effects: compiledCopyMode(),
        } as unknown as CardDefinition;
        withTemporaryDefinition(spell, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(BEAR, { id: "bear" }),
                            makeInstance(LAND, { id: "land" }),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [
                            makeInstance(WALL, {
                                id: "wall",
                                controllerId: "p2",
                            }),
                        ],
                    }),
                ],
            });
            pushSpell(state, spell.id, "p1");
            expect(resolveTopOfStack(state)).toBeNull();
            const head = state.pendingChoices![0]!;
            expect(head.playerId).toBe("p1");
            const pick = (ids: string[]) =>
                applyPendingChoiceSubmit(state, {
                    playerId: "p1",
                    stackItemId: head.stackItemId,
                    step: head.step,
                    choiceId: head.choiceId,
                    cardInstanceIds: ids,
                });
            // A land fails the filter; the opponent's creature is not in the
            // chooser's own battlefield.
            expect(() => pick(["land"])).toThrow();
            expect(() => pick(["wall"])).toThrow();
            pick(["bear"]);
            const tokens = getPlayer(state, "p1").battlefield.filter(
                (card) => card.isToken
            );
            expect(tokens).toHaveLength(1);
            expect(tokens[0]!.card.id).toBe(BEAR);
            expect(tokens[0]!.power).toBe(2);
            expect(getPlayer(state, "p2").battlefield).toHaveLength(1);
        });
    });
});

// CR 700.4 — "Draw a card for each creature that died under your
// control this turn": the controller's own per-turn tally of creatures that
// died while they controlled them, tokens included, read as the draw resolves.
const DRAW_PER_DEATH = {
    op: "draw",
    player: "controller",
    count: { creaturesDiedUnderControlThisTurn: { of: "controller" } },
};

describe("pawprint mode bodies (issue #11200) — died under your control this turn", () => {
    const refused = (text: string) => compileCard(sorcery("Probe", text)).state;

    it("Season of Loss compiles whole to its golden, and the hand-written card round-trips", () => {
        const fixture = GOLDEN_FIXTURES.find(
            (row) => row.card.name === "Season of Loss"
        )!;
        const outcome = compileCard(fixture.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(fixture.expected)
        );
        expect(outcome.definition.modes![1]!.effects).toEqual([DRAW_PER_DEATH]);
        expect(roundTripCard(expandDefinition(seasonOfLoss())).verdict).toEqual(
            { ok: true, kind: "equal" }
        );
    });
    it('Body Count: "Draw a card for each creature that died under your control this turn" draws the tally', () => {
        const outcome = compileCard(
            sorcery(
                "Body Count",
                "Spectacle {B} (You may cast this spell for its spectacle cost rather than its mana cost if an opponent lost life this turn.)\nDraw a card for each creature that died under your control this turn."
            )
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.effects).toEqual([DRAW_PER_DEATH]);
    });
    it("another player's tally, a multiplied draw, or the global death count is not read", () => {
        for (const text of [
            "Draw a card for each creature that died under an opponent's control this turn.",
            "Draw two cards for each creature that died under your control this turn.",
            "Draw a card for each creature that died this turn.",
            "Draw a card for each nontoken creature that died under your control this turn.",
        ])
            expect(refused(text)).toBe("unparsed");
    });
});

// CR 608.2d + CR 608.2c — Season of Gathering's three mode bodies: the
// untargeted own-creature pick whose "It" in the NEXT sentence names the picked
// creature (the grant rides the same `forEach` over the pick); "Choose artifact
// or enchantment." read by the sweep after it as "the chosen type" (one
// `optionChoice` mode per printed card type, CR 205.2a); and "the greatest
// power among creatures you control" (CR 208.1), the `greatestPower` value.
const SEASON_OF_GATHERING_TEXT =
    "Choose up to five {P} worth of modes. You may choose the same mode more than once.\n{P} — Put a +1/+1 counter on a creature you control. It gains vigilance and trample until end of turn.\n{P}{P} — Choose artifact or enchantment. Destroy all permanents of the chosen type.\n{P}{P}{P} — Draw cards equal to the greatest power among creatures you control.";

const COUNTER_ON_CHOSEN_CREATURE_THEN_GRANT = [
    {
        op: "choice",
        kind: "choose-permanents",
        player: "controller",
        zone: "battlefield",
        filter: { type: "Creature" },
        count: 1,
        prompt: "Put a +1/+1 counter on a creature you control.",
        bind: "$chosen1",
    },
    {
        op: "forEach",
        select: { set: "bound", ref: "$chosen1" },
        effects: [
            {
                op: "counters",
                action: "add",
                counter: "+1/+1",
                target: { ref: "$each" },
                count: 1,
            },
            {
                op: "grantAbility",
                target: { ref: "$each" },
                ability: "vigilance",
                duration: { phase: "end-of-turn" },
            },
            {
                op: "grantAbility",
                target: { ref: "$each" },
                ability: "trample",
                duration: { phase: "end-of-turn" },
            },
        ],
    },
];

const destroyAllOfType = (type: string) => ({
    id: type,
    label: type,
    effects: [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                filter: { type },
            },
            effects: [{ op: "destroy", target: { ref: "$each" } }],
        },
    ],
});

const DRAW_GREATEST_POWER = {
    op: "draw",
    player: "controller",
    count: {
        greatestPower: { of: "controller", filter: { type: ["Creature"] } },
    },
};

describe("pawprint mode bodies (issue #14316) — Season of Gathering", () => {
    const refused = (text: string) => compileCard(sorcery("Probe", text)).state;
    const effectsOf = (name: string, text: string) => {
        const outcome = compileCard(sorcery(name, text));
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        return outcome.definition.effects;
    };

    it("Season of Gathering compiles whole to its golden and reaches ready", () => {
        const fixture = GOLDEN_FIXTURES.find(
            (row) => row.card.name === "Season of Gathering"
        )!;
        expect(fixture.card.oracleText).toBe(SEASON_OF_GATHERING_TEXT);
        const outcome = compileCard(fixture.card);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(fixture.expected)
        );
        const [pick, sweep, draw] = outcome.definition.modes!;
        expect(pick!.effects).toEqual(COUNTER_ON_CHOSEN_CREATURE_THEN_GRANT);
        expect(sweep!.effects).toEqual([
            {
                op: "optionChoice",
                prompt: "Choose artifact or enchantment (Season of Gathering).",
                modes: [
                    destroyAllOfType("Artifact"),
                    destroyAllOfType("Enchantment"),
                ],
            },
        ]);
        expect(draw!.effects).toEqual([DRAW_GREATEST_POWER]);
    });

    it("Kayla's Command's mode: \"It\" after the own-creature pick names the picked creature", () => {
        const effects = effectsOf(
            "Probe",
            "Put a +1/+1 counter on a creature you control. It gains double strike until end of turn."
        );
        expect(effects).toEqual([
            COUNTER_ON_CHOSEN_CREATURE_THEN_GRANT[0],
            {
                op: "forEach",
                select: { set: "bound", ref: "$chosen1" },
                effects: [
                    COUNTER_ON_CHOSEN_CREATURE_THEN_GRANT[1]!.effects![0],
                    {
                        op: "grantAbility",
                        target: { ref: "$each" },
                        ability: "double strike",
                        duration: { phase: "end-of-turn" },
                    },
                ],
            },
        ]);
    });

    it('Garruk, Primal Hunter: "Draw cards equal to the greatest power among creatures you control"', () => {
        expect(
            effectsOf(
                "Probe",
                "Draw cards equal to the greatest power among creatures you control."
            )
        ).toEqual([DRAW_GREATEST_POWER]);
    });

    it("refuses the neighbours: no pick before It, a choice with no sweep, a sweep with no choice, another player's creatures", () => {
        for (const text of [
            // "It" with no antecedent at all.
            "It gains vigilance until end of turn.",
            // A pick of several: "It" names no one object.
            "Put a +1/+1 counter on each creature you control. It gains vigilance until end of turn.",
            // An intervening sentence: the pick is no longer the antecedent.
            "Put a +1/+1 counter on a creature you control. Draw a card. It gains vigilance until end of turn.",
            "Choose artifact or enchantment.",
            "Destroy all permanents of the chosen type.",
            "Choose artifact or enchantment. Draw a card.",
            "Choose artifact or banana. Destroy all permanents of the chosen type.",
            "Draw cards equal to the greatest power among creatures target opponent controls.",
            "Draw cards equal to the greatest toughness among creatures you control.",
            "Draw cards equal to the greatest power among creature cards in your graveyard.",
        ])
            expect(refused(text), text).toBe("unparsed");
    });
});

describe("pawprint mode bodies (issue #14316) — the picked creature and the chosen type resolve", () => {
    const BEAR = "t14316-bear";
    const RELIC = "t14316-relic";
    const AURA = "t14316-aura";
    registerTokenDefinition({
        id: BEAR,
        name: BEAR,
        rarity: "common",
        manaCost: { G: 2 },
        types: ["Creature"],
        subtypes: ["Bear"],
        power: 2,
        toughness: 2,
    });
    registerTokenDefinition({
        id: RELIC,
        name: RELIC,
        rarity: "common",
        manaCost: { X: 1 },
        types: ["Artifact"],
    });
    registerTokenDefinition({
        id: AURA,
        name: AURA,
        rarity: "common",
        manaCost: { W: 1 },
        types: ["Enchantment"],
    });

    function compiledMode(index: number) {
        const outcome = compileCard(
            sorcery("Season of Gathering", SEASON_OF_GATHERING_TEXT)
        );
        if (outcome.state === "unparsed") throw new Error("unparsed");
        return outcome.definition.modes![index]!.effects;
    }

    function cast(effects: unknown, run: (state: GameState) => void) {
        const spell = {
            id: "t14316-spell",
            name: "t14316-spell",
            rarity: "common",
            manaCost: { G: 1 },
            types: ["Sorcery"],
            effects,
        } as unknown as CardDefinition;
        withTemporaryDefinition(spell, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(BEAR, { id: "bear" }),
                            makeInstance(BEAR, { id: "other-bear" }),
                            makeInstance(RELIC, { id: "relic" }),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [
                            makeInstance(AURA, {
                                id: "aura",
                                controllerId: "p2",
                                ownerId: "p2",
                            }),
                            makeInstance(RELIC, {
                                id: "their-relic",
                                controllerId: "p2",
                                ownerId: "p2",
                            }),
                        ],
                    }),
                ],
            });
            pushSpell(state, spell.id, "p1");
            expect(resolveTopOfStack(state)).toBeNull();
            run(state);
        });
    }

    function submit(state: GameState, cardInstanceIds: string[]) {
        const head = state.pendingChoices![0]!;
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds,
        });
    }

    it("the counter and both keywords land on the picked creature only (CR 608.2c)", () => {
        cast(compiledMode(0), (state) => {
            submit(state, ["bear"]);
            const battlefield = getPlayer(state, "p1").battlefield;
            const picked = battlefield.find((c) => c.id === "bear")!;
            const other = battlefield.find((c) => c.id === "other-bear")!;
            expect(picked.counters?.["+1/+1"]).toBe(1);
            expect(picked.staticAbilities).toEqual(
                expect.arrayContaining(["vigilance", "trample"])
            );
            expect(other.counters?.["+1/+1"]).toBeUndefined();
            expect(other.staticAbilities).not.toContain("vigilance");
            expect(other.staticAbilities).not.toContain("trample");
        });
    });

    it("destroys every permanent of the chosen type, on both sides, and nothing else (CR 205.2a)", () => {
        cast(compiledMode(1), (state) => {
            submit(state, ["Artifact"]);
            const ids = (p: string) =>
                getPlayer(state, p).battlefield.map((c) => c.id);
            expect(ids("p1")).toEqual(["bear", "other-bear"]);
            expect(ids("p2")).toEqual(["aura"]);
        });
    });
});
