// Bargain (CR 702.166) — the cost half as an additional-cost entry, and the
// face-down tutor exile its first card prints ("Search your library for a
// card, exile it face down, then shuffle", CR 406.3). Every case runs the real
// announcement (`finalizeTargetSelection`) or the real resolution
// (`resolveTopOfStack`), and the face-down read goes through
// `projectPublicState`, the only thing the client sees.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import { bargainCost } from "../../cards/abilities/bargain";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { finalizeTargetSelection, selectSacrificeOnState } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { canPayKickerLegs } from "../kicker";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import {
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

const GRIZZLY = getCardByName("Grizzly Bears").id;
const MANA_VAULT = getCardByName("Mana Vault").id;
const PESTILENCE = getCardByName("Pestilence").id;
const FOREST = getCardByName("Forest").id;
const SHIVAN_DRAGON = getCardByName("Shivan Dragon").id;

const PROBE_ID = "test:bargain-probe";
const probe: CardDefinition = {
    id: PROBE_ID,
    rarity: "common",
    name: "Bargain Probe",
    manaCost: { X: 1 },
    types: ["Sorcery"],
    kickers: [bargainCost()],
    effects: [],
};
registerTokenDefinition(probe);

function permanent(
    definitionId: string,
    id: string,
    extra: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(definitionId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        ...extra,
    });
}

function canBargain(battlefield: CardInstanceState[]): boolean {
    const state = makeState({
        players: [makePlayer("p1", { battlefield }), makePlayer("p2")],
    });
    return canPayKickerLegs(
        state,
        getPlayer(state, "p1"),
        probe,
        { bargain: 1 },
        "cast",
        undefined
    );
}

describe("Bargain — the cost (CR 702.166a)", () => {
    it("is payable with an artifact, an enchantment or a token", () => {
        expect(canBargain([permanent(MANA_VAULT, "vault")])).toBe(true);
        expect(canBargain([permanent(PESTILENCE, "pest")])).toBe(true);
        expect(
            canBargain([permanent(GRIZZLY, "bear-token", { isToken: true })])
        ).toBe(true);
    });

    it("is not payable with only a nontoken creature and a land", () => {
        expect(
            canBargain([permanent(GRIZZLY, "bear"), permanent(FOREST, "f")])
        ).toBe(false);
    });

    it("sacrifices the picked token and records the spell as bargained, never kicked (CR 702.166b, 702.33d)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [permanent(PROBE_ID, "cast", { zone: "hand" })],
                    battlefield: [
                        permanent(GRIZZLY, "bear"),
                        permanent(GRIZZLY, "bear-token", { isToken: true }),
                    ],
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 1 },
                }),
                makePlayer("p2"),
            ],
        });
        finalizeTargetSelection(
            state,
            {
                playerId: "p1",
                cardInstanceId: "cast",
                targetType: "any",
                count: 0,
                selected: [],
                kickerPayments: { bargain: 1 },
            },
            "p1"
        );
        expect(state.pendingCast?.sacrificeSelection?.requirements).toEqual([
            {
                filter: bargainCost().permanent!.filter,
                count: 1,
                explicit: true,
            },
        ]);
        selectSacrificeOnState(state, {
            playerId: "p1",
            cardInstanceId: "bear-token",
        });
        const item = state.stack.find((s) => s.id === "cast");
        expect(item?.unkickedCostPayments).toEqual({ bargain: 1 });
        expect(item?.kickerPayments).toBeUndefined();
        expect(getPlayer(state, "p1").battlefield.map((c) => c.id)).toEqual([
            "bear",
        ]);
    });
});

/** Beseech the Mirror's script, as the compiler lowers it. */
function beseechScript(bind: string): EffectOp[] {
    return [
        {
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            count: 1,
            prompt: "Search your library for a card.",
            bind,
        },
        {
            op: "moveZone",
            cards: { ref: bind },
            player: "controller",
            from: "library",
            to: "exile",
            faceDown: true,
        },
        { op: "libraryLook", action: "shuffle", player: "controller" },
        {
            op: "if",
            predicate: {
                left: { additionalCostPaid: "bargain" },
                op: "ge",
                right: 1,
            },
            then: [
                {
                    op: "castDuringResolution",
                    player: "controller",
                    card: { ref: bind },
                    source: "exile",
                    free: true,
                    manaValueAtMost: 4,
                    resultBind: "$cast",
                },
            ],
        },
        {
            op: "if",
            predicate: { not: { binding: "$cast" } },
            then: [
                {
                    op: "moveZone",
                    cards: { ref: bind },
                    player: "controller",
                    from: "exile",
                    to: "hand",
                },
            ],
        },
    ];
}

const BESEECH_ID = "test:bargain-beseech-shape";
registerTokenDefinition({
    id: BESEECH_ID,
    rarity: "common",
    name: "Beseech Shape",
    manaCost: { X: 1, B: 3 },
    types: ["Sorcery"],
    kickers: [bargainCost()],
    effects: beseechScript("$found"),
});

function resolveBeseech(opts: {
    bargained: boolean;
    target: string;
}): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: [
                    permanent(opts.target, "wanted", { zone: "library" }),
                    permanent(FOREST, "other", { zone: "library" }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    const item = pushSpell(state, BESEECH_ID, "p1");
    if (opts.bargained) item.unkickedCostPayments = { bargain: 1 };
    resolveTopOfStack(state);
    submit(state, ["wanted"]);
    return state;
}

function submit(state: GameState, ids: string[]): void {
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: ids,
    });
}

function zoneIds(state: GameState, zone: "hand" | "exile"): string[] {
    return getPlayer(state, "p1")[zone].map((c) => c.id);
}

describe("Beseech the Mirror's tutor (CR 406.3, 702.166b)", () => {
    it("exiles the found card face down, known to its searcher alone (CR 406.3)", () => {
        const state = resolveBeseech({ bargained: true, target: GRIZZLY });
        const seen = (viewer: string) =>
            projectPublicState(state, 1, viewer).players[0].exile.find(
                (c) => c.id === "wanted"
            );
        expect(seen("p1")?.card.id).toBe(GRIZZLY);
        expect(seen("p2")?.faceDown).toBe(true);
        expect(seen("p2")?.card.id).not.toBe(GRIZZLY);
    });

    it("bargained: offers the card, and a cast puts it on the stack, not into the hand", () => {
        const state = resolveBeseech({ bargained: true, target: GRIZZLY });
        expect(state.pendingChoices?.[0]?.choiceId).toBe("cdr:decide");
        submit(state, ["cast"]);
        expect(state.stack.some((s) => s.id === "wanted")).toBe(true);
        expect(zoneIds(state, "hand")).not.toContain("wanted");
    });

    it("bargained but declined: the card goes to the hand", () => {
        const state = resolveBeseech({ bargained: true, target: GRIZZLY });
        submit(state, ["decline"]);
        expect(zoneIds(state, "hand")).toEqual(["wanted"]);
        expect(zoneIds(state, "exile")).toEqual([]);
    });

    it("not bargained: no offer, the card goes to the hand", () => {
        const state = resolveBeseech({ bargained: false, target: GRIZZLY });
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(zoneIds(state, "hand")).toEqual(["wanted"]);
    });

    it("bargained, mana value above 4: no offer, the card goes to the hand", () => {
        const state = resolveBeseech({
            bargained: true,
            target: SHIVAN_DRAGON,
        });
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(zoneIds(state, "hand")).toEqual(["wanted"]);
    });
});
