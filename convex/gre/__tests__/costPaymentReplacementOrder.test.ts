// CR 616.1 / 601.2h / 602.2b (ADR 0190, issue #11935) — a cost payment is a
// unit of work for the replacement-order choice. A permanent sacrificed as a
// cost and a card discarded as a cost meet their graveyard-bound replacements
// like any other event: the payer chooses which applies first (CR 616.1 — the
// controller of the sacrificed permanent, the owner of the card discarded from
// hand). The commit is probed on a clone and suspends before anything is paid;
// the answer re-runs it from the state it kept. A pair that ends the event
// alike asks nobody.

import { beforeAll, describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import type { EffectOp } from "../../cards/types";
import { shuffleFromAnywhereReplacement } from "../../cards/abilities/shuffleFromAnywhereReplacement";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { restInPeace } from "../../cards/sets/big/white.cards";
import {
    activateAbilityOnState,
    tryAutoCommitPendingActivation,
    tryAutoCommitPendingCast,
} from "../activation";
import { applyAttackSacrificeTaxAndFinalize } from "../attackDeclaration";
import { applyReplacementOrderSubmit } from "../pendingChoiceSubmit";
import type { CardInstanceState, GameState } from "../state";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written modules are retired.
const blightsteelColossus = () =>
    getDefinition("7928bb14-7631-4830-a756-26d1ea832ba2");

/** Grizzly Bears — a plain green 2/2. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const SAC_OUTLET = "test-11935-sac-outlet";
const PAID_SAC_OUTLET = "test-11935-paid-sac-outlet";
const DISCARD_OUTLET = "test-11935-discard-outlet";
const SAC_SPELL = "test-11935-sac-spell";
const SHUFFLE_LAND = "test-11935-shuffle-land";

const DRAW: EffectOp = { op: "draw", player: "controller", count: 1 };

beforeAll(() => {
    registerTokenDefinition({
        id: SAC_OUTLET,
        name: "Test Sacrifice Outlet",
        rarity: "common",
        types: ["Artifact"],
        activatedAbilities: [
            {
                id: "sac-outlet",
                oracleText: "Sacrifice a creature: Draw a card.",
                cost: { sacrificeFilter: { types: ["Creature"] } },
                useStack: true,
                effects: [DRAW],
            },
        ],
    });
    registerTokenDefinition({
        id: PAID_SAC_OUTLET,
        name: "Test Paid Sacrifice Outlet",
        rarity: "common",
        types: ["Artifact"],
        activatedAbilities: [
            {
                id: "paid-sac-outlet",
                oracleText: "{1}, Sacrifice a creature: Draw a card.",
                cost: {
                    mana: { generic: 1 },
                    sacrificeFilter: { types: ["Creature"] },
                },
                useStack: true,
                effects: [DRAW],
            },
        ],
    });
    registerTokenDefinition({
        id: DISCARD_OUTLET,
        name: "Test Discard Outlet",
        rarity: "common",
        types: ["Artifact"],
        activatedAbilities: [
            {
                id: "discard-outlet",
                oracleText: "Discard a card: Draw a card.",
                cost: { discardFilter: { filter: {}, count: 1 } },
                useStack: true,
                effects: [DRAW],
            },
        ],
    });
    registerTokenDefinition({
        id: SAC_SPELL,
        name: "Test Sacrifice Spell",
        rarity: "common",
        types: ["Sorcery"],
        manaCost: {},
        additionalCosts: { sacrificeFilter: { types: ["Creature"] } },
        effects: [DRAW],
    });
    registerTokenDefinition({
        id: SHUFFLE_LAND,
        name: "Test Shuffle Land",
        rarity: "common",
        types: ["Land"],
        replacementEffects: [
            shuffleFromAnywhereReplacement({
                id: "test-shuffle-land-shuffle",
                oracleText:
                    "If Test Shuffle Land would be put into a graveyard from anywhere, reveal it and shuffle it into its owner's library instead.",
            }),
        ],
    });
});

function card(
    defId: string,
    controller: string,
    id: string,
    zone: CardInstanceState["zone"] = "battlefield"
): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId: controller,
        ownerId: controller,
        zone,
    });
}

const library = (n: number) =>
    Array.from({ length: n }, (_, i) =>
        card(BEARS, "p1", `lib-${i}`, "library")
    );

const zoneIds = (
    state: GameState,
    zone: "hand" | "library" | "graveyard" | "exile" | "battlefield",
    playerId = "p1"
) => state.players.find((p) => p.id === playerId)![zone].map((c) => c.id);

const optionId = (instanceId: string, effectId: string) =>
    `${instanceId}|${effectId}`;
const BLIGHTSTEEL = optionId(
    "bs",
    blightsteelColossus().replacementEffects![0].id
);
const REST_IN_PEACE = optionId("rip", restInPeace().replacementEffects![0].id);

function answer(state: GameState, option: string) {
    applyReplacementOrderSubmit(state, {
        playerId: state.pendingChoices![0].playerId,
        optionId: option,
    });
}

/** p1 holds priority with `p1Battlefield` (plus `p1Hand`); p2 controls one
 *  Rest in Peace per id in `ripIds`. */
function board(opts: {
    p1Battlefield: CardInstanceState[];
    p1Hand?: CardInstanceState[];
    ripIds: string[];
    p1Pool?: Partial<Record<"W" | "U" | "B" | "R" | "G" | "C", number>>;
}): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: opts.p1Battlefield,
                hand: opts.p1Hand ?? [],
                library: library(3),
                ...(opts.p1Pool
                    ? {
                          manaPool: {
                              W: 0,
                              U: 0,
                              B: 0,
                              R: 0,
                              G: 0,
                              C: 0,
                              ...opts.p1Pool,
                          },
                      }
                    : {}),
            }),
            makePlayer("p2", {
                battlefield: opts.ripIds.map((id) =>
                    card(restInPeace().id, "p2", id)
                ),
            }),
        ],
    });
}

function expectAskedBeforePaying(state: GameState, stillThere: string) {
    const head = state.pendingChoices?.[0];
    expect(head?.kind).toBe("replacement-order");
    expect(head?.playerId).toBe("p1");
    expect(head?.replacementOrder?.resume).toBe("cost");
    expect(head?.options?.map((o) => o.id).sort()).toEqual(
        [BLIGHTSTEEL, REST_IN_PEACE].sort()
    );
    expect(state.pendingChoices).toHaveLength(1);
    expect(state.priorityPlayerId).toBe("p1");
    expect(state.stack).toHaveLength(0);
    const where = [...zoneIds(state, "battlefield"), ...zoneIds(state, "hand")];
    expect(where).toContain(stillThere);
}

describe("CR 602.2b / 616.1 — an activation's immediate commit pays its sacrifice as a unit", () => {
    // p1 sacrifices Blightsteel Colossus, its only creature, to "Sacrifice a
    // creature:" under p2's Rest in Peace (CR 616.1f's first example).
    const sacBoard = (ripIds: string[], victim = "bs") =>
        board({
            p1Battlefield: [
                card(SAC_OUTLET, "p1", "outlet"),
                victim === "bs"
                    ? card(blightsteelColossus().id, "p1", "bs")
                    : card(BEARS, "p1", victim),
            ],
            ripIds,
        });
    const activate = (state: GameState) =>
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "outlet",
            abilityId: "sac-outlet",
        });

    it("asks the sacrificed permanent's controller before the cost is paid", () => {
        const state = sacBoard(["rip"]);
        activate(state);
        expectAskedBeforePaying(state, "bs");
        expect(state.suspendedCostPayment?.commit).toBe("activation");
    });

    it("Rest in Peace first exiles it, and the ability goes on the stack", () => {
        const state = sacBoard(["rip"]);
        activate(state);
        answer(state, REST_IN_PEACE);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bs");
        expect(zoneIds(state, "library")).not.toContain("bs");
        expect(state.stack).toHaveLength(1);
        expect(state.pendingActivation).toBeUndefined();
        expect(state.suspendedCostPayment).toBeUndefined();
    });

    it("its own clause first shuffles it into the library, and Rest in Peace does nothing", () => {
        const state = sacBoard(["rip"]);
        activate(state);
        answer(state, BLIGHTSTEEL);
        expect(zoneIds(state, "library")).toContain("bs");
        expect(zoneIds(state, "exile")).not.toContain("bs");
        expect(state.stack).toHaveLength(1);
    });

    it("two Rest in Peace exile it alike: the cost is paid and nobody is asked", () => {
        const state = sacBoard(["rip1", "rip2"], "bears");
        activate(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bears");
        expect(state.stack).toHaveLength(1);
    });
});

describe("CR 602.2b / 616.1 — the deferred activation commit is a unit, resumed from `pendingActivation`", () => {
    const paidBoard = (ripIds: string[], victim = "bs") =>
        board({
            p1Battlefield: [
                card(PAID_SAC_OUTLET, "p1", "outlet"),
                victim === "bs"
                    ? card(blightsteelColossus().id, "p1", "bs")
                    : card(BEARS, "p1", victim),
            ],
            ripIds,
        });
    /** Announce with no mana floating (the payment parks), then float {C}
     *  and commit, as a land tap would. */
    const activateAndPay = (state: GameState) => {
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "outlet",
            abilityId: "paid-sac-outlet",
        });
        expect(state.pendingActivation).toBeDefined();
        state.players[0].manaPool.C = 1;
        tryAutoCommitPendingActivation(state, "p1");
    };

    it("asks the payer before the mana or the sacrifice is paid", () => {
        const state = paidBoard(["rip"]);
        activateAndPay(state);
        expectAskedBeforePaying(state, "bs");
        expect(state.players[0].manaPool.C).toBe(1);
        expect(state.pendingActivation).toBeDefined();
    });

    it("the answer pays the mana once and exiles the colossus", () => {
        const state = paidBoard(["rip"]);
        activateAndPay(state);
        answer(state, REST_IN_PEACE);
        expect(state.players[0].manaPool.C).toBe(0);
        expect(zoneIds(state, "exile")).toContain("bs");
        expect(state.stack).toHaveLength(1);
        expect(state.pendingActivation).toBeUndefined();
    });

    it("two Rest in Peace: the commit pays at once and nobody is asked", () => {
        const state = paidBoard(["rip1", "rip2"], "bears");
        activateAndPay(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bears");
        expect(state.stack).toHaveLength(1);
    });
});

describe("CR 602.2b / 616.1 — a card discarded as a cost asks its owner", () => {
    const discardBoard = (ripIds: string[], discarded: string) =>
        board({
            p1Battlefield: [card(DISCARD_OUTLET, "p1", "outlet")],
            p1Hand: [
                discarded === "bs"
                    ? card(blightsteelColossus().id, "p1", "bs", "hand")
                    : card(BEARS, "p1", discarded, "hand"),
            ],
            ripIds,
        });
    const activateAndPick = (state: GameState, discarded: string) => {
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "outlet",
            abilityId: "discard-outlet",
        });
        state.pendingActivation!.discardFilterChoice!.pickedCardIds = [
            discarded,
        ];
        tryAutoCommitPendingActivation(state, "p1");
    };

    it("asks the card's owner before it leaves the hand", () => {
        const state = discardBoard(["rip"], "bs");
        activateAndPick(state, "bs");
        expectAskedBeforePaying(state, "bs");
    });

    it("its own clause first shuffles it into the library", () => {
        const state = discardBoard(["rip"], "bs");
        activateAndPick(state, "bs");
        answer(state, BLIGHTSTEEL);
        expect(zoneIds(state, "library")).toContain("bs");
        expect(zoneIds(state, "hand")).not.toContain("bs");
        expect(state.stack).toHaveLength(1);
    });

    it("two Rest in Peace exile it alike and nobody is asked", () => {
        const state = discardBoard(["rip1", "rip2"], "bears-h");
        activateAndPick(state, "bears-h");
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bears-h");
        expect(state.stack).toHaveLength(1);
    });
});

describe("CR 601.2h / 616.1 — the deferred cast commit pays its additional sacrifice as a unit", () => {
    const castBoard = (ripIds: string[], victim: string) => {
        const state = board({
            p1Battlefield: [
                victim === "bs"
                    ? card(blightsteelColossus().id, "p1", "bs")
                    : card(BEARS, "p1", victim),
            ],
            p1Hand: [card(SAC_SPELL, "p1", "spell", "hand")],
            ripIds,
        });
        state.pendingCast = {
            playerId: "p1",
            cardInstanceId: "spell",
            manaCost: {},
            tappedLandIds: [],
            sacrificeSelection: {
                playerId: "p1",
                reason: "Test Sacrifice Spell",
                requirements: [{ filter: { types: ["Creature"] }, count: 1 }],
                picked: [victim],
            },
        };
        return state;
    };

    it("asks the payer before the spell is cast", () => {
        const state = castBoard(["rip"], "bs");
        tryAutoCommitPendingCast(state, "p1");
        expectAskedBeforePaying(state, "bs");
        expect(state.suspendedCostPayment?.commit).toBe("cast");
        expect(zoneIds(state, "hand")).toContain("spell");
    });

    it("the answer pays the sacrifice and puts the spell on the stack", () => {
        const state = castBoard(["rip"], "bs");
        tryAutoCommitPendingCast(state, "p1");
        answer(state, REST_IN_PEACE);
        expect(zoneIds(state, "exile")).toContain("bs");
        expect(state.stack.map((s) => s.id)).toContain("spell");
        expect(state.pendingCast).toBeUndefined();
    });

    it("while another unit waits on a pending choice, the commit pays in the conservative order and queues nothing behind it", () => {
        const state = castBoard(["rip"], "bs");
        state.pendingChoices = [
            {
                stackItemId: "suspended",
                step: 0,
                choiceId: "may-pay-1",
                playerId: "p1",
                kind: "may-pay",
                count: 1,
                prompt: "Pay?",
            },
        ];
        tryAutoCommitPendingCast(state, "p1");
        expect(state.pendingChoices?.map((c) => c.kind)).toEqual(["may-pay"]);
        expect(state.suspendedCostPayment).toBeUndefined();
        expect(zoneIds(state, "battlefield")).not.toContain("bs");
        expect(state.stack.map((s) => s.id)).toContain("spell");
    });

    it("two Rest in Peace: cast at once, nobody asked", () => {
        const state = castBoard(["rip1", "rip2"], "bears");
        tryAutoCommitPendingCast(state, "p1");
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bears");
        expect(state.stack.map((s) => s.id)).toContain("spell");
    });
});

describe("CR 508.1j / 616.1 — the attack declaration's sacrifice tax is a unit", () => {
    // Flooded Woodlands taxes p1's green attacker one land; p1's only land
    // carries its own shuffle clause, and p2 controls Rest in Peace.
    const LAND = optionId("land", "test-shuffle-land-shuffle");
    const attackBoard = (ripIds: string[], landDef: string) => {
        const state = board({
            p1Battlefield: [
                card(BEARS, "p1", "g1"),
                card(landDef, "p1", "land"),
                card(getCardByName("Flooded Woodlands").id, "p1", "tax"),
            ],
            ripIds,
        });
        state.phase = "DECLARE_ATTACKERS";
        state.combat = {
            attackerIds: ["g1"],
            blockerAssignments: {},
            confirmed: false,
            blockersConfirmed: false,
        };
        return state;
    };

    it("asks the attacking player before the land is sacrificed", () => {
        const state = attackBoard(["rip"], SHUFFLE_LAND);
        expect(applyAttackSacrificeTaxAndFinalize(state)).toBe(true);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.replacementOrder?.resume).toBe("cost");
        expect(head?.options?.map((o) => o.id).sort()).toEqual(
            [LAND, REST_IN_PEACE].sort()
        );
        expect(zoneIds(state, "battlefield")).toContain("land");
        expect(state.combat!.confirmed).toBe(false);
    });

    it("the answer pays the tax and the attack is declared", () => {
        const state = attackBoard(["rip"], SHUFFLE_LAND);
        applyAttackSacrificeTaxAndFinalize(state);
        answer(state, LAND);
        expect(zoneIds(state, "library")).toContain("land");
        expect(state.combat!.confirmed).toBe(true);
        expect(state.combat!.pendingAttackSacrifice).toBeUndefined();
    });

    it("two Rest in Peace: the tax is paid at once and nobody is asked", () => {
        const state = attackBoard(["rip1", "rip2"], getCardByName("Forest").id);
        expect(applyAttackSacrificeTaxAndFinalize(state)).toBe(false);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("land");
        expect(state.combat!.confirmed).toBe(true);
    });
});
