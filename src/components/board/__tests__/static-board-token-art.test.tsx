// The read-only board resolves a token's edition art the way the live board
// does: the Token Print rows of the position's source Print IDs are provided
// to every card face. Full path: the position is built and projected by the
// server's own pure function, then drawn by `StaticBoardView`.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { tokenDefinitionId } from "@convex/cards";
import type { TokenSpec } from "@convex/cards/types";
import type { ScenarioSpec } from "@convex/debugScenarioSpec";
import { verdictPositionView } from "@convex/verdictPositionView";
import type { StaticBoardState } from "~/lib/static-game-context";
import StaticBoardView from "../static-board-view";

const query = vi.fn();
const mutation = vi.fn();
vi.mock("convex/react", () => ({
    useQuery: () => undefined,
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
vi.mock("~/hooks/useResilientQuery", () => ({
    useResilientQuery: (...args: unknown[]) => ({ data: query(...args) }),
}));

const SPEC: TokenSpec = {
    name: "Elephant",
    types: ["Creature"],
    subtypes: ["Elephant"],
    power: 3,
    toughness: 3,
    colors: ["G"],
};
const DEF_ID = tokenDefinitionId(SPEC);
const SOURCE = "429a88cc-53db-4c5e-a061-f0f49a38c675";
const TOKEN_PRINT = "22222222-2222-4222-8222-222222222222";
const ROWS = [
    {
        printId: SOURCE,
        cardId: SOURCE,
        tokenPrints: [{ name: "Elephant", tokenPrintId: TOKEN_PRINT }],
    },
];

function position(): { state: StaticBoardState; deciderId: string } {
    const spec: ScenarioSpec = {
        cards: [
            { name: "Mountain", owner: "me" },
            { name: "Llanowar Elves", owner: "opp" },
        ],
        turn: 5,
        phase: "PRECOMBAT_MAIN",
    };
    const view = verdictPositionView(spec, undefined, "me");
    if (!view.ok) throw new Error(view.reason);
    const state = structuredClone(view.state) as unknown as StaticBoardState;
    const mine = state.players.find((p) => p.id === view.deciderId)!;
    mine.battlefield.push({
        ...mine.battlefield[0],
        id: "token-1",
        card: { id: DEF_ID },
        isToken: true,
        sourcePrintId: SOURCE,
    } as (typeof mine.battlefield)[number]);
    return { state, deciderId: view.deciderId };
}

beforeEach(() => query.mockReset());

describe("StaticBoardView token art", () => {
    it("paints the Token Print of a token's source printing", () => {
        query.mockImplementation((_fn, args) =>
            args === "skip" ? undefined : ROWS
        );
        const { state, deciderId } = position();
        render(<StaticBoardView state={state} deciderId={deciderId} />);
        const mine = screen.getByTestId("zone-player-battlefield");
        const srcs = within(mine)
            .getAllByRole("img")
            .map((i) => i.getAttribute("src") ?? "");
        expect(srcs.some((s) => s.includes(TOKEN_PRINT))).toBe(true);
    });

    it("asks only for the distinct source Print IDs", () => {
        query.mockReturnValue(undefined);
        const { state, deciderId } = position();
        render(<StaticBoardView state={state} deciderId={deciderId} />);
        expect(query.mock.calls[0][1]).toEqual({ printIds: [SOURCE] });
    });

    it("skips the query when no card carries a source printing", () => {
        query.mockReturnValue(undefined);
        const { state, deciderId } = position();
        for (const p of state.players)
            for (const c of p.battlefield) delete c.sourcePrintId;
        render(<StaticBoardView state={state} deciderId={deciderId} />);
        expect(query.mock.calls.every((c) => c[1] === "skip")).toBe(true);
    });

    it("keeps the placeholder when the rows name no Token Print", () => {
        query.mockReturnValue([]);
        const { state, deciderId } = position();
        render(<StaticBoardView state={state} deciderId={deciderId} />);
        const mine = screen.getByTestId("zone-player-battlefield");
        const srcs = within(mine)
            .queryAllByRole("img")
            .map((i) => i.getAttribute("src") ?? "");
        expect(srcs.some((s) => s.includes(TOKEN_PRINT))).toBe(false);
    });
});
