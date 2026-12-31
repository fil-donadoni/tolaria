// Issue #15422 — in a Focused Choice a right click pins the card preview in
// the LEFT dock, on every card component the choices use.
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, fireEvent, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { getCardByName } from "@convex/cards";
import FocusedChoice from "../focused-choice";
import CardPreview from "~/components/cards/card-preview";
import OrderCard from "~/components/board/library-order/order-card";
import PileCard from "~/components/board/pile-division/pile-card";
import StackAbilityTile from "~/components/board/stack-ability-tile";
import { resetPreviewSingleton } from "~/components/cards/card-preview-singleton";
import type { CardInstance } from "~/types/game";

const BOLT = getCardByName("Lightning Bolt");
const INSTANCE = {
    id: "i1",
    card: { id: BOLT.id },
    controllerId: "p1",
    ownerId: "p1",
} as unknown as CardInstance;

const dock = () => document.querySelector("[data-card-preview-dock]");
const anchored = () => document.querySelector("[data-card-preview-anchored]");

function inChoice(children: ReactNode) {
    return render(
        <FocusedChoice collapsed={false} onCollapse={() => {}} title="Choose">
            <div data-testid="host">{children}</div>
        </FocusedChoice>
    );
}
function rightPress(el: Element) {
    act(() => {
        fireEvent.pointerDown(el, { button: 2 });
    });
    act(() => {
        fireEvent(window, new Event("pointerup"));
    });
}

afterEach(() => {
    cleanup();
    resetPreviewSingleton();
});

describe("right click inside a Focused Choice", () => {
    const tiles: [string, () => ReactNode][] = [
        ["OrderCard", () => <OrderCard defId={BOLT.id} />],
        [
            "PileCard",
            () => (
                <PileCard
                    card={INSTANCE}
                    x={0}
                    y={0}
                    dragging={false}
                    interactive
                    onPointerDown={() => {}}
                />
            ),
        ],
        [
            "StackAbilityTile",
            () => (
                <StackAbilityTile
                    cardId={BOLT.id}
                    abilityText="Deal 3 damage."
                    kind="triggered"
                />
            ),
        ],
        [
            "plain CardPreview",
            () => (
                <CardPreview cardId={BOLT.id} cardName={BOLT.name}>
                    <div>face</div>
                </CardPreview>
            ),
        ],
    ];

    for (const [name, make] of tiles) {
        it(`${name}: opens the left dock, never the anchored panel`, () => {
            const { getByTestId } = inChoice(make());
            const host = getByTestId("host");
            rightPress(host.firstElementChild!.firstElementChild ?? host);
            expect(dock()?.getAttribute("data-card-preview-dock-side")).toBe(
                "left"
            );
            expect(anchored()).toBeNull();
        });
    }

    it("Escape closes it and a second right click on the same card toggles it", () => {
        const { getByTestId } = inChoice(make());
        function make() {
            return <OrderCard defId={BOLT.id} />;
        }
        const target =
            getByTestId("host").firstElementChild!.firstElementChild!;
        rightPress(target);
        expect(dock()).not.toBeNull();
        rightPress(target);
        expect(dock()).toBeNull();
        rightPress(target);
        act(() => {
            fireEvent.keyDown(document, { key: "Escape" });
        });
        expect(dock()).toBeNull();
    });

    it("a click outside closes it; a click inside the dock does not", () => {
        const { getByTestId } = inChoice(<OrderCard defId={BOLT.id} />);
        rightPress(getByTestId("host").firstElementChild!.firstElementChild!);
        act(() => {
            fireEvent.pointerDown(dock()!.firstElementChild!, { button: 0 });
        });
        expect(dock()).not.toBeNull();
        act(() => {
            fireEvent.pointerDown(document.body, { button: 0 });
        });
        expect(dock()).toBeNull();
    });

    it("suppresses the native context menu on the card", () => {
        const { getByTestId } = inChoice(<OrderCard defId={BOLT.id} />);
        const target =
            getByTestId("host").firstElementChild!.firstElementChild!;
        const notCancelled = fireEvent.contextMenu(target);
        expect(notCancelled).toBe(false);
    });
});

describe("outside a Focused Choice", () => {
    it("keeps the anchored placement", () => {
        const { container } = render(
            <CardPreview cardId={BOLT.id} cardName={BOLT.name}>
                <div>face</div>
            </CardPreview>
        );
        rightPress(container.firstElementChild!);
        expect(anchored()).not.toBeNull();
        expect(dock()).toBeNull();
    });
});
