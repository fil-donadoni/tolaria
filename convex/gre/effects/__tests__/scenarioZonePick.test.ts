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
    abilityHost,
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    OPPONENT_ID,
    planSmokeBranches,
    planSmokeTest,
    SMOKE_SKIP_CLASS,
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

function runPlan(
    effects: EffectOp[],
    host?: Parameters<typeof planSmokeTest>[1]
): RunPlan {
    const plan = planSmokeTest(effects, host);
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

/** Pushes `effects` as a triggered ability whose stack item carries the
 *  scenario's seeded firing event (`scenario.triggerEvent`), so a
 *  `$event.<field>` ref reads it. */
function pushTrigger(plan: RunPlan, effects: EffectOp[], id: string): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Enchantment"],
        triggeredAbilities: [
            {
                id: `${id}-tr`,
                oracleText: "smoke",
                event: plan.scenario.triggerEvent!.type,
                matches: () => true,
                effects,
            },
        ],
    });
    const source = makeInstance(id, {
        id: `${id}-src`,
        controllerId: CASTER_ID,
        ownerId: CASTER_ID,
        zone: "battlefield",
    });
    plan.scenario.state.stack.push({
        ...source,
        zone: "stack",
        castById: CASTER_ID,
        triggeredAbilityId: `${id}-tr`,
        triggerSourceId: source.id,
        triggerEvent: plan.scenario.triggerEvent!,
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

    it("a reveal of the search's picks is visibility only: the move stays modelled (CR 701.20a)", () => {
        const [choice, move] = pickThenMove("library");
        const reveal = {
            op: "reveal",
            player: "controller",
            cards: { ref: "$picked" },
        } as EffectOp;
        const plan = runPlan([choice!, reveal, move!, SHUFFLE]);
        expect(
            plan.assertions.some((a) => a.label.startsWith("moveZone"))
        ).toBe(true);
    });
});

describe('a search capped by the firing event\'s amount — "up to that many" (CR 120.3, CR 701.23a)', () => {
    /** "Whenever this creature is dealt damage, you may search your library
     *  for up to that many land cards, put them onto the battlefield tapped,
     *  then shuffle." */
    const upToThatMany: EffectOp[] = [
        ...pickThenMove(
            "library",
            {
                filter: { type: "Land" },
                count: { min: 0, max: { ref: "$event.amount" } },
                bind: "$found",
            },
            { cards: { ref: "$found" }, to: "battlefield", tapped: true }
        ),
        SHUFFLE,
    ];
    const damageTakenHost = abilityHost(
        { types: ["Creature"], subtypes: ["Horror"], power: 6, toughness: 6 },
        true,
        false,
        "DAMAGE_DEALT"
    );

    it("seeds the event's amount and answers the whole ceiling: that many lands plus one left over, and a decoy", () => {
        const plan = runPlan(upToThatMany, damageTakenHost);
        const event = plan.scenario.triggerEvent;
        const amount = event?.type === "DAMAGE_DEALT" ? event.amount : 0;
        expect(amount).toBeGreaterThan(1);
        expect(plan.scenario.eventAmount).toEqual({
            ref: "$event.amount",
            amount,
        });
        const seeded = plan.scenario.zonePicks?.["$found"];
        const answer = plan.scenario.choiceAnswers?.["$found"];
        expect(answer?.picks).toHaveLength(amount);
        expect(answer?.candidateIds).toHaveLength(amount + 1);
        expect(seeded?.leftoverIds).toHaveLength(1);
        expect(seeded?.decoyId).toBeDefined();
        expect(seeded?.to).toBe("battlefield");
    });

    it("the picked lands enter tapped, the rest stay, through the real submit path", () => {
        const plan = runPlan(upToThatMany, damageTakenHost);
        expect(failedAssertions(plan)).not.toEqual([]);
        pushTrigger(plan, upToThatMany, "gen-zone-up-to-that-many");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(plan.scenario.state.pendingChoices).toBeUndefined();
        expect(failedAssertions(plan)).toEqual([]);
        const picks = plan.scenario.zonePicks!["$found"]!.picks;
        const board = playerOf(plan, CASTER_ID).battlefield;
        expect(
            picks.map((id) => board.find((c) => c.id === id)?.isTapped)
        ).toEqual(picks.map(() => true));
    });

    it("an untapped arrival fails the tapped move's assertion", () => {
        const untapped = upToThatMany.map((op) =>
            op.op === "moveZone" ? ({ ...op, tapped: false } as EffectOp) : op
        );
        const plan = runPlan(upToThatMany, damageTakenHost);
        pushTrigger(plan, untapped, "gen-zone-up-to-that-many-untapped");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(failedAssertions(plan)).toEqual([
            expect.stringMatching(/^moveZone puts \d chosen card/),
        ]);
    });

    it.each<[string, ReturnType<typeof abilityHost> | undefined]>([
        // A spell's stack item carries no firing event to read.
        ["a spell", undefined],
        // An activated ability's item carries none either.
        [
            "an activated ability",
            abilityHost({ types: ["Creature"] }, true, true),
        ],
        // No builder puts a number in this event's `amount`.
        [
            "a trigger with no amount builder",
            abilityHost({ types: ["Creature"] }, true, false, "CREATURE_DIED"),
        ],
    ])(
        "at %s, the ceiling sizes nothing: the choice keeps its skip",
        (_name, host) => {
            const plan = planSmokeTest(upToThatMany, host);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") return;
            expect(plan.skips.map((s) => s.op?.op)).toContain("choice");
        }
    );

    it("a minimum above the seeded amount sizes nothing", () => {
        const effects = upToThatMany.map((op) =>
            op.op === "choice"
                ? ({
                      ...op,
                      count: { min: 99, max: { ref: "$event.amount" } },
                  } as EffectOp)
                : op
        );
        const plan = planSmokeTest(effects, damageTakenHost);
        expect(plan.kind).toBe("skip");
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

describe('an any-filter search — "a basic land card or Planet card" (CR 701.23a)', () => {
    /** "Search your library for a basic land card or Planet card, put it onto
     *  the battlefield tapped, then shuffle." */
    const basicOrPlanet: EffectOp[] = [
        ...pickThenMove(
            "library",
            {
                filter: {
                    any: [
                        { type: "Land", supertype: "Basic" },
                        { subtype: "Planet" },
                    ],
                },
                count: { min: 0, max: 1 },
            },
            { to: "battlefield", tapped: true }
        ),
        SHUFFLE,
    ];

    it("seeds a decoy no clause admits, then one card per clause, answering the last", () => {
        const plan = runPlan(basicOrPlanet);
        const seeded = plan.scenario.zonePicks?.["$picked"];
        const answer = plan.scenario.choiceAnswers?.["$picked"];
        expect(answer?.candidateIds).toHaveLength(2);
        expect(answer?.picks).toEqual(answer?.candidateIds.slice(1));
        expect(seeded?.leftoverIds).toEqual(answer?.candidateIds.slice(0, 1));
        const library = playerOf(plan, CASTER_ID).library;
        expect(library.map((c) => c.id)).toEqual([
            seeded!.decoyId,
            ...answer!.candidateIds,
        ]);
        const [decoy, basic, planet] = library.map((c) =>
            getDefinition(String(c.card.id))
        );
        expect(decoy?.supertypes ?? []).not.toContain("Basic");
        expect(decoy?.subtypes).not.toContain("Planet");
        expect(basic?.types).toContain("Land");
        expect(basic?.supertypes).toEqual(["Basic"]);
        expect(planet?.subtypes).toContain("Planet");
    });

    it("the engine offers a card of every clause, never the decoy", () => {
        const plan = runPlan(basicOrPlanet);
        pushSpell(plan, basicOrPlanet, "gen-zone-any-candidates");
        resolveTopOfStack(plan.scenario.state);
        const head = plan.scenario.state.pendingChoices?.[0];
        expect(head?.candidateIds?.slice().sort()).toEqual(
            plan.scenario.choiceAnswers!["$picked"]!.candidateIds.slice().sort()
        );
    });

    it("the picked card enters tapped and the rest stay, through the real submit path", () => {
        const plan = runPlan(basicOrPlanet);
        pushSpell(plan, basicOrPlanet, "gen-zone-any-run");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(plan.scenario.state.pendingChoices).toBeUndefined();
        expect(failedAssertions(plan)).toEqual([]);
    });

    it.each<[string, unknown[]]>([
        ["a clause admitting every card", [{ type: "Land" }, {}]],
        [
            "clauses that together admit every card type",
            [{ type: "Land" }, { excludeType: "Land" }],
        ],
        ["a clause the seeded card cannot be built for", [{ name: "Island" }]],
        ["no clause", []],
    ])("%s keeps the choice's skip", (_name, any) => {
        const plan = planSmokeTest(
            pickThenMove("library", { filter: { any } })
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.op?.op)).toContain("choice");
    });
});

describe('sacrifice any number of lands, then search for "up to that many" (CR 701.21a, CR 701.23a)', () => {
    /** "Sacrifice any number of lands. Search your library for up to that
     *  many land cards, put them onto the battlefield tapped, then shuffle." */
    const sacrificeThenSearch: EffectOp[] = [
        {
            op: "choice",
            kind: "choose-permanents",
            player: "controller",
            zone: "battlefield",
            filter: { type: "Land" },
            count: { min: 0, max: Number.MAX_SAFE_INTEGER },
            prompt: "Sacrifice any number of lands.",
            bind: "$sacrificed",
        } as EffectOp,
        { op: "sacrifice", permanents: { ref: "$sacrificed" } } as EffectOp,
        ...pickThenMove(
            "library",
            {
                filter: { type: "Land" },
                count: {
                    min: 0,
                    max: { setSize: { of: { ref: "$sacrificed" } } },
                },
                bind: "$found",
            },
            { cards: { ref: "$found" }, to: "battlefield", tapped: true }
        ),
        SHUFFLE,
    ];

    it("seeds N + 1 lands on the battlefield and answers N; the search answers its whole ceiling of N", () => {
        const plan = runPlan(sacrificeThenSearch);
        const sacrificed = plan.scenario.choiceAnswers?.["$sacrificed"];
        const found = plan.scenario.choiceAnswers?.["$found"];
        const n = sacrificed!.picks.length;
        expect(n).toBeGreaterThan(1);
        expect(sacrificed?.candidateIds).toHaveLength(n + 1);
        const board = playerOf(plan, CASTER_ID).battlefield;
        expect(
            sacrificed!.candidateIds.every((id) =>
                board.find((c) => c.id === id)?.types.includes("Land")
            )
        ).toBe(true);
        expect(found?.picks).toHaveLength(n);
        expect(found?.candidateIds).toHaveLength(n + 1);
        expect(plan.scenario.zonePicks?.["$found"]?.decoyId).toBeDefined();
        expect(plan.assertions.map((a) => a.label.split(" ")[0])).toEqual([
            "sacrifice",
            "moveZone",
            "libraryLook",
        ]);
    });

    it("the chosen lands are sacrificed and exactly that many enter tapped, through the real submit path", () => {
        const plan = runPlan(sacrificeThenSearch);
        expect(failedAssertions(plan)).not.toEqual([]);
        pushSpell(plan, sacrificeThenSearch, "gen-zone-sacrifice-search");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(plan.scenario.state.pendingChoices).toBeUndefined();
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("sacrificing the land left over, not the chosen ones, fails the sacrifice's assertion", () => {
        const plan = runPlan(sacrificeThenSearch);
        const answer = plan.scenario.choiceAnswers!["$sacrificed"]!;
        pushSpell(plan, sacrificeThenSearch, "gen-zone-sacrifice-other");
        resolveTopOfStack(plan.scenario.state);
        const head = plan.scenario.state.pendingChoices![0]!;
        applyPendingChoiceSubmit(plan.scenario.state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: answer.candidateIds.slice(0, 1),
        });
        expect(failedAssertions(plan)).toContainEqual(
            expect.stringMatching(/^sacrifice moves \d chosen permanent/)
        );
    });

    it.each<[string, EffectOp[]]>([
        [
            "a ceiling read off a pick nothing sacrifices",
            sacrificeThenSearch.filter((op) => op.op !== "sacrifice"),
        ],
        [
            "a sacrifice that also binds",
            sacrificeThenSearch.map((op) =>
                op.op === "sacrifice"
                    ? ({ ...op, bind: "$sac" } as EffectOp)
                    : op
            ),
        ],
    ])("%s keeps both choices' skips", (_name, effects) => {
        const plan = planSmokeTest(effects);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.filter((s) => s.op?.op === "choice")).toHaveLength(2);
    });
});

describe('"each player searches their library for a basic land card, puts it onto the battlefield, then shuffles" (CR 701.23a, issue #13402)', () => {
    /** A players `forEach` whose body is one seat's search, its move and its
     *  shuffle — every Op on `$each`. */
    function eachPlayerSearches(
        body: { choice?: object; move?: object; tail?: EffectOp[] } = {},
        construct: object = {}
    ): EffectOp[] {
        return [
            {
                op: "forEach",
                select: { set: "players" },
                ...construct,
                effects: [
                    {
                        op: "choice",
                        kind: "search-library",
                        player: { ref: "$each" },
                        zone: "library",
                        filter: { type: "Land", supertype: "Basic" },
                        count: { min: 0, max: 1 },
                        prompt: "Search your library for a basic land card.",
                        bind: "$found",
                        ...body.choice,
                    },
                    {
                        op: "moveZone",
                        cards: { ref: "$found" },
                        player: { ref: "$each" },
                        from: "library",
                        to: "battlefield",
                        ...body.move,
                    },
                    ...(body.tail ?? [
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: { ref: "$each" },
                        } as EffectOp,
                    ]),
                ],
            },
        ] as EffectOp[];
    }

    it("seeds both seats' libraries and answers each seat's own search", () => {
        const plan = runPlan(eachPlayerSearches());
        const answers = plan.scenario.choiceAnswers ?? {};
        const seats = Object.values(answers).map((a) => a.playerId);
        expect(seats.sort()).toEqual([CASTER_ID, OPPONENT_ID].sort());
        for (const answer of Object.values(answers)) {
            const library = playerOf(plan, answer.playerId).library.map(
                (c) => c.id
            );
            expect(answer.picks).toHaveLength(1);
            expect(library).toEqual(
                expect.arrayContaining([...answer.candidateIds])
            );
        }
    });

    it.each<[string, EffectOp[]]>([
        ["onto the battlefield, then shuffle", eachPlayerSearches()],
        [
            "onto the battlefield tapped, then shuffle",
            eachPlayerSearches({ move: { tapped: true } }),
        ],
        [
            "into hand, then shuffle",
            eachPlayerSearches({ move: { to: "hand" } }),
        ],
        ["onto the battlefield, no shuffle", eachPlayerSearches({ tail: [] })],
    ])(
        "%s: every seat's answered land arrives and the rest stay, through the real submit path",
        (name, effects) => {
            const plan = runPlan(effects);
            expect(plan.assertions.map((a) => a.label)).toContainEqual(
                expect.stringMatching(/^each player's moveZone puts/)
            );
            expect(failedAssertions(plan)).not.toEqual([]);
            pushSpell(
                plan,
                effects,
                `gen-each-search-${name.replace(/\W/g, "")}`
            );
            resolveAnsweringChoices(plan.scenario.state, plan.scenario);
            expect(plan.scenario.state.pendingChoices).toBeUndefined();
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    it("a seat whose search goes unanswered fails the assertion", () => {
        const effects = eachPlayerSearches();
        const plan = runPlan(effects);
        const answers = { ...plan.scenario.choiceAnswers };
        const opponentKey = Object.keys(answers).find(
            (key) => answers[key]!.playerId === OPPONENT_ID
        )!;
        delete answers[opponentKey];
        pushSpell(plan, effects, "gen-each-search-unanswered");
        resolveAnsweringChoices(plan.scenario.state, {
            ...plan.scenario,
            choiceAnswers: answers,
        });
        expect(plan.scenario.state.pendingChoices?.[0]?.playerId).toBe(
            OPPONENT_ID
        );
        expect(failedAssertions(plan)).toContainEqual(
            expect.stringMatching(/^each player's moveZone puts/)
        );
    });

    it.each<[string, EffectOp[]]>([
        [
            "a simultaneous forEach (CR 101.4)",
            eachPlayerSearches({}, { simultaneous: true }),
        ],
        [
            "a search the controller makes for every seat",
            eachPlayerSearches({ choice: { player: "controller" } }),
        ],
        [
            "a mover other than the searching seat",
            eachPlayerSearches({ move: { player: "controller" } }),
        ],
        [
            "a fourth Op in the body",
            eachPlayerSearches({
                tail: [
                    {
                        op: "libraryLook",
                        action: "shuffle",
                        player: { ref: "$each" },
                    } as EffectOp,
                    {
                        op: "draw",
                        player: { ref: "$each" },
                        count: 1,
                    } as EffectOp,
                ],
            }),
        ],
        [
            "a later Op reading the found cards",
            [
                ...eachPlayerSearches(),
                {
                    op: "tapUntap",
                    action: "tap",
                    target: { ref: "$found" },
                },
            ],
        ],
        [
            "a second search beside it",
            [...eachPlayerSearches(), ...pickThenMove("library")],
        ],
    ])("%s keeps its skip", (_name, effects) => {
        expect(planSmokeTest(effects).kind).toBe("skip");
    });
});

describe('a search gated on a battlefield count — "if an opponent controls more lands than you" (CR 109.5, CR 701.23a)', () => {
    const lands = (controller: "controller" | "opponent") => ({
        count: {
            zone: "battlefield",
            controller,
            filter: { type: ["Land"] },
        },
    });
    /** The gate, then "search your library for up to three Plains cards,
     *  reveal them, put them into your hand, then shuffle". */
    function gatedSearch(
        left: Record<string, unknown> = lands("opponent"),
        right: Record<string, unknown> = lands("controller"),
        to = "hand"
    ): EffectOp[] {
        const [choice, move] = pickThenMove(
            "library",
            {
                filter: { subtype: "Plains" },
                count: { min: 0, max: 3 },
                bind: "$found",
            },
            { cards: { ref: "$found" }, to }
        );
        return [
            {
                op: "if",
                predicate: { left, op: "gt", right },
                then: [
                    choice!,
                    {
                        op: "reveal",
                        player: "controller",
                        cards: { ref: "$found" },
                    },
                    move!,
                    SHUFFLE,
                ],
            },
        ] as EffectOp[];
    }

    it("a battlefield count leaves the library pick alone: the taken branch runs, answered through the real submit path", () => {
        const effects = gatedSearch();
        const { plans } = planSmokeBranches(effects);
        const plan = plans.find(
            (p): p is RunPlan =>
                p.kind === "run" && p.branch?.startsWith("[0:true]") === true
        );
        expect(plan).toBeDefined();
        pushSpell(plan!, effects, "gen-zone-count-gated");
        resolveAnsweringChoices(plan!.scenario.state, plan!.scenario);
        const picks = plan!.scenario.zonePicks!["$found"]!.picks;
        expect(picks.length).toBeGreaterThan(0);
        const hand = playerOf(plan!, CASTER_ID).hand.map((c) => c.id);
        for (const pick of picks) expect(hand).toContain(pick);
        expect(failedAssertions(plan!)).toEqual([]);
    });

    it("the outcome that does nothing runs on a board seeded for the search, and asserts the search did not happen (CR 608.2c)", () => {
        const effects = gatedSearch();
        const { plans, skipped } = planSmokeBranches(effects);
        expect(skipped).toEqual([]);
        const quiet = plans.find(
            (p): p is RunPlan =>
                p.kind === "run" && p.branch?.startsWith("[0:false]") === true
        );
        expect(quiet).toBeDefined();
        const library = playerOf(quiet!, CASTER_ID).library.length;
        expect(library).toBeGreaterThan(0);
        pushSpell(quiet!, effects, "gen-zone-count-quiet");
        resolveAnsweringChoices(quiet!.scenario.state, quiet!.scenario);
        expect(playerOf(quiet!, CASTER_ID).library).toHaveLength(library);
        expect(failedAssertions(quiet!)).toEqual([]);
    });

    it("a gate read as true where it is false fails the quiet outcome's assertion", () => {
        const effects = gatedSearch();
        const quiet = planSmokeBranches(effects).plans.find(
            (p): p is RunPlan =>
                p.kind === "run" && p.branch?.startsWith("[0:false]") === true
        )!;
        const ungated = (effects[0] as Extract<EffectOp, { op: "if" }>).then;
        pushSpell(quiet, ungated, "gen-zone-count-ungated");
        resolveAnsweringChoices(quiet.scenario.state, quiet.scenario);
        expect(failedAssertions(quiet)).toHaveLength(1);
    });

    it("a count over the zone the picks go to keeps the choice's skip", () => {
        const { plans } = planSmokeBranches(
            gatedSearch(lands("opponent"), lands("controller"), "battlefield")
        );
        expect(
            plans.some(
                (p) => p.kind === "run" && p.branch?.startsWith("[0:true]")
            )
        ).toBe(false);
    });
});

// CR 701.23a — the land the search finds.
// CR 701.26b — the untap that follows it.
describe("a fetched land put onto the battlefield tapped, then untapped", () => {
    const searchThenUntap = (untapped: string): EffectOp[] =>
        [
            ...pickThenMove(
                "library",
                { count: { min: 0, max: 1 } },
                { to: "battlefield", tapped: true, bind: "$land" }
            ),
            SHUFFLE,
            {
                op: "mayPay",
                player: "controller",
                cost: { life: 1 },
                prompt: "Pay?",
                bind: "$paid",
            },
            {
                op: "if",
                predicate: { binding: "$paid" },
                then: [
                    {
                        op: "tapUntap",
                        action: "untap",
                        target: { ref: untapped },
                    },
                ],
            },
        ] as EffectOp[];

    const skipClasses = (effects: EffectOp[]): string[] => {
        const plan = planSmokeTest(effects);
        if (plan.kind !== "skip") return [];
        return plan.skips.map((skip) => SMOKE_SKIP_CLASS[skip.code]);
    };

    it("the untap of the land the search put there leaves no card-dependent skip", () => {
        const classes = skipClasses(searchThenUntap("$land"));
        expect(classes.length).toBeGreaterThan(0);
        expect(classes).not.toContain("card-dependent");
    });

    it("a mover that binds the card it moved still runs and asserts the move", () => {
        const plan = runPlan(
            pickThenMove("hand", {}, { to: "battlefield", bind: "$entered" })
        );
        expect(plan.assertions.length).toBeGreaterThan(0);
    });

    it("the untap of any other binding stays card-dependent", () => {
        expect(skipClasses(searchThenUntap("$other"))).toContain(
            "card-dependent"
        );
    });
});
