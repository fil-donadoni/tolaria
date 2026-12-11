// CR 616.1 / 605.3a (ADR 0190 Amendment X) — a mana ability's own cost is a
// unit of work for the replacement-order choice at every tap site, not only
// the priority tap and the cast payment tap (Amendment IX). A source
// sacrificed for mana meets its graveyard-bound replacements like any other
// sacrificed permanent, a life payment its life-change replacements: the
// payer chooses which applies first. The tap parks on the non-stack
// activation, whose commit suspends before anything is paid, and the answer
// re-runs it and re-tries the payment the mana was for. A pair that ends the
// event alike asks nobody, and the tap pays inline as before.
//
// Through the real mutations:
//   - `tapForActivationPayment` — the activation being paid for steps aside
//     (`fundedActivation`) while the park holds `pendingActivation`;
//   - `tapForAttackTax` — the resume re-checks the attack mana tax;
//   - `autoTapForPayment` / `autoTapForAttackTax` — the plan taps every other
//     step first, then parks the owing one;
//   - `tapUntap` of a costed mana ability — `autoTapForManaAbilityCost`'s
//     funding source parks and the costed ability is not activated;
// answered by `submitReplacementOrder`.

import { beforeAll, describe, expect, it } from "vitest";
import {
    autoTapForAttackTax,
    autoTapForPayment,
    submitReplacementOrder,
    tapForActivationPayment,
    tapForAttackTax,
    tapUntap,
} from "../game";
import { registerTokenDefinition } from "../cards";
import { shuffleFromAnywhereReplacement } from "../cards/abilities/shuffleFromAnywhereReplacement";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { restInPeace } from "../cards/sets/big/white.cards";
import type { EffectOp, ReplacementEffect } from "../cards/types";
import type {
    CardInstanceState,
    GameState,
    PendingActivation,
    PendingCast,
} from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
    type MutationStub,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;
/** Grizzly Bears — the spell an auto-tap pays for. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const PLAINS = "b1623d57-4729-4796-b3f7-f1837a05c6ed";
const PETAL = "test-12325-petal";
const SHUFFLE_PETAL = "test-12325-shuffle-petal";
const TREASURE = "test-12325-treasure";
const SHUFFLE_TREASURE = "test-12325-shuffle-treasure";
const SHUFFLE_ID = "test-12325-shuffle";
const ENGINE = "test-12325-engine";
const ENGINE_ABILITY = "test-12325-engine-gain";
const CYLIX = "test-12325-cylix";
const GROWER = "test-12325-grower";
const DOUBLER = "test-12325-doubler";
const DOUBLER_TWIN = "test-12325-doubler-twin";
const ADDER = "test-12325-adder";

/** "{T}, Sacrifice this artifact: Add one mana of any color." */
const sacrificeForMana = {
    id: "test-12325-sacrifice-mana",
    oracleText: "{T}, Sacrifice this artifact: Add one mana of any color.",
    cost: { tap: true, sacrifice: true },
    useStack: false,
    manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
};

const ownShuffle = (name: string) =>
    shuffleFromAnywhereReplacement({
        id: SHUFFLE_ID,
        oracleText: `If ${name} would be put into a graveyard from anywhere, reveal it and shuffle it into its owner's library instead.`,
    });

/** A counter-placement replacement on a creature its controller controls:
 *  "twice that many" or "that many plus one". The two settle one counter
 *  differently in either order (4 against 3); two doublers alike. */
function counterReplacement(id: string, double: boolean): ReplacementEffect {
    return {
        id,
        oracleText: double
            ? "If one or more counters would be put on a creature you control, twice that many are put on it instead."
            : "If one or more counters would be put on a creature you control, that many plus one are put on it instead.",
        eventKind: "counter-placed",
        appliesTo: (event, self) =>
            event.kind === "counter-placed" &&
            event.controllerId === self.controllerId &&
            event.types.includes("Creature"),
        replace: (event) => {
            if (event.kind !== "counter-placed")
                return { kind: "modified", event };
            return {
                kind: "modified",
                event: {
                    ...event,
                    count: double ? event.count * 2 : event.count + 1,
                },
            };
        },
    };
}

beforeAll(() => {
    const artifact = (
        id: string,
        extra: Record<string, unknown> = {}
    ): Parameters<typeof registerTokenDefinition>[0] => ({
        id,
        name: id,
        rarity: "common",
        types: ["Artifact"],
        ...extra,
    });
    registerTokenDefinition(
        artifact(PETAL, { activatedAbilities: [sacrificeForMana] })
    );
    registerTokenDefinition(
        artifact(SHUFFLE_PETAL, {
            activatedAbilities: [sacrificeForMana],
            replacementEffects: [ownShuffle(SHUFFLE_PETAL)],
        })
    );
    registerTokenDefinition(
        artifact(TREASURE, {
            subtypes: ["Treasure"],
            activatedAbilities: [sacrificeForMana],
        })
    );
    registerTokenDefinition(
        artifact(SHUFFLE_TREASURE, {
            subtypes: ["Treasure"],
            activatedAbilities: [sacrificeForMana],
            replacementEffects: [ownShuffle(SHUFFLE_TREASURE)],
        })
    );
    // "{1}: You gain 1 life." — the activation a payment tap pays for.
    registerTokenDefinition(
        artifact(ENGINE, {
            activatedAbilities: [
                {
                    id: ENGINE_ABILITY,
                    oracleText: "{1}: You gain 1 life.",
                    cost: { mana: { generic: 1 } },
                    effects: [
                        {
                            op: "gainLife",
                            player: "controller",
                            amount: 1,
                        } as EffectOp,
                    ],
                },
            ],
        })
    );
    // "{1}, {T}: Add one mana of any color." — a costed mana ability.
    registerTokenDefinition(
        artifact(CYLIX, {
            activatedAbilities: [
                {
                    id: "test-12325-cylix-mana",
                    oracleText: "{1}, {T}: Add one mana of any color.",
                    cost: { tap: true, mana: { generic: 1 } },
                    useStack: false,
                    manaChoices: [
                        { W: 1 },
                        { U: 1 },
                        { B: 1 },
                        { R: 1 },
                        { G: 1 },
                    ],
                },
            ],
        })
    );
    // "{T}, Put a +1/+1 counter on this creature: Add {C}." — the source
    // that funds it.
    registerTokenDefinition(
        artifact(GROWER, {
            types: ["Artifact", "Creature"],
            power: 1,
            toughness: 1,
            activatedAbilities: [
                {
                    id: "test-12325-grower-mana",
                    oracleText:
                        "{T}, Put a +1/+1 counter on this creature: Add {C}.",
                    cost: {
                        tap: true,
                        addCounter: { type: "+1/+1", count: 1 },
                    },
                    useStack: false,
                    manaProduced: { C: 1 },
                },
            ],
        })
    );
    for (const [id, double] of [
        [DOUBLER, true],
        [DOUBLER_TWIN, true],
        [ADDER, false],
    ] as const) {
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            types: ["Enchantment"],
            replacementEffects: [
                counterReplacement(`${id}-replacement`, double),
            ],
        });
    }
});

function card(
    defId: string,
    controller: string,
    id: string,
    extra: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId: controller,
        ownerId: controller,
        zone: "battlefield",
        ...extra,
    });
}

const REST_IN_PEACE = () => `rip|${restInPeace().replacementEffects![0].id}`;
const OWN_SHUFFLE = `petal|${SHUFFLE_ID}`;

/** p1 holds priority with the mana source `petal` (`petalDef`; a token when
 *  `token`) and `p1Extra`; p2 controls one Rest in Peace per id in
 *  `ripIds`. */
function board(
    petalDef: string,
    ripIds: string[],
    opts: {
        token?: boolean;
        p1Extra?: CardInstanceState[];
        hand?: CardInstanceState[];
    } = {}
): GameState {
    return makeState({
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                battlefield: [
                    card(
                        petalDef,
                        "p1",
                        "petal",
                        opts.token ? { isToken: true } : {}
                    ),
                    ...(opts.p1Extra ?? []),
                ],
                hand: opts.hand ?? [],
                library: [
                    makeInstance(BEARS, {
                        id: "lib-0",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: ripIds.map((id) =>
                    card(restInPeace().id, "p2", id)
                ),
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

/** p1 is paying {1} for the engine's "{1}: You gain 1 life." */
function payingEngine(petalDef: string, ripIds: string[]): GameState {
    const state = board(petalDef, ripIds, {
        p1Extra: [card(ENGINE, "p1", "engine")],
    });
    state.pendingActivation = {
        playerId: "p1",
        cardInstanceId: "engine",
        abilityId: ENGINE_ABILITY,
        manaCost: { X: 1 },
        tappedLandIds: [],
    } as unknown as PendingActivation;
    return state;
}

/** p1 is casting Grizzly Bears, {1} still owed. */
function castingBears(
    petalDef: string,
    ripIds: string[],
    token = false
): GameState {
    const state = board(petalDef, ripIds, {
        token,
        hand: [
            makeInstance(BEARS, {
                id: "spell",
                controllerId: "p1",
                ownerId: "p1",
                zone: "hand",
            }),
        ],
    });
    state.pendingCast = {
        playerId: "p1",
        cardInstanceId: "spell",
        manaCost: { X: 1 },
        tappedLandIds: [],
    } as PendingCast;
    return state;
}

/** p1 declared Grizzly Bears as an attacker and owes a {1} attack mana tax
 *  (CR 508.1h). */
function taxed(petalDef: string, ripIds: string[], token = false): GameState {
    const state = board(petalDef, ripIds, {
        token,
        p1Extra: [card(BEARS, "p1", "attacker")],
    });
    state.phase = "DECLARE_ATTACKERS";
    state.combat = {
        attackerIds: ["attacker"],
        confirmed: false,
        blockerAssignments: {},
        blockersConfirmed: false,
        pendingAttackManaTax: {
            playerId: "p1",
            cost: { generic: 1 },
            tappedLandIds: [],
        },
    } as unknown as GameState["combat"];
    return state;
}

const stub = (state: GameState) =>
    makeMutationCtx("p1", [gameStateSeed(state)]);

const run = <A extends object>(mutation: unknown, h: MutationStub, args: A) =>
    runMutation<A & { gameId: Id<"games">; playerId: string }, unknown>(
        mutation as unknown as Handler<never, never>,
        h.ctx,
        { gameId: GAME_ID, playerId: "p1", ...args }
    );

const answer = (h: MutationStub, optionId: string) =>
    run(submitReplacementOrder, h, { optionId });

const zoneIds = (
    state: GameState,
    zone: "library" | "graveyard" | "exile" | "battlefield"
) => state.players[0][zone].map((c) => c.id);

/** p1 is asked to order the source's own shuffle clause and Rest in Peace,
 *  and nothing of the sacrifice is paid yet. */
function expectAskedBeforePaying(state: GameState) {
    const head = state.pendingChoices?.[0];
    expect(head?.kind).toBe("replacement-order");
    expect(head?.playerId).toBe("p1");
    expect(head?.replacementOrder?.resume).toBe("cost");
    expect(head?.options?.map((o) => o.id).sort()).toEqual(
        [OWN_SHUFFLE, REST_IN_PEACE()].sort()
    );
    expect(state.suspendedCostPayment?.commit).toBe("activation");
    expect(state.pendingActivation?.cardInstanceId).toBe("petal");
    expect(zoneIds(state, "battlefield")).toContain("petal");
}

function expectNobodyAsked(state: GameState) {
    expect(state.pendingChoices ?? []).toHaveLength(0);
    expect(state.suspendedCostPayment).toBeUndefined();
    expect(zoneIds(state, "battlefield")).not.toContain("petal");
}

describe("CR 616.1 / 605.3a — a mana ability's sacrifice paid for a parked activation (`tapForActivationPayment`)", () => {
    const tapPetal = (h: MutationStub) =>
        run(tapForActivationPayment, h, {
            cardInstanceId: "petal",
            manaChoiceIndex: 0,
        });

    it("asks the petal's controller before the sacrifice is paid; the activation steps aside", async () => {
        const h = stub(payingEngine(SHUFFLE_PETAL, ["rip"]));
        await tapPetal(h);
        const state = h.state();
        expectAskedBeforePaying(state);
        expect(state.fundedActivation?.cardInstanceId).toBe("engine");
        expect(state.stack).toHaveLength(0);
    });

    it("the answer pays the sacrifice, and the activation takes its slot back and commits", async () => {
        const h = stub(payingEngine(SHUFFLE_PETAL, ["rip"]));
        await tapPetal(h);
        await answer(h, REST_IN_PEACE());
        const state = h.state();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("petal");
        expect(zoneIds(state, "library")).not.toContain("petal");
        expect(state.fundedActivation).toBeUndefined();
        expect(state.pendingActivation).toBeUndefined();
        expect(state.stack.map((s) => s.abilityId)).toEqual([ENGINE_ABILITY]);
    });

    it("its own clause first shuffles the petal into the library", async () => {
        const h = stub(payingEngine(SHUFFLE_PETAL, ["rip"]));
        await tapPetal(h);
        await answer(h, OWN_SHUFFLE);
        const state = h.state();
        expect(zoneIds(state, "library")).toContain("petal");
        expect(zoneIds(state, "exile")).not.toContain("petal");
        expect(state.stack.map((s) => s.abilityId)).toEqual([ENGINE_ABILITY]);
    });

    it("two Rest in Peace exile it alike: the tap pays inline and the activation commits", async () => {
        const h = stub(payingEngine(PETAL, ["rip1", "rip2"]));
        await tapPetal(h);
        const state = h.state();
        expectNobodyAsked(state);
        expect(zoneIds(state, "exile")).toContain("petal");
        expect(state.fundedActivation).toBeUndefined();
        expect(state.stack.map((s) => s.abilityId)).toEqual([ENGINE_ABILITY]);
    });
});

describe("CR 616.1 / 508.1i — a mana ability's sacrifice paid toward the attack mana tax (`tapForAttackTax`)", () => {
    const tapPetal = (h: MutationStub) =>
        run(tapForAttackTax, h, {
            cardInstanceId: "petal",
            manaChoiceIndex: 0,
        });

    it("asks the petal's controller before the sacrifice is paid, the tax still owed", async () => {
        const h = stub(taxed(SHUFFLE_PETAL, ["rip"]));
        await tapPetal(h);
        const state = h.state();
        expectAskedBeforePaying(state);
        expect(state.combat?.pendingAttackManaTax).toBeDefined();
    });

    it("the answer pays the sacrifice, the tax is paid and the declaration finishes", async () => {
        const h = stub(taxed(SHUFFLE_PETAL, ["rip"]));
        await tapPetal(h);
        await answer(h, OWN_SHUFFLE);
        const state = h.state();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "library")).toContain("petal");
        expect(state.pendingActivation).toBeUndefined();
        expect(state.combat?.pendingAttackManaTax).toBeUndefined();
        expect(state.combat?.confirmed).toBe(true);
    });

    it("two Rest in Peace exile it alike: the tap pays inline and the tax is paid", async () => {
        const h = stub(taxed(PETAL, ["rip1", "rip2"]));
        await tapPetal(h);
        const state = h.state();
        expectNobodyAsked(state);
        expect(zoneIds(state, "exile")).toContain("petal");
        expect(state.combat?.pendingAttackManaTax).toBeUndefined();
        expect(state.combat?.confirmed).toBe(true);
    });
});

describe("CR 616.1 / 111.10a — a Treasure an auto-tap plan sacrifices (`autoTapForPayment`, `autoTapForAttackTax`)", () => {
    it("auto-tap for a cast asks before the Treasure is sacrificed; the answer commits the cast", async () => {
        const h = stub(castingBears(SHUFFLE_TREASURE, ["rip"], true));
        await run(autoTapForPayment, h, {});
        expectAskedBeforePaying(h.state());
        expect(h.state().pendingCast?.cardInstanceId).toBe("spell");
        await answer(h, REST_IN_PEACE());
        const state = h.state();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "battlefield")).not.toContain("petal");
        expect(state.pendingCast).toBeUndefined();
        expect(state.stack.map((s) => s.id)).toEqual(["spell"]);
    });

    it("auto-tap for a cast taps every other step first, then parks the Treasure", async () => {
        const state = castingBears(SHUFFLE_TREASURE, ["rip"], true);
        state.pendingCast!.manaCost = { X: 1, W: 1 };
        state.players[0].battlefield.push(card(PLAINS, "p1", "plains"));
        const h = stub(state);
        await run(autoTapForPayment, h, {});
        const after = h.state();
        expectAskedBeforePaying(after);
        expect(
            after.players[0].battlefield.find((c) => c.id === "plains")
                ?.isTapped
        ).toBe(true);
        await answer(h, OWN_SHUFFLE);
        expect(h.state().stack.map((s) => s.id)).toEqual(["spell"]);
    });

    it("auto-tap for a cast under two Rest in Peace sacrifices the Treasure inline", async () => {
        const h = stub(castingBears(TREASURE, ["rip1", "rip2"], true));
        await run(autoTapForPayment, h, {});
        const state = h.state();
        expectNobodyAsked(state);
        expect(state.stack.map((s) => s.id)).toEqual(["spell"]);
    });

    it("auto-tap for the attack tax asks before the Treasure is sacrificed; the answer pays the tax", async () => {
        const h = stub(taxed(SHUFFLE_TREASURE, ["rip"], true));
        await run(autoTapForAttackTax, h, {});
        expectAskedBeforePaying(h.state());
        await answer(h, REST_IN_PEACE());
        const state = h.state();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.combat?.pendingAttackManaTax).toBeUndefined();
        expect(state.combat?.confirmed).toBe(true);
    });

    it("auto-tap for the attack tax under two Rest in Peace sacrifices the Treasure inline", async () => {
        const h = stub(taxed(TREASURE, ["rip1", "rip2"], true));
        await run(autoTapForAttackTax, h, {});
        const state = h.state();
        expectNobodyAsked(state);
        expect(state.combat?.pendingAttackManaTax).toBeUndefined();
    });
});

describe("CR 616.1 / 601.2g — a counter put on by the source funding a costed mana ability (`autoTapForManaAbilityCost`)", () => {
    /** p1 taps the Cylix ({1}, {T}) with the Grower ({T}, put a +1/+1
     *  counter on it) as its only other source, under the two counter
     *  replacements. */
    function fundingBoard(replacements: [string, string]): GameState {
        return makeState({
            phase: "PRECOMBAT_MAIN",
            players: [
                makePlayer("p1", {
                    battlefield: [
                        card(CYLIX, "p1", "cylix"),
                        card(GROWER, "p1", "grower"),
                        card(replacements[0], "p1", "repl-a"),
                        card(replacements[1], "p1", "repl-b"),
                    ],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
    }
    const tapCylix = (h: MutationStub) =>
        run(tapUntap, h, { cardInstanceId: "cylix", manaChoiceIndex: 0 });
    const onBoard = (state: GameState, id: string) =>
        state.players[0].battlefield.find((c) => c.id === id);

    it("asks before the counter is put on; the funding source parks and the Cylix is not activated", async () => {
        const h = stub(fundingBoard([DOUBLER, ADDER]));
        await tapCylix(h);
        const state = h.state();
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(state.suspendedCostPayment?.commit).toBe("activation");
        expect(state.pendingActivation?.cardInstanceId).toBe("grower");
        expect(onBoard(state, "grower")?.counters?.["+1/+1"] ?? 0).toBe(0);
        expect(onBoard(state, "cylix")?.isTapped).toBe(false);
        expect(state.players[0].manaPool.C).toBe(0);
    });

    it("the answer puts the counters on in the chosen order and floats the funding mana", async () => {
        const h = stub(fundingBoard([DOUBLER, ADDER]));
        await tapCylix(h);
        await answer(h, `repl-a|${DOUBLER}-replacement`);
        const state = h.state();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.pendingActivation).toBeUndefined();
        // Doubled first, then one more: 1 × 2 + 1.
        expect(onBoard(state, "grower")?.counters?.["+1/+1"]).toBe(3);
        expect(onBoard(state, "grower")?.isTapped).toBe(true);
        expect(state.players[0].manaPool.C).toBe(1);
        expect(onBoard(state, "cylix")?.isTapped).toBe(false);
    });

    it("two doublers settle it alike: nobody is asked and the Cylix taps", async () => {
        const h = stub(fundingBoard([DOUBLER, DOUBLER_TWIN]));
        await tapCylix(h);
        const state = h.state();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.pendingActivation).toBeUndefined();
        expect(onBoard(state, "grower")?.isTapped).toBe(true);
        expect(onBoard(state, "cylix")?.isTapped).toBe(true);
        expect(state.players[0].manaPool.W).toBe(1);
    });
});
