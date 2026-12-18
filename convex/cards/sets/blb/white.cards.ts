// blb — white cards (ADR 0043 colour split).

import {
    defineCard,
    type EffectComparisonPredicate,
    type EffectValue,
} from "../../types";
import { EFFECT_TREASURE_TOKEN, FISH_TOKEN } from "../../sharedTokens";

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
