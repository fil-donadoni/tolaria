// Issue #13159 — the play-time Notes button is hidden on the board for now
// (owner ruling 2026-12-17), while the capture behind it keeps running.

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { Id } from "@convex/_generated/dataModel";

const h = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock("~/hooks/useVerdictProposalCapture", () => ({
    useVerdictProposalCapture: h.capture,
}));
vi.mock("~/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({}) }));
vi.mock("~/lib/adminGating", () => ({ canSubmitVerdicts: () => true }));
vi.mock("~/hooks/usePlaybookCaptureStanding", () => ({
    usePlaybookCaptureStanding: () => "none",
}));

import VerdictProposalCapture from "../verdict-proposal-capture";

afterEach(cleanup);

describe("VerdictProposalCapture", () => {
    it("shows no Notes button to an account that may judge, and still captures its decisions", () => {
        render(
            <VerdictProposalCapture
                gameId={"game-13159" as Id<"games">}
                seatIds={["me"]}
                viewerId="me"
                seq={4}
                vsAi
            />
        );
        expect(screen.queryByRole("button", { name: "Notes" })).toBeNull();
        expect(h.capture).toHaveBeenCalledWith(
            "game-13159",
            ["me"],
            true,
            false
        );
    });
});
