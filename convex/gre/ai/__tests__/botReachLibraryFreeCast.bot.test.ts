// Bot-play sweep — a spell that takes cards off the top of the holder's own
// library and casts them free as it resolves (CR 608.2g), or a card whose
// walk of that library feeds its hit to a later Op (an ETB Ability's
// included), is posed against a library holding spells. Over a library of
// basic lands the walk exiles every card and finds nothing, and the Bot
// rightly passed. Verdicts go through the real `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { preloadDefinitions } from "../../../cards/registry";
import type {
    CardDefinition,
    EffectOp,
    TriggerDescriptor,
} from "../../../cards/types";
import { botReachSpec, playBotReach } from "../botReach";
import { walksOwnLibraryForUsedHit } from "../botReachLibraryFreeCast";

const WALK: Extract<EffectOp, { op: "revealUntilMatch" }> = {
    op: "revealUntilMatch",
    player: "controller",
    filter: {},
    matchTotalManaValue: 4,
    match: "exile",
    rest: "exile",
    bind: "$exiled",
};
const FREE_CASTS: Extract<EffectOp, { op: "castDuringResolution" }> = {
    op: "castDuringResolution",
    player: "controller",
    card: { ref: "$exiled" },
    source: "exile",
    free: true,
    anyNumber: true,
};

const spell = (id: string, effects: EffectOp[]): CardDefinition => ({
    id: `bot-reach-test:${id}`,
    name: `Bot Reach ${id}`,
    rarity: "mythic",
    types: ["Sorcery"],
    manaCost: { X: 5, R: 2 },
    effects,
});

/** "Exile cards from the top of your library until you exile cards with total
 *  mana value 4 or greater. You may cast any number of spells from among them
 *  without paying their mana costs." */
const FREE_CAST_WALK = spell("free-cast-walk", [WALK, FREE_CASTS]);

/** The holder's library cards the pose seeds beyond the filler pile. */
const stocked = (def: CardDefinition) =>
    botReachSpec(def).cards.filter(
        (c) => c.owner === "me" && c.zone === "library"
    );

describe("botReachSpec on free casts off the holder's own library", () => {
    it("stocks the holder's library with spells", () => {
        expect(stocked(FREE_CAST_WALK)).not.toHaveLength(0);
    });

    it("reads the fixed-window exile the same way", () => {
        const window = spell("free-cast-window", [
            {
                op: "exileTopOfLibrary",
                player: "controller",
                count: 4,
                bindAll: "$exiled",
            },
            FREE_CASTS,
        ]);
        expect(stocked(window)).not.toHaveLength(0);
    });

    it("makes no claim for a walk nothing is cast from, or off another player's library", () => {
        expect(stocked(spell("walk-alone", [WALK]))).toHaveLength(0);
        expect(
            stocked(
                spell("opponent-walk", [
                    { ...WALK, player: "opponent" },
                    FREE_CASTS,
                ])
            )
        ).toHaveLength(0);
    });
});

describe("playBotReach on free casts off the holder's own library", () => {
    it("plays it", () => {
        preloadDefinitions([FREE_CAST_WALK]);
        expect(playBotReach(FREE_CAST_WALK)).toEqual({ outcome: "played" });
    }, 600_000);
});

/** "When this creature enters, shuffle your library, then exile cards from the
 *  top of your library until you exile a nonland card. That card gains …":
 *  an ETB walk whose hit a later Op of the same script uses. */
const ETB_HIT_WALK: CardDefinition = {
    id: "bot-reach-test:etb-hit-walk",
    name: "Bot Reach etb-hit-walk",
    rarity: "mythic",
    types: ["Creature"],
    manaCost: { X: 2, R: 2 },
    power: 4,
    toughness: 4,
    triggerDescriptors: [
        {
            id: "bot-reach-test:etb-hit-walk-etb",
            oracleText: "When this creature enters, exile until nonland.",
            head: { kind: "entered", scope: "self" },
            effects: [
                { op: "libraryLook", action: "shuffle", player: "controller" },
                {
                    op: "revealUntilMatch",
                    player: "controller",
                    filter: { excludeType: "Land" },
                    match: "exile",
                    rest: "exile",
                    bind: "$hit",
                },
                {
                    op: "grantAbility",
                    target: { ref: "$hit" },
                    grantedActivatedId: "bot-reach-test:etb-hit-walk-copy",
                },
            ],
        },
    ],
};

// CR 704.5b — a walk whose misses leave the library exiles a pile
// of basic lands whole, finds nothing, and the holder loses to its next draw.
describe("botReachSpec on an ETB walk off the holder's own library", () => {
    it("stocks the holder's library with spells when a later Op uses the hit", () => {
        expect(stocked(ETB_HIT_WALK)).not.toHaveLength(0);
    });

    it("makes no claim for a walk whose misses stay in the library", () => {
        const [etb] = ETB_HIT_WALK.triggerDescriptors!;
        // The headless variant carries no `effects`; narrow to the headed one.
        if (etb.head === undefined) throw new Error("fixture lost its head");
        const kept: CardDefinition = {
            ...ETB_HIT_WALK,
            id: "bot-reach-test:etb-hit-walk-kept",
            triggerDescriptors: [
                {
                    ...etb,
                    effects: etb.effects!.map((op) =>
                        op.op === "revealUntilMatch"
                            ? { ...op, rest: "shuffleIntoLibrary" }
                            : op
                    ),
                } as TriggerDescriptor,
            ],
        };
        expect(stocked(kept)).toHaveLength(0);
    });
});

describe("playBotReach on an ETB walk off the holder's own library", () => {
    it("casts the creature whose ETB walk grants the hit an ability", () => {
        const def = getCardByName("Q, Stacking the Deck")!;
        expect(walksOwnLibraryForUsedHit(def)).toBe(true);
        expect(playBotReach(def)).toEqual({ outcome: "played" });
    }, 600_000);
});
