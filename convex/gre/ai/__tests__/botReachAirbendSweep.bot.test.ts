// Bot-play sweep (ADR 0105 § 7.2) — a mass airbend (CR 701.65a: exile them) is
// a removing sweep, so the position owes the opponent a surplus of creatures
// (issue #14335). A level board read Avatar's Wrath as `never-chosen`: the
// position, not the Bot, was the limit. Pose only, cheap enough to be seen red.

import { describe, expect, it } from "vitest";
import { avatarsWrath } from "../../../cards/sets/tla/white.cards";
import { withTemporaryDefinition } from "../../../cards/registry";
import { ahead } from "./botReachPlay.fixture";

describe("Bot-play sweep — a mass airbend (CR 701.65a)", () => {
    it("is posed against the opponent's surplus of creatures", () => {
        const wrath = avatarsWrath();
        withTemporaryDefinition(wrath, () => {
            for (const seat of [0, 1] as const) {
                expect(ahead(wrath, seat, "Creature")).toBeGreaterThan(0);
            }
        });
    });
});
