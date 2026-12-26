// @vitest-environment happy-dom
// The drafted sets' own basic lands for the deck builder's bar (issue #14775).
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CUBE_SOURCE_KEY } from "@convex/limited/cubeSource";

const useQuery = vi.hoisted(() => vi.fn());
vi.mock("convex/react", () => ({ useQuery }));

import { useSetBasicLandPrints } from "../useSetBasicLandPrints";

const ISLAND = "90a57c0e-fa61-45ef-955d-d296403967d5";

describe("useSetBasicLandPrints", () => {
    beforeEach(() => useQuery.mockReset());

    it("asks for the five basics in the event's sets, each set once, in pack order", () => {
        useQuery.mockReturnValue([
            { cardId: ISLAND, printId: "inv-island", set: "inv" },
        ]);
        const { result } = renderHook(() =>
            useSetBasicLandPrints(["inv", "INV", "pls"])
        );
        const args = useQuery.mock.calls[0][1] as {
            cardIds: string[];
            allowedSets: string[];
        };
        expect(args.allowedSets).toEqual(["inv", "pls"]);
        expect(args.cardIds).toHaveLength(5);
        expect(args.cardIds).toContain(ISLAND);
        expect(result.current).toEqual({ Island: "inv-island" });
    });

    it.each([[[CUBE_SOURCE_KEY]], [[]]])(
        "asks nothing for %j: a cube keeps each land's own print",
        (packSlots) => {
            useQuery.mockReturnValue(undefined);
            const { result } = renderHook(() =>
                useSetBasicLandPrints(packSlots)
            );
            expect(useQuery.mock.calls[0][1]).toBe("skip");
            expect(result.current).toEqual({});
        }
    );
});
