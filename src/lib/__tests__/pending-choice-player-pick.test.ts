// The player-admitting Pending Choice kinds (issue #10532): which choices make
// a player's nameplate pickable into the client buffer.
import { describe, expect, it } from "vitest";
import { isPlayerPickableForChoice } from "../pending-choice-player-pick";

const choice = (
    kind: Parameters<typeof isPlayerPickableForChoice>[0]["kind"],
    candidatePlayerIds?: string[]
) => ({ kind, playerId: "p1", candidatePlayerIds });

describe("isPlayerPickableForChoice", () => {
    it("admits a listed player on every player-admitting kind", () => {
        for (const kind of [
            "choose-damage-target",
            "choose-player",
            "choose-aura-host",
            "choose-permanents",
        ] as const) {
            expect(
                isPlayerPickableForChoice(choice(kind, ["p2"]), "p1", "p2")
            ).toBe(true);
        }
    });

    it("refuses an unlisted player, another viewer, and a card-only kind", () => {
        expect(
            isPlayerPickableForChoice(
                choice("choose-permanents", ["p2"]),
                "p1",
                "p1"
            )
        ).toBe(false);
        expect(
            isPlayerPickableForChoice(choice("choose-permanents"), "p1", "p2")
        ).toBe(false);
        expect(
            isPlayerPickableForChoice(
                choice("choose-permanents", ["p2"]),
                "p2",
                "p2"
            )
        ).toBe(false);
        expect(
            isPlayerPickableForChoice(
                choice("sacrifice-permanents", ["p2"]),
                "p1",
                "p2"
            )
        ).toBe(false);
    });
});
