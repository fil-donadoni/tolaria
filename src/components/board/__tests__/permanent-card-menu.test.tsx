// The Card Menu on a permanent (PRD #11621 §B, issue #11652): whole ability
// text, symbols for a mana choice, keyboard, and a pick that reports the
// option the engine's index names. Absorbs the retired mana-choice picker's
// guarantees (issue #2920 combos, #3630 sacrifice rows, #12571 cost labels).
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent, within } from "@testing-library/react";
import type { MenuAbility } from "~/types/battlefield";
import PermanentCardMenu from "../permanent-card-menu";

afterEach(cleanup);

const choice = (
    id: string,
    mana: Record<string, number>[],
    costLabel: (i: number) => string | null = () => null
): MenuAbility => ({
    id,
    oracleText: "{T}: Add two mana in any combination of {U}, {B} and/or {R}.",
    mana: mana.map((m, index) => ({
        index,
        mana: m,
        route: "tap",
        costLabel: costLabel(index),
    })),
});

const RELIC = choice("relic", [
    { U: 2 },
    { U: 1, B: 1 },
    { U: 1, R: 1 },
    { B: 2 },
]);

const menu = () =>
    document.querySelector<HTMLElement>('[data-slot="card-menu-content"]')!;
const items = () => within(document.body).getAllByRole("menuitem");

function renderMenu(list: MenuAbility[], onSelect = vi.fn()) {
    const onClose = vi.fn();
    render(
        <PermanentCardMenu
            items={list}
            anchor={null}
            onSelect={onSelect}
            onClose={onClose}
        />
    );
    return { onSelect, onClose };
}

describe("PermanentCardMenu — a lone mana choice floats its symbols", () => {
    it("draws every pip of each option and names it by colour", () => {
        renderMenu([RELIC]);
        expect(menu().dataset.placement).toBe("over");
        expect(items().map((i) => i.getAttribute("aria-label"))).toEqual([
            "Blue x2",
            "Blue + Black",
            "Blue + Red",
            "Black x2",
        ]);
        expect(
            within(items()[1])
                .getAllByRole("img")
                .map((i) => i.getAttribute("data-symbol"))
        ).toEqual(["{U}", "{B}"]);
        expect(items()[1].textContent).toBe("");
    });

    it("picking a symbol reports the option and its engine index", () => {
        const { onSelect } = renderMenu([RELIC]);
        fireEvent.click(items()[2]);
        expect(onSelect).toHaveBeenCalledWith(RELIC, false, RELIC.mana![2]);
    });

    it("captions an option that costs more than the tap (issue #12571)", () => {
        renderMenu([
            choice("canopy", [{ G: 1 }, { G: 1 }], (i) =>
                i === 1 ? "Pay 1 life" : null
            ),
        ]);
        const [free, paid] = items();
        expect(free.textContent).toBe("");
        expect(paid.textContent).toBe("Pay 1 life");
        expect(paid.getAttribute("aria-label")).toBe("Green, Pay 1 life");
    });

    it("arrows reach every symbol, one step at a time", () => {
        renderMenu([RELIC]);
        const name = () => document.activeElement?.getAttribute("aria-label");
        const press = (key: string) =>
            fireEvent.keyDown(document.activeElement!, { key });
        items()[0].focus();
        const walked = [name()];
        for (let i = 0; i < 3; i++) {
            press("ArrowRight");
            walked.push(name());
        }
        expect(walked).toEqual([
            "Blue x2",
            "Blue + Black",
            "Blue + Red",
            "Black x2",
        ]);
        press("ArrowLeft");
        expect(name()).toBe("Blue + Red");
    });

    it("says the ability's own cost once, under the symbols", () => {
        renderMenu([
            {
                ...choice("petal", [{ W: 1 }, { U: 1 }], () => "Sacrifice"),
                costText: "{T}, Sacrifice this artifact",
            },
        ]);
        expect(items().every((i) => i.textContent === "")).toBe(true);
        expect(
            menu().querySelector('[data-slot="card-menu-caption"]')?.textContent
        ).toContain("Sacrifice this artifact");
    });
});

describe("PermanentCardMenu — abilities are bars", () => {
    const BARS: MenuAbility[] = [
        { id: "a", oracleText: "{1}: This land becomes a 2/2 creature." },
        {
            id: "b",
            oracleText:
                "{T}: Target Assembly-Worker creature gets +1/+1 until end of turn.",
        },
    ];

    it("shows each ability's whole text, its symbols drawn", () => {
        renderMenu(BARS);
        expect(menu().dataset.placement).toBe("beside");
        const bars = items();
        expect(bars).toHaveLength(2);
        expect(bars[1].textContent).toBe(
            ": Target Assembly-Worker creature gets +1/+1 until end of turn."
        );
        expect(bars[1].querySelector("img")?.getAttribute("data-symbol")).toBe(
            "{T}"
        );
        expect(bars[1].hasAttribute("title")).toBe(false);
    });

    it("keeps a mana choice as symbols inside its own bar", () => {
        renderMenu([RELIC, BARS[0]]);
        const group = within(document.body).getByRole("group");
        expect(within(group).getAllByRole("menuitem")).toHaveLength(4);
        expect(items()).toHaveLength(5);
    });

    it("inside a bar, Right and Left walk its symbols", () => {
        renderMenu([RELIC, BARS[0]]);
        items()[0].focus();
        fireEvent.keyDown(items()[0], { key: "ArrowRight" });
        expect(document.activeElement).toBe(items()[1]);
        fireEvent.keyDown(items()[1], { key: "ArrowLeft" });
        expect(document.activeElement).toBe(items()[0]);
    });

    it("inside a bar, captions symbols only when their prices differ", () => {
        const twoColours: Record<string, number>[] = [{ C: 1 }, { W: 1 }];
        renderMenu([
            choice("painland", twoColours, (i) =>
                i === 1 ? "1 damage to you" : null
            ),
            BARS[0],
        ]);
        expect(items().map((i) => i.textContent)).toContain("1 damage to you");
        cleanup();
        renderMenu([choice("canopy", twoColours, () => "Pay 1 life"), BARS[0]]);
        expect(items().map((i) => i.textContent)).not.toContain("Pay 1 life");
    });

    it("Ctrl+click keeps Priority", () => {
        const { onSelect } = renderMenu(BARS);
        fireEvent.click(items()[0], { ctrlKey: true });
        expect(onSelect).toHaveBeenCalledWith(BARS[0], true, undefined);
    });

    it("arrows move, Enter picks, Escape closes", () => {
        const { onSelect } = renderMenu(BARS);
        const [first, second] = items();
        first.focus();
        fireEvent.keyDown(first, { key: "ArrowDown" });
        expect(document.activeElement).toBe(second);
        fireEvent.keyDown(second, { key: "Enter" });
        expect(onSelect).toHaveBeenCalledWith(BARS[1], false, undefined);

        cleanup();
        const again = renderMenu(BARS);
        fireEvent.keyDown(items()[0], { key: "Escape" });
        expect(again.onClose).toHaveBeenCalled();
        expect(again.onSelect).not.toHaveBeenCalled();
    });

    it("sits above the controller pod's layer", () => {
        renderMenu(BARS);
        expect(menu().parentElement?.className).toContain("z-modal-peak");
    });

    it("a touch opens the rows as a bottom sheet", () => {
        render(
            <PermanentCardMenu
                items={[RELIC, BARS[0]]}
                anchor={null}
                viaTouch
                onSelect={() => {}}
                onClose={() => {}}
            />
        );
        expect(document.querySelector("[data-action-sheet]")).not.toBeNull();
        expect(
            within(
                within(document.body).getByRole("group", {
                    name: /Add two mana in any combination/,
                })
            ).getByRole("button", { name: "Blue + Black" })
        ).toBeTruthy();
    });
});
