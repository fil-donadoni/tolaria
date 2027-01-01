// Issue #15263 — one Targets line per slot, even when two slots name the same
// object; duplicate React keys left a line behind when the targets changed.
import { describe, it, expect, beforeEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import type { Player, StackItem } from "~/types/game";
import StackRowTargets from "../stack-row-targets";

const players = [
    { id: "me", name: "Me" },
    { id: "opp", name: "Opp" },
] as unknown as Player[];

function item(targets: StackItem["targets"]): StackItem {
    return {
        id: "s1",
        card: { id: "def" },
        castById: "me",
        targets,
    } as unknown as StackItem;
}

function ui(it: StackItem) {
    return (
        <StackRowTargets
            item={it}
            allPlayers={players}
            stack={[it]}
            viewerId="me"
        />
    );
}

describe("StackRowTargets keys (issue #15263)", () => {
    beforeEach(() => cleanup());

    it("lists both slots and leaves no line behind when the targets change", () => {
        const dup = item([
            { type: "player", id: "opp" },
            { type: "player", id: "opp" },
        ]);
        const { container, rerender } = render(ui(dup));
        const lines = () =>
            container.querySelectorAll("[data-stack-target-line]");
        expect(lines()).toHaveLength(2);
        rerender(ui(item([{ type: "player", id: "me" }])));
        expect(lines()).toHaveLength(1);
        rerender(
            ui(
                item([
                    { type: "player", id: "opp" },
                    { type: "player", id: "me" },
                ])
            )
        );
        expect(lines()).toHaveLength(2);
    });
});
