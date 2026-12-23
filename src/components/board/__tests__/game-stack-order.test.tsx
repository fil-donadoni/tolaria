// Slice #255 (PRD #249): the stack renders as an ordered spatial element
// showing resolution order — LIFO, the last-cast item resolves first and reads
// first (leftmost). This test asserts the external DOM order against the
// stack's logical order, so the "top resolves first" read survives refactors of
// the tile internals.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    ABOVE_CONTROLLER_POD_EXPR,
    CONTROLLER_POD_BOTTOM_REM,
} from "~/lib/controller-bar-metrics";
import { render, cleanup } from "@testing-library/react";
import type { StackItem } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import { MONARCH_DESIGNATION } from "@convex/cards/designations";
import { TokenPrintsContext } from "~/hooks/useTokenPrints";
import {
    EMPTY_TOKEN_PRINT_INDEX,
    indexTokenPrintRows,
    type TokenPrintIndex,
} from "~/lib/tokenArt";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("~/hooks/useDraggable", () => ({
    useDraggable: () => ({ offset: { x: 0, y: 0 }, dragHandlers: {} }),
}));
vi.mock("~/hooks/use-leader-lines", () => ({
    repositionLeaderLines: () => {},
}));
vi.mock("../drag-handle", () => ({ default: () => null }));
vi.mock("../../cards/stack-card-image", () => ({
    default: ({ card }: { card: StackItem }) => (
        <div data-testid="stack-card" data-card-id={card.id} />
    ),
}));

import GameStack from "../game-stack";

function makeStackItem(id: string): StackItem {
    return {
        id,
        card: { id: "def-" + id },
        controllerId: "me",
        ownerId: "me",
        zone: "stack",
        isTapped: false,
    } as StackItem;
}

function renderStack(
    stack: StackItem[],
    allPlayers: NonNullable<
        React.ContextType<typeof GameContext>
    >["allPlayers"] = [],
    tokenPrints: TokenPrintIndex = EMPTY_TOKEN_PRINT_INDEX
) {
    const value = {
        gameId: "game-id" as never,
        playerId: "me",
        activePlayerId: "me",
        priorityPlayerId: "me",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: stack.length,
        stackItems: [],
        allPlayers,
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: () => {},
    } as React.ContextType<typeof GameContext>;
    return render(
        <GameContext value={value}>
            <TokenPrintsContext value={tokenPrints}>
                <GameStack stack={stack} />
            </TokenPrintsContext>
        </GameContext>
    );
}

beforeEach(() => cleanup());

describe("GameStack resolution order (slice #255)", () => {
    it("renders the stack in LIFO order — top of stack (last cast) first", () => {
        // Logical stack order is bottom → top: 'bottom' was cast first,
        // 'top' last. The top resolves first, so it must render first/leftmost.
        const stack = [
            makeStackItem("bottom"),
            makeStackItem("middle"),
            makeStackItem("top"),
        ];
        const { container } = renderStack(stack);

        const order = Array.from(
            container.querySelectorAll<HTMLElement>("[data-arrow-anchor-stack]")
        ).map((el) => el.getAttribute("data-arrow-anchor-stack"));

        expect(order).toEqual(["top", "middle", "bottom"]);
    });
});

describe("GameStack ability-kind detection (#935)", () => {
    it("renders a delayed triggered ability as an ability tile, not card art", () => {
        // Mishra's Bauble's "Draw a card at the beginning of the next turn's
        // upkeep" delayed trigger (CR 603.7a) must render via StackAbilityTile
        // (a third ability kind alongside activated/triggered), not fall
        // through to the source card image.
        const item = {
            ...makeStackItem("delayed-1"),
            card: { id: "8a720448-017f-4f4a-9501-678245eaed17" }, // Mishra's Bauble
            delayedTriggerId: "next-upkeep-cantrip",
        } as StackItem;
        const { container, queryByTestId } = renderStack([item]);

        expect(
            container.querySelector('[data-arrow-anchor-stack="delayed-1"]')
        ).not.toBeNull();
        // The ability-tile path renders — not the source card image mock.
        expect(queryByTestId("stack-card")).toBeNull();
        expect(container.textContent).toContain(
            "Draw a card at the beginning of the next turn's upkeep."
        );
    });

    it('labels a reflexive trigger "Reflexive trigger" and a true delayed trigger "Delayed trigger" (CR 603.12 vs 603.7, issue #9985)', () => {
        // Inti's "When you do, …" rides the inline delayed-trigger machinery
        // (`delayedTriggerId`) but the engine flags it `reflexiveTrigger`;
        // earthbend's "When it dies or is exiled, return it" is a genuine
        // delayed trigger and carries no flag.
        const reflexive = {
            ...makeStackItem("reflexive-1"),
            card: { id: "fa7a55aa-ae61-4933-b7a4-dcc55dac6fcd" }, // Inti
            delayedTriggerId: "$inline-effects",
            delayedOracleText:
                "When you do, put a +1/+1 counter on target attacking creature.",
            reflexiveTrigger: true,
        } as StackItem;
        const delayed = {
            ...makeStackItem("delayed-2"),
            card: { id: "8a720448-017f-4f4a-9501-678245eaed17" },
            delayedTriggerId: "$inline-effects",
            delayedOracleText: "When it dies or is exiled, return it.",
        } as StackItem;
        const first = renderStack([reflexive]);
        expect(first.container.textContent).toContain("Reflexive trigger");
        expect(first.container.textContent).not.toContain("Delayed trigger");
        first.unmount();
        const second = renderStack([delayed]);
        expect(second.container.textContent).toContain("Delayed trigger");
        expect(second.container.textContent).not.toContain("Reflexive trigger");
    });

    it("renders the Monarch end-step draw as a marker-art triggered ability (CR 725, #1305)", () => {
        // The source-less inherent designation trigger carries `designationId`
        // but no card (`card.id` is ""). It must render with the Monarch marker
        // ART + name, labelled a plain "Triggered ability" — not the empty
        // "Token" placeholder a card-less inline trigger would otherwise show.
        const item = {
            ...makeStackItem("monarch-draw"),
            card: { id: "" },
            delayedTriggerId: "$inline-effects",
            delayedOracleText:
                "At the beginning of the monarch's end step, that player draws a card.",
            designationId: MONARCH_DESIGNATION.id,
        } as StackItem;
        const { container, queryByTestId } = renderStack([item]);

        // Ability-tile path (not the source card image mock).
        expect(queryByTestId("stack-card")).toBeNull();
        // Marker art rendered from the designation's print id.
        const img = container.querySelector("img");
        expect(img?.getAttribute("src")).toContain(
            MONARCH_DESIGNATION.imagePrintId
        );
        // Marker name + triggered-ability label, not "Token"/"Delayed trigger".
        expect(container.textContent).toContain(MONARCH_DESIGNATION.name);
        expect(container.textContent).toContain("Triggered ability");
        expect(container.textContent).not.toContain("Token");
    });

    it("themes the Monarch tile to the crowning card's Token Print when it has one (CR 725, #1305, #4120)", () => {
        // The crowning card's Card ID rides as `sourcePrintId`; its row's
        // "The Monarch" Token Print — not the designation's global
        // `imagePrintId` — is the art, so the tile matches the card.
        const FORTH = "06c053d3-028e-4961-93a5-5b7bb5a8601c"; // Forth Eorlingas!
        const themed = "63455c28-3e53-45b1-8d0b-a5045dab1fb9"; // its LTR marker
        const item = {
            ...makeStackItem("monarch-themed"),
            card: { id: "" },
            delayedTriggerId: "$inline-effects",
            delayedOracleText:
                "At the beginning of the monarch's end step, that player draws a card.",
            designationId: MONARCH_DESIGNATION.id,
            sourcePrintId: FORTH,
        } as StackItem;
        const rows = indexTokenPrintRows([
            {
                printId: FORTH,
                cardId: FORTH,
                tokenPrints: [
                    { name: MONARCH_DESIGNATION.name, tokenPrintId: themed },
                ],
            },
        ]);
        const { container } = renderStack([item], [], rows);

        const img = container.querySelector("img");
        expect(img?.getAttribute("src")).toContain(themed);
        // Not the global fallback printing.
        expect(img?.getAttribute("src")).not.toContain(
            MONARCH_DESIGNATION.imagePrintId
        );
    });

    it("keeps the global marker when the crowning card's printing has no Monarch Token Print (#4120)", () => {
        const item = {
            ...makeStackItem("monarch-unthemed"),
            card: { id: "" },
            delayedTriggerId: "$inline-effects",
            delayedOracleText:
                "At the beginning of the monarch's end step, that player draws a card.",
            designationId: MONARCH_DESIGNATION.id,
            sourcePrintId: "06c053d3-028e-4961-93a5-5b7bb5a8601c",
        } as StackItem;
        const { container } = renderStack([item]);
        expect(container.querySelector("img")?.getAttribute("src")).toContain(
            MONARCH_DESIGNATION.imagePrintId
        );
    });
});

describe("GameStack ability art follows the chosen printing (ADR 0140 §6, issue #4119)", () => {
    const PRINT = "4e50454c-3927-4e7e-b4f6-7f5d5fd9b913"; // Birds, 2ED
    const BIRDS = "55fe6449-1f23-43dc-adee-d144cd505b5c";
    const trigger = (extra: Partial<StackItem>) =>
        ({
            ...makeStackItem("birds-trigger"),
            card: { id: BIRDS },
            delayedTriggerId: "$inline-effects",
            delayedOracleText: "Draw a card.",
            ...extra,
        }) as StackItem;

    it("paints the source's chosen printing, not the definition's", () => {
        const { container } = renderStack([trigger({ imagePrintId: PRINT })]);
        const src = container.querySelector("img")?.getAttribute("src");
        expect(src).toContain(PRINT);
        expect(src).not.toContain(BIRDS);
    });

    it("an unpinned source keeps the definition's printing", () => {
        const { container } = renderStack([trigger({})]);
        expect(container.querySelector("img")?.getAttribute("src")).toContain(
            BIRDS
        );
    });
});

describe("GameStack rows list their targets (issue #9326)", () => {
    it("names a targeted player in the row's Targets block", () => {
        // Superseded decision: the arrows used to be the ONLY representation
        // of "what this targets" (a name chip said WHAT but never WHERE). The
        // Targets block says both — "player", "#N in X's graveyard", "#N on
        // the stack" — so the row now lists every target, at every viewport.
        const item = {
            ...makeStackItem("bolt"),
            castById: "me",
            targets: [{ type: "player" as const, id: "opp" }],
        } as StackItem;
        const { container } = renderStack([item], [
            {
                id: "opp",
                name: "Rival",
                battlefield: [],
                graveyard: [],
            },
        ] as never);

        const line = container.querySelector("[data-stack-target-line]");
        expect(line?.textContent).toContain("Rival");
        expect(container.textContent).toContain("Targets · 1");
    });
});

describe("GameStack viewport anchor (QA)", () => {
    it("anchors to the viewport right edge so it clears centered dialogs", () => {
        // It used to anchor to the play area's right edge
        // (`--right-piles-w`), which pushed the 384px panel far enough left to
        // overlap every play-area-centered dialog (card placement, pickers).
        const { container } = renderStack([makeStackItem("only")]);
        const panel = container.firstElementChild as HTMLElement;
        expect(panel.style.right).toBe("0.75rem");
        expect(panel.style.right).not.toContain("--right-piles-w");
    });

    it("sits above the controller pod instead of centring over its Pass CTA", () => {
        // Issue #6970: centred at `top-1/2` the z-modal panel covered the pod's
        // Pass CTA at 1180x820 (measured hit-test).
        const { container } = renderStack([makeStackItem("only")]);
        const panel = container.firstElementChild as HTMLElement;
        expect(panel.style.bottom).toBe(`calc${ABOVE_CONTROLLER_POD_EXPR}`);
        expect(panel.className).not.toContain("top-1/2");
        expect(panel.style.transform).not.toContain("-50%");
    });

    it("the pod's literal bottom inset matches the clearance constant", () => {
        const pod = readFileSync(
            resolve(__dirname, "../controller-pod.tsx"),
            "utf8"
        );
        expect(pod).toContain(`bottom-${CONTROLLER_POD_BOTTOM_REM * 4}`);
    });
});
