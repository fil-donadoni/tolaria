// Unit tests for the smoke generator's zone-card picks (issue #11705): a
// `choice` of kind `search-library`, `choose-hand-card` or
// `choose-graveyard-card` whose picks one `moveZone` moves — tutors, fetches,
// put-from-hand, regrowth. The generator seeds the chooser's zone, answers the
// choice through the real submit path, and asserts the move; every shape it
// cannot size keeps its skip. The catalogue sweep that runs these plans over
// real cards is `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { getDefinition, registerTokenDefinition } from "../../../cards";
import {
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    OPPONENT_ID,
    planSmokeTest,
    type Plan,
} from "../scenarioGenerator";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";
import { resolveAnsweringChoices } from "../../../cards/__tests__/smokeChoices.helper";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;
type Zone = "library" | "hand" | "graveyard";

const KIND_OF: Record<Zone, string> = {
    library: "search-library",
    hand: "choose-hand-card",
    graveyard: "choose-graveyard-card",
};

/** A zone-card pick, then the move of its picks — the shape under test. */
function pickThenMove(
    zone: Zone,
    choice: Record<string, unknown> = {},
    move: Record<string, unknown> = {}
): EffectOp[] {
    return [
        {
            op: "choice",
            kind: KIND_OF[zone],
            player: "controller",
            zone,
            count: 1,
            prompt: "Choose a card.",
            bind: "$picked",
            ...choice,
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: "controller",
            from: zone,
            to: "hand",
            ...move,
        },
    ] as EffectOp[];
}

const SHUFFLE = {
    op: "libraryLook",
    action: "shuffle",
    player: "controller",
} as EffectOp;

function runPlan(effects: EffectOp[]): RunPlan {
    const plan = planSmokeTest(effects);
    if (plan.kind !== "run") throw new Error(plan.reason);
    return plan;
}

function pushSpell(plan: RunPlan, effects: EffectOp[], id: string): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        effects,
    });
    plan.scenario.state.stack.push({
        ...makeInstance(id, {
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "hand",
        }),
        castById: CASTER_ID,
        targets: plan.scenario.targets,
    });
}

function failedAssertions(plan: RunPlan): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

const playerOf = (plan: RunPlan, id: string) =>
    plan.scenario.state.players.find((p) => p.id === id)!;

describe("a zone-card pick moved by moveZone (CR 701.23a, CR 608.2d, CR 400.7)", () => {
    it.each<[string, EffectOp[]]>([
        [
            "a tutor to hand, then shuffle",
            [...pickThenMove("library"), SHUFFLE],
        ],
        [
            "a basic land fetched onto the battlefield tapped, then shuffle",
            [
                ...pickThenMove(
                    "library",
                    {
                        filter: { type: "Land", supertype: "Basic" },
                        count: { min: 0, max: 1 },
                    },
                    { to: "battlefield", tapped: true }
                ),
                SHUFFLE,
            ],
        ],
        [
            "a tutor to the top of the library",
            pickThenMove("library", {}, { to: "library-top" }),
        ],
        [
            "a tutor to the top of the library after the shuffle",
            [
                pickThenMove("library")[0]!,
                SHUFFLE,
                { ...pickThenMove("library")[1]!, to: "library-top" },
            ] as EffectOp[],
        ],
        [
            "a search for any number of cards exiled and linked",
            [
                ...pickThenMove(
                    "library",
                    {
                        filter: { type: "Creature" },
                        count: { min: 0, max: Number.MAX_SAFE_INTEGER },
                    },
                    { to: "exile", linkToSource: true }
                ),
                SHUFFLE,
            ],
        ],
        [
            "a card searched into the graveyard",
            [...pickThenMove("library", {}, { to: "graveyard" }), SHUFFLE],
        ],
        [
            "a Goblin permanent card put from hand onto the battlefield",
            pickThenMove(
                "hand",
                {
                    filter: {
                        subtype: "Goblin",
                        excludeType: ["Instant", "Sorcery"],
                    },
                    count: { min: 0, max: 1 },
                },
                { to: "battlefield" }
            ),
        ],
        [
            "a card returned from the graveyard to hand",
            pickThenMove("graveyard", { count: { min: 0, max: 1 } }),
        ],
        [
            "a creature card returned from the graveyard to the battlefield",
            pickThenMove(
                "graveyard",
                { filter: { type: "Creature" } },
                { to: "battlefield" }
            ),
        ],
    ])(
        "with %s, the answered picks move and the rest stay",
        (name, effects) => {
            const plan = runPlan(effects);
            expect(plan.assertions.map((a) => a.label)).toContainEqual(
                expect.stringMatching(/^moveZone puts \d chosen card/)
            );
            expect(failedAssertions(plan)).not.toEqual([]);
            pushSpell(plan, effects, `gen-zone-${name.replace(/\W/g, "")}`);
            resolveAnsweringChoices(plan.scenario.state, plan.scenario);
            expect(plan.scenario.state.pendingChoices).toBeUndefined();
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    it("seeds a card the filter refuses on top, then answerCount + 1 matching cards, answering the last ones", () => {
        const plan = runPlan(
            pickThenMove("library", {
                filter: { type: "Land", supertype: "Basic" },
                count: { min: 0, max: 3 },
            })
        );
        const seeded = plan.scenario.zonePicks?.["$picked"];
        const answer = plan.scenario.choiceAnswers?.["$picked"];
        expect(seeded?.decoyId).toBeDefined();
        expect(answer?.candidateIds).toHaveLength(3);
        expect(answer?.picks).toEqual(answer?.candidateIds.slice(1));
        expect(seeded?.picks).toEqual(answer?.picks);
        expect(seeded?.leftoverIds).toEqual(answer?.candidateIds.slice(0, 1));
        expect(playerOf(plan, CASTER_ID).library.map((c) => c.id)).toEqual([
            seeded!.decoyId,
            ...answer!.candidateIds,
        ]);
        const library = playerOf(plan, CASTER_ID).library;
        const supertypesOf = (index: number) =>
            getDefinition(String(library[index]!.card.id)).supertypes ?? [];
        expect(supertypesOf(0)).not.toContain("Basic");
        expect(supertypesOf(1)).toEqual(["Basic"]);
        expect(library.slice(1).every((c) => c.types.includes("Land"))).toBe(
            true
        );
    });

    it("an unfiltered pick seeds no decoy: every card in the zone is a candidate", () => {
        const plan = runPlan(pickThenMove("graveyard"));
        expect(plan.scenario.zonePicks?.["$picked"]?.decoyId).toBe(undefined);
        expect(playerOf(plan, CASTER_ID).graveyard).toHaveLength(2);
    });

    it("the engine offers the matching cards, never the card the filter refuses", () => {
        const effects = pickThenMove(
            "hand",
            { filter: { subtype: "Goblin" } },
            { to: "battlefield" }
        );
        const plan = runPlan(effects);
        pushSpell(plan, effects, "gen-zone-candidates");
        resolveTopOfStack(plan.scenario.state);
        const head = plan.scenario.state.pendingChoices?.[0];
        expect(head?.candidateIds?.slice().sort()).toEqual(
            plan.scenario.choiceAnswers!["$picked"]!.candidateIds.slice().sort()
        );
    });

    it("a pick of the card left over, not the answered one, fails the assertion", () => {
        const effects = pickThenMove("library");
        const plan = runPlan(effects);
        const answer = plan.scenario.choiceAnswers!["$picked"]!;
        pushSpell(plan, effects, "gen-zone-other-card");
        resolveTopOfStack(plan.scenario.state);
        const head = plan.scenario.state.pendingChoices![0]!;
        applyPendingChoiceSubmit(plan.scenario.state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: answer.candidateIds.filter(
                (id) => !answer.picks.includes(id)
            ),
        });
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("a battlefield arrival under the stated controller is read on that player's board (CR 110.2a)", () => {
        const effects = pickThenMove(
            "library",
            { filter: { type: "Creature" } },
            { to: "battlefield", controller: "opponent" }
        );
        const plan = runPlan(effects);
        pushSpell(plan, effects, "gen-zone-their-control");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        const pick = plan.scenario.zonePicks!["$picked"]!.picks[0]!;
        expect(
            playerOf(plan, OPPONENT_ID).battlefield.map((c) => c.id)
        ).toContain(pick);
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("the shuffle is asserted to keep every card the search left in the library (CR 701.24a)", () => {
        const plan = runPlan([...pickThenMove("library"), SHUFFLE]);
        const shuffle = plan.assertions.find((a) =>
            a.label.startsWith("libraryLook")
        );
        expect(shuffle?.label).toContain("1 card(s) kept");
    });
});

describe("zone-card picks the canned run cannot size keep their skips (issue #11705)", () => {
    const CHOICE_REASON = /^Op "choice" suspends for player input/;
    const MOVE_REASON = /^Op "moveZone" changes zones on an object\/zone/;

    it.each<[string, EffectOp[]]>([
        [
            "another player's zone",
            pickThenMove("graveyard", { zoneOwnerId: "opponent" }),
        ],
        [
            "a computed count ceiling",
            pickThenMove("library", {
                count: {
                    min: 0,
                    max: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                        },
                    },
                },
            }),
        ],
        [
            "a filter clause the seeded card cannot carry",
            pickThenMove("library", {
                filter: { type: "Creature", manaValueAtMost: 2 },
            }),
        ],
        [
            "a mover that binds the card it moved",
            pickThenMove("hand", {}, { to: "battlefield", bind: "$entered" }),
        ],
        [
            "a mover other than the chooser",
            pickThenMove("graveyard", {}, { player: "opponent" }),
        ],
        [
            "a draw beside the pick",
            [
                { op: "draw", player: "controller", count: 1 },
                ...pickThenMove("hand", {}, { to: "battlefield" }),
            ] as EffectOp[],
        ],
        [
            "the pick moved twice",
            [
                ...pickThenMove("graveyard"),
                pickThenMove("graveyard", {}, { to: "exile" })[1]!,
            ],
        ],
    ])("with %s", (_name, effects) => {
        const plan = planSmokeTest(effects);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        const reasons = plan.skips.map((s) => s.reason);
        expect(reasons).toContainEqual(expect.stringMatching(CHOICE_REASON));
        expect(reasons).toContainEqual(expect.stringMatching(MOVE_REASON));
    });

    it("a pick nothing moves keeps the choice's skip", () => {
        const plan = planSmokeTest([pickThenMove("library")[0]!]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.reason)).toEqual([
            expect.stringMatching(CHOICE_REASON),
        ]);
    });

    it.each<[string, EffectOp[]]>([
        ["a shuffle with no search", [SHUFFLE]],
        [
            "a shuffle of another player's library",
            [
                ...pickThenMove("library"),
                { ...SHUFFLE, player: "opponent" } as EffectOp,
            ],
        ],
        [
            "a look at the top of the library",
            [
                {
                    op: "libraryLook",
                    action: "look",
                    player: "controller",
                    count: 3,
                } as EffectOp,
            ],
        ],
    ])("%s keeps libraryLook's randomness skip", (_name, effects) => {
        const plan = planSmokeTest(effects);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.filter((s) => s.op?.op === "libraryLook")).toEqual([
            expect.objectContaining({
                code: "randomness",
                reason: expect.stringMatching(/^Op "libraryLook" shuffles/),
            }),
        ]);
    });

    it("a failed pick raises its shuffle's skip back at its own position", () => {
        const effects = [
            pickThenMove("library")[0]!,
            SHUFFLE,
            { op: "draw", player: "controller", count: 1 } as EffectOp,
            pickThenMove("library")[1]!,
        ];
        const plan = planSmokeTest(effects);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.op?.op)).toEqual([
            "choice",
            "libraryLook",
            "moveZone",
        ]);
    });
});
