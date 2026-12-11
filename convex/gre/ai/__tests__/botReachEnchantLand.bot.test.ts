// Bot-play sweep position for an Aura that enchants a narrowed land (CR 303.4a:
// an Aura spell's target is defined by its enchant ability). "Enchant Mountain
// you control" on a white Aura, "Enchant snow land you control", "Enchant
// nonbasic land": the position's lands are basics of the card's own colours,
// so no land was a legal object to enchant, the engine refused a human the
// cast too, and the verdict read `position-unmodelled` (issue #12290).

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import { getLegalActions } from "../../rules";
import { botReachSpec, buildBotReachState, playBotReach } from "../botReach";

const EXILE_UNTIL_LEAVES: EffectOp[] = [
    { op: "exileWithAttachments", target: { target: 0 } },
];

/** "When this Aura enters, exile target creature an opponent controls until
 *  this Aura leaves the battlefield." — the compiled shape, both halves. */
function exileUntilLeaves(slug: string): CardDefinition["triggerDescriptors"] {
    return [
        {
            id: `${slug}-trigger`,
            oracleText:
                "When this Aura enters, exile target creature an opponent controls until this Aura leaves the battlefield.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "opponent",
            },
            effects: EXILE_UNTIL_LEAVES,
        },
        {
            id: `${slug}-trigger-2`,
            oracleText:
                "When this Aura leaves the battlefield, return the exiled card to the battlefield under its owner's control.",
            head: { kind: "left", scope: "self" },
            condition: { kind: "holds-exile-bundle" },
            effects: [{ op: "returnExiledForSource" }],
        },
    ];
}

/** "Enchant Mountain you control" on a white Aura. */
const ENCHANT_MOUNTAIN_YOU_CONTROL: CardDefinition = {
    id: "bot-reach-enchant-land-test:mountain",
    name: "Bot Reach Enchant Land mountain",
    rarity: "common",
    types: ["Enchantment"],
    subtypes: ["Aura"],
    manaCost: { W: 1 },
    targetRequirement: {
        type: "Land",
        count: 1,
        subtypeFilter: ["Mountain"],
        controller: "you",
    },
    triggerDescriptors: exileUntilLeaves("bot-reach-enchant-land-mountain"),
};

/** "Enchant snow land you control" on a white Aura. */
const ENCHANT_SNOW_LAND_YOU_CONTROL: CardDefinition = {
    id: "bot-reach-enchant-land-test:snow",
    name: "Bot Reach Enchant Land snow",
    rarity: "common",
    types: ["Enchantment"],
    supertypes: ["Snow"],
    subtypes: ["Aura"],
    manaCost: { W: 1 },
    targetRequirement: {
        type: "Land",
        count: 1,
        supertypeFilter: ["Snow"],
        controller: "you",
    },
    triggerDescriptors: exileUntilLeaves("bot-reach-enchant-land-snow"),
};

/** "Enchant nonbasic land. When enchanted land becomes tapped, destroy it." */
const ENCHANT_NONBASIC_LAND: CardDefinition = {
    id: "bot-reach-enchant-land-test:nonbasic",
    name: "Bot Reach Enchant Land nonbasic",
    rarity: "common",
    types: ["Enchantment"],
    subtypes: ["Aura"],
    manaCost: { X: 1, R: 1 },
    targetRequirement: {
        type: "Land",
        count: 1,
        excludeSupertypes: ["Basic"],
    },
    triggerDescriptors: [
        {
            id: "bot-reach-enchant-land-nonbasic-trigger",
            oracleText: "When enchanted land becomes tapped, destroy it.",
            head: { kind: "tapped", scope: "host" },
            effects: [{ op: "destroy", target: { ref: "$host" } }],
        },
    ],
};

/** CR 117.1 — does the engine offer the holder this card's cast? */
function castable(def: CardDefinition): boolean {
    return withTemporaryDefinition(def, () => {
        const { state, holderId, instanceId } = buildBotReachState(def, 0);
        const player = state.players.find((p) => p.id === holderId)!;
        const card = player.hand.find((c) => c.id === instanceId)!;
        return getLegalActions(state, player, card).includes("cast");
    });
}

/** The lands the generated position puts on `owner`'s battlefield, by name. */
function lands(def: CardDefinition, owner: "me" | "opp"): string[] {
    return botReachSpec(def)
        .cards.filter(
            (c) =>
                c.owner === owner &&
                c.zone === "battlefield" &&
                /Forest|Plains|Island|Swamp|Mountain|Savannah|Bayou/.test(
                    c.name
                )
        )
        .map((c) => c.name);
}

describe("the generated position poses an Aura's narrowed land host (CR 303.4a)", () => {
    it("gives the holder a Mountain for a white Aura enchanting a Mountain it controls", () => {
        expect(lands(ENCHANT_MOUNTAIN_YOU_CONTROL, "me")).toContain("Mountain");
        expect(castable(ENCHANT_MOUNTAIN_YOU_CONTROL)).toBe(true);
    });

    it("gives the holder a snow land for an Aura enchanting a snow land it controls (CR 205.4g)", () => {
        expect(lands(ENCHANT_SNOW_LAND_YOU_CONTROL, "me")).toContain(
            "Snow-Covered Forest"
        );
        expect(castable(ENCHANT_SNOW_LAND_YOU_CONTROL)).toBe(true);
    });

    it("gives the opponent a nonbasic land for an Aura enchanting a nonbasic land (CR 205.4a)", () => {
        expect(lands(ENCHANT_NONBASIC_LAND, "opp")).toEqual([
            "Volcanic Island",
        ]);
        expect(castable(ENCHANT_NONBASIC_LAND)).toBe(true);
    });

    it("the Bot casts each Aura onto that land", () => {
        for (const def of [
            ENCHANT_MOUNTAIN_YOU_CONTROL,
            ENCHANT_SNOW_LAND_YOU_CONTROL,
            ENCHANT_NONBASIC_LAND,
        ])
            expect(
                withTemporaryDefinition(def, () => playBotReach(def))
            ).toEqual({ outcome: "played" });
    });
});
