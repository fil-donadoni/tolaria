import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { useResilientQuery } from "~/hooks/useResilientQuery";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import ProtoScenes from "~/components/ui/focused-choice-prototype/proto-scenes";
import Board from "~/components/board/board";
import DefinitionManifestGate from "~/components/board/definition-manifest-gate";
import CatalogueGate from "~/components/ui/catalogue-gate";
import ManualBoardContainer from "~/components/board/manual-board-container";
import ManualGameOverDialog from "~/components/board/manual-game-over-dialog";
import PregameDialog from "~/components/board/pregame-dialog";
import DebugBoardArea from "~/components/debug/debug-board-area";
import DebugSheet from "~/components/debug/debug-sheet";
import DebugSheetProvider from "~/components/debug/debug-sheet-provider";
import LoadingScreen from "~/components/ui/loading-screen";
import SurfaceReadyMarker from "~/components/ui/surface-ready-marker";
import WaitingForOpponent from "~/components/board/waiting-for-opponent";
import OrientationHint from "~/components/ui/orientation-hint";
import { useCurrentUser } from "~/hooks/useCurrentUser";
import { useDocumentTitle } from "~/hooks/useDocumentTitle";
import { usePageVisible } from "~/hooks/usePageVisible";
import { useViewportMode } from "~/hooks/useViewportMode";
import { canUseDebugSheet } from "~/lib/adminGating";
import { clearSession, getStoredSession, storeSession } from "~/lib/session";

type GameStatus = NonNullable<
    FunctionReturnType<typeof api.gameReads.getGame>
>["status"];

// `/game` is one route with four faces; the title names the one on screen.
// Exhaustive by construction — a new status is a type error here, not a
// silently generic tab.
const GAME_STATUS_TITLE: Record<GameStatus, string> = {
    waiting: "Waiting for Opponent",
    pregame: "Pregame",
    playing: "Game",
    finished: "Game Over",
};

export default function GameRoute() {
    const navigate = useNavigate();
    // The GRE board's own layout hint (issue #2594): a portrait phone gets a
    // fully-designed layout already (the bottom bar + sheet), so this is
    // discoverability for the wide landscape stack-right-panel layout
    // (#2639), never a broken-state warning.
    const viewportMode = useViewportMode();
    const [session, setSession] = useState(() => getStoredSession());

    // Who may open the debug sheet (issue #3403): a tester in any build, and
    // whoever is signed in to a dev build. The predicate is cosmetic — every
    // action inside the sheet is gated on its own server-side mutation — but
    // it is what keeps a regular player's board free of the toggle.
    const currentUser = useCurrentUser();
    const showDebugSheet = import.meta.env.DEV || canUseDebugSheet(currentUser);

    const pageVisible = usePageVisible();
    // Resilient (issue #3266 review): this read decides WHICH of the route's
    // four faces renders, and it sits ABOVE `<Board>` — a re-thrown timeout
    // here tears down the whole route, board included, past the same missing
    // error boundary the fix inside the board exists to stop reaching.
    const game = useResilientQuery(
        api.gameReads.getGame,
        pageVisible && session.gameId ? { gameId: session.gameId } : "skip"
    ).data;
    const leaveGame = useMutation(api.gameTable.leaveGame);

    useEffect(() => {
        if (!session.gameId || !session.playerId) {
            void navigate({ to: "/", replace: true });
        }
    }, [session, navigate]);

    // The board is one route with four faces; the title names the one on
    // screen. Above the early returns, as the hook must run every render.
    useDocumentTitle(game ? GAME_STATUS_TITLE[game.status] : "Game");

    const handleLeave = () => {
        // Delete the abandoned waiting room server-side so the user is free to
        // create another game (#155). Only reachable from the "waiting" screen.
        if (session.gameId) void leaveGame({ gameId: session.gameId });
        clearSession();
        setSession({ gameId: null, playerId: null });
        // A withdrawn Limited Event challenge returns to that event's lobby —
        // the general lobby would strand the player away from their pool and
        // the other seats. Non-event games fall through to the effect above,
        // which sends them to "/".
        if (game?.limitedEventId)
            void navigate({
                to: "/limited/$eventId",
                params: { eventId: game.limitedEventId },
                replace: true,
            });
    };

    // The ONE authority for "the current game" (issue #9518): whatever moves
    // the route onto another game persists it too, so every reader of
    // `getStoredSession()` — the in-app bug report, a reload, the debug quizzes
    // — names the game on screen. Callers (the Bo3 sideboarding hand-off, the
    // manual "Next game" button) only ask for the switch; a caller left to
    // persist on its own is how sideboarding stranded the session on Game 1.
    const handleSwitchGame = (gameId: Id<"games">, playerId: string) => {
        storeSession(gameId, playerId);
        setSession({ gameId, playerId });
    };

    if (!session.gameId || !session.playerId) return null;
    const { gameId, playerId } = session;

    // Every branch that has its game renders `SurfaceReadyMarker` (issue
    // #3644); only the trailing `LoadingScreen` does not.
    if (game && game.status === "waiting") {
        return (
            <>
                <SurfaceReadyMarker />
                <WaitingForOpponent
                    gameId={gameId}
                    joinCode={game.joinCode}
                    onLeave={handleLeave}
                />
            </>
        );
    }

    if (game && game.status === "pregame" && game.matchId) {
        // G1 opening roll + play/draw gate (CR 103.1). No gameStates row
        // exists yet; the board mounts only once the choice is made and the game
        // flips to "playing" (reactive re-query).
        return (
            <div className="flex h-dvh flex-col items-center justify-center text-white">
                <SurfaceReadyMarker />
                <PregameDialog matchId={game.matchId} viewerId={playerId} />
            </div>
        );
    }

    if (game && (game.status === "playing" || game.status === "finished")) {
        // ADR 0080 — the ONLY consumer of games.mode: route the manual game
        // to its own board rather than the GRE board.
        if (game.mode === "manual") {
            // A Tabletop game holds no Card Definitions (ADR 0080) and so has
            // no Definition Manifest, yet its card images and previews resolve
            // a printing's name through the registry: it gets the WHOLE
            // catalogue (issue #5615), as before this route went per-game.
            //
            // A conceded Tabletop game has had its `manualStates` rows deleted
            // by `manualConcedeMatch`, so the container would subscribe to a
            // null state and sit on "Loading..." forever. The result screen
            // replaces the board outright.
            if (game.status === "finished") {
                return (
                    <CatalogueGate mode="whole">
                        <div className="flex h-dvh flex-col">
                            <SurfaceReadyMarker />
                            <ManualGameOverDialog
                                players={game.players}
                                winnerId={game.winner}
                                matchId={game.matchId}
                                viewerId={playerId}
                                onSwitchGame={handleSwitchGame}
                            />
                        </div>
                    </CatalogueGate>
                );
            }
            return (
                <CatalogueGate mode="whole">
                    <div className="flex h-dvh flex-col">
                        <SurfaceReadyMarker />
                        <ManualBoardContainer
                            key={gameId}
                            gameId={gameId}
                            playerId={playerId}
                            solo={game.solo === true}
                        />
                    </div>
                </CatalogueGate>
            );
        }

        return (
            // The game downloads only its own cards (issues #5615, #5616): the
            // route's catalogue gate brought the shard dictionary; this one
            // installs the shards of the game's Definition Manifest before
            // anything below
            // reads a definition — the board, the driver, the debug sheet.
            <DefinitionManifestGate
                key={gameId}
                gameId={gameId}
                playerId={playerId}
                seatIds={game.players.map((p) => p.id)}
            >
                {/* The provider owns the sheet's open flag (issue #3493) and sits
                ABOVE the column because the board area and the sheet are
                siblings: the sheet is `position: fixed`, so the only way it can
                stop covering the board at desktop widths is for the board area
                to give up the width. `enabled` keeps a non-tester's board free
                of a push for a sheet they cannot open — the flag is persisted
                per device, so a tester session on this browser would otherwise
                reach across to them. */}
                <DebugSheetProvider enabled={showDebugSheet}>
                    <div className="flex h-dvh flex-col">
                        <SurfaceReadyMarker />
                        {viewportMode === "portrait" && (
                            <OrientationHint
                                surfaceId="game-board"
                                message="Rotate for the wide landscape board layout."
                            />
                        )}
                        <DebugBoardArea>
                            <Board
                                // Key by gameId: switching games (Restart Solo /
                                // rematch / Switch Game) reuses this route, so
                                // without a key the board subtree keeps every
                                // per-game client ref from the prior game (driver
                                // dedupe guards, auto-pass seq, zone anchors).
                                // Remount on game change for a clean slate (fixes
                                // the bot freezing on the new game's mulligan after
                                // a restart).
                                key={gameId}
                                gameId={gameId}
                                playerId={playerId}
                                solo={game.solo === true}
                                vsAi={game.vsAi === true}
                                // Both debug view modes lost their only toggles
                                // with the seven buttons issue #3403 removed; the
                                // board's props stay (they are read through
                                // `GameContext` all over the board subtree) and are
                                // simply always off.
                                showAllCards={false}
                                debugAllActions={false}
                                onSwitchGame={handleSwitchGame}
                            />
                        </DebugBoardArea>
                        {/* PROTOTYPE (issue #15260): a fixed screen over this board. */}
                        {import.meta.env.DEV && <ProtoScenes />}
                        {/* The tester debug surface: one left sheet behind a slim
                        edge toggle (issue #3403). */}
                        {showDebugSheet && (
                            <DebugSheet
                                gameId={gameId}
                                playerId={playerId}
                                vsAi={game.vsAi === true}
                            />
                        )}
                    </div>
                </DebugSheetProvider>
            </DefinitionManifestGate>
        );
    }

    return <LoadingScreen />;
}
