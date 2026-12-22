// Issue #2291 — the live CR 601.2f cost beside the printed one, same pattern
// as modified P/T: live is primary, printed rides beside it, and an equal cost
// renders no extra element.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import CardPreviewManaCost from "../card-preview-mana-cost";

afterEach(cleanup);

describe("CardPreviewManaCost", () => {
    it("renders only the printed cost when there is no live cost", () => {
        const { container } = render(<CardPreviewManaCost printed="{R}" />);
        expect(container.querySelector("[data-live-cost]")).toBeNull();
    });

    it("tints an increase as a tax and a reduction as a discount", () => {
        const up = render(<CardPreviewManaCost printed="{R}" live="{1}{R}" />);
        expect(up.container.querySelector("[data-live-cost]")).not.toBeNull();
        expect(up.container.innerHTML).toContain("text-danger-strong");
        const down = render(
            <CardPreviewManaCost printed="{2}{U}" live="{U}" />
        );
        expect(down.container.innerHTML).toContain("text-success-strong");
    });
});
