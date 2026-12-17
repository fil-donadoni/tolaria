// Issue #11653 (PRD #11621 §B): every cast-time picker asks through the one
// Card Menu — full text, symbols drawn, glued to its card — and through the
// bottom sheet when the primary pointer is coarse.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
    render,
    screen,
    fireEvent,
    cleanup,
    within,
} from "@testing-library/react";
import AdditionalCostPicker from "../additional-cost-picker";
import AltCostPicker from "../alt-cost-picker";
import ModePicker from "../mode-picker";
import PhyrexianPicker from "../phyrexian-picker";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const menu = () =>
    document.querySelector<HTMLElement>('[data-slot="card-menu-content"]');
const sheet = () => document.querySelector<HTMLElement>("[data-action-sheet]");

function coarsePointer() {
    const real = window.matchMedia.bind(window);
    vi.spyOn(window, "matchMedia").mockImplementation((query) =>
        query === "(pointer: coarse)"
            ? ({
                  matches: true,
                  media: query,
                  addEventListener: () => {},
                  removeEventListener: () => {},
              } as unknown as MediaQueryList)
            : real(query)
    );
}

/** One row per picker: what it offers, the row to press, what the press says. */
const PICKERS = [
    {
        name: "ModePicker (CR 700.2)",
        row: /Bounce/,
        picked: ["bounce"],
        draw: (onSelect: () => void, onClose: () => void) => (
            <ModePicker
                modes={[
                    { id: "pump", label: "Pump", oracleText: "{T}: +1/+1." },
                    {
                        id: "bounce",
                        label: "Bounce",
                        oracleText: "Return target permanent, pay {R}.",
                    },
                ]}
                cardName="Probe"
                anchor={null}
                onSelect={onSelect}
                onClose={onClose}
            />
        ),
    },
    {
        name: "AltCostPicker (CR 118.9)",
        row: /Dash/,
        picked: ["dash", undefined],
        draw: (onSelect: () => void, onClose: () => void) => (
            <AltCostPicker
                altCosts={[{ id: "dash", description: "Dash {1}{R}" }]}
                printedCostAvailable
                cardName="Probe"
                anchor={null}
                onSelect={onSelect}
                onClose={onClose}
            />
        ),
    },
    {
        name: "AdditionalCostPicker (CR 601.2b)",
        row: /Pay 2/,
        picked: ["mana"],
        draw: (onSelect: () => void, onClose: () => void) => (
            <AdditionalCostPicker
                legs={[
                    { id: "life", label: "Pay 3 life", payLife: 3 },
                    { id: "mana", label: "Pay {2}{R}" },
                ]}
                cardName="Probe"
                anchor={null}
                onSelect={onSelect}
                onClose={onClose}
            />
        ),
    },
    {
        name: "PhyrexianPicker (CR 107.4f)",
        row: /2 life/,
        picked: [1],
        draw: (onSelect: () => void, onClose: () => void) => (
            <PhyrexianPicker
                choices={[
                    { lifePips: 0, label: "{R}{R}" },
                    { lifePips: 1, label: "{R} + 2 life" },
                ]}
                cardName="Probe"
                anchor={null}
                onSelect={onSelect}
                onClose={onClose}
            />
        ),
    },
];

describe.each(PICKERS)("$name", ({ draw, row, picked }) => {
    it("asks in the Card Menu, names its card and draws the symbols", () => {
        const onSelect = vi.fn();
        render(draw(onSelect, vi.fn()));
        expect(sheet()).toBeNull();
        expect(menu()!.textContent).toContain("Probe");
        expect(menu()!.querySelector('img[data-symbol="{R}"]')).not.toBeNull();
        expect(menu()!.textContent).not.toMatch(/\{[^}]*\}/);
        fireEvent.click(screen.getByRole("menuitem", { name: row }));
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect).toHaveBeenCalledWith(...picked);
    });

    it("is the bottom sheet under a coarse pointer, same rows", () => {
        coarsePointer();
        const onSelect = vi.fn();
        render(draw(onSelect, vi.fn()));
        expect(menu()).toBeNull();
        expect(sheet()!.textContent).toContain("Probe");
        fireEvent.click(within(sheet()!).getByRole("button", { name: row }));
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect).toHaveBeenCalledWith(...picked);
    });

    it("Escape closes it without a pick", () => {
        const onSelect = vi.fn();
        const onClose = vi.fn();
        render(draw(onSelect, onClose));
        fireEvent.keyDown(menu()!, { key: "Escape" });
        expect(onClose).toHaveBeenCalled();
        expect(onSelect).not.toHaveBeenCalled();
    });
});
