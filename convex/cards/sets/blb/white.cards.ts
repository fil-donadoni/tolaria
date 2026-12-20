// blb — white cards (ADR 0043 colour split).

import {
    defineCard,
    type EffectComparisonPredicate,
    type EffectValue,
} from "../../types";
import {
    EFFECT_TREASURE_TOKEN,
    FISH_TOKEN,
    RABBIT_TOKEN,
} from "../../sharedTokens";
import { CLASS_SUBTYPE } from "../../abilities/classLevels";

const BEZA_ETB_TEXT =
    "When Beza enters, create a Treasure token if an opponent controls more lands than you. You gain 4 life if an opponent has more life than you. Create two 1/1 blue Fish creature tokens if an opponent controls more creatures than you. Draw a card if an opponent has more cards in hand than you.";

/** CR 608.2c + CR 109.5 — "if an opponent has more <value> than you": the
 *  strict comparison, read when the sentence is performed. `"opponent"` is the
 *  one opponent the interpreter resolves, which is every opponent in the
 *  two-player and solo games this engine runs. */
function opponentHasMore(
    of: (player: "opponent" | "controller") => EffectValue
): EffectComparisonPredicate {
    return { left: of("opponent"), op: "gt", right: of("controller") };
}

const permanentsOf =
    (type: "Land" | "Creature") =>
    (player: "opponent" | "controller"): EffectValue => ({
        count: { zone: "battlefield", controller: player, filter: { type } },
    });
const handOf = (player: "opponent" | "controller"): EffectValue => ({
    count: { zone: "hand", controller: player },
});
const lifeOf = (player: "opponent" | "controller"): EffectValue => ({
    lifeTotal: { of: player },
});

// Beza, the Bounding Spring — {2}{W}{W} Legendary Creature — Elemental Elk,
// 4/5. Four independent sentences, each gated by its own comparison with
// "an opponent" (CR 608.2c — each sentence is performed, or not, in order, and
// each condition is read when ITS sentence is performed, so the Fish made by
// the third and the card drawn by the fourth cannot feed an earlier gate).
// The comparisons are not intervening-ifs (CR 603.4): the ability triggers
// unconditionally and each `if` is an `if` Op over `count` / `lifeTotal`.
// hand-tail: When {self} enters, create a Treasure token if an opponent controls more lands than you. You gain 4 life if an opponent has more life than you. Create two 1/1 blue Fish creature tokens if an opponent controls more creatures than you. Draw a card if an opponent has more cards in hand than you. (#10368)
export const bezaTheBoundingSpring = defineCard(() => ({
    id: "fc310a26-b6a0-4e42-98ab-bdfd7b06cb63",
    rarity: "mythic",
    name: "Beza, the Bounding Spring",
    oracleText: BEZA_ETB_TEXT,
    manaCost: { generic: 2, W: 2 },
    supertypes: ["Legendary"],
    types: ["Creature"],
    subtypes: ["Elemental", "Elk"],
    power: 4,
    toughness: 5,
    triggerDescriptors: [
        {
            id: "beza-the-bounding-spring-etb",
            oracleText: BEZA_ETB_TEXT,
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "if",
                    predicate: opponentHasMore(permanentsOf("Land")),
                    then: [
                        {
                            op: "createToken",
                            token: EFFECT_TREASURE_TOKEN,
                            controller: "controller",
                            count: 1,
                        },
                    ],
                },
                {
                    op: "if",
                    predicate: opponentHasMore(lifeOf),
                    then: [{ op: "gainLife", player: "controller", amount: 4 }],
                },
                {
                    op: "if",
                    predicate: opponentHasMore(permanentsOf("Creature")),
                    then: [
                        {
                            op: "createToken",
                            token: FISH_TOKEN,
                            controller: "controller",
                            count: 2,
                        },
                    ],
                },
                {
                    op: "if",
                    predicate: opponentHasMore(handOf),
                    then: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    ],
}));

// Builder's Talent — {1}{W} Enchantment — Class (CR 716). Level 1 (top
// section, CR 716.3): the ETB 0/4 Wall. Level 2 bar: a "one or more" entry
// trigger (CR 603.2c — `oncePerEventBatch`) over noncreature, nonland
// permanents you control, with a real announced creature target. Level 3 bar:
// "when this Class becomes level 3" (CR 716.2a) returns a noncreature,
// nonland permanent card from your graveyard — a positive type list plus
// `excludeTypes`, since the graveyard branch's own `type` is a plain OR test
// that would admit an artifact creature or an artifact land.
// hand-tail: Whenever one or more noncreature, nonland permanents you control enter, put a +1/+1 counter on target creature you control. (#13483)
export const buildersTalent = defineCard(() => ({
    id: "15fa581a-724e-4196-a9a3-ff84c54bdb7d", // BLB 5
    rarity: "uncommon",
    name: "Builder's Talent",
    oracleText:
        "(Gain the next level as a sorcery to add its ability.)\nWhen this Class enters, create a 0/4 white Wall creature token with defender.\n{W}: Level 2\nWhenever one or more noncreature, nonland permanents you control enter, put a +1/+1 counter on target creature you control.\n{4}{W}: Level 3\nWhen this Class becomes level 3, return target noncreature, nonland permanent card from your graveyard to the battlefield.",
    manaCost: { generic: 1, W: 1 },
    types: ["Enchantment"],
    subtypes: [CLASS_SUBTYPE],
    triggerDescriptors: [
        {
            id: "builders-talent-wall",
            oracleText:
                "When this Class enters, create a 0/4 white Wall creature token with defender.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "createToken",
                    token: {
                        name: "Wall",
                        types: ["Creature"],
                        subtypes: ["Wall"],
                        power: 0,
                        toughness: 4,
                        colors: ["W"],
                        staticAbilities: ["defender"],
                    },
                    controller: "controller",
                    count: 1,
                },
            ],
        },
    ],
    classLevelBars: [
        {
            level: 2,
            cost: { W: 1 },
            costLabel: "{W}",
            triggerDescriptors: [
                {
                    id: "builders-talent-counter",
                    oracleText:
                        "Whenever one or more noncreature, nonland permanents you control enter, put a +1/+1 counter on target creature you control.",
                    head: {
                        kind: "entered",
                        scope: "yours",
                        filter: { excludeTypes: ["Creature", "Land"] },
                        oncePerEventBatch: true,
                    },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { target: 0 },
                            count: 1,
                        },
                    ],
                },
            ],
        },
        {
            level: 3,
            cost: { generic: 4, W: 1 },
            costLabel: "{4}{W}",
            triggerDescriptors: [
                {
                    id: "builders-talent-return",
                    oracleText:
                        "When this Class becomes level 3, return target noncreature, nonland permanent card from your graveyard to the battlefield.",
                    head: { kind: "class-level-gained", level: 3 },
                    targetRequirement: {
                        type: [
                            "Artifact",
                            "Enchantment",
                            "Planeswalker",
                            "Battle",
                        ],
                        count: 1,
                        zone: "graveyard",
                        controller: "you",
                        excludeTypes: ["Creature", "Land"],
                    },
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "battlefield",
                        },
                    ],
                },
            ],
        },
    ],
}));

// Carrot Cake — {1}{W} Artifact — Food. ONE Oracle line over the source's own
// entry and its own sacrifice (CR 603.6a + CR 701.21a; the
// `enters-or-sacrificed` head), so ONE `triggerDescriptors[]` entry (CR 603.2,
// ADR 0182). The effect is "create a 1/1 white Rabbit creature token" (CR
// 111.3) and then "scry 1" (CR 701.22a) — the shared `RABBIT_TOKEN` and the
// `scryReorder` Op with `destination: "library-bottom"`. The Food ability is
// the predefined Food text (CR 111.10b) written on the card itself.
// hand-tail: When this artifact enters and when you sacrifice it, create a 1/1 white Rabbit creature token and scry 1. (#13484)
export const carrotCake = defineCard(() => ({
    id: "eb03bb4f-8b4b-417e-bfc6-294cd2186b2e", // BLB 7
    rarity: "common",
    name: "Carrot Cake",
    oracleText:
        "When this artifact enters and when you sacrifice it, create a 1/1 white Rabbit creature token and scry 1. (Look at the top card of your library. You may put that card on the bottom.)\n{2}, {T}, Sacrifice this artifact: You gain 3 life.",
    manaCost: { generic: 1, W: 1 },
    types: ["Artifact"],
    subtypes: ["Food"],
    triggerDescriptors: [
        {
            id: "carrot-cake-rabbit-scry",
            oracleText:
                "When this artifact enters and when you sacrifice it, create a 1/1 white Rabbit creature token and scry 1.",
            head: { kind: "enters-or-sacrificed" },
            effects: [
                {
                    op: "createToken",
                    token: RABBIT_TOKEN,
                    controller: "controller",
                    count: 1,
                },
                {
                    op: "scryReorder",
                    player: "controller",
                    count: 1,
                    destination: "library-bottom",
                    prompt: "Scry 1 — keep the card on top or send it to the bottom.",
                },
            ],
        },
    ],
    activatedAbilities: [
        {
            id: "carrot-cake-sacrifice-gain-life",
            oracleText: "{2}, {T}, Sacrifice this artifact: You gain 3 life.",
            cost: { mana: { generic: 2 }, tap: true, sacrifice: true },
            useStack: true,
            effects: [{ op: "gainLife", player: "controller", amount: 3 }],
        },
    ],
}));
