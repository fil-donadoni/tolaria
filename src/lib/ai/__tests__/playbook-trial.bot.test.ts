// Issue #14996 — the development switch that lets a local game be played
// against the Bot with the Playbook heard. What matters: it is off unless
// asked for, never on in a production build, and names Playbook arms only.
import { describe, expect, it, vi } from "vitest";
import { LADDER_VARIANTS } from "@convex/gre/ai/searchVariant";
import { playbookTrialOf, playbookTrialWeight } from "../playbook-trial";

const SCORED = "playbook-policy-weight-1-scored";

describe("the local Playbook trial (issue #14996)", () => {
    it("a development build that names a Playbook arm searches under it", () => {
        const trial = playbookTrialOf({
            DEV: true,
            VITE_PLAYBOOK_TRIAL: SCORED,
        });
        expect(trial).toBe(LADDER_VARIANTS[SCORED]);
        expect(playbookTrialWeight(trial)).toBeGreaterThan(0);
    });

    it("a production build ignores the variable", () => {
        expect(
            playbookTrialOf({ DEV: false, VITE_PLAYBOOK_TRIAL: SCORED })
        ).toBeNull();
    });

    it("a test run ignores the variable a developer left in .env.local", () => {
        expect(
            playbookTrialOf({
                DEV: true,
                MODE: "test",
                VITE_PLAYBOOK_TRIAL: SCORED,
            })
        ).toBeNull();
    });

    it("unset or empty, the Bot plays as shipped and asks nothing at the opening hand", () => {
        expect(playbookTrialOf({ DEV: true })).toBeNull();
        expect(
            playbookTrialOf({ DEV: true, VITE_PLAYBOOK_TRIAL: "" })
        ).toBeNull();
        expect(playbookTrialWeight(null)).toBe(0);
    });

    it.each(["no-such-arm", "forced-guide", "toString"])(
        "refuses %s, which is no Playbook arm, and says so",
        (name) => {
            const said = vi.spyOn(console, "error").mockReturnValue(undefined);
            expect(
                playbookTrialOf({ DEV: true, VITE_PLAYBOOK_TRIAL: name })
            ).toBeNull();
            expect(said).toHaveBeenCalledOnce();
            said.mockRestore();
        }
    );
});
