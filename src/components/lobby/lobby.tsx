// The lobby home (PRD #5334 stories 1–14 and 58, issue #5344): Last Match,
// Play (Constructed · Limited), Your Tables and Decks, in that order. Every
// choice of a match lives in the setup flow (`/play/constructed`); the home
// only replays the remembered setup, opens the flow, and browses.
import { useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { useCurrentUser } from "~/hooks/useCurrentUser";
import { usePageVisible } from "~/hooks/usePageVisible";
import { useHydratedDecks } from "~/hooks/useHydratedDecks";
import { usePresetLobbyDecks } from "~/hooks/usePresetLobbyDecks";
import { useStartMatch } from "~/hooks/useStartMatch";
import { useUserDecks } from "~/hooks/useUserDecks";
import { useMyCurrentLimitedEvents } from "~/hooks/useLimitedEvent";
import type { LobbyDeck } from "~/lib/deckTypes";
import { lastMatchView, yourTables, type TableRow } from "~/lib/lobbyHome";
import { loadSetup, reconcileSetup, startRequest } from "~/lib/matchSetup";
import { storeSession } from "~/lib/session";
import type { FormatId } from "@convex/formats";
import { LOBBY_BG } from "~/components/ui/ambient-backgrounds";
import { Banner } from "~/components/ui/banner";
import LoadingState from "~/components/ui/loading-state";
import PageContainer from "~/components/ui/page-container";
import SurfaceReadyMarker from "~/components/ui/surface-ready-marker";
import LobbyFooter from "~/components/legal/lobby-footer";
import { cn } from "~/lib/utils";
import ActiveGameNotice from "./active-game-notice";
import HomeArtCard from "./home-art-card";
import HomeDecksSection from "./home-decks-section";
import LastMatchTile from "./last-match-tile";
import YourTablesSection from "./your-tables-section";

/** The two Play tiles' art: local lobby frames, deterministic offline. */
const PLAY_ART = { constructed: LOBBY_BG[4], limited: LOBBY_BG[5] } as const;

const TITLE = "Lobby";
const SUBTITLE = "Replay your last match, start a new one, or pick up a table.";

function Lobby() {
    const navigate = useNavigate();
    const user = useCurrentUser();
    const pageVisible = usePageVisible();
    const userDecks = useUserDecks();
    const presetDecks = useQuery(api.decks.list, pageVisible ? {} : "skip");
    const openGames = useQuery(
        api.gameReads.listOpenGames,
        pageVisible ? {} : "skip"
    );
    // #155: a user holds at most one active game; the notice resumes or
    // abandons it, Your Tables lists it.
    const activeGame = useQuery(
        api.gameReads.myActiveGame,
        pageVisible ? {} : "skip"
    );
    const myLimitedEvents = useMyCurrentLimitedEvents();
    const { start, busy, error } = useStartMatch();

    const presets = usePresetLobbyDecks(presetDecks);
    const listed = useMemo<LobbyDeck[]>(
        () => [...(userDecks ?? []), ...presets],
        [userDecks, presets]
    );
    // Play again sends the remembered decks' cards, which the list rows lack.
    const remembered = useMemo(() => loadSetup(), []);
    const decks = useHydratedDecks(
        listed,
        remembered.myDeckId,
        remembered.opponentDeckId
    );

    if (
        presetDecks === undefined ||
        userDecks === undefined ||
        openGames === undefined ||
        user === undefined ||
        myLimitedEvents === undefined
    ) {
        return (
            <PageContainer title={TITLE} subtitle={SUBTITLE} livingGround>
                <LoadingState label="Loading the lobby" />
            </PageContainer>
        );
    }

    // The flow's own remembered setup, reconciled exactly as the flow does,
    // so "Play again" sends what Start would.
    const setup = reconcileSetup(loadSetup(), decks, openGames);
    const lastMatch = lastMatchView(setup, decks);
    const tables = yourTables(activeGame ?? null, myLimitedEvents);

    const openFlow = () => void navigate({ to: "/play/constructed" });
    // "change setup" lands on "Your deck" (issue #12080).
    const changeSetup = () =>
        void navigate({ to: "/play/constructed", search: { step: "myDeck" } });
    const playAgain = () => {
        if (!user) return;
        void start(setup, startRequest(setup, decks, user.nickname), user._id);
    };
    const openTable = (row: TableRow) => {
        if (row.kind === "event") {
            void navigate({
                to: "/limited/$eventId",
                params: { eventId: row.eventId },
            });
            return;
        }
        if (!user) return;
        storeSession(
            row.gameId,
            row.seat === "p1" ? `${user._id}-p1` : user._id
        );
        void navigate({ to: "/game" });
    };
    const newDeck = (format: FormatId) =>
        void navigate({ to: "/decks/create", search: { format } });

    // Constructed and Limited take the half Last Match leaves; with no Last
    // Match to show, they share the whole row.
    const playTile = cn(
        "h-36 md:row-span-2 md:h-auto",
        !lastMatch && "md:col-span-2"
    );

    return (
        <PageContainer title={TITLE} subtitle={SUBTITLE} livingGround>
            <SurfaceReadyMarker />
            {activeGame && user && (
                <ActiveGameNotice activeGame={activeGame} userId={user._id} />
            )}
            {error && <Banner tone="danger">{error}</Banner>}

            <div className="grid grid-cols-2 gap-3 md:auto-rows-[9rem] md:grid-cols-4">
                {lastMatch && (
                    <LastMatchTile
                        view={lastMatch}
                        onPlayAgain={playAgain}
                        onChangeSetup={changeSetup}
                        busy={busy}
                        blocked={!!activeGame}
                        className="col-span-2 h-[240px] md:row-span-2 md:h-auto"
                    />
                )}
                {/* `contents`: the Play tiles are cells of the same grid
                        as Last Match, the wrapper only names the section. */}
                <div data-home-section="play" className="contents">
                    <HomeArtCard
                        art={{ image: PLAY_ART.constructed }}
                        chip="Play"
                        title="Constructed"
                        line="vs Bot · Solo · Human"
                        titleClass="type-section-title md:type-page-title"
                        className={playTile}
                        onClick={openFlow}
                        seam={{ "data-home-play": "constructed" }}
                    />
                    <HomeArtCard
                        art={{ image: PLAY_ART.limited }}
                        chip="Play"
                        title="Limited"
                        line="Sealed · Draft events"
                        titleClass="type-section-title md:type-page-title"
                        className={playTile}
                        onClick={() => void navigate({ to: "/limited" })}
                        seam={{ "data-home-play": "limited" }}
                    />
                </div>
            </div>

            <YourTablesSection rows={tables} onOpen={openTable} />

            <HomeDecksSection
                decks={decks}
                onOpen={(presetId) =>
                    void navigate({
                        to: "/decks/$slug",
                        params: { slug: presetId },
                    })
                }
                onNew={newDeck}
            />

            <LobbyFooter />
        </PageContainer>
    );
}

export default Lobby;
