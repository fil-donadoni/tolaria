// Issue #15271 — a trigger's stack row names the permanent its firing event
// named, so two triggers of one ability can be told apart; a face-down one is
// never named (CR 406.3).
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import type { Player, StackItem } from "~/types/game";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("../../cards/stack-card-image", () => ({
    default: () => <div data-testid="stack-card" />,
}));
vi.mock("@convex/cards", async (orig) => {
    const real = await orig<typeof import("@convex/cards")>();
    return {
        ...real,
        tryGetDefinition: (id: string) =>
            id === "def-bear"
                ? { name: "Grizzly Bears" }
                : real.tryGetDefinition(id),
    };
});

import StackRow from "../stack-row";

function row(eventSubject?: StackItem["eventSubject"]) {
    const item = {
        id: "t1",
        card: { id: "def-talent" },
        controllerId: "me",
        ownerId: "me",
        castById: "me",
        zone: "stack",
        isTapped: false,
        eventSubject,
    } as StackItem;
    return render(
        <StackRow
            item={item}
            order={1}
            isTop
            isTargetable={false}
            onSelect={() => {}}
            onHoverSeed={() => {}}
            dimmed={false}
            arrived={false}
            allPlayers={[{ id: "me", name: "Me" } as Player]}
            viewerId="me"
            stack={[item]}
        />
    );
}

describe("StackRow — the event's object", () => {
    it("names the creature its trigger is about", () => {
        const { getByText } = row({ instanceId: "bear-b", cardId: "def-bear" });
        expect(getByText("For Grizzly Bears")).toBeTruthy();
    });

    it("names nothing for a face-down object", () => {
        const { container } = row({ instanceId: "bear-b" });
        expect(
            container.querySelector("[data-stack-event-subject]")
        ).toBeNull();
    });

    it("looks as before with no event object", () => {
        const { container } = row(undefined);
        expect(
            container.querySelector("[data-stack-event-subject]")
        ).toBeNull();
    });
});
