// CR 207.2d — a flavor word heading a line (issue #14321): the shared
// reader `withoutFlavorWord` and the router's retry of a line no slot read as
// printed, plus the "{self} connives" verb frame (CR 701.50a) M.O.D.O.K.'s
// activated line needs behind its flavor word.
//
//  1. GOLDEN fixtures — real corpus cards, compiled whole: the headless line
//     read by the static, activated and triggered positions; an ability word
//     (CR 207.2c) in front of a modal trigger; the router's retry in front of
//     a modal trigger.
//  2. REFUSALS — a head with a meaning stays: a keyword the card's reminder
//     text explains, a head opening with a registry keyword, an instruction,
//     a chapter numeral, "Choose one"; a connive other than the source's.
//  3. The reader alone, on the heads it takes and keeps.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { routeLine, routeLineWith, SLOTS } from "../grammar/router";
import { withoutFlavorWord } from "../grammar/shared/flavorWord";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

/** Compile a card and return its definition, failing the test if refused. */
function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const MODOK: OracleCard = {
    name: "M.O.D.O.K.",
    manaCost: "{3}{B}{B}",
    typeLine: "Legendary Artifact Creature — Villain",
    oracleText:
        "Flying, lifelink\nMental Organism — Pay 3 life: M.O.D.O.K. connives. Activate only during your turn. (Draw a card, then discard a card. If you discarded a nonland card, put a +1/+1 counter on this creature.)\nDesigned Only for Killing — Creatures your opponents control get -1/-1.",
    power: "2",
    toughness: "2",
    oracleId: "fe7cc414-42d0-4dad-8516-7a0be0860a67",
    layout: "normal",
};

const RETREAT_TO_CORALHELM: OracleCard = {
    name: "Retreat to Coralhelm",
    manaCost: "{2}{U}",
    typeLine: "Enchantment",
    oracleText:
        "Landfall — Whenever a land you control enters, choose one —\n• You may tap or untap target creature.\n• Scry 1. (Look at the top card of your library. You may put that card on the bottom.)",
    oracleId: "c450f6b7-bb2a-4b8c-aec7-d27555137b63",
    layout: "normal",
};

const SQUIRREL_GIRL: OracleCard = {
    name: "The Unbeatable Squirrel Girl",
    manaCost: "{1}{G}{G}{G}",
    typeLine: "Legendary Creature — Squirrel Human Hero",
    oracleText:
        "Do You Like Squirrels? — Whenever The Unbeatable Squirrel Girl enters or attacks, create a 1/1 green Squirrel creature token.\nI LOVE Squirrels! — {1}{G}{G}{G}: Create X 1/1 green Squirrel creature tokens, where X is the number of Squirrels you control.",
    power: "4",
    toughness: "4",
    oracleId: "80312910-5d53-44f1-9982-e46dc7532abb",
    layout: "normal",
};

describe("flavor word heading a line (CR 207.2d) — goldens", () => {
    it("M.O.D.O.K.: the static and the activated position, and {self} connives (CR 701.50a)", () => {
        expect(sortKeys(compiled(MODOK))).toEqual(
            sortKeys({
                name: "M.O.D.O.K.",
                types: ["Artifact", "Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Villain"],
                manaCost: { X: 3, B: 2 },
                power: 2,
                toughness: 2,
                oracleText:
                    "Flying, lifelink\nMental Organism — Pay 3 life: M.O.D.O.K. connives. Activate only during your turn. (Draw a card, then discard a card. If you discarded a nonland card, put a +1/+1 counter on this creature.)\nDesigned Only for Killing — Creatures your opponents control get -1/-1.",
                staticAbilities: ["flying", "lifelink"],
                activatedAbilities: [
                    {
                        id: "m-o-d-o-k-ability",
                        oracleText:
                            "Mental Organism — Pay 3 life: M.O.D.O.K. connives. Activate only during your turn.",
                        cost: { life: 3 },
                        useStack: true,
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                            {
                                op: "choice",
                                kind: "choose-hand-card",
                                player: "controller",
                                zone: "hand",
                                count: 1,
                                prompt: "Connive: discard a card.",
                                bind: "$connived1",
                            },
                            {
                                op: "discard",
                                player: "controller",
                                cards: { ref: "$connived1" },
                            },
                            {
                                op: "if",
                                predicate: {
                                    picksMatchFilter: { ref: "$connived1" },
                                    player: "controller",
                                    filter: { excludeType: "Land" },
                                },
                                then: [
                                    {
                                        op: "counters",
                                        action: "add",
                                        counter: "+1/+1",
                                        target: { ref: "$source" },
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                        controllerTurnOnly: true,
                    },
                ],
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        filter: {
                            types: ["Creature"],
                            controllerRelation: "opponents",
                        },
                        power: -1,
                        toughness: -1,
                    },
                ],
            })
        );
    });

    it("Retreat to Coralhelm: an ability word in front of a modal trigger (CR 207.2c)", () => {
        expect(sortKeys(compiled(RETREAT_TO_CORALHELM))).toEqual(
            sortKeys({
                name: "Retreat to Coralhelm",
                types: ["Enchantment"],
                manaCost: { X: 2, U: 1 },
                oracleText:
                    "Landfall — Whenever a land you control enters, choose one —\n• You may tap or untap target creature.\n• Scry 1. (Look at the top card of your library. You may put that card on the bottom.)",
                triggerDescriptors: [
                    {
                        id: "retreat-to-coralhelm-trigger",
                        oracleText:
                            "Landfall — Whenever a land you control enters, choose one —\n• You may tap or untap target creature.\n• Scry 1.",
                        head: {
                            kind: "entered",
                            scope: "yours",
                            filter: { types: ["Land"] },
                        },
                        effects: [],
                        modes: [
                            {
                                id: "retreat-to-coralhelm-trigger-mode-1",
                                label: "You may tap or untap target creature",
                                oracleText:
                                    "You may tap or untap target creature.",
                                targetRequirement: {
                                    type: "Creature",
                                    count: 1,
                                },
                                effects: [
                                    {
                                        op: "optionChoice",
                                        prompt: "Tap or untap the target?",
                                        modes: [
                                            {
                                                id: "tap",
                                                label: "Tap",
                                                effects: [
                                                    {
                                                        op: "tapUntap",
                                                        action: "tap",
                                                        target: { target: 0 },
                                                    },
                                                ],
                                            },
                                            {
                                                id: "untap",
                                                label: "Untap",
                                                effects: [
                                                    {
                                                        op: "tapUntap",
                                                        action: "untap",
                                                        target: { target: 0 },
                                                    },
                                                ],
                                            },
                                        ],
                                    },
                                ],
                            },
                            {
                                id: "retreat-to-coralhelm-trigger-mode-2",
                                label: "Scry 1",
                                oracleText: "Scry 1.",
                                effects: [
                                    {
                                        op: "scryReorder",
                                        player: "controller",
                                        count: 1,
                                        destination: "library-bottom",
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("The Unbeatable Squirrel Girl: the triggered and activated positions, a head closing on ? and !", () => {
        expect(sortKeys(compiled(SQUIRREL_GIRL))).toEqual(
            sortKeys({
                name: "The Unbeatable Squirrel Girl",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Squirrel", "Human", "Hero"],
                manaCost: { X: 1, G: 3 },
                power: 4,
                toughness: 4,
                oracleText:
                    "Do You Like Squirrels? — Whenever The Unbeatable Squirrel Girl enters or attacks, create a 1/1 green Squirrel creature token.\nI LOVE Squirrels! — {1}{G}{G}{G}: Create X 1/1 green Squirrel creature tokens, where X is the number of Squirrels you control.",
                activatedAbilities: [
                    {
                        id: "the-unbeatable-squirrel-girl-ability",
                        oracleText:
                            "I LOVE Squirrels! — {1}{G}{G}{G}: Create X 1/1 green Squirrel creature tokens, where X is the number of Squirrels you control.",
                        cost: { mana: { X: 1, G: 3 } },
                        useStack: true,
                        effects: [
                            {
                                op: "createToken",
                                token: {
                                    name: "Squirrel",
                                    types: ["Creature"],
                                    subtypes: ["Squirrel"],
                                    power: 1,
                                    toughness: 1,
                                    colors: ["G"],
                                },
                                controller: "controller",
                                count: {
                                    count: {
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: { subtype: "Squirrel" },
                                    },
                                },
                            },
                        ],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "the-unbeatable-squirrel-girl-trigger",
                        oracleText:
                            "Do You Like Squirrels? — Whenever The Unbeatable Squirrel Girl enters or attacks, create a 1/1 green Squirrel creature token.",
                        head: { kind: "enters-or-attacks" },
                        effects: [
                            {
                                op: "createToken",
                                token: {
                                    name: "Squirrel",
                                    types: ["Creature"],
                                    subtypes: ["Squirrel"],
                                    power: 1,
                                    toughness: 1,
                                    colors: ["G"],
                                },
                                controller: "controller",
                            },
                        ],
                    },
                ],
            })
        );
    });
});

/** The router's verdict on one line of a creature card printing `text`. */
function route(line: string, text: string = line) {
    return routeLine(line, parseContext(oracleCard({ oracleText: text })));
}

describe("flavor word heading a line (CR 207.2d) — the router's retry", () => {
    const MODAL =
        "Tidal Omen — Whenever a land you control enters, choose one —\n• Scry 1.\n• You gain 1 life.";

    it("reads a modal trigger behind a flavor word, keeping the printed line", () => {
        const context = parseContext(oracleCard({ oracleText: MODAL }));
        expect(routeLineWith(SLOTS, MODAL, context).ok).toBe(false);
        const routed = routeLine(MODAL, context);
        if (!routed.ok) throw new Error(routed.reason);
        expect(routed.value.slot).toBe("triggered");
        expect(routed.value.ir.kind).toBe("triggered-modal");
        expect(routed.value.line).toBe(MODAL);
    });
});

describe("flavor word heading a line (CR 207.2d) — refusals", () => {
    it("an ability word is left to the slots, which check what it names (CR 207.2c)", () => {
        expect(
            withoutFlavorWord(
                "Threshold — {self} gets +2/+0 as long as you gained life this turn.",
                ""
            )
        ).toBeNull();
        expect(
            route(
                "Threshold — {self} gets +2/+0 as long as you gained life this turn."
            ).ok
        ).toBe(false);
    });

    it("a head the card's reminder text explains is a keyword (CR 207.2a)", () => {
        // Brave Brawler: "Power-up" is a rule the registry has not learned —
        // stripping it would drop "Activate each power-up ability only once".
        const outcome = compileCard(
            oracleCard({
                name: "Brave Brawler",
                manaCost: "{1}{W}",
                typeLine: "Creature — Human Warrior Hero",
                oracleText:
                    "Lifelink\nPower-up — {4}{W}: Put two +1/+1 counters on this creature. (Activate each power-up ability only once. Reduce the cost by its mana cost if it entered this turn.)",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("a head opening with a registry keyword keeps its meaning", () => {
        // Wraith, Vicious Vigilante: "Fear Gas" opens with the Fear keyword.
        expect(route("Fear Gas — {self} can't be blocked.").ok).toBe(false);
        expect(route("{self} can't be blocked.").ok).toBe(true);
    });

    it("an instruction, a chapter numeral and a modal head are not flavor words", () => {
        const text = "Lifelink";
        expect(
            withoutFlavorWord(
                "Each opponent faces a villainous choice — Draw a card.",
                text
            )
        ).toBeNull();
        expect(withoutFlavorWord("II — Draw a card.", text)).toBeNull();
        expect(withoutFlavorWord("Choose one — Draw a card.", text)).toBeNull();
        expect(withoutFlavorWord("Solved — Draw a card.", text)).toBeNull();
        expect(
            withoutFlavorWord("To solve — You control three creatures.", text)
        ).toBeNull();
        expect(
            withoutFlavorWord("10,000 Needles — Draw a card.", text)
        ).toBeNull();
    });

    it("only the source connives: another permanent conniving is refused", () => {
        // Obscura Confluence prints "Target creature connives".
        expect(route("{T}: Target creature connives.").ok).toBe(false);
        expect(route("{T}: {self} connives.").ok).toBe(true);
    });
});

describe("withoutFlavorWord — the shared reader", () => {
    it("drops a title-cased head and returns the ability it heads", () => {
        expect(
            withoutFlavorWord(
                "Designed Only for Killing — Creatures your opponents control get -1/-1.",
                ""
            )
        ).toBe("Creatures your opponents control get -1/-1.");
    });

    it("leaves a line with no head alone", () => {
        expect(
            withoutFlavorWord("Creatures your opponents control get -1/-1.", "")
        ).toBeNull();
    });
});
