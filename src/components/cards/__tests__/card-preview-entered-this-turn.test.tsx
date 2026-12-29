// CR 302.6 — the preview says "Entered this turn" for a battlefield permanent
// whose `enteredOnTurn` equals the ENGINE turn (never the display turn).
import { describe, it, expect, beforeEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { getCardByName } from "@convex/cards";
import { makeInstance } from "@convex/cards/__tests__/setup.helper";
import { buildPreviewBody } from "~/lib/preview-body";
import CardPreviewFace from "../card-preview-face";
import type { CardInstance } from "~/types/game";

function renderPreview(
    cardName: string,
    over: Record<string, unknown>,
    engineTurn: number | null = 5,
    controllerId = "p1"
) {
    const def = getCardByName(cardName);
    const instance = makeInstance(def.id, {
        id: "c1",
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
        ...over,
    }) as unknown as CardInstance;
    const body = buildPreviewBody(def.id, instance, {
        allPlayers: [],
        playerId: "p1",
        engineTurn: engineTurn ?? undefined,
    });
    return render(<CardPreviewFace {...body} size="md" />);
}

const line = (c: HTMLElement) => c.querySelector("[data-entered-this-turn]");

describe("CardPreviewFace — Entered this turn (CR 302.6)", () => {
    beforeEach(() => cleanup());

    it.each(["Mountain", "Sol Ring", "Grizzly Bears"])(
        "shows the line for %s that entered this turn",
        (name) => {
            const { container } = renderPreview(name, { enteredOnTurn: 5 });
            expect(line(container)?.textContent).toBe("Entered this turn");
        }
    );

    it("shows it for the opponent's permanent too", () => {
        const { container } = renderPreview(
            "Grizzly Bears",
            { enteredOnTurn: 5 },
            5,
            "p2"
        );
        expect(line(container)).not.toBeNull();
    });

    it("is gone once the turn has moved on", () => {
        const { container } = renderPreview(
            "Mountain",
            { enteredOnTurn: 5 },
            6
        );
        expect(line(container)).toBeNull();
    });

    it("never shows for a permanent that was already there", () => {
        const { container } = renderPreview("Mountain", { enteredOnTurn: 3 });
        expect(line(container)).toBeNull();
    });

    it("does not show for a permanent that only changed controller", () => {
        const { container } = renderPreview(
            "Grizzly Bears",
            {
                enteredOnTurn: 2,
                controlChangedThisTurn: true,
                isSummoningSick: true,
            },
            5
        );
        expect(line(container)).toBeNull();
    });

    it("never shows outside the battlefield", () => {
        const { container } = renderPreview("Mountain", {
            enteredOnTurn: 5,
            zone: "graveyard",
        });
        expect(line(container)).toBeNull();
    });

    it("shows nothing without an engine turn", () => {
        const { container } = renderPreview(
            "Mountain",
            { enteredOnTurn: 5 },
            null
        );
        expect(line(container)).toBeNull();
    });
});
