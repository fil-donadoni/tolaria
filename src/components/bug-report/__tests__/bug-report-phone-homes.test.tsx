// Issue #12679: on a phone nothing floats over the page. Each chrome a route
// can wear hosts its own "Report a bug" entry instead, and off the phone the
// floating trigger stays the only one. The bands are the REAL components,
// mounted beside the host and the floating trigger as `router.tsx` does.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
    render,
    cleanup,
    fireEvent,
    screen,
    waitFor,
} from "@testing-library/react";
import type { ViewportMode } from "~/hooks/useViewportMode";

let pathname = "/";
let viewport: ViewportMode = "desktop";

vi.mock("~/components/chrome/route-outlet", () => ({ default: () => null }));
vi.mock("@tanstack/react-router", () => ({
    useRouterState: ({
        select,
    }: {
        select: (state: { location: { pathname: string } }) => string;
    }) => select({ location: { pathname } }),
    useNavigate: () => vi.fn(),
    Link: ({ to, children }: React.PropsWithChildren<{ to?: string }>) => (
        <a href={to}>{children}</a>
    ),
}));
vi.mock("~/hooks/useViewportMode", () => ({
    useViewportMode: () => viewport,
}));
vi.mock("~/hooks/useActiveSession", () => ({
    useActiveSession: () => ({ game: null, event: null, loading: false }),
}));
vi.mock("~/hooks/useCurrentUser", () => ({
    useCurrentUser: () => ({
        _id: "user-1",
        nickname: "Tester",
        email: "tester@example.com",
    }),
}));
vi.mock("@convex-dev/auth/react", () => ({
    useAuthActions: () => ({ signOut: vi.fn() }),
}));
vi.mock("convex/react", () => ({
    useQuery: () => null,
    useMutation: () => vi.fn(),
    useAction: () => vi.fn(),
    useConvex: () => ({
        connectionState: () => ({
            isWebSocketConnected: true,
            hasEverConnected: true,
            connectionCount: 1,
            connectionRetries: 0,
            hasInflightRequests: false,
        }),
    }),
}));
vi.mock("@convex/_generated/api", () => {
    const apiProxy: unknown = new Proxy({}, { get: () => apiProxy });
    return { api: apiProxy };
});
vi.mock("~/lib/adminGating", () => ({ canViewAdminSection: () => false }));

import AppShell from "~/components/chrome/app-shell";
import LimitedDraftBar from "~/components/limited/limited-draft-bar";
import BugReportFloatingButton from "../bug-report-floating-button";
import BugReportHost from "../bug-report-host";

afterEach(cleanup);

const DRAFT_ROOM = "/limited/e1/draft";

function mountRoute(path: string, mode: ViewportMode) {
    pathname = path;
    viewport = mode;
    return render(
        <>
            <AppShell />
            {/* The Draft Room draws its own bar inside the stubbed outlet. */}
            {path === DRAFT_ROOM && (
                <LimitedDraftBar
                    eventId="e1"
                    title="Draft"
                    pack={null}
                    poolVisible={false}
                    onTogglePool={() => {}}
                    onOpenTable={() => {}}
                />
            )}
            <BugReportHost />
            <BugReportFloatingButton />
        </>
    );
}

const entries = () => screen.queryAllByRole("button", { name: "Report a bug" });
const dialog = () => screen.queryByRole("dialog", { name: "Report a bug" });

/** path, viewport, the menu holding the entry (`null` = on the band itself). */
const PHONE_HOMES: [string, ViewportMode, string | null][] = [
    ["/", "portrait", "Me"],
    ["/", "landscape-compact", null],
    ["/no-such-page", "portrait", "Me"],
    ["/no-such-page", "landscape-compact", null],
    ["/decks/create", "portrait", "More"],
    ["/decks/create", "landscape-compact", "More"],
    [DRAFT_ROOM, "portrait", "More"],
    [DRAFT_ROOM, "landscape-compact", "More"],
];

describe("Bug-report entry on a phone (issue #12679)", () => {
    it.each(PHONE_HOMES)(
        "%s in %s: one entry, in the route's own chrome, opens the dialog",
        async (path, mode, menu) => {
            mountRoute(path, mode);
            if (menu) {
                expect(entries()).toHaveLength(0);
                fireEvent.click(screen.getByRole("button", { name: menu }));
            }
            expect(entries()).toHaveLength(1);
            expect(entries()[0].className).not.toContain("fixed");

            fireEvent.click(entries()[0]);

            await waitFor(() => expect(dialog()).toBeTruthy());
            // The menu closed and the dialog outlives it. Read off the
            // trigger: an open modal hides the menu from role queries whether
            // or not it closed.
            if (menu)
                await waitFor(() =>
                    expect(
                        screen
                            .getByRole("button", { name: menu, hidden: true })
                            .getAttribute("aria-expanded")
                    ).toBe("false")
                );
            expect(dialog()).toBeTruthy();
        }
    );
});

// The entry took the width of the two labels: with them, at 667px wide an
// admin's header ran the search button under the profile medallion (measured
// in a browser; happy-dom has no layout).
describe("Landscape header makes room for the entry (issue #12679)", () => {
    it.each(["Settings", "Sign out"])(
        "%s is icon-only there, and keeps its name",
        (name) => {
            mountRoute("/", "landscape-compact");
            expect(screen.getByRole("button", { name }).textContent).toBe("");
            cleanup();
            mountRoute("/", "desktop");
            expect(screen.getByRole("button", { name }).textContent).toBe(name);
        }
    );
});

describe("Bug-report entry off the phone (issue #12679)", () => {
    it.each([
        ["/", null],
        ["/decks/create", "More"],
        [DRAFT_ROOM, "More"],
    ])("%s keeps the floating trigger as the only one", (path, menu) => {
        mountRoute(path, "desktop");
        if (menu) fireEvent.click(screen.getByRole("button", { name: menu }));
        const found = screen.getAllByRole("button", {
            name: "Report a bug",
            hidden: true,
        });
        expect(found).toHaveLength(1);
        expect(found[0].className).toContain("fixed");
    });
});
