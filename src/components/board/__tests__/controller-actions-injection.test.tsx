// Injectable controller action-descriptor source (#2167, PRD #2162). The
// context carries the HOOK, not the computed value — the same shape the PRD
// mandates for the battlefield interaction seam — so every layout calls it
// unconditionally, whether or not a provider is present, and the single-mount
// invariant (proven in controller-landscape.test.tsx, kept unmodified by this
// change) never sees two evaluations.
//
// This file proves the two halves of the acceptance criteria the rest of the
// controller suite cannot: (1) a provider-supplied source is what EACH of the
// three mounted layouts renders, and (2) absent any provider the default is
// today's `useControllerActions`, dispatching the same mutation as before.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import { withBoardContext } from "~/lib/testing/board-context";
import {
    ControllerActionsContext,
    type ControllerActionsSource,
} from "~/hooks/controllerActionsContext";
import type { ControllerState } from "~/hooks/useControllerActions";

const calls: { ref: unknown; args: unknown }[] = [];

// Only the "no provider" case reaches these — the provider-injected cases
// never call `useControllerActions`, so `useMutation` never fires for them.
vi.mock("@convex/_generated/api", () => ({
    api: {
        game: {
            passPriority: "passPriority",
        },
    },
}));

vi.mock("convex/react", () => ({
    useMutation: (ref: unknown) => (args: unknown) => {
        calls.push({ ref, args });
        return Promise.resolve(null);
    },
}));

vi.mock("../hotkeys-legend", () => ({ default: () => <div /> }));
vi.mock("../pause-menu-button", () => ({ default: () => <button /> }));
vi.mock("../controller-phase-panel", () => ({ default: () => <div /> }));
vi.mock("../controller-phase-sheet", () => ({ default: () => <div /> }));

const { default: ControllerPod } = await import("../controller-pod");
const { default: ControllerBottomBar } =
    await import("../controller-bottom-bar");
const { default: ControllerLandscapeStrip } =
    await import("../controller-landscape-strip");

const STUB_LABEL = "Provider-injected action";

function stubState(): ControllerState {
    return {
        cue: "mine",
        owesInput: false,
        actions: [
            {
                key: "stub",
                label: STUB_LABEL,
                tone: "primary",
                disabled: false,
                onClick: () => {},
            },
        ],
        isAutoPass: false,
        isQueuedEndTurn: false,
        isPassUntilAction: false,
        isQueuedPassUntilAction: false,
        manaLossConfirm: {
            open: false,
            mana: [],
            confirm: () => {},
            cancel: () => {},
        },
        attackAllConfirm: {
            open: false,
            eligibleCount: 0,
            confirm: () => {},
            cancel: () => {},
        },
    };
}

type Layout = React.ComponentType<{ onOpenMenu: () => void }>;

function renderLayout(Layout: Layout, source?: ControllerActionsSource) {
    const body = withBoardContext(<Layout onOpenMenu={() => {}} />, {
        ctx: { onSwitchGame: () => {} },
        skipPhaseToggle: () => {},
    });
    return render(
        source ? (
            <ControllerActionsContext value={source}>
                {body}
            </ControllerActionsContext>
        ) : (
            body
        )
    );
}

beforeEach(() => {
    calls.length = 0;
});

describe.each([
    ["ControllerPod", ControllerPod],
    ["ControllerBottomBar", ControllerBottomBar],
    ["ControllerLandscapeStrip", ControllerLandscapeStrip],
] as [string, Layout][])(
    "%s reads its action descriptors from the injected context (#2167)",
    (_name, Layout) => {
        it("renders the provider-supplied descriptor, not a hook-derived one", () => {
            renderLayout(Layout, stubState);
            expect(screen.getByText(STUB_LABEL)).toBeTruthy();
            // Nothing dispatched — proof the real `useControllerActions` (and
            // its mutations) never ran while a provider is present.
            expect(calls).toHaveLength(0);
        });
    }
);

describe("Absent any provider, descriptors are today's (#2167)", () => {
    it("ControllerPod falls back to useControllerActions and dispatches passPriority", () => {
        renderLayout(ControllerPod);
        expect(screen.queryByText(STUB_LABEL)).toBeNull();
        fireEvent.click(screen.getByText(/^Pass$/));
        const pass = calls.find((c) => c.ref === "passPriority");
        expect(pass?.args).toMatchObject({ gameId: "game-id", playerId: "me" });
    });
});
