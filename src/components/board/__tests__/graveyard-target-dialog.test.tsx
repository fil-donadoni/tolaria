// Graveyard target dialog routing + cancel + disable-while-pending (#314).
// Mirrors the board targeting-choice test's mutation-capture pattern.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { CardInstance, PendingTarget, Player } from "~/types/game";

type MutArgs = Record<string, unknown>;
type MutFn = (args?: MutArgs) => Promise<void>;
// selectTarget stays pending (promise never resolves) so the dialog's
// in-flight `isPending` state is observable in the disable-while-pending test.
const selectTarget = vi.fn<MutFn>(() => new Promise<void>(() => {}));
const cancelTarget = vi.fn<MutFn>(() => Promise.resolve());
const confirmTargets = vi.fn<MutFn>(() => Promise.resolve());
const noop = vi.fn<MutFn>(() => Promise.resolve());

const MUTATIONS: Record<string, ReturnType<typeof vi.fn>> = {
    selectTarget,
    cancelTarget,
    confirmTargets,
};

vi.mock("convex/react", () => ({
    useMutation: (ref: { _name: string }) => MUTATIONS[ref._name] ?? noop,
    useQuery: () => undefined,
}));

vi.mock("@convex/_generated/api", () => {
    const game: Record<string, { _name: string }> = {};
    for (const n of ["selectTarget", "cancelTarget", "confirmTargets"])
        game[n] = { _name: n };
    return { api: { game } };
});

// Inert card image so the picker renders a clickable node without art loading.
vi.mock("~/components/cards/card-image", () => ({
    default: ({ card }: { card: { id: string } }) => (
        <div data-testid={`card-img-${card.id}`} />
    ),
}));

import { getCardByName, getDefinition } from "@convex/cards";
import type { StackItem } from "~/types/game";
import {
    MinimizedChoiceContext,
    useMinimizedChoiceState,
} from "~/hooks/useMinimizedChoice";
import GraveyardTargetDialog from "../graveyard-target-dialog";

const BEARS = getCardByName("Grizzly Bears").id;

function gyCard(id: string, ownerId: string): CardInstance {
    return {
        id,
        card: { id: BEARS },
        controllerId: ownerId,
        ownerId,
        zone: "graveyard",
        isTapped: false,
        types: ["Creature"],
    } as CardInstance;
}

function player(id: string, name: string, graveyard: CardInstance[]): Player {
    return {
        id,
        name,
        bgColor: "#000",
        life: 20,
        hand: [],
        library: { count: 0 },
        graveyard,
        exile: [],
        battlefield: [],
        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
    };
}

function pending(over: Partial<PendingTarget>): PendingTarget {
    return {
        playerId: "me",
        cardInstanceId: "src",
        targetType: "Creature",
        count: 1,
        zone: "graveyard",
        selected: [],
        ...over,
    } as PendingTarget;
}

/** The dialog under the board's own collapse state, with a stand-in for the
 *  controller's way back. */
function Harness({
    pt,
    players,
    stack,
}: {
    pt: PendingTarget;
    players: Player[];
    stack: StackItem[];
}) {
    const minimized = useMinimizedChoiceState(undefined, pt);
    return (
        <MinimizedChoiceContext value={minimized}>
            {minimized.isMinimized && (
                <button onClick={minimized.restore}>Back to the choice</button>
            )}
            <GraveyardTargetDialog
                pendingTarget={pt}
                allPlayers={players}
                stack={stack}
                gameId={"g1" as never}
                playerId="me"
                activePlayerId="me"
            />
        </MinimizedChoiceContext>
    );
}

function renderDialog(
    pt: PendingTarget,
    players: Player[],
    stack: StackItem[] = []
) {
    const ui = (next: PendingTarget) => (
        <Harness pt={next} players={players} stack={stack} />
    );
    const view = render(ui(pt));
    return { ...view, show: (next: PendingTarget) => view.rerender(ui(next)) };
}

const button = (name: string | RegExp) =>
    screen.queryByRole("button", { name });
const lookAtTheBoard = () => fireEvent.click(button(/Look at the board/)!);

beforeEach(() => {
    selectTarget.mockClear();
    cancelTarget.mockClear();
    confirmTargets.mockClear();
});
afterEach(cleanup);

describe("GraveyardTargetDialog routing (#314)", () => {
    it("single eligible graveyard → card picker opens directly (no tab strip)", () => {
        const me = player("me", "Me", [gyCard("m1", "me")]);
        const opp = player("opp", "Opp", []);
        renderDialog(pending({ controller: "you" }), [me, opp]);

        // No graveyard tabs; the card is directly pickable.
        expect(screen.queryByText("My graveyard")).toBeNull();
        expect(screen.getByTestId("card-img-m1")).toBeTruthy();
    });

    // QA: every candidate card must show a PERSISTENT yellow ring (not
    // hover-only) so the legal picks are visible without moving the mouse —
    // the same signal-pending/signal-self convention `cards-pile.tsx` uses,
    // now shared via `pickerRingClass` (~/lib/picker-ring).
    it("candidate cards show the persistent yellow candidate ring", () => {
        const me = player("me", "Me", [gyCard("m1", "me"), gyCard("m2", "me")]);
        renderDialog(pending({ controller: "you" }), [me]);

        const btn = screen.getByTestId("card-img-m1").closest("button")!;
        expect(btn.className).toContain("card-ring-candidate");
        expect(btn.className).not.toContain("card-ring-selected");
    });

    // QA (Restock): a 2-target spell's first pick stayed on the yellow
    // candidate ring forever — `GraveyardCardPicker` never read
    // `pendingTarget.selected`. It must switch to the green picked ring
    // (card-ring-selected) once a card is already selected, mirroring the
    // battlefield/hand target flows.
    it("already-selected candidates show the green picked ring, not yellow", () => {
        const me = player("me", "Me", [gyCard("m1", "me"), gyCard("m2", "me")]);
        renderDialog(
            pending({
                controller: "you",
                count: 2,
                selected: [{ type: "graveyard-card", id: "m1" } as never],
            }),
            [me]
        );

        const pickedBtn = screen.getByTestId("card-img-m1").closest("button")!;
        expect(pickedBtn.className).toContain("card-ring-selected");
        expect(pickedBtn.className).not.toContain("card-ring-candidate");

        const candidateBtn = screen
            .getByTestId("card-img-m2")
            .closest("button")!;
        expect(candidateBtn.className).toContain("card-ring-candidate");
        expect(candidateBtn.className).not.toContain("card-ring-selected");
    });

    it("two eligible graveyards (controller: any) → persistent tabs, first shown by default", () => {
        const me = player("me", "Me", [gyCard("m1", "me")]);
        const opp = player("opp", "Opp", [gyCard("o1", "opp")]);
        renderDialog(pending({ controller: "any" }), [me, opp]);

        // Both tabs are always visible AND the first graveyard's cards show
        // immediately (Arena parity — no separate choice step).
        expect(screen.getByText("My graveyard")).toBeTruthy();
        expect(screen.getByText("Opponent's graveyard")).toBeTruthy();
        expect(screen.getByTestId("card-img-m1")).toBeTruthy();
        expect(screen.queryByTestId("card-img-o1")).toBeNull();

        // Switch to the opponent's graveyard → its card replaces the previous.
        // The tabs stay visible so the chooser can switch back at any time.
        fireEvent.click(screen.getByText("Opponent's graveyard"));
        expect(screen.getByTestId("card-img-o1")).toBeTruthy();
        expect(screen.queryByTestId("card-img-m1")).toBeNull();
        expect(screen.getByText("My graveyard")).toBeTruthy();

        // Switch back — the first graveyard's card returns without any cancel.
        fireEvent.click(screen.getByText("My graveyard"));
        expect(screen.getByTestId("card-img-m1")).toBeTruthy();
        expect(screen.queryByTestId("card-img-o1")).toBeNull();
        expect(cancelTarget).not.toHaveBeenCalled();
    });

    it("picking a card submits selectTarget with the owning player's id", () => {
        const me = player("me", "Me", [gyCard("m1", "me")]);
        const opp = player("opp", "Opp", [gyCard("o1", "opp")]);
        renderDialog(pending({ controller: "any" }), [me, opp]);

        fireEvent.click(screen.getByText("Opponent's graveyard"));
        fireEvent.click(screen.getByTestId("card-img-o1"));

        expect(selectTarget).toHaveBeenCalledTimes(1);
        expect(selectTarget.mock.calls[0][0]).toMatchObject({
            gameId: "g1",
            playerId: "me",
            targetType: "graveyard-card",
            targetId: "o1",
            targetPlayerId: "opp",
        });
    });

    it("subtitle reflects the real remaining count for a 2-target spell (Restock)", () => {
        const me = player("me", "Me", [gyCard("m1", "me"), gyCard("m2", "me")]);
        renderDialog(pending({ controller: "you", count: 2, selected: [] }), [
            me,
        ]);

        expect(screen.getAllByText("Select 2 targets").length).toBeGreaterThan(
            0
        );
        expect(screen.queryByText(/Choose a card/i)).toBeNull();
    });

    it("subtitle falls back to the singular label once only one target remains", () => {
        const me = player("me", "Me", [gyCard("m1", "me"), gyCard("m2", "me")]);
        renderDialog(
            pending({
                controller: "you",
                count: 2,
                selected: [{ type: "graveyard-card", id: "m1" } as never],
            }),
            [me]
        );

        expect(
            screen.getAllByText(/Select a creature from your graveyard/i).length
        ).toBeGreaterThan(0);
    });

    it("buttons disable while the selectTarget mutation is in flight", () => {
        const me = player("me", "Me", [gyCard("m1", "me"), gyCard("m2", "me")]);
        renderDialog(pending({ controller: "you" }), [me]);

        const firstBtn = screen.getByTestId("card-img-m1").closest("button")!;
        const secondBtn = screen.getByTestId("card-img-m2").closest("button")!;
        expect(firstBtn.disabled).toBe(false);

        // Fire the mutation — it stays pending (promise unresolved).
        fireEvent.click(firstBtn);
        expect(selectTarget).toHaveBeenCalledTimes(1);
        // Both picker buttons must now be disabled.
        expect(firstBtn.disabled).toBe(true);
        expect(secondBtn.disabled).toBe(true);

        // A second click while pending is a no-op.
        fireEvent.click(secondBtn);
        expect(selectTarget).toHaveBeenCalledTimes(1);
    });
});

const EMPEROR = getDefinition(getCardByName("Emperor of Bones").id);
const REGROWTH = getCardByName("Regrowth");

/** The Emperor of Bones trigger: "exile up to one target card from a
 *  graveyard" (CR 603.3d). */
const TRIGGER: Partial<PendingTarget> = {
    kind: "trigger",
    cardInstanceId: "trig1",
    targetType: "card",
    controller: "any",
    count: { min: 0, max: 1 },
};
function triggerItem(): StackItem {
    const ability = EMPEROR.triggeredAbilities!.find((a) =>
        a.oracleText?.includes("from a graveyard")
    )!;
    return {
        id: "trig1",
        card: { id: EMPEROR.id },
        triggeredAbilityId: ability.id,
        controllerId: "me",
    } as unknown as StackItem;
}

describe("GraveyardTargetDialog is a Focused Choice (issue #12181)", () => {
    const me = player("me", "Me", [gyCard("m1", "me"), gyCard("m2", "me")]);
    const RESTOCK = { controller: "you", count: 2 } as const;

    it("collapses and comes back with its picks, and tells the server nothing", () => {
        renderDialog(
            pending({
                ...RESTOCK,
                selected: [{ type: "graveyard-card", id: "m1" } as never],
            }),
            [me]
        );
        expect(screen.getByText("1 of 2")).toBeTruthy();
        lookAtTheBoard();
        expect(screen.queryByRole("dialog")).toBeNull();

        fireEvent.click(button("Back to the choice")!);
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(
            screen.getByTestId("card-img-m1").closest("button")!.className
        ).toContain("card-ring-selected");
        expect(screen.getByText("1 of 2")).toBeTruthy();
        expect(selectTarget).not.toHaveBeenCalled();
        expect(cancelTarget).not.toHaveBeenCalled();
    });

    it("stays collapsed across a pick of the same selection, opens on a new one", () => {
        const { show } = renderDialog(pending(RESTOCK), [me]);
        lookAtTheBoard();
        show(
            pending({
                ...RESTOCK,
                selected: [{ type: "graveyard-card", id: "m1" } as never],
            })
        );
        expect(screen.queryByRole("dialog")).toBeNull();
        show(pending({ ...RESTOCK, cardInstanceId: "another" }));
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("the next target group of one announcement opens expanded (CR 601.2c)", () => {
        const { show } = renderDialog(
            pending({ remainingRequirements: [{ type: "card", count: 1 }] }),
            [me]
        );
        lookAtTheBoard();
        show(pending({ remainingRequirements: [] }));
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("neither Escape nor a click outside declines a trigger's target", () => {
        renderDialog(pending(TRIGGER), [me], [triggerItem()]);
        fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
        fireEvent.keyDown(document, { key: "Escape" });
        const scrim = document.querySelector('[data-slot="dialog-overlay"]')!;
        fireEvent.pointerDown(scrim);
        fireEvent.mouseDown(scrim);
        fireEvent.click(scrim);
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(cancelTarget).not.toHaveBeenCalled();
    });

    it('an "up to one" trigger declines by name: "Choose no target"', () => {
        renderDialog(pending(TRIGGER), [me], [triggerItem()]);
        expect(button("Cancel")).toBeNull();
        expect(button("Done")).toBeNull();
        // An answer like Done, so it sits with the answers (issue #15260).
        expect(
            button("Choose no target")!.closest("[data-focused-choice-footer]")
        ).toBeTruthy();
        fireEvent.click(button("Choose no target")!);
        expect(cancelTarget).toHaveBeenCalledTimes(1);
        expect(cancelTarget.mock.calls[0][0]).toEqual({
            gameId: "g1",
            playerId: "me",
        });
    });

    it("a mandatory trigger offers no way to decline while a card can be picked", () => {
        renderDialog(pending({ ...TRIGGER, count: 1 }), [me], [triggerItem()]);
        expect(button("Choose no target")).toBeNull();
        expect(button("Cancel")).toBeNull();
        cleanup();
        // Nothing to pick must never be a dead end.
        renderDialog(
            pending({ ...TRIGGER, count: 1 }),
            [player("me", "Me", [])],
            [triggerItem()]
        );
        expect(button("Choose no target")).toBeTruthy();
    });

    it("a trigger with its minimum met commits with Done, never gives up", () => {
        renderDialog(
            pending({
                ...TRIGGER,
                count: { min: 1, max: 2 },
                selected: [{ type: "graveyard-card", id: "m1" } as never],
            }),
            [player("me", "Me", [gyCard("m1", "me")])],
            [triggerItem()]
        );
        expect(button("Choose no target")).toBeNull();
        fireEvent.click(button("Done")!);
        expect(confirmTargets).toHaveBeenCalledTimes(1);
    });

    it("Cancel aborts a cast; Done commits a ranged one", () => {
        renderDialog(pending({ count: 1 }), [me]);
        expect(button("Done")).toBeNull();
        expect(
            button("Cancel")!.closest("[data-focused-choice-footer]")
        ).toBeNull();
        fireEvent.click(button("Cancel")!);
        expect(cancelTarget).toHaveBeenCalledTimes(1);
        cleanup();

        renderDialog(
            pending({
                count: { min: 1, max: 2 },
                selected: [{ type: "graveyard-card", id: "m1" } as never],
            }),
            [me]
        );
        fireEvent.click(button("Done")!);
        expect(confirmTargets).toHaveBeenCalledTimes(1);
        expect(cancelTarget).toHaveBeenCalledTimes(1);
    });

    describe('the title names the source, never "spell"', () => {
        const title = () => screen.getByRole("heading").textContent;
        const source = (zone: "hand" | "graveyard" | "exile"): Player => ({
            ...me,
            [zone]: [
                ...me.graveyard.filter(() => zone === "graveyard"),
                { ...gyCard("src", "me"), zone, card: { id: REGROWTH.id } },
            ],
        });

        it.each(["hand", "graveyard", "exile"] as const)(
            "a spell cast from %s: the card's name",
            (zone) => {
                renderDialog(pending({ targetType: "card" }), [source(zone)]);
                expect(title()).toBe(REGROWTH.name);
            }
        );

        it("a trigger: its Oracle text, its source named underneath", () => {
            const item = triggerItem();
            renderDialog(pending(TRIGGER), [me], [item]);
            expect(title()).toContain("exile up to one target card");
            expect(
                screen.getByText(/^Emperor of Bones: select a card/)
            ).toBeTruthy();
        });

        it("an activated ability: its Oracle text", () => {
            const shaman = getCardByName("Deathrite Shaman");
            const ability = shaman.activatedAbilities![0];
            renderDialog(
                pending({
                    kind: "ability",
                    abilityId: ability.id,
                    targetType: "card",
                }),
                [
                    {
                        ...me,
                        battlefield: [
                            {
                                ...gyCard("src", "me"),
                                zone: "battlefield",
                                card: { id: shaman.id },
                            },
                        ],
                    },
                ]
            );
            expect(title()).toContain("target land card from a graveyard");
        });
    });
});
