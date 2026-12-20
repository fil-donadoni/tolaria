// Four script forms the canned smoke scenario runs (issue #13653): attaching
// one announced Equipment to an announced creature, a per-member pump plus
// keyword grant, a token copy of the source, and a board count read after a
// mill-and-pick. The catalogue sweep that resolves every such card lives in
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp, TargetRequirement } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    announcesEquipmentThenCreature,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
    planSmokeTest,
    SPELL_HOST,
    type SmokeHost,
} from "../scenarioGenerator";

registerTokenDefinition(FILLER_CARD_DEFINITION);

const creatureHost: SmokeHost = {
    site: "ability",
    source: {
        types: ["Creature"],
        subtypes: ["Rat"],
        power: 4,
        toughness: 3,
        onBattlefieldAtResolution: true,
    },
    xAnnounced: false,
};

const labelsOf = (effects: EffectOp[], host: SmokeHost): string => {
    const plan = planSmokeTest(effects, host);
    return plan.kind === "run"
        ? plan.assertions.map((a) => a.label).join("|")
        : `skip: ${plan.reason}`;
};

describe("attach an announced Equipment to an announced creature (CR 701.3a)", () => {
    const equipment: TargetRequirement = {
        type: "Artifact",
        count: 1,
        controller: "you",
        subtypeFilter: "Equipment",
    };
    const creature: TargetRequirement = {
        type: "Creature",
        count: { min: 0, max: 1 },
        controller: "you",
    };
    const effects: EffectOp[] = [
        { op: "attach", target: { target: 1 }, attachment: { target: 0 } },
    ];

    it("reads the pair off the two requirements", () => {
        expect(announcesEquipmentThenCreature(equipment, [creature])).toBe(
            true
        );
        expect(
            announcesEquipmentThenCreature(equipment, [
                { ...creature, controller: undefined },
            ])
        ).toBe(false);
        expect(
            announcesEquipmentThenCreature(
                { ...equipment, subtypeFilter: undefined },
                [creature]
            )
        ).toBe(false);
    });

    it("runs at a host announcing the pair, and skips at any other", () => {
        expect(
            labelsOf(effects, {
                ...creatureHost,
                announcesEquipmentThenCreature: true,
            })
        ).toContain("attach gen-tgt-0 to permanent gen-tgt-1");
        expect(labelsOf(effects, creatureHost)).toMatch(/^skip: /);
    });

    it("seeds a real Equipment in the first slot, on the caster's board", () => {
        const plan = planSmokeTest(effects, {
            ...creatureHost,
            announcesEquipmentThenCreature: true,
        });
        if (plan.kind !== "run") throw new Error("expected a run plan");
        const equip = plan.scenario.state.players[0]!.battlefield.find(
            (card) => card.id === "gen-tgt-0"
        );
        expect(equip?.subtypes).toContain("Equipment");
    });
});

describe("per-member pump and keyword grant (CR 613.1f / 613.4c)", () => {
    const body: EffectOp[] = [
        {
            op: "pump",
            target: { ref: "$each" },
            power: 1,
            toughness: 0,
            duration: { phase: "end-of-turn" },
        },
        {
            op: "grantAbility",
            ability: "deathtouch",
            target: { ref: "$each" },
            duration: { phase: "end-of-turn" },
        },
    ];
    const sweep: EffectOp[] = [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                controller: "controller",
                filter: { type: "Creature", subtype: "Bat" },
            },
            effects: body,
        },
    ];

    it("runs both outcomes on every member", () => {
        expect(labelsOf(sweep, SPELL_HOST)).toContain("forEach all hits");
    });
});

describe("token copy of the source (CR 707.2)", () => {
    const effects: EffectOp[] = [
        {
            op: "createTokenCopy",
            source: { ref: "$source" },
            controller: "controller",
            except: { basePower: 1, baseToughness: 1 },
        },
    ];

    it("runs with a creature source and predicts the excepted P/T", () => {
        expect(labelsOf(effects, creatureHost)).toContain(
            "createTokenCopy of $source: one 1/1 token"
        );
    });

    it("skips a source whose own death fired the script (CR 603.10a)", () => {
        expect(
            labelsOf(effects, {
                ...creatureHost,
                triggerEvents: ["CREATURE_DIED"],
            })
        ).toMatch(/^skip: /);
    });

    it("skips with no source permanent", () => {
        expect(labelsOf(effects, SPELL_HOST)).toMatch(/^skip: /);
    });
});

describe("a board count read after mill-and-pick (CR 608.2c)", () => {
    const effects: EffectOp[] = [
        { op: "mill", player: "controller", count: 4, bindAll: "$milled" },
        {
            op: "choice",
            kind: "choose-graveyard-card",
            player: "controller",
            zone: "graveyard",
            candidates: [{ ref: "$milled" }],
            count: { min: 0, max: 1 },
            prompt: "Pick one.",
            bind: "$picked",
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: "controller",
            from: "graveyard",
            to: "hand",
        },
        {
            op: "if",
            predicate: {
                left: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { subtype: "Squirrel" },
                    },
                },
                op: "ge",
                right: 1,
            },
            then: [{ op: "gainLife", player: "controller", amount: 1 }],
            else: [{ op: "gainLife", player: "controller", amount: 2 }],
        },
    ];

    it("runs a branch instead of skipping the whole script", () => {
        const { plans } = planSmokeBranches(effects);
        expect(plans.some((plan) => plan.kind === "run")).toBe(true);
    });
});

describe("a pick from the announced opponent's revealed hand (CR 701.20a)", () => {
    const effects: EffectOp[] = [
        { op: "reveal", player: { target: 0 }, zone: "hand" },
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zoneOwnerId: { target: 0 },
            zone: "hand",
            filter: { excludeType: "Land" },
            count: 1,
            prompt: "Pick one.",
            bind: "$picked",
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: { target: 0 },
            from: "hand",
            to: "exile",
        },
    ];

    it("seeds that hand and asserts the exile", () => {
        expect(labelsOf(effects, SPELL_HOST)).toContain(
            "from player p2's hand to exile"
        );
    });
});
