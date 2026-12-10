// The app shell's card search: ONE open state shared by the `Mod` + K hotkey,
// the header icon and the bottom-nav item, and the single overlay they open
// (issue #12184). Mounted once in `AppShell`, so the game-route exclusion is
// expressed in one place.
import {
    lazy,
    Suspense,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { acceptsModShortcut } from "~/lib/keyboard-shortcuts";
import { focusCardSearchField } from "~/lib/cardSearchField";
import { isCardSearchRoute } from "~/lib/cardSearchRoute";
import { CardSearchContext } from "./card-search-context";

// Fetched on first open, never bundled into the shell: the overlay reaches the
// deck builder's search hook and with it the full catalogue (`check:bundle`).
const CardSearchOverlay = lazy(
    () => import("~/components/cards/card-search-overlay")
);

export default function CardSearchProvider({
    children,
}: {
    children: ReactNode;
}) {
    const pathname = useRouterState({
        select: (state) => state.location.pathname,
    });
    const navigate = useNavigate();
    const enabled = isCardSearchRoute(pathname);
    const [open, setOpen] = useState(false);
    const [everOpened, setEverOpened] = useState(false);
    if (open && !everOpened) setEverOpened(true);

    // Leaving for the game closes it: the overlay is not a game surface.
    const visible = open && enabled;

    const request = useCallback(() => {
        if (!enabled) return;
        // A page with its own card search field gets focus there, never a
        // second search box on top of it.
        if (focusCardSearchField()) return;
        setOpen(true);
    }, [enabled]);

    useEffect(() => {
        if (!enabled) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key?.toLowerCase() !== "k") return;
            // The overlay's own toggle is the one dialog this binding may
            // act through: pressing it again closes.
            if (!acceptsModShortcut(event, { whileDialogOpen: visible }))
                return;
            event.preventDefault();
            if (visible) setOpen(false);
            else request();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [enabled, visible, request]);

    const search = useCallback(
        async (query: string) => {
            setOpen(false);
            const { cardSearchTarget } = await import("~/lib/cardSearchTarget");
            // The builder's route types only `?format=`; the filter keys ride
            // the same search object the builder itself writes.
            void navigate({
                to: "/decks/create",
                search: cardSearchTarget(query) as never,
            });
        },
        [navigate]
    );

    const controls = useMemo(() => ({ request }), [request]);

    return (
        <CardSearchContext.Provider value={controls}>
            {children}
            {enabled && everOpened && (
                <Suspense fallback={null}>
                    <CardSearchOverlay
                        open={visible}
                        onOpenChange={setOpen}
                        onSearch={search}
                    />
                </Suspense>
            )}
        </CardSearchContext.Provider>
    );
}
