// Bot-play sweep (issue #4826) — a permanent whose end-step trigger destroys
// every permanent of a subtype (CR 701.8a) is posed against an
// opposing board of that subtype, so the sweep is a trade rather than a pure
// loss. Verdicts go through the real `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../cards";
import { playBotReach } from "../botReach";
import { subtypeSweepPose } from "../botReachSubtypeSweep";

describe("subtypeSweepPose", () => {
    it("poses opposing creatures of the swept subtype", () => {
        const pose = subtypeSweepPose(
            getDefinition(getCardByName("Goblin Pyromancer").id)
        );
        expect(pose).toHaveLength(1);
        expect(pose[0]).toMatchObject({ owner: "opp", zone: "battlefield" });
    });

    // The Oracle and Target sweeps hand the definition over before
    // `expandDefinition`, its trigger still a Trigger Descriptor.
    it("reads the sweep off an unexpanded definition", () => {
        const raw = getCardByName("Goblin Pyromancer");
        expect(raw.triggerDescriptors).toHaveLength(2);
        expect(subtypeSweepPose(raw)).toEqual(
            subtypeSweepPose(getDefinition(raw.id))
        );
        expect(subtypeSweepPose(raw)).toHaveLength(1);
    });

    it("poses nothing for a card that sweeps no subtype", () => {
        expect(subtypeSweepPose(getCardByName("Lightning Bolt")!)).toEqual([]);
    });
});

describe("playBotReach on a subtype sweep", () => {
    it("plays Goblin Pyromancer against a board of Goblins", () => {
        const verdict = playBotReach(
            getDefinition(getCardByName("Goblin Pyromancer").id)
        );
        expect(verdict.outcome).toBe("played");
    });
});
