// CastCostDialog (issue: replace native window.prompt/confirm for {X} — CR
// 601.2b — and Kicker — CR 702.33 — with an in-game dialog). These tests drive
// the dialog exactly as the cast pipeline does: enter values, confirm, and
// assert the returned choices; and that invalid input / cancel / ESC never
// confirm a cast.
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import CastCostDialog from "../cast-cost-dialog";
import { symbolsToSpokenText } from "~/lib/symbol-names";
import { getByLabelText, queryByLabelText } from "@testing-library/react";

function renderDialog(
    props: Partial<React.ComponentProps<typeof CastCostDialog>> = {}
) {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
        <CastCostDialog
            open
            cardName="Fireball"
            askX={false}
            onConfirm={onConfirm}
            onCancel={onCancel}
            {...props}
        />
    );
    return { onConfirm, onCancel };
}

const withButton = (cost: string) =>
    screen.getByRole("button", { name: `Cast with ${cost}` });
const castButton = () => screen.getByRole("button", { name: "Cast" });

describe("CastCostDialog (CR 601.2b {X} + CR 702.33 Kicker)", () => {
    it("renders an X stepper only when askX is set", () => {
        renderDialog({ askX: true });
        expect(screen.getByLabelText("Choose X")).toBeTruthy();
    });

    it("omits the X stepper when askX is false", () => {
        renderDialog({
            askX: false,
            kickers: [
                { id: "kicker", description: "Kicker {2}", multi: false },
            ],
        });
        expect(screen.queryByLabelText("Choose X")).toBeNull();
    });

    it("returns the entered X value on confirm", () => {
        const { onConfirm } = renderDialog({ askX: true });
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "3" },
        });
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: 3,
            kickerPayments: undefined,
        });
    });

    it("steps the X value with the +/- buttons", () => {
        const { onConfirm } = renderDialog({ askX: true });
        fireEvent.click(screen.getByRole("button", { name: "Increase" }));
        fireEvent.click(screen.getByRole("button", { name: "Increase" }));
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: 2,
            kickerPayments: undefined,
        });
    });

    it("renders the Kicker's mana cost as symbol art, not raw {U}/{2} text", () => {
        renderDialog({
            askX: false,
            kickers: [
                { id: "kicker", description: "Kicker {2}{U}", multi: false },
            ],
        });
        expect(screen.getByAltText("2 generic mana")).toBeTruthy();
        expect(screen.getByAltText("blue mana")).toBeTruthy();
        expect(screen.queryByText(/\{2\}\{U\}/)).toBeNull();
    });

    it("asks a single kicker with two answers, and pays it on Cast with kicker", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: [
                { id: "kicker", description: "Kicker {2}", multi: false },
            ],
        });
        expect(screen.queryByRole("switch")).toBeNull();
        fireEvent.click(withButton("kicker"));
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: { kicker: 1 },
        });
    });

    it("returns no payments for a declined single kicker (declining after seeing the cost)", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: [
                { id: "kicker", description: "Kicker {2}", multi: false },
            ],
        });
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: undefined,
        });
    });

    it("renders a count stepper for a Multikicker and returns the count", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: [{ id: "kicker", description: "Kicker {2}", multi: true }],
        });
        const field = screen.getByLabelText(
            "Times to pay Kicker 2 generic mana"
        );
        fireEvent.change(field, { target: { value: "2" } });
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: { kicker: 2 },
        });
    });

    it("collects X and Multikicker together", () => {
        const { onConfirm } = renderDialog({
            askX: true,
            kickers: [{ id: "kicker", description: "Kicker {2}", multi: true }],
        });
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "4" },
        });
        fireEvent.change(
            screen.getByLabelText("Times to pay Kicker 2 generic mana"),
            {
                target: { value: "1" },
            }
        );
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: 4,
            kickerPayments: { kicker: 1 },
        });
    });

    it("disables Cast on invalid (empty / negative) X and does not confirm", () => {
        const { onConfirm } = renderDialog({ askX: true });
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "" },
        });
        expect((castButton() as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(castButton());
        expect(onConfirm).not.toHaveBeenCalled();
    });

    it("submits on Enter in the X field", () => {
        const { onConfirm } = renderDialog({ askX: true });
        const field = screen.getByLabelText("Choose X");
        fireEvent.change(field, { target: { value: "5" } });
        fireEvent.submit(field.closest("form")!);
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: 5,
            kickerPayments: undefined,
        });
    });

    it("caps the X stepper at maxX and disables Increase there (CR 702.34a flashback)", () => {
        const { onConfirm } = renderDialog({ askX: true, maxX: 2 });
        const increase = screen.getByRole("button", { name: "Increase" });
        fireEvent.click(increase); // 1
        fireEvent.click(increase); // 2 (cap)
        expect((increase as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(increase); // no-op past the cap
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: 2,
            kickerPayments: undefined,
        });
    });

    it("disables Cast when a hand-typed X exceeds maxX and does not confirm", () => {
        const { onConfirm } = renderDialog({ askX: true, maxX: 2 });
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "5" },
        });
        expect((castButton() as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(castButton());
        expect(onConfirm).not.toHaveBeenCalled();
    });

    it("Cancel dismisses without confirming", () => {
        const { onConfirm, onCancel } = renderDialog({ askX: true });
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(onConfirm).not.toHaveBeenCalled();
    });

    it("Escape answers nothing: the cast stays asked", () => {
        const { onConfirm, onCancel } = renderDialog({ askX: true });
        fireEvent.keyDown(document.body, { key: "Escape" });
        expect(onCancel).not.toHaveBeenCalled();
        expect(onConfirm).not.toHaveBeenCalled();
    });
});

describe("CastCostDialog (CR 702.27 Buyback)", () => {
    it("omits buyback when buyback is unset", () => {
        renderDialog({ askX: false });
        expect(screen.queryByText(/buyback/i)).toBeNull();
    });

    it("asks buyback with two answers and pays it on Cast with buyback", () => {
        const { onConfirm } = renderDialog({ askX: false, buyback: true });
        fireEvent.click(withButton("buyback"));
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: undefined,
            buyback: true,
        });
    });

    it("returns buyback false when declined", () => {
        const { onConfirm } = renderDialog({ askX: false, buyback: true });
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: undefined,
            buyback: false,
        });
    });

    it("collects X, kicker, and buyback together", () => {
        const { onConfirm } = renderDialog({
            askX: true,
            kickers: [
                { id: "kicker", description: "Kicker {2}", multi: false },
            ],
            buyback: true,
        });
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "2" },
        });
        fireEvent.click(
            screen.getByRole("switch", { name: "Pay Kicker 2 generic mana" })
        );
        fireEvent.click(screen.getByRole("switch", { name: "Pay Buyback" }));
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: 2,
            kickerPayments: { kicker: 1 },
            buyback: true,
        });
    });
});

// --- Two independently payable Kickers (CR 702.33, ADR 0079) ------------------
//
// "Kicker {A} and/or {B}" (the Planeshift Battlemage cycle) is TWO Kickers on one
// spell, each toggled on its own and each driving its own intervening-if trigger.
// The dialog must therefore offer N independent controls, each with ITS cost text
// legible BEFORE commit — a single "pay the kicker" toggle cannot express it.

describe("CastCostDialog — plural kickers (CR 702.33, ADR 0079)", () => {
    const twoKickers = [
        { id: "kicker-u", description: "Kicker {2}{U}", multi: false },
        { id: "kicker-r", description: "Kicker {2}{R}", multi: false },
    ];

    it("renders one control per kicker with its own cost text", () => {
        renderDialog({ askX: false, kickers: twoKickers });
        expect(
            screen.getByRole("switch", {
                name: "Pay Kicker 2 generic mana blue mana",
            })
        ).toBeTruthy();
        expect(
            screen.getByRole("switch", {
                name: "Pay Kicker 2 generic mana red mana",
            })
        ).toBeTruthy();
        expect(screen.getAllByRole("switch")).toHaveLength(2);
    });

    it("returns ONLY the kickers the caster toggled on", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: twoKickers,
        });
        fireEvent.click(
            screen.getByRole("switch", {
                name: "Pay Kicker 2 generic mana red mana",
            })
        );
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: { "kicker-r": 1 },
        });
    });

    it("returns both when both are toggled on", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: twoKickers,
        });
        fireEvent.click(
            screen.getByRole("switch", {
                name: "Pay Kicker 2 generic mana blue mana",
            })
        );
        fireEvent.click(
            screen.getByRole("switch", {
                name: "Pay Kicker 2 generic mana red mana",
            })
        );
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: { "kicker-u": 1, "kicker-r": 1 },
        });
    });

    it("declining both casts unkicked (CR 702.33 — the kicker is optional)", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: twoKickers,
        });
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: undefined,
        });
    });

    it("renders a NON-MANA kicker's cost text verbatim, legible before commit", () => {
        renderDialog({
            askX: false,
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker — Sacrifice two lands",
                    multi: false,
                },
            ],
        });
        expect(
            screen.getByText("Pay Kicker — Sacrifice two lands")
        ).toBeTruthy();
    });

    it("mixes a Multikicker and a single kicker on one card (CR 702.33e is per-kicker)", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: [
                { id: "kicker-multi", description: "Kicker {2}", multi: true },
                { id: "kicker-one", description: "Kicker {B}", multi: false },
            ],
        });
        fireEvent.change(
            screen.getByLabelText("Times to pay Kicker 2 generic mana"),
            {
                target: { value: "3" },
            }
        );
        fireEvent.click(
            screen.getByRole("switch", { name: "Pay Kicker black mana" })
        );
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: { "kicker-multi": 3, "kicker-one": 1 },
        });
    });

    it("disables Cast on a malformed Multikicker count and does not confirm", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: [{ id: "kicker", description: "Kicker {2}", multi: true }],
        });
        fireEvent.change(
            screen.getByLabelText("Times to pay Kicker 2 generic mana"),
            {
                target: { value: "" },
            }
        );
        expect((castButton() as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(castButton());
        expect(onConfirm).not.toHaveBeenCalled();
    });
});

// Issue #2141 — CR 107.3a / 601.2b: a "Kicker {X}" owes the spell's one
// announced X, but only when it is PAID. The printed cost of Verdeloth the
// Ancient has no X, so `askX` is false and the stepper is the Kicker's alone.
describe("CastCostDialog — Kicker {X} (CR 107.3a / 601.2b, issue #2141)", () => {
    const kickerX = [
        {
            id: "kicker",
            description: "Kicker {X}",
            multi: false,
            announcesX: true,
        },
    ];

    it("hides the X stepper until the Kicker {X} is toggled on", () => {
        renderDialog({ askX: false, kickers: kickerX });
        expect(screen.queryByLabelText("Choose X")).toBeNull();
        fireEvent.click(screen.getByRole("switch"));
        expect(screen.getByLabelText("Choose X")).toBeTruthy();
    });

    it("sends the X with the kick", () => {
        const { onConfirm } = renderDialog({ askX: false, kickers: kickerX });
        fireEvent.click(screen.getByRole("switch"));
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "4" },
        });
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: 4,
            kickerPayments: { kicker: 1 },
        });
    });

    it("declining the Kicker announces no X at all", () => {
        const { onConfirm } = renderDialog({ askX: false, kickers: kickerX });
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: undefined,
        });
    });
});

// issue #3248 — CR 107.3 / 601.2b: "Kicker {X}. X can't be 0." (Thieving
// Skydiver) — a paid Kicker's `minX` floors the announced X; kicking for 0
// blocks Cast, declining the Kicker does not.
describe("CastCostDialog — Kicker {X} minimum X (CR 107.3, issue #3248)", () => {
    const flooredKicker = [
        {
            id: "kicker",
            description: "Kicker {X} (X can't be 0)",
            multi: false,
            announcesX: true,
            minX: 1,
        },
    ];

    it("blocks Cast while the kicked X is below the floor", () => {
        renderDialog({ askX: false, kickers: flooredKicker });
        fireEvent.click(screen.getByRole("switch"));
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "0" },
        });
        expect((castButton() as HTMLButtonElement).disabled).toBe(true);
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "1" },
        });
        expect((castButton() as HTMLButtonElement).disabled).toBe(false);
    });

    it("declining the Kicker casts with no floor at all", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: flooredKicker,
        });
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: undefined,
        });
    });
});

// issue #4506 — CR 107.3a / 601.2h: "Spend only colored mana on X, no more
// than one of each color" (Emblazoned Golem's Kicker {X}) leaves WHICH
// colours to the caster, so the dialog collects X distinct colours alongside
// X itself — mirroring how CR 601.2b already makes the caster announce a
// hybrid pip's non-hybrid equivalent at this same announcement step.
describe("CastCostDialog — distinct-colour X (CR 107.3a / 601.2h, issue #4506)", () => {
    const distinctColorKicker = [
        {
            id: "kicker",
            description: "Kicker {X}",
            multi: false,
            announcesX: true,
            requiresDistinctColorX: true,
        },
    ];

    const pickColor = (color: string) =>
        fireEvent.click(
            getByLabelText(
                document.body,
                symbolsToSpokenText(`Spend {${color}} on X`)
            )
        );

    it("hides the colour picker until the Kicker is toggled on", () => {
        renderDialog({ askX: false, kickers: distinctColorKicker });
        expect(
            queryByLabelText(document.body, "Spend white mana on X")
        ).toBeNull();
        fireEvent.click(screen.getByRole("switch"));
        expect(
            getByLabelText(document.body, "Spend white mana on X")
        ).toBeTruthy();
    });

    it("disables Cast until exactly X distinct colours are picked", () => {
        renderDialog({ askX: false, kickers: distinctColorKicker });
        fireEvent.click(screen.getByRole("switch"));
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "2" },
        });
        expect((castButton() as HTMLButtonElement).disabled).toBe(true);
        pickColor("W");
        expect((castButton() as HTMLButtonElement).disabled).toBe(true);
        pickColor("U");
        expect((castButton() as HTMLButtonElement).disabled).toBe(false);
    });

    it("clicking a picked colour again deselects it", () => {
        renderDialog({ askX: false, kickers: distinctColorKicker });
        fireEvent.click(screen.getByRole("switch"));
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "1" },
        });
        pickColor("W");
        expect((castButton() as HTMLButtonElement).disabled).toBe(false);
        pickColor("W");
        expect((castButton() as HTMLButtonElement).disabled).toBe(true);
    });

    it("a colour click past the X cap is a no-op — never more than X picks", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: distinctColorKicker,
        });
        fireEvent.click(screen.getByRole("switch"));
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "1" },
        });
        pickColor("W");
        pickColor("U"); // over the X = 1 cap — ignored
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith(
            expect.objectContaining({ chosenXColors: ["W"] })
        );
    });

    it("sends the chosen distinct colours alongside X and the kick", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: distinctColorKicker,
        });
        fireEvent.click(screen.getByRole("switch"));
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "3" },
        });
        pickColor("W");
        pickColor("U");
        pickColor("B");
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: 3,
            kickerPayments: { kicker: 1 },
            chosenXColors: ["W", "U", "B"],
        });
    });

    it("declining the Kicker sends no colours at all", () => {
        const { onConfirm } = renderDialog({
            askX: false,
            kickers: distinctColorKicker,
        });
        fireEvent.click(castButton());
        expect(onConfirm).toHaveBeenCalledWith({
            chosenX: undefined,
            kickerPayments: undefined,
        });
    });

    it("a plain Kicker {X} (no distinct-colour restriction) never shows the colour picker", () => {
        renderDialog({
            askX: false,
            kickers: [
                {
                    id: "kicker",
                    description: "Kicker {X}",
                    multi: false,
                    announcesX: true,
                },
            ],
        });
        fireEvent.click(screen.getByRole("switch"));
        expect(queryByLabelText(document.body, /Spend \{.\} on X/)).toBeNull();
    });
});

// #2934 — CR 601.3c: the conditional-flash surcharge is a COST, so it renders
// as mana symbols like every other cost surface in the app, not as the literal
// characters the server sent.
describe("CastCostDialog — flash surcharge symbols (#2934, CR 601.3c)", () => {
    const surchargeSymbols = (attr: string) =>
        Array.from(
            screen
                .getByTestId("cast-cost-flash-surcharge")
                .querySelectorAll("img")
        ).map((img) => img.getAttribute(attr)?.trim());

    it("renders a generic {2} surcharge as the mana symbol, not literal text", () => {
        renderDialog({ flashSurcharge: "{2}" });
        expect(surchargeSymbols("src")).toEqual(["/img/symbols/2.svg"]);
        expect(
            screen.getByTestId("cast-cost-flash-surcharge").textContent
        ).not.toContain("{2}");
    });

    it("renders a mixed surcharge as one symbol per token, in order", () => {
        renderDialog({ flashSurcharge: "{2}{R}" });
        expect(surchargeSymbols("src")).toEqual([
            "/img/symbols/2.svg",
            "/img/symbols/R.svg",
        ]);
    });

    it("gives every surcharge symbol accessible alt text carrying the cost", () => {
        renderDialog({ flashSurcharge: "{2}{R}" });
        expect(surchargeSymbols("alt")).toEqual(["2 generic mana", "red mana"]);
    });

    it("renders no surcharge notice when the cast owes none", () => {
        renderDialog({});
        expect(screen.queryByTestId("cast-cost-flash-surcharge")).toBeNull();
    });
});

// Issue #15260: one yes/no cost IS the choice, so its two answers carry it and
// each has a key; several costs are one list with a single Cast.
describe("CastCostDialog — the answers (issue #15260)", () => {
    const kicker = [{ id: "k", description: "Kicker {1}{G}", multi: false }];
    const press = (key: string, code: string) =>
        fireEvent.keyDown(document.body, { key, code });

    it("casts without on N and with on Space", () => {
        const { onConfirm } = renderDialog({ kickers: kicker });
        press("n", "KeyN");
        expect(onConfirm).toHaveBeenLastCalledWith(
            expect.objectContaining({ kickerPayments: undefined })
        );
        press(" ", "Space");
        expect(onConfirm).toHaveBeenLastCalledWith(
            expect.objectContaining({ kickerPayments: { k: 1 } })
        );
        expect(onConfirm).toHaveBeenCalledTimes(2);
    });

    it.each([
        ["Kicker—Sacrifice a land", "kicker"],
        ["Offspring {3}", "offspring"],
        ["Collect evidence 4", "collect evidence"],
    ])("names the cost of %s", (description, cost) => {
        renderDialog({ kickers: [{ id: "k", description, multi: false }] });
        expect(withButton(cost)).toBeTruthy();
    });

    it("says on Cast what several costs add up to", () => {
        renderDialog({
            askX: true,
            kickers: [{ id: "k", description: "Multikicker {2}", multi: true }],
            buyback: true,
        });
        const hint = () =>
            document.getElementById(
                castButton().getAttribute("aria-describedby")!
            )!.textContent;
        fireEvent.change(screen.getByLabelText("Choose X"), {
            target: { value: "3" },
        });
        expect(hint()).toBe("X is 3");
        fireEvent.click(screen.getByRole("switch", { name: "Pay Buyback" }));
        expect(hint()).toBe("X is 3, Buyback");
        // N declines nothing here: only Cast answers.
        expect(castButton().getAttribute("aria-keyshortcuts")).toBe("Space");
    });

    it("says both bounds of X, and why it is capped", () => {
        renderDialog({
            askX: true,
            maxX: 4,
            kickers: [
                {
                    id: "k",
                    description: "Kicker {X}",
                    multi: false,
                    announcesX: true,
                    minX: 1,
                },
            ],
        });
        expect(screen.getByText(/Max 4 — you must exile X cards/)).toBeTruthy();
        fireEvent.click(screen.getByRole("switch"));
        expect(screen.getByText(/X can't be less than 1/)).toBeTruthy();
        expect(screen.getByText(/Max 4 — you must exile X cards/)).toBeTruthy();
    });
});
