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
//     play them" (CR 601.2 + CR 305.1), the card still stopped by its third
//     mode. The copy pair is also RESOLVED through the interpreter: the pick
//     offers only the controller's own matching permanents, and the token is
//     a copy of the picked one.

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

    it('Season of the Bold: "… you may play them" reads, and only the third mode still stops the card', () => {
        const body = compileCard(
            sorcery(
                "Probe",
                "Exile the top two cards of your library. Until the end of your next turn, you may play them."
            )
        );
        expect(body.state).toBe("ready");
        if (body.state === "unparsed") throw new Error("unparsed");
        expect(body.definition.effects).toEqual([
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
        ]);
        const bold = compileCard(
            sorcery(
                "Season of the Bold",
                `${PAWPRINT_HEAD}\n{P} — Create a tapped Treasure token.\n{P}{P} — Exile the top two cards of your library. Until the end of your next turn, you may play them.\n{P}{P}{P} — Until the end of your next turn, whenever you cast a spell, Season of the Bold deals 2 damage to up to one target creature.`
            )
        );
        expect(bold.state).toBe("unparsed");
        if (bold.state !== "unparsed") throw new Error("parsed");
        expect(bold.gaps.map((gap) => gap.attribution?.span)).toEqual([
            "Until the end of your next turn, whenever you cast a spell, {self} deals 2 damage to up to one target creature",
        ]);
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

// CR 700.4 + CR 603.10a — "Draw a card for each creature that died under your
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
