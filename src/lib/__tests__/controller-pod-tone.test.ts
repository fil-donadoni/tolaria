// Controller pod colours (issue #11686, PRD #11670): grey while waiting,
// green on the player's go, amber only when the game is blocked on the player.
import { describe, expect, it } from "vitest";
import type { ControllerCue } from "~/hooks/useControllerActions";
import {
    CONTROLLER_POD_TONES,
    CONTROLLER_POD_TONE_BAND,
    CONTROLLER_POD_TONE_BAND_OVERLAY,
    CONTROLLER_POD_TONE_DOT,
    controllerPodTone,
} from "../controller-pod-tone";

describe("controllerPodTone", () => {
    it.each<[ControllerCue, boolean, string]>([
        ["opponent", false, "waiting"],
        ["opponent", true, "waiting"],
        ["waiting", false, "waiting"],
        ["waiting", true, "waiting"],
        ["auto-passing", false, "waiting"],
        ["auto-passing", true, "waiting"],
        ["mine", false, "go"],
        ["mine", true, "blocked"],
    ])("cue %s, owesInput %s -> %s", (cue, owesInput, tone) => {
        expect(controllerPodTone(cue, owesInput)).toBe(tone);
    });

    it("amber belongs to the blocked tone alone", () => {
        for (const tone of CONTROLLER_POD_TONES) {
            const paints =
                CONTROLLER_POD_TONE_DOT[tone].includes("signal-pending") ||
                CONTROLLER_POD_TONE_BAND[tone].includes("signal-pending") ||
                CONTROLLER_POD_TONE_BAND_OVERLAY[tone].includes(
                    "signal-pending"
                );
            expect(paints).toBe(tone === "blocked");
        }
    });
});
