// The opponent's status in the opening-hand scene (CR 103.5, issue #11682).
import { describe, it, expect } from "vitest";
import type { MulliganState, PendingChoice } from "~/types/game";
import { openingHandStatus } from "../opening-hand";

function mulligan(over: Partial<MulliganState> = {}): MulliganState {
    return {
        mulligansTaken: [0, 0],
        declarations: [null, null],
        locked: [false, false],
        declaringPlayerId: "me",
        bottoming: false,
        ...over,
    };
}

const bottom = { kind: "mulligan-bottom", playerId: "opp" } as PendingChoice;

describe("openingHandStatus", () => {
    const status = (m: MulliganState, choices: PendingChoice[] = []) =>
        openingHandStatus(m, 1, "opp", choices);

    it("is deciding before any declaration", () => {
        expect(status(mulligan())).toBe("Deciding");
    });

    it("says what was declared in the open round", () => {
        expect(status(mulligan({ declarations: [null, "keep"] }))).toBe("Kept");
        expect(status(mulligan({ declarations: [null, "mull"] }))).toBe(
            "Mulligan to 6"
        );
    });

    it("names the size a player is on after a mulligan", () => {
        expect(status(mulligan({ mulligansTaken: [0, 2] }))).toBe(
            "Mulligan to 5, deciding"
        );
        expect(
            status(mulligan({ mulligansTaken: [0, 1], locked: [false, true] }))
        ).toBe("Kept 6");
    });

    it("says bottoming only while that seat still owes the pick", () => {
        const m = mulligan({ mulligansTaken: [0, 1], bottoming: true });
        expect(status(m, [bottom])).toBe("Kept 6, bottoming cards");
        expect(status(m)).toBe("Kept 6");
    });
});
