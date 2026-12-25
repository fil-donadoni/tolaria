// CR 616.1 / 118.12 / 614.12 (ADR 0190) — a choice answer that pays a cost is
// a unit of work for the replacement-order choice. A permanent sacrificed in a
// may-pay answer, the life a shock land's entry answer pays and the life Zur's
// Weirding's draw-step answer pays meet their replacements like any other
// event: the affected player chooses which applies first. The answer is probed
// on a clone and suspends before anything is paid; the replacement-order
// answer puts the answered choice back and submits the answer again. A pair
// that ends the event alike asks nobody.

import { beforeAll, describe, expect, it } from "vitest";
import { getDefinition, registerTokenDefinition } from "../../cards";
import type {
    CardDefinition,
    EffectOp,
    ReplacementEffect,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { restInPeace } from "../../cards/sets/big/white.cards";
import { zursWeirding } from "../../cards/sets/ice/blue.cards";
import { projectPublicState } from "../../gameProjections";
import { advancePhase, finalizeDrawReplacementPay } from "../phases";
import {
    applyLandEntrySubmit,
    applyMayPaySubmit,
    applyReplacementOrderSubmit,
} from "../pendingChoiceSubmit";
import { applyPlayLand } from "../playLand";
import {
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

// Registry seam (ADR 0114): the hand-written modules are retired.
const blightsteelColossus = () =>
    getDefinition("7928bb14-7631-4830-a756-26d1ea832ba2");

/** Grizzly Bears — a plain green 2/2. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const MAY_SAC_SPELL = "test-12137-may-sacrifice-spell";
const steamVents = () => getDefinition("054f2276-2dd5-43da-bb26-c57c560861fe");

/** A life-loss replacement that consumes the event; `mark` also costs p2 a
 *  point of life, so a consume beside a mark ends the event differently
 *  depending on which applies first, and two consumes end it alike. */
const lifeLossDef = (name: string, mark: boolean): CardDefinition => {
    const effect: ReplacementEffect = {
        id: `test-12137-lifeloss-${name}`,
        oracleText: `Life-loss pair ${name}.`,
        eventKind: "lifeloss",
        appliesTo: () => true,
        replace: (_event, ctx) => {
            if (mark) ctx.adjustLifeRaw("p2", -1);
            return { kind: "consumed" };
        },
    };
    return {
        id: `test-12137-lifeloss-${name}`,
        name: `Test Life Loss ${name}`,
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [effect],
    };
};
const CONSUME = lifeLossDef("consume", false);
const CONSUME_B = lifeLossDef("consume-b", false);
const MARK = lifeLossDef("mark", true);

beforeAll(() => {
    registerTokenDefinition({
        id: MAY_SAC_SPELL,
        name: "Test May Sacrifice Spell",
        rarity: "common",
        types: ["Sorcery"],
        manaCost: {},
        effects: [
            {
                op: "mayPay",
                player: "controller",
                cost: {
                    permanent: {
                        action: "sacrifice",
                        filter: { types: "Creature" },
                        count: 1,
                    },
                },
                prompt: "Sacrifice a creature?",
                bind: "$paid",
            },
            { op: "draw", player: "controller", count: 1 },
        ] as EffectOp[],
    });
    for (const def of [CONSUME, CONSUME_B, MARK]) registerTokenDefinition(def);
});

function permanent(
    defId: string,
    controller: string,
    id: string
): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId: controller,
        ownerId: controller,
        zone: "battlefield",
    });
}

const library = (owner: string, n: number) =>
    Array.from({ length: n }, (_, i) =>
        makeInstance(BEARS, {
            id: `${owner}-lib-${i}`,
            controllerId: owner,
            ownerId: owner,
            zone: "library",
        })
    );

const zoneIds = (
    state: GameState,
    zone: "hand" | "library" | "graveyard" | "exile" | "battlefield",
    playerId = "p1"
) => getPlayer(state, playerId)[zone].map((c) => c.id);

const optionId = (instanceId: string, effectId: string) =>
    `${instanceId}|${effectId}`;
const BLIGHTSTEEL = optionId(
    "bs",
    blightsteelColossus().replacementEffects![0].id
);
const REST_IN_PEACE = optionId("rip", restInPeace().replacementEffects![0].id);
const lifeOption = (instanceId: string, def: CardDefinition) =>
    optionId(instanceId, def.replacementEffects![0].id);

function answer(state: GameState, option: string) {
    applyReplacementOrderSubmit(state, {
        playerId: state.pendingChoices![0].playerId,
        optionId: option,
    });
}

/** The answer suspended before paying: one replacement-order choice for
 *  `chooser` offering exactly `options`, resumed through the cost commit,
 *  with the answered choice kept off the queue. */
function expectAskedBeforePaying(
    state: GameState,
    chooser: string,
    options: string[],
    answered: string
) {
    const head = state.pendingChoices?.[0];
    expect(head?.kind).toBe("replacement-order");
    expect(head?.playerId).toBe(chooser);
    expect(head?.replacementOrder?.resume).toBe("cost");
    expect(head?.options?.map((o) => o.id).sort()).toEqual([...options].sort());
    expect(state.pendingChoices).toHaveLength(1);
    expect(state.priorityPlayerId).toBe(chooser);
    expect(state.suspendedCostPayment?.commit).toBe("choice-answer");
    expect(state.suspendedCostPayment?.answeredChoice?.kind).toBe(answered);
}

describe("CR 118.12 / 616.1 — a may-pay answer pays its sacrifice as a unit", () => {
    // p1 resolves "You may sacrifice a creature. Draw a card." and sacrifices
    // Blightsteel Colossus under p2's Rest in Peace (CR 616.1f's example).
    const mayPayBoard = (ripIds: string[], victim = "bs") => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        victim === "bs"
                            ? permanent(blightsteelColossus().id, "p1", "bs")
                            : permanent(BEARS, "p1", victim),
                    ],
                    library: library("p1", 3),
                }),
                makePlayer("p2", {
                    battlefield: ripIds.map((id) =>
                        permanent(restInPeace().id, "p2", id)
                    ),
                }),
            ],
        });
        pushSpell(state, MAY_SAC_SPELL, "p1");
        resolveTopOfStack(state);
        expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
        return state;
    };
    const accept = (state: GameState, victim = "bs") =>
        applyMayPaySubmit(state, {
            playerId: "p1",
            accept: true,
            sacrificeIds: [victim],
        });

    it("asks the sacrificed permanent's controller before the cost is paid", () => {
        const state = mayPayBoard(["rip"]);
        accept(state);
        expectAskedBeforePaying(
            state,
            "p1",
            [BLIGHTSTEEL, REST_IN_PEACE],
            "may-pay"
        );
        expect(zoneIds(state, "battlefield")).toContain("bs");
        expect(state.stack).toHaveLength(1);
        expect(zoneIds(state, "hand")).toHaveLength(0);
    });

    it("the kept answered choice never crosses the wire", () => {
        const state = mayPayBoard(["rip"]);
        accept(state);
        const projected = projectPublicState(state, 1, "p2");
        expect(projected.suspendedCostPayment?.commit).toBe("choice-answer");
        expect(projected.suspendedCostPayment?.answeredChoice).toBeUndefined();
    });

    it("Rest in Peace first exiles it, and the resolution finishes", () => {
        const state = mayPayBoard(["rip"]);
        accept(state);
        answer(state, REST_IN_PEACE);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bs");
        expect(zoneIds(state, "library")).not.toContain("bs");
        expect(state.stack).toHaveLength(0);
        expect(zoneIds(state, "hand")).toHaveLength(1);
        expect(state.suspendedCostPayment).toBeUndefined();
    });

    it("its own clause first shuffles it into the library", () => {
        const state = mayPayBoard(["rip"]);
        accept(state);
        answer(state, BLIGHTSTEEL);
        // Shuffled in, it may be the card the spell then draws.
        expect([
            ...zoneIds(state, "library"),
            ...zoneIds(state, "hand"),
        ]).toContain("bs");
        expect(zoneIds(state, "exile")).not.toContain("bs");
        expect(state.stack).toHaveLength(0);
    });

    it("two Rest in Peace exile it alike: the cost is paid and nobody is asked", () => {
        const state = mayPayBoard(["rip1", "rip2"], "bears");
        accept(state, "bears");
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bears");
        expect(state.stack).toHaveLength(0);
        expect(state.suspendedCostPayment).toBeUndefined();
    });
});

describe("CR 614.12 / 616.1 — a land's entry pay answer pays its life as a unit", () => {
    // p1 plays Steam Vents and pays 2 life beside two life-loss replacements.
    const shockBoard = (defs: [string, CardDefinition][]) => {
        const shock = makeInstance(steamVents().id, {
            id: "shock",
            zone: "hand",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [shock],
                    battlefield: defs.map(([id, def]) =>
                        permanent(def.id, "p1", id)
                    ),
                }),
                makePlayer("p2"),
            ],
        });
        applyPlayLand(state, getPlayer(state, "p1"), "shock");
        expect(state.pendingChoices?.[0]?.kind).toBe("land-entry-tapped");
        return state;
    };
    const accept = (state: GameState) =>
        applyLandEntrySubmit(state, { playerId: "p1", accept: true });

    it("asks the paying player before the life is paid or the land enters", () => {
        const state = shockBoard([
            ["c", CONSUME],
            ["m", MARK],
        ]);
        accept(state);
        expectAskedBeforePaying(
            state,
            "p1",
            [lifeOption("c", CONSUME), lifeOption("m", MARK)],
            "land-entry-tapped"
        );
        expect(zoneIds(state, "hand")).toContain("shock");
        expect(getPlayer(state, "p2").life).toBe(20);
    });

    it("the marking effect first costs p2 a life, and the land enters untapped", () => {
        const state = shockBoard([
            ["c", CONSUME],
            ["m", MARK],
        ]);
        accept(state);
        answer(state, lifeOption("m", MARK));
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(getPlayer(state, "p2").life).toBe(19);
        const land = getPlayer(state, "p1").battlefield.find(
            (c) => c.id === "shock"
        );
        expect(land?.isTapped).toBe(false);
        expect(state.suspendedCostPayment).toBeUndefined();
    });

    it("the consuming effect first leaves p2's life alone", () => {
        const state = shockBoard([
            ["c", CONSUME],
            ["m", MARK],
        ]);
        accept(state);
        answer(state, lifeOption("c", CONSUME));
        expect(getPlayer(state, "p2").life).toBe(20);
        expect(zoneIds(state, "battlefield")).toContain("shock");
    });

    it("two consuming effects end it alike: nobody is asked", () => {
        const state = shockBoard([
            ["c", CONSUME],
            ["c2", CONSUME_B],
        ]);
        accept(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "battlefield")).toContain("shock");
        expect(state.suspendedCostPayment).toBeUndefined();
    });
});

describe("CR 614 / 616.1 — Zur's Weirding's draw-step pay answer pays its life as a unit", () => {
    // p1's draw step under p2's Zur's Weirding: p2 pays 2 life to bin the
    // revealed card, beside two life-loss replacements.
    const drawStepBoard = (defs: [string, CardDefinition][]) => {
        const state = makeState({
            turn: 2,
            phase: "UPKEEP",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { library: library("p1", 3) }),
                makePlayer("p2", {
                    battlefield: [
                        permanent(zursWeirding().id, "p2", "zurs"),
                        ...defs.map(([id, def]) => permanent(def.id, "p2", id)),
                    ],
                }),
            ],
        });
        advancePhase(state); // → DRAW
        expect(state.pendingChoices?.[0]?.kind).toBe("draw-replacement");
        return state;
    };

    it("asks the paying player before the life is paid or the card is binned", () => {
        const state = drawStepBoard([
            ["c", CONSUME],
            ["m", MARK],
        ]);
        finalizeDrawReplacementPay(state, true);
        expectAskedBeforePaying(
            state,
            "p2",
            [lifeOption("c", CONSUME), lifeOption("m", MARK)],
            "draw-replacement"
        );
        expect(zoneIds(state, "library")).toContain("p1-lib-0");
        expect(getPlayer(state, "p2").life).toBe(20);
    });

    it("the answer bins the revealed card and hands priority to the active player", () => {
        const state = drawStepBoard([
            ["c", CONSUME],
            ["m", MARK],
        ]);
        finalizeDrawReplacementPay(state, true);
        answer(state, lifeOption("m", MARK));
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(getPlayer(state, "p2").life).toBe(19);
        expect(zoneIds(state, "graveyard")).toEqual(["p1-lib-0"]);
        expect(zoneIds(state, "hand")).toHaveLength(0);
        expect(state.priorityPlayerId).toBe("p1");
        expect(state.suspendedCostPayment).toBeUndefined();
    });

    it("two consuming effects end it alike: nobody is asked", () => {
        const state = drawStepBoard([
            ["c", CONSUME],
            ["c2", CONSUME_B],
        ]);
        finalizeDrawReplacementPay(state, true);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "graveyard")).toEqual(["p1-lib-0"]);
        expect(state.suspendedCostPayment).toBeUndefined();
    });
});
