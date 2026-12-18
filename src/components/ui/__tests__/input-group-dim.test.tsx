// A stepper's own buttons (Decrease at the minimum, Increase at the maximum)
// are disabled at rest. The group dims only when the FIELD is disabled — a
// bare `has-disabled:` matched any disabled descendant and halved the opacity
// of a live input, failing axe color-contrast on `pick-cast-cost` (issue #13291).
// The disabled check reads the native property, not jest-dom's `toBeDisabled`:
// `tsconfig.app.json`'s `types` array does not pick up jest-dom's augmentation,
// so that matcher fails `tsc -b` (issue #13317).
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import NumberStepper from "../number-stepper";

describe("InputGroup dimming", () => {
    it("never keys the dim on a bare disabled descendant", () => {
        const { container } = render(
            <NumberStepper value="0" onChange={() => {}} min={0} />
        );
        const group = container.querySelector('[data-slot="input-group"]');
        expect(group).not.toBeNull();
        expect(group!.className).not.toMatch(/(^|\s)has-disabled:/);
        expect(group!.className).not.toMatch(/(^|\s)dark:has-disabled:/);
        expect(group!.className).toContain(
            "has-[:is(input,textarea):disabled]:opacity-50"
        );
    });

    it("keeps the stepper's decrease button disabled at the minimum", () => {
        const { getByLabelText } = render(
            <NumberStepper value="0" onChange={() => {}} min={0} />
        );
        expect((getByLabelText("Decrease") as HTMLButtonElement).disabled).toBe(
            true
        );
    });
});
