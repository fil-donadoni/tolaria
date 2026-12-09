// Issue #10466 — a CardImage remounted for a source that already loaded once
// (an Equipment moving into its host's attachment cluster) must not flash the
// loading overlay again.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";

vi.mock("../card-preview", () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import CardImage from "../card-image";

// LEA Lightning Bolt's definitionId, as in card-image-lazy.test.tsx.
const CARD_ID = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a";
const OTHER_ID = "00000000-0000-4000-8000-000000000000";

describe("CardImage loading overlay on remount (#10466)", () => {
    beforeEach(() => cleanup());

    it("shows the overlay on first mount, none on a remount of a loaded source", () => {
        const first = render(<CardImage card={{ id: CARD_ID }} />);
        expect(first.container.querySelector(".bg-surface\\/60")).toBeTruthy();
        fireEvent.load(first.container.querySelector("img")!);
        expect(first.container.querySelector(".bg-surface\\/60")).toBeNull();
        first.unmount();

        const second = render(<CardImage card={{ id: CARD_ID }} />);
        expect(second.container.querySelector("img")).toBeTruthy();
        expect(second.container.querySelector(".bg-surface\\/60")).toBeNull();
    });

    it("still shows the overlay for a source that never loaded", () => {
        const { container } = render(<CardImage card={{ id: OTHER_ID }} />);
        expect(container.querySelector(".bg-surface\\/60")).toBeTruthy();
    });
});
