// Issue #11625 (PRD #11621 §I): ONE focus recipe and ONE disabled recipe —
// the button's — on the checkbox and the segmented control (the button and
// the text fields assert theirs in button.test.tsx / field.test.tsx). The
// recipes' VALUES are asserted against src/index.css in design-tokens.test.ts;
// here, that each control wears them and nothing competing.
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Checkbox } from "../checkbox";
import SegmentedControl from "../segmented-control";

function classTokens(el: Element): string[] {
    return el.getAttribute("class")!.split(/\s+/).filter(Boolean);
}

/** Classes that would compete with the shared recipes. `disabled:` utilities
 *  never match the checkbox's `<span>` root at all. */
function competing(tokens: string[]): string[] {
    return tokens.filter((t) =>
        /^(focus(-visible)?|disabled|data-\[disabled\]):|^opacity-/.test(t)
    );
}

describe("checkbox — the shared focus and disabled recipes (issue #11625)", () => {
    it("a disabled checked checkbox wears control-disabled and nothing competing", () => {
        const { container } = render(
            <Checkbox aria-label="x" defaultChecked disabled />
        );
        const root = container.querySelector('[data-slot="checkbox"]')!;
        // base-ui marks the state on the root; the recipe keys on both.
        expect(root.hasAttribute("data-disabled")).toBe(true);
        expect(root.hasAttribute("data-checked")).toBe(true);
        const tokens = classTokens(root);
        expect(tokens).toContain("control-disabled");
        expect(competing(tokens)).toEqual([]);
    });

    it("the check mark takes the root's colour, so the disabled recipe reaches it", () => {
        const { container } = render(
            <Checkbox aria-label="x" defaultChecked />
        );
        const indicator = container.querySelector(
            '[data-slot="checkbox-indicator"]'
        )!;
        expect(
            classTokens(indicator).filter((t) => t.startsWith("text-"))
        ).toEqual([]);
    });
});

describe("segmented control — the shared focus and disabled recipes (issue #11625)", () => {
    const OPTIONS = [
        { value: "a", label: "A" },
        { value: "b", label: "B" },
    ] as const;

    it("every disabled segment wears control-disabled and nothing competing", () => {
        const { getAllByRole } = render(
            <SegmentedControl
                options={OPTIONS}
                value="b"
                onChange={() => {}}
                ariaLabel="Pick"
                disabled
            />
        );
        const segments = getAllByRole("radio");
        expect(segments).toHaveLength(2);
        for (const segment of segments) {
            expect(segment.hasAttribute("disabled")).toBe(true);
            const tokens = classTokens(segment);
            expect(tokens).toContain("control-disabled");
            expect(competing(tokens)).toEqual([]);
        }
        // The recipe's "on" arm keys on aria-checked: the selected segment
        // must carry it for its value to read while disabled.
        expect(segments[1].getAttribute("aria-checked")).toBe("true");
    });
});
