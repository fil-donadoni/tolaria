// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { botSeatAvatar } from "@convex/lib/avatar";
import { planeswalkerPrintId } from "@convex/limited/planeswalkerNames";
import { useSeatAvatar } from "~/hooks/useSeatAvatar";
import SeatAvatarsProvider from "../seat-avatars-provider";

vi.mock("convex/react", () => ({ useQuery: () => [] }));

function Probe({ seatId }: { seatId: string }) {
    return (
        <span data-testid="p">{useSeatAvatar(seatId)?.printId ?? "none"}</span>
    );
}

describe("Bot seat avatar (issue #11679)", () => {
    it("gives the Bot the art of the planeswalker it is named after", () => {
        const { getByTestId } = render(
            <SeatAvatarsProvider
                seatIds={["u-p1"]}
                bot={{ id: "u-p2", name: "Chandra" }}
            >
                <Probe seatId="u-p2" />
            </SeatAvatarsProvider>
        );
        expect(getByTestId("p").textContent).toBe(
            planeswalkerPrintId("Chandra")
        );
    });

    it("leaves a non-planeswalker Bot name on its initial", () => {
        expect(botSeatAvatar("Bot 3")).toBeNull();
        const { getByTestId } = render(
            <SeatAvatarsProvider
                seatIds={[]}
                bot={{ id: "u-p2", name: "Bot 3" }}
            >
                <Probe seatId="u-p2" />
            </SeatAvatarsProvider>
        );
        expect(getByTestId("p").textContent).toBe("none");
    });
});
