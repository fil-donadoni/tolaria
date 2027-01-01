// The answers a mechanism must give on boards that are no longer `must`
// entries (issue #13714) and that no other test of their mechanism reads.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS, runBladeScenario } from "..";
import { MECHANISM_BOARDS, positionNamed } from "./mechanismBoards.helper";

describe("mechanism boards", () => {
    it("share no label with the registry", () => {
        const entries = new Set(BLADE_SCENARIOS.map((s) => s.label));
        expect(
            MECHANISM_BOARDS.filter((b) => entries.has(b.label)).map(
                (b) => b.label
            )
        ).toEqual([]);
    });

    it.each([
        "pool colour: Manamorphose names green twice for a double-green spell",
        "pool colour: Manamorphose never names green twice for a red-green spell",
        "proliferate: the bot gives the opponent their tenth poison counter",
        "source shield: never aims Falling Timber at its own creature",
        "sacrificed-snapshot ceiling: Eldritch Evolution sacrifices the 2-drop, not the 0-drop",
        "merged entry head: keeps Sun Titan to Mind Rot, discarding an off-colour Inkwell Leviathan",
        "ritual chain: casts a ritual when two of them pay for the six-drop in hand (issue #14515)",
        "sacrifice-and-search: casts Transmute Artifact to swap an artifact for a better one of the same cost",
    ])("%s", (label) => {
        const result = runBladeScenario(positionNamed(label));
        expect(result.failureMessage).toBe("");
        expect(result.ok).toBe(true);
    });
});
