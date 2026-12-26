// CR 702.52a / 616.1e — the dredge pick, GRE → projection → prompt. A dredge
// card in the drawing player's graveyard raises a `replacement-order` choice;
// the chooser's projected options carry the card and its N, and the row shows
// that card with "Dredge N" and a separate "Draw normally" answer.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ReplacementOrderOptions from "~/components/board/replacement-order-options";
import { registerTokenDefinition } from "@convex/cards";
import type { EffectOp } from "@convex/cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { projectPublicState } from "@convex/gameProjections";
import { resolveTopOfStack } from "@convex/gre/state";
import type { CardInstance } from "~/types/game";

afterEach(cleanup);

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const DREDGER = "test-ui-702-52-dredger";
const DRAW_ONE = "test-ui-702-52-draw-one";

beforeAll(() => {
    registerTokenDefinition({
        id: DREDGER,
        name: "Dredging Fixture",
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        staticAbilities: ["dredge 3"],
    });
    registerTokenDefinition({
        id: DRAW_ONE,
        name: DRAW_ONE,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Sorcery"],
        effects: [{ op: "draw", player: "controller", count: 1 } as EffectOp],
    });
});

function projectedPick() {
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: Array.from({ length: 5 }, (_, i) =>
                    makeInstance(BEARS, {
                        id: `lib-${i}`,
                        ownerId: "p1",
                        zone: "library",
                    })
                ),
                graveyard: [
                    makeInstance(DREDGER, {
                        id: "gy-dredger",
                        ownerId: "p1",
                        zone: "graveyard",
                    }),
                ],
            }),
            makePlayer("p2", {}),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    pushSpell(state, DRAW_ONE, "p1");
    resolveTopOfStack(state);
    const view = projectPublicState(state, 1, "p1");
    return {
        options: view.pendingChoices![0].options!,
        graveyard: view.players[0].graveyard as unknown as CardInstance[],
    };
}

describe("ReplacementOrderOptions — the dredge pick (CR 702.52a, CR 616.1e)", () => {
    it("shows the dredge card with its N, and Draw normally as its own answer", () => {
        const { options, graveyard } = projectedPick();
        const onPick = vi.fn();
        render(
            <ReplacementOrderOptions
                options={options}
                graveyard={graveyard}
                disabled={false}
                onPick={onPick}
            />
        );
        const dredge = screen.getByRole("button", {
            name: /^Dredging Fixture: Dredge 3/,
        });
        expect(dredge.textContent).toContain("Dredge 3");
        expect(dredge.querySelector("img, [data-card-id]")).not.toBeNull();
        fireEvent.click(dredge);
        fireEvent.click(screen.getByRole("button", { name: "Draw normally" }));
        expect(onPick.mock.calls).toEqual([
            ["gy-dredger|dredge"],
            ["draw-normally"],
        ]);
    });
});
