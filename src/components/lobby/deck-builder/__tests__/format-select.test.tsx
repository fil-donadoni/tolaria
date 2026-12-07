// Deck Format picker (PRD #509, ADR 0036, issue #510): a required select on
// create, a read-only label on edit (Format is immutable once chosen).
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { DECK_CREATION_FORMATS, FORMAT_RULES } from "@convex/formats";
import FormatSelect from "../format-select";
import {
    fieldText,
    chooseOption,
    optionLabels,
    cleanUpSelectLeftovers,
} from "@/components/ui/__tests__/select-field.helper";

cleanUpSelectLeftovers();

describe("FormatSelect (ADR 0036)", () => {
    it("renders a select with an option per registered Format in create mode", async () => {
        const { getByRole } = render(
            <FormatSelect
                value="freeform"
                readOnly={false}
                onChange={() => {}}
            />
        );
        const select = getByRole("combobox", { name: "Deck format" });
        expect(await optionLabels(select)).toEqual(
            DECK_CREATION_FORMATS.map((id) => FORMAT_RULES[id].label)
        );
    });

    it("never offers Limited, whose deck only its Event can create", async () => {
        const { getByRole } = render(
            <FormatSelect
                value="freeform"
                readOnly={false}
                onChange={() => {}}
            />
        );
        const labels = await optionLabels(
            getByRole("combobox", { name: "Deck format" })
        );
        expect(labels).toContain(FORMAT_RULES.freeform.label);
        expect(labels).not.toContain(FORMAT_RULES.limited.label);
    });

    it("still labels an existing Limited deck read-only", () => {
        const { getByText } = render(
            <FormatSelect value="limited" readOnly={true} onChange={() => {}} />
        );
        expect(getByText(FORMAT_RULES.limited.label)).toBeDefined();
    });

    it("shows the current Format as the selected value", () => {
        const { getByRole } = render(
            <FormatSelect
                value="old-school"
                readOnly={false}
                onChange={() => {}}
            />
        );
        const select = getByRole("combobox", { name: "Deck format" });
        expect(fieldText(select)).toBe(FORMAT_RULES["old-school"].label);
    });

    it("reports the chosen FormatId on change", async () => {
        const onChange = vi.fn();
        const { getByRole } = render(
            <FormatSelect
                value="freeform"
                readOnly={false}
                onChange={onChange}
            />
        );
        await chooseOption(
            getByRole("combobox", { name: "Deck format" }),
            FORMAT_RULES["alpha-40"].label
        );
        expect(onChange).toHaveBeenCalledWith("alpha-40");
    });

    it("renders a read-only label (no control) in edit mode", () => {
        const { queryByRole, getByText } = render(
            <FormatSelect
                value="alpha-40"
                readOnly={true}
                onChange={() => {}}
            />
        );
        // No interactive select — the Format is immutable after creation.
        expect(queryByRole("combobox")).toBeNull();
        // The human-readable label from the registry is shown.
        expect(getByText(FORMAT_RULES["alpha-40"].label)).toBeDefined();
    });
});
