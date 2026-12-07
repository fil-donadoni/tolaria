import type {
    Combat,
    GameOver,
    PendingActivation,
    PendingCast,
    PendingChoice,
    PendingTarget,
    Player,
} from "~/types/game";
import { atRiskMana } from "@convex/gre/atRiskMana";
import type { Phase } from "@convex/gre/types";

// Solo-mode viewer selection lives in convex/ as the single source of truth so
// the server projection and the client board never diverge on "who is the solo
// viewer" (see convex/soloViewer.ts). Re-exported here so existing
// `~/lib/priority` consumers keep their import path.
export {
    computeSoloViewerId,
    computeViewerSeat,
    type SoloViewerCtx,
} from "@convex/soloViewer";

export type HasPriorityCtx = {
    playerId: string;
    activePlayerId: string;
    priorityPlayerId: string;
    phase: string;
    pendingCast?: PendingCast;
    pendingActivation?: PendingActivation;
    pendingTarget?: PendingTarget;
    combat?: Combat;
    /** Melee (#669) — when set, the ATTACKING (active) player declares this
     *  combat's blocks instead of the defending player. Survives the wire
     *  projection (top-level GameState key kept in `PublicGameState`), so the
     *  client's "who selects blockers" mirror flips to match the server. */
    blocksDeclaredByAttacker?: boolean;
    /** CR 514.3a (issue #2472) — set while the cleanup step's ONE priority
     *  window is open. CLEANUP is otherwise a no-priority step (CR 514.3), so
     *  without this the client's own reducers refuse to believe the server:
     *  `computeHasPriority` returns false and `computePriorityState` returns
     *  `"none"` for the player who actually holds priority, no Pass button
     *  renders, Space is a no-op, and the board deadlocks with the cleanup
     *  trigger on the stack. Survives the wire projection (top-level
     *  `GameState` key kept by `PublicGameState`). */
    pendingExtraCleanupStep?: boolean;
    /** CR 723.5 (ADR 0181) — another player makes this seat's decisions this
     *  turn. The pending-input owners already name that player
     *  (`lockedSeatView`); this covers the turn-based declarations, which are
     *  read off `activePlayerId` — a display fact that stays the controlled
     *  player's (CR 723.3). */
    actingLocked?: boolean;
};

/** The seat that declares this combat's blocks (CR 509.1): the defending
 *  (non-active) player normally, or the attacking (active) player under Melee
 *  (`blocksDeclaredByAttacker`, #669). */
function blockDeclarerIsLocal(ctx: HasPriorityCtx): boolean {
    if (ctx.actingLocked) return false;
    return ctx.blocksDeclaredByAttacker
        ? ctx.playerId === ctx.activePlayerId
        : ctx.playerId !== ctx.activePlayerId;
}

/** Everything an auto-pass decision needs EXCEPT the stack itself. The two
 *  client auto-pass paths — **Phase Stop** (`shouldAutoPass`) and **Yield**
 *  (`shouldAutoPassYield`, issue #3556) — disagree on exactly one input: a
 *  **Phase Stop** never passes past a non-empty **Stack**, while a **Yield**
 *  is *only* ever the non-empty-**Stack** case. Everything else they must
 *  agree on, so the shared half is this type plus
 *  {@link computeAutoPassBlockedCore} and the stack read is the caller's. */
export type AutoPassCoreCtx = HasPriorityCtx & {
    autoPassPlayers?: string[];
    gameOver?: GameOver;
    /** Choices the engine is waiting on (CR 601.2 / ADR 0007). A seat that
     *  owes one is mid-resolution, not in a priority window: auto-passing
     *  there would answer nothing and is refused by both paths. */
    pendingChoices?: PendingChoice[];
};

export type AutoPassBlockedCtx = AutoPassCoreCtx & {
    stackCount: number;
    /** The local seat's pool and restricted mana. Required, so a caller that
     *  forgets it reds `tsc` instead of passing over floating mana. */
    manaHolder: Pick<Player, "manaPool" | "restrictedMana"> | undefined;
};

export function isSelectingAttackers(ctx: HasPriorityCtx): boolean {
    return (
        ctx.phase === "DECLARE_ATTACKERS" &&
        !!ctx.combat &&
        !ctx.combat.confirmed &&
        !ctx.actingLocked &&
        ctx.playerId === ctx.activePlayerId
    );
}

export function isSelectingBlockers(ctx: HasPriorityCtx): boolean {
    return (
        ctx.phase === "DECLARE_BLOCKERS" &&
        !!ctx.combat &&
        !ctx.combat.blockersConfirmed &&
        blockDeclarerIsLocal(ctx)
    );
}

/** The next player still owing a damage-assignment choice this step (CR
 *  702.22j-k can hand authority to the defending player). Mirrors
 *  `outstandingDamageAssigner` in convex/gre/banding.ts. Falls back to the
 *  active player when no per-source authority map is present (legacy /
 *  non-banding combat). */
export function outstandingDamageAssigner(ctx: HasPriorityCtx): string {
    const combat = ctx.combat;
    if (!combat) return ctx.activePlayerId;
    const assigners = combat.damageAssignerIds;
    if (!assigners) return ctx.activePlayerId;
    const confirmed = new Set(combat.damageAssignmentConfirmedBy ?? []);
    for (const playerId of Object.values(assigners)) {
        if (!confirmed.has(playerId)) return playerId;
    }
    return ctx.activePlayerId;
}

/** True while a combat-damage step is awaiting manual assignment. No player
 *  receives priority until damage is applied. */
export function isDamageStepOpen(ctx: HasPriorityCtx): boolean {
    return (
        (ctx.phase === "COMBAT_DAMAGE" ||
            ctx.phase === "FIRST_STRIKE_DAMAGE") &&
        !!ctx.combat &&
        ctx.combat.damageConfirmed === false
    );
}

export function isAssigningDamage(ctx: HasPriorityCtx): boolean {
    return (
        isDamageStepOpen(ctx) &&
        !ctx.actingLocked &&
        ctx.playerId === outstandingDamageAssigner(ctx)
    );
}

export function isWaitingOnOpponent(ctx: HasPriorityCtx): boolean {
    const opponentSelectingAttackers =
        ctx.phase === "DECLARE_ATTACKERS" &&
        !!ctx.combat &&
        !ctx.combat.confirmed &&
        (ctx.actingLocked || ctx.playerId !== ctx.activePlayerId);
    const opponentSelectingBlockers =
        ctx.phase === "DECLARE_BLOCKERS" &&
        !!ctx.combat &&
        !ctx.combat.blockersConfirmed &&
        !blockDeclarerIsLocal(ctx);
    return opponentSelectingAttackers || opponentSelectingBlockers;
}

/** Phases where no player ever receives priority (CR 502/514 + pre-game). */
const NON_PRIORITY_PHASES = new Set(["MULLIGAN", "UNTAP", "CLEANUP"]);

/** True while the step in progress hands out no priority at all.
 *
 *  CR 514.3 makes CLEANUP a member of that set only "normally": CR 514.3a is
 *  the exception — when a triggered ability is put onto the stack during the
 *  cleanup step "the active player gets priority. Players may cast spells and
 *  activate abilities." The engine records exactly that window on
 *  `pendingExtraCleanupStep` (`convex/gre/phases.ts`,
 *  `openCleanupPriorityWindow`), which is also the flag that makes it re-enter
 *  CLEANUP once the window closes. While it is set the cleanup step is a real
 *  priority step and the client must render the Pass affordance like any
 *  other, or the board deadlocks with the trigger on the stack. */
function isNonPriorityPhase(ctx: HasPriorityCtx): boolean {
    if (ctx.phase === "CLEANUP" && ctx.pendingExtraCleanupStep) return false;
    return NON_PRIORITY_PHASES.has(ctx.phase);
}

export function computeHasPriority(ctx: HasPriorityCtx): boolean {
    // No player holds priority in a pre-priority / turn-based phase (CR 502/514
    // + pre-game mulligan). Without this guard the client believes it has
    // priority whenever `priorityPlayerId` still points at it during MULLIGAN,
    // so Space → `handlePass` → `passPriority`, which the server rejects
    // ("Cannot pass priority during mulligan phase"). `computePriorityState`
    // already gates on this set; `computeHasPriority` must too.
    if (isNonPriorityPhase(ctx)) return false;
    if (ctx.actingLocked) return false;
    return (
        ctx.playerId === ctx.priorityPlayerId &&
        !ctx.pendingCast &&
        !ctx.pendingActivation &&
        !ctx.pendingTarget &&
        !isSelectingAttackers(ctx) &&
        !isSelectingBlockers(ctx) &&
        !isDamageStepOpen(ctx) &&
        !isWaitingOnOpponent(ctx)
    );
}

/** Coarse priority status for the local player, for the board-wide priority
 *  indicator (#152). Three mutually exclusive states:
 *  - `"mine"`     — it's on the local player to act: they hold priority, own an
 *                   in-flight sub-action (mid-cast / choosing targets), or owe a
 *                   combat decision (declaring attackers/blockers, assigning
 *                   damage).
 *  - `"opponent"` — it's on the opponent to act (their priority, their pending
 *                   sub-action, or their combat decision).
 *  - `"none"`     — no one is being asked for input: the game is over, a
 *                   pre-priority/turn-based phase is running (mulligan, untap,
 *                   cleanup — except during the CR 514.3a cleanup priority
 *                   window), or the stack/step is auto-resolving. */
export type PriorityState = "mine" | "opponent" | "none";

export type PriorityStateCtx = HasPriorityCtx & { gameOver?: GameOver };

export function computePriorityState(ctx: PriorityStateCtx): PriorityState {
    if (ctx.gameOver) return "none";
    if (isNonPriorityPhase(ctx)) return "none";

    // Turn-based combat decisions (CR 508/509/510) suspend priority. The
    // selecting/assigning helpers are defined from the local player's seat, so
    // a true result always means it's on the local player.
    if (
        isSelectingAttackers(ctx) ||
        isSelectingBlockers(ctx) ||
        isAssigningDamage(ctx)
    ) {
        return "mine";
    }
    if (isWaitingOnOpponent(ctx)) return "opponent";
    if (isDamageStepOpen(ctx)) return "opponent"; // opponent owes the assignment

    // In-flight sub-actions (mid-cast, choosing targets) belong to one player.
    const pendingOwner =
        ctx.pendingCast?.playerId ??
        ctx.pendingActivation?.playerId ??
        ctx.pendingTarget?.playerId;
    if (pendingOwner)
        return pendingOwner === ctx.playerId && !ctx.actingLocked
            ? "mine"
            : "opponent";

    // Plain priority window.
    return ctx.priorityPlayerId === ctx.playerId && !ctx.actingLocked
        ? "mine"
        : "opponent";
}

/** Who must act NOW, for the board's priority frame: the owner of a pending
 *  choice (ADR 0007) while one stands — a chooser is mid-resolution
 *  and nobody holds priority — else the priority state. Never the ACTIVE
 *  player: a response window on the opponent's turn lights MY half. */
export function computeActingSeat(
    ctx: PriorityStateCtx & Pick<AutoPassCoreCtx, "pendingChoices">
): PriorityState {
    if (ctx.gameOver) return "none";
    const choice = ctx.pendingChoices?.[0];
    if (choice)
        return choice.playerId === ctx.playerId && !ctx.actingLocked
            ? "mine"
            : "opponent";
    return computePriorityState(ctx);
}

/** The stack-blind half of the auto-pass refusal: game over, a standing
 *  server-side **Pass Turn** for this seat (which owns the passing already),
 *  an owed **Pending Choice**, or simply not holding **Priority** —
 *  `computeHasPriority` is itself where the mid-announcement (`pendingCast` /
 *  `pendingActivation` / `pendingTarget`), turn-based combat (CR 508/509/510)
 *  and non-priority-phase (CR 502/514) refusals live.
 *
 *  Shared verbatim by **Phase Stop** and **Yield** so a guard can never be
 *  added to one path and silently missed by the other. */
export function computeAutoPassBlockedCore(ctx: AutoPassCoreCtx): boolean {
    if (ctx.gameOver) return true;
    if (ctx.autoPassPlayers?.includes(ctx.playerId)) return true;
    if (ctx.pendingChoices?.some((c) => c.playerId === ctx.playerId))
        return true;
    if (!computeHasPriority(ctx)) return true;
    return false;
}

export function computeAutoPassBlocked(ctx: AutoPassBlockedCtx): boolean {
    if (computeAutoPassBlockedCore(ctx)) return true;
    if (ctx.stackCount > 0) return true;
    // CR 500.5 — the Phase Stop half only: a Yield passes a non-empty Stack,
    // which ends no step. Mirrors `autoPassBlocked` (`gre/autoPass.ts`).
    if (
        ctx.manaHolder &&
        atRiskMana(ctx.manaHolder, ctx.phase as Phase).length > 0
    )
        return true;
    return false;
}
