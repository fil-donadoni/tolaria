import { createContext, useContext } from "react";
import type { Id } from "@convex/_generated/dataModel";
import type { Phase } from "@convex/gre/types";
import type { EmblemInstance } from "@convex/cards/types";
import type { ContinuousEffect } from "@convex/gre/continuousEffects";
import type { TargetPreventionShield } from "@convex/gre/state/declarations";
import type { PlayerRestriction } from "@convex/gre/state";
import type { TickClock } from "@convex/matchClock";
import type { MatchScore } from "~/lib/seat-match-score";
import type { TurnControlNotice } from "~/lib/turn-control";
import type { FeedbackSnapshot } from "~/lib/feedback-sequence";
import type {
    CardInstance,
    Combat,
    GameOver,
    MulliganState,
    PassUntilActionIntent,
    PendingActivation,
    PendingCast,
    PendingChoice,
    PendingTarget,
    Player,
    RevealNotification,
    StackItem,
} from "~/types/game";

type GameContext = {
    gameId: Id<"games">;
    playerId: string;
    /** CR 724.5 (ADR 0181) — another player makes this board's seat's
     *  decisions this turn: the board is watched, not played. Absent on
     *  providers with no Turn Control (tests, Manual). */
    actingLocked?: boolean;
    activePlayerId: string;
    priorityPlayerId: string;
    phase: Phase;
    /** DISPLAY turn counter — the ACTIVE PLAYER's own turn count
     *  (`PlayerState.turnsTaken`, CR 500.1), which is what "Turn N" reads on
     *  the board. In a two-player game it is roughly HALF the engine's global
     *  sequence number, and extra turns (CR 500.7) skew it further.
     *
     *  NEVER compare it against an engine-stamped turn number — `enteredOnTurn`
     *  (`markEnteredThisTurn`), `controlChangedThisTurn`, or any other
     *  `GameState.turn`-derived field. Use {@link engineTurn} for that. Doing
     *  otherwise compares two different scales: it silently hid every legal
     *  candidate from Keldon Twilight's mandatory sacrifice picker from turn 2
     *  onward (issue #1944 review fixup). */
    turn: number;
    /** ENGINE turn number — the wire `GameState.turn`, the global sequence
     *  number the GRE stamps into `CardInstanceState.enteredOnTurn` and scopes
     *  its per-turn ledgers by. The ONLY number a client-side engine predicate
     *  (`hasControlledSinceTurnStart`, an `enteredThisTurn` derivation) may be
     *  handed. Distinct from {@link turn} on purpose — see that field. */
    engineTurn: number;
    /** CR 500.8 — how many ADDITIONAL combat phases the turn in progress has
     *  already entered (`GameState.extraCombatsThisTurn`). Absent/0 during the
     *  turn's one normal combat, 1 while in the first extra combat.
     *
     *  Read by {@link ControllerPhaseList}'s header for its `· Combat N`
     *  marker, which is the ONLY thing that distinguishes the two combats to a
     *  player: the turn counter is unchanged, the rail visibly walks backwards
     *  with no explanation, the compact phase tab renders a byte-identical
     *  caption under its documented 7-character budget, and there is no
     *  player-visible event log (ADR 0080/0111). */
    extraCombatsThisTurn?: number;
    /** CR 500.8 — an additional combat phase is owed after this one
     *  (`GameState.extraPhases`): where a pass out of combat leads. */
    extraCombatOwed?: boolean;
    /** CR 724 — the local player controls, or is controlled by, another this
     *  turn. `null`/absent on an ordinary board. */
    turnControl?: TurnControlNotice | null;
    stackCount: number;
    /** The stack itself (CR 405), projected. Needed wherever a pending
     *  target's SOURCE is an on-stack object rather than a hand card or a
     *  battlefield permanent — a triggered ability's `PendingTarget
     *  .cardInstanceId` is a synthetic STACK-ITEM id, so the CR 702.16b
     *  protection / CR 611 `cantBeTargeted` client gates cannot resolve the
     *  source's characteristics without it and would silently offer targets
     *  the server rejects (issue #1120 review). */
    stackItems: StackItem[];
    pendingCast?: PendingCast;
    pendingActivation?: PendingActivation;
    pendingTarget?: PendingTarget;
    pendingChoices?: PendingChoice[];
    /** CR 603.3b / ADR 0058 — the off-stack simultaneous-trigger batch (slimmed
     *  stack items), non-empty only while a `trigger-order` choice is active. The
     *  ordering picker maps each candidate id to its ability oracle text through
     *  this list (`triggeredAbilityId` / `grantedTriggeredAbilities`). */
    pendingTriggerBatch?: StackItem[];
    autoPassPlayers?: string[];
    queuedEndTurn?: string[];
    /** Pass Until Action intents (issue #5782), armed and queued. */
    passUntilAction?: PassUntilActionIntent[];
    queuedPassUntilAction?: PassUntilActionIntent[];
    combat?: Combat;
    /** Melee (#669) — the attacking (active) player declares blocks this
     *  combat. Flows from the projected GameState so block-declaration UI flips
     *  to the right seat. */
    blocksDeclaredByAttacker?: boolean;
    /** CR 514.3a (issue #2472) — the cleanup step's ONE priority window is
     *  open. Forwarded from the wire `GameState.pendingExtraCleanupStep` so
     *  `computeHasPriority` / `computePriorityState` stop treating CLEANUP as a
     *  no-priority step for the duration: without it the Pass affordance never
     *  renders and the board deadlocks with the cleanup trigger on the stack. */
    pendingExtraCleanupStep?: boolean;
    /** CR 103.5 — the pre-game mulligan declaration, present while it runs.
     *  Lets the controller cue read the viewer's Keep / Mulligan prompt as
     *  theirs (issue #9980). */
    mulligan?: MulliganState;
    /** Player ids under Abeyance's turn-scoped "can't activate abilities that
     *  aren't mana abilities" lock (CR 602.1 / 605.1a, issue #1124). Forwarded
     *  from the wire `GameState.cannotActivateAbilitiesThisTurn` to
     *  `buildTriggerStateView` call sites so `getStackAbilities` can hide the
     *  affected controller's non-mana abilities as a UI hint. */
    cannotActivateAbilitiesThisTurn?: string[];
    /** Life gained by each player this turn (CR 119.3 tally, issue #1457).
     *  Forwarded from the wire `GameState.lifeGainedThisTurn` to
     *  `buildTriggerStateView` call sites so a client-side "if you gained life
     *  this turn" predicate reads the SAME number the server's CR 603.4
     *  intervening-if does. */
    lifeGainedThisTurn?: Record<string, number>;
    /** Life lost by each player this turn (CR 119.3 tally), forwarded from the
     *  wire `GameState.lifeLostThisTurn` so the cast-option picker offers a
     *  CR 702.137a Spectacle cost exactly when `announceCast` accepts it. */
    lifeLostThisTurn?: Record<string, number>;
    /** Spells cast by any player this turn (CR 702.40a Storm tally), forwarded
     *  from the wire `GameState.spellsCastThisTurn` so the card preview can
     *  show how many copies a storm spell would make. */
    spellsCastThisTurn?: number;
    /** Control continuity (`@convex/gre/controlContinuity`) — instance ids
     *  whose controller changed during the current turn, forwarded from the
     *  wire `GameState.controlChangedThisTurn`. Combined with {@link engineTurn}
     *  (NOT the display `turn`) it forms the `ControlContinuityView` the
     *  board's choice-picker passes to
     *  `matchesPermanentFilter`, so a "creature you controlled since the
     *  beginning of the turn" restriction highlights exactly the permanents the
     *  server's submit validation will accept. */
    controlChangedThisTurn?: string[];
    /** CR 702.16b/i (issue #674, The One Ring) — players who currently have
     *  protection from everything, forwarded from the wire
     *  `GameState.playerProtectionFromEverything`. Read by
     *  `usePlayerInteraction` so a protected player's nameplate stops reading
     *  as a click-to-target candidate (the server rejects it anyway; the gate
     *  keeps the Arena-style UX honest, exactly like the shroud gate). */
    playerProtectionFromEverything?: string[];
    /** CR 508.1c / 611.2c (issue #2002) — EVERY creature can't attack this
     *  turn, forwarded from the wire `GameState.cantAttackThisTurn` (Orim's
     *  Chant's kicked mode). GAME-scoped, unlike the per-instance
     *  `CardInstanceState.cantAttackThisTurn` (not currently on the wire —
     *  see issue tracker for that separate gap): read by
     *  `isEligibleAttacker`/`eligibleAttackerIds` so the board grays out every
     *  creature, including one that entered the battlefield after the spell
     *  resolved, instead of letting the player click an attack the server
     *  will reject. */
    cantAttackThisTurn?: boolean;
    /** CR 509.1b / 611.2c — NO creature can block this turn (Chaos),
     *  forwarded from the wire `GameState.allCreaturesCantBlockThisTurn`.
     *  Read by `useBattlefieldVisualState`'s blocker affordance so the board
     *  grays out every would-be blocker, including one that entered after the
     *  spell resolved, instead of offering a block the server rejects. */
    allCreaturesCantBlockThisTurn?: boolean;
    gameOver?: GameOver;
    allPlayers: Player[];
    /** CR 114 (issue #1221) — command-zone emblems, forwarded from the wire
     *  `GameState.emblems`. Owner-scoped continuous statics (an emblem anthem)
     *  are threaded into `effectivePower`/`effectiveToughness` so the buff shows
     *  client-side; without this the P/T reducer recomputes without the emblem
     *  and the buff is invisible. */
    emblems?: EmblemInstance[];
    /** CR 613 (ADR 0082, PRD #2064 S6) — the Continuous Effects Registry,
     *  forwarded from the wire `GameState.continuousEffects`. Layer 7's
     *  until-boundary P/T modifications are ENTRIES since S6, so this is what
     *  `effectivePower`/`effectiveToughness` need in order to see a pump at
     *  all — the exact role `emblems` plays for an emblem anthem. */
    continuousEffects?: ContinuousEffect[];
    /** CR 615.1 — active "prevent the next N damage" shields, forwarded from
     *  the wire `GameState.targetPreventionShields` so the card preview can list
     *  the ones on a permanent. */
    targetPreventionShields?: TargetPreventionShield[];
    /** CR 702.26 — permanents currently phased out (host + attachments),
     *  flattened across all bundles. Each card keeps its `controllerId` so the
     *  battlefield renders it dimmed/inert on the controller's side rather than
     *  letting it vanish. Empty/absent when nothing is phased. */
    phasedOutCards?: CardInstance[];
    /** CR 726.1 (issue #1199) — the Monarch designation: the id of the player
     *  who is currently the monarch, forwarded from the wire
     *  `GameState.monarchId`. Undefined means no one is the monarch yet.
     *  Consumed by `BoardPlayer` / `PlayerLife` to badge the nameplate. */
    monarchId?: string;
    /** CR 702.131 (Ascend, issue #1460) — the City's Blessing designation: the
     *  ids of every player who has obtained the city's blessing, forwarded from
     *  the wire `GameState.cityBlessingIds`. NON-exclusive (both players may
     *  hold it) and MONOTONIC (never removed once granted, CR 702.131b).
     *  Undefined/empty means no one has it yet. Consumed by
     *  {@link PlayerCityBlessingTile} to render the marker tile beside the
     *  pile column. */
    cityBlessingIds?: string[];
    /** CR 732.1 — the game's day/night designation, mirrored from the wire
     *  `GameState.dayNight`. Undefined while it is neither. */
    dayNight?: "day" | "night";
    /** CR 611.2a — player-scoped "for the rest of the game" locks (CR 119.7:
     *  can't gain life), forwarded from the wire
     *  `GameState.playerRestrictions`. An entry ends with its own duration
     *  (this turn, until a player's next turn) or never.
     *  CR 702.50b: can't cast spells. Consumed by {@link PlayerLifeGainLock} and
     *  {@link PlayerCastLock} to badge the nameplate. */
    playerRestrictions?: PlayerRestriction[];
    /** One-shot look/reveal notifications for this viewer (CR 400.2 look /
     *  701.20 reveal, `SpellContext.notifyReveal`). The projection filters
     *  `pendingReveals` to entries whose `audience` includes this viewer — a
     *  private look (Urza's Bauble) reaches only the looker, a public reveal
     *  reaches everyone. Absent when none apply. Consumed by
     *  `RevealNotificationOverlay`, which shows each id once. */
    pendingReveals?: RevealNotification[];
    /** The snapshot's save `seq` and the Feedback Events that save declared
     *  (PRD #11621 § A), for `FeedbackEventPlayer` — which plays a list once
     *  per `seq` and never the first snapshot it sees. Absent on providers
     *  that don't animate (tests, static and manual boards). */
    feedback?: FeedbackSnapshot;
    /** Instance ids of cards that changed zone in the last server push (or
     *  appeared from a hidden zone), kept for {@link ARRIVAL_GLOW_MS}. Drives
     *  the arrival glow on the destination slot and defers permanent-stack
     *  grouping on the battlefield so the flight's shared-layout element
     *  survives long enough to land. Absent on providers that don't animate
     *  (tests, classic surfaces) — consumers treat undefined as "no arrivals". */
    recentArrivals?: ReadonlySet<string>;
    /** The Game's live per-player Match Clock (issue #2308), from its
     *  `gameTicks` row. Absent for an unclocked Match — and on every provider
     *  that has none (tests, Manual) — so the nameplate shows no clock. */
    matchClock?: TickClock;
    /** Epoch ms the Limited Event round this Game belongs to closes (issue
     *  #2308, mirrored from the round onto the `games` row). Absent outside a
     *  round pairing and for an event with no round deadline. */
    roundDeadlineAt?: number;
    /** The Bo3 Match's running Game score (issue #13135); absent outside a
     *  Bo3, with no Match, or while the Match meta loads. */
    matchScore?: MatchScore;
    showAllCards: boolean;
    debugAllActions: boolean;
    /** Re-point the client session to another game in-place (state swap, no
     *  full-page reload). Used by the sideboarding flow to enter G2/G3 without
     *  a `window.location.reload()` — a reload re-requests `/game` from the
     *  host, which 404s on static hosts lacking an SPA fallback. */
    onSwitchGame: (gameId: Id<"games">, playerId: string) => void;
};

/** The value a board provides — exported for a provider built outside
 *  `board.tsx` (the read-only board, `~/lib/static-game-context`). */
export type GameContextValue = GameContext;

export const GameContext = createContext<GameContext | null>(null);

export function useGameContext(): GameContext {
    const ctx = useContext(GameContext);
    if (!ctx)
        throw new Error(
            "useGameContext must be used within GameContext.Provider"
        );
    return ctx;
}
