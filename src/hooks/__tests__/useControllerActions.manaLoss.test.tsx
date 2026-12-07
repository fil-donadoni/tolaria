// A manual pass over floating mana asks first (CR 500.5): Pass, Space, Pass
// Turn and Pass Until Action, with the dialog the controller surfaces mount.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import type { Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import {
    AttackSequenceContext,
    type AttackSequence,
} from "~/hooks/useAttackSequence";
import { makeAttackSequence } from "./attack-sequence.fixture";
import { resetPendingGameIntents } from "~/lib/pending-intent-store";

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
        "declareAttackers",
        "confirmBlockers",
        "confirmDamage",
        "passPriority",
        "autoTapForPayment",
        "autoTapForAttackTax",
        "cancelAttackTax",
        "endTurn",
        "passUntilAction",
        "cancelAutoPass",
        "submitMayPay",
        "submitLandEntryChoice",
        "submitDrawReplacementPay",
        "submitReplacementOrder",
        "submitMiracleReveal",
    ];
    const game: Record<string, string> = {};
    for (const n of names) game[n] = n;
    return { api: { game } };
});
import {
    mockInstanceManaCost,
    type ManaCostSource,
} from "~/lib/testing/convex-cards-mock";
vi.mock("@convex/cards", () => ({
    getInstanceManaCost: (c: ManaCostSource) => mockInstanceManaCost(c),
    getDefinition: () => ({ id: "plain", name: "T", staticEffects: [] }),
    tryGetDefinition: () => ({ id: "plain", name: "T", staticEffects: [] }),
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

/** The prompt's primary action — null = no choice of the viewer's is open. */
const mockPrimaryAction: { canConfirm: boolean; confirm: () => void } | null =
    null;
vi.mock("~/hooks/usePendingChoicePrimaryAction", () => ({
    usePendingChoicePrimaryAction: () => mockPrimaryAction,
}));

import { useControllerActions } from "../useControllerActions";

import ManaLossConfirmDialog from "~/components/board/mana-loss-confirm-dialog";

function player(id: string, black: number): Player {
    return {
        id,
        name: id,
        bgColor: "#000",
        life: 20,
        hand: [],
        library: { count: 0 },
        graveyard: [],
        exile: [],
        battlefield: [],
        manaPool: { W: 0, U: 0, B: black, R: 0, G: 0, C: 0 },
    } as Player;
}

const SEQUENCE: AttackSequence = makeAttackSequence();

function Harness() {
    const { actions, manaLossConfirm } = useControllerActions();
    return (
        <>
            {actions.map((a) => (
                <button key={a.key} onClick={a.onClick}>
                    {a.label}
                </button>
            ))}
            <ManaLossConfirmDialog confirm={manaLossConfirm} />
        </>
    );
}

function renderBoard({ black = 3, stackCount = 0 } = {}) {
    const ctx = {
        gameId: "game-id",
        playerId: "me",
        activePlayerId: "me",
        priorityPlayerId: "me",
        phase: "PRECOMBAT_MAIN",
        stackCount,
        stackItems: [],
        allPlayers: [player("me", black), player("opp", 0)],
    } as unknown as NonNullable<React.ContextType<typeof GameContext>>;
    render(
        <GameContext value={ctx}>
            <AttackSequenceContext value={SEQUENCE}>
                <Harness />
            </AttackSequenceContext>
        </GameContext>
    );
}

async function click(name: string) {
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name }));
    });
}

const dialog = () => screen.queryByRole("dialog", { name: "Unspent mana" });
const sent = () => calls.map((c) => c.ref);

describe("manual pass over floating mana (CR 500.5)", () => {
    beforeEach(() => {
        calls.length = 0;
        resetPendingGameIntents();
    });

    it("opens the dialog, and Cancel sends nothing", async () => {
        renderBoard();
        await click("Pass");
        expect(dialog()).not.toBeNull();
        await click("Cancel");
        expect(dialog()).toBeNull();
        expect(sent()).toEqual([]);
    });

    it("Pass and lose mana sends exactly one pass", async () => {
        renderBoard();
        await click("Pass");
        await click("Pass and lose mana");
        expect(sent()).toEqual(["passPriority"]);
        expect(dialog()).toBeNull();
    });

    it("Space asks too, and a second Space sends nothing", async () => {
        renderBoard();
        const space = () =>
            act(async () => {
                window.dispatchEvent(
                    new KeyboardEvent("keydown", { code: "Space", key: " " })
                );
            });
        await space();
        expect(dialog()).not.toBeNull();
        await space();
        expect(sent()).toEqual([]);
    });

    it("passes with no dialog while the stack is non-empty", async () => {
        renderBoard({ stackCount: 1 });
        await click("Pass");
        expect(dialog()).toBeNull();
        expect(sent()).toEqual(["passPriority"]);
    });

    it("passes with no dialog on an empty pool", async () => {
        renderBoard({ black: 0 });
        await click("Pass");
        expect(sent()).toEqual(["passPriority"]);
    });

    it.each([
        ["Pass Turn", "endTurn"],
        ["Pass Until Action", "passUntilAction"],
    ])("%s asks before arming", async (label, mutation) => {
        renderBoard({ stackCount: 1 });
        await click(label);
        expect(dialog()).not.toBeNull();
        expect(sent()).toEqual([]);
        await click("Pass and lose mana");
        expect(sent()).toEqual([mutation]);
    });
});
