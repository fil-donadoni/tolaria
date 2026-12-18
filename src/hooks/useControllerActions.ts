import { useCallback, useEffect, useMemo, useState } from "react";
import { useShortcutOfferView } from "~/lib/shortcut-offer-store";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { useGameContext } from "~/hooks/useGameContext";
import { useAttackSequence } from "~/hooks/useAttackSequence";
import { usePendingChoicePrimaryAction } from "~/hooks/usePendingChoicePrimaryAction";
import { usePendingGameIntent } from "~/hooks/usePendingGameIntent";
import { usePendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import {
    useManaLossConfirm,
    type ManaLossConfirm,
} from "~/hooks/useManaLossConfirm";
import { isEditableTarget } from "~/lib/editable-target";
import {
    HOTKEYS,
    matchesHotkey,
    type Hotkey,
    type HotkeyScope,
} from "~/lib/hotkeys";
import type { ControllerRequest } from "~/lib/controller-request-copy";
import { useManaTapOtherRequest } from "~/lib/mana-tap-other-request";
import { describePaymentRequest } from "~/lib/payment-request";
import { isGraveyardTargetForViewer } from "~/lib/graveyard-targets";
import { describeTargetSource } from "~/lib/target-source";
import { formatModeTargetProvenance } from "~/lib/mode-target-provenance";
import { describeTargetRequest } from "~/lib/target-request";
import { useDivideBuffer, divideKindLabels } from "~/hooks/useDivideBuffer";
import {
    describeSacrificeChoice,
    isSacrificeComplete,
} from "~/lib/sacrifice-selection";
import { eligibleAttackerIds } from "~/lib/attacker-eligibility";
import { isPlaneswalker } from "~/lib/card-utils";
import { anyAttackerOffersEnlist } from "~/lib/enlist-offer";
import { anyAttackerOffersExert } from "~/lib/exert-offer";
import { damageAssignmentProgressForSource } from "~/lib/damage-assignment";
import {
    computeHasPriority,
    isAssigningDamage as isAssigningDamageFn,
    isSelectingAttackers as isSelectingAttackersFn,
    isSelectingBlockers as isSelectingBlockersFn,
    isWaitingOnOpponent,
} from "~/lib/priority";

/** Coarse priority cue for the collapsed pod (#331). One of four mutually
 *  exclusive states the player reads at a glance. */
export type ControllerCue = "mine" | "opponent" | "waiting" | "auto-passing";

/** `pending` — amber: the way back to a choice the game is blocked on. */
export type ControllerActionTone = "primary" | "destructive" | "pending";

/** A single action button the pod (or any controller surface) renders. The
 *  `onClick`/`disabled`/`shortcut` are the SAME wiring the old ActionBar used,
 *  so each button dispatches the identical mutation it did before. */
export type ControllerAction = {
    key: string;
    label: string;
    tone: ControllerActionTone;
    onClick: () => void;
    disabled: boolean;
    /** The binding this action shares with a hotkey — its declaration in
     *  `~/lib/hotkeys`, which the keycap, `aria-keyshortcuts` and the hotkeys
     *  legend all read (issue #9833). Declared only where the keystroke does
     *  what the button does. */
    shortcut?: Hotkey;
    /** What the action does, in 5–8 words — the second line of the desktop
     *  pod's hover tooltip under the label (issue #9835). Presentation only. */
    description?: string;
    /** A "status pill" action (e.g. waiting on opponent / auto-passing) renders
     *  as informative chrome rather than a primary call-to-action button. */
    pill?: boolean;
};

/** Space-triggered "Attack with all" confirmation (design 2026-07-23). During
 *  DECLARE_ATTACKERS the Space hotkey offers to attack with everything rather
 *  than skipping the attack, so it is gated behind an explicit dialog — Space
 *  is easy to hit by reflex expecting the old "Skip Attack". With nothing
 *  declared, the controller's primary "Attack with all" pill opens the same
 *  dialog (issue #10973); the side action offered beside a hand-picked
 *  declaration stays immediate. */
export type AttackAllConfirm = {
    open: boolean;
    /** How many creatures the confirmation is about to send in. */
    eligibleCount: number;
    confirm: () => void;
    cancel: () => void;
};

export type ControllerState = {
    /** Plain priority cue for the collapsed pod header. */
    cue: ControllerCue;
    /** The input the viewer owes (prompt, target, payment, declaration),
     *  absent on plain priority: the game is blocked on them (issue #11686),
     *  and the desktop pod's band names it (issue #11645). */
    request?: ControllerRequest;
    /** How far along that request is, "1 of 3", when it counts. */
    requestProgress?: string;
    /** The request's own instruction ("select a creature"), when it has one
     *  more specific than the kind's stock line (issue #11647). */
    requestDetail?: string;
    /** The action buttons for the current step, in display order. */
    actions: ControllerAction[];
    isAutoPass: boolean;
    isQueuedEndTurn: boolean;
    /** Pass Until Action (issue #5782) armed / queued for this viewer. */
    isPassUntilAction: boolean;
    isQueuedPassUntilAction: boolean;
    /** Drives the Space-triggered Attack-with-all confirmation dialog, which
     *  the mounted controller surface (pod or bottom bar) renders. */
    attackAllConfirm: AttackAllConfirm;
    /** Drives the unspent-mana confirmation a manual pass opens (CR 500.5),
     *  rendered by the mounted controller surface. */
    manaLossConfirm: ManaLossConfirm;
    /** Which bindings are live behind this controller — the scope the pod's
     *  hotkeys legend lists. Absent = the GRE board's. */
    hotkeyScope?: HotkeyScope;
};

/** Hook holding ALL of the controller's mutations, derived priority state,
 *  click handlers, the keyboard-shortcut effect, and the ordered action
 *  descriptors. Extracted verbatim from the old `ActionBar` so the collapsed
 *  pod (#331) reuses the priority helpers and dispatches the SAME mutations —
 *  view-layer only, no GRE changes. Space = act, U = cancel cast/activation
 *  are preserved exactly; Enter = Pass Until Action (issue #5782) / cancel a
 *  standing pass intent, P = pass turn (swapped in issue #7423). */
export function useControllerActions(): ControllerState {
    const {
        gameId,
        playerId,
        actingLocked,
        activePlayerId,
        priorityPlayerId,
        phase,
        pendingCast,
        pendingActivation,
        pendingTarget,
        autoPassPlayers,
        queuedEndTurn,
        passUntilAction,
        queuedPassUntilAction,
        combat,
        pendingExtraCleanupStep,
        mulligan,
        allPlayers,
        emblems,
        continuousEffects,
        cantAttackThisTurn,
        stackCount,
        stackItems,
    } = useGameContext();

    const cancelCast = useMutation(api.game.cancelCast);
    const cancelActivation = useMutation(api.game.cancelActivation);
    const confirmAttackers = useMutation(api.game.confirmAttackers);
    const declareAttackers = useMutation(api.game.declareAttackers);
    const confirmBlockers = useMutation(api.game.confirmBlockers);
    const confirmDamage = useMutation(api.game.confirmDamage);
    const passPriority = useMutation(api.game.passPriority);
    const autoTap = useMutation(api.game.autoTapForPayment);
    const declineSubstitution = useMutation(
        api.game.declineGenericSubstitution
    );
    const autoTapForAttackTax = useMutation(api.game.autoTapForAttackTax);
    const cancelAttackTax = useMutation(api.game.cancelAttackTax);
    const finishAssistMana = useMutation(api.game.finishAssistCasterMana);
    const confirmTargets = useMutation(api.game.confirmTargets);
    const cancelTarget = useMutation(api.game.cancelTarget);
    const divide = useDivideBuffer();
    // The client-local tap-other mana pick, published by the board.
    const tapOther = useManaTapOtherRequest();
    const endTurn = useMutation(api.game.endTurn);
    const passUntilActionMutation = useMutation(api.game.passUntilAction);
    const cancelAutoPass = useMutation(api.game.cancelAutoPass);

    // Fire-and-forget mutations below (keydown shortcuts, `runBusy`) don't own
    // a toast of their own — a server-side legality rejection (e.g. CR 509.1b
    // menace minimum-blocker) would otherwise surface only as an uncaught
    // console rejection. Route it to the shared error toast instead.
    const { reportError } = usePendingChoiceBuffer();

    // Non-null only when a mid-resolution choice (CR 608.2) is waiting on THIS
    // viewer — Space then mirrors the PendingChoicePrompt's affirmative button
    // instead of passing priority (passPriority is rejected while a choice is
    // pending — `assertNoPendingChoices`).
    const pendingChoiceAction = usePendingChoicePrimaryAction();

    // True while a cast / play / activation this client dispatched is still
    // round-tripping. Gates ONLY the pass-priority / end-turn fall-throughs in
    // the hotkey handler below — see `pending-intent-store.ts`.
    const hasPendingIntent = usePendingGameIntent();

    const priorityCtx = {
        playerId,
        actingLocked,
        activePlayerId,
        priorityPlayerId,
        phase,
        pendingCast,
        pendingActivation,
        pendingTarget,
        combat,
        // CR 514.3a (issue #2472) — CLEANUP is a no-priority step (CR 514.3)
        // EXCEPT while this window is open. Without it `computeHasPriority`
        // returns false for the player the server just handed priority to, the
        // Pass action is filtered out of `actions` below and Space early-returns
        // in `handlePass`, deadlocking the board on the cleanup trigger.
        pendingExtraCleanupStep,
    };

    const isPayingCast = !!pendingCast && pendingCast.playerId === playerId;
    const isPayingActivation =
        !!pendingActivation && pendingActivation.playerId === playerId;
    const isSubstitutionOffered =
        isPayingActivation && !!pendingActivation.genericSubstitutionOffer;
    // CR 508.1c/1g — while a declared attack is parked on a mana attack tax
    // (Propaganda / Ghostly Prison), the engine waits for attack-mana-tax input,
    // NOT priority. `isSelectingAttackers` is still true here, so this flag MUST
    // be checked before it everywhere: Space/buttons that fall through to
    // `confirmAttackers` are rejected by `assertExpectedInput` (ADR 0047).
    const isPayingAttackTax =
        !!combat?.pendingAttackManaTax &&
        combat.pendingAttackManaTax.playerId === playerId;
    // Issue #9980 — inputs the viewer owes that hold no priority: target
    // selection (CR 601.2c) and the Keep / Mulligan declaration (CR 103.5).
    const isChoosingTargets = pendingTarget?.playerId === playerId;
    // Answered off the board, which is look-only behind it: no key passes.
    const owesChoice =
        !!pendingChoiceAction ||
        isGraveyardTargetForViewer(pendingTarget, playerId);
    // CR 508.1c/1g / 701.21a — the attack-declaration land tax parks the
    // declaration on a sacrifice pick the viewer owes (issue #11647).
    const attackSacrifice =
        combat?.pendingAttackSacrifice &&
        combat.pendingAttackSacrifice.playerId === playerId &&
        !isSacrificeComplete(combat.pendingAttackSacrifice)
            ? combat.pendingAttackSacrifice
            : undefined;
    const isSelectingAttackers = isSelectingAttackersFn(priorityCtx);
    const isSelectingBlockers = isSelectingBlockersFn(priorityCtx);
    const isAssigningDamage = isAssigningDamageFn(priorityCtx);
    const waitingOnOpponent = isWaitingOnOpponent(priorityCtx);
    const opponentSelectingAttackers =
        waitingOnOpponent && phase === "DECLARE_ATTACKERS";
    const hasPriority = computeHasPriority(priorityCtx);
    // CR 732.2a — the loop the server certified from what the viewer just did
    // by hand; null (no button) whenever it did not.
    const shortcut = useShortcutOfferView();
    const isAutoPass = autoPassPlayers?.includes(playerId) ?? false;
    // A "Pass Turn" intent registered while this player lacked priority; it
    // fires the moment they next gain priority (issue #157).
    const isQueuedEndTurn = queuedEndTurn?.includes(playerId) ?? false;
    // Pass Until Action (issue #5782): the soft pass that stops when the
    // opponent puts a spell or ability on the stack. Armed = the server is
    // passing for this seat; queued = pressed without priority.
    const isPassUntilAction =
        passUntilAction?.some((i) => i.playerId === playerId) ?? false;
    const isQueuedPassUntilAction =
        queuedPassUntilAction?.some((i) => i.playerId === playerId) ?? false;
    // The two kinds apart (issue #10457): P cancels only a Pass Turn and
    // switches a Pass Until Action to it; Enter the reverse.
    const hasPassTurnIntent = isAutoPass || isQueuedEndTurn;
    const hasPassUntilActionIntent =
        isPassUntilAction || isQueuedPassUntilAction;
    const hasPassIntent = hasPassTurnIntent || hasPassUntilActionIntent;

    const [isBusy, setIsBusy] = useState(false);

    const selectedAttackerIds = combat?.attackerIds ?? [];
    // Scalar, not the array: the keydown effect depends on "has the player
    // declared anything yet", and `selectedAttackerIds` is a fresh array every
    // render, so depending on it would re-bind the listener each time.
    const selectedAttackerCount = selectedAttackerIds.length;
    const blockerCount = Object.keys(combat?.blockerAssignments ?? {}).length;

    // "Attack with all" (design 2026-07-23). The declaring player is always
    // this viewer while `isSelectingAttackers` (they hold priority as the
    // active player); the opponent is the sole other seat. Named for the seat
    // it is read from — it is the VIEWER's player, which merely coincides with
    // `activePlayerId` in this branch.
    const attackSequence = useAttackSequence();
    const viewerPlayer = allPlayers.find((p) => p.id === playerId);
    const opponent = allPlayers.find((p) => p.id !== playerId);
    const eligibleIds = useMemo(
        () =>
            isSelectingAttackers && viewerPlayer && opponent
                ? eligibleAttackerIds(
                      viewerPlayer,
                      opponent,
                      allPlayers,
                      cantAttackThisTurn
                  )
                : [],
        [
            isSelectingAttackers,
            viewerPlayer,
            opponent,
            allPlayers,
            cantAttackThisTurn,
        ]
    );
    const defenderHasPlaneswalker =
        opponent?.battlefield.some((c) => isPlaneswalker(c)) ?? false;
    const [attackAllConfirmOpen, setAttackAllConfirmOpen] = useState(false);

    // Declare every eligible creature vs. the defending player. With no
    // defending planeswalker there is no destination to choose, so confirm
    // immediately; otherwise open the per-attacker destination sequence.
    const handleAttackAll = useCallback(async () => {
        if (isBusy || eligibleIds.length === 0) return;
        setIsBusy(true);
        try {
            // ONE mutation for the whole declaration (issue #3475) — the loop
            // this replaced cost one full `gameStates` version, and one
            // subscription invalidation, per creature.
            //
            // The client eligibility predicate is a SUBSET of the server's
            // `validateAttackerEligibility` (it can't see engine-side
            // restrictions like Arboria / Island Sanctuary / the attacker cap),
            // so an individual creature may still be rejected. `declareAttackers`
            // skips those rather than failing the batch, and returns what was
            // ACTUALLY declared — the sequence must walk the real attackers,
            // never the optimistic client list.
            const { declaredIds: declared } = await declareAttackers({
                gameId,
                playerId,
                attackerIds: eligibleIds,
            });
            if (declared.length === 0) return;
            if (!defenderHasPlaneswalker) {
                // CR 508.1g / 701.43d / 702.154 — the exert and enlist choices
                // are part of declaring attackers and live only while the
                // declaration is unconfirmed, so an attacker offering one leaves
                // the confirmation to the player.
                const battlefield = viewerPlayer?.battlefield ?? [];
                if (
                    !anyAttackerOffersExert(battlefield, declared) &&
                    !anyAttackerOffersEnlist(battlefield, declared)
                ) {
                    await confirmAttackers({ gameId, playerId });
                }
            } else {
                attackSequence.begin(declared);
            }
        } catch {
            // Benign race: priority moved between click and dispatch.
            // Ignore — not actionable.
        } finally {
            setIsBusy(false);
        }
    }, [
        isBusy,
        eligibleIds,
        defenderHasPlaneswalker,
        viewerPlayer,
        declareAttackers,
        confirmAttackers,
        attackSequence,
        gameId,
        playerId,
    ]);

    // Every multi-target source THIS player is responsible for (CR 702.22j-k
    // can split authority between attacker and defender) must have its full
    // power assigned before the player can confirm. The same predicate
    // `confirmDamage` enforces and the `DamageAssignmentPanel` counter shows:
    // effective power (CR 613.4c, CR 510.1a), counted over currently assignable
    // targets only, and zero once none is left (CR 510.1c).
    const allDamageAssigned = useMemo(() => {
        if (!isAssigningDamage || !combat) return false;
        const assigners = combat.damageAssignerIds ?? {};
        const defenderId =
            allPlayers.find((p) => p.id !== activePlayerId)?.id ?? "";
        for (const [sourceId, assignerId] of Object.entries(assigners)) {
            if (assignerId !== playerId) continue;
            const source = allPlayers
                .flatMap((p) => p.battlefield)
                .find((c) => c.id === sourceId);
            if (!source) continue;
            const { complete } = damageAssignmentProgressForSource(
                combat,
                allPlayers,
                source,
                defenderId,
                emblems,
                continuousEffects,
                activePlayerId
            );
            if (!complete) return false;
        }
        return true;
    }, [
        isAssigningDamage,
        combat,
        allPlayers,
        activePlayerId,
        emblems,
        continuousEffects,
        playerId,
    ]);

    const sendPass = useCallback(async () => {
        if (isBusy || !hasPriority || isAutoPass) return;
        setIsBusy(true);
        try {
            await passPriority({ gameId, playerId });
        } catch {
            // Benign race: priority may have moved (opponent/AI acted, auto-pass
            // fired) between render and this click, so the server rejects with
            // "You don't have priority". Ignore — it's not an actionable error.
        } finally {
            setIsBusy(false);
        }
    }, [isBusy, hasPriority, isAutoPass, passPriority, gameId, playerId]);

    const sendEndTurn = useCallback(async () => {
        // `endTurn` accepts the call with or without priority: with priority it
        // auto-passes the rest of the turn; without it (issue #157) the server
        // records a queued intent that fires the moment priority next lands on
        // this player. Pass Turn is also valid while declaring attackers, where
        // `drainAutoPasses` auto-confirms the current selection first. Over a
        // Pass Until Action the server replaces it in the same mutation.
        if (isBusy || hasPassTurnIntent) return;
        setIsBusy(true);
        try {
            await endTurn({ gameId, playerId });
        } catch {
            // Benign race: priority may have moved between render and click.
            // Ignore — not an actionable error.
        } finally {
            setIsBusy(false);
        }
    }, [isBusy, hasPassTurnIntent, endTurn, gameId, playerId]);

    const sendPassUntilAction = useCallback(async () => {
        // Like `endTurn`, accepted with or without priority (queued without),
        // and replacing a standing Pass Turn in the same mutation.
        if (isBusy || hasPassUntilActionIntent) return;
        setIsBusy(true);
        try {
            await passUntilActionMutation({ gameId, playerId });
        } catch {
            // Benign race: priority may have moved between render and click.
            // Ignore — not an actionable error.
        } finally {
            setIsBusy(false);
        }
    }, [
        isBusy,
        hasPassUntilActionIntent,
        passUntilActionMutation,
        gameId,
        playerId,
    ]);

    // Every manual pass goes through the unspent-mana confirmation (CR 500.5);
    // an armed Pass Turn / Pass Until Action is never asked again.
    const { confirmState: manaLossConfirm, guard: guardManaLoss } =
        useManaLossConfirm({
            player: viewerPlayer,
            phase,
            passEndsStep: hasPriority && stackCount === 0,
            send: {
                pass: sendPass,
                "pass-turn": sendEndTurn,
                "pass-until-action": sendPassUntilAction,
            },
        });
    const handlePass = useCallback(() => {
        if (isBusy || !hasPriority || isAutoPass) return;
        guardManaLoss("pass");
    }, [isBusy, hasPriority, isAutoPass, guardManaLoss]);
    const handleEndTurn = useCallback(() => {
        if (isBusy || hasPassTurnIntent) return;
        guardManaLoss("pass-turn");
    }, [isBusy, hasPassTurnIntent, guardManaLoss]);
    const handlePassUntilAction = useCallback(() => {
        if (isBusy || hasPassUntilActionIntent) return;
        guardManaLoss("pass-until-action");
    }, [isBusy, hasPassUntilActionIntent, guardManaLoss]);

    const handleCancelAutoPass = useCallback(async () => {
        // Cancels any standing pass intent — active auto-pass, a not-yet-fired
        // queued Pass Turn, or a Pass Until Action armed or queued:
        // `cancelAutoPass` clears every one of them for the player.
        if (isBusy || !hasPassIntent) return;
        setIsBusy(true);
        try {
            await cancelAutoPass({ gameId, playerId });
        } finally {
            setIsBusy(false);
        }
    }, [isBusy, hasPassIntent, cancelAutoPass, gameId, playerId]);

    // What P and the Pass Turn buttons do: cancel a standing Pass Turn, else
    // arm it — over a Pass Until Action too, which the server swaps out.
    const togglePassTurn = useCallback(
        () => (hasPassTurnIntent ? handleCancelAutoPass() : handleEndTurn()),
        [hasPassTurnIntent, handleCancelAutoPass, handleEndTurn]
    );
    // What Enter and the Pass Until Action buttons do, the mirror image.
    const togglePassUntilAction = useCallback(
        () =>
            hasPassUntilActionIntent
                ? handleCancelAutoPass()
                : handlePassUntilAction(),
        [hasPassUntilActionIntent, handleCancelAutoPass, handlePassUntilAction]
    );

    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            // Never hijack keystrokes destined for a text field — Space/Enter/U
            // must type/submit normally when the user is focused in an input,
            // textarea or contenteditable (e.g. renaming a card, chat, forms).
            if (isEditableTarget(e.target)) return;
            if (isBusy) return;
            // The unspent-mana dialog owns the keyboard while it is up: no
            // preventDefault, so its focused button gets Space and Enter.
            if (manaLossConfirm.open) return;
            if (
                matchesHotkey(e, HOTKEYS.undo) &&
                !e.metaKey &&
                !e.ctrlKey &&
                !e.altKey
            ) {
                if (isPayingCast) {
                    e.preventDefault();
                    cancelCast({ gameId, playerId }).catch(reportError);
                } else if (isPayingActivation) {
                    e.preventDefault();
                    cancelActivation({ gameId, playerId }).catch(reportError);
                } else if (isPayingAttackTax) {
                    e.preventDefault();
                    cancelAttackTax({ gameId, playerId }).catch(reportError);
                }
                return;
            }
            if (
                matchesHotkey(e, HOTKEYS.passTurn) &&
                !e.repeat &&
                !e.metaKey &&
                !e.ctrlKey &&
                !e.altKey
            ) {
                // Pass Turn (issue #7423 — was Enter until the swap). Never
                // while a cost is being paid: ending the turn mid-payment
                // would strand the cast; U / Esc / Enter cancel it instead.
                if (isPayingCast || isPayingActivation || isPayingAttackTax)
                    return;
                e.preventDefault();
                if (hasPassTurnIntent) {
                    handleCancelAutoPass();
                } else if (!hasPendingIntent && !owesChoice) {
                    // Same window as Space's fall-through below: a P pressed
                    // before the payment banner renders must not end the turn.
                    // Nor while a choice or a graveyard target awaits this
                    // viewer: the server rejects every pass then (ADR 0047).
                    // Over a Pass Until Action this switches it to Pass Turn.
                    handleEndTurn();
                }
                return;
            }
            if (
                matchesHotkey(e, HOTKEYS.autoTap) &&
                !e.repeat &&
                !e.metaKey &&
                !e.ctrlKey &&
                !e.altKey
            ) {
                // Dedicated Auto-tap key: the same call the PaymentBanner /
                // AttackManaTaxBanner "Auto-tap" button makes. No-op when no
                // cost is being paid; also when a substitution is on offer
                // (nothing left to auto-tap, mirrors the banner).
                if (isSubstitutionOffered) return;
                if (isPayingCast || isPayingActivation) {
                    e.preventDefault();
                    autoTap({ gameId, playerId }).catch(reportError);
                } else if (isPayingAttackTax) {
                    e.preventDefault();
                    autoTapForAttackTax({ gameId, playerId }).catch(
                        reportError
                    );
                }
                return;
            }
            if (matchesHotkey(e, HOTKEYS.passPriority) && !e.repeat) {
                e.preventDefault();
                if (isSubstitutionOffered) {
                    // CR 701.67a — the banner's button is "Pay with mana" here,
                    // and there is nothing left to auto-tap.
                    declineSubstitution({ gameId, playerId }).catch(
                        reportError
                    );
                } else if (isPayingCast || isPayingActivation) {
                    // While the PaymentBanner is up, Space mirrors its
                    // "Auto-tap" button instead of passing priority.
                    autoTap({ gameId, playerId }).catch(reportError);
                } else if (isPayingAttackTax) {
                    // AttackManaTaxBanner is up: Space mirrors its "Auto-tap"
                    // button. Must precede isSelectingAttackers — the engine is
                    // waiting on attack-mana-tax input, so confirmAttackers here
                    // is rejected (ADR 0047).
                    autoTapForAttackTax({ gameId, playerId }).catch(
                        reportError
                    );
                } else if (pendingChoiceAction) {
                    // A mid-resolution choice is waiting on this viewer: Space
                    // mirrors the prompt's affirmative button. When not yet
                    // legal (mana uncovered / too few picks) it's a no-op —
                    // never falls through to a doomed passPriority.
                    if (pendingChoiceAction.canConfirm) {
                        pendingChoiceAction.confirm();
                    }
                } else if (attackAllConfirmOpen) {
                    // The confirmation dialog owns the keyboard while it is up
                    // — let its own focused button handle Space.
                } else if (
                    isSelectingAttackers &&
                    attackSequence.choosingTarget
                ) {
                    // CR 508.1b — a creature still needs its attack target (a
                    // click on the player's nameplate or a planeswalker): Space
                    // does nothing, so no shortcut silently sends it at the
                    // player and nothing confirms an undecided attack.
                } else if (isSelectingAttackers && selectedAttackerCount > 0) {
                    // At least one attacker already declared: Space means
                    // "Confirm Attackers" — it mirrors the pod's primary
                    // button, which reads the same way. Offering
                    // "Attack with all" here would silently widen a
                    // deliberate, hand-picked attack.
                    confirmAttackers({ gameId, playerId }).catch(reportError);
                } else if (
                    isSelectingAttackers &&
                    eligibleIds.length > 0 &&
                    !hasPendingIntent
                ) {
                    // Nothing declared yet: Space offers "Attack with all"
                    // rather than skipping the attack — but behind a
                    // confirmation, since it is the same reflex keystroke that
                    // used to mean "Skip Attack".
                    //
                    // Gated on "no intent in flight" because `attackerIds` is
                    // SERVER state: a Space pressed between clicking a creature
                    // and its `toggleAttacker` landing still saw an empty
                    // declaration and offered "Attack with all" — silently
                    // widening a deliberate, hand-picked attack, which is
                    // exactly what the branch above exists to prevent. Dropping
                    // the keystroke keeps the two branches consistent.
                    setAttackAllConfirmOpen(true);
                } else if (isSelectingAttackers && !hasPendingIntent) {
                    // Nothing can attack, so the only thing Space can mean is
                    // skipping the attack step.
                    confirmAttackers({ gameId, playerId }).catch(reportError);
                } else if (isSelectingBlockers) {
                    confirmBlockers({ gameId, playerId }).catch(reportError);
                } else if (isAssigningDamage) {
                    // Mirror the Confirm Damage button: only fire once every
                    // attacker's damage has been legally assigned.
                    if (allDamageAssigned) {
                        confirmDamage({ gameId, playerId }).catch(reportError);
                    }
                } else if (!hasPendingIntent) {
                    // The fall-through — and ONLY the fall-through — is gated on
                    // "no client intent in flight". Clicking a card to cast it
                    // opens the payment banner only after the round-trip; a
                    // Space pressed inside that window still saw no
                    // `pendingCast` and passed priority instead of auto-tapping,
                    // silently burning the turn. Drop the keystroke rather than
                    // reinterpret it (`pending-intent-store.ts`).
                    handlePass();
                }
            }
            if (matchesHotkey(e, HOTKEYS.passUntilAction) && !e.repeat) {
                e.preventDefault();
                if (isPayingCast) {
                    // PaymentBanner is up: Enter cancels the payment rather than
                    // arming Pass Until Action (never while a cost is being
                    // paid). Passing mid-payment would otherwise leave a stale
                    // cast the server later abandons — cancel cleanly here so
                    // the banner clears and nothing is passed in the same
                    // keystroke.
                    cancelCast({ gameId, playerId }).catch(reportError);
                } else if (isPayingActivation) {
                    cancelActivation({ gameId, playerId }).catch(reportError);
                } else if (isPayingAttackTax) {
                    // Same rationale as cast/activation: passing while an
                    // attack is parked on its tax is illegal (not priority), so
                    // Enter cancels the tax and drops the declaration cleanly.
                    cancelAttackTax({ gameId, playerId }).catch(reportError);
                } else if (hasPassUntilActionIntent) {
                    // Pass Until Action (issue #5782, on Enter since issue
                    // #7423): Enter again cancels it.
                    handleCancelAutoPass();
                } else if (!hasPendingIntent && !owesChoice) {
                    // Same window as Space's fall-through above: Enter meant as
                    // "cancel the payment I just started" must not arm a pass
                    // because the banner hasn't rendered yet. Same for a
                    // pending choice (ADR 0047): the pass would be rejected.
                    // Over a Pass Turn this switches it to Pass Until Action.
                    handlePassUntilAction();
                }
            }
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [
        isBusy,
        hasPendingIntent,
        handlePass,
        handleEndTurn,
        handlePassUntilAction,
        handleCancelAutoPass,
        hasPassTurnIntent,
        hasPassUntilActionIntent,
        isPayingCast,
        isPayingActivation,
        isPayingAttackTax,
        isSubstitutionOffered,
        autoTapForAttackTax,
        cancelAttackTax,
        pendingChoiceAction,
        owesChoice,
        autoTap,
        declineSubstitution,
        isSelectingAttackers,
        attackSequence,
        attackAllConfirmOpen,
        eligibleIds,
        selectedAttackerCount,
        isSelectingBlockers,
        isAssigningDamage,
        allDamageAssigned,
        cancelCast,
        cancelActivation,
        confirmAttackers,
        confirmBlockers,
        confirmDamage,
        reportError,
        manaLossConfirm.open,
        gameId,
        playerId,
    ]);

    // Escape cancels a pending cast/activation/attack-tax — same mutation as
    // the U hotkey above. `board.tsx` also binds Escape (bubble phase) to open
    // the pause menu, and its own `POPUP_SELECTORS` guard doesn't recognize
    // the payment banner (a plain draggable panel, not a radix dialog/popover),
    // so without this Escape fell through to the pause menu instead of
    // cancelling the payment. Listening on the CAPTURE phase and calling
    // stopPropagation puts this ahead of that bubble listener — same technique
    // as `reveal-notification-overlay.tsx`. Attached only while a cost is
    // actually pending, so Escape is otherwise untouched (pause menu, card
    // preview, etc. keep working normally).
    useEffect(() => {
        if (!isPayingCast && !isPayingActivation && !isPayingAttackTax) return;
        function onKeyDown(e: KeyboardEvent) {
            if (!matchesHotkey(e, HOTKEYS.cancel)) return;
            if (isEditableTarget(e.target)) return;
            if (isBusy) return;
            e.preventDefault();
            e.stopPropagation();
            if (isPayingCast) {
                cancelCast({ gameId, playerId }).catch(reportError);
            } else if (isPayingActivation) {
                cancelActivation({ gameId, playerId }).catch(reportError);
            } else if (isPayingAttackTax) {
                cancelAttackTax({ gameId, playerId }).catch(reportError);
            }
        }
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [
        isPayingCast,
        isPayingActivation,
        isPayingAttackTax,
        isBusy,
        cancelCast,
        cancelActivation,
        cancelAttackTax,
        reportError,
        gameId,
        playerId,
    ]);

    const actions: ControllerAction[] = [];

    // What the open payment still asks (issue #11647): the pod's band words it
    // and its action row carries the answers the mobile banner's buttons give.
    // CR 702.132a — while the assisting player answers, the caster owes
    // nothing and holds no priority: no payment to state (the board hides the
    // banner in the same two stages), and Auto-tap would be refused.
    const assistantAnswering =
        pendingCast?.assistChoice?.stage === "assistant-mana" ||
        pendingCast?.assistChoice?.stage === "assistant-pay";
    const payment =
        isPayingCast && pendingCast && !assistantAnswering
            ? describePaymentRequest({
                  kind: "cast",
                  pendingCast,
                  me: viewerPlayer,
              })
            : isPayingActivation && pendingActivation
              ? describePaymentRequest({
                    kind: "activation",
                    pendingActivation,
                    me: viewerPlayer,
                })
              : undefined;

    const runBusy = (fn: () => Promise<unknown>) => async () => {
        if (isBusy) return;
        setIsBusy(true);
        try {
            await fn();
        } catch (e) {
            reportError(e);
        } finally {
            setIsBusy(false);
        }
    };

    // A press on a standing intent's own button cancels it (issue #10457).
    const passTurnDescription = hasPassTurnIntent
        ? "Stop passing the turn"
        : "Auto-pass priority until the turn ends";

    // Pass Until Action (issue #5782) rides beside every Pass Turn offer; the
    // command row gives it its own slot next to Pass Turn.
    const passUntilActionDescriptor: ControllerAction = {
        key: "pass-until-action",
        description: hasPassUntilActionIntent
            ? "Stop passing until action"
            : "Keep passing until something needs you",
        label: "Pass Until Action",
        tone: "destructive",
        // Same as Enter: cancels a standing Pass Until Action, switches a
        // standing Pass Turn to it, arms it otherwise.
        disabled: isBusy || pendingChoiceAction !== null,
        shortcut: HOTKEYS.passUntilAction,
        onClick: togglePassUntilAction,
    };

    if (tapOther) {
        // Nothing is committed server-side until the last pick, so backing
        // out is always free.
        actions.push({
            key: "cancel-tap-other",
            description: "Back out of this mana ability",
            label: "Cancel",
            tone: "destructive",
            disabled: false,
            onClick: tapOther.cancel,
        });
    } else if (isPayingCast) {
        if (payment?.manaOwed) {
            actions.push({
                key: "auto-tap",
                description: "Tap lands for the cost",
                label: "Auto-tap",
                tone: "primary",
                disabled: isBusy,
                shortcut: HOTKEYS.autoTap,
                onClick: runBusy(() => autoTap({ gameId, playerId })),
            });
        }
        if (payment?.awaitingAssistHandoff) {
            actions.push({
                key: "finish-assist-mana",
                description: "Let the assisting player pay",
                label: "Done, let them pay",
                tone: "primary",
                disabled: isBusy,
                onClick: runBusy(() => finishAssistMana({ gameId, playerId })),
            });
        }
        if (payment?.substitutionOffered) {
            actions.push({
                key: "decline-substitution",
                description: "Pay with mana instead",
                label: "Pay with mana",
                tone: "primary",
                disabled: isBusy,
                shortcut: HOTKEYS.passPriority,
                onClick: runBusy(() =>
                    declineSubstitution({ gameId, playerId })
                ),
            });
        }
        actions.push({
            key: "cancel-cast",
            description: "Back out of casting this spell",
            shortcut: HOTKEYS.undo,
            label: "Cancel Cast",
            tone: "destructive",
            disabled: isBusy,
            onClick: runBusy(() => cancelCast({ gameId, playerId })),
        });
    } else if (isPayingActivation) {
        if (payment?.manaOwed) {
            actions.push({
                key: "auto-tap",
                description: "Tap lands for the cost",
                label: "Auto-tap",
                tone: "primary",
                disabled: isBusy,
                shortcut: HOTKEYS.autoTap,
                onClick: runBusy(() => autoTap({ gameId, playerId })),
            });
        }
        if (payment?.awaitingAssistHandoff) {
            actions.push({
                key: "finish-assist-mana",
                description: "Let the assisting player pay",
                label: "Done, let them pay",
                tone: "primary",
                disabled: isBusy,
                onClick: runBusy(() => finishAssistMana({ gameId, playerId })),
            });
        }
        if (payment?.substitutionOffered) {
            actions.push({
                key: "decline-substitution",
                description: "Pay with mana instead",
                label: "Pay with mana",
                tone: "primary",
                disabled: isBusy,
                shortcut: HOTKEYS.passPriority,
                onClick: runBusy(() =>
                    declineSubstitution({ gameId, playerId })
                ),
            });
        }
        actions.push({
            key: "cancel-activation",
            description: "Back out of activating this ability",
            shortcut: HOTKEYS.undo,
            label: "Cancel Ability",
            tone: "destructive",
            disabled: isBusy,
            onClick: runBusy(() => cancelActivation({ gameId, playerId })),
        });
    } else if (isPayingAttackTax) {
        // The parked attack tax mirrors a cast: the pod shows only Cancel (the
        // Auto-tap affordance lives on AttackManaTaxBanner). Must precede
        // isSelectingAttackers so the pod does not offer a doomed
        // "Confirm Attackers" while the engine waits on tax input.
        actions.push({
            key: "auto-tap",
            description: "Tap lands for the attack tax",
            label: "Auto-tap",
            tone: "primary",
            disabled: isBusy,
            shortcut: HOTKEYS.autoTap,
            onClick: runBusy(() => autoTapForAttackTax({ gameId, playerId })),
        });
        actions.push({
            key: "cancel-attack-tax",
            description: "Drop the attack that owes this cost",
            shortcut: HOTKEYS.undo,
            label: "Cancel Attack",
            tone: "destructive",
            disabled: isBusy,
            onClick: runBusy(() => cancelAttackTax({ gameId, playerId })),
        });
    } else if (isChoosingTargets && pendingTarget) {
        // CR 601.2c (issue #11647): Done and Cancel live in the pod's action
        // row; the board highlights what can be picked.
        const view = describeTargetRequest(pendingTarget);
        if (divide.active) {
            actions.push({
                key: "confirm-targets",
                description: "Finish dividing and confirm the targets",
                label: divideKindLabels(divide.kind).submit,
                tone: "primary",
                disabled: isBusy || divide.isPending || !divide.canSubmit,
                onClick: () => void divide.submit(),
            });
        } else if (view.done.shown) {
            actions.push({
                key: "confirm-targets",
                description: "Confirm the targets you picked",
                label: "Done",
                tone: "primary",
                disabled: isBusy || !view.done.enabled,
                onClick: runBusy(() => confirmTargets({ gameId, playerId })),
            });
        }
        actions.push({
            key: "cancel-targets",
            description:
                view.cancelLabel === "Cancel"
                    ? "Back out of choosing targets"
                    : "Keep the targets as they are",
            label: view.cancelLabel,
            tone: "destructive",
            disabled: isBusy,
            onClick: runBusy(() => cancelTarget({ gameId, playerId })),
        });
    } else if (attackSacrifice) {
        // The cost is mandatory once attackers are confirmed: nothing to
        // confirm or cancel, only the board's highlighted permanents to click.
    } else if (isSelectingAttackers && attackSequence.active) {
        // "Attack with all" destination sequence (design 2026-07-23): the
        // current attacker needs its target chosen explicitly (CR 508.1b) — a
        // planeswalker click or the defending player's nameplate, handled on
        // the board. The button only reports progress and never advances;
        // Confirm is withheld until the sequence completes.
        actions.push({
            key: "assign-attack-target-next",
            description: "Click a planeswalker or the defending player",
            label: `Choose a target (${attackSequence.index + 1}/${attackSequence.order.length})`,
            tone: "primary",
            disabled: true,
            onClick: () => {},
        });
        actions.push({
            key: "cancel-attack-sequence",
            description: "Stop choosing targets for the attack",
            label: "Cancel",
            tone: "destructive",
            disabled: isBusy,
            onClick: () => attackSequence.reset(),
        });
        // Pass Turn stays available throughout the sequence (design §6): the
        // server auto-confirms the current declaration on the way out.
        actions.push({
            key: "pass-turn-attackers",
            description: passTurnDescription,
            label: "Pass Turn",
            tone: "destructive",
            disabled: isBusy || pendingChoiceAction !== null,
            shortcut: HOTKEYS.passTurn,
            onClick: togglePassTurn,
        });
        actions.push(passUntilActionDescriptor);
    } else if (isSelectingAttackers) {
        const confirmAttackersAction: ControllerAction = {
            key: "confirm-attackers",
            description:
                selectedAttackerIds.length > 0
                    ? "Send the selected creatures into combat"
                    : "Move on without declaring any attackers",
            // Space confirms a hand-picked declaration, or skips when nothing
            // can attack; with attackers available and none picked it offers
            // "Attack with all" instead (the keydown effect above).
            shortcut:
                selectedAttackerIds.length > 0 || eligibleIds.length === 0
                    ? HOTKEYS.passPriority
                    : undefined,
            label:
                selectedAttackerIds.length > 0
                    ? `Confirm Attackers (${selectedAttackerIds.length})`
                    : "Skip Attack",
            tone: "primary",
            // CR 508.1b — creatures still awaiting their attack target block
            // the confirmation.
            disabled: isBusy || attackSequence.choosingTarget,
            onClick: runBusy(() => confirmAttackers({ gameId, playerId })),
        };
        if (eligibleIds.length > 0 && selectedAttackerIds.length === 0) {
            // Nothing declared yet (issue #10973): "Attack with all" leads, so
            // it takes the centre slot where "Pass" just was, and "Skip
            // Attack" drops to a secondary action. A reflex click on the big
            // pill used to confirm an empty declaration; now it opens the
            // same confirmation Space opens, so click and Space agree and a
            // stray click costs nothing.
            actions.push({
                key: "attack-with-all",
                description: "Declare every creature that can attack",
                shortcut: HOTKEYS.passPriority,
                label: `Attack with all (${eligibleIds.length})`,
                tone: "primary",
                // Like Space and Confirm above: nothing is offered while a
                // creature still awaits its attack target.
                disabled: isBusy || attackSequence.choosingTarget,
                // Same gate as the Space branch: a click landing before a
                // creature's `toggleAttacker` round-trip still sees an empty
                // declaration and must not offer to widen it.
                onClick: () => {
                    if (!hasPendingIntent) setAttackAllConfirmOpen(true);
                },
            });
            actions.push(confirmAttackersAction);
        } else {
            actions.push(confirmAttackersAction);
            if (eligibleIds.length > 0) {
                // A hand-picked declaration already stands: the immediate
                // attack-all stays a side action, as before.
                actions.push({
                    key: "attack-with-all",
                    description: "Declare every creature that can attack",
                    label: `Attack with all (${eligibleIds.length})`,
                    tone: "primary",
                    disabled: isBusy,
                    onClick: handleAttackAll,
                });
            }
        }
        actions.push({
            key: "pass-turn-attackers",
            description: passTurnDescription,
            label: "Pass Turn",
            tone: "destructive",
            disabled: isBusy || pendingChoiceAction !== null,
            shortcut: HOTKEYS.passTurn,
            onClick: togglePassTurn,
        });
        actions.push(passUntilActionDescriptor);
    } else if (isSelectingBlockers) {
        actions.push({
            key: "confirm-blockers",
            description:
                blockerCount > 0
                    ? "Lock in the blocks you declared"
                    : "Let every attacker through unblocked",
            shortcut: HOTKEYS.passPriority,
            label:
                blockerCount > 0
                    ? `Confirm Blockers (${blockerCount})`
                    : "No Blockers",
            tone: "primary",
            disabled: isBusy,
            onClick: runBusy(() => confirmBlockers({ gameId, playerId })),
        });
        actions.push({
            key: "pass-turn-blockers",
            description: passTurnDescription,
            label: "Pass Turn",
            tone: "destructive",
            disabled: isBusy || pendingChoiceAction !== null,
            shortcut: HOTKEYS.passTurn,
            onClick: togglePassTurn,
        });
        actions.push(passUntilActionDescriptor);
    } else if (isAssigningDamage) {
        actions.push({
            key: "confirm-damage",
            description: "Lock in how combat damage is dealt",
            shortcut: HOTKEYS.passPriority,
            label: "Confirm Damage",
            tone: "primary",
            disabled: isBusy || !allDamageAssigned,
            onClick: runBusy(() => confirmDamage({ gameId, playerId })),
        });
    } else if (hasPriority) {
        actions.push({
            key: "pass",
            description: "Pass priority without taking an action",
            // Space passes — unless a choice of this viewer's is open: the
            // server hands the chooser priority, but Space then confirms the
            // prompt (the keydown effect above), and the prompt's own button
            // carries that keycap.
            shortcut: pendingChoiceAction ? undefined : HOTKEYS.passPriority,
            label: "Pass",
            tone: "primary",
            // A pending choice (ADR 0047): the server rejects every pass.
            disabled: isBusy || pendingChoiceAction !== null,
            onClick: handlePass,
        });
        actions.push({
            key: "pass-turn",
            description: passTurnDescription,
            label: "Pass Turn",
            tone: "destructive",
            disabled: isBusy || pendingChoiceAction !== null,
            shortcut: HOTKEYS.passTurn,
            onClick: togglePassTurn,
        });
        actions.push(passUntilActionDescriptor);
        if (shortcut.offer) {
            // A side pill, never the call to action: Pass stays the primary.
            actions.push({
                key: "repeat-shortcut",
                description: "Propose repeating the loop you just took",
                label: `Repeat ×${shortcut.offer.repetitions}`,
                tone: "primary",
                pill: true,
                disabled: isBusy || pendingChoiceAction !== null,
                onClick: runBusy(shortcut.propose),
            });
        }
    } else if (waitingOnOpponent) {
        actions.push({
            key: "waiting-opponent",
            description: "Nothing to do until they decide",
            label: opponentSelectingAttackers
                ? "Opponent declaring attackers..."
                : "Opponent declaring blockers...",
            tone: "primary",
            disabled: true,
            pill: true,
            onClick: () => {},
        });
    } else if (isAutoPass) {
        actions.push({
            key: "auto-pass",
            description: "Passing until the turn ends; click to stop",
            label: "Auto-passing... (cancel)",
            tone: "destructive",
            disabled: isBusy,
            pill: true,
            onClick: handleCancelAutoPass,
        });
    } else if (isPassUntilAction) {
        actions.push({
            key: "passing-until-action",
            description: "Passing until something needs you; click to stop",
            label: "Passing until action... (cancel)",
            tone: "destructive",
            disabled: isBusy,
            pill: true,
            onClick: handleCancelAutoPass,
        });
    }

    // Queued Pass Turn intent (issue #157): the player pressed P without
    // priority. Surfaced independently of the priority-driven branches above
    // so it stays visible while waiting for priority to return. Mutually
    // exclusive with isAutoPass (the engine clears the queue once it fires).
    if (isQueuedEndTurn) {
        actions.push({
            key: "queued-end-turn",
            description: "Fires when priority returns; click to cancel",
            label: "Pass Turn queued (cancel)",
            tone: "destructive",
            disabled: isBusy,
            pill: true,
            onClick: handleCancelAutoPass,
        });
    }
    if (isQueuedPassUntilAction) {
        actions.push({
            key: "queued-pass-until-action",
            description: "Fires when priority returns; click to cancel",
            label: "Pass Until Action queued (cancel)",
            tone: "destructive",
            disabled: isBusy,
            pill: true,
            onClick: handleCancelAutoPass,
        });
    }

    const isDeclaringMulligan =
        phase === "MULLIGAN" &&
        !!mulligan &&
        !mulligan.bottoming &&
        mulligan.declaringPlayerId === playerId;
    // An owed input, as opposed to a plain priority window (issue #11686):
    // the game is BLOCKED on the viewer, which the pod paints amber. Payments
    // and an open choice come before the declaration they interrupt.
    const isSequencingAttack = isSelectingAttackers && attackSequence.active;
    const request: ControllerRequest | undefined = tapOther
        ? "tap-other"
        : isPayingCast
          ? "pay-cast"
          : isPayingActivation
            ? "pay-activation"
            : isPayingAttackTax
              ? "pay-attack-tax"
              : pendingChoiceAction
                ? "choice"
                : isChoosingTargets
                  ? "targets"
                  : attackSacrifice
                    ? "sacrifice"
                    : isSequencingAttack
                      ? "attack-target"
                      : isSelectingAttackers
                        ? "attackers"
                        : isSelectingBlockers
                          ? "blockers"
                          : isAssigningDamage
                            ? "damage"
                            : isDeclaringMulligan
                              ? "mulligan"
                              : undefined;
    const targetView =
        request === "targets" && pendingTarget
            ? describeTargetRequest(pendingTarget)
            : undefined;
    const requestProgress =
        request === "attack-target"
            ? `${attackSequence.index + 1} of ${attackSequence.order.length}`
            : request === "sacrifice" && attackSacrifice
              ? `${attackSacrifice.picked.length} of ${attackSacrifice.requirements.reduce((n, r) => n + r.count, 0)}`
              : request === "tap-other"
                ? tapOther?.progress
                : targetView?.progress;
    const attackTaxTotal = Object.values(
        combat?.pendingAttackManaTax?.cost ?? {}
    ).reduce<number>((n, v) => n + (typeof v === "number" ? v : 0), 0);
    let requestDetail: string | undefined;
    if (tapOther) {
        requestDetail = tapOther.detail;
    } else if (payment) {
        requestDetail = `${payment.cardName}: ${payment.subtitle}`;
    } else if (request === "pay-attack-tax") {
        requestDetail = `Pay ${attackTaxTotal} to attack, or cancel`;
    } else if (request === "targets" && targetView) {
        const { cardName, provenance } = describeTargetSource(
            pendingTarget!,
            allPlayers,
            stackItems
        );
        const source = provenance
            ? `${cardName} — ${formatModeTargetProvenance(provenance)}`
            : cardName;
        requestDetail = `${source}: ${
            divide.active
                ? `divide ${divideKindLabels(divide.kind).budget}, ${divide.remaining} left`
                : targetView.hint
        }`;
    } else if (request === "sacrifice" && attackSacrifice) {
        requestDetail = `${describeSacrificeChoice(attackSacrifice)} to attack`;
    }
    // An owed input beats a standing pass: the server halts the pass for it
    // and keeps the intent armed, so nothing moves until the viewer answers.
    let cue: ControllerCue;
    if (request) {
        cue = "mine";
    } else if (hasPassIntent) {
        cue = "auto-passing";
    } else if (hasPriority) {
        cue = "mine";
    } else if (waitingOnOpponent) {
        cue = "waiting";
    } else {
        cue = "opponent";
    }

    // The dialog is only meaningful while attackers are being declared with
    // something able to attack — a phase change or the last eligible creature
    // leaving the board must not strand it open.
    const attackAllConfirm: AttackAllConfirm = {
        open:
            attackAllConfirmOpen &&
            isSelectingAttackers &&
            !attackSequence.active &&
            eligibleIds.length > 0,
        eligibleCount: eligibleIds.length,
        confirm: () => {
            setAttackAllConfirmOpen(false);
            void handleAttackAll();
        },
        cancel: () => setAttackAllConfirmOpen(false),
    };

    return {
        cue,
        request,
        requestProgress,
        requestDetail,
        actions,
        isAutoPass,
        isQueuedEndTurn,
        isPassUntilAction,
        isQueuedPassUntilAction,
        attackAllConfirm,
        manaLossConfirm,
    };
}
