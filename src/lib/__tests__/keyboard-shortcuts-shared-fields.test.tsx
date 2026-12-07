// The shared fields own their keys (issue #11629): the native `<select>`,
// checkbox and radio were exempt from board shortcuts by tag name, and their
// base-ui replacements are a button and two spans.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import SelectField from "@/components/ui/select-field";
import { isTypingTarget } from "../keyboard-shortcuts";

describe("isTypingTarget on the shared fields (issue #11629)", () => {
    it("treats a focused select, checkbox and radio as owning their keys", () => {
        render(
            <>
                <SelectField
                    aria-label="Sort"
                    value="name"
                    onValueChange={() => {}}
                    options={[{ value: "name", label: "Name" }]}
                />
                <Checkbox aria-label="Tokens" />
                <RadioGroup aria-label="Density" defaultValue="roomy">
                    <RadioGroupItem aria-label="Roomy" value="roomy" />
                </RadioGroup>
                <button type="button">Pass</button>
            </>
        );
        expect(isTypingTarget(screen.getByRole("combobox"))).toBe(true);
        expect(isTypingTarget(screen.getByRole("checkbox"))).toBe(true);
        expect(isTypingTarget(screen.getByRole("radio"))).toBe(true);
        expect(
            isTypingTarget(screen.getByRole("button", { name: "Pass" }))
        ).toBe(false);
    });
});
