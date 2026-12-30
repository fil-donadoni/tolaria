import { useCallback, useEffect, useMemo, useState } from "react";
import {
    usePromptCollapsedState,
    PromptCollapsedContext,
} from "~/hooks/usePromptCollapsed";
import { usePromptCollapseHotkey } from "~/hooks/usePromptCollapseHotkey";
import { playersWithLifeTallies } from "~/lib/effective-stats";
import { matchScoreOf } from "~/lib/seat-match-score";
import { promptCollapseKey } from "~/lib/prompt-collapse-key";
import { useResilientQuery } from "~/hooks/useResilientQuery";
import { useDefinitionsResident } from "~/hooks/useDefinitionsResident";
import { publicStateDefinitionIds } from "~/lib/publicStateDefinitionIds";
import CatalogueLoadError from "~/components/ui/catalogue-load-error";
import BoardCardsLoadingOverlay from "~/components/board/board-cards-loading-overlay";
import { usePauseMenuHotkey } from "~/hooks/usePauseMenuHotkey";
import { api } from "@convex/_generated/api";
import { publicStateArgs } from "~/lib/public-state-args";
import type { Id } from "@convex/_generated/dataModel";
import { nonManaActivationLockedPlayers } from "@convex/cards/abilities/splitSecond";
import type { Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import { usePageVisible } from "~/hooks/usePageVisible";
import {
    YieldPrefsContext,
    useYieldPrefsState,
} from "~/hooks/useYieldPreferences";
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
    type DivideBuffer,
} from "~/hooks/useDivideBuffer";
import {
    MinimizedChoiceContext,
    useMinimizedChoiceState,
} from "~/hooks/useMinimizedChoice";
import {
    TokenPrintsContext,
    useTokenPrintsState,
} from "~/hooks/useTokenPrints";
import { preloadCardImages } from "~/lib/image-preload";
import { gameArtCardIds } from "~/lib/game-card-ids";
import {
    landscapeCardMetrics,
    makeLandscapeHandLayout,
} from "~/lib/landscape-board-bands";
import { rightPilesWidth } from "~/lib/right-piles-width";
import {
    boardViewerSeat,
    isSeatLocked,
    lockedSeatView,
    turnControlNotice,
} from "~/lib/turn-control";
import TurnControlNotice from "./turn-control-notice";
import { useIsPortrait } from "~/hooks/useIsPortrait";
import { useViewportMode } from "~/hooks/useViewportMode";
import { useViewportHeight } from "~/hooks/useViewportHeight";
import { useRecentArrivals } from "~/hooks/useRecentArrivals";
import BoardSurface from "./board-surface";
import BoardBackground from "./board-background";
import Controller from "./controller";
import AutoPassController from "./auto-pass-controller";
import GameOverDialog from "./game-over-dialog";
import PauseMenuDialog from "./pause-menu-dialog";
import TargetSelectionBanner from "./target-selection-banner";
import TargetSelectionExtras from "./target-selection-extras";
import GraveyardTargetDialog from "./graveyard-target-dialog";
import ExileCostDialog from "./exile-cost-dialog";
import CastExileCostDialog from "./cast-exile-cost-dialog";
import ConvokeCreatureDialog from "./convoke-creature-dialog";
import RestrictedXSplitDialog from "./restricted-x-split-dialog";
import DiscardCostDialog from "./discard-cost-dialog";
import CastAlternativeHandCostDialog from "./cast-alternative-hand-cost-dialog";
import ManaSpendChoiceDialog from "./mana-spend-choice-dialog";
import { activeManaSpendChoice } from "~/lib/card-utils";
import { isGraveyardTargetForViewer } from "~/lib/graveyard-targets";
import PaymentBanner from "./payment-banner";
import SacrificeBanner from "./sacrifice-banner";
import AttackManaTaxBanner from "./attack-mana-tax-banner";
import { isSacrificeComplete } from "~/lib/sacrifice-selection";
import AssistPlayerDialog from "./assist-player-dialog";
import PendingChoicePrompt from "./pending-choice-prompt";
import { useLingeringRandomReveal } from "~/hooks/useLingeringRandomReveal";
import { useRandomRevealSummary } from "~/hooks/useRandomRevealSummary";
import PileDivisionPicker from "./pile-division/pile-division-picker";
import { resolvePileDivisionCards } from "~/lib/pile-division";
import HandCardPick from "./hand-card-pick";
import OutsideGameCardPick from "./outside-game-card-pick";
import RevealHandView from "./reveal-hand-view";
import RevealNotificationOverlay from "./reveal-notification-overlay";
import FeedbackEventPlayer from "./feedback-event-player";
import PutBackPicker from "./put-back-picker";
import GraveyardOrderPicker from "./graveyard-order-picker";
import OpeningHandScene from "./opening-hand-scene";
import BoardNotices from "./board-notices";
import {
    useChoiceAnnouncement,
    usePileChoiceNotice,
} from "~/hooks/usePileChoiceNotice";
import BoardConnectionError from "./board-connection-error";
import VsAiDriver from "./vs-ai-driver";
import { dropOtherAiTraces } from "~/lib/ai/trace-persistence";
import { avatarSeatIds } from "@convex/lib/avatar";
import SeatAvatarsProvider from "./seat-avatars-provider";
import VerdictProposalCapture from "./verdict-proposal-capture";

type BoardProps = {
    gameId: Id<"games">;
    playerId: string;
    /** Solo (single-user) game: viewer auto-follows the priority player. */
    solo: boolean;
    /** vs-AI game (ADR 0000): the second seat is driven by the bot and the
     *  viewer stays pinned to the human's seat. */
    vsAi: boolean;
    showAllCards: boolean;
    debugAllActions: boolean;
    /** Re-point the session to another game in-place (see GameContext). */
    onSwitchGame: (gameId: Id<"games">, playerId: string) => void;
};

export default function Board({
    gameId,
    playerId,
    solo,
    vsAi,
    showAllCards,
    debugAllActions,
    onSwitchGame,
}: BoardProps) {
    const isPortrait = useIsPortrait();
    // Third layout regime (#1763 seam, consumed here by #1768). `useIsPortrait`
    // stays the portrait projection of the SAME hook, so the two can never
    // disagree; this read only adds the landscape branch the projection folds
    // into `false`.
    const viewportMode = useViewportMode();
    // Issue #11647 — on desktop the controller pod states every request the
    // board owes (targets, payments, sacrifice, attack tax); the banners serve
    // the layouts with no pod.
    const hasPod = viewportMode === "desktop";
    const landscapeCompact = viewportMode === "landscape-compact";
    // The board's height is the only input the landscape budget needs: one
    // shared card footprint for the hand AND the battlefield is derived from it
    // (see landscape-board-bands). Inert in the other two modes.
    const viewportHeight = useViewportHeight();
    const landscapeCards = useMemo(
        () => landscapeCardMetrics(viewportHeight),
        [viewportHeight]
    );
    const landscapeHandLayout = useMemo(
        () => makeLandscapeHandLayout(landscapeCards.cardWidth),
        [landscapeCards.cardWidth]
    );
    const pageVisible = usePageVisible();
    const skipPhasePrefs = useSkipPhasePrefsState();
    // Issue #3556 §6 — **Yield**s are game-scoped and in-memory: the store is
    // keyed on this board's `gameId` and never reaches `localStorage`, unlike
    // the **Phase Stop** prefs above.
    const yieldPrefs = useYieldPrefsState(gameId);
    const [pauseMenuOpen, setPauseMenuOpen] = useState(false);
    // Resilient subscriptions (issue #3266): Convex's 1s execution ceiling is
    // a PLATFORM limit, and under machine contention even a one-row lookup can
    // blow it. A raw `useQuery` re-throws that during render, which unmounts
    // this whole tree through the router's catch boundary; `useResilientQuery`
    // holds the last good state, re-subscribes with backoff, and only escalates
    // to `error` once the failure stops looking transient.
    const publicState = useResilientQuery(
        api.game.getPublicState,
        pageVisible && !showAllCards
            ? publicStateArgs(gameId, playerId, debugAllActions)
            : "skip"
    );
    const fullState = useResilientQuery(
        api.game.getFullState,
        pageVisible && showAllCards ? { gameId, debugAllActions } : "skip"
    );
    const stateQuery = showAllCards ? fullState : publicState;
    const liveState = stateQuery.data;

    // Owning Match (ADR 0029): the game-over screen shows the terminal Match
    // result. Resolve the matchId from the game doc, then the Match meta.
    const gameQuery = useResilientQuery(
        api.gameReads.getGame,
        pageVisible ? { gameId } : "skip"
    );
    const game = gameQuery.data;

    // Convex bandwidth: the id set is a first-class field on the `games` row
    // (`cardIds`, issue #2506) — the decklists it summarises moved to
    // `gameDecks`, and this is the only thing the client ever wanted off them.
    // Deliberately NOT its own query: a dedicated `getGameCardIds` existed once
    // and was deleted because it was a SECOND subscription on the same document
    // `<Board>` already holds — pure duplicated read bandwidth.
    const gameCardIds = useMemo(() => gameArtCardIds(game), [game]);
    // ADR 0140 §4 (issue #4120): ONE query for the Token Prints of every Print
    // ID in both decks, fetched at Game load so a token's edition art is in
    // hand before the token exists.
    const tokenPrints = useTokenPrintsState(gameCardIds);

    const matchId = game?.matchId ?? null;
    // Resilient too (issue #3266 review): a timeout on THIS subscription, a
    // sibling of the two above on the same component, reproduces the whole
    // teardown by itself. Not part of `fatal` below, though — the Match meta
    // only decorates the game-over screen, and the board is perfectly usable
    // without it.
    const match = useResilientQuery(
        api.matches.getMatch,
        pageVisible && matchId ? { matchId } : "skip"
    ).data;
    // The live Match Clock (issue #2308) rides the Game's slim `gameTicks`
    // row, not the Match (whose query hydrates decklists): subscribed only
    // for a clocked Match. The vs-AI driver holds the identical subscription,
    // which the Convex client shares rather than duplicates.
    const matchClock = useResilientQuery(
        api.gameReads.getGameTick,
        pageVisible && match?.clockBudgetMs !== undefined ? { gameId } : "skip"
    ).data?.clock;
    useEffect(() => {
        if (!gameCardIds || gameCardIds.length === 0) return;
        // Art crops are only fetched when the user opens the zoom panel (hover
        // delay or `z` keypress) — preloading the entire deck's crops up front
        // adds ~3 MB of unused image traffic on first paint. Lazy fetch inside
        // CardPreview keeps initial LCP fast without harming zoom UX.
        preloadCardImages(gameCardIds);
    }, [gameCardIds]);

    // Every definition the live state names — what the board preloads art
    // for, and what must be RESIDENT before it is shown (issue #5615): a card
    // outside the game's Definition Manifest (a debug placement, a card
    // fetched from outside the game) loads its Set on demand. The board HOLDS
    // THE UPDATE, not its tree: until the new snapshot's Sets are in it keeps
    // showing the last snapshot every Set of which was resident, so no
    // `getDefinition` below ever sees a card it cannot resolve and nothing
    // below is unmounted. Only the very first snapshot shows a loading line.
    const stateIds = useMemo(
        () => (liveState ? publicStateDefinitionIds(liveState) : null),
        [liveState]
    );
    const residence = useDefinitionsResident(stateIds);
    // The last snapshot every Set of which was resident, kept DURING render
    // (React's "derive state from the previous render" form), so a snapshot
    // the board cannot resolve yet never replaces one it can.
    const [lastResident, setLastResident] =
        useState<typeof liveState>(undefined);
    if (
        residence.ready &&
        liveState !== undefined &&
        liveState !== lastResident
    ) {
        setLastResident(liveState);
    }
    const residentState = residence.ready ? liveState : lastResident;
    // CR 724.5 (ADR 0181) — outside Solo Mode (one user owns both seats), a
    // player whose turn is controlled by another watches their own board:
    // `lockedSeatView` restates who each input is owed by, so every "is this
    // mine?" read below comes out false for them.
    const soloFollow = solo && !vsAi;
    // A game with a Bot keeps its trace for a refresh; any other game that
    // starts removes it (issue #15034).
    useEffect(() => dropOtherAiTraces(gameId), [gameId]);
    const actingLocked =
        !soloFollow && !!residentState && isSeatLocked(residentState, playerId);
    const state = useMemo(
        () =>
            residentState && actingLocked
                ? lockedSeatView(residentState, playerId)
                : residentState,
        [residentState, actingLocked, playerId]
    );
    // One identity per snapshot, so nothing keyed on the player list re-runs
    // on an unrelated render.
    const allPlayers = useMemo<Player[]>(
        () =>
            playersWithLifeTallies<Player>(
                state?.players ?? [],
                state?.lifeGainedThisTurn,
                state?.lifeLostThisTurn
            ),
        [state]
    );
    useEffect(() => {
        if (stateIds) preloadCardImages(stateIds);
    }, [stateIds]);

    // Publish --right-piles-w to the document root while the board is mounted
    // so portal'd dialogs (rendered to document.body, outside data-board-root)
    // can offset their centering by half the strip and stay over the play
    // area. Removed on unmount so the lobby/global default is absent and the
    // dialog's var(..., 0px) fallback centers on the full viewport.
    useEffect(() => {
        const root = document.documentElement;
        root.style.setProperty(
            "--right-piles-w",
            rightPilesWidth(isPortrait, landscapeCompact, viewportHeight)
        );
        return () => {
            root.style.removeProperty("--right-piles-w");
        };
    }, [isPortrait, landscapeCompact, viewportHeight]);

    const openPauseMenu = useCallback(() => setPauseMenuOpen(true), []);
    usePauseMenuHotkey({ enabled: !state?.gameOver, onOpen: openPauseMenu });

    // Solo viewer follows whoever owes input (computeSoloViewerId). Computed
    // BEFORE the pending-choice buffer so the buffer submits as that seat — not
    // the fixed join seat. In solo the join seat is p1, yet a choice can be owed
    // by p2 (e.g. Copy Artifact's copy-target choice owed by the p2 caster);
    // submitting it as p1 is rejected by the Expected Input gate (ADR 0047,
    // "waiting for choice input from another player"). vs-AI / 2p stays pinned
    // to the human's own seat (ADR 0000).
    //
    // ADR 0181 — the same follow applies outside Solo Mode to a player who
    // controls another's turn (CR 724.5): `computeViewerSeat` puts them on the
    // controlled seat while it owes input. MUST stay the selector
    // `getPublicState` uses, for the reason `computeSoloViewerId` must.
    const viewerId = state
        ? boardViewerSeat(state, playerId, soloFollow)
        : playerId;

    // Client-side buffer for the active pending choice (ADR 0007). All four
    // click sites read from this single source via PendingChoiceBufferContext.
    // Hook must run unconditionally; passes through `undefined` choice while
    // state is still loading.
    const pendingChoiceBuffer = usePendingChoiceBufferState({
        gameId,
        playerId: viewerId,
        activeChoice: state?.pendingChoices?.[0],
    });

    // Client-only "Attack with all" destination sequence (design 2026-07-23).
    // Auto-resets whenever it stops being relevant — a new turn, a phase change,
    // or a confirmed attacker declaration all change the key.
    const attackSequence = useAttackSequenceState(
        `${state?.turn ?? 0}:${state?.phase ?? ""}:${
            state?.combat?.confirmed ? "confirmed" : "open"
        }:${state?.combat?.blockersConfirmed ? "blocked" : "blocking"}`,
        // Issue #9500 — a walk member that is no longer a declared attacker
        // (or an awaiting creature no longer on the battlefield) is skipped.
        {
            declared: state?.combat?.attackerIds ?? [],
            present:
                state?.players
                    .find((p) => p.id === state.activePlayerId)
                    ?.battlefield.map((c) => c.id) ?? [],
        }
    );

    // Divide-as-you-choose distribution buffer (CR 601.2d, Pyrokinesis / Fire
    // Covenant). The local per-target split is owned here so the on-card
    // steppers (dial it) and the banner "Done" (submit it) share one source of
    // truth. Narrowed to the viewer-aware `active` below, once viewerId is known.
    const divideBufferState = useDivideBufferState({
        gameId,
        pendingTarget: state?.pendingTarget,
    });

    // Client-only per-choice minimize toggle for blocking choice dialogs
    // (issue #315). Shared by the banner and the library-pick modal so one
    // minimize collapses whichever surface the active choice uses. Resets when
    // the choice resolves; never persisted to GameState. A target picked out of
    // a graveyard collapses through the same flag.
    const minimizedChoice = useMinimizedChoiceState(
        state?.pendingChoices?.[0],
        state?.pendingTarget
    );
    // Issue #7425 — view-only `promptCollapsed` flag for the payment banners
    // and the stack panel; `C` drives it (or the choice minimize above when a
    // choice of the viewer's is open). Resets when the open prompt changes.
    const promptCollapsed = usePromptCollapsedState(promptCollapseKey(state));
    const viewerHasChoice =
        state?.pendingChoices?.[0]?.playerId === viewerId ||
        isGraveyardTargetForViewer(state?.pendingTarget, viewerId);
    const { toggle: toggleCollapsed } = promptCollapsed;
    const { isMinimized, minimize, restore } = minimizedChoice;
    usePromptCollapseHotkey(
        useCallback(() => {
            if (viewerHasChoice) {
                if (isMinimized) restore();
                else minimize();
            } else toggleCollapsed();
        }, [viewerHasChoice, isMinimized, minimize, restore, toggleCollapsed])
    );
    // Issue #5516 — a viewer's coin-flip reveal plays to its end even after the
    // Bot's ack removed the pending choice; same prompt slot, so no remount.
    const lingeringReveal = useLingeringRandomReveal(
        state?.pendingChoices?.[0],
        viewerId
    );

    // Zone-change arrivals (flight + glow): diff consecutive snapshots by
    // stable instance id — see useRecentArrivals. Runs above the !state early
    // return like every other hook; undefined state yields an empty set.
    const recentArrivals = useRecentArrivals(state?.players, state?.stack);

    // PRD #11621 § A — this snapshot's declared Feedback Events, keyed to its
    // save `seq` (`FeedbackEventPlayer` plays each `seq` once).
    const feedbackSeq = state?.seq;
    const feedbackEvents = state?.feedbackEvents;
    const feedback = useMemo(
        () =>
            feedbackSeq === undefined
                ? undefined
                : { seq: feedbackSeq, events: feedbackEvents },
        [feedbackSeq, feedbackEvents]
    );

    // Pile-pick confirmation (ADR 0053, issue #5661) for EVERY seat — the
    // divider included, who never submitted it — off the snapshot's one-slot
    // `lastPileChoice`. Above the early returns like every other hook.
    const pileNotice = usePileChoiceNotice(
        state !== undefined,
        state?.lastPileChoice
    );

    // Named-card / scry-split announcement (issue #8956), same baseline rule.
    const choiceNotice = useChoiceAnnouncement(
        state !== undefined,
        state?.lastChoiceAnnouncement
    );

    // Coin-flip summary toast (PRD issue #4433) for EVERY seat: once a Random
    // Reveal stops being the prompt (the flipper's ack, or a viewer's lingering
    // overlay closing), a one-line "source — tally — consequence" recap.
    const revealSummary = useRandomRevealSummary(
        state?.pendingChoices?.[0] ?? lingeringReveal,
        state?.players ?? [],
        viewerId
    );

    // Escalated: retries are exhausted, or the failure was never the kind a
    // retry fixes. The player gets a sentence and a button, never a stack trace
    // and never a blank board (issue #3266).
    const fatal = stateQuery.error ?? gameQuery.error;
    if (fatal) {
        return (
            <BoardConnectionError
                onRetry={() => {
                    stateQuery.retry();
                    gameQuery.retry();
                }}
            />
        );
    }

    if (residence.error && !state) {
        return (
            <CatalogueLoadError
                error={residence.error}
                onRetry={residence.retry}
            />
        );
    }
    if (!state) {
        return (
            <div className="flex h-full items-center justify-center text-white">
                {residence.ready ? "Loading..." : "Loading cards..."}
            </div>
        );
    }

    const activePlayerId = state.activePlayerId;
    const priorityPlayerId = state.priorityPlayerId ?? activePlayerId;
    const phase = state.phase ?? "UPKEEP";
    // CR 500.1: display the active player's own turn count, not the global
    // sequence number — extra turns (CR 500.7) bump the recipient normally.
    const activePlayer = state.players.find(
        (p) => p.id === state.activePlayerId
    );
    const turn = activePlayer?.turnsTaken ?? state.turn ?? 1;
    // The ENGINE's global turn number, published SEPARATELY from the display
    // counter above. Every client-side engine predicate that compares against a
    // `GameState.turn`-derived stamp (`enteredOnTurn`, the
    // `controlChangedThisTurn` ledger's window) must read this one — the two
    // numbers diverge from turn 2 onward, and feeding the display counter to
    // `hasControlledSinceTurnStart` hid every legal candidate from Keldon
    // Twilight's MANDATORY sacrifice picker (issue #1944 review fixup).
    const engineTurn = state.turn ?? 1;
    const pendingCast = state.pendingCast;
    const pendingActivation = state.pendingActivation;
    // CR 601.2g — the generic-mana spend choice (if any) parked on THIS
    // viewer's pendingCast/pendingActivation; renders ManaSpendChoiceDialog
    // ahead of the ordinary PaymentBanner below (it is the LAST finalize-point
    // gate, so mana is already tapped/floating by the time it's set).
    const manaSpendChoice = activeManaSpendChoice(
        pendingCast,
        pendingActivation,
        viewerId
    );
    const autoPassPlayers = state.autoPassPlayers;
    const queuedEndTurn = state.queuedEndTurn;
    const passUntilAction = state.passUntilAction;
    const queuedPassUntilAction = state.queuedPassUntilAction;
    const combat = state.combat;
    const blocksDeclaredByAttacker = state.blocksDeclaredByAttacker;
    // CR 514.3a (issue #2472) — the cleanup step's one priority window. Read
    // by `computeHasPriority` / `computePriorityState` (via GameContext), which
    // otherwise treat CLEANUP as a no-priority step and render no Pass button.
    const pendingExtraCleanupStep = state.pendingExtraCleanupStep;
    // CR 602.1 / 605.1a (issue #1124) — Abeyance's turn-scoped "can't activate
    // abilities that aren't mana abilities" lock, forwarded to
    // `buildTriggerStateView` call sites via GameContext. CR 702.61a — split
    // second imposes the same lock on every player while its spell is on the
    // stack.
    const cannotActivateAbilitiesThisTurn =
        nonManaActivationLockedPlayers(state);
    const pendingTarget = state.pendingTarget;
    const pendingChoices = state.pendingChoices;
    const promptChoice = pendingChoices?.[0] ?? lingeringReveal;
    const mulligan = state.mulligan;
    const gameOver = state.gameOver;
    const stackItems = state.stack ?? [];
    // CR 702.26 — flatten phased-out bundles (host + attachments) into a single
    // list. Each card keeps its `controllerId`, so the battlefield renders it
    // dimmed/inert on the controller's side instead of letting it vanish.
    const phasedOutCards: Player["battlefield"] = (
        state.phasedOut ?? []
    ).flatMap((b) => b.cards);

    // `viewerId` is computed above (before the pending-choice buffer) via
    // computeSoloViewerId — the single source of truth for which seat the solo
    // user is currently steering. In vs-AI / 2p it is the human's own seat.

    // Narrow the divide buffer's `active` to the current viewer (CR 601.2d): the
    // steppers/Done only appear for the player who owns the divide selection.
    const divideBuffer: DivideBuffer = {
        ...divideBufferState,
        active:
            divideBufferState.active && pendingTarget?.playerId === viewerId,
    };

    // vs-AI: the bot is the seat the human does not control. The driver queries
    // the bot's own viewpoint and enumerates its moves (ADR 0000) — it only
    // needs the seat id from here.
    const botId = vsAi
        ? (allPlayers.find((p) => p.id !== playerId)?.id ?? null)
        : null;
    // The seats the Verdict Proposal capture records (issue #10088): the
    // human seat against the Bot; both seats in solo, where one person
    // plays both. A fresh array per render is fine: the capture keys its
    // effects on the seats' ids, never on this array's identity.
    const captureSeats = vsAi
        ? botId && viewerId !== botId
            ? [viewerId]
            : []
        : solo
          ? allPlayers.map((p) => p.id)
          : [];

    // Opponent on top, local player on bottom
    const opponent = allPlayers.find((p) => p.id !== viewerId);
    const me = allPlayers.find((p) => p.id === viewerId);
    // A pending choice addressed to the viewer owns the keyboard: the notice
    // toasts leave Space alone (the reveal popup's rule, issue #3425).
    const viewerPrompted = state.pendingChoices?.[0]?.playerId === viewerId;
    const turnControlled = soloFollow
        ? null
        : turnControlNotice(state, playerId);
    const orderedPlayers = [opponent, me].filter(
        (p): p is Player => p !== undefined
    );

    return (
        <SeatAvatarsProvider
            seatIds={avatarSeatIds(
                orderedPlayers.map((p) => p.id),
                vsAi
            )}
            bot={
                vsAi
                    ? (orderedPlayers.find((p) => p.id.endsWith("-p2")) ?? null)
                    : null
            }
        >
            <GameContext
                value={{
                    gameId,
                    playerId: viewerId,
                    actingLocked,
                    activePlayerId,
                    priorityPlayerId,
                    phase,
                    turn,
                    engineTurn,
                    extraCombatsThisTurn: state.extraCombatsThisTurn,
                    extraCombatOwed: !!state.extraPhases?.length,
                    turnControl: turnControlled,
                    stackCount: stackItems.length,
                    stackItems,
                    pendingCast,
                    pendingActivation,
                    pendingTarget,
                    pendingChoices,
                    pendingTriggerBatch: state.pendingTriggerBatch,
                    autoPassPlayers,
                    queuedEndTurn,
                    passUntilAction,
                    queuedPassUntilAction,
                    combat,
                    blocksDeclaredByAttacker,
                    pendingExtraCleanupStep,
                    mulligan,
                    cannotActivateAbilitiesThisTurn,
                    lifeGainedThisTurn: state.lifeGainedThisTurn,
                    lifeLostThisTurn: state.lifeLostThisTurn,
                    spellsCastThisTurn: state.spellsCastThisTurn,
                    controlChangedThisTurn: state.controlChangedThisTurn,
                    playerProtectionFromEverything:
                        state.playerProtectionFromEverything,
                    // CR 508.1c — the UI gates attacks the same way under
                    // either scope; the combat one lifts at end of combat.
                    cantAttackThisTurn:
                        state.cantAttackThisTurn || state.cantAttackThisCombat,
                    allCreaturesCantBlockThisTurn:
                        state.allCreaturesCantBlockThisTurn,
                    gameOver,
                    allPlayers,
                    emblems: state.emblems,
                    continuousEffects: state.continuousEffects,
                    targetPreventionShields: state.targetPreventionShields,
                    phasedOutCards,
                    monarchId: state.monarchId,
                    cityBlessingIds: state.cityBlessingIds,
                    dayNight: state.dayNight,
                    playerRestrictions: state.playerRestrictions,
                    pendingReveals: state.pendingReveals,
                    feedback,
                    recentArrivals,
                    showAllCards,
                    debugAllActions,
                    matchClock,
                    matchScore: matchScoreOf(match),
                    roundDeadlineAt: game?.limitedRoundDeadlineAt,
                    onSwitchGame,
                }}
            >
                <TokenPrintsContext value={tokenPrints}>
                    <SkipPhasePrefsContext value={skipPhasePrefs}>
                        <YieldPrefsContext value={yieldPrefs}>
                            <PendingChoiceBufferContext
                                value={pendingChoiceBuffer}
                            >
                                <AttackSequenceContext value={attackSequence}>
                                    <DivideBufferContext value={divideBuffer}>
                                        <MinimizedChoiceContext
                                            value={minimizedChoice}
                                        >
                                            <PromptCollapsedContext
                                                value={promptCollapsed}
                                            >
                                                {/* `clip`, not `hidden`: a hidden box
                                                still scrolls when focus lands on
                                                something past its edge, and no
                                                gesture brings the board back. */}
                                                <main className="flex h-full w-full flex-col relative overflow-clip">
                                                    <BoardBackground />
                                                    {/* The snapshot on screen is the
                                                last resident one while the
                                                live one's Sets install: no
                                                click may land on it. */}
                                                    {!residence.ready && (
                                                        <BoardCardsLoadingOverlay
                                                            error={
                                                                residence.error
                                                            }
                                                            onRetry={
                                                                residence.retry
                                                            }
                                                        />
                                                    )}
                                                    <AutoPassController
                                                        solo={solo}
                                                        skipPrefSeatIds={
                                                            solo && !vsAi
                                                                ? allPlayers.map(
                                                                      (p) =>
                                                                          p.id
                                                                  )
                                                                : [playerId]
                                                        }
                                                    />
                                                    {vsAi && (
                                                        <VsAiDriver
                                                            gameId={gameId}
                                                            botId={botId}
                                                            humanId={playerId}
                                                        />
                                                    )}
                                                    {/* On desktop the controller
                                                pod's band says it. */}
                                                    {viewportMode !==
                                                        "desktop" && (
                                                        <TurnControlNotice
                                                            notice={
                                                                turnControlled
                                                            }
                                                        />
                                                    )}
                                                    {(vsAi || solo) && (
                                                        <VerdictProposalCapture
                                                            gameId={gameId}
                                                            seatIds={
                                                                captureSeats
                                                            }
                                                            viewerId={viewerId}
                                                            seq={state.seq}
                                                            vsAi={vsAi}
                                                        />
                                                    )}
                                                    <BoardSurface
                                                        opponent={opponent}
                                                        me={me}
                                                        orderedPlayers={
                                                            orderedPlayers
                                                        }
                                                        viewerId={viewerId}
                                                        activePlayerId={
                                                            activePlayerId
                                                        }
                                                        stackItems={stackItems}
                                                        combat={combat}
                                                        isPortrait={isPortrait}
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
                                                    />
                                                    {pendingTarget &&
                                                        pendingTarget.playerId ===
                                                            viewerId &&
                                                        (isGraveyardTargetForViewer(
                                                            pendingTarget,
                                                            viewerId
                                                        ) ? (
                                                            <GraveyardTargetDialog
                                                                pendingTarget={
                                                                    pendingTarget
                                                                }
                                                                allPlayers={
                                                                    allPlayers
                                                                }
                                                                stack={
                                                                    stackItems
                                                                }
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                                activePlayerId={
                                                                    activePlayerId
                                                                }
                                                            />
                                                        ) : hasPod ? (
                                                            <TargetSelectionExtras
                                                                pendingTarget={
                                                                    pendingTarget
                                                                }
                                                                players={
                                                                    allPlayers
                                                                }
                                                                stack={
                                                                    stackItems
                                                                }
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ) : (
                                                            <TargetSelectionBanner
                                                                pendingTarget={
                                                                    pendingTarget
                                                                }
                                                                me={me}
                                                                allPlayers={
                                                                    allPlayers
                                                                }
                                                                stack={
                                                                    stackItems
                                                                }
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ))}
                                                    {pendingCast &&
                                                        pendingCast.playerId ===
                                                            viewerId &&
                                                        // CR 601.2g — the generic-mana spend
                                                        // choice is the LAST payment gate
                                                        // (mana is already tapped/floating by
                                                        // the time it's set), so it takes
                                                        // precedence over every other picker
                                                        // below and the payment banner.
                                                        (manaSpendChoice?.container ===
                                                        "cast" ? (
                                                            <ManaSpendChoiceDialog
                                                                choice={
                                                                    manaSpendChoice.choice
                                                                }
                                                                container="cast"
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ) : // CR 702.34a / 118.5 — the flashback "exile X
                                                        // blue cards from your graveyard" cost (Flash of
                                                        // Insight) needs a dedicated card picker before
                                                        // the payment banner takes over.
                                                        pendingCast.convokeCreatureChoice &&
                                                          !pendingCast
                                                              .convokeCreatureChoice
                                                              .pickedCreatureIds ? (
                                                            // CR 702.51 (issue #1338) — Convoke
                                                            // creature picker (Hogaak). Prompts
                                                            // BEFORE the delve exile picker.
                                                            <ConvokeCreatureDialog
                                                                choice={
                                                                    pendingCast.convokeCreatureChoice
                                                                }
                                                                me={me}
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ) : pendingCast.exileFromGraveyardChoice &&
                                                          !pendingCast
                                                              .exileFromGraveyardChoice
                                                              .pickedCardIds ? (
                                                            <CastExileCostDialog
                                                                choice={
                                                                    pendingCast.exileFromGraveyardChoice
                                                                }
                                                                me={me}
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ) : pendingCast.restrictedXSplitChoice &&
                                                          pendingCast
                                                              .restrictedXSplitChoice
                                                              .picked ===
                                                              undefined ? (
                                                            <RestrictedXSplitDialog
                                                                choice={
                                                                    pendingCast.restrictedXSplitChoice
                                                                }
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ) : pendingCast.alternativeCostHandChoice &&
                                                          !pendingCast
                                                              .alternativeCostHandChoice
                                                              .pickedCardIds ? (
                                                            // CR 118.9 — the alternative-cost hand leg
                                                            // (Force of Will "exile a blue card", Foil
                                                            // "discard an Island card and another card")
                                                            // needs a dedicated hand-card picker before
                                                            // the payment banner takes over.
                                                            <CastAlternativeHandCostDialog
                                                                choice={
                                                                    pendingCast.alternativeCostHandChoice
                                                                }
                                                                me={me}
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ) : // CR 702.132a — Assist: the caster may
                                                        // name a player; while that player answers
                                                        // the game waits on them, not the banner.
                                                        pendingCast.assistChoice
                                                              ?.stage ===
                                                          "choose-player" ? (
                                                            <AssistPlayerDialog
                                                                choice={
                                                                    pendingCast.assistChoice
                                                                }
                                                                allPlayers={
                                                                    allPlayers
                                                                }
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ) : pendingCast
                                                              .assistChoice
                                                              ?.stage ===
                                                              "assistant-mana" ||
                                                          pendingCast
                                                              .assistChoice
                                                              ?.stage ===
                                                              "assistant-pay" ||
                                                          hasPod ? null : (
                                                            <PaymentBanner
                                                                kind="cast"
                                                                pendingCast={
                                                                    pendingCast
                                                                }
                                                                me={me}
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ))}
                                                    {pendingActivation &&
                                                        pendingActivation.playerId ===
                                                            viewerId &&
                                                        // CR 601.2g — same precedence rule as
                                                        // the cast branch above.
                                                        (manaSpendChoice?.container ===
                                                        "activation" ? (
                                                            <ManaSpendChoiceDialog
                                                                choice={
                                                                    manaSpendChoice.choice
                                                                }
                                                                container="activation"
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ) : // CR 602.1 / 118.5 — the exile-from-graveyard
                                                        // cost (Night Soil) needs a dedicated card
                                                        // picker before the payment banner takes over.
                                                        pendingActivation.exileFromGraveyardChoice &&
                                                          !pendingActivation
                                                              .exileFromGraveyardChoice
                                                              .pickedCardIds ? (
                                                            <ExileCostDialog
                                                                choice={
                                                                    pendingActivation.exileFromGraveyardChoice
                                                                }
                                                                allPlayers={
                                                                    allPlayers
                                                                }
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ) : // CR 602.1 / 118.3 — the discard-a-card
                                                        // cost (Survival of the Fittest) needs a
                                                        // dedicated hand-card picker before the
                                                        // payment banner takes over.
                                                        pendingActivation.discardFilterChoice &&
                                                          !pendingActivation
                                                              .discardFilterChoice
                                                              .pickedCardIds ? (
                                                            <DiscardCostDialog
                                                                choice={
                                                                    pendingActivation.discardFilterChoice
                                                                }
                                                                me={me}
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ) : hasPod ? null : (
                                                            <PaymentBanner
                                                                kind="activation"
                                                                pendingActivation={
                                                                    pendingActivation
                                                                }
                                                                me={me}
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                            />
                                                        ))}
                                                    {/* CR 508.1c/1g / 701.21a — the attack-declaration
                                land tax (Flooded Woodlands) suspends the
                                declaration on a parked sacrifice choice. Without
                                a prompt the board looks frozen, so surface the
                                pick the same way casts/activations do. */}
                                                    {!hasPod &&
                                                        combat?.pendingAttackSacrifice &&
                                                        combat
                                                            .pendingAttackSacrifice
                                                            .playerId ===
                                                            viewerId &&
                                                        !isSacrificeComplete(
                                                            combat.pendingAttackSacrifice
                                                        ) && (
                                                            <SacrificeBanner
                                                                selection={
                                                                    combat.pendingAttackSacrifice
                                                                }
                                                            />
                                                        )}
                                                    {/* CR 508.1c/1g — the per-attacker MANA attack
                                tax (Propaganda / Collective Restraint) suspends
                                the declaration on a parked payment. Prompt the
                                attacking player to pay (Auto-tap / manual taps)
                                or cancel, the same way casts do. */}
                                                    {!hasPod &&
                                                        combat?.pendingAttackManaTax &&
                                                        combat
                                                            .pendingAttackManaTax
                                                            .playerId ===
                                                            viewerId && (
                                                            <AttackManaTaxBanner
                                                                gameId={gameId}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                                payment={
                                                                    combat.pendingAttackManaTax
                                                                }
                                                            />
                                                        )}
                                                    {/* `mulligan-bottom` (CR 103.5) is
                                    asked inside the opening-hand scene. A
                                    collapsed choice's way back is the
                                    controller's "Back to the choice". */}
                                                    {promptChoice &&
                                                        promptChoice.kind !==
                                                            "mulligan-bottom" &&
                                                        !(
                                                            minimizedChoice.isMinimized &&
                                                            promptChoice.playerId ===
                                                                viewerId
                                                        ) && (
                                                            <PendingChoicePrompt
                                                                choice={
                                                                    promptChoice
                                                                }
                                                                playerId={
                                                                    viewerId
                                                                }
                                                                gameId={gameId}
                                                            />
                                                        )}
                                                    {/* Fact or Fiction (ADR 0053) — the divider's
                                    3-zone drag stage / the chooser's face-up
                                    two-pile pick. Owns the surface for the
                                    chooser; the generic prompt above suppresses
                                    itself for these kinds and shows only the
                                    non-chooser's "Waiting" line. */}
                                                    {pendingChoices &&
                                                        pendingChoices.length >
                                                            0 &&
                                                        pendingChoices[0]
                                                            .playerId ===
                                                            viewerId &&
                                                        (pendingChoices[0]
                                                            .kind ===
                                                            "divide-piles" ||
                                                            pendingChoices[0]
                                                                .kind ===
                                                                "pick-pile") && (
                                                            <PileDivisionPicker
                                                                choice={
                                                                    pendingChoices[0]
                                                                }
                                                                cards={resolvePileDivisionCards(
                                                                    state.players,
                                                                    pendingChoices[0]
                                                                )}
                                                                playerId={
                                                                    viewerId
                                                                }
                                                                gameId={gameId}
                                                            />
                                                        )}
                                                    <FeedbackEventPlayer />
                                                    <HandCardPick />
                                                    <OutsideGameCardPick />
                                                    <RevealHandView />
                                                    <RevealNotificationOverlay />
                                                    <PutBackPicker />
                                                    <GraveyardOrderPicker />

                                                    <OpeningHandScene
                                                        gameId={gameId}
                                                        viewerId={viewerId}
                                                        mulligan={mulligan}
                                                        allPlayers={allPlayers}
                                                        pendingChoices={
                                                            pendingChoices
                                                        }
                                                        gameOver={!!gameOver}
                                                        onOpenMenu={
                                                            openPauseMenu
                                                        }
                                                    />
                                                    <Controller
                                                        onOpenMenu={
                                                            openPauseMenu
                                                        }
                                                    />
                                                    {gameOver && (
                                                        <GameOverDialog
                                                            gameOver={gameOver}
                                                            allPlayers={
                                                                allPlayers
                                                            }
                                                            match={
                                                                match ?? null
                                                            }
                                                            viewerId={playerId}
                                                            gameId={gameId}
                                                            lifeSeries={
                                                                state.lifeSeries
                                                            }
                                                            finalTurn={
                                                                engineTurn
                                                            }
                                                            onSwitchGame={
                                                                onSwitchGame
                                                            }
                                                        />
                                                    )}
                                                    <PauseMenuDialog
                                                        open={pauseMenuOpen}
                                                        onOpenChange={
                                                            setPauseMenuOpen
                                                        }
                                                        gameId={gameId}
                                                        playerId={viewerId}
                                                        match={match ?? null}
                                                    />
                                                    <BoardNotices
                                                        gameId={gameId}
                                                        allPlayers={allPlayers}
                                                        error={
                                                            pendingChoiceBuffer.lastError
                                                        }
                                                        onDismissError={
                                                            pendingChoiceBuffer.dismissError
                                                        }
                                                        pile={{
                                                            value: pileNotice.confirm,
                                                            dismiss:
                                                                pileNotice.dismiss,
                                                        }}
                                                        announcement={{
                                                            value: choiceNotice.confirm,
                                                            dismiss:
                                                                choiceNotice.dismiss,
                                                        }}
                                                        revealSummary={{
                                                            value: revealSummary.summary,
                                                            dismiss:
                                                                revealSummary.dismiss,
                                                        }}
                                                        keysSuppressed={
                                                            viewerPrompted
                                                        }
                                                    />
                                                </main>
                                            </PromptCollapsedContext>
                                        </MinimizedChoiceContext>
                                    </DivideBufferContext>
                                </AttackSequenceContext>
                            </PendingChoiceBufferContext>
                        </YieldPrefsContext>
                    </SkipPhasePrefsContext>
                </TokenPrintsContext>
            </GameContext>
        </SeatAvatarsProvider>
    );
}
