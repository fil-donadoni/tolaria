// Unit tests for the smoke generator's `moveZone` of `$source` (issue #11707):
// an ability that moves its own card — a self-bounce, a self-to-library, a
// self-reanimation from the graveyard. The generator seeds the source where it
// is at resolution (the battlefield, or its owner's graveyard or hand when the
// ability functions from there, CR 113.6b), resolves the move through the real stack,
// and asserts the card in its destination. Every shape it cannot predict keeps
// the Op's skip. The catalogue sweep that runs these plans over real cards is
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    abilityHost,
    activatedAbilitySourceZone,
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    planSmokeTest,
    type Plan,
    type SmokeHost,
} from "../scenarioGenerator";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;

const CREATURE = {
    types: ["Creature" as const],
    subtypes: ["Spirit"],
    power: 2,
    toughness: 2,
};
const ARTIFACT = { types: ["Artifact" as const] };
const LAND = { types: ["Land" as const] };

/** The source on the battlefield as the ability resolves (an activated
 *  ability, which announces its X). */
const ON_BATTLEFIELD = (kind: Parameters<typeof abilityHost>[0]): SmokeHost =>
    abilityHost(kind, true, true);

/** The source's card in its owner's graveyard as the ability resolves — one
 *  activated from there (CR 113.6b). */
const IN_GRAVEYARD = (kind: Parameters<typeof abilityHost>[0]): SmokeHost =>
    abilityHost(kind, false, true, undefined, undefined, "graveyard");

/** The source's card in its owner's hand as the ability resolves — one
 *  activated from there without discarding it (CR 113.6b). */
const IN_HAND = (kind: Parameters<typeof abilityHost>[0]): SmokeHost =>
    abilityHost(kind, false, true, undefined, undefined, "hand");

function move(fields: Record<string, unknown>): EffectOp {
    return {
        op: "moveZone",
        target: { ref: "$source" },
        ...fields,
    } as EffectOp;
}

function runPlan(effects: EffectOp[], host: SmokeHost): RunPlan {
    const plan = planSmokeTest(effects, host);
    if (plan.kind !== "run") throw new Error(plan.reason);
    return plan;
}

/** Pushes `effects` as an activated ability of the seeded source, under the
 *  id the generator seeded it with — the id `$source` binds to (CR 113.7). */
function pushAbility(plan: RunPlan, effects: EffectOp[], id: string): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { W: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
        activatedAbilities: [
            {
                id: `${id}-ab`,
                oracleText: "smoke",
                cost: {},
                useStack: true,
                effects,
            },
        ],
    });
    plan.scenario.state.stack.push({
        ...makeInstance(id, {
            id: plan.scenario.sourcePermanentId!,
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "stack",
        }),
        castById: CASTER_ID,
        abilityId: `${id}-ab`,
        targets: plan.scenario.targets,
    });
}

function failedAssertions(plan: RunPlan): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

/** A registration id unique to one case: a token definition is registered
 *  once per id, so two cases sharing one would run the first one's script. */
const slug = (label: string): string =>
    label.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const caster = (plan: RunPlan) =>
    plan.scenario.state.players.find((p) => p.id === CASTER_ID)!;

describe("moveZone of the ability's own source (CR 400.7, CR 113.6b)", () => {
    it.each<
        [string, SmokeHost, EffectOp[], "hand" | "library" | "battlefield"]
    >([
        [
            "a battlefield creature returns itself to its owner's hand",
            ON_BATTLEFIELD(CREATURE),
            [move({ to: "hand" })],
            "hand",
        ],
        [
            "a battlefield artifact puts itself on top of its owner's library",
            ON_BATTLEFIELD(ARTIFACT),
            [move({ to: "library-top" })],
            "library",
        ],
        [
            "draw, then the artifact goes to library slot 1",
            ON_BATTLEFIELD(ARTIFACT),
            [
                { op: "draw", player: "controller", count: 1 },
                move({ to: "library", position: 1 }),
            ] as EffectOp[],
            "library",
        ],
        [
            "a graveyard creature card returns itself to the battlefield",
            IN_GRAVEYARD(CREATURE),
            [move({ to: "battlefield" })],
            "battlefield",
        ],
        [
            "a graveyard creature card returns itself to the battlefield tapped",
            IN_GRAVEYARD(CREATURE),
            [move({ to: "battlefield", tapped: true })],
            "battlefield",
        ],
        [
            "a graveyard card returns itself to its owner's hand",
            IN_GRAVEYARD(CREATURE),
            [move({ from: "graveyard", to: "hand" })],
            "hand",
        ],
        [
            "a land card in hand puts itself onto the battlefield",
            IN_HAND(LAND),
            [move({ from: "hand", to: "battlefield" })],
            "battlefield",
        ],
        [
            "a creature card in hand puts itself onto the battlefield tapped",
            IN_HAND(CREATURE),
            [move({ from: "hand", to: "battlefield", tapped: true })],
            "battlefield",
        ],
    ])("%s — runs and asserts the move", (_label, host, effects, zone) => {
        const plan = runPlan(effects, host);
        const id = plan.scenario.sourcePermanentId!;
        expect(id).toBeDefined();
        // Before resolution the move has not happened, so the assertion bites.
        expect(failedAssertions(plan).length).toBeGreaterThan(0);
        pushAbility(plan, effects, `gen-source-move-${slug(_label)}`);
        resolveTopOfStack(plan.scenario.state);
        expect(failedAssertions(plan)).toEqual([]);
        expect(caster(plan)[zone].some((c) => c.id === id)).toBe(true);
    });

    it("the library slot is asserted, not merely the library", () => {
        // A draw first, so the library holds cards for the slot to sit among.
        const effects = [
            { op: "draw", player: "controller", count: 1 },
            move({ to: "library", position: "bottom" }),
        ] as EffectOp[];
        const plan = runPlan(effects, ON_BATTLEFIELD(ARTIFACT));
        pushAbility(plan, effects, "gen-source-move-bottom");
        resolveTopOfStack(plan.scenario.state);
        expect(failedAssertions(plan)).toEqual([]);
        // Moved to the top instead, the same assertion reds.
        const library = caster(plan).library;
        expect(library.length).toBeGreaterThan(1);
        library.unshift(library.pop()!);
        expect(failedAssertions(plan).length).toBeGreaterThan(0);
    });

    it.each<[string, SmokeHost, EffectOp[]]>([
        [
            "a later Op reads the moved source",
            ON_BATTLEFIELD(CREATURE),
            [
                move({ to: "hand" }),
                { op: "tapUntap", action: "tap", target: { ref: "$source" } },
            ] as EffectOp[],
        ],
        [
            "a later Op reads a field of the moved source",
            IN_GRAVEYARD(CREATURE),
            [
                move({ to: "battlefield" }),
                {
                    op: "draw",
                    player: "controller",
                    count: {
                        counters: { of: { ref: "$source" }, type: "+1/+1" },
                    },
                },
            ] as EffectOp[],
        ],
        [
            "the move binds the moved object for a later Op",
            ON_BATTLEFIELD(CREATURE),
            [move({ to: "hand", bind: "$moved" })],
        ],
        [
            "the source moves twice",
            ON_BATTLEFIELD(CREATURE),
            [move({ to: "hand" }), move({ to: "hand" })],
        ],
        [
            "a battlefield source goes to exile (that is the exile Op)",
            ON_BATTLEFIELD(CREATURE),
            [move({ to: "exile" })],
        ],
        [
            "a graveyard source goes to its library",
            IN_GRAVEYARD(CREATURE),
            [move({ to: "library" })],
        ],
        [
            "a graveyard source enters as something else",
            IN_GRAVEYARD(CREATURE),
            [
                move({
                    from: "graveyard",
                    to: "battlefield",
                    entersAs: { types: ["Enchantment"], subtypes: [] },
                }),
            ],
        ],
        [
            "the source's zone at resolution is unknown",
            abilityHost(CREATURE, false, true),
            [move({ to: "battlefield" })],
        ],
        [
            "a hand source enters attacking (ninjutsu)",
            IN_HAND(CREATURE),
            [
                move({
                    from: "hand",
                    to: "battlefield",
                    tapped: true,
                    attacking: true,
                }),
            ],
        ],
        [
            "a hand source whose script does not declare the hand",
            IN_HAND(LAND),
            [move({ to: "battlefield" })],
        ],
        [
            "a hand source is declared to come from a graveyard",
            IN_HAND(LAND),
            [move({ from: "graveyard", to: "battlefield" })],
        ],
        [
            "a graveyard source is declared to come from a hand",
            IN_GRAVEYARD(CREATURE),
            [move({ from: "hand", to: "battlefield" })],
        ],
        [
            "another Op reads the hand the source sits in",
            IN_HAND(LAND),
            [
                { op: "draw", player: "controller", count: 1 },
                move({ from: "hand", to: "battlefield" }),
            ] as EffectOp[],
        ],
    ])("%s — keeps the moveZone skip", (_label, host, effects) => {
        const plan = planSmokeTest(effects, host);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(
            plan.skips.some(
                (s) =>
                    s.op?.op === "moveZone" &&
                    s.code === "unmodelled-object-or-zone"
            )
        ).toBe(true);
    });

    it("a graveyard flag on a source still on the battlefield is ignored", () => {
        const host = abilityHost(
            CREATURE,
            true,
            true,
            undefined,
            undefined,
            "graveyard"
        );
        expect(host.site === "ability" && host.source.resolvesFrom).toBe(
            undefined
        );
    });

    it("reads the zone an activated ability's card resolves from off its flags", () => {
        expect(activatedAbilitySourceZone({})).toBe(undefined);
        expect(
            activatedAbilitySourceZone({ activateFromGraveyard: true })
        ).toBe("graveyard");
        expect(activatedAbilitySourceZone({ activateFromHand: true })).toBe(
            "hand"
        );
        // Both zones: nothing says which one the card is in.
        expect(
            activatedAbilitySourceZone({
                activateFromGraveyard: true,
                activateFromHand: true,
            })
        ).toBe(undefined);
        // CR 702.29a — Cycling discards its own card as a cost.
        expect(
            activatedAbilitySourceZone({
                activateFromHand: true,
                cost: { discardThis: true },
            })
        ).toBe(undefined);
    });
});
