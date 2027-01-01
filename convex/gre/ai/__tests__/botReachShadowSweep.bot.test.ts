// Bot-play sweep — a `resolve()` card's script is its `aiEffects` shadow, the
// one the Bot values it by. The sweep detectors read only `effects` and
// `modes`, so a shadowed "destroy all artifacts, creatures, and lands" was
// posed with no lands on the opponent's side: the cast cost the holder alone
// and the Bot rightly held it. Verdicts go through the real `playBotReach`.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { botReachSpec, playBotReach } from "../botReach";

describe("botReachSpec — a sweep read off the aiEffects shadow", () => {
    it("gives the opponent lands to lose to a shadowed land sweep", () => {
        const spec = botReachSpec(getCardByName("Obliterate")!);
        const oppLands = spec.cards.filter(
            (c) =>
                c.owner === "opp" &&
                c.zone === "battlefield" &&
                c.name === "Mountain"
        );
        expect(oppLands.length).toBeGreaterThan(0);
    });
});

describe("playBotReach on a shadowed sweep", () => {
    it("plays Obliterate against the opponent's surplus", () => {
        expect(playBotReach(getCardByName("Obliterate")!).outcome).toBe(
            "played"
        );
    });
});
