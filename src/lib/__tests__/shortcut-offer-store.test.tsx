import { describe, expect, it } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { ShortcutOffer } from "@convex/gre/types";
import {
    publishShortcutOffer,
    useShortcutOfferView,
} from "../shortcut-offer-store";

describe("shortcut offer store (CR 732.2a)", () => {
    it("is empty until the server certifies a loop, then carries its count", () => {
        const { result } = renderHook(() => useShortcutOfferView());
        expect(result.current.offer).toBeNull();
        const offer: ShortcutOffer = {
            proposerId: "p1",
            steps: [],
            repetitions: 20,
            loopKind: "lethal",
            seq: 4,
        };
        act(() => publishShortcutOffer({ offer, propose: async () => {} }));
        expect(result.current.offer?.repetitions).toBe(20);
        act(() => publishShortcutOffer(null));
        expect(result.current.offer).toBeNull();
    });
});
