// surface-form: dialog
import { useContext, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { PublicMatch } from "@convex/matches";
import { GameContext } from "~/hooks/useGameContext";
import GameDialog from "~/components/ui/game-dialog";
import { Button } from "~/components/ui/button";
import { Banner } from "~/components/ui/banner";
import { extractMutationErrorMessage } from "~/lib/mutation-error";
import { requestBugReport } from "~/lib/bug-report-requests";
import ClearYieldsButton from "./clear-yields-button";
import ManageYieldsButton from "./manage-yields-button";
import DecklistView from "./decklist-view";
import BattlefieldGroupingOptions from "./battlefield-grouping-options";
import OneClickAbilityOption from "./one-click-ability-option";
import { useLeaveToLobby } from "~/hooks/useLeaveToLobby";

type Step = "menu" | "decklist" | "confirm-concede" | "confirm-forfeit";

type PauseMenuDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    gameId: Id<"games">;
    playerId: string;
    /** Owning Match (ADR 0029). Drives the Concede-vs-Forfeit split (#396): the
     *  in-game Concede loses only the current Game, while Forfeit Match ends the
     *  whole Match. In a Bo1 the two coincide, so the menu only offers Forfeit.
     *  Null while the Match meta is still loading or for a legacy match-less
     *  game — then only the single-game Concede is shown. */
    match: PublicMatch | null;
};

export default function PauseMenuDialog({
    open,
    onOpenChange,
    gameId,
    playerId,
    match,
}: PauseMenuDialogProps) {
    const [step, setStep] = useState<Step>("menu");
    const [isBusy, setIsBusy] = useState(false);
    // Issue #10239 — why the last Concede/Forfeit was refused (a race with a
    // finishing Game, Convex's 10 s mutation limit), shown on the menu root
    // the failure returns to.
    const [error, setError] = useState<string | null>(null);
    const concede = useMutation(api.game.concede);
    const forfeitMatch = useMutation(api.game.forfeitMatch);
    const leaveToLobby = useLeaveToLobby();
    const manualConcede = useMutation(api.gameManual.manualConcedeMatch);

    // Issue #2353 — the Manual Board mounts this same dialog. The mode rides
    // the board context's explicit discriminator (issue #2346), never a probe
    // for a missing GRE state: `makeManualGameContext` is the only value that
    // sets it, so the GRE board reads `undefined`. Structural read, same as
    // `PreviewGameCtx` — `GameContext`'s declared type has no such field.
    const gameCtx = useContext(GameContext) as {
        isManualGame?: boolean;
        gameOver?: unknown;
    } | null;
    const isManualGame = gameCtx?.isManualGame === true;
    // The outcome is settled: the Game Over dialog is the only terminal
    // surface, so neither Concede is offered and a half-confirmed one falls
    // back to the menu root.
    const isGameOver = gameCtx?.gameOver != null;
    const shownStep: Step =
        isGameOver && step.startsWith("confirm-") ? "menu" : step;

    // A Bo3 keeps Concede (loses one Game) distinct from Forfeit (ends the
    // Match). A Bo1 — or a match-less legacy game — collapses to Concede only,
    // since losing the single Game already ends everything. A Manual Game has
    // ONE terminator (ADR 0080), so it never splits either.
    const isBo3 = !isManualGame && match?.bestOf === 3;

    // Issue #2241 — the viewer's OWN seat only (Solo: the seat they control, as
    // `playerId` follows it). The projection strips the opponent's deck, and
    // there is deliberately no fallback to another seat. Null for a legacy
    // match-less Game or while the Match meta loads.
    const ownDeck = match?.players.find((p) => p.id === playerId)?.deck ?? null;

    const handleOpenChange = (nextOpen: boolean) => {
        if (!nextOpen) {
            setStep("menu");
            setError(null);
        }
        onOpenChange(nextOpen);
    };

    const handleConcede = async () => {
        if (isBusy) return;
        setIsBusy(true);
        setError(null);
        try {
            // A Manual Game has no `gameStates` row, so `api.game.concede`
            // throws "Game not found" there. `manualConcedeMatch` is the
            // finalizing concede the lobby banner already calls: opponent
            // recorded as winner, Match finalized, manual state deleted. No
            // navigation here — the game route swaps a finished manual game
            // for `ManualGameOverDialog`, whose "Back to Lobby" owns the
            // session teardown. The server asserts the caller owns the seat.
            if (isManualGame) await manualConcede({ gameId, playerId });
            else await concede({ gameId, playerId });
            handleOpenChange(false);
        } catch (err) {
            // The server refused (e.g. a race with a finishing Game) or timed
            // out: recover the dialog instead of an unhandled rejection, and
            // say why.
            setError(extractMutationErrorMessage(err));
            setStep("menu");
        } finally {
            setIsBusy(false);
        }
    };

    const handleForfeit = async () => {
        if (isBusy || !match) return;
        setIsBusy(true);
        setError(null);
        try {
            await forfeitMatch({ matchId: match.matchId, playerId });
            // Forfeiting ends the Match; drop the session and return to lobby so
            // no orphaned active Match is left behind (#396). An event Match
            // returns to its OWN event lobby (`lobbyRouteForMatch`), in-app.
            handleOpenChange(false);
            leaveToLobby(match);
        } catch (err) {
            setError(extractMutationErrorMessage(err));
            setStep("menu");
        } finally {
            setIsBusy(false);
        }
    };

    if (shownStep === "decklist" && ownDeck) {
        return (
            <GameDialog
                open={open}
                onOpenChange={handleOpenChange}
                title="Decklist"
                subtitle={ownDeck.name}
                size="fixed-wide"
                showCloseButton
                dismissable
            >
                <DecklistView
                    maindeck={ownDeck.maindeck}
                    sideboard={ownDeck.sideboard}
                />
                <Button
                    size="large"
                    variant="secondary"
                    className="w-full mt-3"
                    onClick={() => setStep("menu")}
                >
                    Back
                </Button>
            </GameDialog>
        );
    }

    if (shownStep === "confirm-concede") {
        return (
            <GameDialog
                open={open}
                onOpenChange={handleOpenChange}
                title={isManualGame ? "Concede" : "Concede Game"}
                subtitle={
                    isManualGame
                        ? "Do you really want to concede? Your opponent wins the match."
                        : "Do you really want to concede this game?"
                }
                dismissable
            >
                <div className="flex gap-3 mt-2">
                    <Button
                        size="large"
                        variant="secondary"
                        className="flex-1"
                        onClick={() => setStep("menu")}
                    >
                        No
                    </Button>
                    <Button
                        size="large"
                        variant="destructive"
                        className="flex-1"
                        onClick={handleConcede}
                        disabled={isBusy}
                    >
                        Yes
                    </Button>
                </div>
            </GameDialog>
        );
    }

    if (shownStep === "confirm-forfeit") {
        return (
            <GameDialog
                open={open}
                onOpenChange={handleOpenChange}
                title="Forfeit Match"
                subtitle="Do you really want to forfeit the entire match?"
                dismissable
            >
                <div className="flex gap-3 mt-2">
                    <Button
                        size="large"
                        variant="secondary"
                        className="flex-1"
                        onClick={() => setStep("menu")}
                    >
                        No
                    </Button>
                    <Button
                        size="large"
                        variant="destructive"
                        className="flex-1"
                        onClick={handleForfeit}
                        disabled={isBusy}
                    >
                        Yes
                    </Button>
                </div>
            </GameDialog>
        );
    }

    return (
        <GameDialog
            open={open}
            onOpenChange={handleOpenChange}
            title="Game Menu"
            showCloseButton
            dismissable
        >
            <div className="flex flex-col gap-3 mt-2">
                {error && (
                    <Banner tone="danger" role="alert">
                        {error}
                    </Banner>
                )}
                {/* Issue #3556 §5 — the **Yield** reset's second home, so it
                    stays reachable when the **Stack** panel is collapsed.
                    Renders nothing while the viewing seat holds no yields. */}
                <ClearYieldsButton variant="menu" />
                <ManageYieldsButton variant="menu" />
                {ownDeck && (
                    <Button
                        size="large"
                        variant="secondary"
                        className="w-full"
                        onClick={() => setStep("decklist")}
                    >
                        Decklist
                    </Button>
                )}
                {/* Issue #7429 — the board's Stacked / Separate layout,
                    also under Settings → Board. */}
                <BattlefieldGroupingOptions />
                {/* A Manual Game has verbs, never an activation to fire. */}
                {!isManualGame && <OneClickAbilityOption />}
                {/* Issue #3419 — the bug report's in-game home on the portrait
                    bar, whose four tabs are already at their touch-target
                    budget. The menu closes first: the dialog belongs to the
                    router-root host, not to this menu. */}
                <Button
                    size="large"
                    variant="secondary"
                    className="w-full"
                    onClick={() => {
                        handleOpenChange(false);
                        requestBugReport();
                    }}
                >
                    Report a bug
                </Button>
                {!isGameOver && (
                    <Button
                        size="large"
                        variant="destructive"
                        className="w-full"
                        onClick={() => setStep("confirm-concede")}
                    >
                        {isBo3 ? "Concede Game" : "Concede"}
                    </Button>
                )}
                {!isGameOver && isBo3 && match && (
                    <Button
                        size="large"
                        variant="destructive"
                        className="w-full"
                        onClick={() => setStep("confirm-forfeit")}
                    >
                        Concede Match
                    </Button>
                )}
            </div>
        </GameDialog>
    );
}
