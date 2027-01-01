// The mechanism boards are not `must` entries (issue #13714). What each one
// expects is run by `blade-mechanism-boards.spec.ts`.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "..";
import { MECHANISM_BOARDS } from "./mechanismBoards.helper";

describe("mechanism boards", () => {
    it("share no label with the registry", () => {
        const entries = new Set(BLADE_SCENARIOS.map((s) => s.label));
        expect(
            MECHANISM_BOARDS.filter((b) => entries.has(b.label)).map(
                (b) => b.label
            )
        ).toEqual([]);
    });
});
