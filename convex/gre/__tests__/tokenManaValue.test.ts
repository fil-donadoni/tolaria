// CR 202.1b / 202.3a — a token has no mana cost unless the effect that creates
// it specifies one, so its mana value is 0. Its colours are the ones the
// creating effect defines (CR 111.3 / 105.2) and must not leak into its mana
// cost: a white Soldier token is mana value 0, not 1, and adds nothing to
// devotion (CR 700.5).
//
// Both producers of a token definition are driven: token creation
// (`createTokenPermanents`) and the cold decode of a `token:` id
// (`tryGetDefinition` on an id this process never registered — the client
// registry's path). The regression is the user report on Engineered
// Explosives with no charge counters leaving white tokens alive.

import { describe, expect, it } from "vitest";
import {
    getPermanentManaValueCost,
    tokenDefinitionId,
    tryGetDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import { getEffectiveColors } from "../../cards/effectiveColors";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition, Color, TokenSpec } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { activateAbilityOnState } from "../activation";
import { manaValue } from "../constants";
import { countDevotion } from "../layers";
import { createTokenPermanents, getPlayer, resolveTopOfStack } from "../state";
import { hasColor } from "../targetFilters";
import { transformPermanent } from "../transform";

/** Engineered Explosives' shape: "{2}, Sacrifice this artifact: Destroy each
 *  nonland permanent with mana value equal to the number of charge counters
 *  on this artifact." */
const CHARGE_BOMB: CardDefinition = {
    id: "test-token-mv-charge-bomb",
    rarity: "rare",
    name: "Test Charge Bomb",
    types: ["Artifact"],
    manaCost: { X: "X" },
    staticAbilities: ["sunburst"],
    activatedAbilities: [
        {
            id: "charge-bomb",
            oracleText:
                "{2}, Sacrifice this artifact: Destroy each nonland permanent with mana value equal to the number of charge counters on this artifact.",
            cost: { mana: { X: 2 }, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: { excludeType: "Land" },
                    },
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { manaValue: { of: { ref: "$each" } } },
                                op: "eq",
                                right: {
                                    counters: {
                                        of: { ref: "$source" },
                                        type: "charge",
                                    },
                                },
                            },
                            then: [{ op: "destroy", target: { ref: "$each" } }],
                        },
                    ],
                },
            ],
        },
    ],
};

/** A nonmodal double-faced creature whose BACK face is black: its synthesized
 *  back-face definition goes through the same token codec. */
const WEREWOLF_FRONT: CardDefinition = {
    id: "test-token-mv-werewolf-front",
    rarity: "common",
    name: "Test Token-MV Werewolf",
    types: ["Creature"],
    subtypes: ["Human", "Werewolf"],
    manaCost: { X: 1, B: 2 },
    power: 2,
    toughness: 2,
    backFace: {
        name: "Test Token-MV Werewolf Back",
        types: ["Creature"],
        subtypes: ["Werewolf"],
        power: 4,
        toughness: 4,
        colors: ["B"],
        staticAbilities: [],
    },
};

function soldier(colors: Color[] | undefined, name = "Soldier"): TokenSpec {
    return {
        name,
        types: ["Creature"],
        subtypes: ["Soldier"],
        power: 1,
        toughness: 1,
        ...(colors ? { colors } : {}),
    };
}

function emptyBoard() {
    return makeState({
        players: [makePlayer("p1"), makePlayer("p2")],
    });
}

/** Create one token from `spec` under p1 through the real creation path. */
function createdToken(spec: TokenSpec) {
    const state = emptyBoard();
    const [id] = createTokenPermanents(state, spec, "p1");
    const token = getPlayer(state, "p1").battlefield.find((c) => c.id === id)!;
    return { state, token };
}

const SHAPES: ReadonlyArray<[string, Color[] | undefined]> = [
    ["white", ["W"]],
    ["two-colour", ["W", "U"]],
    ["colourless", undefined],
];

describe("a token has mana value 0 (CR 202.1b / 202.3a)", () => {
    it.each(SHAPES)("%s token, created on the server", (_label, colors) => {
        const { token } = createdToken(soldier(colors));
        expect(manaValue(getPermanentManaValueCost(token))).toBe(0);
    });

    it.each(SHAPES)("%s token, cold-decoded from its id", (label, colors) => {
        // A name no other test registers, so the decode path runs cold.
        const id = tokenDefinitionId(soldier(colors, `Cold ${label} Soldier`));
        const def = tryGetDefinition(id)!;
        expect(manaValue(def.manaCost)).toBe(0);
    });

    it("keeps a cost the creating effect specifies (CR 202.1b)", () => {
        const { token } = createdToken({
            ...soldier(undefined, "Costed Construct"),
            manaCost: { X: 1 },
        });
        expect(manaValue(getPermanentManaValueCost(token))).toBe(1);
    });
});

describe("a token's colours survive without a mana cost (CR 105.2 / 111.3)", () => {
    it("server-created and projected tokens report their colours", () => {
        const { state, token } = createdToken(soldier(["W", "U"]));
        expect(hasColor(token, "W")).toBe(true);
        expect(hasColor(token, "U")).toBe(true);
        expect(hasColor(token, "B")).toBe(false);
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === token.id
        )!;
        expect(getEffectiveColors(slim)).toEqual(["W", "U"]);
    });

    it("a cold-decoded token id reports its colours", () => {
        const spec = soldier(["G"], "Cold Green Soldier");
        const token = makeInstance(tokenDefinitionId(spec), {
            id: "cold-green",
            isToken: true,
        });
        expect(getEffectiveColors(token)).toEqual(["G"]);
    });

    it("a colourless token stays colourless", () => {
        const { token } = createdToken(
            soldier(undefined, "Colourless Thopter")
        );
        expect(getEffectiveColors(token)).toEqual([]);
    });

    it("a layer-5 colour-setting effect still overrides them (CR 613.1e)", () => {
        const { token } = createdToken(soldier(["W"]));
        token.colorOverride = ["B"];
        expect(getEffectiveColors(token)).toEqual(["B"]);
    });
});

describe("a coloured token adds nothing to devotion (CR 700.5)", () => {
    it("two white tokens leave devotion to white at 0", () => {
        const state = emptyBoard();
        createTokenPermanents(state, soldier(["W"]), "p1", 2);
        expect(getPlayer(state, "p1").battlefield).toHaveLength(2);
        expect(countDevotion(state, "p1", "W")).toBe(0);
    });

    it("a coloured back face is black without mana symbols; its mana value is the front's (CR 202.3b)", () => {
        withTemporaryDefinition(WEREWOLF_FRONT, () => {
            const wolf = makeInstance(WEREWOLF_FRONT.id, {
                id: "wolf",
                controllerId: "p1",
                ownerId: "p1",
            });
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [wolf] }),
                    makePlayer("p2"),
                ],
            });
            expect(countDevotion(state, "p1", "B")).toBe(2);
            transformPermanent(state, wolf);
            expect(wolf.transformed).toBe(true);
            expect(getEffectiveColors(wolf)).toEqual(["B"]);
            expect(countDevotion(state, "p1", "B")).toBe(0);
            expect(manaValue(getPermanentManaValueCost(wolf))).toBe(3);
        });
    });
});

describe("regression: a mana-value-0 sweep destroys coloured tokens (CR 202.3a)", () => {
    it("a charge bomb with no charge counters destroys the white tokens", () => {
        withTemporaryDefinition(CHARGE_BOMB, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(CHARGE_BOMB.id, { id: "bomb" }),
                        ],
                        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 2 },
                    }),
                    makePlayer("p2"),
                ],
            });
            createTokenPermanents(state, soldier(["W"]), "p2", 2);
            expect(getPlayer(state, "p2").battlefield).toHaveLength(2);
            activateAbilityOnState(state, {
                playerId: "p1",
                cardInstanceId: "bomb",
                abilityId: "charge-bomb",
            });
            resolveTopOfStack(state);
            expect(getPlayer(state, "p2").battlefield).toEqual([]);
        });
    });
});
