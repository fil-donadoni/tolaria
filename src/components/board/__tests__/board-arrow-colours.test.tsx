// Issue #11688 — the rendered arrows of ONE combat, read from both seats: my
// arrows take the self colour, the other player's the opponent colour, a
// target the target colour (PRD #11670, stories 58-61). The decider of an
// attack is the attacking player (CR 508.1a), of a block the defending player
// (CR 509.1a).
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { ArrowAnchorProvider } from "~/hooks/useArrowAnchors";
import { useArrowAnchors, type AnchorKind } from "~/hooks/arrowAnchorContext";
import type { AnchorPoint, ManualArrowPair } from "~/lib/target-arrow-geometry";
import type { Combat, StackItem } from "~/types/game";
import BoardArrows from "../board-arrows";

afterEach(cleanup);

const ANCHORS: { kind: AnchorKind; id: string; point: AnchorPoint }[] = [
    { kind: "permanent", id: "atk", point: { x: 100, y: 300 } },
    { kind: "permanent", id: "free", point: { x: 300, y: 300 } },
    { kind: "permanent", id: "blk", point: { x: 100, y: 100 } },
    { kind: "player", id: "p2", point: { x: 10, y: 10 } },
    { kind: "stack", id: "trick", point: { x: 500, y: 200 } },
];

function Publisher() {
    const registry = useArrowAnchors();
    const publish = registry?.publish;
    useEffect(() => {
        for (const a of ANCHORS) publish?.(a.kind, a.id, a.point);
    }, [publish]);
    return null;
}

const COMBAT = {
    attackerIds: ["atk", "free"],
    confirmed: true,
    blockerAssignments: { blk: ["atk"] },
    blockersConfirmed: true,
} as unknown as Combat;

const STACK = [
    {
        id: "trick",
        card: { id: "def" },
        castById: "p2",
        targets: [{ type: "permanent", id: "blk" }],
    },
] as unknown as StackItem[];

function renderFrom(viewerId: string, extraArrows?: ManualArrowPair[]) {
    const { container } = render(
        <div data-board-root>
            <ArrowAnchorProvider>
                <Publisher />
                <BoardArrows
                    stack={STACK}
                    combat={COMBAT}
                    activePlayerId="p1"
                    defenderId="p2"
                    viewerId={viewerId}
                    extraArrows={extraArrows}
                />
            </ArrowAnchorProvider>
        </div>
    );
    return (key: string) => {
        const el = container.querySelector(`path[data-arrow-key="${key}"]`);
        expect(el, key).not.toBeNull();
        return {
            hue: el!.getAttribute("data-arrow-hue"),
            stroke: el!.getAttribute("stroke"),
            dash: el!.getAttribute("stroke-dasharray"),
            head: el!.getAttribute("marker-end"),
            strength: el!.getAttribute("data-arrow-strength"),
            container,
        };
    };
}

const ATTACK = "attack:atk->p2";
const BLOCK = "block:blk->atk";
const TARGET = "trick->permanent:blk:";

describe("arrow colours in one combat, from both seats", () => {
    it("the attacking player reads their attacks as own, the blocks as theirs", () => {
        const at = renderFrom("p1");
        expect(at(ATTACK).hue).toBe("self");
        expect(at("attack:free->p2").hue).toBe("self");
        expect(at(BLOCK).hue).toBe("opponent");
        expect(at(TARGET).hue).toBe("target");
    });

    it("the defending player reads the same combat the other way round", () => {
        const at = renderFrom("p2");
        expect(at(ATTACK).hue).toBe("opponent");
        expect(at(BLOCK).hue).toBe("self");
        // Their own trick: still the target colour.
        expect(at(TARGET).hue).toBe("target");
    });

    it("the painted line and its head carry the arrow's hue, and the head exists", () => {
        const at = renderFrom("p1");
        for (const key of [ATTACK, BLOCK, TARGET]) {
            const { hue, stroke, head, container } = at(key);
            expect(stroke).toContain(`signal-${hue}`);
            const id = /^url\(#(.+)\)$/.exec(head ?? "")?.[1];
            const marker = container.querySelector(`marker[id="${id}"]`);
            expect(marker?.innerHTML).toContain(`signal-${hue}`);
        }
    });

    it("the three kinds are drawn with three line styles", () => {
        const at = renderFrom("p1");
        const dashes = [ATTACK, BLOCK, TARGET].map((k) => at(k).dash);
        expect(new Set(dashes).size).toBe(3);
        expect(dashes[0]).toBeNull();
    });

    it("a target arrow rests at the same strength as a combat arrow", () => {
        const at = renderFrom("p1");
        expect(at(TARGET).strength).toBe(at(ATTACK).strength);
    });

    it("a Manual Mode pointer is a target arrow: it names no combat role", () => {
        const at = renderFrom("p1", [{ key: "m", fromId: "atk", toId: "blk" }]);
        expect(at("m").hue).toBe("target");
    });
});
