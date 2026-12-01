// The disagreement review's real board (issue #11452): a Verdict's position
// drawn by the board a game uses, read-only.
//
// Full path: the position is built and projected by the server's own pure
// function (`verdictPositionView`), handed to the component as the query's
// answer, and drawn. The claims: both seats' zones mount with the deciding
// seat at the bottom, its hand face up and the other's face down; a position
// the builder refuses falls back to the text board with the reason.
//
// No click test: the board is inert on three layers (a spectator projection,
// the inert seams, `actingLocked`), each alone enough on this surface, so no
// single break reds one — measured with `bun run proof` on each layer.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { ScenarioSpec } from "@convex/debugScenarioSpec";
import {
    verdictPositionView,
    type VerdictPositionView,
} from "@convex/verdictPositionView";
import VerdictRealBoard from "../verdict-real-board";

const mutation = vi.fn();
let view: VerdictPositionView | undefined;

vi.mock("convex/react", () => ({
    useQuery: () => view,
    useMutation: () => mutation,
    useAction: () => mutation,
}));

vi.mock("@convex/_generated/api", () => {
    const leaf = (name: string): unknown =>
        new Proxy(
            { _name: name },
            {
                get: (target, prop) =>
                    prop === "_name" || typeof prop === "symbol"
                        ? Reflect.get(target, prop)
                        : leaf(String(prop)),
            }
        );
    return { api: leaf("") };
});

const SPEC: ScenarioSpec = {
    cards: [
        { name: "Mountain", owner: "me" },
        { name: "Grizzly Bears", owner: "me" },
        { name: "Lightning Bolt", owner: "me", zone: "hand" },
        { name: "Shock", owner: "me", zone: "hand" },
        { name: "Llanowar Elves", owner: "opp" },
        { name: "Giant Growth", owner: "opp", zone: "hand" },
    ],
    turn: 5,
    phase: "PRECOMBAT_MAIN",
};

beforeEach(() => {
    mutation.mockClear();
    view = undefined;
});

describe("VerdictRealBoard (issue #11452)", () => {
    it("draws both seats, the decider at the bottom with its hand face up", async () => {
        view = verdictPositionView(SPEC, undefined, "me");
        render(<VerdictRealBoard judgement={{ spec: SPEC, seat: "me" }} />);
        const board = await screen.findByTestId("static-board");
        const mine = within(board).getByTestId("zone-player-battlefield");
        const theirs = within(board).getByTestId("zone-opponent-battlefield");
        expect(within(mine).getAllByRole("img").length).toBeGreaterThan(0);
        expect(within(theirs).getAllByRole("img").length).toBeGreaterThan(0);
        const hand = within(board).getByTestId("zone-player-hand");
        const handNames = within(hand)
            .getAllByRole("img")
            .map((img) => img.getAttribute("alt"));
        expect(handNames).toEqual(
            expect.arrayContaining(["Lightning Bolt", "Shock"])
        );
        const oppHand = within(board).getByTestId("zone-opponent-hand");
        expect(oppHand.textContent ?? "").not.toContain("Giant Growth");
        expect(
            within(oppHand)
                .queryAllByRole("img")
                .map((img) => img.getAttribute("alt"))
        ).not.toContain("Giant Growth");
    });

    it("falls back to the text board with the builder's reason", () => {
        view = { ok: false, reason: "resolve-top on an empty stack" };
        render(<VerdictRealBoard judgement={{ spec: SPEC, seat: "me" }} />);
        expect(screen.getByText(/resolve-top on an empty stack/)).toBeTruthy();
        expect(screen.getByTestId("scenario-board")).toBeTruthy();
        expect(screen.queryByTestId("static-board")).toBeNull();
    });
});
