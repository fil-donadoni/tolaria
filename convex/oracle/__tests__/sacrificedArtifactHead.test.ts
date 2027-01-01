// "Whenever you sacrifice an artifact" (CR 701.21a, 603.10a): the sacrificed
// head narrowed to the Artifact card type (issue #14832).

import { describe, expect, it } from "vitest";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import type { GameEvent, PermanentView } from "../../cards/types";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const biotech = oracleCard({
    name: "Biotech Specialist",
    manaCost: "{R}{G}",
    typeLine: "Creature — Insect Scientist",
    power: "1",
    toughness: "3",
    oracleText:
        'When this creature enters, create a Lander token. (It\'s an artifact with "{2}, {T}, Sacrifice this token: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.")\nWhenever you sacrifice an artifact, this creature deals 2 damage to target opponent.',
});

const LANDER_TOKEN = {
    name: "Lander",
    types: ["Artifact"],
    subtypes: ["Lander"],
    activatedAbilities: [
        {
            id: "lander-token-fetch",
            oracleText:
                "{2}, {T}, Sacrifice this token: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.",
            cost: { mana: { generic: 2 }, sacrifice: true, tap: true },
            useStack: true,
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    bind: "$found",
                    count: { min: 0, max: 1 },
                    filter: { type: "Land", supertype: "Basic" },
                    prompt: "Search your library for a basic land card.",
                },
                {
                    op: "moveZone",
                    player: "controller",
                    cards: { ref: "$found" },
                    from: "library",
                    to: "battlefield",
                    tapped: true,
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: "controller",
                },
            ],
        },
    ],
};

const BIOTECH_DEFINITION = {
    name: "Biotech Specialist",
    manaCost: { R: 1, G: 1 },
    oracleText: biotech.oracleText,
    types: ["Creature"],
    subtypes: ["Insect", "Scientist"],
    power: 1,
    toughness: 3,
    triggerDescriptors: [
        {
            id: "biotech-specialist-trigger",
            oracleText: "When this creature enters, create a Lander token.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "createToken",
                    controller: "controller",
                    token: LANDER_TOKEN,
                },
            ],
        },
        {
            id: "biotech-specialist-trigger-2",
            oracleText:
                "Whenever you sacrifice an artifact, this creature deals 2 damage to target opponent.",
            head: {
                kind: "sacrificed",
                scope: "yours",
                filter: { types: ["Artifact"] },
            },
            targetRequirement: {
                type: "player",
                controller: "opponent",
                count: 1,
            },
            effects: [
                { op: "dealDamage", amount: 2, to: { player: { target: 0 } } },
            ],
        },
    ],
};

function compiled() {
    const outcome = compileCard(biotech);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome;
}

describe("sacrificed head — an artifact", () => {
    it("compiles Biotech Specialist whole", () => {
        const outcome = compiled();
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(BIOTECH_DEFINITION)
        );
    });

    it("fires on an artifact you sacrifice, on no neighbour (CR 701.21a)", () => {
        const spec = compiled().definition.triggerDescriptors![1]!;
        const built = resolveCompiledTrigger(spec);
        const self = {
            instanceId: "src",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Creature"],
        } as unknown as PermanentView;
        const left = (over: Record<string, unknown>): GameEvent =>
            ({
                type: "PERMANENT_LEFT",
                instanceId: "other",
                controllerId: "p1",
                ownerId: "p1",
                types: ["Artifact"],
                toZone: "graveyard",
                cause: "sacrifice",
                ...over,
            }) as unknown as GameEvent;
        expect(built.matches(left({}), self)).toBe(true);
        expect(built.matches(left({ cause: "destroy" }), self)).toBe(false);
        expect(built.matches(left({ types: ["Land"] }), self)).toBe(false);
        expect(
            built.matches(left({ controllerId: "p2", ownerId: "p2" }), self)
        ).toBe(false);
    });

    it("reads 'an artifact or creature' through the shared subject: either type", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                manaCost: "{2}",
                typeLine: "Artifact",
                oracleText:
                    "Whenever you sacrifice an artifact or creature, draw a card.",
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "unparsed")
            expect(outcome.definition.triggerDescriptors?.[0]?.head).toEqual({
                kind: "sacrificed",
                scope: "yours",
                filter: { types: ["Artifact", "Creature"] },
            });
    });
});
