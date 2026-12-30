import { useMemo } from "react";
import { GameContext } from "~/hooks/useGameContext";
import {
    SkipPhasePrefsContext,
    useSkipPhasePrefsState,
} from "~/hooks/useSkipPhasePreferences";
import {
    PendingChoiceBufferContext,
    usePendingChoiceBufferState,
} from "~/hooks/usePendingChoiceBuffer";
import {
    AttackSequenceContext,
    useAttackSequenceState,
} from "~/hooks/useAttackSequence";
import {
    DivideBufferContext,
    useDivideBufferState,
} from "~/hooks/useDivideBuffer";
import {
    MinimizedChoiceContext,
    useMinimizedChoiceState,
} from "~/hooks/useMinimizedChoice";
import {
    TokenPrintsContext,
    useTokenPrintsState,
} from "~/hooks/useTokenPrints";
import { positionSourcePrintIds } from "~/lib/position-source-print-ids";
import { BattlefieldInteractionProvider } from "~/hooks/useBattlefieldInteractionContext";
import { PlayerInteractionProvider } from "~/hooks/usePlayerInteractionContext";
import { PileActionsProvider } from "~/hooks/usePileActionsContext";
import { useIsPortrait } from "~/hooks/useIsPortrait";
import { CardIdBadgeContext } from "~/hooks/cardIdBadgeContext";
import { useViewportMode } from "~/hooks/useViewportMode";
import { useViewportHeight } from "~/hooks/useViewportHeight";
import {
    landscapeCardMetrics,
    makeLandscapeHandLayout,
} from "~/lib/landscape-board-bands";
import {
    makeStaticPlayerInteraction,
    staticBattlefieldInteraction,
    staticPileActions,
} from "~/lib/static-board-seams";
import {
    makeStaticGameContext,
    STATIC_BOARD_GAME_ID,
    staticPositionTurn,
    type StaticBoardState,
} from "~/lib/static-game-context";
import { seatOnThePlay } from "~/lib/position-turn";
import { landDrops } from "~/lib/land-drops";
import type { Player } from "~/types/game";
import BoardBackground from "./board-background";
import BoardSurface from "./board-surface";
import StaticBoardPhaseBar from "./static-board-phase-bar";

/**
 * A GRE position drawn as the real board, to look at (issue #11452): the
 * same `BoardSurface` a game renders — card art, battlefield rows, hands,
 * piles, the stack, combat arrows — with every seam that would act made inert
 * (`~/lib/static-board-seams`) and a context that carries no pending input
 * (`~/lib/static-game-context`). A pile still opens to be read.
 *
 * `deciderId` is the seat drawn at the bottom, the one whose hand the
 * projection shows. No priority pod and no controller: there is no turn to
 * take here — the phase bar on top says the turn, the step, whose turn it is
 * and whether the bottom seat is on the play instead. The caller sizes the
 * box; the board fills what is left.
 */
export default function StaticBoardView({
    state,
    deciderId,
    badgedIds,
}: {
    state: StaticBoardState;
    deciderId: string;
    /** Permanents that show their instance id (`CardIdBadgeContext`). */
    badgedIds?: readonly string[];
}) {
    const idBadges = useMemo(() => new Set(badgedIds ?? []), [badgedIds]);
    // The same viewport plumbing `board.tsx` and the Manual Board compute, so
    // this board takes the layout a game would at this viewport.
    const isPortrait = useIsPortrait();
    const landscapeCompact = useViewportMode() === "landscape-compact";
    const viewportHeight = useViewportHeight();
    const landscapeCards = useMemo(
        () => landscapeCardMetrics(viewportHeight),
        [viewportHeight]
    );
    const landscapeHandLayout = useMemo(
        () => makeLandscapeHandLayout(landscapeCards.cardWidth),
        [landscapeCards.cardWidth]
    );

    const gameContext = useMemo(
        () => makeStaticGameContext(state, deciderId),
        [state, deciderId]
    );
    const playerInteraction = useMemo(
        () => makeStaticPlayerInteraction(deciderId),
        [deciderId]
    );
    const positionTurn = useMemo(() => staticPositionTurn(state), [state]);
    const deciderActive = state.activePlayerId === deciderId;
    const activeLandDrops = useMemo(() => {
        const active = state.players.find((p) => p.id === state.activePlayerId);
        return active ? landDrops(state, active) : null;
    }, [state]);
    const me = state.players.find((p) => p.id === deciderId);
    const opponent = state.players.find((p) => p.id !== deciderId);
    const orderedPlayers = [opponent, me].filter(
        (p): p is Player => p !== undefined
    );

    // The sibling providers `BoardSurface`'s subtree reads (each throws when
    // absent), fed an inert state: no pending choice, no divide selection, no
    // attack walk.
    const skipPhasePrefs = useSkipPhasePrefsState();
    const pendingChoiceBuffer = usePendingChoiceBufferState({
        gameId: STATIC_BOARD_GAME_ID,
        playerId: deciderId,
        activeChoice: undefined,
    });
    const attackSequence = useAttackSequenceState("static");
    const divideBuffer = useDivideBufferState({
        gameId: STATIC_BOARD_GAME_ID,
        pendingTarget: undefined,
    });
    const minimizedChoice = useMinimizedChoiceState(undefined);
    // The live board's Token Print rows, for the position's source Print IDs
    // only. Never awaited: until they load (or if the read fails) a token
    // keeps the placeholder.
    const sourcePrintIds = useMemo(
        () => positionSourcePrintIds(state),
        [state]
    );
    const tokenPrints = useTokenPrintsState(sourcePrintIds);

    return (
        <CardIdBadgeContext value={idBadges}>
            <TokenPrintsContext value={tokenPrints}>
                <GameContext value={gameContext}>
                    <SkipPhasePrefsContext value={skipPhasePrefs}>
                        <PendingChoiceBufferContext value={pendingChoiceBuffer}>
                            <AttackSequenceContext value={attackSequence}>
                                <DivideBufferContext value={divideBuffer}>
                                    <MinimizedChoiceContext
                                        value={minimizedChoice}
                                    >
                                        <BattlefieldInteractionProvider
                                            value={staticBattlefieldInteraction}
                                        >
                                            <PlayerInteractionProvider
                                                value={playerInteraction}
                                            >
                                                <PileActionsProvider
                                                    value={staticPileActions}
                                                >
                                                    <div
                                                        data-testid="static-board"
                                                        className="relative flex h-full w-full flex-col overflow-clip select-none"
                                                    >
                                                        <StaticBoardPhaseBar
                                                            phase={
                                                                gameContext.phase
                                                            }
                                                            turn={
                                                                positionTurn.activeSeatTurn
                                                            }
                                                            landDrops={
                                                                activeLandDrops
                                                            }
                                                            ownTurn={
                                                                deciderActive
                                                            }
                                                            onThePlay={seatOnThePlay(
                                                                positionTurn,
                                                                deciderActive
                                                            )}
                                                        />
                                                        <div className="relative min-h-0 flex-1">
                                                            <BoardBackground />
                                                            <BoardSurface
                                                                opponent={
                                                                    opponent
                                                                }
                                                                me={me}
                                                                orderedPlayers={
                                                                    orderedPlayers
                                                                }
                                                                viewerId={
                                                                    deciderId
                                                                }
                                                                activePlayerId={
                                                                    state.activePlayerId
                                                                }
                                                                stackItems={
                                                                    gameContext.stackItems
                                                                }
                                                                combat={
                                                                    state.combat
                                                                }
                                                                isPortrait={
                                                                    isPortrait
                                                                }
                                                                landscapeCompact={
                                                                    landscapeCompact
                                                                }
                                                                viewportHeight={
                                                                    viewportHeight
                                                                }
                                                                landscapeCards={
                                                                    landscapeCards
                                                                }
                                                                landscapeHandLayout={
                                                                    landscapeHandLayout
                                                                }
                                                                showPriorityIndicator={
                                                                    false
                                                                }
                                                                handInteractive={
                                                                    false
                                                                }
                                                            />
                                                        </div>
                                                    </div>
                                                </PileActionsProvider>
                                            </PlayerInteractionProvider>
                                        </BattlefieldInteractionProvider>
                                    </MinimizedChoiceContext>
                                </DivideBufferContext>
                            </AttackSequenceContext>
                        </PendingChoiceBufferContext>
                    </SkipPhasePrefsContext>
                </GameContext>
            </TokenPrintsContext>
        </CardIdBadgeContext>
    );
}
