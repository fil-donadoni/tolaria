// Bot-play sweep (issue #4839) — a spell that exiles a creature its caster
// controls and returns it to the battlefield (CR 400.7, CR 603.6a) is posed with a
// creature on the caster's side whose enters trigger the blink replays.
// Verdicts go through the real `playBotReach` pipeline.
// The target need only admit the caster's creature: "target creature" or
// "target nontoken permanent" is posed the same way.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import type { CardDefinition } from "../../../cards/types";
import { playBotReach } from "../botReach";
import { blinkPose } from "../botReachBlink";

describe("blinkPose", () => {
    it("poses a creature on the caster's battlefield for Ephemerate", () => {
        const pose = blinkPose(getCardByName("Ephemerate")!);
        expect(pose.length).toBeGreaterThan(0);
        for (const card of pose) {
            expect(card).toMatchObject({ owner: "me", zone: "battlefield" });
        }
    });

    it("poses nothing for a spell that returns nothing to the battlefield", () => {
        expect(blinkPose(getCardByName("Lightning Bolt")!)).toEqual([]);
    });

    it("poses the creature for a blink whose target is any nontoken permanent", () => {
        const pose = blinkPose(getCardByName("Flicker")!);
        expect(pose).toEqual([
            expect.objectContaining({ owner: "me", zone: "battlefield" }),
        ]);
    });

    it("poses nothing for a blink that can only target an opponent's creature", () => {
        const opponentsOnly = {
            ...getCardByName("Ephemerate")!,
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "opponent",
            },
        } as CardDefinition;
        expect(blinkPose(opponentsOnly)).toEqual([]);
    });

    it("poses nothing for a creature-targeting instant that never returns it", () => {
        const exileOnly = {
            ...getCardByName("Ephemerate")!,
            effects: [{ op: "exile", target: { target: 0 }, bind: "$c" }],
        } as CardDefinition;
        expect(blinkPose(exileOnly)).toEqual([]);
    });
});

describe("playBotReach on a blink spell", () => {
    it("plays a creature whose enters trigger blinks its controller's own chosen permanents", () => {
        const verdict = playBotReach(getCardByName("Yorion, Sky Nomad")!);
        expect(verdict.outcome).toBe("played");
    });

    it("plays Ephemerate against a creature whose enters trigger is worth replaying", () => {
        const verdict = playBotReach(getCardByName("Ephemerate")!);
        expect(verdict.outcome).toBe("played");
    });

    it("plays Flicker — a sorcery blink of any nontoken permanent", () => {
        const verdict = playBotReach(getCardByName("Flicker")!);
        expect(verdict.outcome).toBe("played");
    }, 600_000);
});
