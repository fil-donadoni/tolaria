import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import ReviewMoveButton from "../review-move-button";

it("draws the mana symbols of a move, beside who chose it", () => {
    render(
        <ReviewMoveButton marks={[{ by: "bot", text: "Bot's pick" }]}>
            {"float {R}{G} from Gruul Turf"}
        </ReviewMoveButton>
    );
    const button = screen.getByRole("button");
    expect(button.querySelectorAll("img[data-symbol]")).toHaveLength(2);
    expect(button.textContent).toBe("float  from Gruul Turf · Bot's pick");
});
