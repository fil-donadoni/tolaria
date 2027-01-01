// A `{ target: n }` player whose requirement says "target opponent" is the
// opponent for every valuer that asks `isSelf` (CR 601.2c, issue #15344).

import { describe, it, expect } from "vitest";
import type {
    CardDefinition,
    EffectOp,
    ExpandedCardDefinition,
    TargetRequirement,
} from "../../../cards/types";
import {
    dslEtbAbilityInFlightValue,
    dslLatentAbilityScriptOpValue,
    dslSelfConsumingOption,
    dslSpellScriptOpValue,
    rankModeListsByScriptValue,
} from "../cardScriptValue";
import { contextFreeGrounding } from "../grounding";
import { withAnnouncedOpponents } from "../targetSlots";
import { valueEffectScript } from "../opValuers";
import { dslLatentPieces, latentValue } from "../../cardValue";

const ANY_PLAYER: TargetRequirement = { type: "player", count: 1 };
const OPPONENT: TargetRequirement = { ...ANY_PLAYER, controller: "opponent" };
const SLOT = { target: 0 } as const;

const TOKENS: EffectOp = {
    op: "createToken",
    token: {
        name: "Bear",
        types: ["Creature"],
        subtypes: ["Bear"],
        colors: ["G"],
        power: 2,
        toughness: 2,
    },
    controller: SLOT,
    count: 2,
};

function spell(
    effects: EffectOp[],
    targetRequirement?: TargetRequirement,
    extra: Partial<CardDefinition> = {}
): CardDefinition {
    return {
        id: "test-target-slot",
        name: "Test Target Slot",
        manaCost: { generic: 2 },
        types: ["Sorcery"],
        effects,
        targetRequirement,
        ...extra,
    } as CardDefinition;
}

const spellPoints = (...args: Parameters<typeof spell>) =>
    dslSpellScriptOpValue(spell(...args))?.points ?? NaN;

const etb = (targetRequirement: TargetRequirement) =>
    ({
        ...spell([]),
        types: ["Creature"],
        effects: undefined,
        triggeredAbilities: [
            {
                id: "enters",
                oracleText: "When this creature enters, …",
                event: "PERMANENT_ENTERED",
                head: { kind: "entered", scope: "self" },
                matches: () => true,
                targetRequirement,
                effects: [TOKENS],
            },
        ],
    }) as unknown as ExpandedCardDefinition;

describe("a player slot confined to opponents reads as the opponent (CR 601.2c)", () => {
    it("tokens for a target opponent cost the caster what a target player gains", () => {
        const gift = spellPoints([TOKENS], ANY_PLAYER);
        expect(gift).toBe(valueEffectScript([TOKENS]).points);
        expect(gift).toBeGreaterThan(0);
        expect(spellPoints([TOKENS], OPPONENT)).toBe(-gift);
    });

    it.each<[string, EffectOp]>([
        ["draw", { op: "draw", player: SLOT, count: 2 }],
        ["gainLife", { op: "gainLife", player: SLOT, amount: 4 }],
        [
            "addPlayerCounter",
            {
                op: "addPlayerCounter",
                player: SLOT,
                counter: "energy",
                amount: 2,
            },
        ],
        [
            "exileTopOfLibrary",
            { op: "exileTopOfLibrary", player: SLOT, count: 2 },
        ],
        [
            "grantExtraLandDrops",
            { op: "grantExtraLandDrops", player: SLOT, count: 1 },
        ] as [string, EffectOp],
        [
            "scryReorder",
            { op: "scryReorder", player: SLOT, count: 2 } as EffectOp,
        ],
    ])("%s, which assumes the caster, flips its sign", (_name, op) => {
        const assumed = spellPoints([op], ANY_PLAYER);
        expect(assumed).not.toBe(0);
        expect(spellPoints([op], OPPONENT)).toBe(-assumed);
    });

    it("a valuer that already assumes the opponent is unchanged", () => {
        const drain: EffectOp = { op: "loseLife", player: SLOT, amount: 3 };
        expect(spellPoints([drain], OPPONENT)).toBe(
            spellPoints([drain], ANY_PLAYER)
        );
    });

    it("reads the slot's own requirement group", () => {
        const second: EffectOp = { ...TOKENS, controller: { target: 1 } };
        const additional = { additionalTargetRequirements: [OPPONENT] };
        expect(spellPoints([second], ANY_PLAYER, additional)).toBeLessThan(0);
        expect(spellPoints([TOKENS], ANY_PLAYER, additional)).toBeGreaterThan(
            0
        );
    });

    it("an ETB Ability reads it in hand and in flight", () => {
        expect(
            dslLatentAbilityScriptOpValue(etb(ANY_PLAYER))?.points
        ).toBeGreaterThan(0);
        expect(
            dslLatentAbilityScriptOpValue(etb(OPPONENT))?.points
        ).toBeLessThan(0);
        expect(
            dslEtbAbilityInFlightValue(etb(ANY_PLAYER), "enters")
        ).toBeGreaterThan(0);
        expect(
            dslEtbAbilityInFlightValue(etb(OPPONENT), "enters")
        ).toBeLessThan(0);
    });

    it("a mode reads the requirement it declares (CR 700.2c)", () => {
        const mode = (id: string, targetRequirement: TargetRequirement) => ({
            id,
            label: id,
            oracleText: id,
            targetRequirement,
            effects: [TOKENS],
        });
        const theirs = mode("theirs", OPPONENT);
        const yours = mode("yours", ANY_PLAYER);
        expect(
            spellPoints([], undefined, { effects: undefined, modes: [theirs] })
        ).toBeLessThan(0);
        expect(
            rankModeListsByScriptValue(
                [theirs, yours],
                [["theirs"], ["yours"]]
            )[0]
        ).toEqual(["yours"]);
    });

    it("a reflexive trigger's slot is the one IT announces (CR 603.3d)", () => {
        const reflexive = (targetRequirement: TargetRequirement): EffectOp => ({
            op: "reflexiveTrigger",
            oracleText: "When you do, …",
            targetRequirement,
            effects: [TOKENS],
        });
        expect(spellPoints([reflexive(OPPONENT)], ANY_PLAYER)).toBeLessThan(0);
        expect(spellPoints([reflexive(ANY_PLAYER)], OPPONENT)).toBeGreaterThan(
            0
        );
    });

    it("a delayed trigger's slot is the one IT announces (CR 603.3d)", () => {
        const delayed = (targetRequirement: TargetRequirement): EffectOp => ({
            op: "delayedTrigger",
            timing: "until-end-of-your-next-turn-spell-cast",
            oracleText: "Whenever you cast a spell, …",
            targetRequirement,
            effects: [TOKENS],
        });
        expect(spellPoints([delayed(OPPONENT)], ANY_PLAYER)).toBeLessThan(0);
        expect(spellPoints([delayed(ANY_PLAYER)], OPPONENT)).toBeGreaterThan(0);
    });

    it("a self-consuming option reads it: a gift to the opponent is no option", () => {
        const relic = (targetRequirement: TargetRequirement) =>
            spell([], undefined, {
                types: ["Artifact"],
                effects: undefined,
                activatedAbilities: [
                    {
                        id: "gift",
                        oracleText: "Sacrifice this artifact: …",
                        cost: { sacrifice: true },
                        useStack: true,
                        targetRequirement,
                        effects: [TOKENS],
                    },
                ],
            });
        expect(
            dslSelfConsumingOption(relic(ANY_PLAYER))?.ceiling
        ).toBeGreaterThan(0);
        expect(dslSelfConsumingOption(relic(OPPONENT))).toBeUndefined();
    });

    it("leaves the grounding alone when no slot is confined", () => {
        const ctx = contextFreeGrounding();
        expect(
            withAnnouncedOpponents(ctx, { targetRequirement: ANY_PLAYER })
        ).toBe(ctx);
    });

    it("a creature whose drawback outweighs its body is worth nothing in hand, never a debt", () => {
        const def = etb(OPPONENT);
        const { dslAbilityValue } = dslLatentPieces(def);
        const body = {
            isCreature: true,
            power: 1,
            toughness: 1,
            manaValue: 2,
            staticAbilities: [],
        };
        const bare = latentValue(body);
        expect(bare).toBeGreaterThan(0);
        expect(bare + (dslAbilityValue ?? 0)).toBeLessThan(0);
        expect(latentValue({ ...body, dslAbilityValue })).toBe(0);
    });
});
