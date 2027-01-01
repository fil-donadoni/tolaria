// The Constructed setup flow (PRD #5334, ADR 0153, issue #5340): loads the
// player's decks and the presets, holds the remembered setup, and turns Start
// into the one create/join mutation `startRequest` names. Every rule lives in
// `~/lib/matchSetup`; this component only wires it to Convex and storage.
import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { useCurrentUser } from "~/hooks/useCurrentUser";
import { useStartMatch } from "~/hooks/useStartMatch";
import { useStartMatchPrefetch } from "~/hooks/useStartMatchPrefetch";
import { useHydratedDecks } from "~/hooks/useHydratedDecks";
import { usePresetLobbyDecks } from "~/hooks/usePresetLobbyDecks";
import { useUserDecks } from "~/hooks/useUserDecks";
import { useArchivedLobbyDecks } from "~/hooks/useArchivedLobbyDecks";
import { selectPreset, type LobbyDeck } from "~/lib/deckTypes";
import {
    applyChange,
    archivedDecksOffered,
    loadSetup,
    reconcileSetup,
    saveSetup,
    setupForDeck,
    startRequest,
    type MatchSetup,
} from "~/lib/matchSetup";
import LoadingState from "~/components/ui/loading-state";
import ActiveGameNotice from "~/components/lobby/active-game-notice";
import MatchSetupPanes from "./match-setup-panes";

export default function MatchSetupFlow({
    entryStep,
    entryDeckId,
}: {
    entryStep?: "myDeck";
    entryDeckId?: string;
}) {
    const user = useCurrentUser();
    const userDecks = useUserDecks();
    const presetDecks = useQuery(api.decks.list, {});
    const openGames = useQuery(api.gameReads.listOpenGames);
    // The server admits one active Match per user (`findActiveMatchForUser`)
    // and rejects every create/join while one stands, so the flow surfaces it
    // where Start is pressed — Resume or Concede it here — and blocks Start,
    // exactly as the lobby does (issue #7703).
    const activeGame = useQuery(api.gameReads.myActiveGame);
    const [stored, setStored] = useState<MatchSetup>(loadSetup);
    const [entryApplied, setEntryApplied] = useState(false);
    const { start, busy, error } = useStartMatch();
    useStartMatchPrefetch();
    // Other players' decks: an admin's, and only where `createSoloGame` seats
    // them (issue #8411). A non-admin never subscribes; the server refuses
    // both the list and the seat regardless.
    const archived = useArchivedLobbyDecks(
        user?.isAdmin === true && archivedDecksOffered(stored)
    );

    const presets = usePresetLobbyDecks(presetDecks);
    const listed = useMemo<LobbyDeck[]>(
        () => [...(userDecks ?? []), ...presets, ...archived.decks],
        [userDecks, presets, archived.decks]
    );
    // The list rows carry no cards: the decks the setup names are read by slug
    // (issue #15505), and Start waits for them (`startRequest`).
    const decks = useHydratedDecks(
        listed,
        entryDeckId && !entryApplied ? entryDeckId : stored.myDeckId,
        stored.opponentDeckId
    );

    if (
        !user ||
        userDecks === undefined ||
        presetDecks === undefined ||
        openGames === undefined
    ) {
        return <LoadingState label="Loading the setup" />;
    }

    // A deck page's Play (issue #12080): the entry deck is applied to the
    // remembered setup until the first answer, which carries it into `stored`.
    const entryDeck =
        entryDeckId && !entryApplied ? selectPreset(decks, entryDeckId) : null;
    // Reconcile first: a join whose table has since closed loses its format,
    // and the deck must be applied against what is still true.
    const reconciled = reconcileSetup(stored, decks, openGames);
    const setup = entryDeck
        ? setupForDeck(reconciled, entryDeck, decks)
        : reconciled;
    const request = startRequest(setup, decks, user.nickname);

    // `imported` is a deck the strict import just saved: it is admitted here
    // before the reactive deck list delivers its row (a stored id that is
    // briefly unknown is dropped only from the view, never from `stored`).
    const update = (patch: Partial<MatchSetup>, imported?: LobbyDeck) => {
        const next = applyChange(
            setup,
            patch,
            imported ? [...decks, imported] : decks
        );
        setStored(next);
        setEntryApplied(true);
        saveSetup(next);
    };

    return (
        <>
            {activeGame && (
                <ActiveGameNotice activeGame={activeGame} userId={user._id} />
            )}
            <MatchSetupPanes
                setup={setup}
                initialStep={entryStep}
                decks={decks}
                tables={openGames}
                onChange={update}
                onLoadMoreArchived={archived.loadMore}
                canStart={request !== null && !activeGame}
                busy={busy}
                error={error}
                onStart={() => {
                    // The entry-applied setup reaches storage here when no
                    // answer did, so Last Match shows what was just played.
                    saveSetup(setup);
                    void start(setup, request, user._id);
                }}
            />
        </>
    );
}
