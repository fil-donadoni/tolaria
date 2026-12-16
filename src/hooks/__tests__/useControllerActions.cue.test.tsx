// Controller cue (issue #9980): target selection (CR 601.2c) and the Keep /
// Mulligan declaration (CR 103.5) are inputs the viewer owes — the pill reads
// "mine", never "Opponent to act".
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { GameContext } from "~/hooks/useGameContext";

const calls: { ref: string; args: unknown }[] = [];
vi.mock("convex/react", () => ({
    useMutation: (ref: string) => (args: unknown) => {
        calls.push({ ref, args });
        return Promise.resolve(null);
    },
}));
vi.mock("@convex/_generated/api", () => {
    const names = [
        "cancelCast",
        "cancelActivation",
        "confirmAttackers",
        "toggleAttacker",
        "confirmBlockers",
        "confirmDamage",
        "passPriority",
        "autoTapForPayment",
        "autoTapForAttackTax",
        "cancelAttackTax",
        "endTurn",
        "cancelAutoPass",
        "confirmTargets",
        "cancelTarget",
        "finishAssistCasterMana",
        "declineGenericSubstitution",
    ];
    const game: Record<string, string> = {};
    for (const n of names) game[n] = n;
    return { api: { game } };
});
const PLAIN_DEF = { id: "plain", name: "T", staticEffects: [] };
import {
    mockInstanceManaCost,
    type ManaCostSource,
} from "~/lib/testing/convex-cards-mock";
vi.mock("@convex/cards", () => ({
    getInstanceManaCost: (c: ManaCostSource) => mockInstanceManaCost(c),
    getDefinition: () => PLAIN_DEF,
    tryGetDefinition: () => PLAIN_DEF,
}));
vi.mock("@convex/cards/attackRestrictions", () => ({
    globalAttackProhibitionReason: () => undefined,
}));
vi.mock("~/hooks/usePendingChoiceBuffer", () => ({
    usePendingChoiceBuffer: () => ({
        buffer: [],
        toggle: vi.fn(),
        clear: vi.fn(),
        submit: vi.fn(),
        isPending: false,
        lastError: null,
        reportError: vi.fn(),
        dismissError: vi.fn(),
    }),
}));

import { useControllerActions } from "../useControllerActions";

function renderCue(overrides: Record<string, unknown>) {
    const ctx = {
        gameId: "game-id",
        playerId: "me",
        activePlayerId: "me",
        priorityPlayerId: "me",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 0,
        stackItems: [],
        allPlayers: [],
        showAllCards: false,
        debugAllActions: false,
        ...overrides,
    } as unknown as NonNullable<React.ContextType<typeof GameContext>>;
    const wrapper = ({ children }: { children: ReactNode }) => (
        <GameContext value={ctx}>{children}</GameContext>
    );
    return renderHook(() => useControllerActions(), { wrapper });
}

const TARGETS_OWED = {
    playerId: "me",
    kind: "spell",
    cardInstanceId: "c1",
    targetType: "Creature",
    count: { min: 1, max: 3 },
    selected: [],
};

describe("useControllerActions — cue for owed input (#9980)", () => {
    it("reads 'mine' while the viewer chooses targets", () => {
        const { result } = renderCue({
            priorityPlayerId: "opp",
            pendingTarget: TARGETS_OWED,
        });
        expect(result.current.cue).toBe("mine");
    });

    it("reads 'opponent' while the opponent chooses targets", () => {
        const { result } = renderCue({
            priorityPlayerId: "me",
            pendingTarget: { ...TARGETS_OWED, playerId: "opp" },
        });
        expect(result.current.cue).toBe("opponent");
    });

    it("reads 'mine' on the viewer's own mulligan declaration", () => {
        const { result } = renderCue({
            phase: "MULLIGAN",
            priorityPlayerId: "opp",
            mulligan: { declaringPlayerId: "me", mulligansTaken: [0, 0] },
        });
        expect(result.current.cue).toBe("mine");
    });

    it("reads 'opponent' while the opponent declares their mulligan", () => {
        const { result } = renderCue({
            phase: "MULLIGAN",
            priorityPlayerId: "me",
            mulligan: { declaringPlayerId: "opp", mulligansTaken: [0, 0] },
        });
        expect(result.current.cue).toBe("opponent");
    });
});

describe("useControllerActions — target request (issue #11647)", () => {
    const owed = (selected: unknown[]) =>
        renderCue({
            priorityPlayerId: "opp",
            pendingTarget: { ...TARGETS_OWED, selected },
        }).result.current;

    it("names the request, its progress and its instruction", () => {
        const state = owed([{}]);
        expect(state.request).toBe("targets");
        expect(state.requestProgress).toBe("1 of 3");
        expect(state.requestDetail).toContain("add more targets");
    });

    it("offers Done disabled until the minimum, and Cancel always", () => {
        const empty = owed([]);
        expect(empty.actions.map((a) => a.key)).toEqual([
            "confirm-targets",
            "cancel-targets",
        ]);
        expect(empty.actions[0].disabled).toBe(true);
        expect(owed([{}]).actions[0].disabled).toBe(false);
    });

    it("Done and Cancel dispatch the target mutations", () => {
        calls.length = 0;
        const { actions } = owed([{}]);
        actions[0].onClick();
        actions[1].onClick();
        return Promise.resolve().then(() => {
            expect(calls.map((c) => c.ref)).toEqual([
                "confirmTargets",
                "cancelTarget",
            ]);
        });
    });

    it("a sacrifice owed for the attack is a request with no buttons", () => {
        const { result } = renderCue({
            combat: {
                attackerIds: [],
                pendingAttackSacrifice: {
                    playerId: "me",
                    requirements: [
                        { count: 2, filter: { subtypes: ["Island"] } },
                    ],
                    picked: ["x"],
                },
            },
        });
        expect(result.current.request).toBe("sacrifice");
        expect(result.current.requestProgress).toBe("1 of 2");
        expect(result.current.requestDetail).toContain("to attack");
        expect(result.current.actions).toEqual([]);
    });
});

describe("useControllerActions — payment request (issue #11647)", () => {
    const me = {
        id: "me",
        hand: [{ id: "c1", card: { id: "x" } }],
        battlefield: [],
        graveyard: [],
        manaPool: {},
    };
    const cast = (over: Record<string, unknown> = {}) =>
        renderCue({
            allPlayers: [me],
            pendingCast: {
                playerId: "me",
                cardInstanceId: "c1",
                manaCost: { generic: 2 },
                ...over,
            },
        }).result.current;

    it("offers Auto-tap ahead of Cancel while mana is owed", () => {
        const state = cast();
        expect(state.request).toBe("pay-cast");
        expect(state.actions.map((a) => a.key)).toEqual([
            "auto-tap",
            "cancel-cast",
        ]);
        expect(state.requestDetail).toBe("T: pay the casting costs");
    });

    it("Auto-tap dispatches the payment mutation", async () => {
        calls.length = 0;
        cast().actions[0].onClick();
        await Promise.resolve();
        expect(calls.map((c) => c.ref)).toEqual(["autoTapForPayment"]);
    });

    it("offers the assist hand-off once the caster may finish", () => {
        const state = cast({
            manaCost: {},
            assistChoice: { stage: "caster-mana" },
        });
        expect(state.actions.map((a) => a.key)).toEqual([
            "finish-assist-mana",
            "cancel-cast",
        ]);
    });

    it("offers the caster no Auto-tap while the assisting player answers", () => {
        const state = cast({ assistChoice: { stage: "assistant-pay" } });
        expect(state.actions.map((a) => a.key)).toEqual(["cancel-cast"]);
        expect(state.requestDetail).toBeUndefined();
    });

    it("pays an attack tax with Auto-tap or drops the attack", () => {
        const { result } = renderCue({
            combat: {
                attackerIds: ["a"],
                pendingAttackManaTax: {
                    playerId: "me",
                    cost: { generic: 2 },
                },
            },
        });
        expect(result.current.actions.map((a) => a.key)).toEqual([
            "auto-tap",
            "cancel-attack-tax",
        ]);
        expect(result.current.requestDetail).toBe("Pay 2 to attack, or cancel");
    });
});
