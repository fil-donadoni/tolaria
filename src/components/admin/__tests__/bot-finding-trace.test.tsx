import { expect, it } from "vitest";
import { render } from "@testing-library/react";
import BotFindingTrace from "../bot-finding-trace";

it("draws the mana symbols of the moves the search weighed", () => {
    const { container } = render(
        <BotFindingTrace
            trace={{
                cardMove: "weighed",
                search: {
                    mechanism: "mean-reward",
                    iterations: 48,
                    weighed: 1,
                    candidates: [
                        {
                            role: "chosen",
                            label: "float {R}{G} from Gruul Turf",
                            visits: 40,
                            meanReward: 0.5,
                            total: 10,
                            terms: { life: [20, 20], hand: [300, 300] },
                        },
                    ],
                },
            }}
        />
    );
    expect(container.querySelectorAll("img[data-symbol]")).toHaveLength(2);
    expect(container.textContent).not.toContain("{");
});
