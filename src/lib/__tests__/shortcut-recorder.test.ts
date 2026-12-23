import { afterEach, describe, expect, it } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { ShortcutStep } from "@convex/gre/types";
import {
    clearShortcutSteps,
    recordShortcutStep,
    useRecordedShortcutSteps,
} from "../shortcut-recorder";

const activate = (id: string): ShortcutStep => ({
    kind: "activate-ability",
    cardInstanceId: id,
    abilityId: "a0",
});
const answer: ShortcutStep = {
    kind: "resolution-choice",
    choiceKind: "option-pick",
    cardInstanceIds: ["x"],
};

afterEach(() => act(() => clearShortcutSteps()));

describe("shortcut recorder — the iteration taken by hand (CR 733.2a)", () => {
    it("an activation on an empty stack opens a fresh iteration", () => {
        const { result } = renderHook(() => useRecordedShortcutSteps());
        act(() => {
            recordShortcutStep(activate("a"), true);
            recordShortcutStep(activate("b"), true);
        });
        expect(result.current).toEqual([activate("b")]);
    });

    it("later choices join the open iteration", () => {
        const { result } = renderHook(() => useRecordedShortcutSteps());
        act(() => {
            recordShortcutStep(activate("a"), true);
            recordShortcutStep(answer, false);
            recordShortcutStep(activate("c"), false);
        });
        expect(result.current).toEqual([activate("a"), answer, activate("c")]);
    });

    it("a choice before any opening activation is not an iteration", () => {
        const { result } = renderHook(() => useRecordedShortcutSteps());
        act(() => recordShortcutStep(answer, false));
        expect(result.current).toEqual([]);
    });

    it("an iteration longer than the server accepts is dropped", () => {
        const { result } = renderHook(() => useRecordedShortcutSteps());
        act(() => {
            recordShortcutStep(activate("a"), true);
            for (let i = 0; i < 20; i++) recordShortcutStep(answer, false);
        });
        expect(result.current).toEqual([]);
    });
});
