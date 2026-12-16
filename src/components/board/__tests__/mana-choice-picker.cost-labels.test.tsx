// Issue #12571 (CR 605.3a) — two rows producing the same mana at different
// costs must not read as two identical buttons: a costed row says what it costs.
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import ManaChoicePicker from "../mana-choice-picker";

describe("ManaChoicePicker — cost labels (issue #12571)", () => {
    afterEach(cleanup);

    it("labels only the rows that carry a cost", () => {
        render(
            <ManaChoicePicker
                choices={[{ G: 1 }, { G: 1 }]}
                costLabels={[null, "Pay 1 life"]}
                onSelect={() => {}}
                onCancel={() => {}}
            />
        );
        const rows = [...document.querySelectorAll("button")];
        expect(rows).toHaveLength(2);
        expect(rows[0].textContent).not.toContain("life");
        expect(rows[1].textContent).toContain("Pay 1 life");
        expect(rows[1].getAttribute("aria-label")).toContain("Pay 1 life");
        expect(rows[0].getAttribute("aria-label")).not.toContain("life");
    });
});
