// The Capabilities section of the card preview (issue #13164, ADR 0192):
// testers only, from `buildPreviewBody` through `CardPreviewFace`.
import { describe, it, expect, afterEach, vi } from "vitest";
import { render as rtlRender, cleanup } from "@testing-library/react";
import { getCardByName } from "@convex/cards";
import CapabilitiesAccessProvider from "../capabilities-access-provider";
import CardPreviewFace from "../card-preview-face";
import { CapabilitiesAccessContext } from "~/hooks/capabilitiesAccessContext";
import { EngineViewAccessContext } from "~/hooks/engineViewAccessContext";
import { buildPreviewBody } from "~/lib/preview-body";
import type { CardInstance } from "~/types/game";

let mockUser: { isAdmin?: boolean; isTester?: boolean } | null | undefined;
vi.mock("~/hooks/useCurrentUser", () => ({
    useCurrentUser: () => mockUser,
}));

afterEach(cleanup);

function face(name: string, instance?: Partial<CardInstance>) {
    const id = getCardByName(name).id;
    return (
        <CardPreviewFace
            {...buildPreviewBody(id, instance as CardInstance | undefined)}
            size="md"
        />
    );
}

function asViewer(
    user: typeof mockUser,
    ui: React.ReactElement,
    engine = false
) {
    mockUser = user;
    return rtlRender(
        <EngineViewAccessContext value={engine}>
            <CapabilitiesAccessProvider>{ui}</CapabilitiesAccessProvider>
        </EngineViewAccessContext>
    );
}

describe("Capabilities section (issue #13164)", () => {
    it("a tester sees goals with magnitude and the admitted mark, without the Engine view", () => {
        const { container, queryByText } = asViewer(
            { isTester: true },
            face("Armageddon")
        );
        const slot = container.querySelector("[data-capabilities-slot]");
        expect(slot).not.toBeNull();
        const land = slot!.querySelector(
            '[data-capability-goal="in-graveyard.land"]'
        );
        expect(land?.textContent).toContain("admitted");
        const cheap = slot!.querySelector(
            '[data-capability-goal="cheap-spell"]'
        );
        expect(cheap?.textContent).toContain("derived");
        expect(cheap?.textContent).toMatch(/mana-value 4/);
        expect(queryByText("Engine view")).toBeNull();
    });

    it("lists unread shapes and opaque bodies with their cause", () => {
        const a = asViewer({ isAdmin: true }, face("Animate Artifact"));
        const unread = a.container.querySelector("[data-capability-unread]");
        expect(unread?.textContent).toContain("staticEffects[1]");
        expect(unread?.textContent).toContain("closure");
        cleanup();
        const b = asViewer({ isAdmin: true }, face("Berserk"));
        expect(
            b.container.querySelector("[data-capability-unread]")?.textContent
        ).toContain("imperative body");
    });

    it("a player, a signed-out viewer and a loading query see no trace", () => {
        for (const u of [{}, { isTester: false }, null, undefined]) {
            const { container } = asViewer(u, face("Armageddon"));
            expect(
                container.querySelector("[data-capabilities-slot]")
            ).toBeNull();
            expect(container.textContent).not.toContain("Capabilities");
            cleanup();
        }
    });

    it("renders no section for a card with nothing derived", () => {
        const { container } = asViewer({ isAdmin: true }, face("Plains"));
        expect(container.querySelector("[data-capabilities-slot]")).toBeNull();
    });

    it("renders none for a token or a Manual Game card", () => {
        const token = asViewer(
            { isAdmin: true },
            face("Armageddon", { isToken: true })
        );
        expect(
            token.container.querySelector("[data-capabilities-slot]")
        ).toBeNull();
        cleanup();
        const id = getCardByName("Armageddon").id;
        const manual = asViewer(
            { isAdmin: true },
            <CardPreviewFace
                {...buildPreviewBody(id, undefined, {
                    isManualGame: true,
                } as never)}
                size="md"
            />
        );
        expect(
            manual.container.querySelector("[data-capabilities-slot]")
        ).toBeNull();
    });

    it("compact form is a one-line summary", () => {
        const id = getCardByName("Armageddon").id;
        mockUser = undefined;
        const { container } = rtlRender(
            <CapabilitiesAccessContext value={true}>
                <CardPreviewFace
                    {...buildPreviewBody(id)}
                    size="sm"
                    compactEngineView
                />
            </CapabilitiesAccessContext>
        );
        const slot = container.querySelector("[data-capabilities-slot]");
        expect(slot?.textContent).toMatch(/Capabilities: \d+ enabler/);
        expect(slot?.querySelector("li")).toBeNull();
    });
});
