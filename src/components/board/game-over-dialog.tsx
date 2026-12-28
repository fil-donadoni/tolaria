// surface-form: dialog
import { lazy, Suspense, useEffect, useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import type { PublicMatch } from "@convex/matches";
import GameDialog from "~/components/ui/game-dialog";
import TitleTreatment from "~/components/ui/title-treatment";
import OrnamentalDivider from "~/components/ui/ornamental-divider";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useLeaveToLobby } from "~/hooks/useLeaveToLobby";
import { leaveLabelForMatch } from "~/lib/matchNavigation";
import type { GameOver, Player } from "~/types/game";
import { lifePoints } from "~/lib/life-series";
import GameOverCounts from "./game-over-counts";
import GameOverLifeChart from "./game-over-life-chart";
import SideboardingDialog from "./sideboarding-dialog";
import VerdictProposalOffer from "./verdict-proposal-offer";

// The review queue rebuilds positions through the verdict lowering — engine
// code the board must not load for a dialog most games never open (issue
// #3986). Its own chunk, fetched on "Review your decisions".
const VerdictProposalQueue = lazy(
    () => import("~/components/debug/verdict-proposal-queue")
);

function SkullIcon() {
    return (
        <svg
            viewBox="0 0 100 100"
            className="w-16 h-16 sm:w-20 sm:h-20 fill-[#cfc5b0] opacity-90"
        >
            <ellipse cx="50" cy="42" rx="30" ry="32" />
            <circle cx="38" cy="38" r="8" fill="#0c0d12" />
            <circle cx="62" cy="38" r="8" fill="#0c0d12" />
            <path d="M44 55 L48 65 L52 65 L56 55" fill="#0c0d12" />
            <rect x="40" y="68" width="5" height="12" rx="1" />
            <rect x="48" y="68" width="5" height="12" rx="1" />
            <rect x="56" y="68" width="5" height="12" rx="1" />
        </svg>
    );
}

type GameOverDialogProps = {
    gameOver: GameOver;
    allPlayers: Player[];
    /** Owning Match (ADR 0029). Drives the interstitial-vs-terminal split: a
     *  decided Match ("finished") is the terminal result ("Back to Lobby"); an
     *  undecided Bo3 ("sideboarding") is an interstitial with the running score
     *  and a "Continue to Sideboarding" that opens the between-Games editor
     *  (PRD #387 / #395). */
    match: PublicMatch | null;
    /** The viewer's seat id — carried into the next Game's session so the
     *  client re-points to the same seat across Games of the Match. */
    viewerId: string;
    /** The finished Game — keys its Verdict Proposals (issue #3986). Absent
     *  where no game backs the dialog (the design-system specimen). */
    gameId?: string;
    /** The game's life series (`convex/gre/gameRecord.ts`), flat, in
     *  `allPlayers` order. Absent for a game that recorded none. */
    lifeSeries?: number[];
    /** The engine's global turn number the game ended on. */
    finalTurn?: number;
    /** The route's single switch authority (issue #9518). Lets a seat that
     *  did not ready last follow the Match to its next Game (issue #12193). */
    onSwitchGame?: (gameId: Id<"games">, playerId: string) => void;
};

export default function GameOverDialog({
    gameOver,
    allPlayers,
    match,
    viewerId,
    gameId,
    lifeSeries,
    finalTurn = 1,
    onSwitchGame,
}: GameOverDialogProps) {
    // The Match has moved on to a newer Game than the one this board shows
    // (issue #12193): only the last-ready seat's `setReady` returns the new id,
    // so every other seat follows the Match's `currentGameId` here.
    const nextGameId =
        match?.status === "playing" &&
        match.currentGameId !== undefined &&
        match.currentGameId !== gameId
            ? match.currentGameId
            : undefined;
    useEffect(() => {
        if (nextGameId) onSwitchGame?.(nextGameId, viewerId);
    }, [nextGameId, onSwitchGame, viewerId]);

    // Once the player clicks Continue on an undecided Bo3, the interstitial hands
    // off to the Sideboarding step (#395), which owns the swap editor, the
    // play/draw choice, and the Ready gate that builds the next Game.
    const [sideboarding, setSideboarding] = useState(false);
    // The post-game review queue replaces the result while it is open; leaving
    // it returns here, with every unanswered proposal recording nothing.
    const [reviewing, setReviewing] = useState(false);

    const winner = allPlayers.find((p) => p.id === gameOver.winnerId);
    const loser = allPlayers.find((p) => p.id === gameOver.loserId);

    const isDraw = gameOver.isDraw === true || gameOver.reason === "draw";
    const loserName = loser?.name ?? "?";
    const winnerName = winner?.name ?? "?";
    const reasonText = isDraw
        ? "The game is a draw"
        : gameOver.reason === "life"
          ? `${loserName} ran out of life`
          : gameOver.reason === "decked"
            ? `${loserName} tried to draw from an empty library`
            : gameOver.reason === "poison"
              ? `${loserName} succumbed to poison`
              : gameOver.reason === "alternate-win"
                ? `${winnerName} won by an alternate win condition`
                : gameOver.timedOut === true
                  ? `${loserName} ran out of time`
                  : `${loserName} conceded`;

    // Terminal Match result: the Match is decided (Bo1 always; Bo3 at first to
    // two). "Back to Lobby" is shown only when the Match is over (PRD #387).
    const matchOver = match?.status === "finished";
    // Interstitial: an undecided Bo3 between Games. The player continues into the
    // Sideboarding step; the screen shows the running score, no "Back to Lobby".
    const interstitial = match?.status === "sideboarding";
    // "Back to Lobby" is ALWAYS available (QA): the game is over, so leaving is
    // legal in every state — a decided Match, a Bo3 between Games, and equally
    // the states this used to miss (Match meta still loading, or a status that
    // is neither `finished` nor `sideboarding`), where the screen offered no
    // action at all and stranded the player. On the Bo3 interstitial it is the
    // secondary action under "Continue to Sideboarding".
    const matchWinner = match?.players.find((p) => p.id === match.winner);
    const scoreLine = match
        ? match.players.map((p) => `${p.name}: ${p.score}`).join("  ·  ")
        : null;

    // The chart reads from the viewer's side; a viewer holding no seat reads
    // it from the first player's.
    const selfSeat = Math.max(
        0,
        allPlayers.findIndex((p) => p.id === viewerId)
    );
    const opponentSeat = selfSeat === 0 ? 1 : 0;
    const self = allPlayers[selfSeat];
    const opponent = allPlayers[opponentSeat];
    const points =
        self && opponent
            ? lifePoints(
                  lifeSeries,
                  { self: selfSeat, opponent: opponentSeat },
                  finalTurn,
                  { self: self.life, opponent: opponent.life }
              )
            : [];
    // A game that ended before its first turn began recorded nothing.
    const recorded =
        points.length > 0 || allPlayers.some((p) => p.gameCounts !== undefined);

    // The big result headline is viewer-relative (TitleTreatment, issue #597):
    // "Victory" when the viewer's seat took the game, "Defeat" otherwise. The
    // subtitle keeps the name line so the winner is still named for both seats.
    const resultTitle = isDraw
        ? "Draw"
        : gameOver.winnerId === viewerId
          ? "Victory"
          : "Defeat";
    const resultSubtitle = isDraw
        ? undefined
        : matchOver
          ? `${matchWinner?.name ?? winner?.name ?? "?"} wins the match!`
          : `${winner?.name ?? "?"} wins!`;

    // A Match played INSIDE a Limited Event (a seat challenge or a "Play vs
    // the Table" playtest) returns to that event's lobby, not the general one
    // — the event page is where the next opponent is picked. In-app
    // navigation, never waiting on the game-end judge (issue #10229).
    const leaveToLobby = useLeaveToLobby();
    const handleLeave = () => leaveToLobby(match);

    // Bo3 interstitial → Sideboarding step. The dialog owns submitSideboard +
    // setReady; the next Game builds once readiness is satisfied (#395).
    // No game-over flash while the route switches to the new Game.
    if (nextGameId) return null;

    if (interstitial && sideboarding && match) {
        return <SideboardingDialog match={match} viewerId={viewerId} />;
    }

    if (reviewing && gameId) {
        return (
            <GameDialog
                open
                title={matchOver ? "Match Over" : "Game Over"}
                dismissable={false}
                size="sheet"
            >
                <Suspense
                    fallback={
                        <div className="flex min-h-0 flex-1 items-center justify-center">
                            <Spinner size="large" label="Loading the review" />
                        </div>
                    }
                >
                    <VerdictProposalQueue
                        gameId={gameId}
                        onClose={() => setReviewing(false)}
                    />
                </Suspense>
            </GameDialog>
        );
    }

    return (
        <GameDialog
            open
            // The result treatment and every line under it are centred.
            align="center"
            title={matchOver ? "Match Over" : "Game Over"}
            // The chart takes the emblem's height: on a short phone the
            // header is pinned and would leave the body a sliver.
            icon={recorded ? undefined : <SkullIcon />}
            dismissable={false}
            // The actions are in the footer, so the scrolling body needs its
            // own tab stop.
            bodyScrollLabel="Game summary"
            // The footer stays put while the chart and counts scroll.
            footer={
                <div className="flex w-full flex-col gap-2">
                    {interstitial && (
                        <Button
                            type="button"
                            variant="primary"
                            onClick={() => setSideboarding(true)}
                            className="w-full"
                        >
                            Continue to Sideboarding
                        </Button>
                    )}
                    {gameId && (
                        <VerdictProposalOffer
                            gameId={gameId}
                            onOpen={() => setReviewing(true)}
                        />
                    )}
                    <Button
                        size="large"
                        type="button"
                        variant={interstitial ? "secondary" : "primary"}
                        onClick={handleLeave}
                        className="w-full"
                    >
                        {leaveLabelForMatch(match)}
                    </Button>
                </div>
            }
        >
            <div className="flex flex-col items-center text-center gap-2 mt-1">
                <TitleTreatment title={resultTitle} subtitle={resultSubtitle} />
                <p className="text-text-muted text-sm">{reasonText}</p>
                {/* The one ornament (ADR 0103 §5) marks the boundary between
                    the result headline and the "moment"'s stats — the same
                    rule + diamond the lobby hero and Match Result share, never
                    a second variant. */}
                <OrnamentalDivider className="w-full max-w-40" />
                {/* Final life totals, read from `allPlayers` (not
                    `winner`/`loser`) so a draw — CR 104.4a, empty
                    `winnerId`/`loserId` — shows both players' real life. */}
                <div className="flex gap-8">
                    {allPlayers.map((p) => (
                        <div key={p.id} className="flex flex-col items-center">
                            <span className="text-display text-2xl">
                                {p.life}
                            </span>
                            <span className="type-label text-text-muted">
                                {p.name} life
                            </span>
                        </div>
                    ))}
                </div>
                {scoreLine && (
                    <p className="text-text-disabled text-xs tracking-wide">
                        {scoreLine}
                    </p>
                )}
                {points.length > 0 && (
                    <GameOverLifeChart
                        points={points}
                        selfName={self.name}
                        opponentName={opponent.name}
                    />
                )}
                {recorded && <GameOverCounts players={[self, opponent]} />}
            </div>
        </GameDialog>
    );
}
