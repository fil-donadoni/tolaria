// Bot-play sweep — CR 601.3c: a sorcery castable "as though it had flash if
// you pay {N} more" is posed in the instant-speed windows too. Tapping every
// creature is worth nothing in the holder's own main phase (its attackers are
// tapped with the blockers) and is the play at the opponent's end step, where
// only the holder's creatures untap before the next attack.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import {
    OPPONENT_END_STEP_WINDOW,
    laterWindows,
    playBotReach,
} from "../botReach";

describe("laterWindows — a flash surcharge", () => {
    it("poses a surcharged sorcery at the opponent's end step", () => {
        expect(laterWindows(getCardByName("Breaking Wave")!)).toContain(
            OPPONENT_END_STEP_WINDOW
        );
    });
});

describe("playBotReach on a surcharged tap swap", () => {
    it("plays Breaking Wave at the opponent's end step", () => {
        expect(playBotReach(getCardByName("Breaking Wave")!).outcome).toBe(
            "played"
        );
    });
});
