// Limited Event skeleton + Sealed flow (PRD #1107, ADR 0054/0055, issue
// #1110). Every mutation here is a thin DB-read/write shell: the actual
// decisions (seat assignment, bot fill, Sealed Pool generation, the privacy
// projection) are pure functions in `convex/limited/eventLogic.ts` and
// `convex/limited/eventProjection.ts`, so they're unit-testable without a
// convex-test harness (the project has none — see
// `convex/__tests__/adminAuth.test.ts`).
import {
    fetchTargetsOf,
    landTypesOf,
    limitedSourceColors,
    oneShotSourceColors,
} from "./limited/manaSourceColors";
import { reducesOwnCost } from "./limited/ownCostReduction";
import { v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import {
    internalMutation,
    mutation,
    query,
    type MutationCtx,
    type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getCurrentUser, getCurrentUserId, isAdminUser } from "./auth";
import {
    deleteCubePool,
    loadCubePool,
    saveCubePool,
} from "./limitedCubePoolStore";
import {
    buildPickLayerSnapshot,
    deletePickLayerSnapshot,
    loadPickLayerSnapshot,
    savePickLayerSnapshot,
    type PickLayerSnapshot,
    type SnapshotRatingRow,
} from "./limitedPickSnapshotStore";
import {
    loadStoredAutoBuiltDeck,
    loadStoredAutoBuiltDecks,
    saveAutoBuiltDeck,
} from "./limitedAutoBuiltDeckStore";
import {
    deleteSeats,
    ensureSeatsMigrated,
    eventHasInlinePayload,
    hydrateSeat,
    hydrateSeats,
    internSeatRow,
    saveSeatPayload,
    saveSeats,
    saveSelection,
    seatRowNeedsInterning,
} from "./limitedSeatStore";
import { loadPrintIdsInSet, loadPrintRows } from "./cardPrintRows";
import {
    backfillMemberActiveStep,
    concludeEventMembers,
    loadActiveMemberEvents,
    loadMemberEvents,
    syncEventMembers,
} from "./limitedEventMemberStore";
import { bumpActivity } from "./userActivityStore";
import { resolveSheetCardMeta } from "./limitedCardMeta";
import {
    makeResolveCardFromRows,
    makeResolveCardMetaFromRows,
} from "./cards/printRows";
import type { ResolveCard } from "./formats";
import type { ResolveCardMeta } from "./limited/eventLogic";
import { tryGetDefinition } from "./cards";
import type { Rarity } from "./cards/types";
import { rarityValidator } from "./cardPrints";
import { attachPackRarity } from "./limited/draftPackOrder";
import {
    basicLandCardIds,
    makeResolveBasicLand,
} from "./limited/resolveBasicLand";
import { getCardColorIdentity, getPipCountsFromCost } from "./cards/colors";
import { humanDeckColors } from "./limited/humanDeckColors";
import { manaValue } from "./gre/constants";
import { freshSeed, makeRng } from "./gre/rng";
import {
    autoBuildDeck,
    computeBotAutoBuiltDeck,
    isEventPoolFinal,
    type AutoBuildEventContext,
    type AutoBuiltDeck,
    type GetAutoBuildCardMeta,
    type ResolveBasicLand,
} from "./limited/autoBuild";
import {
    computeEventCompletion,
    type IsAutoBuiltDeckPending,
} from "./limited/completion";
import { SCORER_VERSION } from "./limited/scorerVersion";
import {
    applyPick,
    clearUnattendedPicks,
    markUnattendedPick,
    passDirection,
    resolveAutoPickTimeout,
    owesAutoPick,
    runBotAutoPicks,
    startDraft,
    type ChooseBotPick,
    type ObservePack,
    type SeatTimerUpdate,
    type TimerConfig,
} from "./limited/draftEngine";
import {
    computeExpectedShares,
    emptyDraftSignalRead,
    observePack as foldObservedPack,
    type ExpectedShares,
} from "./limited/draftSignal";
import {
    buildSignalFacts,
    chooseBotPick,
    type GetCardEvalMeta,
    type GetPickRating,
} from "./limited/botDrafter";
import {
    resolveEventPickRating,
    type GetDbRating,
} from "./limited/cardRatingsCore";
import {
    buildDbProfileLayers,
    resolveEventCardProfile,
    type GetCardProfile,
} from "./limited/cardProfilesCore";
import { loadProfileLayerRows } from "./limited/cardProfiles";
import { archetypeScopeShareForPackSlots } from "./limited/planArchetype";
import {
    assignFreeSeat,
    buildEmptySeats,
    DEFAULT_SEALED_BOOSTER_COUNT,
    dropSeat,
    effectiveDraftTimerEnabled,
    fillBotSeats,
    generateSealedPools,
    MAX_SEATS,
    MIN_SEATS,
    randomizeSeatOrder,
    releaseSeat,
} from "./limited/eventLogic";
import { evaluateDeckStrength, type DeckStrength } from "./limited/matchSim";
import {
    advanceRoundIfComplete,
    concedeDroppedPairings,
    isRoundComplete,
    openRound,
    resolveExpiredRound,
    type AdvanceRoundResult,
    type ResolvePairingPresence,
    type ResolveSeatStrength,
} from "./limited/rounds";
import { computeStandings } from "./limited/standings";
import { isAutoDrivenSeat, isDroppedSeat } from "./limited/droppedSeat";
import {
    areOtherSeatsRevealed,
    projectLimitedEvent,
    type HumanDeckView,
    type ReviewDeckCard,
    type LimitedEventSeatView,
    type LimitedEventView,
} from "./limited/eventProjection";
import type {
    LimitedEventSeat,
    LimitedEventType,
    LimitedPairing,
    LimitedRound,
} from "./limited/eventTypes";
// Pool Arrangement entry (ADR 0060, issue #1247; Lands as a manual column
// target, issue #1573; namespaced Card Pins, issue #1621) — the SAME validator
// `convex/schema.ts` stores with, imported rather than re-declared. Reached
// from here as a RETURNS validator (through `limitedEventViewValidator`
// below), and Convex rejects a returned object carrying a field the validator
// doesn't declare — AT RUNTIME, invisibly to `tsc`. Sharing the const is what
// makes "the write path emits it" and "the read path may return it" one fact
// instead of two that can drift.
// `convex/__tests__/limitedEventViewValidator.test.ts` walks this validator
// over the REAL projection output and fails on any such drift.
import { poolArrangementEntryValidator } from "./limited/eventTypes";
import {
    arePoolsDealt,
    areDraftPicksLegal,
    areRoundsRunning,
    isEventConcluded,
    isSeatingOpen,
} from "./limited/eventStatus";
import {
    isValidRoundDeadlineMinutes,
    resolveEventGamesFormat,
    resolveGamesFormat,
    MAX_ROUND_DEADLINE_MINUTES,
    MIN_ROUND_DEADLINE_MINUTES,
} from "./limited/gamesFormat";
import {
    difficultyValidator,
    resolveEventBotDifficulty,
} from "./limited/botDifficulty";
import {
    projectViewerChallenges,
    type ChallengeGame,
    type ViewerChallenges,
} from "./limited/challenge";
import { upsertPoolArrangementEntry } from "./limited/poolArrangement";
import {
    getBoosterConfig,
    getRuntimeBoosterConfig,
    getPackSource,
    isDraftableSet,
    listDraftableSets,
    listPackSources,
    resolvePackSlots,
} from "./limited/registry";
import {
    isCubeSource,
    buildCubePool,
    cubePoolSize,
    maxCubeSeats,
    CUBE_PACK_SIZE,
} from "./limited/cube";

/** `eventLogic.ts` stays Convex-decoupled: `LimitedEventSeat.userId` is a
 *  plain `string` (mirrors `players[].id`'s opaque-handle convention,
 *  CLAUDE.md), while the schema stores a branded `Id<"users">`. Every seat
 *  this module ever writes back originated from a real `Id<"users">` (either
 *  `getCurrentUser(ctx)._id` or a value already read off the stored row), so
 *  this is a type-level reconciliation only, never an unchecked cast of
 *  client input. */
function asDbSeats(seats: LimitedEventSeat[]): Doc<"limitedEvents">["seats"] {
    return seats as unknown as Doc<"limitedEvents">["seats"];
}

/** The same type-level reconciliation for Rounds (PRD #1628, ADR 0076):
 *  `LimitedPairing.matchId` is a plain `string` — `convex/limited/**` never
 *  depends on `_generated` — while the schema stores a branded
 *  `Id<"matches">`. Every `matchId` this module writes originates from a real
 *  `insertMatchWithDecks` (`deckStore.ts`), never from client input. */
function asDbRounds(
    rounds: LimitedRound[]
): NonNullable<Doc<"limitedEvents">["rounds"]> {
    return rounds as unknown as NonNullable<Doc<"limitedEvents">["rounds"]>;
}

const eventTypeValidator = v.union(v.literal("sealed"), v.literal("draft"));
// Lifecycle status on the wire (PRD #1628, ADR 0076) — the same four members
// as the schema. `convex/limited/eventStatus.ts` is the authority on what each
// one PERMITS; this only declares the shape.
const eventStatusValidator = v.union(
    v.literal("open"),
    v.literal("started"),
    v.literal("playing"),
    v.literal("finished")
);
const gamesFormatValidator = v.union(v.literal("bo1"), v.literal("bo3"));
const pairingResultValidator = v.object({
    winsA: v.number(),
    winsB: v.number(),
    source: v.union(
        v.literal("played"),
        v.literal("simulated"),
        v.literal("bye"),
        v.literal("timeout"),
        v.literal("concession")
    ),
});
const roundValidator = v.object({
    roundNumber: v.number(),
    startedAt: v.number(),
    deadlineAt: v.optional(v.number()),
    pairings: v.array(
        v.object({
            seatA: v.number(),
            seatB: v.optional(v.number()),
            // The wire carries the Match id as a plain string — the pure
            // projection module never depends on `_generated` (see
            // `LimitedPairing.matchId`).
            matchId: v.optional(v.string()),
            result: v.optional(pairingResultValidator),
        })
    ),
});

// Standings row (PRD #1628 stories 22-24/47, issue #1643) — see
// `convex/limited/standings.ts`'s `StandingsRow` for the field-by-field doc.
const standingsRowValidator = v.object({
    seatIndex: v.number(),
    points: v.number(),
    matchWins: v.number(),
    matchLosses: v.number(),
    matchDraws: v.number(),
    gameWins: v.number(),
    gameLosses: v.number(),
    gameWinPct: v.number(),
    opponentMatchWinPct: v.number(),
});

// The viewer's own pairing in the CURRENT round (PRD #1628 story 7, issue
// #1644) — see `convex/limited/eventProjection.ts`'s
// `LimitedViewerPairingView` for the field-by-field doc. `null` before the
// play phase, when the viewer holds no seat, or when their seat isn't paired.
const viewerPairingValidator = v.union(
    v.object({
        roundNumber: v.number(),
        seatIndex: v.number(),
        opponentSeatIndex: v.union(v.number(), v.null()),
        opponentNickname: v.union(v.string(), v.null()),
        opponentIsBot: v.boolean(),
        isBye: v.boolean(),
        result: v.union(pairingResultValidator, v.null()),
        gameWins: v.union(v.number(), v.null()),
        gameLosses: v.union(v.number(), v.null()),
        outcome: v.union(
            v.literal("win"),
            v.literal("loss"),
            v.literal("draw"),
            v.null()
        ),
        matchId: v.union(v.string(), v.null()),
        roundComplete: v.boolean(),
    }),
    v.null()
);

const limitedPoolCardValidator = v.object({
    scryfallId: v.string(),
    cardId: v.string(),
    cardName: v.string(),
});

const draftPackCardValidator = v.object({
    scryfallId: v.string(),
    cardId: v.string(),
    cardName: v.string(),
    pickId: v.string(),
    // The dealt PRINTING's rarity (issue #5936), injected by
    // `projectEventForViewer`; absent when it cannot be resolved.
    rarity: v.optional(rarityValidator),
});

// `definitionId` (Card Prints, ADR 0140/issue #4117) is stored on every
// `userDecks` card, and `humanDeckValidator` below serves a human seat's
// submitted deck straight from that row — a returns validator that does not
// name the field fails the query outright.
const deckCardValidator = v.object({
    cardId: v.string(),
    cardName: v.string(),
    definitionId: v.optional(v.string()),
});

// The five true colors a Auto-Built deck can be built in (CR 105.1) — never
// "C": `chooseDeckColors` (`convex/limited/autoBuild.ts`) returns one to
// five of these (the count follows the Pool's fixing, issues #1615, #9336 —
// hence `v.array`, not a fixed-length tuple).
const colorValidator = v.union(
    v.literal("W"),
    v.literal("U"),
    v.literal("B"),
    v.literal("R"),
    v.literal("G")
);

/** Wire shape of a bot Seat's Auto-Built deck (issue #1115) — the Maindeck +
 *  Sideboard + the two chosen colors (for a compact "R/G" label). Decided
 *  once at Pool-final and STORED (`convex/limitedAutoBuiltDeckStore.ts`,
 *  issue #8896); built on demand only for an event older than that. */
const autoBuiltDeckValidator = v.object({
    cards: v.array(deckCardValidator),
    sideboard: v.array(deckCardValidator),
    colors: v.array(colorValidator),
});

/** Wire shape of a human seat's submitted `limited` Deck (issue #1116) — the
 *  full-disclosure counterpart to `autoBuiltDeck` below, gated like `pool`
 *  (issue #5386). `colors` is a free-form `v.array(v.string())`
 *  (a human's `userDecks.colors`, NOT the Auto-Build-derived `colorValidator`
 *  pair) — a human's deck editor never constrains it to exactly two WUBRG
 *  letters. */
const humanDeckValidator = v.object({
    cards: v.array(deckCardValidator),
    sideboard: v.array(deckCardValidator),
    colors: v.array(v.string()),
});

const limitedEventSeatViewValidator = v.object({
    seatIndex: v.number(),
    userId: v.optional(v.string()),
    nickname: v.optional(v.string()),
    isBot: v.boolean(),
    isDropped: v.boolean(),
    isViewer: v.boolean(),
    poolCount: v.union(v.number(), v.null()),
    // Full Pool contents: the viewer's own seat ALWAYS, every other seat once
    // the event is finished, or from the Play Phase on with Open Decklists
    // (issue #5386 — `eventProjection.ts`'s `areOtherSeatsRevealed`). For a
    // DRAFT event, array order IS the seat's pick order (no separate field).
    pool: v.union(v.array(limitedPoolCardValidator), v.null()),
    // This seat's submitted `limited` Deck (issue #1116) — `null` for a bot
    // seat (its deck is `autoBuiltDeck` below instead), for a seat with no
    // deck yet, or for another seat under the same gate as `pool` above.
    humanDeck: v.union(humanDeckValidator, v.null()),
    // Compact deck summary (issue #1583) — colors + maindeck/sideboard counts,
    // never the card list. Ungated: populated for every seat that has a deck
    // (human: submitted; bot: Auto-Build computable), so the compact review
    // summary renders for every viewer without leaking any seat's contents.
    deckSummary: v.union(
        v.object({
            colors: v.array(v.string()),
            maindeckCount: v.number(),
            sideboardCount: v.number(),
        }),
        v.null()
    ),
    currentPack: v.union(v.array(draftPackCardValidator), v.null()),
    packQueueCount: v.union(v.number(), v.null()),
    pickDeadline: v.union(v.number(), v.null()),
    poolArrangement: v.union(v.array(poolArrangementEntryValidator), v.null()),
    // Selected Card (ADR 0060, issue #1248) — owner-only, same discipline as
    // `currentPack`/`pickDeadline`/`poolArrangement` above.
    selectedPickId: v.union(v.string(), v.null()),
    // Default Pick (ADR 0095, issue #2271) — owner-only, same discipline.
    defaultPickId: v.union(v.string(), v.null()),
    // Unattended Pick indices (ADR 0095, issue #2271) — owner-only, same
    // discipline.
    unattendedPickIndices: v.union(v.array(v.number()), v.null()),
    // Deck-ready indicator (issue #1580) — true once THIS seat has a deck
    // (human: submitted; bot: Auto-Build computable). Always visible for
    // every seat, unlike `pool`/`humanDeck`/`autoBuiltDeck`: it's a readiness
    // flag, not the deck's contents, so it identifies the blocking seat
    // without leaking what anyone drafted or built.
    hasDeck: v.boolean(),
    // Auto-Build + vs-AI hookup (issue #1115): a bot seat's playable Limited
    // deck once its Pool is final (`isEventPoolFinal`), else `null` — always
    // `null` for a human seat (they build their own via the pool-scoped
    // deckbuilder, issue #1111). Unlike `pool`/`currentPack`, this is NOT
    // stripped for non-owner viewers: it's the derived opponent decklist a
    // human needs to start a vs-AI Match against the table (PRD #1107 story
    // 25), not the hidden Pool itself.
    autoBuiltDeck: v.union(autoBuiltDeckValidator, v.null()),
});

/** Wire shape of `projectLimitedEvent`'s return value — declared once here so
 *  every query below can pin its `returns:` validator to the actual privacy-
 *  stripped view instead of leaving it undeclared.
 *
 *  EXPORTED for `convex/__tests__/limitedEventViewValidator.test.ts`, which
 *  runs the real projection's output through this exact validator. Convex only
 *  registers exports that are Convex functions, so a plain const export here is
 *  inert on the wire (same as `game.ts`'s `STARTING_HAND_SIZE`). Keeping it
 *  private would leave the ONLY check on this validator the handler's own
 *  TypeScript type — which is precisely the check that cannot see the drift
 *  (the handler type is `EventViewWithAutoBuild`, not `Infer<>` of this). */
export const limitedEventViewValidator = v.object({
    _id: v.string(),
    createdBy: v.string(),
    type: eventTypeValidator,
    status: eventStatusValidator,
    seatCount: v.number(),
    packSlots: v.array(v.string()),
    sealedBoosterCount: v.optional(v.number()),
    draftRound: v.optional(v.number()),
    draftPacksRemaining: v.optional(v.number()),
    draftCompletedAt: v.optional(v.number()),
    draftStartsAt: v.optional(v.number()),
    timerEnabled: v.optional(v.boolean()),
    // Open Decklists (issue #5386) — DEFINITE on the wire (a legacy row with
    // no stored value reads `false`), so the review banner and the Join
    // warning never re-implement the default.
    openDecklists: v.boolean(),
    // Play phase (PRD #1628, issue #1640). `gamesFormat` is REQUIRED on the
    // wire even though the stored field is optional — `projectLimitedEvent`
    // resolves the default, so the client always receives a concrete Bo1/Bo3.
    gamesFormat: gamesFormatValidator,
    // Bot difficulty of the event's vs-AI Matches (issue #6916) — DEFINITE on
    // the wire (a legacy row resolves to "expert" in `projectLimitedEvent`).
    botDifficulty: difficultyValidator,
    roundDeadlineMinutes: v.optional(v.number()),
    currentRound: v.optional(v.number()),
    // Always an array (`[]` before the play phase) — pairings and results are
    // public; pools/decks keep their per-seat stripping.
    rounds: v.array(roundValidator),
    // Standings (PRD #1628 stories 22-24/47, issue #1643) — derived, never
    // stored (ADR 0076). Always one row per seat, zeroed before any round is
    // decided — never absent.
    standings: v.array(standingsRowValidator),
    // The viewer's own pairing in the current round (issue #1644) — derived
    // from `rounds`/`seats`, a convenience rather than a privacy boundary.
    viewerPairing: viewerPairingValidator,
    // Event RNG seed (issue #1613, ADR 0074 replay mode) — `null` unless the
    // event is a COMPLETED DRAFT and the viewer is an admin. The seed
    // regenerates every pack, so on a Sealed event it would hand any viewer
    // every seat's Pool, and `completed` stays true right through the play
    // phase; see `eventProjection.ts`'s `LimitedEventView.seed` doc comment.
    seed: v.union(v.number(), v.null()),
    // The frozen Vintage Cube pool this draft dealt from (ADR 0062) — `null`
    // for a non-cube event, and gated exactly like `seed` above (pool + seed
    // together regenerate every pack). The replay surface deals from it
    // instead of today's `buildCubePool()`, which has since grown.
    cubePool: v.union(v.array(v.string()), v.null()),
    // Bot Drafter scorer version at `startEvent` (issue #1613) — absent for
    // an event created before this field existed.
    scorerVersion: v.optional(v.number()),
    // Event completion (issue #1116): true exactly when every seat has a
    // Deck — see `convex/limited/completion.ts`'s `computeEventCompletion`.
    completed: v.boolean(),
    // "N/seatCount decks in" progress, live even before `completed`.
    seatsWithDeck: v.number(),
    seats: v.array(limitedEventSeatViewValidator),
    // Pending human-vs-human challenges relevant to THIS viewer (issue #1577) —
    // viewer-scoped, same privacy discipline as the per-seat Pool: challenges
    // ADDRESSED to the viewer (`viewerIncomingChallenges`, accepted with their
    // own Limited deck) and the viewer's OWN outstanding challenge
    // (`viewerOutgoingChallenge`, at most one). Never another seat's pairing.
    viewerIncomingChallenges: v.array(
        v.object({
            gameId: v.string(),
            // The owning Match (issue #1645 review) — how the round-pairing
            // affordance tells its OWN Match from a stale free challenge sent
            // by the same seat. Must stay in step with
            // `ViewerIncomingChallenge`: a projected field missing here fails
            // all three event queries at runtime, invisibly to tsc.
            matchId: v.string(),
            challengerSeatIndex: v.number(),
        })
    ),
    viewerOutgoingChallenge: v.union(
        v.object({
            gameId: v.string(),
            challengedSeatIndex: v.number(),
        }),
        v.null()
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
});

/** Wire shape of a LIST row (`listOpenLimitedEvents`/`myLimitedEvents`) — a
 *  deliberately narrower view than `limitedEventViewValidator` above, carrying
 *  only what a row in the events list renders: the event's name inputs
 *  (`type`/`packSlots`), its phase (`status`/`draftCompletedAt`/`completed` —
 *  `limitedEventStatusHint`'s inputs), and enough per-seat identity to count
 *  filled seats and tell whether the viewer already holds one.
 *
 *  It is narrow so the list queries can be answered from the event row ALONE,
 *  with no `limitedSeats` read (`convex/schema.ts`): the fat fields the full
 *  view carries — every seat's Pool, its Auto-Built deck, its arrangement —
 *  are exactly the ones that would drag the payload back into a query that
 *  re-runs on every draft pick. A separate TYPE rather than the same one with
 *  nulls, so a component that reaches for a Pool on a list row fails to
 *  compile instead of silently rendering nothing. */
const limitedEventSummarySeatValidator = v.object({
    seatIndex: v.number(),
    userId: v.optional(v.string()),
    nickname: v.optional(v.string()),
    isBot: v.boolean(),
    isViewer: v.boolean(),
    /** Pool SIZE only (never its contents) — read off the event row's
     *  denormalised `poolCount`, so this costs no extra read. */
    poolCount: v.union(v.number(), v.null()),
    hasDeck: v.boolean(),
});

/** The viewer's own match record for a list row (issue #2357) — the
 *  standings module's totals for the viewer's seat, `wins`/`losses`/`draws`
 *  rather than `computeStandings`'s full `StandingsRow` (points,
 *  game-win %, opponent match-win % are the event DETAIL's Standings table's
 *  job, never a list row's — see the issue's "Out of scope"). Absent on the
 *  summary itself (not this object) whenever the event hasn't reached the
 *  play phase yet — see `viewerMatchRecordFor`. */
const limitedEventMatchRecordValidator = v.object({
    wins: v.number(),
    losses: v.number(),
    draws: v.number(),
});

export const limitedEventSummaryValidator = v.object({
    _id: v.string(),
    createdBy: v.string(),
    // Fixture handle (issue #2822), absent on every player-created event —
    // see `convex/schema.ts`. On the list row it is what the `?label=` filter
    // (`src/router.tsx`) narrows on and what
    // `limited-event-list-item.tsx` renders as `data-limited-event-label`, so
    // the `check:ui` lane can address ONE seeded event by name rather than by
    // its position in a list the deployment's own events also populate.
    label: v.optional(v.string()),
    type: eventTypeValidator,
    status: eventStatusValidator,
    seatCount: v.number(),
    packSlots: v.array(v.string()),
    draftCompletedAt: v.optional(v.number()),
    gamesFormat: gamesFormatValidator,
    // Open Decklists (issue #5386) — definite, so the list row's warning
    // before Join never re-implements the legacy default.
    openDecklists: v.boolean(),
    completed: v.boolean(),
    seatsWithDeck: v.number(),
    seats: v.array(limitedEventSummarySeatValidator),
    createdAt: v.number(),
    updatedAt: v.number(),
    // Blank (absent), never `{ wins: 0, losses: 0, draws: 0 }`, for an event
    // that never reached the play phase (issue #2357 AC) — a row with no
    // record renders nothing, not a false "0-0".
    viewerMatchRecord: v.optional(limitedEventMatchRecordValidator),
});

/** The list-row view, derived from its validator so the two can't drift. */
type LimitedEventSummary = Infer<typeof limitedEventSummaryValidator>;

// Per-sheet Draftability verdict (ADR 0059, PRD #1242 AC5) — which sheet(s),
// if any, sit below the ≥80% floor, not just the set-level boolean.
const draftableSheetInfoValidator = v.object({
    sheetName: v.string(),
    coverage: v.number(),
    passes: v.boolean(),
});

const draftableSetInfoValidator = v.object({
    setCode: v.string(),
    draftable: v.boolean(),
    missingCardCount: v.number(),
    sheets: v.array(draftableSheetInfoValidator),
    // Vintage Cube pool source (ADR 0062) — present only on the cube entry.
    isCube: v.optional(v.boolean()),
    availableCardCount: v.optional(v.number()),
});

// One Pack Source catalogue entry (issue #5385) — `PackSourceInfo` in
// `convex/limited/registry.ts`.
const packSourceInfoValidator = v.object({
    key: v.string(),
    name: v.string(),
    description: v.string(),
    featureCardId: v.union(v.string(), v.null()),
    draftOnly: v.boolean(),
    draftable: v.boolean(),
    sets: v.array(draftableSetInfoValidator),
});

// Bound on the full-table walks the one-shot backfills below do — no index can
// express "is legacy", so each walks the newest events under an explicit cap.
const MY_EVENTS_SCAN_LIMIT = 500;

// `resolveCardMeta` used to live here. It moved to `convex/limitedCardMeta.ts`
// (issue #2507) so `convex/limitedSeatStore.ts` can run the IDENTICAL
// resolution when it expands a stored `scryfallId` back into the
// `cardId`/`cardName` pair the pure engine expects — one definition, so the
// seam can never drift from the producer that wrote the row.

/** Resolves a drawn card's Scryfall id to the printed characteristics the Bot
 *  Drafter's Pick Heuristic scores on — the
 *  only place `convex/limited/botDrafter.ts` needs the card registry, kept
 *  out of that module the same way `resolveCardMeta` above is kept out of
 *  `eventLogic.ts`. Rarity comes from the exact printing (`resolveDeckCardMeta`,
 *  CR 206 — a reprint can carry a different rarity than its home set); colors
 *  and mana value come from the resolved `CardDefinition`.
 *
 *  `pips`/`producedColors` (ADR 0073) are the mana-base fix:
 *  `colors` is mana-cost-derived (CR 202.2) so a dual land, a Mox, a Signet
 *  all read `[]` there — `producedColors` (`limitedSourceColors`, issue #9334)
 *  reads what the card PRODUCES or FETCHES instead, and `pips` (`getPipCountsFromCost`)
 *  carries the coloured PIP COUNT a plain `colors` presence check can't. */
const makeCardEvalMeta =
    (resolve: ResolveCard): GetCardEvalMeta =>
    (scryfallId) => {
        const meta = resolve(scryfallId);
        if (!meta) return null;
        const def = tryGetDefinition(meta.cardId);
        if (!def) return null;
        return {
            cardId: meta.cardId,
            colors: getCardColorIdentity(def),
            manaValue: manaValue(def.manaCost),
            rarity: meta.rarity,
            pips: getPipCountsFromCost(def.manaCost),
            producedColors: limitedSourceColors(def),
            oneShotColors: oneShotSourceColors(def),
            landTypes: landTypesOf(def),
            fetch: fetchTargetsOf(def) ?? undefined,
        };
    };

/** Wires the Pick Heuristic (`convex/limited/botDrafter.ts`) AND the Pick
 *  Rating layer into `runBotAutoPicks`'s injected `ChooseBotPick` shape — the
 *  only place this module's card-registry-backed `getCardEvalMeta` meets a
 *  bot seat's actual Pool. `getPickRating` is the LAYERED lookup built once
 *  per mutation call by `loadEventPickRating` below (database override over
 *  the checked-in seed file, `convex/limited/cardRatings.ts`'s
 *  `resolveEventPickRating`) — replacing the
 *  old registry-agnostic `pickRatings.ts#getPickRatingByCardId`. A `null`
 *  from either layer falls through to the quality heuristic mapped onto the
 *  SAME rating scale (`heuristicAsRating`, ADR 0073).
 *
 *  `packsSeen` (ADR 0073) is forwarded from the engine straight
 *  into `chooseBotPick` — every bot-pick path in this module
 *  (`startLimitedEvent`, `submitPick`, `autoPickSeatTimeout`) goes through
 *  THIS adapter, so the parameter is threaded once for all three. Nothing
 *  reads it yet: Draft Signal reading is a later slice of PRD #1607.
 *
 *  `getCardProfile` (ADR 0072) is the SECOND layered lookup built
 *  once per mutation call, by `loadEventCardProfile` below — it feeds the
 *  scorer's three synergy terms (Archetype Fit, Capability Fit, Combo Edge).
 *  For a scope with no Card Profile rows (`cardCapabilities` /
 *  `cardArchetypes`) and no seed file it resolves `null`
 *  for every card and all three terms contribute exactly 0, which is ADR
 *  0072's stated "set and block environments keep working with no profiles
 *  authored at all". */
export function makeBotChoosePick(
    getPickRating: GetPickRating,
    getCardProfile: GetCardProfile,
    getCardEvalMeta: GetCardEvalMeta
): ChooseBotPick {
    return (seat, pack, packsSeen, round) =>
        chooseBotPick(pack, seat.pool ?? [], getCardEvalMeta, {
            packsSeen,
            getPickRating,
            getCardProfile,
            // The seat's persisted Draft Signal read (issue #3737); a seat
            // row without one (an event started before it existed) is an
            // empty read.
            draftSignal: {
                read: seat.draftSignal?.read ?? emptyDraftSignalRead(),
                direction: passDirection(round ?? 0),
            },
        });
}

/** The `ObservePack` every live draft path injects (issue #3737): folds a pack
 *  a seat just received into its persisted Draft Signal state with the SAME
 *  `observePack` fold the Draft Lab runs (`src/lib/limited/draftLabSignal.ts`),
 *  over the same card-facts seam (`buildSignalFacts`). Expected shares are
 *  memoised per pack source for THIS mutation only: their inputs (ratings,
 *  profiles, booster registry, frozen cube pool) are fixed for the call, and a
 *  cube derives them from its whole pool. */
export function makeObservePack(
    packSlots: readonly string[],
    cubePool: readonly string[] | undefined,
    getPickRating: GetPickRating,
    getCardProfile: GetCardProfile,
    getCardEvalMeta: GetCardEvalMeta
): ObservePack {
    const getFacts = buildSignalFacts(
        getCardEvalMeta,
        getPickRating,
        getCardProfile
    );
    const expectedBySource = new Map<string, ExpectedShares | null>();
    return (state, pack, round) => {
        const source = packSlots[round] ?? packSlots[0];
        if (!expectedBySource.has(source)) {
            expectedBySource.set(
                source,
                computeExpectedShares(
                    source,
                    getRuntimeBoosterConfig,
                    cubePool,
                    getFacts
                )
            );
        }
        return foldObservedPack(
            state,
            pack,
            round,
            passDirection(round),
            expectedBySource.get(source) ?? null,
            getFacts
        );
    };
}

/** Every `cardRatings` row of the event's DISTINCT `packSlots` scopes (scope
 *  lowercased, the `by_scope` index — never a full scan). */
async function loadScopeRatingRows(
    ctx: QueryCtx | MutationCtx,
    packSlots: readonly string[]
): Promise<SnapshotRatingRow[]> {
    const scopes = Array.from(
        new Set(packSlots.map((scope) => scope.toLowerCase()))
    );
    const rows: SnapshotRatingRow[] = [];
    for (const scope of scopes) {
        const docs = await ctx.db
            .query("cardRatings")
            .withIndex("by_scope", (q) => q.eq("scope", scope))
            .collect();
        for (const doc of docs) {
            rows.push({ scope, cardId: doc.cardId, rating: doc.rating });
        }
    }
    return rows;
}

/** Folds database `cardRatings` rows over the checked-in seed — the layered
 *  `GetPickRating` (`resolveEventPickRating`). */
function pickRatingFromRows(
    packSlots: readonly string[],
    rows: readonly SnapshotRatingRow[]
): GetPickRating {
    const dbRatings = new Map<string, number>();
    for (const row of rows) {
        dbRatings.set(`${row.scope}::${row.cardId}`, row.rating);
    }
    const getDbRating: GetDbRating = (scope, cardId) =>
        dbRatings.get(`${scope}::${cardId}`) ?? null;
    return resolveEventPickRating(packSlots, getDbRating);
}

/** Loads this event's Pick Rating layer (PRD #1296 Slice A) from the LIVE
 *  tables: every `cardRatings` row for each of the event's DISTINCT
 *  `packSlots` scopes, folded into the layered `GetPickRating` via
 *  `resolveEventPickRating`. A started Draft reads its frozen copy instead
 *  (`loadEventPickLookups`). */
export async function loadEventPickRating(
    ctx: QueryCtx | MutationCtx,
    packSlots: readonly string[]
): Promise<GetPickRating> {
    return pickRatingFromRows(
        packSlots,
        await loadScopeRatingRows(ctx, packSlots)
    );
}

/** Loads this event's Card Profile (ADR 0072; two layers since ADR 0167) from
 *  the LIVE tables — the sibling of `loadEventPickRating` above: the
 *  database rows of both layers for the event's DISTINCT `packSlots` scopes
 *  (`loadProfileLayerRows`), folded over the checked-in seed by
 *  `resolveEventCardProfile`. Capabilities reach every scope; Archetypes come
 *  from the event's scopes only. What makes the scorer's three synergy terms
 *  non-zero in a real Limited Event. */
export async function loadEventCardProfile(
    ctx: QueryCtx | MutationCtx,
    packSlots: readonly string[]
): Promise<GetCardProfile> {
    const rows = await loadProfileLayerRows(ctx, packSlots);
    return resolveEventCardProfile(packSlots, buildDbProfileLayers(rows));
}

/** Both pick lookups of one event. */
export interface EventPickLookups {
    getPickRating: GetPickRating;
    getCardProfile: GetCardProfile;
}

/** Both lookups over a frozen database layer, folded over the seed by the
 *  SAME resolvers the live path uses — so a snapshot holding the live rows
 *  answers exactly what the live path answers. */
export function pickLookupsFromSnapshot(
    packSlots: readonly string[],
    snapshot: PickLayerSnapshot
): EventPickLookups {
    return {
        getPickRating: pickRatingFromRows(packSlots, snapshot.ratings),
        getCardProfile: resolveEventCardProfile(
            packSlots,
            buildDbProfileLayers({
                capabilities: snapshot.capabilities,
                archetypes: snapshot.archetypes,
            })
        ),
    };
}

/** The pick lookups of a started event (issue #10902): its frozen
 *  `limitedPickSnapshots` row — ONE document read — when it has one, else
 *  (an event started before the snapshot existed) the live scope tables. */
export async function loadEventPickLookups(
    ctx: QueryCtx | MutationCtx,
    event: Pick<Doc<"limitedEvents">, "_id" | "packSlots">
): Promise<EventPickLookups> {
    const snapshot = await loadPickLayerSnapshot(ctx, event._id);
    if (snapshot) return pickLookupsFromSnapshot(event.packSlots, snapshot);
    return {
        getPickRating: await loadEventPickRating(ctx, event.packSlots),
        getCardProfile: await loadEventCardProfile(ctx, event.packSlots),
    };
}

/** Every id a pick lookup of this event can be asked about: each card the
 *  event can deal, as dealt (a Booster Config printing id, a cube Card ID)
 *  and as resolved to its canonical Card ID — the key the scorer looks
 *  ratings and profiles up by. */
function eventPickCardIds(
    packSlots: readonly string[],
    cubePool: readonly string[] | undefined,
    resolveCardMeta: ResolveCardMeta
): Set<string> {
    const ids = new Set<string>();
    for (const id of [...eventSheetCardIds(packSlots), ...(cubePool ?? [])]) {
        ids.add(id);
        const canonical = resolveCardMeta(id)?.cardId;
        if (canonical !== undefined) ids.add(canonical);
    }
    return ids;
}

/** Reads the live database layer, keeps the event's cards, and stores it as
 *  the event's frozen snapshot — the round-0 deal's one write of it. Returns
 *  the snapshot so round 0 picks on exactly what every later pick reads. */
async function freezePickLayerSnapshot(
    ctx: MutationCtx,
    eventId: Id<"limitedEvents">,
    packSlots: readonly string[],
    cardIds: ReadonlySet<string>
): Promise<PickLayerSnapshot> {
    const snapshot = buildPickLayerSnapshot(
        await loadScopeRatingRows(ctx, packSlots),
        await loadProfileLayerRows(ctx, packSlots),
        cardIds
    );
    await savePickLayerSnapshot(ctx, eventId, snapshot);
    return snapshot;
}

/** Resolves a drawn card's Scryfall id to the printed characteristics
 *  Auto-Build needs (issue #1115, `convex/limited/autoBuild.ts`) — the same
 *  shape as `getCardEvalMeta` above (`AutoBuildCardMeta` literally EXTENDS
 *  `CardEvalMeta`, issue #1615, so the pip/produced-colour arithmetic is
 *  shared code), plus the two builder-only facts: `isLand` (the spell /
 *  mana-source split) and `isBasicLand` (CR 205.4a — a basic is not fixing,
 *  so it can never be the evidence that unlocks a third colour). */
const makeAutoBuildCardMeta =
    (resolve: ResolveCard): GetAutoBuildCardMeta =>
    (scryfallId) => {
        const meta = resolve(scryfallId);
        if (!meta) return null;
        const def = tryGetDefinition(meta.cardId);
        if (!def) return null;
        return {
            cardId: meta.cardId,
            colors: getCardColorIdentity(def),
            manaValue: manaValue(def.manaCost),
            rarity: meta.rarity,
            pips: getPipCountsFromCost(def.manaCost),
            producedColors: limitedSourceColors(def),
            oneShotColors: oneShotSourceColors(def),
            landTypes: landTypesOf(def),
            fetch: fetchTargetsOf(def) ?? undefined,
            isLand: def.types.includes("Land"),
            isBasicLand:
                def.types.includes("Land") &&
                (def.supertypes?.includes("Basic") ?? false),
            reducesOwnCost: reducesOwnCost(def),
        };
    };

/** The three card-registry resolvers a Limited event runs on, all built from
 *  ONE set of `cardPrints` rows (Card Prints, ADR 0140, issue #4118) — a drawn
 *  print-level Scryfall id resolves to its definition, and its Rarity comes
 *  from its own row (CR 206.2), never from the print alias. */
interface EventCardResolvers {
    resolveCardMeta: ResolveCardMeta;
    getCardEvalMeta: GetCardEvalMeta;
    getAutoBuildCardMeta: GetAutoBuildCardMeta;
    /** Rarity of the exact printing a pack card was dealt as (CR 206);
     *  `undefined` when the id resolves to nothing. */
    resolveRarity: (scryfallId: string) => Rarity | undefined;
}

/** Every card id the event's Pack Sources can deal: each set's raw Booster
 *  Config sheets (a superset of what the runtime config keeps). A cube source
 *  deals Card IDs (`def.id`) and has no sheets. */
function eventSheetCardIds(packSlots: readonly string[]): string[] {
    const ids = new Set<string>();
    for (const slot of new Set(packSlots)) {
        const config = isCubeSource(slot) ? null : getBoosterConfig(slot);
        for (const sheet of Object.values(config?.sheets ?? {})) {
            for (const id of Object.keys(sheet.cards)) ids.add(id);
        }
    }
    return [...ids];
}

export async function loadEventCardResolvers(
    ctx: QueryCtx | MutationCtx,
    packSlots: readonly string[]
): Promise<EventCardResolvers> {
    const index = await loadPrintRows(ctx, eventSheetCardIds(packSlots));
    const resolve = makeResolveCardFromRows(index, resolveSheetCardMeta);
    return {
        resolveCardMeta: makeResolveCardMetaFromRows(
            index,
            resolveSheetCardMeta
        ),
        getCardEvalMeta: makeCardEvalMeta(resolve),
        getAutoBuildCardMeta: makeAutoBuildCardMeta(resolve),
        resolveRarity: (scryfallId) => resolve(scryfallId)?.rarity,
    };
}

/** The drafted Set's `ResolveBasicLand` (issue #1115): one indexed read per
 *  basic from `cardPrints` (issue #5106), none when there is no drafted Set. */
async function loadBasicLandResolver(
    ctx: QueryCtx | MutationCtx,
    setCode: string
): Promise<ResolveBasicLand> {
    const printIdsInSet =
        setCode === ""
            ? new Map<string, string>()
            : await loadPrintIdsInSet(ctx, basicLandCardIds(), setCode);
    return makeResolveBasicLand(setCode, printIdsInSet);
}

/** ONE seat's Auto-Built deck (`computeBotAutoBuiltDeck` wired with this
 *  module's registry resolvers). `null` for a seat that has
 *  none — a human seat, a seat that doesn't exist, or an event whose Pool
 *  isn't final yet.
 *
 *  EXPORTED for `convex/game.ts`'s `startPairingMatch` (issue #1645): a round
 *  Match against a bot seat must be played against the deck the SERVER derives
 *  from that seat's own drafted Pool. The projection already puts
 *  `autoBuiltDeck` on the wire for the (unrecorded) "Play vs Bots" playtest,
 *  but a pairing Match's result lands in the standings — so its opponent
 *  decklist can never come from the client. The import direction is
 *  `game.ts -> limitedEvents.ts` only; this module imports nothing from
 *  `game.ts`.
 *
 *  Reads the STORED deck. `null` while that deck is still being built; builds
 *  on demand only for a legacy event, whose decks were never requested.
 *
 *  The fallback MUST hydrate before reading the seat (issue #1646 review
 *  finding 1):
 *  `event.seats[].pool` is absent on every row `saveSeats` writes since the
 *  `limitedSeats` child-row split (`convex/limitedSeatStore.ts`) — reading
 *  the raw `event.seats` here silently evaluates every bot seat as an empty
 *  Pool and `computeBotAutoBuiltDeck` returns `null`. Same hydration idiom as
 *  `buildSeatStrengthResolver` above; the single-seat form (`hydrateSeat`) is
 *  enough here because only one seat's deck is ever read per call. */
export async function resolveSeatAutoBuiltDeck(
    ctx: QueryCtx,
    event: Doc<"limitedEvents">,
    seatIndex: number
): Promise<AutoBuiltDeck | null> {
    // The STORED deck first (issue #8896): decided once at Pool-final, so a
    // profile/rating edit since then never reaches the Match.
    if (isEventPoolFinal(autoBuildEventContext(event))) {
        const stored = await loadStoredAutoBuiltDeck(ctx, event._id, seatIndex);
        if (stored) return stored;
        // Requested but not stored yet: PENDING, never built by a reader.
        if (event.autoBuildRequestedAt !== undefined) return null;
    }
    const hydratedSeats = await hydrateSeat(ctx, event, seatIndex);
    const seat = hydratedSeats.find((s) => s.seatIndex === seatIndex);
    if (!seat) return null;
    const buildSeatDeck = await loadSeatDeckBuilder(ctx, event);
    return buildSeatDeck(seat);
}

function autoBuildEventContext(
    event: Doc<"limitedEvents">
): AutoBuildEventContext {
    return {
        type: event.type,
        status: event.status,
        draftCompletedAt: event.draftCompletedAt,
    };
}

/** Builds ONE seat's Auto-Built deck from TODAY's registry, Card Profiles and
 *  basic-land printings — `computeBotAutoBuiltDeck` with every live input
 *  loaded once. The single authority both the scheduled build
 *  (`buildAutoBuiltDecks`) and the legacy fallback of every reader go through,
 *  so a seat's deck is built the same way whichever path built it. */
async function loadSeatDeckBuilder(
    ctx: QueryCtx,
    event: Doc<"limitedEvents">
): Promise<(seat: LimitedEventSeat) => AutoBuiltDeck | null> {
    const eventContext = autoBuildEventContext(event);
    const inputs = await loadAutoBuildInputs(ctx, event);
    return (seat) =>
        computeBotAutoBuiltDeck(
            seat,
            eventContext,
            inputs.getMeta,
            inputs.resolveBasicLand,
            inputs.options
        );
}

/** Every live input Auto-Build reads, loaded once: the registry meta, the
 *  basic-land printings, Card Profiles (Capability term, ADR 0072), Pick
 *  Ratings (spell base value) and the scope's Archetype frequency (issue
 *  #9298). Shared by the Bot seats' builder and the human's on-demand one so
 *  both decks come out of the SAME builder with the SAME inputs. */
async function loadAutoBuildInputs(ctx: QueryCtx, event: Doc<"limitedEvents">) {
    const { getAutoBuildCardMeta } = await loadEventCardResolvers(
        ctx,
        event.packSlots
    );
    const resolveBasicLand = await loadBasicLandResolver(
        ctx,
        event.packSlots[0] ?? ""
    );
    const { getPickRating, getCardProfile } = await loadEventPickLookups(
        ctx,
        event
    );
    const archetypeScopeShare =
        archetypeScopeShareForPackSlots(event.packSlots, getCardProfile) ??
        undefined;
    return {
        getMeta: getAutoBuildCardMeta,
        resolveBasicLand,
        options: { getCardProfile, getPickRating, archetypeScopeShare },
    };
}

/** Delay before the first check that every requested deck was stored; each
 *  later check waits twice as long as the one before. */
const AUTO_BUILD_RECHECK_MS = 15_000;
/** Checks one request makes before giving up (15 s … 32 min, about an hour in
 *  all). A later deck submission or Drop requests the missing decks again. */
export const AUTO_BUILD_MAX_RECHECKS = 8;

/** Every auto-driven seat still OWED a stored deck: a Bot Drafter seat, or a
 *  Dropped Seat with no submitted deck (one that submitted keeps it). Empty
 *  before Pool-final. */
async function seatsOwedAutoBuiltDeck(
    ctx: QueryCtx,
    event: Doc<"limitedEvents">
): Promise<number[]> {
    if (!isEventPoolFinal(autoBuildEventContext(event))) return [];
    const autoDriven = event.seats.filter(isAutoDrivenSeat);
    if (autoDriven.length === 0) return [];
    const stored = await loadStoredAutoBuiltDecks(ctx, event._id);
    const undecided = autoDriven
        .map((s) => s.seatIndex)
        .filter((seatIndex) => !stored.has(seatIndex));
    if (undecided.length === 0) return [];
    const humanDecksBySeat = await loadHumanDecksBySeat(ctx, event._id);
    return undecided.filter((seatIndex) => !humanDecksBySeat.has(seatIndex));
}

/** Which auto-driven seats' decks are requested but not stored yet, for
 *  `computeEventCompletion`. Never any on a legacy event. */
function autoBuiltDeckPendingIn(
    event: Doc<"limitedEvents">,
    storedDecks: ReadonlyMap<number, AutoBuiltDeck>,
    humanDecksBySeat: ReadonlyMap<number, HumanDeckView>
): IsAutoBuiltDeckPending {
    return (seatIndex) =>
        event.autoBuildRequestedAt !== undefined &&
        !storedDecks.has(seatIndex) &&
        !humanDecksBySeat.has(seatIndex);
}

/** Schedules the build of every deck the event is owed, and builds none of
 *  them here: one Auto-Build is a large share of the 1 s a Convex mutation
 *  may compute for, so a whole table's never belongs to the write that made
 *  the Pool final (issue #15050).
 *
 *  Stamps `autoBuildRequestedAt` in the same transaction, which is what tells
 *  every reader "pending" from "legacy, build on demand". Asking twice is
 *  harmless: a stored deck is never rebuilt. Returns whether any deck is
 *  owed. */
async function requestAutoBuiltDecks(
    ctx: MutationCtx,
    event: Doc<"limitedEvents">,
    now: number,
    recheck = 0
): Promise<boolean> {
    const owed = await seatsOwedAutoBuiltDeck(ctx, event);
    if (owed.length === 0) return false;
    // Each recheck starts one seat further on: a chain stops at a step that
    // fails, and one seat's failure must not keep the others unbuilt.
    const first = recheck % owed.length;
    const seatIndexes = [...owed.slice(first), ...owed.slice(0, first)];
    if (event.autoBuildRequestedAt === undefined) {
        await ctx.db.patch(event._id, { autoBuildRequestedAt: now });
    }
    await ctx.scheduler.runAfter(
        0,
        internal.limitedEvents.buildAutoBuiltDecks,
        { eventId: event._id, seatIndexes }
    );
    if (recheck < AUTO_BUILD_MAX_RECHECKS) {
        await ctx.scheduler.runAfter(
            AUTO_BUILD_RECHECK_MS * 2 ** recheck,
            internal.limitedEvents.recheckAutoBuiltDecks,
            { eventId: event._id, recheck: recheck + 1 }
        );
    }
    return true;
}

/** Builds and stores the deck of the FIRST listed seat, then schedules itself
 *  for the rest: one Auto-Build per transaction, whatever the table's size.
 *  The empty list is the last step, which opens the play phase — a transaction
 *  of its own, so it never shares its budget with a build.
 *
 *  Owner rule (issue #8896): a review never changes a choice already made, so
 *  a stored deck is never rebuilt; running a step twice changes nothing. A
 *  concluded event's decks are still built, for its archive. */
export const buildAutoBuiltDecks = internalMutation({
    args: {
        eventId: v.id("limitedEvents"),
        seatIndexes: v.array(v.number()),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
        const [seatIndex, ...rest] = args.seatIndexes;
        if (seatIndex === undefined) {
            await openPlayPhaseIfReady(ctx, args.eventId, Date.now());
            return null;
        }
        const event = await ctx.db.get(args.eventId);
        if (!event) return null;
        const owed = await seatsOwedAutoBuiltDeck(ctx, event);
        if (owed.includes(seatIndex)) {
            const seats = await hydrateSeats(ctx, event, [seatIndex]);
            const buildSeatDeck = await loadSeatDeckBuilder(ctx, event);
            const seat = seats.find((s) => s.seatIndex === seatIndex);
            const deck = seat ? buildSeatDeck(seat) : null;
            // `null` only for a seat with no Pool, which a dealt event cannot
            // have: decided as an empty deck, so the table never waits on it.
            await saveAutoBuiltDeck(
                ctx,
                args.eventId,
                seatIndex,
                deck ?? { cards: [], sideboard: [], colors: [] }
            );
        }
        await ctx.scheduler.runAfter(
            0,
            internal.limitedEvents.buildAutoBuiltDecks,
            { eventId: args.eventId, seatIndexes: rest }
        );
        return null;
    },
});

/** Requests again whatever deck a lost build left missing. Convex does not
 *  retry a scheduled mutation that threw or timed out, and nobody at the table
 *  has a gesture that would. Builds nothing itself, so it cannot time out for
 *  the reason the build did. */
export const recheckAutoBuiltDecks = internalMutation({
    args: { eventId: v.id("limitedEvents"), recheck: v.number() },
    returns: v.null(),
    handler: async (ctx, args) => {
        const event = await ctx.db.get(args.eventId);
        if (!event) return null;
        const now = Date.now();
        if (await requestAutoBuiltDecks(ctx, event, now, args.recheck)) {
            return null;
        }
        // Every deck is stored: only the opening step can have been lost.
        await openPlayPhaseIfReady(ctx, args.eventId, now);
        return null;
    },
});

/** A projected Seat view (`eventProjection.ts`) plus its Auto-Built deck
 *  (issue #1115) — `extends`, not `&`, because intersecting `LimitedEventView`
 *  with a `{ seats: T[] }` override makes `seats` unsatisfiable (TS intersects
 *  the ARRAY ELEMENT types too, and the original `LimitedEventSeatView` has
 *  no `autoBuiltDeck`). */
interface SeatViewWithAutoBuild extends LimitedEventSeatView {
    autoBuiltDeck: AutoBuiltDeck | null;
}

interface EventViewWithAutoBuild extends Omit<LimitedEventView, "seats"> {
    seats: SeatViewWithAutoBuild[];
    // Viewer-scoped pending challenges (issue #1577) — injected by the query
    // shell (`projectEventForViewer`), not by the pure `projectLimitedEvent`,
    // because challenges live in the `games` table, not the event row (mirrors
    // how `autoBuiltDeck` is zipped in here rather than in `eventProjection`).
    viewerIncomingChallenges: ViewerChallenges["incoming"];
    viewerOutgoingChallenge: ViewerChallenges["outgoing"];
}

/** Every submitted `limited` Deck tied to `eventId`, keyed by `seatIndex`
 *  (issue #1116) — the DB read `projectLimitedEvent`/`computeEventCompletion`
 *  both need but can never perform themselves (project convention: pure
 *  domain functions, DB access confined to the thin mutation/query shell).
 *  Uses the `by_limitedEvent` index (`convex/schema.ts`) so this is a bounded
 *  read (at most `seatCount` <= 8 rows), never a table scan. When more than
 *  one row somehow references the same seat (nothing server-side stops a
 *  user from calling `userDecks.create` twice for the same event+seat instead
 *  of `update` — the client always avoids this via `pool-deck-builder.tsx`'s
 *  `existingDeck` lookup, but it isn't enforced), the most recently created
 *  row wins — a defensive tie-break, not an expected case. */
function reviewDeckCard(card: {
    cardId: string;
    cardName: string;
    definitionId?: string;
}): ReviewDeckCard {
    return {
        cardId: card.cardId,
        cardName: card.cardName,
        definitionId: card.definitionId,
    };
}

async function loadHumanDecksBySeat(
    ctx: QueryCtx,
    eventId: Id<"limitedEvents">
): Promise<Map<number, HumanDeckView>> {
    const rows = await ctx.db
        .query("userDecks")
        .withIndex("by_limitedEvent", (q) => q.eq("limitedEventId", eventId))
        .collect();
    const bySeat = new Map<number, HumanDeckView>();
    for (const row of [...rows].sort(
        (a, b) => b._creationTime - a._creationTime
    )) {
        if (row.limitedSeatId === undefined) continue;
        const seatIndex = Number(row.limitedSeatId);
        if (!Number.isInteger(seatIndex) || bySeat.has(seatIndex)) continue;
        bySeat.set(seatIndex, {
            // Each entry's `definitionId` rides along: a `limited` entry's
            // `cardId` is the opened PRINT (ADR 0140 §5, issue #5473), and
            // the review classifies the card by its definition.
            cards: row.cards.map(reviewDeckCard),
            sideboard: (row.sideboard ?? []).map(reviewDeckCard),
            colors: humanDeckColors(row),
        });
    }
    return bySeat;
}

/** Zips `projectLimitedEvent`'s privacy-stripped view with each bot seat's
 *  Auto-Built deck (issue #1115) — kept OUT of `eventProjection.ts` itself
 *  so that module stays a pure privacy projection with no card-registry
 *  dependency (mirrors how `resolveCardMeta`/`getCardEvalMeta` are kept out
 *  of `eventLogic.ts`/`botDrafter.ts`). Every query below routes through
 *  this instead of calling `projectLimitedEvent` directly.
 *
 *  Also the event-completion seam (issue #1116): loads every human seat's
 *  submitted Deck (`loadHumanDecksBySeat`, skipped for a still-`open` event —
 *  it can never have a final Pool, so completion is trivially `false` and the
 *  query is a pure waste of a DB read), computes `computeEventCompletion`,
 *  and threads BOTH the completion flag and the human-deck map into
 *  `projectLimitedEvent` — the single call that decides the full-disclosure
 *  reveal (`pool`/`humanDeck` of every seat, under `areOtherSeatsRevealed`). */
/** Every PENDING (`waiting`) challenge Game bound to `eventId` (issue #1577),
 *  flattened to `ChallengeGame[]` for the viewer-scoped projection. Uses the
 *  `by_limited_event` index (`convex/schema.ts`) so this is a bounded read.
 *  Only ever called for a `started` event (a challenge can't exist before the
 *  Pool is final), so the list queries over `open` events pay nothing. The
 *  challenger is the sole seated player in the waiting Game (`players[0]`). */
async function loadEventChallenges(
    ctx: QueryCtx,
    eventId: Id<"limitedEvents">
): Promise<ChallengeGame[]> {
    const games = await ctx.db
        .query("games")
        .withIndex("by_limited_event", (q) => q.eq("limitedEventId", eventId))
        .collect();
    const challenges: ChallengeGame[] = [];
    for (const game of games) {
        if (game.status !== "waiting" || !game.limitedChallenge) continue;
        const challengerUserId = game.players[0]?.id;
        if (!challengerUserId) continue;
        // `games.matchId` is optional only for pre-Match legacy rows; every
        // challenge Game (`challengeLimitedSeat`, `startPairingMatch`) inserts
        // one. Skipping a match-less row keeps `ChallengeGame.matchId` a plain
        // `string` — the value the round affordance compares the pairing's own
        // `matchId` against, which must never be undefined.
        if (!game.matchId) continue;
        challenges.push({
            gameId: game._id,
            matchId: game.matchId,
            challengerUserId,
            challengerSeatIndex: game.limitedChallenge.challengerSeatIndex,
            challengedUserId: game.limitedChallenge.challengedUserId,
            challengedSeatIndex: game.limitedChallenge.challengedSeatIndex,
        });
    }
    return challenges;
}

async function projectEventForViewer(
    ctx: QueryCtx,
    event: Doc<"limitedEvents">,
    viewerUserId: string | null,
    // Whether the viewer is an admin — threads through to
    // `projectLimitedEvent`'s admin-gated `seed`/`cubePool` (issue #1613). It
    // no longer gates another seat's pool/deck (issue #5386 removed #1583's
    // admin gate; the revelation rule is status + Open Decklists only).
    isAdmin = false
): Promise<EventViewWithAutoBuild> {
    const eventContext: AutoBuildEventContext = {
        type: event.type,
        status: event.status,
        draftCompletedAt: event.draftCompletedAt,
    };
    // How much of the seat payload this projection will actually read
    // (`convex/limitedSeatStore.ts`): the viewer's own seat always — it's the
    // only one whose Pool/pack/arrangement survives the privacy strip — plus
    // EVERY seat once the Pool is final, because `computeBotAutoBuiltDeck`
    // below needs each bot seat's Pool to derive its deck summary. While a
    // draft is still running that second clause is false, so the query that
    // re-fires on every pick loads one seat's cards instead of eight.
    const viewerSeatIndex = event.seats.find(
        (s) => viewerUserId !== null && s.userId === viewerUserId
    )?.seatIndex;
    const seats = await hydrateSeats(
        ctx,
        event,
        isEventPoolFinal(eventContext)
            ? undefined
            : viewerSeatIndex === undefined
              ? []
              : [viewerSeatIndex]
    );
    const hydrated = { ...event, seats: asDbSeats(seats) };
    // The frozen cube pool projects to an ADMIN viewer of a COMPLETED draft
    // whose Pools are revealed (`areOtherSeatsRevealed`), and to nobody else (`projectLimitedEvent`'s `cubePool` gate) — so it is
    // loaded on exactly that path (`convex/limitedCubePoolStore.ts`) rather
    // than riding along on every read of the event row. The gate is repeated
    // here rather than derived: an over-eager load would silently restore the
    // 11.7 KB per-execution cost this split exists to remove, and a mismatch
    // in the other direction is harmless (the projection re-checks and nulls
    // it). `completed` is only known after `computeEventCompletion` below, so
    // this uses the persisted `draftCompletedAt` — the same fact, available
    // earlier, and the narrower of the two.
    if (
        isAdmin &&
        event.type === "draft" &&
        event.draftCompletedAt &&
        areOtherSeatsRevealed(event.status, event.openDecklists ?? false)
    ) {
        hydrated.cubePool = await loadCubePool(ctx, event);
    }
    // Decks exist for as long as Pools do — through the play phase and past
    // the event's end (ADR 0076), not only while `status === "started"`. A
    // literal comparison here would have blanked every seat's deck (and, via
    // `computeEventCompletion`, un-completed the event) the moment the rounds
    // started.
    const humanDecksBySeat = arePoolsDealt(event.status)
        ? await loadHumanDecksBySeat(ctx, event._id)
        : new Map<number, HumanDeckView>();
    // The STORED decks (issue #8896), decided once at Pool-final: a profile
    // or rating edit since then never rewrites what this view — the live
    // event or its archive — shows.
    const storedDecks = isEventPoolFinal(eventContext)
        ? await loadStoredAutoBuiltDecks(ctx, event._id)
        : new Map<number, AutoBuiltDeck>();
    // Requested decks are only ever READ here: a missing one is pending, and
    // its seat has no deck yet. Building the missing ones in this query would
    // spend a whole table's Auto-Build on every subscriber's re-run.
    const decksRequested = event.autoBuildRequestedAt !== undefined;
    const completion = computeEventCompletion(
        event.seats,
        eventContext,
        (seatIndex) => humanDecksBySeat.has(seatIndex),
        autoBuiltDeckPendingIn(event, storedDecks, humanDecksBySeat)
    );
    const base = projectLimitedEvent(
        hydrated,
        viewerUserId,
        completion.completed,
        completion.seatsWithDeck,
        humanDecksBySeat,
        completion.hasDeckBySeat,
        isAdmin
    );
    // Pools exist only once dealt; an `open` event (the lobby list's common
    // case) has nothing to resolve, so it pays no table reads.
    const { getAutoBuildCardMeta, resolveRarity } =
        await loadEventCardResolvers(
            ctx,
            arePoolsDealt(event.status) ? event.packSlots : []
        );
    const resolveBasicLand = await loadBasicLandResolver(
        ctx,
        arePoolsDealt(event.status) ? (event.packSlots[0] ?? "") : ""
    );
    // Challenges (issue #1577) only exist once Pools do — skip the games read
    // entirely for `open` events (the lobby list's common case).
    const challenges = arePoolsDealt(event.status)
        ? await loadEventChallenges(ctx, event._id)
        : [];
    const viewerChallenges = projectViewerChallenges(challenges, viewerUserId);
    // Legacy fallback only: an event whose decks were never requested
    // builds them on demand. Card Profiles feed Auto-Build's
    // Capability term (ADR 0072), Pick Ratings its spell value; both loaded
    // only when some seat
    // actually falls back, so a stored table never pays for the scan.
    const needsFallback =
        !decksRequested &&
        isEventPoolFinal(eventContext) &&
        seats.some(
            (seat) =>
                isAutoDrivenSeat(seat) &&
                !humanDecksBySeat.has(seat.seatIndex) &&
                !storedDecks.has(seat.seatIndex)
        );
    const lookups = needsFallback
        ? await loadEventPickLookups(ctx, event)
        : undefined;
    const getCardProfile = lookups?.getCardProfile;
    const getPickRating = lookups?.getPickRating;
    const archetypeScopeShare = getCardProfile
        ? (archetypeScopeShareForPackSlots(event.packSlots, getCardProfile) ??
          undefined)
        : undefined;
    return {
        ...base,
        seats: base.seats.map((seatView, i) => {
            // A Dropped Seat that submitted a deck keeps it; only one without
            // is Auto-Built.
            const autoBuiltDeck = humanDecksBySeat.has(seatView.seatIndex)
                ? null
                : (storedDecks.get(seatView.seatIndex) ??
                  (decksRequested
                      ? null
                      : computeBotAutoBuiltDeck(
                            seats[i],
                            eventContext,
                            getAutoBuildCardMeta,
                            resolveBasicLand,
                            {
                                getCardProfile,
                                getPickRating,
                                archetypeScopeShare,
                            }
                        )));
            return {
                ...seatView,
                autoBuiltDeck,
                // Booster cards carry their printing's rarity (issue #5936)
                // so the Draft Room can list them rarest-first; `null` stays
                // `null` (another seat's pack never reaches the wire).
                currentPack: seatView.currentPack
                    ? attachPackRarity(seatView.currentPack, resolveRarity)
                    : null,
                // Bot seats have no `humanDeck`, so `projectLimitedEvent`
                // leaves `deckSummary` null for them — fill it from the
                // Auto-Built deck here (colors + counts only, still ungated).
                deckSummary:
                    seatView.deckSummary ??
                    (autoBuiltDeck
                        ? {
                              colors: autoBuiltDeck.colors,
                              maindeckCount: autoBuiltDeck.cards.length,
                              sideboardCount: autoBuiltDeck.sideboard.length,
                          }
                        : null),
            };
        }),
        viewerIncomingChallenges: viewerChallenges.incoming,
        viewerOutgoingChallenge: viewerChallenges.outgoing,
    };
}

/** Builds the `ResolveSeatStrength` a round open/cascade needs to decide its
 *  bot-vs-bot pairings — lazy and memoised, so a table with few such pairings
 *  never pays for Auto-Building the seats it doesn't need. The SAME card-value
 *  seams the Bot Drafter picks with (PRD story 50) — `getCardEvalMeta` keys on
 *  a deck-card id exactly as it does on a pack card's (`resolveDeckCardMeta`
 *  resolves a `printId` or a canonical id alike), and the layered Pick Ratings
 *  come from `loadEventPickRating`.
 *
 *  Shared by `openPlayPhaseIfReady` (round 1) and `cascadeEventRounds` (every
 *  round after it, issue #1646) — both need the identical resolver, and a
 *  divergence between the two would mean round 1's bot-vs-bot pairings and a
 *  later round's are scored on two different notions of "this bot's deck". */
async function buildSeatStrengthResolver(
    ctx: QueryCtx | MutationCtx,
    event: Doc<"limitedEvents">
): Promise<ResolveSeatStrength> {
    const { getPickRating } = await loadEventPickLookups(ctx, event);
    const { getCardEvalMeta } = await loadEventCardResolvers(
        ctx,
        event.packSlots
    );
    // The STORED decks (issue #8896): a bot's strength is its deck as decided
    // at Pool-final, never a re-build against today's profiles.
    const storedDecks = isEventPoolFinal(autoBuildEventContext(event))
        ? await loadStoredAutoBuiltDecks(ctx, event._id)
        : new Map<number, AutoBuiltDeck>();
    // Legacy fallback (an event whose Pools were final before decks were
    // stored) Auto-Builds from the seat's POOL, which no longer lives on the
    // event row (`convex/schema.ts`'s `limitedSeats`) — so it must hydrate in
    // FULL. A slim `event.seats` here would silently evaluate every bot seat
    // as an empty deck and decide the bot-vs-bot pairings on nothing at all.
    // Loaded only when some auto-driven seat has no stored deck, and each
    // fallback deck is built lazily, on its first strength question.
    // Not gated on `autoBuildRequestedAt`: rounds normally open on stored decks,
    // but a Drop can request the decks of a legacy event already playing and
    // cascade its round in the same transaction. Those results are permanent,
    // so they must never be drawn on an empty deck.
    const needsFallback = event.seats.some(
        (seat) => isAutoDrivenSeat(seat) && !storedDecks.has(seat.seatIndex)
    );
    const fallbackSeats = needsFallback ? await hydrateSeats(ctx, event) : [];
    const buildSeatDeck = needsFallback
        ? await loadSeatDeckBuilder(ctx, event)
        : () => null;
    const deckOf = (seatIndex: number): AutoBuiltDeck | null => {
        const stored = storedDecks.get(seatIndex);
        if (stored) return stored;
        const seat = fallbackSeats.find((s) => s.seatIndex === seatIndex);
        return seat ? buildSeatDeck(seat) : null;
    };
    const strengthCache = new Map<number, DeckStrength>();
    return (seatIndex) => {
        const cached = strengthCache.get(seatIndex);
        if (cached) return cached;
        const strength = evaluateDeckStrength(
            deckOf(seatIndex)?.cards ?? [],
            getCardEvalMeta,
            getPickRating
        );
        strengthCache.set(seatIndex, strength);
        return strength;
    };
}

/** Opens the event's PLAY PHASE the moment the table is ready (PRD #1628, ADR
 *  0076, issue #1644): the event flips to `playing`, round 1 is paired, and
 *  every pairing nobody can sit down and play — bot-vs-bot, and the bye on an
 *  odd table — is decided in this same transaction. If round 1 comes back
 *  ALREADY fully decided (an all-bot table has no human pairing to wait on),
 *  `cascadeEventRounds` (issue #1646) carries straight on through as many
 *  further rounds as it takes, in the SAME write — an all-bot event must never
 *  sit at "round 1 done" forever with nobody around to advance it.
 *
 *  A thin SHELL, in this module's established discipline: the whole decision
 *  lives in `convex/limited/rounds.ts`'s pure `openRound`/`advanceRoundIfComplete`,
 *  and everything here is a DB read, an injected resolver, or the single write
 *  at the end.
 *
 *  **Idempotent and self-gating.** It re-reads the row, asks `eventStatus.ts`'s
 *  PHASE PREDICATES (never a literal status comparison — ADR 0076 decision 1)
 *  whether the event is still in the draft/deckbuild phase, and re-derives
 *  completion from the database. So every call site below can simply call it
 *  after its own write: a second call once the rounds are running returns
 *  `false` without touching anything, and it can never re-pair a round that
 *  already exists.
 *
 *  Called from every path that can make `computeEventCompletion` flip — all
 *  four of them:
 *  - `userDecks.create` — the last seat submitting its deck, the headline case.
 *  - `submitPick` and `autoPickSeatTimeout` — the two draft-completing paths,
 *    which flip it when the final pick lands a Pool for humans who had already
 *    built (the continuous draft→build surface, ADR 0060, lets a seat submit a
 *    deck before the draft ends).
 *  - `startLimitedEvent` (BOTH branches) and `runAutoDrivenPicks` — with no
 *    human at the table none of the three above will ever run: Sealed deals
 *    every bot seat a Pool (each immediately Auto-Build-ready), and a Draft
 *    completes in the scheduled step that makes its last pick, or at the deal
 *    when it is short enough. Without these call sites such an event sticks
 *    in `started` with `completed: true` forever.
 *
 *  Before any of that it runs `requestAutoBuiltDecks` — the same call sites
 *  are exactly the writes that make a Pool final or drop a Seat
 *  (`leaveLimitedEvent` calls it too). While a deck is owed the table is not
 *  ready, so the phase opens from the build's own last step
 *  (`buildAutoBuiltDecks`) or, when a human's deck comes in after that, from
 *  its submission.
 *
 *  Returns whether it actually opened the phase. */
export async function openPlayPhaseIfReady(
    ctx: MutationCtx,
    eventId: Id<"limitedEvents">,
    now: number
): Promise<boolean> {
    const event = await ctx.db.get(eventId);
    if (!event) return false;
    // Every Pool-final write and every Drop flows through here: the
    // auto-driven seats' decks are decided FIRST (issue #8896), so round 1's
    // strength resolver below — and every later reader — reads stored decks.
    if (await requestAutoBuiltDecks(ctx, event, now)) return false;
    // Phase QUESTIONS, not literals: the play phase opens exactly once, out of
    // the draft/deckbuild phase — Pools dealt, rounds not yet running, event
    // not concluded.
    if (
        !arePoolsDealt(event.status) ||
        areRoundsRunning(event.status) ||
        isEventConcluded(event.status)
    ) {
        return false;
    }
    // Defensive: `pairRound` refuses a table outside `MIN_SEATS..MAX_SEATS`,
    // and a mutation that throws here would roll back the caller's own write
    // (the player's deck!). Event creation already bounds `seatCount`, so this
    // is unreachable for a well-formed row.
    if (event.seats.length < MIN_SEATS || event.seats.length > MAX_SEATS) {
        return false;
    }

    const eventContext: AutoBuildEventContext = {
        type: event.type,
        status: event.status,
        draftCompletedAt: event.draftCompletedAt,
    };
    const humanDecksBySeat = await loadHumanDecksBySeat(ctx, eventId);
    const completion = computeEventCompletion(
        event.seats,
        eventContext,
        (seatIndex) => humanDecksBySeat.has(seatIndex)
    );
    if (!completion.completed) return false;

    const seatStrength = await buildSeatStrengthResolver(ctx, event);
    const gamesFormat = resolveEventGamesFormat(event);
    const round = openRound({
        eventId,
        roundNumber: 1,
        seats: event.seats,
        previousRounds: [],
        gamesFormat,
        startedAt: now,
        roundDeadlineMinutes: event.roundDeadlineMinutes,
        seatStrength,
    });

    // Issue #1646: round 1 can come back fully decided on its own (no human
    // seat at this table at all) — cascade through it in this SAME write
    // rather than leaving the event stuck at "round 1 done, nobody to
    // advance it".
    const advance = advanceRoundIfComplete({
        eventId,
        seats: event.seats,
        rounds: [round],
        gamesFormat,
        now,
        roundDeadlineMinutes: event.roundDeadlineMinutes,
        seatStrength,
    });
    const rounds = advance.kind === "unchanged" ? [round] : advance.rounds;
    const currentRound =
        advance.kind === "unchanged" ? round.roundNumber : advance.currentRound;

    await ctx.db.patch(eventId, {
        // A status WRITE names the phase being entered — ADR 0076's explicit
        // exemption from the no-literals rule (it isn't a phase question).
        status: advance.kind === "eventFinished" ? "finished" : "playing",
        currentRound,
        rounds: asDbRounds(rounds),
        updatedAt: now,
    });
    if (advance.kind === "eventFinished") {
        await concludeEventMembers(ctx, eventId);
    }
    // Issue #1647: the tail of `rounds` is the one round that can still be
    // undecided (every round `advanceRoundIfComplete` cascades THROUGH is, by
    // construction, already complete) — a no-op when the event has no
    // configured deadline or the cascade already finished the event.
    await scheduleRoundDeadline(ctx, eventId, rounds[rounds.length - 1], now);
    return true;
}

/** Advances the event's round state once its LATEST round is fully decided
 *  (issue #1646, PRD #1628 stories 20/39-40, ADR 0076): opens the next round —
 *  pairing it against the standings so far and immediately resolving every
 *  bot-vs-bot pairing it comes back with — cascading through any number of
 *  rounds with no human pairing at all, until either a round is left with an
 *  undecided pairing or the event's last round is reached, in which case the
 *  event is finished. A thin SHELL around the pure
 *  `convex/limited/rounds.ts#advanceRoundIfComplete`: hydrates the SAME
 *  bot-strength resolver `openPlayPhaseIfReady` builds for round 1
 *  (`buildSeatStrengthResolver`) and hands the decision off — it performs NO
 *  write of its own.
 *
 *  Callers fold the result into their OWN single patch (`recordLimitedPairingResult`
 *  in `convex/game.ts`, and `openPlayPhaseIfReady` above), so the whole
 *  "record/open + cascade" step stays one read, one write on the
 *  `limitedEvents` document — the same discipline `openPlayPhaseIfReady`
 *  already followed pre-#1646, and precisely what makes two callers racing on
 *  the same event (two players finishing their pairings near-simultaneously)
 *  safe: Convex's OCC on that ONE document serializes the two mutations, and
 *  whichever commits SECOND is retried against the state the first one just
 *  wrote — so a round can never be advanced twice, and never skipped. */
export async function cascadeEventRounds(
    ctx: QueryCtx | MutationCtx,
    event: Doc<"limitedEvents">,
    rounds: readonly LimitedRound[],
    now: number
): Promise<AdvanceRoundResult> {
    const seatStrength = await buildSeatStrengthResolver(ctx, event);
    return advanceRoundIfComplete({
        eventId: event._id,
        seats: event.seats,
        rounds,
        gamesFormat: resolveEventGamesFormat(event),
        now,
        roundDeadlineMinutes: event.roundDeadlineMinutes,
        seatStrength,
    });
}

/** The viewer's own match record for a list row (issue #2357), derived from
 *  `computeStandings` — the single authority `convex/limited/standings.ts`
 *  folds every decided Pairing into — and keyed to the viewer's OWN seat, so
 *  this never re-walks Pairings itself. Reads only `event.seats`/
 *  `event.rounds`, both already embedded on the row (ADR 0076): no extra
 *  fetch, no `limitedSeats` read.
 *
 *  `undefined` (blank, not a `0-0`) whenever:
 *  - the viewer isn't seated in this event, or
 *  - the event hasn't reached the play phase yet (`areRoundsRunning`/
 *    `isEventConcluded` both false) — a Draft/Sealed/deckbuilding event has
 *    no rounds to have a record from, or
 *  - the event has NO rounds at all. The phase check alone is not enough: a
 *    creator closing a stalled deckbuilding table force-finishes it, so
 *    `isEventConcluded` goes true on an event that never paired anyone, and
 *    `computeStandings(seats, [])` would hand back a zeroed row — a `0-0` for
 *    an event that never played a round. That is the flow this close action
 *    exists to create, so the emptiness is checked on the DATA, not the
 *    status. */
export function viewerMatchRecordFor(
    event: Doc<"limitedEvents">,
    viewerUserId: string | null
): Infer<typeof limitedEventMatchRecordValidator> | undefined {
    if (viewerUserId === null) return undefined;
    if (!areRoundsRunning(event.status) && !isEventConcluded(event.status)) {
        return undefined;
    }
    if ((event.rounds ?? []).length === 0) return undefined;
    const seat = event.seats.find((s) => s.userId === viewerUserId);
    if (!seat) return undefined;
    const standings = computeStandings(event.seats, event.rounds ?? []);
    const row = standings.find((r) => r.seatIndex === seat.seatIndex);
    if (!row) return undefined;
    return {
        wins: row.matchWins,
        losses: row.matchLosses,
        draws: row.matchDraws,
    };
}

/** Projects one event for a LIST row — see `limitedEventSummaryValidator`.
 *
 *  Reads NOTHING beyond the event row itself and the (indexed, per-event)
 *  deck rows completion needs — `userDecks`, plus the stored Bot decks during
 *  deckbuild: no `limitedSeats`, no challenges, no
 *  Auto-Build. That is the whole point — these two queries scan multiple
 *  events and re-run on every write to any of them, so anything they load per
 *  event is paid once per draft pick, per subscribed client. */
export async function projectEventSummary(
    ctx: QueryCtx,
    event: Doc<"limitedEvents">,
    viewerUserId: string | null
): Promise<LimitedEventSummary> {
    const humanDecksBySeat = arePoolsDealt(event.status)
        ? await loadHumanDecksBySeat(ctx, event._id)
        : new Map<number, HumanDeckView>();
    // Read only while a deck can still be pending: requested, and the rounds,
    // which open on stored decks, not reached yet.
    const maybePending =
        event.autoBuildRequestedAt !== undefined &&
        !areRoundsRunning(event.status) &&
        !isEventConcluded(event.status);
    const completion = computeEventCompletion(
        event.seats,
        autoBuildEventContext(event),
        (seatIndex) => humanDecksBySeat.has(seatIndex),
        maybePending
            ? autoBuiltDeckPendingIn(
                  event,
                  await loadStoredAutoBuiltDecks(ctx, event._id),
                  humanDecksBySeat
              )
            : undefined
    );
    return {
        _id: event._id,
        createdBy: event.createdBy,
        label: event.label,
        type: event.type,
        status: event.status,
        seatCount: event.seatCount,
        packSlots: event.packSlots,
        draftCompletedAt: event.draftCompletedAt,
        gamesFormat: resolveEventGamesFormat(event),
        openDecklists: event.openDecklists ?? false,
        completed: completion.completed,
        seatsWithDeck: completion.seatsWithDeck,
        createdAt: event.createdAt,
        updatedAt: event.updatedAt,
        viewerMatchRecord: viewerMatchRecordFor(event, viewerUserId),
        seats: event.seats.map((seat) => ({
            seatIndex: seat.seatIndex,
            userId: seat.userId,
            nickname: seat.nickname,
            isBot: seat.isBot ?? false,
            isViewer: viewerUserId !== null && seat.userId === viewerUserId,
            // The denormalised count, never a Pool read. A legacy row written
            // before the split has no `poolCount` but still carries its Pool
            // inline, so fall back to it rather than reporting `null`.
            poolCount: seat.poolCount ?? seat.pool?.length ?? null,
            hasDeck: completion.hasDeckBySeat.has(seat.seatIndex),
        })),
    };
}

/** Builds the `TimerConfig` `startDraft`/`applyPick`/`runBotAutoPicks` accept
 *  (issue #1114) from an event's stored `timerEnabled` flag (ADR 0060 / issue
 *  #1243: replaced the fixed `timerSeconds` value), or `undefined` when the
 *  event has no timer configured — the single point deciding "is the timer on
 *  for this event" so every draft mutation below agrees. `now` is read ONCE
 *  per mutation invocation (never inside the pure engine) so every deadline
 *  stamped within the same call shares one time reference. The actual
 *  per-pick SECONDS value is no longer decided here at all — it's computed
 *  fresh per stamped pack from the descending schedule
 *  (`pickTimerSchedule.ts`), indexed by cards remaining. */
function buildTimerConfig(
    timerEnabled: boolean | undefined,
    now: number
): TimerConfig | undefined {
    return timerEnabled ? { now } : undefined;
}

/** Schedules exactly one `autoPickSeatTimeout` Auto-Pick per `updates` entry
 *  (issue #1114) — the ONLY place `ctx.scheduler.runAfter` is called for this
 *  feature. Mirrors the GRE priority-timeout pattern (CLAUDE.md): the
 *  schedule is unconditional (Convex has no cheap "cancel a scheduled job"),
 *  and `autoPickSeatTimeout` re-validates `pickSeq` when it actually fires —
 *  seq-based cancellation, not an explicit cancel call. A no-op for a
 *  timer-off event (`timerEnabled` falsy) since `updates` is always empty in
 *  that case (the pure engine never stamps a seat with no `TimerConfig`).
 *  Each entry's delay is `update.timeoutAt - now` (issue #1243: no longer
 *  a single shared `timerSeconds * 1000` for the whole event — every stamped
 *  pack can carry a different countdown length per the descending schedule).
 *  `timeoutAt` is the update's own field, NOT the seat row's displayed
 *  `pickDeadline` (issue #2278): a 1-card pack is scheduled here while
 *  rendering no countdown, so an absent Seat never strands the table on the
 *  last card of a pack. */
async function scheduleSeatTimers(
    ctx: MutationCtx,
    eventId: Id<"limitedEvents">,
    timerEnabled: boolean | undefined,
    now: number,
    updates: readonly SeatTimerUpdate[]
): Promise<void> {
    if (!timerEnabled || updates.length === 0) return;
    for (const update of updates) {
        await ctx.scheduler.runAfter(
            Math.max(0, update.timeoutAt - now),
            internal.limitedEvents.autoPickSeatTimeout,
            {
                eventId,
                seatIndex: update.seatIndex,
                expectedSeq: update.pickSeq,
            }
        );
    }
}

/** Schedules exactly one `expireRoundDeadline` firing for `round` (issue
 *  #1647), the SAME idiom as `scheduleSeatTimers` above and the GRE
 *  priority-timeout pattern (CLAUDE.md): the schedule is unconditional
 *  (Convex has no cheap "cancel a scheduled job"), and `expireRoundDeadline`
 *  re-validates the round's own completeness when it actually fires —
 *  completeness-based staleness, not an explicit cancel call. That guard
 *  alone is what makes "a rescheduled or superseded timer cannot fire twice
 *  for the same round" true: a round that already advanced through play (or
 *  through a PRIOR firing of this exact schedule) is already
 *  `isRoundComplete`, so a second firing is a no-op.
 *
 *  A no-op here — never even scheduled — when the event has no configured
 *  deadline (`round.deadlineAt` undefined, PRD story 4) or `round` is
 *  already fully decided (e.g. an all-bot round `openRound`/
 *  `advanceRoundIfComplete` resolved on the spot, or an
 *  already-`eventFinished` cascade's tail round). Exported so
 *  `convex/game.ts`'s `recordLimitedPairingResult` can schedule the newly
 *  active round the same way once its own cascade opens one. */
export async function scheduleRoundDeadline(
    ctx: MutationCtx,
    eventId: Id<"limitedEvents">,
    round: LimitedRound,
    now: number
): Promise<void> {
    if (round.deadlineAt === undefined) return;
    if (isRoundComplete(round)) return;
    await ctx.scheduler.runAfter(
        Math.max(0, round.deadlineAt - now),
        internal.limitedEvents.expireRoundDeadline,
        { eventId, roundNumber: round.roundNumber }
    );
}

// --- Queries ---------------------------------------------------------------

/** Every checked-in Draftable Set plus WHY a non-Draftable one isn't (PRD
 *  #1107 story 4) — feeds the admin create-event Pack Source picker. Any
 *  authenticated user may read it (informational, not admin-gated) so a
 *  non-admin can still see what's playable before an admin sets up an event. */
export const listLimitedDraftableSets = query({
    args: {},
    returns: v.array(draftableSetInfoValidator),
    handler: async (ctx) => {
        await getCurrentUserId(ctx);
        return listDraftableSets();
    },
});

/** The Pack Source catalogue in display order, Vintage Cube first (PRD #5383,
 *  issue #5385) — names, descriptions, Feature Cards and each source's live
 *  Draftability, for the create-event picker. */
export const listLimitedPackSources = query({
    args: {},
    returns: v.array(packSourceInfoValidator),
    handler: async (ctx) => {
        await getCurrentUserId(ctx);
        return listPackSources();
    },
});

/** Open events (still accepting Seats) — the lobby list (PRD #1107 story 7).
 *  Projected with no viewer identity: an open event has no Pools yet, so
 *  there is nothing to strip. */
export const listOpenLimitedEvents = query({
    args: {},
    returns: v.array(limitedEventSummaryValidator),
    handler: async (ctx) => {
        const userId = await getCurrentUserId(ctx);
        const events = await ctx.db
            .query("limitedEvents")
            .withIndex("by_status", (q) => q.eq("status", "open"))
            .collect();
        return Promise.all(
            events.map((event) => projectEventSummary(ctx, event, userId))
        );
    },
});

/** Every event (any status) the current user occupies a Seat in — how a
 *  player finds their way back to a started event's Pool view after leaving
 *  the lobby list (which only shows "open" events). Read through the
 *  `limitedEventMembers` index (`loadMemberEvents`), so it touches only the
 *  events the viewer sits at and re-runs only when one of THOSE is written —
 *  not on every pick anywhere, as the old 500-row table scan did.
 *
 *  Keep it projecting through `projectEventSummary`: the per-seat card
 *  payload lives in `limitedSeats` (`convex/schema.ts`) and this query reads
 *  none of it; `projectEventForViewer` here would. */
export const myLimitedEvents = query({
    args: {},
    returns: v.array(limitedEventSummaryValidator),
    handler: async (ctx) => {
        const user = await getCurrentUser(ctx);
        const userId = user._id;
        const events = await loadMemberEvents(ctx, userId);
        return Promise.all(
            events.map((event) => projectEventSummary(ctx, event, userId))
        );
    },
});

/** Every event the current user occupies a Seat in that HASN'T concluded yet
 *  (issue #2357) — the narrowed view backing the "Your Current Events"
 *  surfaces: the dashboard's Limited box and the Limited Events page's own
 *  seated-events section. Both want live re-entry points, not a scoreboard
 *  of everything the viewer has ever sat at. `/limited/events`
 *  (`myLimitedEvents`, unchanged) is where a concluded event's record lives.
 *
 *  Same membership read + `projectEventSummary` as `myLimitedEvents` above — this
 *  is a NEW query rather than a client-side filter over that one specifically
 *  so the cut is server-side (issue #2357 AC: "no component re-derives it")
 *  and so `myLimitedEvents` itself can keep returning every status: the Draft
 *  Lab's replay picker reads THAT one to list completed Drafts (most of which
 *  are concluded events) — narrowing it in place would silently empty that
 *  picker. */
export const myCurrentLimitedEvents = query({
    args: {},
    returns: v.array(limitedEventSummaryValidator),
    handler: async (ctx) => {
        const user = await getCurrentUser(ctx);
        const userId = user._id;
        const events = await loadActiveMemberEvents(ctx, userId);
        return Promise.all(
            events.map((event) => projectEventSummary(ctx, event, userId))
        );
    },
});

/** One event, projected for the current viewer — strips every other seat's
 *  Pool (PRD #1107 story 15/26, ADR 0054/0055). Returns `null` (never throws)
 *  when the id doesn't resolve — a bad id, OR the event's creator just
 *  `cancelLimitedEvent`'d it out from under a live viewer (issue #1579): this
 *  query is a single-document REACTIVE subscription (unlike the delete-preset
 *  flow, which is list-based and simply drops the row), so a viewer still on
 *  the detail page when it's deleted gets a re-push of this same query — a
 *  thrown error there has no ErrorBoundary to land in (none exists app-wide)
 *  and would hard-crash their page. `null` lets `LimitedEventDetail` render a
 *  "no longer exists" state instead. */
export const getLimitedEvent = query({
    args: { eventId: v.id("limitedEvents") },
    returns: v.union(v.null(), limitedEventViewValidator),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) return null;
        return projectEventForViewer(ctx, event, user._id, isAdminUser(user));
    },
});

/** The VIEWER's own Auto-Built deck (issue #9976): the builder the Bot seats
 *  use, run over the caller's own Pool so a human can start from it and edit
 *  the result. Authority stays server-side (ADR 0074): the seat is derived
 *  from `ctx.auth`, never from an argument, and the answer is a suggestion —
 *  nothing is saved here; the deck the player keeps goes through the normal
 *  `userDecks` write and `createGame` legality gate.
 *
 *  `null` when the caller has no Seat, the Pool is not final yet
 *  (`isEventPoolFinal`: a Draft's Pool is still growing) or the Pool is empty.
 *  Unlike a Bot seat's deck it is NOT stored: it is rebuilt from today's
 *  inputs on each call, which is what a button press wants. */
export const autoBuildMyLimitedDeck = query({
    args: { eventId: v.id("limitedEvents") },
    returns: v.union(v.null(), autoBuiltDeckValidator),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) return null;
        if (!isEventPoolFinal(autoBuildEventContext(event))) return null;
        const seatIndex = event.seats.findIndex((s) => s.userId === user._id);
        if (seatIndex === -1) return null;
        const seat = (await hydrateSeat(ctx, event, seatIndex)).find(
            (s) => s.seatIndex === seatIndex
        );
        if (!seat?.pool || seat.pool.length === 0) return null;
        const { getMeta, resolveBasicLand, options } =
            await loadAutoBuildInputs(ctx, event);
        return autoBuildDeck(seat.pool, getMeta, resolveBasicLand, options);
    },
});

// --- Mutations ---------------------------------------------------------------

/** The `packSlots` a create request stands for: its Pack Source key resolved
 *  through the catalogue (issue #5385), or the raw slots of an older client.
 *  Both or neither is a malformed request. */
function resolveCreatePackSlots(args: {
    type: LimitedEventType;
    packSource?: string;
    packSlots?: string[];
}): string[] {
    if ((args.packSource === undefined) === (args.packSlots === undefined)) {
        throw new Error("Send exactly one of packSource or packSlots.");
    }
    if (args.packSlots !== undefined) return args.packSlots;
    const source = getPackSource(args.packSource!);
    if (!source) {
        throw new Error(`Unknown Pack Source "${args.packSource}".`);
    }
    return resolvePackSlots(source, args.type);
}

/** Any authenticated user creates an event with `seatCount` Seats, the
 *  creator in the first (PRD #1107 story 1-6; the original admin gate was lifted — hosting a table is a
 *  normal player action, and the creator already owns it via `createdBy` for
 *  `startLimitedEvent`/`cancelLimitedEvent`). Every `packSlots` entry must
 *  resolve to a currently-Draftable Set — defense-in-depth behind the create
 *  dialog's picker (`listLimitedDraftableSets` is the reason surfaced there;
 *  this is the server-side gate the client can't bypass). */
export const createLimitedEvent = mutation({
    args: {
        type: eventTypeValidator,
        seatCount: v.number(),
        // Exactly one of `packSource` (a Pack Source catalogue key, issue
        // #5385 — resolved server-side into the per-pack sets below) or the
        // raw `packSlots` it resolves to.
        packSource: v.optional(v.string()),
        packSlots: v.optional(v.array(v.string())),
        sealedBoosterCount: v.optional(v.number()),
        // Per-pick timer on/off (issue #1114, PRD #1107 story 5: "configure
        // the per-pick timer, or disable it"; ADR 0060 / issue #1243
        // replaced the admin-chosen seconds value with a clear on/off — the
        // actual per-pick length always follows the Arena-like descending
        // schedule). Absent/omitted/false === disabled.
        timerEnabled: v.optional(v.boolean()),
        // Games Format of the event's round matches (PRD #1628 stories 1-2,
        // issue #1640). Omitted === the Bo3 default, so an existing client
        // that doesn't send it still creates a real-Limited-shaped event.
        gamesFormat: v.optional(gamesFormatValidator),
        // Bot difficulty of the event's vs-AI Matches (issue #6916). Omitted
        // === "expert", the lobby default.
        botDifficulty: v.optional(difficultyValidator),
        // Optional round deadline in MINUTES (PRD #1628 stories 3-4). Omitted
        // === no deadline; a relaxed table is never cut short by a timer.
        roundDeadlineMinutes: v.optional(v.number()),
        // Open Decklists (issue #5386): reveal every seat's Pool, pick order
        // and Deck to the table from the Play Phase on. Omitted === off.
        openDecklists: v.optional(v.boolean()),
    },
    returns: v.id("limitedEvents"),
    handler: async (ctx, args) => {
        const creator = await getCurrentUser(ctx);

        // Range-check the client-supplied deadline against the SAME bounds the
        // create dialog's number input uses (an unbounded number would
        // otherwise store `NaN`/`Infinity`/a negative and yield a `deadlineAt`
        // that is either instantly expired or unreachable).
        if (
            args.roundDeadlineMinutes !== undefined &&
            !isValidRoundDeadlineMinutes(args.roundDeadlineMinutes)
        ) {
            throw new Error(
                `The round deadline must be a whole number of minutes between ${MIN_ROUND_DEADLINE_MINUTES} and ${MAX_ROUND_DEADLINE_MINUTES}.`
            );
        }

        const packSlots = resolveCreatePackSlots(args);
        if (packSlots.length === 0) {
            throw new Error(
                "At least one Pack Source (Draftable Set) is required."
            );
        }
        // Validate every DISTINCT set once (issue #1246) — a 3-element Draft
        // `packSlots` is typically 3 copies of the same set, and a future
        // multi-set block draft (INV/PLS/APC) repeats none of them anyway;
        // deduping just avoids redundant registry lookups for the homogeneous
        // case without changing which lists are accepted.
        for (const setCode of new Set(packSlots)) {
            if (isCubeSource(setCode)) {
                // The Vintage Cube is a curated POOL, Draft-only (ADR 0062 §4):
                // it deliberately bypasses the per-set Draftability gate, but
                // must be rejected server-side for Sealed — `generateSealedPools`
                // has no cube path (defense-in-depth; the dialog already blocks
                // it, but the mutation must not rely on the client).
                if (args.type === "sealed") {
                    throw new Error(
                        "The Vintage Cube is Draft-only — it cannot be used for a Sealed event."
                    );
                }
                // Singleton capacity cap (ADR 0062 rev, issue: cube one-copy-max).
                // A cube is a POOL of singletons — every card exists once. Rather
                // than dealing the same card twice when the table can't be filled
                // from the implemented pool (the old with-replacement "top-up"),
                // reject an oversized config at creation. `roundCount` is the
                // pack count (`packSlots.length`, DRAFT_BOOSTER_COUNT copies of
                // the cube key). The cap lifts automatically as cube cards land.
                const roundCount = packSlots.length;
                const poolSize = cubePoolSize();
                const maxSeats = maxCubeSeats(
                    poolSize,
                    CUBE_PACK_SIZE,
                    roundCount
                );
                if (args.seatCount > maxSeats) {
                    throw new Error(
                        `The Vintage Cube's implemented pool (${poolSize} cards) supports at most ${maxSeats} seats over ${roundCount} boosters without repeating a card. Reduce the seat count to ${maxSeats} or fewer.`
                    );
                }
                continue;
            }
            if (!isDraftableSet(setCode)) {
                const config = getBoosterConfig(setCode);
                if (!config) {
                    throw new Error(
                        `Unknown set "${setCode}" — no checked-in Booster Config.`
                    );
                }
                throw new Error(
                    `Set "${setCode}" is not a Draftable Set — it has cards with no implemented definition.`
                );
            }
        }

        // The creator takes the first Seat: the usual intent, and it keeps
        // "Start now" from launching an all-Bot event the host is not in.
        // They can still leave (`leaveLimitedEvent` releases the Seat).
        const seats = assignFreeSeat(
            buildEmptySeats(args.seatCount),
            creator._id,
            creator.nickname
        );
        const now = Date.now();
        const eventId = await ctx.db.insert("limitedEvents", {
            createdBy: creator._id,
            type: args.type,
            status: "open",
            seatCount: args.seatCount,
            packSlots,
            sealedBoosterCount:
                args.sealedBoosterCount ?? DEFAULT_SEALED_BOOSTER_COUNT,
            timerEnabled: args.timerEnabled,
            // Persisted CONCRETE (never left absent to be defaulted later):
            // the tolerant `resolveGamesFormat` read exists for rows written
            // before the play phase, not as a licence for new rows to be
            // ambiguous about what the creator chose.
            gamesFormat: resolveGamesFormat(args.gamesFormat),
            botDifficulty: resolveEventBotDifficulty(args),
            roundDeadlineMinutes: args.roundDeadlineMinutes,
            // Persisted concrete, like `gamesFormat`: absence is reserved for
            // legacy rows, which the projection reads as off.
            openDecklists: args.openDecklists ?? false,
            seats: asDbSeats(seats),
            createdAt: now,
            updatedAt: now,
        });
        await syncEventMembers(ctx, eventId, seats, "open");
        await bumpActivity(ctx, creator._id, "limitedCreated", 1);
        return eventId;
    },
});

/** Any authenticated user takes the first free Seat (PRD #1107 story 7). */
export const joinLimitedEvent = mutation({
    args: { eventId: v.id("limitedEvents") },
    returns: v.null(),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) throw new Error("Event not found");
        if (!isSeatingOpen(event.status)) {
            throw new Error("This event has already started.");
        }
        const seats = assignFreeSeat(event.seats, user._id, user.nickname);
        await ctx.db.patch(args.eventId, {
            seats: asDbSeats(seats),
            updatedAt: Date.now(),
        });
        await syncEventMembers(ctx, args.eventId, seats, event.status);
        return null;
    },
});

/** An occupant leaves the event, at any phase before it concludes.
 *
 *  - **Seating open** (`isSeatingOpen`): the Seat returns to unclaimed
 *    (`releaseSeat`), so anyone — including the same user — can join it again.
 *  - **Started**: the Seat is **Dropped** (`dropSeat`, GLOSSARY.md) — it keeps
 *    its User and nickname for standings and never comes back. Whatever the
 *    table was waiting on from that Seat is resolved server-side at once:
 *    a Draft's remaining Picks go through the Bot Drafter's pick logic, in
 *    scheduled mutations (`runAutoDrivenPicks`), a missing deck counts
 *    as Auto-Built (`computeEventCompletion`), and in the Play Phase the
 *    undecided pairing concedes and the round cascades (`dropSeatInPlay`).
 *  - **Concluded** (`isEventConcluded`) or already dropped: a no-op.
 *
 *  Rejected for a caller who holds no Seat here. */
export const leaveLimitedEvent = mutation({
    args: { eventId: v.id("limitedEvents") },
    returns: v.null(),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) throw new Error("Event not found");
        if (isSeatingOpen(event.status)) {
            const seats = releaseSeat(event.seats, user._id);
            await ctx.db.patch(args.eventId, {
                seats: asDbSeats(seats),
                updatedAt: Date.now(),
            });
            await syncEventMembers(ctx, args.eventId, seats, event.status);
            return null;
        }
        const seat = event.seats.find((s) => s.userId === user._id);
        if (!seat) throw new Error("You do not have a seat in this event.");
        if (isEventConcluded(event.status) || isDroppedSeat(seat)) {
            return null;
        }

        const now = Date.now();
        await ctx.db.patch(args.eventId, {
            seats: asDbSeats(dropSeat(event.seats, user._id, now)),
            updatedAt: now,
        });
        if (isDraftUnderway(event)) {
            // No pick is made here (issue #15273): when the last human leaves,
            // what remains is the whole table's Draft.
            await scheduleAutoDrivenPicks(ctx, args.eventId);
            return null;
        }
        // Deckbuild: the dropped Seat now counts as holding a deck, which may
        // be the last thing the table waited on. Self-gating otherwise.
        await openPlayPhaseIfReady(ctx, args.eventId, now);
        const after = await ctx.db.get(args.eventId);
        if (after && areRoundsRunning(after.status)) {
            await concedeDroppedPairingsInPlay(ctx, after, now);
        }
        return null;
    },
});

/** A Draft whose picks are being made: dealt, not completed, not closed. False
 *  during the table intro (issue #9167), when no pack exists yet: running the
 *  pick loop then would stamp `draftRound` and end the intro with every pack
 *  empty. `endDraftIntro` deals to a Seat dropped by then as auto-driven. */
function isDraftUnderway(event: Doc<"limitedEvents">): boolean {
    return (
        event.type === "draft" &&
        areDraftPicksLegal(event.status) &&
        event.draftCompletedAt === undefined &&
        !isDraftIntroPending(event)
    );
}

/** Picks one mutation makes for auto-driven Seats when no human pick paces
 *  them (issue #15273). Above the 28 that a round's deal already causes at a
 *  full table with one human (its 7 Bots pick 1, 2 … 7 times before every pack
 *  is waiting on the human), so that table never needs a second step. */
export const AUTO_DRIVEN_PICKS_PER_STEP = 32;

/** Delay of the spare `runAutoDrivenPicks` chain. Convex does not retry a
 *  scheduled mutation that failed, and a table with no human left has nobody
 *  to notice; long enough for the first chain to have ended. */
const AUTO_DRIVEN_PICKS_RETRY_MS = 60_000;

/** Hands an auto-driven Seat's pending picks to scheduled mutations. */
async function scheduleAutoDrivenPicks(
    ctx: MutationCtx,
    eventId: Id<"limitedEvents">
): Promise<void> {
    for (const delayMs of [0, AUTO_DRIVEN_PICKS_RETRY_MS]) {
        await ctx.scheduler.runAfter(
            delayMs,
            internal.limitedEvents.runAutoDrivenPicks,
            { eventId }
        );
    }
}

/** Makes up to `AUTO_DRIVEN_PICKS_PER_STEP` of the picks no player will make
 *  (a Bot Drafter's, a Dropped Seat's), then schedules itself for the rest, so
 *  the table never waits on them and no transaction plays a whole Draft. The
 *  state alone decides what is left: running a step twice, or beside another
 *  chain, makes no pick twice. Same transaction shape as `submitPick`. */
export const runAutoDrivenPicks = internalMutation({
    args: { eventId: v.id("limitedEvents") },
    returns: v.null(),
    handler: async (ctx, args) => {
        const event = await ctx.db.get(args.eventId);
        if (!event || !isDraftUnderway(event)) return null;
        if (event.seed === undefined) {
            throw new Error(
                "This event has no RNG seed — it wasn't started via startLimitedEvent."
            );
        }
        const now = Date.now();
        const hydratedSeats = await hydrateSeats(ctx, event);
        // The spare chain usually finds nothing left: a write would re-run
        // every subscription on the event for no change.
        if (!hydratedSeats.some(owesAutoPick)) return null;
        const cubePool = await loadCubePool(ctx, event);
        const { getPickRating, getCardProfile } = await loadEventPickLookups(
            ctx,
            event
        );
        const cardResolvers = await loadEventCardResolvers(
            ctx,
            event.packSlots
        );
        const afterPicks = runBotAutoPicks(
            hydratedSeats,
            event.draftRound ?? 0,
            event.draftPacksRemaining ?? event.seats.length,
            event.packSlots,
            event.seed,
            getRuntimeBoosterConfig,
            cardResolvers.resolveCardMeta,
            makeBotChoosePick(
                getPickRating,
                getCardProfile,
                cardResolvers.getCardEvalMeta
            ),
            false,
            buildTimerConfig(event.timerEnabled, now),
            cubePool,
            makeObservePack(
                event.packSlots,
                cubePool,
                getPickRating,
                getCardProfile,
                cardResolvers.getCardEvalMeta
            ),
            AUTO_DRIVEN_PICKS_PER_STEP
        );
        await saveSeats(ctx, event._id, afterPicks.seats, {
            draftRound: afterPicks.draftRound,
            draftPacksRemaining: afterPicks.draftPacksRemaining,
            updatedAt: now,
            ...(afterPicks.completed ? { draftCompletedAt: now } : {}),
        });
        await scheduleSeatTimers(
            ctx,
            event._id,
            event.timerEnabled,
            now,
            afterPicks.timerUpdates
        );
        if (afterPicks.picksPending) {
            await ctx.scheduler.runAfter(
                0,
                internal.limitedEvents.runAutoDrivenPicks,
                { eventId: args.eventId }
            );
            return null;
        }
        // The Draft may have just completed: requests the owed decks.
        await openPlayPhaseIfReady(ctx, args.eventId, now);
        return null;
    },
});

/** Play Phase half of a Drop: concedes every undecided pairing of a Dropped
 *  Seat (`concedeDroppedPairings`), finishes the Match bound behind each one
 *  so the opponent is free to start their next pairing
 *  (`finishTimedOutPairingMatch`, the deadline's release path), and cascades
 *  the rounds exactly as a recorded result does. One read, one write on the
 *  event document. Later rounds need nothing here: `openRound` concedes a
 *  Dropped Seat's pairing the moment it exists. */
async function concedeDroppedPairingsInPlay(
    ctx: MutationCtx,
    event: Doc<"limitedEvents">,
    now: number
): Promise<void> {
    const rounds = event.rounds ?? [];
    const conceded = concedeDroppedPairings({
        rounds,
        seats: event.seats,
        gamesFormat: resolveEventGamesFormat(event),
    });
    for (const [r, round] of conceded.entries()) {
        for (const [p, pairing] of round.pairings.entries()) {
            if (pairing.matchId === undefined) continue;
            if (rounds[r].pairings[p].result !== undefined) continue;
            if (pairing.result?.source !== "concession") continue;
            const match = await ctx.db.get(pairing.matchId as Id<"matches">);
            if (match)
                await finishTimedOutPairingMatch(ctx, match, pairing, now);
        }
    }

    let advance: AdvanceRoundResult = { kind: "unchanged" };
    try {
        advance = await cascadeEventRounds(ctx, event, conceded, now);
    } catch (err) {
        console.error(
            `leaveLimitedEvent: cascadeEventRounds failed for event ${event._id} — the concessions were recorded without advancing the round`,
            err
        );
    }
    const finalRounds =
        advance.kind === "unchanged" ? conceded : advance.rounds;
    await ctx.db.patch(event._id, {
        rounds: asDbRounds(finalRounds),
        ...(advance.kind === "unchanged"
            ? {}
            : { currentRound: advance.currentRound }),
        ...(advance.kind === "eventFinished" ? { status: "finished" } : {}),
        updatedAt: now,
    });
    if (advance.kind === "eventFinished") {
        await concludeEventMembers(ctx, event._id);
    }
    if (advance.kind === "roundOpened") {
        await scheduleRoundDeadline(
            ctx,
            event._id,
            finalRounds[finalRounds.length - 1],
            now
        );
    }
}

/** The event's creator closes the event — the ONE manual creator action, for
 *  the whole life of the event (issue #2357, extending issue #1579's
 *  OPEN-only cancel). What it does depends on the phase, asked through
 *  `eventStatus.ts`'s named predicates (ADR 0076) rather than a literal
 *  status comparison:
 *
 *  - **Seating still open** (`isSeatingOpen`): unchanged from #1579 — a hard
 *    delete of the event row plus its seat rows, same as an admin's preset
 *    delete (`decks.deletePreset`). Nothing has been dealt yet, so there's
 *    nothing worth archiving. Removing the row drops it from
 *    `listOpenLimitedEvents` (by_status index) and every occupant's
 *    `myLimitedEvents` reactively.
 *  - **Already concluded** (`isEventConcluded`): a no-op, not an error — a
 *    second close (a race between two clicks, or a creator revisiting a
 *    naturally-finished event) must never throw. The union gains no new
 *    member for this: a force-closed event is `finished`, indistinguishable
 *    from one that reached it by the last Round resolving.
 *  - **Otherwise** (started/drafting/playing): force-finishes. Pools,
 *    submitted and Auto-Built decks, Rounds, Pairings and their recorded
 *    results all survive untouched — only `status` flips to the terminal
 *    value. Standings are derived at read time (`convex/limited/
 *    standings.ts`), so a force-closed event simply reports the results it
 *    actually has; an undecided Pairing is never retroactively assigned a
 *    winner.
 *
 *  Rejected for anyone but the creator, at every phase. */
export const cancelLimitedEvent = mutation({
    args: { eventId: v.id("limitedEvents") },
    returns: v.null(),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) throw new Error("Event not found");
        if (event.createdBy !== user._id) {
            throw new Error("Only the event's creator can close it.");
        }
        if (isEventConcluded(event.status)) {
            // Idempotent no-op (issue #2357 AC) — already closed, whether by
            // this action or by the last Round resolving on its own.
            return null;
        }
        if (isSeatingOpen(event.status)) {
            // An open event has no Pools, so there is normally nothing to
            // clean up — but delete unconditionally rather than assume it,
            // since an orphaned `limitedSeats` row would be unreachable
            // forever.
            await deleteSeats(ctx, args.eventId);
            // Same "delete unconditionally rather than assume" discipline for
            // the cube pool row — a no-op for an event that never started.
            await deleteCubePool(ctx, args.eventId);
            await deletePickLayerSnapshot(ctx, args.eventId);
            await ctx.db.delete(args.eventId);
            await bumpActivity(ctx, event.createdBy, "limitedCreated", -1);
            return null;
        }
        // Started/drafting/playing: force-finish in place. Every other field
        // (seats, rounds, pools) is left exactly as it stands — only the
        // terminal status is written.
        await ctx.db.patch(args.eventId, {
            status: "finished",
            updatedAt: Date.now(),
        });
        await concludeEventMembers(ctx, args.eventId);
        return null;
    },
});

/** Seconds of table intro between "Start" and the first pick (issue #9167). */
export const DRAFT_COUNTDOWN_SECONDS = 12;

/** Deals round 0, lets every Bot seat pick, stamps the human seats' pick
 *  deadlines from `now` and schedules their Auto-Picks. The one body behind
 *  an immediate start and the end of the table-intro countdown, so both stamp
 *  deadlines identically. `patch` carries whatever else the caller persists
 *  in the same write (status/seed on an immediate start, nothing after the
 *  countdown). */
async function dealDraftRound0(
    ctx: MutationCtx,
    eventId: Id<"limitedEvents">,
    packSlots: readonly string[],
    seats: LimitedEventSeat[],
    opts: {
        seed: number;
        timerEnabled: boolean | undefined;
        now: number;
        patch: Partial<Omit<Doc<"limitedEvents">, "_id" | "seats">>;
    }
): Promise<void> {
    const { seed, timerEnabled, now } = opts;
    const timerConfig = buildTimerConfig(timerEnabled, now);
    const cardResolvers = await loadEventCardResolvers(ctx, packSlots);
    // The cube pool is FROZEN here, once, and persisted on the event
    // (ADR 0062): every later round is dealt from THIS array, never from a
    // `buildCubePool()` re-read.
    const cubePool = packSlots.some(isCubeSource) ? buildCubePool() : undefined;
    // The pick lookups' database layer is frozen here too (issue #10902):
    // round 0 picks on the stored snapshot, as every later pick will.
    const { getPickRating, getCardProfile } = pickLookupsFromSnapshot(
        packSlots,
        await freezePickLayerSnapshot(
            ctx,
            eventId,
            packSlots,
            eventPickCardIds(packSlots, cubePool, cardResolvers.resolveCardMeta)
        )
    );
    const botChoosePick = makeBotChoosePick(
        getPickRating,
        getCardProfile,
        cardResolvers.getCardEvalMeta
    );
    const observePack = makeObservePack(
        packSlots,
        cubePool,
        getPickRating,
        getCardProfile,
        cardResolvers.getCardEvalMeta
    );
    const dealt = startDraft(
        seats,
        packSlots,
        seed,
        getRuntimeBoosterConfig,
        cardResolvers.resolveCardMeta,
        timerConfig,
        cubePool,
        botChoosePick,
        observePack
    );
    const afterBots = runBotAutoPicks(
        dealt.seats,
        dealt.draftRound,
        dealt.draftPacksRemaining,
        packSlots,
        seed,
        getRuntimeBoosterConfig,
        cardResolvers.resolveCardMeta,
        botChoosePick,
        false,
        timerConfig,
        cubePool,
        observePack,
        AUTO_DRIVEN_PICKS_PER_STEP
    );
    // The frozen pool goes in its own row, not on the event
    // (`convex/limitedCubePoolStore.ts`).
    if (cubePool) await saveCubePool(ctx, eventId, cubePool);
    await saveSeats(ctx, eventId, afterBots.seats, {
        ...opts.patch,
        draftRound: afterBots.draftRound,
        draftPacksRemaining: afterBots.draftPacksRemaining,
        updatedAt: now,
        ...(afterBots.completed ? { draftCompletedAt: now } : {}),
    });
    await scheduleSeatTimers(ctx, eventId, timerEnabled, now, [
        ...dealt.timerUpdates,
        ...afterBots.timerUpdates,
    ]);
    // Only a table with no human left has more: the rest of its whole Draft,
    // whose last step requests the decks. One short enough to end right here
    // requests them now; self-gating, so a no-op for any other table.
    if (afterBots.picksPending) await scheduleAutoDrivenPicks(ctx, eventId);
    else await openPlayPhaseIfReady(ctx, eventId, now);
}

/** An event whose table-intro countdown has not yet dealt round 0 (issue
 *  #9167): started, a `draftStartsAt` stamped, no `draftRound` yet. */
function isDraftIntroPending(event: Doc<"limitedEvents">): boolean {
    return (
        event.type === "draft" &&
        event.status === "started" &&
        event.draftStartsAt !== undefined &&
        event.draftRound === undefined &&
        event.seed !== undefined
    );
}

/** Ends the intro at `startsAt`: deals round 0 and lets the Bots pick. */
async function endDraftIntro(
    ctx: MutationCtx,
    event: Doc<"limitedEvents">,
    startsAt: number
): Promise<void> {
    const seats = await hydrateSeats(ctx, event);
    await dealDraftRound0(ctx, event._id, event.packSlots, seats, {
        seed: event.seed!,
        timerEnabled: event.timerEnabled,
        now: startsAt,
        patch: { draftStartsAt: startsAt },
    });
}

/** Scheduled at `draftStartsAt` by `startLimitedEvent`. A no-op when "Start
 *  now" (or a cancel) got there first — the state, not the schedule, decides. */
export const beginDraft = internalMutation({
    args: { eventId: v.id("limitedEvents") },
    returns: v.null(),
    handler: async (ctx, args) => {
        const event = await ctx.db.get(args.eventId);
        if (!event || !isDraftIntroPending(event)) return null;
        await endDraftIntro(ctx, event, event.draftStartsAt!);
        return null;
    },
});

/** "Start now" (issue #9167): the creator skips the rest of the intro. Host
 *  only — with 2+ humans the table must not be hurried by a guest. Round-0
 *  deadlines are stamped from this instant, which is `draftStartsAt` moved
 *  to now. */
export const startDraftNow = mutation({
    args: { eventId: v.id("limitedEvents") },
    returns: v.null(),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) throw new Error("Event not found");
        if (event.createdBy !== user._id) {
            throw new Error("Only the event's creator can start it now.");
        }
        // Idempotent: a double Space press or a race with the scheduled
        // `beginDraft` finds the draft already begun.
        if (!isDraftIntroPending(event)) return null;
        await endDraftIntro(ctx, event, Date.now());
        return null;
    },
});

/** The event's creator starts it (PRD #1107 story 1). Sealed: every
 *  still-empty Seat becomes a Bot Drafter (story 8), then every Seat's Pool
 *  is dealt in full (story 17, ADR 0055). Draft: every still-empty Seat ALSO
 *  becomes a Bot Drafter (issue #1113 — this is what closes the "solo draft,
 *  1 human + 7 bots" primary use case, PRD #1107 story 9); round 0's boosters
 *  are dealt to every Seat's `currentPack` (issue #1112, PRD #1107 stories
 *  10-12), and every bot seat's pending pick is immediately resolved via
 *  `runBotAutoPicks` so the draft never deadlocks waiting on a seat nobody
 *  drives (PRD #1107 story 27: picks happen server-side, no client needed).
 *  Both paths use a fresh `seed` stored on the event row so either is
 *  reproducible/replayable. */
export const startLimitedEvent = mutation({
    args: {
        eventId: v.id("limitedEvents"),
        /** Draft only: open with the table-intro countdown (issue #9167). */
        withCountdown: v.optional(v.boolean()),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) throw new Error("Event not found");
        if (event.createdBy !== user._id) {
            throw new Error("Only the event's creator can start it.");
        }
        if (!isSeatingOpen(event.status)) {
            throw new Error("This event has already started.");
        }

        if (event.type === "draft") {
            const seed = freshSeed();
            // Seat order is randomized BEFORE the bots fill in: `assignFreeSeat`
            // seats every human at the first free index, so without this the
            // humans always sit at 0..n-1 and are permanently upstream of the
            // same bot neighbours (seat order IS the passing order,
            // `passDirection`). Shuffling first also keeps each bot's
            // name drawn in step with its FINAL seatIndex.
            const seats = fillBotSeats(
                randomizeSeatOrder(event.seats, seed),
                seed
            );
            const now = Date.now();
            // The seat split is final only here: with 2+ humans the Pick
            // Timer is forced on, and the result is PERSISTED below so every
            // later draft mutation reading `event.timerEnabled` agrees.
            const timerEnabled = effectiveDraftTimerEnabled(
                event.timerEnabled,
                seats
            );
            const seatPatch = {
                status: "started" as const,
                seed,
                ...(timerEnabled !== undefined ? { timerEnabled } : {}),
                scorerVersion: SCORER_VERSION,
            };
            // Table intro (issue #9167): with a human to watch it, nothing is
            // dealt and no Bot picks until `draftStartsAt`. Round-0 deadlines
            // are stamped from that instant by `beginDraft`, so the intro never
            // eats a pick's time. An all-Bot table has nobody to wait for.
            if (args.withCountdown && seats.some((s) => !isAutoDrivenSeat(s))) {
                const draftStartsAt = now + DRAFT_COUNTDOWN_SECONDS * 1000;
                await saveSeats(ctx, args.eventId, seats, {
                    ...seatPatch,
                    draftStartsAt,
                    updatedAt: now,
                });
                await ctx.scheduler.runAt(
                    draftStartsAt,
                    internal.limitedEvents.beginDraft,
                    { eventId: args.eventId }
                );
                return null;
            }
            await dealDraftRound0(ctx, args.eventId, event.packSlots, seats, {
                seed,
                timerEnabled,
                now,
                patch: seatPatch,
            });
            return null;
        }

        const seed = freshSeed();
        const seats = fillBotSeats(event.seats, seed);
        const rng = makeRng(seed);
        const now = Date.now();
        const cardResolvers = await loadEventCardResolvers(
            ctx,
            event.packSlots
        );
        const seededSeats = generateSealedPools(
            seats,
            event.packSlots,
            event.sealedBoosterCount ?? DEFAULT_SEALED_BOOSTER_COUNT,
            getRuntimeBoosterConfig,
            cardResolvers.resolveCardMeta,
            rng
        );

        await saveSeats(ctx, args.eventId, seededSeats, {
            status: "started",
            seed,
            scorerVersion: SCORER_VERSION,
            updatedAt: now,
        });
        // Same all-bot case as the draft branch above: dealing the Pools makes
        // every bot seat deck-ready immediately, so an all-bot Sealed table is
        // complete the instant it starts. No-op for a table with a human seat.
        await openPlayPhaseIfReady(ctx, args.eventId, now);
        return null;
    },
});

/** Persists one Pool Arrangement edit for the CALLER's own Seat (ADR 0060,
 *  issue #1247) — a Maindeck/Sideboard toggle and/or a manual Mana-Value
 *  column override for the card at `poolIndex`. `seatIndex` is derived
 *  server-side from `userId`, exactly like `submitPick` below, so a user can
 *  only rearrange their own Pool. `poolIndex` is bounds-checked against the
 *  seat's ACTUAL Pool length — the one piece of trust a client-supplied
 *  index needs, since nothing else about it can be validated against a
 *  fixed shape (unlike `pickId`, no separate authoritative list to check
 *  membership against). Column-override DRAG is wired by issue #1248; this
 *  mutation already accepts `column` so that later change needs no API
 *  change, only a new caller.
 *
 *  What gets PERSISTED is the namespaced Card Pin map —
 *  `upsertPoolArrangementEntry` emits `pins` and never the deprecated `column`
 *  field, so each entry an active seat touches migrates itself (ADR 0075 §5,
 *  issue #1621).
 *
 *  The `column` ARG carries the FULL Column id vocabulary since issue #1624
 *  (`mv:6`, `color:R`, `type:creature`, `custom:combo`), alongside the legacy
 *  `number`/`"lands"` shape every draft-time Pool caller still speaks. It had
 *  to widen: the deckbuilder's Grouping control makes colour/type Columns
 *  live drop targets, and an arg that can only express `mv` turned every such
 *  drop into a silent no-op at the call site — a highlighted, drag-accepting,
 *  dead affordance. */
export const setPoolArrangementEntry = mutation({
    args: {
        eventId: v.id("limitedEvents"),
        poolIndex: v.number(),
        sideboard: v.optional(v.boolean()),
        // The Column to pin into, in EITHER vocabulary (issue #1624 — see
        // `ArrangementPatch.column`): a namespaced Column id (`mv:6`,
        // `color:R`, `type:creature`, `custom:combo`) records THAT
        // namespace's Card Pin, while a legacy number or the literal
        // "lands" (issue #1573) still normalises into `mv`. `null`
        // explicitly clears the `mv` override back to auto;
        // `undefined`/omitted leaves every existing Pin untouched.
        //
        // `v.string()` rather than an enumerated union because the id space
        // is open by construction — `custom:<slug>` names a user-created
        // Column. The narrowing is done where it belongs, in
        // `upsertPoolArrangementEntry`: an id with no recognised namespace
        // is not a pin target and records nothing (fail-closed), so a
        // forged/garbage string can never land in the Arrangement.
        column: v.optional(v.union(v.number(), v.string(), v.null())),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) throw new Error("Event not found");
        const seatIndex = event.seats.findIndex((s) => s.userId === user._id);
        if (seatIndex === -1) {
            throw new Error("You do not have a Seat in this event.");
        }
        // Only the caller's own seat is loaded: an arrangement edit reads and
        // writes exactly one seat's payload, and this fires on every drag in
        // the pool builder.
        const seats = await hydrateSeats(ctx, event, [seatIndex]);
        const seat = seats[seatIndex];
        const poolSize = seat.pool?.length ?? 0;
        if (
            !Number.isInteger(args.poolIndex) ||
            args.poolIndex < 0 ||
            args.poolIndex >= poolSize
        ) {
            throw new Error("poolIndex is out of range for this seat's Pool.");
        }

        const nextArrangement = upsertPoolArrangementEntry(
            seat.poolArrangement ?? [],
            {
                poolIndex: args.poolIndex,
                sideboard: args.sideboard,
                column: args.column,
            }
        );
        await saveSeatPayload(
            ctx,
            event,
            seatIndex,
            { poolArrangement: nextArrangement },
            { updatedAt: Date.now() }
        );
        return null;
    },
});

/** Sets or clears the CALLER's own Seat's Selected Card (ADR 0060, issue
 *  #1248) — a single-click SELECTION within the seat's current Booster,
 *  never a commit (that's `submitPick`/the Pick gestures). `seatIndex` is
 *  derived server-side from `userId` — never taken from the client — so a
 *  user can only select within their own pack, mirroring `submitPick`'s
 *  ownership discipline. `pickId: null` explicitly clears the selection (a
 *  card can be deselected, or superseded by selecting a different one — the
 *  mutation always simply overwrites, never toggles). A non-null `pickId`
 *  must actually be present in the seat's `currentPack` — the same
 *  membership check `applyPick` does for a real Pick — so a stale/forged
 *  `pickId` from a previous pack can never be recorded as "selected". */
export const selectDraftPick = mutation({
    args: {
        eventId: v.id("limitedEvents"),
        pickId: v.union(v.string(), v.null()),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) throw new Error("Event not found");
        if (event.type !== "draft") {
            throw new Error("This event is not a Draft.");
        }
        const seatIndex = event.seats.findIndex((s) => s.userId === user._id);
        if (seatIndex === -1) {
            throw new Error("You do not have a Seat in this event.");
        }
        // Only the caller's own seat is loaded — the membership check below is
        // the sole reason this mutation needs any card data at all, and it
        // fires on every click in a Booster.
        const seats = await hydrateSeats(ctx, event, [seatIndex]);
        const seat = seats[seatIndex];
        if (
            args.pickId !== null &&
            !(seat.currentPack ?? []).some((c) => c.pickId === args.pickId)
        ) {
            throw new Error("That card is not in your current pack.");
        }

        // A selection writes ONE ~100-byte row of its own and touches the
        // event document not at all (`limitedSelections`, `convex/schema.ts`).
        // It used to rewrite the whole event row, which re-executed every open
        // `getLimitedEvent` subscription on the table — eight seats clicking
        // around a booster invalidating each other's board for state none of
        // them can see, and every click contending with every pick for the
        // same document.
        //
        // `updatedAt` is deliberately NOT bumped: it exists to order and
        // display real event activity, and bumping it would reintroduce the
        // event-row write this change exists to remove. A tentative click is
        // not activity.
        await saveSelection(ctx, event._id, seatIndex, args.pickId);
        return null;
    },
});

/** Submits a Pick for the CALLER's own Seat (issue #1112, PRD #1107 stories
 *  10-13). `seatIndex` is derived server-side from `userId` — never taken
 *  from the client — so a user can only pick from their own seat's current
 *  pack; `applyPick` re-validates `pickId` membership regardless. */
export const submitPick = mutation({
    args: { eventId: v.id("limitedEvents"), pickId: v.string() },
    returns: v.null(),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) throw new Error("Event not found");
        if (event.type !== "draft") {
            throw new Error("This event is not a Draft.");
        }
        if (!areDraftPicksLegal(event.status)) {
            throw new Error("This event has not started yet.");
        }
        if (isDraftIntroPending(event)) {
            throw new Error("The draft has not begun yet.");
        }
        if (event.draftCompletedAt !== undefined) {
            throw new Error("The draft has already finished.");
        }
        if (event.seed === undefined) {
            throw new Error(
                "This event has no RNG seed — it wasn't started via startLimitedEvent."
            );
        }
        const seatIndex = event.seats.findIndex((s) => s.userId === user._id);
        if (seatIndex === -1) {
            throw new Error("You do not have a Seat in this event.");
        }
        // Its packs stay on the Seat until a scheduled step picks from them.
        if (isDroppedSeat(event.seats[seatIndex])) {
            throw new Error("You dropped from this event.");
        }

        // FULL hydration: the pure engine passes packs between seats, so it
        // needs every seat's payload — a narrowed load would read another
        // seat's missing pack as an empty one.
        const hydratedSeats = await hydrateSeats(ctx, event);
        // The frozen cube pool, loaded ONLY for a cube draft: this pick may be
        // the one that empties the round and deals the next, and that deal
        // must slice the same shuffle round 0 came from (ADR 0062). Which pick
        // it will be is not knowable before `applyPick` runs — the bot
        // auto-picks below can empty several packs in one transaction — so a
        // cube draft loads it on every pick. Every NON-cube draft, and every
        // other reader of the event row, now pays nothing for it at all.
        const cubePool = await loadCubePool(ctx, event);

        const now = Date.now();
        const timerConfig = buildTimerConfig(event.timerEnabled, now);
        // Built BEFORE `applyPick` (not just for the bot auto-picks below):
        // `applyPick` itself calls `assignFreshPack` for every seat that
        // receives a pack this turn — the pass target, the picker's own
        // dequeued pack, or a whole round advance — and each of those needs
        // its Default Pick stamped too (ADR 0095, issue #2271).
        const { getPickRating, getCardProfile } = await loadEventPickLookups(
            ctx,
            event
        );
        const cardResolvers = await loadEventCardResolvers(
            ctx,
            event.packSlots
        );
        const botChoosePick = makeBotChoosePick(
            getPickRating,
            getCardProfile,
            cardResolvers.getCardEvalMeta
        );
        const observePack = makeObservePack(
            event.packSlots,
            cubePool,
            getPickRating,
            getCardProfile,
            cardResolvers.getCardEvalMeta
        );
        const result = applyPick(
            hydratedSeats,
            event.draftRound ?? 0,
            event.draftPacksRemaining ?? event.seats.length,
            event.packSlots,
            seatIndex,
            args.pickId,
            event.seed,
            getRuntimeBoosterConfig,
            cardResolvers.resolveCardMeta,
            timerConfig,
            cubePool,
            botChoosePick,
            observePack
        );
        // A hand-made Pick is the gesture that proves the seat is back at the
        // table (ADR 0095) — clears every Unattended Pick mark this seat was
        // carrying, regardless of what THIS pick itself was resolved from
        // (always a real human choice here, `submitPick` is never how a
        // timeout resolves).
        result.seats = clearUnattendedPicks(result.seats, seatIndex);

        // The human's pick can pass a pack straight onto a bot seat, or empty
        // the round and deal a fresh one into every seat including bots
        // (issue #1113) — resolve every such pending bot pick immediately so
        // the draft never stalls on a seat nobody drives (PRD #1107 story
        // 27). A no-op when no bot seat currently holds a pack.
        const afterBots = runBotAutoPicks(
            result.seats,
            result.draftRound,
            result.draftPacksRemaining,
            event.packSlots,
            event.seed,
            getRuntimeBoosterConfig,
            cardResolvers.resolveCardMeta,
            botChoosePick,
            result.completed,
            timerConfig,
            cubePool,
            observePack
        );

        await saveSeats(ctx, args.eventId, afterBots.seats, {
            draftRound: afterBots.draftRound,
            draftPacksRemaining: afterBots.draftPacksRemaining,
            updatedAt: now,
            ...(afterBots.completed ? { draftCompletedAt: now } : {}),
        });
        // The human's own pick just superseded any Auto-Pick schedule that
        // was pending for THIS seat (its pickSeq only advances here if it
        // dequeued a new pack — see `assignFreshPack`); a stale schedule from
        // before this call self-invalidates via the seq guard in
        // `autoPickSeatTimeout`, so nothing needs cancelling here — only the
        // freshly-created deadlines from this call need a NEW schedule.
        await scheduleSeatTimers(ctx, args.eventId, event.timerEnabled, now, [
            ...result.timerUpdates,
            ...afterBots.timerUpdates,
        ]);
        // The final pick can complete the table outright when every human had
        // already built off their growing Pool (ADR 0060's continuous
        // draft→build surface) — self-gating, so a no-op otherwise.
        await openPlayPhaseIfReady(ctx, args.eventId, now);
        return null;
    },
});

/** One-shot backfill for the `limitedSeats` split (`convex/schema.ts`): moves
 *  every already-stored event's inline seat payload into child rows.
 *
 *  Not strictly required for correctness — `ensureSeatsMigrated` read-repairs
 *  a legacy row the first time anything writes to it, and every read path
 *  tolerates the inline shape — but a row nobody writes to would stay fat
 *  forever, and a fat row is exactly what the list queries scan. Run once per
 *  deployment after deploying:
 *
 *      bunx convex run limitedEvents:migrateSeatPayload '{}'
 *
 *  Idempotent: an already-split event is detected by `eventHasInlinePayload`
 *  and
 *  skipped without a write, so re-running is free and safe. `limit` bounds one
 *  invocation's transaction; the returned `remaining` says whether to run it
 *  again. */
export const migrateSeatPayload = internalMutation({
    args: { limit: v.optional(v.number()) },
    returns: v.object({ migrated: v.number(), remaining: v.number() }),
    handler: async (ctx, args) => {
        const limit = args.limit ?? 25;
        // Bounded like `myLimitedEvents`' scan: a backfill has no index to
        // narrow by (there is no "is legacy" field to index), so it walks the
        // table under an explicit cap rather than an unbounded `collect`.
        const events = await ctx.db
            .query("limitedEvents")
            .take(MY_EVENTS_SCAN_LIMIT);
        let migrated = 0;
        let remaining = 0;
        for (const event of events) {
            if (!eventHasInlinePayload(event)) continue;
            if (migrated >= limit) {
                remaining++;
                continue;
            }
            await ensureSeatsMigrated(ctx, event);
            migrated++;
        }
        return { migrated, remaining };
    },
});

/** Bound on the full-table scan the intern backfill does — `limitedSeats` has
 *  no "is legacy" field to index, so it walks the table under an explicit cap
 *  exactly as `migrateSeatPayload` walks `limitedEvents`. Eight rows per
 *  event, so this covers the same order of events as `MY_EVENTS_SCAN_LIMIT`. */
const SEAT_ROW_SCAN_LIMIT = 4000;

/** One-shot backfill for the card-payload intern (`convex/schema.ts`, issue
 *  #2507): rewrites every `limitedSeats` row that still stores `cardId` /
 *  `cardName` beside the `scryfallId` they are derived from.
 *
 *  Not required for correctness — the seam reads a legacy row's own values in
 *  preference to a fresh resolve, and `saveSeats` read-repairs any row it
 *  writes to — but a finished event's rows are never written to again, and
 *  those are precisely the rows that sit in the table costing read bytes.
 *
 *      bunx convex run --prod limitedEvents:migrateSeatCardPayload '{}'
 *
 *  Idempotent: an already-interned row fails `seatRowNeedsInterning` and is
 *  skipped without a write, so a second run reports `migrated: 0` and writes
 *  nothing. `limit` bounds one invocation's transaction; the returned
 *  `remaining` says whether to run it again. */
export const migrateSeatCardPayload = internalMutation({
    args: { limit: v.optional(v.number()) },
    returns: v.object({ migrated: v.number(), remaining: v.number() }),
    handler: async (ctx, args) => {
        const limit = args.limit ?? 200;
        const rows = await ctx.db
            .query("limitedSeats")
            .take(SEAT_ROW_SCAN_LIMIT);
        let migrated = 0;
        let remaining = 0;
        for (const row of rows) {
            if (!seatRowNeedsInterning(row)) continue;
            if (migrated >= limit) {
                remaining++;
                continue;
            }
            await internSeatRow(ctx, row);
            migrated++;
        }
        return { migrated, remaining };
    },
});

/** One-shot backfill for the `limitedSelections` split (`convex/schema.ts`):
 *  moves every seat's inline `selectedPickId` into its own row and clears the
 *  inline copy.
 *
 *  Unlike the other two backfills in this file this one is time-sensitive, and
 *  should be run IMMEDIATELY after deploying rather than at leisure: reads
 *  prefer a selection row and fall back to the inline copy, but writes no
 *  longer emit an inline copy at all (`toStoredSeat`,
 *  `convex/limitedSeatStore.ts`) — so a pick landing on an un-migrated event
 *  in the window between deploy and backfill drops that event's pending
 *  selections. They are tentative, never-committed clicks that a player can
 *  simply make again, which is why the window is acceptable at all; it is not
 *  acceptable to leave open.
 *
 *      bunx convex run --prod limitedEvents:migrateSelections '{}'
 *
 *  Idempotent: a seat with no inline selection is skipped, and an existing
 *  selection row is left alone (it is by definition fresher than the inline
 *  copy it replaced). */
export const migrateSelections = internalMutation({
    args: { limit: v.optional(v.number()) },
    returns: v.object({ migrated: v.number(), remaining: v.number() }),
    handler: async (ctx, args) => {
        const limit = args.limit ?? 25;
        const events = await ctx.db
            .query("limitedEvents")
            .take(MY_EVENTS_SCAN_LIMIT);
        let migrated = 0;
        let remaining = 0;
        for (const event of events) {
            if (!event.seats.some((s) => s.selectedPickId !== undefined)) {
                continue;
            }
            if (migrated >= limit) {
                remaining++;
                continue;
            }
            for (const seat of event.seats) {
                if (seat.selectedPickId === undefined) continue;
                const existing = await ctx.db
                    .query("limitedSelections")
                    .withIndex("by_event", (q) =>
                        q
                            .eq("eventId", event._id)
                            .eq("seatIndex", seat.seatIndex)
                    )
                    .unique();
                if (existing) continue;
                await saveSelection(
                    ctx,
                    event._id,
                    seat.seatIndex,
                    seat.selectedPickId
                );
            }
            await ctx.db.patch(event._id, {
                seats: event.seats.map((seat) => {
                    const slim = { ...seat };
                    delete slim.selectedPickId;
                    return slim;
                }),
            });
            migrated++;
        }
        return { migrated, remaining };
    },
});

/** One-shot backfill for the `limitedCubePools` split (`convex/schema.ts`):
 *  moves every already-stored cube event's inline `cubePool` into its child
 *  row and clears the inline copy.
 *
 *  Not required for correctness — `loadCubePool` folds an inline copy in when
 *  no child row exists — but an un-migrated row stays 11.7 KB fatter forever,
 *  and that fat row is what every pick, click and open subscription re-reads.
 *  Run once per deployment after deploying:
 *
 *      bunx convex run --prod limitedEvents:migrateCubePool '{}'
 *
 *  Idempotent: an event with no inline pool is skipped without a write.
 *  `limit` bounds one invocation's transaction; the returned `remaining` says
 *  whether to run it again. */
export const migrateCubePool = internalMutation({
    args: { limit: v.optional(v.number()) },
    returns: v.object({ migrated: v.number(), remaining: v.number() }),
    handler: async (ctx, args) => {
        const limit = args.limit ?? 25;
        // Same bounded walk as `migrateSeatPayload`: no index can express "is
        // legacy", so the scan is capped explicitly.
        const events = await ctx.db
            .query("limitedEvents")
            .take(MY_EVENTS_SCAN_LIMIT);
        let migrated = 0;
        let remaining = 0;
        for (const event of events) {
            if (event.cubePool === undefined) continue;
            if (migrated >= limit) {
                remaining++;
                continue;
            }
            await saveCubePool(ctx, event._id, event.cubePool);
            // Clearing the inline copy is the whole point — the child row
            // alone is not a saving while the event row still carries it.
            await ctx.db.patch(event._id, { cubePool: undefined });
            migrated++;
        }
        return { migrated, remaining };
    },
});

/** One-shot backfill for the `limitedEventMembers` index (`convex/schema.ts`,
 *  issue #6076): writes the membership rows of every event created before the
 *  index existed. Time-sensitive: until it runs, `myLimitedEvents` /
 *  `myCurrentLimitedEvents` do not list those older events. Run IMMEDIATELY
 *  after deploying, repeating with the returned `cursor` until `isDone`:
 *
 *      bunx convex run --prod limitedEvents:migrateEventMembers '{}'
 *
 *  Paginated over the whole table (not the `MY_EVENTS_SCAN_LIMIT` cap): every
 *  event a User was ever seated in belongs on `/limited/events`. Idempotent —
 *  `syncEventMembers` writes nothing for an event already in step. */
export const migrateEventMembers = internalMutation({
    args: {
        cursor: v.optional(v.union(v.string(), v.null())),
        limit: v.optional(v.number()),
    },
    returns: v.object({
        synced: v.number(),
        cursor: v.string(),
        isDone: v.boolean(),
    }),
    handler: async (ctx, args) => {
        const page = await ctx.db.query("limitedEvents").paginate({
            cursor: args.cursor ?? null,
            numItems: args.limit ?? 100,
        });
        for (const event of page.page) {
            await syncEventMembers(ctx, event._id, event.seats, event.status);
        }
        return {
            synced: page.page.length,
            cursor: page.continueCursor,
            isDone: page.isDone,
        };
    },
});

/** One-shot backfill of `limitedEventMembers.active` (`convex/schema.ts`):
 *  flags every membership row written before the field from its event's
 *  status, so `myCurrentLimitedEvents` stops reading the User's concluded
 *  events. Not required for correctness — an unflagged row is read and its
 *  event's status re-checked — only for cost. Run once per deployment after
 *  deploying, again while `remaining` is above zero:
 *
 *      bunx convex run --prod limitedEvents:backfillEventMemberActive '{}'
 *
 *  Idempotent: a row already flagged is never rewritten. `limit` bounds one
 *  invocation's writes. */
export const backfillEventMemberActive = internalMutation({
    args: { limit: v.optional(v.number()) },
    returns: v.object({ flagged: v.number(), remaining: v.number() }),
    handler: async (ctx, args) =>
        backfillMemberActiveStep(ctx, args.limit ?? 200),
});

/** Auto-Pick timeout (issue #1114, PRD #1107 stories 5, 14, 16, 27): fires
 *  when a human seat's per-pick timer expires. `internalMutation` — reachable
 *  ONLY via `ctx.scheduler.runAfter` (scheduled by `startLimitedEvent` /
 *  `submitPick` / this mutation itself), never by any client-facing API —
 *  which is what makes "a client can't force an Auto-Pick on another seat"
 *  true by construction: there is no public mutation a client could call to
 *  reach this path for an arbitrary seat.
 *
 *  `expectedSeq` is the seat's `pickSeq` AT SCHEDULING TIME. If the live
 *  value no longer matches — the human already picked, or a previous
 *  Auto-Pick already resolved this exact schedule — `resolveAutoPickTimeout`
 *  returns `null` and this is a no-op (the seq-based cancellation guard,
 *  since Convex has no cheap "cancel a scheduled job" primitive to reach for
 *  instead). Otherwise it picks with the SAME `chooseBotPick` a real Bot
 *  Drafter seat uses (never randomly) and advances the queue exactly like a
 *  human `submitPick` — including resolving any bot picks the Auto-Pick
 *  itself unblocks and scheduling fresh timeouts for whichever human seat(s)
 *  just received a new pack. */
export const autoPickSeatTimeout = internalMutation({
    args: {
        eventId: v.id("limitedEvents"),
        seatIndex: v.number(),
        expectedSeq: v.number(),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
        const event = await ctx.db.get(args.eventId);
        if (!event) return null;
        if (event.type !== "draft" || !areDraftPicksLegal(event.status)) {
            return null;
        }
        if (event.draftCompletedAt !== undefined) return null;
        if (event.seed === undefined || !event.timerEnabled) {
            return null;
        }

        // Cheap seq pre-check against the event row's slim seat, BEFORE any
        // payload is loaded. `resolveAutoPickTimeout` re-checks the same thing
        // (it stays the authority — this is not a second rule, it's the same
        // one asked early); most firings are stale schedules, and a stale one
        // should cost a single small read, not eight Pools.
        const slimSeat = event.seats[args.seatIndex];
        if (!slimSeat || isAutoDrivenSeat(slimSeat)) return null;
        if ((slimSeat.pickSeq ?? 0) !== args.expectedSeq) return null;

        const hydratedSeats = await hydrateSeats(ctx, event);
        // Same reasoning as `submitPick`: an Auto-Pick can be the pick that
        // empties the round, so a cube draft loads its frozen pool here too.
        const cubePool = await loadCubePool(ctx, event);
        const { getPickRating, getCardProfile } = await loadEventPickLookups(
            ctx,
            event
        );
        const cardResolvers = await loadEventCardResolvers(
            ctx,
            event.packSlots
        );
        const botChoosePick = makeBotChoosePick(
            getPickRating,
            getCardProfile,
            cardResolvers.getCardEvalMeta
        );
        const observePack = makeObservePack(
            event.packSlots,
            cubePool,
            getPickRating,
            getCardProfile,
            cardResolvers.getCardEvalMeta
        );
        const resolution = resolveAutoPickTimeout(
            hydratedSeats,
            args.seatIndex,
            args.expectedSeq,
            botChoosePick,
            event.draftRound ?? 0
        );
        if (resolution === null) return null; // stale schedule — no-op

        const now = Date.now();
        const timerConfig = buildTimerConfig(event.timerEnabled, now);
        // The Pool index this pick is ABOUT to occupy — `applyPick` always
        // appends one entry to the picking seat's `pool` (ADR 0095: this is
        // what an Unattended Pick's mark ends up pointing at).
        const poolIndexBeforePick =
            hydratedSeats[args.seatIndex].pool?.length ?? 0;
        const result = applyPick(
            hydratedSeats,
            event.draftRound ?? 0,
            event.draftPacksRemaining ?? event.seats.length,
            event.packSlots,
            args.seatIndex,
            resolution.pickId,
            event.seed,
            getRuntimeBoosterConfig,
            cardResolvers.resolveCardMeta,
            timerConfig,
            cubePool,
            botChoosePick,
            observePack
        );
        // An Auto-Pick resolved from anything but a Selected Card is an
        // Unattended Pick (ADR 0095) — mark the Pool index it just produced.
        if (resolution.unattended) {
            result.seats = markUnattendedPick(
                result.seats,
                args.seatIndex,
                poolIndexBeforePick
            );
        }
        const afterBots = runBotAutoPicks(
            result.seats,
            result.draftRound,
            result.draftPacksRemaining,
            event.packSlots,
            event.seed,
            getRuntimeBoosterConfig,
            cardResolvers.resolveCardMeta,
            botChoosePick,
            result.completed,
            timerConfig,
            cubePool,
            observePack
        );

        await saveSeats(ctx, args.eventId, afterBots.seats, {
            draftRound: afterBots.draftRound,
            draftPacksRemaining: afterBots.draftPacksRemaining,
            updatedAt: now,
            ...(afterBots.completed ? { draftCompletedAt: now } : {}),
        });
        await scheduleSeatTimers(ctx, args.eventId, event.timerEnabled, now, [
            ...result.timerUpdates,
            ...afterBots.timerUpdates,
        ]);
        // Same completion seam as `submitPick` — an Auto-Picked final pick
        // finishes the table just as a human's does.
        await openPlayPhaseIfReady(ctx, args.eventId, now);
        return null;
    },
});

/** Which of a bound Match's two seats actually showed up for it (issue #1647
 *  review finding 1) — `players[0]` is `match.limitedPairing.seatA` (the
 *  starter, `startPairingMatch`) and is therefore ALWAYS present; `players[1]`
 *  (`match.limitedPairing.seatB`) joins the row only once `joinGame`
 *  completes it (a human opponent) or immediately (a bot opponent, both
 *  seats inserted in one `startPairingMatch` call). Building this is the
 *  `expireRoundDeadline`-only DB read `resolveExpiredRound` (`rounds.ts`)
 *  must never perform itself — the SAME injection discipline as
 *  `buildSeatStrengthResolver`. */
function buildPairingPresenceResolver(
    boundMatches: ReadonlyMap<string, Doc<"matches">>
): ResolvePairingPresence {
    return (matchId) => {
        const match = boundMatches.get(matchId);
        const link = match?.limitedPairing;
        if (!match || !link) return new Set<number>();
        const present = new Set<number>([link.seatA]);
        if (match.players.length > 1) present.add(link.seatB);
        return present;
    };
}

/** Finishes a pairing's bound Match to match the round deadline's own verdict
 *  (issue #1647 review finding 2). `expireRoundDeadline` closes the PAIRING
 *  via `resolveExpiredRound`, but that leaves the Match it was bound to
 *  untouched — an active (`waiting`/`pregame`/`playing`/`sideboarding`) Match
 *  keeps the single-active-Match guard (`findActiveMatchForUser`,
 *  `convex/matches.ts`) locking the timed-out seat(s) out of their OWN next
 *  round pairing until they manually concede a now-meaningless Match (which
 *  `recordPlayedPairing` would then refuse anyway — the pairing is already
 *  decided). `pairing.result` (just written by `resolveExpiredRound`) is
 *  already the standings' source of truth; this only translates it into the
 *  Match's OWN seat order — `match.limitedPairing.seatA` is `players[0]`,
 *  NOT necessarily the pairing's own `seatA` (the starter may be either side,
 *  `convex/limited/pairingMatch.ts`'s own note) — so the Match stops being
 *  "active". Never a second recording of the standings result: that already
 *  happened via the pairing's own `result`, this mutation never calls
 *  `recordPlayedPairing`. */
async function finishTimedOutPairingMatch(
    ctx: MutationCtx,
    match: Doc<"matches">,
    pairing: LimitedPairing,
    now: number
): Promise<void> {
    if (match.status === "finished") return; // already finished — idempotent
    const result = pairing.result;
    const link = match.limitedPairing;
    if (!result || !link) return;
    const winnerSeat =
        result.winsA > result.winsB
            ? pairing.seatA
            : result.winsB > result.winsA
              ? (pairing.seatB ?? null)
              : null; // double loss — no winner
    const winnerId =
        winnerSeat === null
            ? undefined
            : winnerSeat === link.seatA
              ? match.players[0]?.id
              : match.players[1]?.id;
    await ctx.db.patch(match._id, {
        status: "finished",
        winner: winnerId,
        updatedAt: now,
    });
}

/** Round deadline expiry (PRD #1628 stories 3/32-35, ADR 0076, issue #1647):
 *  fires when a round's configured deadline elapses. `internalMutation` —
 *  reachable ONLY via `ctx.scheduler.runAfter` (scheduled by
 *  `openPlayPhaseIfReady` / `recordLimitedPairingResult`'s
 *  `scheduleRoundDeadline` call, or this mutation itself when its own cascade
 *  opens a further round), never by any client-facing API — the same
 *  "authorize by construction" idiom as `autoPickSeatTimeout`: there is no
 *  public mutation a client could call to force-expire an arbitrary event's
 *  round.
 *
 *  Staleness/idempotency (issue #1647 AC "a rescheduled or superseded timer
 *  cannot fire twice for the same round") is `isRoundComplete`, not a
 *  seq/generation counter: a round's `deadlineAt` is stamped once by
 *  `openRound` and never changes, so "the round I was scheduled for is
 *  already fully decided" — by a normal played result racing the deadline, OR
 *  by an earlier firing of this exact schedule — is the one guard this needs,
 *  checked BOTH before closing anything (cheap no-op) and, structurally,
 *  by `resolveExpiredRound` itself (never rewrites an already-decided
 *  pairing).
 *
 *  Closing (`resolveExpiredRound`, `convex/limited/rounds.ts`) and advancing
 *  (`cascadeEventRounds`, the SAME shell `recordLimitedPairingResult` uses)
 *  land in the SAME `ctx.db.patch` below — the identical one-read/one-write
 *  OCC discipline `recordLimitedPairingResult` (`convex/game.ts`, issue
 *  #1646) uses, so the round this closes advances exactly like one a human
 *  finished by actually playing it. Advancing is wrapped in its own try/catch
 *  (issue #1647 review finding 3, mirroring #1646 review finding 2): this
 *  runs inside the transaction that just closed the timeout results, and an
 *  uncaught `advanceRoundIfComplete` throw would roll that patch back AND
 *  consume this schedule's only firing (a failed scheduled mutation is never
 *  re-run) — permanently wedging the round, strictly worse than the played
 *  path's graceful degradation. */
export const expireRoundDeadline = internalMutation({
    args: {
        eventId: v.id("limitedEvents"),
        roundNumber: v.number(),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
        const event = await ctx.db.get(args.eventId);
        if (!event) return null;
        // Phase QUESTION, not a literal (ADR 0076): the event may have
        // finished (or, in principle, been reset) since this was scheduled.
        if (!areRoundsRunning(event.status)) return null;

        const rounds = event.rounds ?? [];
        const round = rounds.find((r) => r.roundNumber === args.roundNumber);
        if (!round) return null;
        if (round.deadlineAt === undefined) return null; // no deadline configured — never auto-closes (story 4)
        if (isRoundComplete(round)) return null; // already decided — a played result, or a prior firing of this schedule

        const now = Date.now();
        if (round.deadlineAt > now) return null; // defensive: not actually due yet

        const gamesFormat = resolveEventGamesFormat(event);

        // Issue #1647 review finding 1: every undecided pairing that has a
        // bound Match is a candidate `resolveExpiredRound` needs a presence
        // answer for (a bye/bot-vs-bot pairing never carries a `matchId`, so
        // this is exactly the pairing set that can possibly need one) —
        // fetched ONCE, up front, so the pure resolver stays a sync lookup.
        const boundMatches = new Map<string, Doc<"matches">>();
        for (const pairing of round.pairings) {
            if (pairing.result !== undefined) continue;
            if (pairing.matchId === undefined) continue;
            const match = await ctx.db.get(pairing.matchId as Id<"matches">);
            if (match) boundMatches.set(pairing.matchId, match);
        }

        const expiredRounds = resolveExpiredRound({
            rounds,
            roundNumber: args.roundNumber,
            seats: event.seats,
            gamesFormat,
            now,
            resolvePresence: buildPairingPresenceResolver(boundMatches),
        });

        // Issue #1647 review finding 2: release every seat this expiry just
        // decided — finish the bound Match behind each pairing
        // `resolveExpiredRound` just closed, so the single-active-Match guard
        // stops seeing it and the seat can start its round N+1 pairing.
        const closedRound = expiredRounds.find(
            (r) => r.roundNumber === args.roundNumber
        );
        if (closedRound) {
            for (const pairing of closedRound.pairings) {
                if (pairing.matchId === undefined) continue;
                if (pairing.result?.source !== "timeout") continue;
                const match = boundMatches.get(pairing.matchId);
                if (!match) continue;
                await finishTimedOutPairingMatch(ctx, match, pairing, now);
            }
        }

        let advance: AdvanceRoundResult = { kind: "unchanged" };
        try {
            advance = await cascadeEventRounds(ctx, event, expiredRounds, now);
        } catch (err) {
            console.error(
                `expireRoundDeadline: cascadeEventRounds failed for event ${event._id} round ${args.roundNumber} — the timeout results were recorded without advancing the round`,
                err
            );
        }
        const finalRounds =
            advance.kind === "unchanged" ? expiredRounds : advance.rounds;

        await ctx.db.patch(args.eventId, {
            rounds: asDbRounds(finalRounds),
            ...(advance.kind === "unchanged"
                ? {}
                : { currentRound: advance.currentRound }),
            ...(advance.kind === "eventFinished" ? { status: "finished" } : {}),
            updatedAt: now,
        });
        if (advance.kind === "eventFinished") {
            await concludeEventMembers(ctx, args.eventId);
        }

        if (advance.kind === "roundOpened") {
            try {
                await scheduleRoundDeadline(
                    ctx,
                    args.eventId,
                    finalRounds[finalRounds.length - 1],
                    now
                );
            } catch (err) {
                console.error(
                    `expireRoundDeadline: scheduleRoundDeadline failed for event ${event._id} — the newly opened round has no deadline schedule`,
                    err
                );
            }
        }
        return null;
    },
});

/** Re-runs the round cascade for an event whose LATEST round is already fully
 *  decided but which never advanced — the RECOVERY entry point the play phase
 *  was missing.
 *
 *  Every normal path cascades in the same write that decides a round
 *  (`openPlayPhaseIfReady`, `recordLimitedPairingResult`, `expireRoundDeadline`),
 *  so in steady state this mutation is a no-op. It exists because those three
 *  are the ONLY things that ever advance a round, and each of them can leave a
 *  complete round un-advanced:
 *
 *  - `recordLimitedPairingResult` and `expireRoundDeadline` deliberately
 *    swallow a `cascadeEventRounds` throw (recording the result matters more
 *    than advancing, and an uncaught throw would roll the result back) — after
 *    which nothing ever retried, and the event was stuck for good.
 *  - A round decided by code that predates the cascade (issue #1646) is in the
 *    same state, with no live pairing left to re-trigger it.
 *
 *  A stuck event is unreachable by every other entry point BY CONSTRUCTION:
 *  `openPlayPhaseIfReady` self-gates on `!areRoundsRunning` (the event is
 *  already `playing`), `recordLimitedPairingResult` needs an undecided human
 *  pairing (there is none), and `expireRoundDeadline` returns early on both a
 *  missing `deadlineAt` and an already-complete round. Hence a dedicated one.
 *
 *  Safe to call from anywhere, at any frequency: `advanceRoundIfComplete` is a
 *  pure, idempotent DECISION over `rounds`, and this shell adds only the gates
 *  every other caller applies. Two clients nudging at once serialize on the
 *  event document's OCC exactly as two players finishing pairings do, so a
 *  round can be neither advanced twice nor skipped. Returns whether it actually
 *  moved the event, so a caller can avoid re-nudging in a loop. */
export const nudgeEventRounds = mutation({
    args: { eventId: v.id("limitedEvents") },
    returns: v.boolean(),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const event = await ctx.db.get(args.eventId);
        if (!event) throw new Error("Event not found");
        // Seat-holders only. The cascade is deterministic and unforgeable
        // (every result it writes is derived from the event's own seed), so
        // this is not a security boundary — it is the same "you must be at
        // this table" rule every other event mutation applies, and it keeps a
        // passer-by from driving another table's rounds.
        if (!event.seats.some((seat) => seat.userId === user._id)) {
            throw new Error("You do not have a Seat in this event.");
        }
        // Phase QUESTION, not a literal (ADR 0076): only a running event has
        // rounds to advance.
        if (!areRoundsRunning(event.status)) return false;

        const rounds = event.rounds ?? [];
        const now = Date.now();
        const advance = await cascadeEventRounds(ctx, event, rounds, now);
        if (advance.kind === "unchanged") return false;

        await ctx.db.patch(args.eventId, {
            rounds: asDbRounds(advance.rounds),
            currentRound: advance.currentRound,
            ...(advance.kind === "eventFinished" ? { status: "finished" } : {}),
            updatedAt: now,
        });
        if (advance.kind === "eventFinished") {
            await concludeEventMembers(ctx, args.eventId);
        }
        if (advance.kind === "roundOpened") {
            await scheduleRoundDeadline(
                ctx,
                args.eventId,
                advance.rounds[advance.rounds.length - 1],
                now
            );
        }
        return true;
    },
});
