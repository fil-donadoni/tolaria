import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { FORMAT_RULES } from "@convex/formats";
import { useCurrentUser } from "~/hooks/useCurrentUser";
import { useUserDecks } from "~/hooks/useUserDecks";
import {
    deckPayload,
    filterDecksAdmittedBy,
    selectPreset,
    toPresetLobbyDeck,
    type LobbyDeck,
} from "~/lib/deckTypes";
import { storeSession } from "~/lib/session";
import { Panel, PanelHeader, PanelBody } from "~/components/ui/panel";
import { Banner } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
import LoadingScreen from "~/components/ui/loading-screen";
import ErrorState from "~/components/ui/error-state";
import AmbientPageGround from "~/components/ui/ambient-page-ground";
import DeckList from "~/components/lobby/deck-list";
import JoinAntechamberShell from "./join-antechamber-shell";
import SurfaceReadyMarker from "~/components/ui/surface-ready-marker";
import { extractMutationErrorMessage } from "~/lib/mutation-error";

type JoinGameProps = {
    gameId: Id<"games">;
};

/** Invite antechamber (`/join/<gameId>`). Reached from a shared invite link
 *  instead of the lobby: it names the host, states the game's format, and lets
 *  the visitor pick a deck — from their own decks OR the presets, each shown in
 *  the lobby's deck panels and pre-filtered to that format (ADR 0036) — before
 *  being credited into the match. The host's decklist is never fetched here
 *  (`getJoinInfo` returns only join metadata, no cards). */
export default function JoinGame({ gameId }: JoinGameProps) {
    const navigate = useNavigate();
    const user = useCurrentUser();
    const info = useQuery(api.gameReads.getJoinInfo, { gameId });
    const presetDecks = useQuery(api.decks.list, {});
    const userDecks = useUserDecks();
    const joinGame = useMutation(api.game.joinGame);

    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const format = info?.matchFormat;

    // The visitor's own decks and the presets, each pre-filtered to the Decks
    // the game's Match Format admits (ADR 0153) and kept in their own list (the
    // two lobby deck panels).
    const eligibleUserDecks = useMemo<LobbyDeck[]>(
        () => (format ? filterDecksAdmittedBy(userDecks ?? [], format) : []),
        [userDecks, format]
    );
    const eligiblePresetDecks = useMemo<LobbyDeck[]>(
        () =>
            format
                ? filterDecksAdmittedBy(
                      (presetDecks ?? []).map((d) => toPresetLobbyDeck(d)),
                      format
                  )
                : [],
        [presetDecks, format]
    );

    const selectedDeck = useMemo(
        () =>
            selectPreset(
                [...eligibleUserDecks, ...eligiblePresetDecks],
                selectedId
            ),
        [eligibleUserDecks, eligiblePresetDecks, selectedId]
    );

    const backToLobby = () => void navigate({ to: "/" });

    // Select only legal decks (the row click); the DeckList "Select" button is
    // already disabled for illegal decks.
    const selectIfLegal = (decks: LobbyDeck[]) => (id: string) => {
        const d = decks.find((x) => x.presetId === id);
        if (d?.isLegal) setSelectedId(id);
    };

    const handleNewDeck = () =>
        void navigate({
            to: "/decks/create",
            search: format ? { format } : {},
        });

    const handleJoin = async () => {
        if (isBusy || !user || !selectedDeck || !selectedDeck.isLegal) return;
        setIsBusy(true);
        setError(null);
        try {
            await joinGame({ gameId, deck: deckPayload(selectedDeck) });
            storeSession(gameId, user._id);
            void navigate({ to: "/game" });
        } catch (err) {
            setError(extractMutationErrorMessage(err));
            setIsBusy(false);
        }
    };

    if (info === undefined) return <LoadingScreen message="Loading game…" />;

    // Not joinable: unknown id, already started/full, or the caller's own game
    // — an ERROR (the subject this route names is gone or unreachable), not a
    // loading state a re-fetch would ever resolve on its own (issue #2592).
    if (info === null || !info.joinable) {
        const reason =
            info === null
                ? "This game no longer exists."
                : info.isHost
                  ? "This is your own game — open it from the lobby."
                  : info.status !== "waiting"
                    ? "This game has already started."
                    : "This game is full.";
        return (
            <JoinAntechamberShell>
                <Panel className="relative z-10 w-full max-w-sm">
                    <PanelHeader title="Can’t join game" />
                    <PanelBody className="items-center text-center">
                        <ErrorState
                            className="w-full"
                            message={reason}
                            action={
                                <Button
                                    size="large"
                                    variant="secondary"
                                    onClick={backToLobby}
                                >
                                    Back to lobby
                                </Button>
                            }
                        />
                    </PanelBody>
                </Panel>
            </JoinAntechamberShell>
        );
    }

    const formatLabel = format ? FORMAT_RULES[format].label : "";
    const gamesFormatLabel = info.gamesFormat === "bo3" ? "Bo3" : "Bo1";

    return (
        // The shell's remainder as a FLOOR, and NO `overflow-hidden` (issue
        // #2274): this deck-picker column outgrows the remainder easily, and
        // hiding the overflow of a shrinkable flex child of `<main>` clamps the
        // box to the remainder and CLIPS the excess with no scrollbar anywhere
        // — measured on the lobby, which shares this exact shape. The ambient
        // ground clips itself (`ambient-page-ground.tsx`).
        <div className="relative min-h-full bg-surface-base text-text">
            {/* Settled once both deck lists answered (issue #4670): an empty
                picker over a query in flight is not the joinable screen. */}
            {presetDecks !== undefined && userDecks !== undefined && (
                <SurfaceReadyMarker />
            )}
            <AmbientPageGround ring />
            <div className="relative z-10 mx-auto flex max-w-4xl flex-col gap-6 px-6 py-8">
                <Panel>
                    <PanelHeader
                        title="Join game"
                        subtitle={
                            <>
                                <span className="text-text">
                                    {info.hostName}
                                </span>{" "}
                                invited you · {formatLabel} Match ·{" "}
                                {gamesFormatLabel}
                            </>
                        }
                    />
                    <PanelBody className="items-center text-center">
                        <p className="text-sm text-text-muted">
                            Pick a deck to join. Only decks a {formatLabel}{" "}
                            Match admits are shown.
                        </p>
                    </PanelBody>
                </Panel>

                {error && <Banner tone="danger">{error}</Banner>}

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <Panel className="flex max-h-[28rem] flex-col">
                        <PanelHeader title="Your Decks" />
                        <PanelBody className="min-h-0 flex-1">
                            <div className="flex justify-end">
                                <Button
                                    variant="primary"
                                    onClick={handleNewDeck}
                                >
                                    + New Deck
                                </Button>
                            </div>
                            <div className="min-h-0 flex-1 overflow-auto">
                                <DeckList
                                    decks={eligibleUserDecks}
                                    selectedPresetId={selectedId}
                                    onFocus={selectIfLegal(eligibleUserDecks)}
                                    onSelect={setSelectedId}
                                    emptyLabel={`You have no deck a ${formatLabel} Match admits. Create one to join.`}
                                />
                            </div>
                        </PanelBody>
                    </Panel>

                    <Panel className="flex max-h-[28rem] flex-col">
                        <PanelHeader title="Preset Decks" />
                        <PanelBody className="min-h-0 flex-1">
                            <div className="min-h-0 flex-1 overflow-auto">
                                <DeckList
                                    decks={eligiblePresetDecks}
                                    selectedPresetId={selectedId}
                                    onFocus={selectIfLegal(eligiblePresetDecks)}
                                    onSelect={setSelectedId}
                                    emptyLabel={`No preset deck is admitted to a ${formatLabel} Match.`}
                                />
                            </div>
                        </PanelBody>
                    </Panel>
                </div>

                <div className="flex justify-end gap-2">
                    <Button
                        size="large"
                        variant="secondary"
                        onClick={backToLobby}
                    >
                        Cancel
                    </Button>
                    <Button
                        size="large"
                        onClick={handleJoin}
                        disabled={
                            isBusy || !selectedDeck || !selectedDeck.isLegal
                        }
                    >
                        {isBusy ? "Joining…" : "Join game"}
                    </Button>
                </div>
            </div>
        </div>
    );
}
