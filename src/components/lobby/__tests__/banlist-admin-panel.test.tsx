import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, waitFor, screen } from "@testing-library/react";
import BanlistAdminPanel from "../banlist-admin-panel";

// BanlistAdminPanel (PRD #1138 User Stories 5-9, issue #1146). convex/react
// is mocked so the component's wiring — admin gating, per-format counts +
// last-synced display, pending-disable, added/removed summary — is exercised
// without a live backend, mirroring `bug-report-dialog.test.tsx`'s pattern.

let currentUser: { isAdmin?: boolean } | null | undefined;
const syncBanlist = vi.fn();

type BanlistEntry = {
    cardName: string;
    status: "banned" | "restricted";
    scryfallId?: string;
};
type BanlistMeta = { syncedAt: number | null; source: string | null };

const BANLIST_ENTRIES: Record<string, BanlistEntry[]> = {
    premodern: [
        { cardName: "Balance", status: "banned" },
        { cardName: "Recall", status: "banned" },
    ],
    "old-school": [
        // Amulet of Quoz — never built in our engine — carries a synced
        // scryfallId, so its tile renders the Scryfall image (PRD #1138
        // image follow-up).
        {
            cardName: "Amulet of Quoz",
            status: "banned",
            scryfallId: "amulet-sid",
        },
        { cardName: "Time Walk", status: "restricted" },
    ],
    modern: [
        { cardName: "The One Ring", status: "banned" },
        { cardName: "Oko, Thief of Crowns", status: "banned" },
        { cardName: "Treasure Cruise", status: "banned" },
    ],
    pioneer: [
        { cardName: "Oko, Thief of Crowns", status: "banned" },
        { cardName: "Teferi, Time Raveler", status: "banned" },
        { cardName: "Walking Ballista", status: "banned" },
        { cardName: "Veil of Summer", status: "banned" },
    ],
    legacy: [
        { cardName: "Black Lotus", status: "banned" },
        { cardName: "Mana Crypt", status: "banned" },
        { cardName: "Time Vault", status: "banned" },
        { cardName: "Mox Sapphire", status: "banned" },
        { cardName: "Library of Alexandria", status: "banned" },
        { cardName: "Dig Through Time", status: "banned" },
    ],
    vintage: [
        { cardName: "Chaos Orb", status: "banned" },
        { cardName: "Black Lotus", status: "restricted" },
        { cardName: "Sol Ring", status: "restricted" },
    ],
    pauper: [
        { cardName: "Hymn to Tourach", status: "banned" },
        { cardName: "Mystic Sanctuary", status: "banned" },
        { cardName: "Cranial Plating", status: "banned" },
        { cardName: "Gitaxian Probe", status: "banned" },
        { cardName: "Empty the Warrens", status: "banned" },
        { cardName: "Frantic Search", status: "banned" },
        { cardName: "Bonder's Ornament", status: "banned" },
    ],
    standard: [
        { cardName: "Badgermole Cub", status: "banned" },
        { cardName: "Cori-Steel Cutter", status: "banned" },
        { cardName: "Gran-Gran", status: "banned" },
        { cardName: "Heartfire Hero", status: "banned" },
        { cardName: "Monstrous Rage", status: "banned" },
    ],
};

const BANLIST_META: Record<string, BanlistMeta> = {
    premodern: { syncedAt: null, source: null },
    "old-school": { syncedAt: 1700000000000, source: "scryfall" },
    modern: { syncedAt: null, source: null },
    pioneer: { syncedAt: null, source: null },
    standard: { syncedAt: null, source: null },
    legacy: { syncedAt: null, source: null },
    vintage: { syncedAt: null, source: null },
    pauper: { syncedAt: null, source: null },
};

vi.mock("convex/react", () => ({
    useQuery: (query: { _name: string }, args: { format: string }) => {
        if (query._name === "getBanlist") return BANLIST_ENTRIES[args.format];
        if (query._name === "getBanlistMeta") return BANLIST_META[args.format];
        return undefined;
    },
    useAction: () => syncBanlist,
}));

vi.mock("@convex/_generated/api", () => ({
    api: {
        banlists: {
            getBanlist: { _name: "getBanlist" },
            getBanlistMeta: { _name: "getBanlistMeta" },
        },
        banlistSync: {
            syncBanlist: { _name: "syncBanlist" },
        },
    },
}));

vi.mock("~/hooks/useCurrentUser", () => ({
    useCurrentUser: () => currentUser,
}));

describe("BanlistAdminPanel (issue #1146)", () => {
    beforeEach(() => {
        currentUser = { isAdmin: true };
        syncBanlist.mockReset();
        syncBanlist.mockResolvedValue({ added: [], removed: [] });
    });

    it("renders nothing for a non-admin user", () => {
        currentUser = { isAdmin: false };
        const { container } = render(<BanlistAdminPanel />);
        expect(container.firstChild).toBeNull();
    });

    it("renders nothing while the user is still loading (undefined)", () => {
        currentUser = undefined;
        const { container } = render(<BanlistAdminPanel />);
        expect(container.firstChild).toBeNull();
    });

    it("renders nothing when signed out (null)", () => {
        currentUser = null;
        const { container } = render(<BanlistAdminPanel />);
        expect(container.firstChild).toBeNull();
    });

    it("shows per-format banned/restricted counts for an admin", () => {
        const { getByText } = render(<BanlistAdminPanel />);
        expect(getByText("Premodern")).toBeTruthy();
        expect(getByText("Old School")).toBeTruthy();
        expect(getByText("Modern")).toBeTruthy();
        expect(getByText("6 banned, 0 restricted")).toBeTruthy();
        expect(getByText("1 banned, 1 restricted")).toBeTruthy();
        expect(getByText("3 banned, 0 restricted")).toBeTruthy();
        expect(getByText("Pioneer")).toBeTruthy();
        expect(getByText("4 banned, 0 restricted")).toBeTruthy();
        expect(getByText("Standard")).toBeTruthy();
        expect(getByText("5 banned, 0 restricted")).toBeTruthy();
        expect(getByText("Legacy")).toBeTruthy();
        expect(getByText("Vintage")).toBeTruthy();
        expect(getByText("1 banned, 2 restricted")).toBeTruthy();
        expect(getByText("Pauper")).toBeTruthy();
        expect(getByText("7 banned, 0 restricted")).toBeTruthy();
    });

    it("shows a never-synced state and a last-synced timestamp per format", () => {
        const { getByText, getAllByText } = render(<BanlistAdminPanel />);
        // Every Format but Old School has never been synced in this fixture.
        expect(getAllByText("Never synced (showing seed data)")).toHaveLength(
            7
        );
        expect(
            getByText(`Last synced ${new Date(1700000000000).toLocaleString()}`)
        ).toBeTruthy();
    });

    it("disables the Sync button for the row being synced while pending, and leaves the other row untouched", async () => {
        let resolveSync: (value: {
            added: string[];
            removed: string[];
        }) => void = () => {};
        syncBanlist.mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolveSync = resolve;
                })
        );
        const { getAllByText } = render(<BanlistAdminPanel />);
        const buttons = getAllByText("Sync from Scryfall").map(
            (el) => el.closest("button") as HTMLButtonElement
        );
        expect(buttons).toHaveLength(8);
        fireEvent.click(buttons[0]);

        await waitFor(() =>
            expect(getAllByText("Syncing…").length).toBeGreaterThan(0)
        );
        const pendingButton = getAllByText("Syncing…")[0].closest(
            "button"
        ) as HTMLButtonElement;
        expect(pendingButton.disabled).toBe(true);
        // Every other row's Sync button is untouched.
        expect(getAllByText("Sync from Scryfall")).toHaveLength(7);
        expect(buttons.slice(1).map((b) => b.disabled)).toEqual([
            false,
            false,
            false,
            false,
            false,
            false,
            false,
        ]);

        resolveSync({ added: ["New Ban"], removed: [] });
        await waitFor(() =>
            expect(getAllByText("Sync from Scryfall")).toHaveLength(8)
        );
    });

    it("shows the added/removed summary after a resolved sync", async () => {
        syncBanlist.mockResolvedValue({
            added: ["Card A", "Card B"],
            removed: ["Card C"],
        });
        const { getAllByText, findByText } = render(<BanlistAdminPanel />);
        const button = getAllByText("Sync from Scryfall")[0].closest(
            "button"
        ) as HTMLButtonElement;
        fireEvent.click(button);

        expect(await findByText("Added 2, removed 1.")).toBeTruthy();
        expect(syncBanlist).toHaveBeenCalledWith({ format: "premodern" });
    });

    it("surfaces a sync error without crashing", async () => {
        syncBanlist.mockRejectedValue(new Error("Forbidden: admin only"));
        const { getAllByText, findByText } = render(<BanlistAdminPanel />);
        const button = getAllByText("Sync from Scryfall")[0].closest(
            "button"
        ) as HTMLButtonElement;
        fireEvent.click(button);

        expect(await findByText("Forbidden: admin only")).toBeTruthy();
    });

    it("opens a dialog with the format's banned + restricted card piles when View cards is clicked", async () => {
        const { getAllByText } = render(<BanlistAdminPanel />);
        const viewButtons = getAllByText("View cards").map(
            (el) => el.closest("button") as HTMLButtonElement
        );
        // One per DB-backed format (Premodern, Old School, Modern, Pioneer, Standard, Legacy, Vintage, Pauper).
        expect(viewButtons).toHaveLength(8);

        // Open the Old School pile: 1 banned (Amulet of Quoz), 1 restricted
        // (Time Walk). The dialog renders into a portal, so assert via `screen`.
        fireEvent.click(viewButtons[1]);
        expect(await screen.findByText("Old School banlist")).toBeTruthy();
        expect(screen.getByText("Banned (1)")).toBeTruthy();
        expect(screen.getByText("Restricted (1)")).toBeTruthy();
        // Each card name appears (tile caption) — assert presence, not count.
        expect(screen.getAllByText("Amulet of Quoz").length).toBeGreaterThan(0);
        expect(screen.getAllByText("Time Walk").length).toBeGreaterThan(0);
    });

    it("renders the Scryfall image for a banlist card with no CardDefinition (PRD #1138 image follow-up)", async () => {
        const { getAllByText } = render(<BanlistAdminPanel />);
        // Old School row holds Amulet of Quoz — never built, but synced with a
        // scryfallId, so its tile must show the Scryfall image, not a name
        // placeholder.
        fireEvent.click(getAllByText("View cards")[1].closest("button")!);
        const img = (await screen.findByRole("img", {
            name: "Amulet of Quoz",
        })) as HTMLImageElement;
        expect(img.getAttribute("src")).toContain("amulet-sid");
    });
});
