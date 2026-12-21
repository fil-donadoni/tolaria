// Issue #13746 — the body reports how many single-card widths its mode needs,
// so the host panel widens for a DFC's printed faces and shrinks back in Live
// text. The dock mounts that count into its inline width.
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import CardPreviewBody from "../card-preview-body";
import CardPreviewDock from "../card-preview-dock";
import { DOCK_WIDTH } from "~/lib/card-preview-placement";
import type { PreviewBodyContent } from "~/lib/preview-body";
import {
    setPreviewPreferenceDefault,
    resetPreviewPreferenceDefaultForTests,
} from "~/lib/preview-preference-store";

const print = (id: string) => ({ id, face: "front" as const });
const DFC = {
    cardName: "Delver of Secrets",
    displayName: "Delver of Secrets",
    imageSrc: "https://cards.scryfall.io/art/front/a/b/d.webp",
    imageFallbackSrc: "https://cards.scryfall.io/art/front/a/b/d.jpg",
    printedImageSrc: "https://cards.scryfall.io/normal/front/a/b/d.jpg",
    printedImageId: print("ab000000-0000-0000-0000-000000000001"),
    types: ["Creature"],
    subtypes: [],
    staticAbilities: [],
    manaCost: "{U}",
    typeLine: "Creature — Human Wizard",
    oracleParagraphs: [],
    bodyAbilities: { keywords: [], statics: [], activated: [], triggered: [] },
    hasBody: false,
    hasPT: false,
    ptModified: false,
    counterDisplays: [],
    colorName: "Blue",
    ownerName: null,
    attachedToName: null,
    abilityWordCounters: null,
    isManualGame: false,
    otherFaceHalf: {
        name: "Insectile Aberration",
        face: "back",
        label: "Back face",
        capabilities: [],
        imageSrc: null,
        imageFallbackSrc: null,
        printedImageSrc: null,
        manaCost: null,
        typeLine: "Creature — Human Insect",
        statLine: "3/2",
        oracleParagraphs: [],
        printedImageId: {
            id: "ab000000-0000-0000-0000-000000000002",
            face: "back" as const,
        },
    },
} as unknown as PreviewBodyContent;

afterEach(() => {
    cleanup();
    resetPreviewPreferenceDefaultForTests();
});

describe("preview face count (issue #13746)", () => {
    it("Printed card: a DFC reports two faces; toggling to Live text reports one", () => {
        setPreviewPreferenceDefault("printed");
        const seen: number[] = [];
        render(
            <CardPreviewBody
                {...DFC}
                size="sm"
                onFaceCountChange={(n) => seen.push(n)}
            />
        );
        expect(seen.at(-1)).toBe(2);
        fireEvent.click(screen.getByRole("radio", { name: /live text/i }));
        expect(seen.at(-1)).toBe(1);
    });

    it("the dock is two single-card widths wide for a printed DFC", () => {
        setPreviewPreferenceDefault("printed");
        render(<CardPreviewDock {...DFC} size="md" />);
        const panel =
            document.querySelector<HTMLElement>(".card-preview-dock")!;
        expect(panel.style.width).toBe(`${DOCK_WIDTH * 2}px`);
    });

    it("the dock keeps the single width in Live text", () => {
        setPreviewPreferenceDefault("computed");
        render(<CardPreviewDock {...DFC} size="md" />);
        const panel =
            document.querySelector<HTMLElement>(".card-preview-dock")!;
        expect(panel.style.width).toBe(`${DOCK_WIDTH}px`);
    });
});
