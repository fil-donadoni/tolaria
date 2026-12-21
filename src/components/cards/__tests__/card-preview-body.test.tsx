// The Card preview default Settings knob (issue #2595) is a SEED, not a live
// binding: `CardPreviewBody`'s initial Oracle/Printed toggle reads
// `~/lib/preview-preference-store` (published by `UserPreferencesEffect` at
// the router root) via a `useState` lazy initializer — once, at mount. Before
// this fix `toggledMode` was hard-coded to `useState("computed")`, so the
// Settings section persisted `previewPreference` to Convex but nothing ever
// read it back (review finding, PR #2620): breaking the wire under test
// (reverting to the hard-coded literal) reds every assertion below.
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import CardPreviewBody from "../card-preview-body";
import { subscribeBugReportRequests } from "~/lib/bug-report-requests";
import { getCardByName } from "@convex/cards";
import { buildPreviewBody, type PreviewBodyContent } from "~/lib/preview-body";
import {
    setPreviewPreferenceDefault,
    resetPreviewPreferenceDefaultForTests,
} from "~/lib/preview-preference-store";

const CONTENT: PreviewBodyContent = {
    cardName: "Lightning Bolt",
    displayName: "Lightning Bolt",
    imageSrc: "https://cards.scryfall.io/art/front/a/b/bolt.webp",
    imageFallbackSrc: "https://cards.scryfall.io/art_crop/front/a/b/bolt.jpg",
    printedImageSrc: "https://cards.scryfall.io/normal/front/a/b/bolt.jpg",
    // The id the printed face builds its RESPONSIVE srcset from (issue
    // #3553) — null together with `printedImageSrc` by construction, so a
    // fixture that sets one and not the other renders no printed face at all.
    printedImageId: {
        id: "ab000000-0000-0000-0000-000000000000",
        face: "front",
    },
    types: ["Instant"],
    subtypes: [],
    staticAbilities: [],
    manaCost: "{R}",
    typeLine: "Instant",
    oracleParagraphs: ["Lightning Bolt deals 3 damage to any target."],
    bodyAbilities: { keywords: [], statics: [], activated: [], triggered: [] },
    hasBody: false,
    hasPT: false,
    ptModified: false,
    counterDisplays: [],
    colorName: "Red",
    ownerName: null,
    attachedToName: null,
    abilityWordCounters: null,
    isManualGame: false,
};

afterEach(cleanup);
beforeEach(resetPreviewPreferenceDefaultForTests);

describe("CardPreviewBody seeds its toggle from the saved preview default (issue #2595)", () => {
    it("opens on the computed (Oracle) face when no preference is saved", () => {
        const { container } = render(
            <CardPreviewBody {...CONTENT} size="sm" />
        );
        // The computed face renders through CardPreviewFace, whose image alt
        // is the bare card name (no "(printed)" suffix — see
        // card-preview-face.tsx).
        const img = container.querySelector("img")!;
        expect(img.getAttribute("alt")).toBe(CONTENT.cardName);
    });

    it("opens on the printed face when the user's saved default is 'printed'", () => {
        setPreviewPreferenceDefault("printed");
        const { container } = render(
            <CardPreviewBody {...CONTENT} size="sm" />
        );
        const img = container.querySelector("img")!;
        expect(img.getAttribute("alt")).toBe(
            `${CONTENT.displayName} (printed)`
        );
    });

    it("still lets the viewer toggle away from the seeded default", () => {
        setPreviewPreferenceDefault("printed");
        const { container, getByRole } = render(
            <CardPreviewBody {...CONTENT} size="sm" />
        );
        fireEvent.click(getByRole("radio", { name: /live text/i }));
        const img = container.querySelector("img")!;
        expect(img.getAttribute("alt")).toBe(CONTENT.cardName);
    });
});

// Issue #9162 — the bottom segmented control, ←/→, and the report CTA.
describe("CardPreviewBody tabs and report (issue #9162)", () => {
    beforeEach(() => {
        setPreviewPreferenceDefault("computed");
    });
    afterEach(cleanup);

    function selected(container: HTMLElement): string | null {
        return container
            .querySelector('[role="radio"][aria-checked="true"]')!
            .getAttribute("data-preview-mode");
    }

    it("←/→ cycle the views, and the bar sits AFTER the content", () => {
        const { container } = render(
            <CardPreviewBody {...CONTENT} size="sm" />
        );
        expect(selected(container)).toBe("computed");
        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(selected(container)).toBe("printed");
        fireEvent.keyDown(document, { key: "ArrowLeft" });
        expect(selected(container)).toBe("computed");
        const bar = container.querySelector("[data-preview-mode-bar]")!;
        expect(bar.nextElementSibling).toBeNull();
        expect(
            container.querySelector("[data-preview-mode-hint]")!.textContent
        ).toContain("1/3");
    });

    it("an arrow typed into a text field does not switch the view", () => {
        const { container } = render(
            <div>
                <input data-testid="field" />
                <CardPreviewBody {...CONTENT} size="sm" />
            </div>
        );
        fireEvent.keyDown(container.querySelector("input")!, {
            key: "ArrowRight",
        });
        expect(selected(container)).toBe("computed");
    });

    it("←/→ already handled by another handler, or with a dialog open elsewhere, leave the view alone", () => {
        const { container } = render(
            <CardPreviewBody {...CONTENT} size="sm" />
        );
        const handled = new KeyboardEvent("keydown", {
            key: "ArrowRight",
            cancelable: true,
            bubbles: true,
        });
        handled.preventDefault();
        document.dispatchEvent(handled);
        expect(selected(container)).toBe("computed");

        const dialog = document.createElement("div");
        dialog.setAttribute("role", "dialog");
        document.body.appendChild(dialog);
        fireEvent.keyDown(document, { key: "ArrowRight" });
        dialog.remove();
        expect(selected(container)).toBe("computed");
    });

    it("Report a problem renders for a non-admin viewer and opens the in-app report about the card", () => {
        // No EngineViewAccessContext provider = a non-admin viewer.
        const seen: unknown[] = [];
        const off = subscribeBugReportRequests((subject) => seen.push(subject));
        const { container } = render(
            <CardPreviewBody {...CONTENT} size="sm" />
        );
        const button = container.querySelector(
            "[data-preview-report]"
        ) as HTMLElement;
        expect(button).not.toBeNull();
        fireEvent.click(button);
        off();
        expect(seen).toHaveLength(1);
        expect(seen[0]).toMatchObject({ cardName: "Lightning Bolt" });
    });
});

// CR 715.2 (issue #3303) — the inset half reaches the DOM. `buildPreviewBody`'s
// own suite pins the derivation; what is asserted here is the half a player can
// actually READ, in the surface every preview host composes: before this, the
// live-text face of an adventurer card rendered only the creature half and the
// Adventure the player is being offered appeared nowhere.
describe("CardPreviewBody renders the inset half of a two-part frame (CR 715.2)", () => {
    const WITH_INSET: PreviewBodyContent = {
        ...CONTENT,
        cardName: "Brazen Borrower",
        displayName: "Brazen Borrower",
        typeLine: "Creature — Faerie Rogue",
        oracleParagraphs: ["Flash", "Flying"],
        insetHalf: {
            role: "inset",
            label: "Adventure",
            name: "Petty Theft",
            manaCost: "{1}{U}",
            typeLine: "Instant — Adventure",
            oracleParagraphs: [
                "Return target nonland permanent an opponent controls to its owner's hand.",
            ],
        },
    };

    it("prints the half's label, name, cost, type line and text", () => {
        const { container } = render(
            <CardPreviewBody {...WITH_INSET} size="sm" />
        );
        const text = container.textContent ?? "";
        expect(text).toContain("Adventure");
        expect(text).toContain("Petty Theft");
        expect(text).toContain("Instant — Adventure");
        // Mana costs render as symbol images (`formatOracleText`), so the cost
        // is asserted through their alts rather than through text content.
        const symbolAlts = Array.from(container.querySelectorAll("img")).map(
            (img) => img.getAttribute("alt")?.trim()
        );
        expect(symbolAlts).toContain("1 generic mana");
        expect(symbolAlts).toContain("blue mana");
        expect(text).toContain("Return target nonland permanent");
        // The card's own half is still the primary block, not replaced.
        expect(text).toContain("Brazen Borrower");
        expect(text).toContain("Flying");
    });

    it("renders nothing extra for an ordinary card", () => {
        const { container } = render(
            <CardPreviewBody {...CONTENT} size="sm" />
        );
        expect(container.textContent ?? "").not.toContain("Adventure");
    });
});

// CR 712 (issue #3552) — the back face reaches the DOM of the composition every
// preview host renders, built through the REAL `buildPreviewBody`, in both
// preview modes.
describe("CardPreviewBody renders the back face of a double-faced card (CR 712)", () => {
    const SINK = getCardByName("Sink into Stupor");
    const SERRA = getCardByName("Serra Angel");
    const backFace = (root: ParentNode) =>
        root.querySelector("[data-card-preview-back-face]");

    it("prints the back face's label, name, type line, text and BACK art without a click", () => {
        const { container } = render(
            <CardPreviewBody {...buildPreviewBody(SINK.id)} size="sm" />
        );
        const section = backFace(container);
        expect(section).toBeTruthy();
        const text = section!.textContent ?? "";
        expect(text).toContain("Back face");
        expect(text).toContain("Soporific Springs");
        expect(text).toContain("Land");
        expect(text).toContain("you may pay 3 life");
        const art = section!.querySelector(
            'img[alt="Soporific Springs"]'
        ) as HTMLImageElement;
        expect(art.src).toContain("/art/back/");
        expect(art.src).toContain(SINK.id);
        // The front block is still the primary face.
        expect(container.textContent).toContain("Sink into Stupor");
    });

    it("shows the printed BACK image beside the front in the printed mode", () => {
        setPreviewPreferenceDefault("printed");
        const { container } = render(
            <CardPreviewBody {...buildPreviewBody(SINK.id)} size="sm" />
        );
        const front = container.querySelector(
            'img[alt="Sink into Stupor (printed)"]'
        ) as HTMLImageElement;
        const back = container.querySelector(
            "img[data-card-preview-back-face-printed]"
        ) as HTMLImageElement;
        expect(front.src).toContain("/grid/front/");
        expect(back.src).toContain("/grid/back/");
        expect(back.src).toContain(SINK.id);
        expect(back.getAttribute("alt")).toBe(
            "Soporific Springs (printed back face)"
        );
    });

    it("renders a card with no back face exactly as a body without the field, in both modes", () => {
        const body = buildPreviewBody(SERRA.id);
        expect(body.otherFaceHalf).toBeNull();
        const today: PreviewBodyContent = { ...body };
        delete today.otherFaceHalf;
        for (const mode of ["computed", "printed"] as const) {
            setPreviewPreferenceDefault(mode);
            const withField = render(
                <CardPreviewBody {...body} size="sm" />
            ).container.innerHTML.replace(/ id="base-ui-[^"]*"/g, "");
            cleanup();
            const withoutField = render(
                <CardPreviewBody {...today} size="sm" />
            ).container.innerHTML.replace(/ id="base-ui-[^"]*"/g, "");
            cleanup();
            expect(withField).toBe(withoutField);
            expect(withField).not.toContain("data-card-preview-back-face");
            expect(withField).not.toContain("Back face");
        }
    });
});

// CR 709 (issue #5490) — each split half reaches the DOM of the composition
// every preview host renders, built through the REAL `buildPreviewBody`.
describe("CardPreviewBody renders a split card's halves as separate sections (CR 709)", () => {
    const STAND_DELIVER = getCardByName("Stand // Deliver");
    const section = (root: ParentNode, label: string) =>
        root.querySelector(`[data-card-preview-half="${label}"]`);

    it("prints each half's name, cost, type line and text in its own section", () => {
        const { container } = render(
            <CardPreviewBody
                {...buildPreviewBody(STAND_DELIVER.id)}
                size="sm"
            />
        );
        const left = section(container, "Left half");
        const right = section(container, "Right half");
        expect(left).toBeTruthy();
        expect(right).toBeTruthy();
        const leftText = left!.textContent ?? "";
        expect(leftText).toContain("Stand");
        expect(leftText).toContain("Instant");
        expect(leftText).toContain("Prevent the next 2 damage");
        expect(leftText).not.toContain("Return target permanent");
        const rightText = right!.textContent ?? "";
        expect(rightText).toContain("Deliver");
        expect(rightText).toContain("Return target permanent");
        expect(rightText).not.toContain("Prevent the next 2 damage");
        // Mana costs render as symbol images, so each half's cost is asserted
        // through its own section's alts.
        const alts = (el: Element) =>
            Array.from(el.querySelectorAll("img")).map((img) =>
                img.getAttribute("alt")?.trim()
            );
        expect(alts(left!)).toEqual(["white mana"]);
        expect(alts(right!)).toEqual(["2 generic mana", "blue mana"]);
        // Each half's text is printed once — never also as a merged list.
        const all = container.textContent ?? "";
        expect(all.split("Return target permanent").length - 1).toBe(1);
    });
});

describe("CardPreviewBody renders the Loyalty line (CR 306.5a, CR 306.5c, issue #13745)", () => {
    afterEach(cleanup);

    it("prints the starting loyalty of a planeswalker built by the real builder", () => {
        const walker = getCardByName("Liliana of the Veil");
        const { container } = render(
            <CardPreviewBody {...buildPreviewBody(walker.id)} size="sm" />
        );
        expect(container.textContent).toContain(`Loyalty ${walker.loyalty}`);
    });

    it("prints no Loyalty line for a creature", () => {
        const { container } = render(
            <CardPreviewBody
                {...buildPreviewBody(getCardByName("Serra Angel").id)}
                size="sm"
            />
        );
        expect(container.textContent).not.toContain("Loyalty");
    });
});
