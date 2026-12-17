// The pod's status band (issue #13211): the phone overlay floats over cards,
// so its tone tint (10%) must sit on an opaque base or the text is unreadable.
// The desktop band sits on the pod's solid plate and stays as it was.
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import ControllerPodBand from "../controller-pod-band";
import { CONTROLLER_POD_TONES } from "~/lib/controller-pod-tone";
import type { PodView } from "~/lib/controller-pod-view";

function viewFor(tone: PodView["tone"]): PodView {
    return {
        mode: "request",
        tone,
        eyebrow: "The game waits for you",
        message: "Declare blockers",
        primary: {} as PodView["primary"],
        secondary: [],
    };
}

describe("ControllerPodBand — overlay opacity (issue #13211)", () => {
    it.each(CONTROLLER_POD_TONES)(
        "the overlay band carries an opaque base under the %s tint",
        (tone) => {
            const { container } = render(
                <ControllerPodBand view={viewFor(tone)} overlay />
            );
            const band = container.querySelector("[data-controller-pod-band]");
            expect(band?.className).toMatch(/(^|\s)bg-surface(\s|$)/);
            expect(band?.className).toMatch(/from-[a-z-]+\/10/);
        }
    );

    it.each(CONTROLLER_POD_TONES)(
        "the desktop band keeps the plain translucent %s tint",
        (tone) => {
            const { container } = render(
                <ControllerPodBand view={viewFor(tone)} />
            );
            const band = container.querySelector("[data-controller-pod-band]");
            expect(band?.className).not.toMatch(/(^|\s)bg-surface(\s|$)/);
            expect(band?.className).toMatch(/bg-[a-z-]+\/10/);
        }
    );
});
