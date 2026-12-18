import { describe, it, expect } from "vitest";
import { buildPreviewBody } from "../preview-body";
import { getCardByName } from "@convex/cards/catalogue";
import {
    tokenDefinitionId,
    registerTokenDefinition,
} from "@convex/cards/registry";
import {
    SPIRIT_SPIRITS_ONLY_COMBAT_TOKEN,
    constructArtifactsYouControlToken,
} from "@convex/cards/sharedTokens";
import { TETRAVITE_TOKEN } from "@convex/cards/sets/atq/colorless.cards";
import { TOKEN_STATIC_EFFECT_TEXT } from "@convex/cards/tokenStaticEffects";
import type { EffectTokenSpec, TokenSpec } from "@convex/cards/types";
import type { CardInstance } from "~/types/game";

// Issue #12511 — a token has no `oracleText`, so the preview's structured view
// used to drop every ability that is not a keyword/activated/triggered row.

function findToken(node: unknown, name: string): TokenSpec | undefined {
    if (!node || typeof node !== "object") return undefined;
    const rec = node as Record<string, unknown>;
    if (rec.name === name && Array.isArray(rec.types))
        return rec as unknown as TokenSpec;
    for (const v of Object.values(rec)) {
        const hit = findToken(v, name);
        if (hit) return hit;
    }
    return undefined;
}

function producerToken(card: string, token: string): TokenSpec {
    const spec = findToken(getCardByName(card), token);
    if (!spec) throw new Error(`${token} not found on ${card}`);
    return spec;
}

function lines(
    effectSpec: TokenSpec | EffectTokenSpec,
    instance?: Partial<CardInstance>
): string[] {
    const spec = effectSpec as TokenSpec;
    const id = tokenDefinitionId(spec);
    const body = buildPreviewBody(
        id,
        instance ? ({ card: { id }, ...instance } as CardInstance) : undefined
    );
    return [
        ...body.bodyAbilities.keywords.map((k) => k.name),
        ...body.bodyAbilities.statics.map((s) => s.oracleText),
    ];
}

const SPIRIT_LINE =
    "This token can't block or be blocked by non-Spirit creatures.";

describe("token preview states every ability (issue #12511)", () => {
    it("Spirit: one line for two static effect keys", () => {
        expect(lines(SPIRIT_SPIRITS_ONLY_COMBAT_TOKEN)).toEqual([SPIRIT_LINE]);
    });
    it("Drone: flying plus the block restriction", () => {
        expect(lines(producerToken("Pinnacle Emissary", "Drone"))).toEqual([
            "flying",
            "This token can block only creatures with flying.",
        ]);
    });
    it("Tetravite: flying plus can't be enchanted", () => {
        expect(lines(TETRAVITE_TOKEN)).toEqual([
            "flying",
            "This token can't be enchanted.",
        ]);
    });
    it("Construct: the artifacts-you-control bonus", () => {
        expect(lines(constructArtifactsYouControlToken("x"))).toEqual([
            "This token gets +1/+1 for each artifact you control.",
        ]);
    });
    it("Pilot: the crew rider", () => {
        expect(
            lines(producerToken("Shorikai, Genesis Engine", "Pilot"))
        ).toEqual([
            "This token crews Vehicles as though its power were 2 greater.",
        ]);
    });
    it("a keywords-only token is unchanged (no static line)", () => {
        const thopter: TokenSpec = {
            name: "Thopter",
            types: ["Artifact", "Creature"],
            subtypes: ["Thopter"],
            power: 1,
            toughness: 1,
            staticAbilities: ["flying"],
        };
        expect(lines(thopter)).toEqual(["flying"]);
    });
    it("a registered definition prints the same lines as the cold decode", () => {
        const spec = SPIRIT_SPIRITS_ONLY_COMBAT_TOKEN as TokenSpec;
        const cold = lines(spec);
        registerTokenDefinition({
            id: tokenDefinitionId(spec),
            name: spec.name,
            rarity: "common",
            types: spec.types.slice(),
            power: spec.power,
            toughness: spec.toughness,
        } as never);
        expect(lines(spec)).toEqual(cold);
    });
    it("lines render as lost under a loses-all-abilities effect", () => {
        const id = tokenDefinitionId(
            SPIRIT_SPIRITS_ONLY_COMBAT_TOKEN as TokenSpec
        );
        const body = buildPreviewBody(id, {
            card: { id },
            abilitiesSuppressedBy: [{ sourceId: "moon", seq: 1 }],
        } as unknown as CardInstance);
        expect(body.bodyAbilities.statics).toEqual([
            { oracleText: SPIRIT_LINE, state: "lost" },
        ]);
    });
    it("every token static effect key has display text", () => {
        for (const text of Object.values(TOKEN_STATIC_EFFECT_TEXT))
            expect(text.length).toBeGreaterThan(0);
    });
});
