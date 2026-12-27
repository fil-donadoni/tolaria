import { applyMeldArrangement, raiseMeldArrangement } from "./meld";
import {
    applyGraveyardArrangement,
    raiseGraveyardArrangement,
    withGraveyardArrivalBatch,
} from "./graveyardOrder";
import { copyExceptName } from "../cards/cardNames";
import {
    activeLegendRuleExemptions,
    isLegendRuleExempt,
} from "./legendRuleExemption";
import { hasCopiableSupertype } from "../cards/snowReads";
import { findPermanent } from "./lookup";
import { rematerialiseTimedCopies } from "./copy";
import { markLethalDamageDeparture } from "./feedbackEvents";
import type { LegendRuleExemption } from "./legendRuleExemption";
import type { CardInstanceState, GameState } from "./state";
import {
    auraEnchantsPlayers,
    hostMatchesEnchantRestriction,
    destroyWithReplacements,
    endGame,
    getOpponentId,
    processPendingActionTriggers,
    recomputeContinuousEffects,
    refreshLandPlayLock,
    removePermanentFromCombat,
    removePermanentTo,
    revertControlChange,
    unapplyAuraControlChange,
    stopApplyingStaticEffects,
    withCardsExiledBatch,
    withCardsPutIntoLibraryBatch,
    narrowLibraryPositionToChooser,
} from "./state";
import { syncLayers2to5 } from "./layers2to5";
import {
    liveStaticDefinition,
    isAura,
    isCreature,
    isPlaneswalker,
    POISON_LOSS_COUNTERS,
} from "./constants";
import { revertBestow } from "./bestow";
import { refreshOffBattlefieldCharacteristics } from "./zoneCharacteristics";
import {
    beginLayer7Pass,
    getEffectivePower,
    getEffectivePT,
    getEffectiveToughness,
    isSourceTappedLive,
} from "./layers";
import { checkDayNight } from "./dayNight";
import { checkStaticDesignationGrants } from "./designationGrants";
import { checkStartYourEnginesSBA } from "./speed";
import { checkCardCopySBA } from "./castCopy";
import { checkPreparedCopySBA } from "./prepare";
import { isProtectedFromSource } from "./protection";
import { isGuardedAgainst } from "./permanentGuard";
import {
    applyLoseGameReplacements,
    rewriteReplacementChoicePossible,
    subjectReplacementChoicePossible,
} from "./replacements";
import {
    enqueueReplacementOrderChoices,
    isReplacementChoiceSessionOpen,
    probeReplacementOrderChoices,
    withReplacementChoiceSession,
} from "./replacementOrder";
import { applyStateTriggers } from "./triggers";
import { tryGetDefinition } from "../cards";
import {
    finalChapter,
    hasChapterAbilityOnStack,
    isSaga,
    loreCounters,
} from "./sagas";

/** A player found to meet a loss condition during a single game-over sweep. */
type LossEntry = { playerId: string; reason: "life" | "decked" | "poison" };

/** CR 704.5a/b/c — does this player currently meet a loss condition? Returns
 *  the reason, or null if they survive. Loss replacements (CR 614) are applied
 *  here, BEFORE the player is counted as a loser: a "you don't lose the game"
 *  replacement that consumes the event means the player did not lose, which is
 *  what preserves (or breaks) simultaneity in the caller. */
function playerLossReason(
    state: GameState,
    player: GameState["players"][number]
): "life" | "decked" | "poison" | null {
    if (player.life <= 0) {
        // CR 614 — Lich's "you don't lose the game" replacement can consume
        // the loss event. If the replacement returns null, the player
        // survives this check; the loss can re-fire on a subsequent SBA
        // sweep if the replacement source has left play in the meantime.
        const survived =
            applyLoseGameReplacements(state, {
                kind: "lose-game",
                playerId: player.id,
                reason: "life-zero",
            }) === null;
        return survived ? null : "life";
    }
    if (player.hasDrawnFromEmpty) {
        // CR 704.5b — a player who attempted to draw from an empty library
        // loses. Routed through the same CR 614 loss-replacement framework as
        // life-zero and poison, so a "you don't lose the game" replacement
        // scoped to this reason can intercept it. Unlike a life total, the
        // condition is an EVENT window — "since the last time state-based
        // actions were checked" — so a consumed loss closes it: the flag is
        // cleared, and only a further empty-library draw reopens it. A
        // consumed decked loss falls through: the player may still meet
        // another condition (poison) in the same sweep.
        const survived =
            applyLoseGameReplacements(state, {
                kind: "lose-game",
                playerId: player.id,
                reason: "decked",
            }) === null;
        if (!survived) return "decked";
        delete player.hasDrawnFromEmpty;
    }
    if ((player.poisonCounters ?? 0) >= POISON_LOSS_COUNTERS) {
        // CR 704.5c — a player with ten or more poison counters loses the
        // game. Routed through the same loss-replacement framework as
        // life-zero (CR 614) so a "you don't lose the game" replacement
        // can intercept it.
        const survived =
            applyLoseGameReplacements(state, {
                kind: "lose-game",
                playerId: player.id,
                reason: "poison",
            }) === null;
        return survived ? null : "poison";
    }
    return null;
}

/**
 * Check State-Based Actions related to game ending (CR 704.5).
 * Returns true if the game is over (sets state.gameOver).
 *
 * Checked conditions:
 * - CR 704.5a: A player with 0 or less life loses.
 * - CR 704.5b: A player who attempted to draw from an empty library loses.
 * - CR 704.5c: A player with ten or more poison counters loses.
 *
 * CR 704.5 — all loss conditions are checked simultaneously in a single sweep,
 * not one player at a time. CR 104.4a — if all the players still in the game
 * lose simultaneously, the game is a draw. So this collects EVERY player meeting
 * a loss condition this sweep (running each player's CR 614 loss replacements
 * first); if more than one loses (i.e. all remaining players in a 2-player
 * game), the game is a draw with no winner/loser. Otherwise the lone loser's
 * opponent wins, exactly as before.
 */
export function checkGameOverSBA(state: GameState): boolean {
    if (state.gameOver) return true;

    const losers: LossEntry[] = [];
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const reason = playerLossReason(state, player);
        if (reason) losers.push({ playerId: player.id, reason });
    }

    if (losers.length === 0) return false;

    if (losers.length > 1) {
        // CR 104.4a — all remaining players lost simultaneously → draw. Match
        // the existing draw shape (Divine Intervention, see SpellContext
        // .drawGame): empty winner/loser, reason "draw", isDraw flag set.
        endGame(state, {
            winnerId: "",
            loserId: "",
            reason: "draw",
            isDraw: true,
        });
        return true;
    }

    const [loser] = losers;
    endGame(state, {
        winnerId: getOpponentId(state, loser.playerId),
        loserId: loser.playerId,
        reason: loser.reason,
    });
    return true;
}

/**
 * CR 704.5m — if an Aura is attached to an illegal object or player, or is
 * not attached at all, it is put into its owner's graveyard. Also enforces
 * CR 702.16c: an Aura of color X attached to a permanent with protection
 * from X goes to the graveyard. CR 702.16n exempts auras that carry the
 * "this effect doesn't remove this Aura" rider — see
 * `CardDefinition.exemptFromProtectionDetach`.
 *
 * Illegal host means: no longer on the battlefield, or no longer satisfies
 * the aura's enchant restriction. That restriction comes from
 * `resolveEnchantRestriction` (state.ts) — the SAME single predicate the CR
 * 303.4f candidate scan offers hosts from, reading the same
 * battlefield-scoped data, so what is offered and what is enforced cannot
 * disagree. It collects EVERY instance of enchant the object has (CR 702.5c:
 * "all of them apply") — its RUNTIME grant ("it becomes an Aura with enchant
 * creature", `grantedEnchantRestriction`) and its printed `targetRequirement`
 * (Control Magic requires a Creature, Steal Artifact an Artifact) — and the
 * host must match all of them. An object with no enchant ability at all has
 * no legal host and is binned here.
 *
 * Called after any action that may invalidate an attachment: resolution,
 * combat damage, destroy effects, acquiring protection, etc.
 */
export function checkAuraAttachmentSBA(state: GameState): boolean {
    const toDetach: string[] = [];
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if (!isAura(card)) continue;
            const hostId = card.attachedTo;
            if (!hostId) {
                toDetach.push(card.id);
                continue;
            }
            // CR 303.4 "Enchant player" — a player is a legal host in its own
            // right (never a battlefield object, so `findOnBattlefield` below
            // would never find it). This engine's card pool models no
            // player-scoped protection-from-color or cantBeEnchanted guard, so
            // an Aura still attached to a player currently in the game (this
            // engine never drops a player from `state.players` mid-game — CR
            // 800.4a elimination isn't modeled) stays legally attached as
            // long as its own restriction still names `"player"` (a
            // text-changing effect could, in principle, rewrite it away, CR
            // 612.6).
            if (state.players.some((p) => p.id === hostId)) {
                if (!auraEnchantsPlayers(card)) toDetach.push(card.id);
                continue;
            }
            const host = findOnBattlefield(state, hostId);
            if (!host || !hostMatchesEnchantRestriction(host, card)) {
                toDetach.push(card.id);
                continue;
            }
            // CR 702.16c: protected host with matching-quality aura →
            // graveyard. CR 702.16n exemption short-circuits the check.
            if (isAuraBlockedByProtection(card, host)) {
                toDetach.push(card.id);
            }
        }
    }
    // Defer mutation so iteration isn't affected. removePermanentTo also
    // reverts any keyword grants this aura applied to its host (if still
    // present), keeping read-time lookups consistent.
    for (let i = 0; i < toDetach.length; i++) {
        const id = toDetach[i];
        // CR 702.103f — "If a bestowed Aura becomes unattached, it ceases to
        // be bestowed. If a bestowed Aura is attached to an illegal object or
        // player, it becomes unattached and ceases to be bestowed. This is an
        // exception to rule 704.5m." So a BESTOWED Aura reaching this loop is
        // not put into its owner's graveyard: it reverts to its printed type
        // line (a creature again) and STAYS on the battlefield — structurally
        // the Equipment treatment of CR 704.5n (`checkAttachmentSBA` below),
        // reached through the SAME legality verdict the loop above already
        // computed rather than through a second, parallel predicate. Deciding
        // it here (and not in a separate sweep ordered before this one) is
        // what keeps the OFFERED and the ENFORCED host sets in agreement: any
        // future narrowing of aura legality applies to bestow automatically.
        //
        // CR 611.3a — but "stays on the battlefield" is NOT "keeps applying":
        // a static ability's continuous effect "applies at any given moment to
        // whatever its text indicates", and "enchanted creature" indicates
        // nothing once the Aura is unattached. So every effect this object was
        // applying THROUGH the attachment ends right here, and
        // the release has to be explicit because the two paths that normally
        // do it are both skipped on this branch: `removePermanentTo` below
        // (the CR 704.5m graveyard road) and the CR 704.5n Equipment branch
        // (`checkAttachmentSBA`), which unapplies before clearing
        // `attachedTo` for exactly this reason. Without it a bestowed Aura
        // that granted its host a keyword leaves the grant on the host
        // indefinitely — the host's `grantedStaticAbilities` entry documents
        // itself as removed "when the aura unattaches", and nothing else on
        // this road removes it. Order matters twice over:
        // `unapplyAuraControlChange` reads `attachedTo` (which `revertBestow`
        // clears), and both reads happen while the object still LOOKS like
        // the Aura it was.
        const bestowed = findOnBattlefield(state, id);
        if (bestowed?.bestowed) {
            unapplyAuraControlChange(state, bestowed);
            stopApplyingStaticEffects(state, bestowed);
            revertBestow(bestowed);
            // CR 613.1d (PRD #2064 S4) — `revertBestow` re-seated the object's
            // layer-4 BASES; this is the board-wide recompute that replays
            // every SOURCE-provenance effect still applying to it over them
            // (the one-card recompose inside `revertBestow` cannot see them).
            syncLayers2to5(state);
            continue;
        }
        removePermanentTo(state, id, "graveyard");
    }
    return toDetach.length > 0;
}

/**
 * CR 704.5n (ADR 0065's unified attachment model, issue #1311) — if an
 * Equipment-kind attachment (an Equipment subtype permanent — today only a
 * Reconfigure permanent while attached, CR 702.151b) is attached to an
 * illegal permanent, it becomes unattached and REMAINS on the battlefield —
 * unlike an Aura, which is put into its owner's graveyard (CR 704.5m,
 * `checkAuraAttachmentSBA` above). Illegal means: the host has left the
 * battlefield, the host has stopped being a creature, or — CR 702.16d, issue
 * #1120 — the host has PROTECTION from a quality the Equipment has ("A
 * permanent with protection can't be equipped by Equipment that have the
 * stated quality … Such Equipment become unattached from that permanent as a
 * state-based action, but remain on the battlefield"). The protection clause
 * covers every quality family the parser names (colour, player, and the
 * CHARACTERISTIC form Tsabo Tavoc introduced) because it reads the SAME
 * `isProtectedFromSource` predicate the Aura clause (702.16c) and the
 * targeting / damage / blocking clauses read. Equipment legality is otherwise
 * CONTROL-INDEPENDENT (CR 301.5c) — an Equipment can legally sit on a
 * creature its controller doesn't control, so losing control of the host is
 * NOT an illegal-attachment condition here. Note CR 702.16n/p's
 * `exemptFromProtectionDetach` carve-out is Aura-only (it is written for Auras
 * that grant the protection they'd otherwise be removed by), so it
 * deliberately does not apply on this branch.
 *
 * Scope: `attachedTo` is currently set by exactly two attachment kinds — an
 * Aura (handled above) and an Equipment-subtype permanent (Reconfigure
 * today; a future plain-Equip card, #776, reuses this SAME branch with no
 * change). A Fortification (CR 704.5n's other kind) has no card here and is
 * left untouched until it is explicitly added.
 *
 * CR 704.5p — every OTHER attached permanent (a battle or creature, or a
 * permanent that is neither an Aura, an Equipment nor a Fortification) also
 * becomes unattached and remains on the battlefield. Same detach-in-place
 * road as the Equipment branch: an Equipment that has become a creature, and
 * any non-attachment permanent still carrying an `attachedTo` (an Equipment
 * that lost the subtype, CR 301.5c).
 */
export function checkAttachmentSBA(state: GameState): boolean {
    const toDetach: string[] = [];
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if (isAura(card)) continue; // handled by checkAuraAttachmentSBA
            if (!card.attachedTo) continue;
            if (card.subtypes.includes("Fortification")) continue;
            if (!card.subtypes.includes("Equipment")) {
                // CR 704.5p — not an Aura, Equipment or Fortification.
                toDetach.push(card.id);
                continue;
            }
            const host = findOnBattlefield(state, card.attachedTo);
            if (
                // CR 704.5p / 301.5c — an Equipment that's also a creature
                // becomes unattached. Scoped to an `animation` (a "becomes a
                // creature" effect, Iron Man Armor): a Reconfigure Equipment's
                // printed creature type is removed while attached (CR
                // 702.151b) by a static the raw `types` here do not yet
                // reflect.
                (card.animation !== undefined && isCreature(card)) ||
                !host ||
                !isCreature(host) ||
                // CR 702.16d — protection unattaches the Equipment. CR
                // 112.1: an Equipment is a permanent, never a spell.
                isProtectedFromSource(host, card, false)
            ) {
                toDetach.push(card.id);
            }
        }
    }
    for (let i = 0; i < toDetach.length; i++) {
        const id = toDetach[i];
        const found = findOnBattlefield(state, id);
        if (!found) continue;
        stopApplyingStaticEffects(state, found);
        found.attachedTo = undefined;
    }
    return toDetach.length > 0;
}

/**
 * CR 704.5z / CR 303.7a — if a permanent has more than one Role controlled by
 * the same player attached to it, each of those Roles except the one with the
 * most recent timestamp is put into its owner's graveyard. The timestamp is
 * `staticSeq` (CR 613.7): minted as the Role starts applying to its host, and
 * again if it is moved to another one (CR 701.3c). A tie keeps the later one
 * on the battlefield, which entered last.
 */
export function checkRoleUniquenessSBA(state: GameState): boolean {
    let newest: Map<string, CardInstanceState> | undefined;
    const doomed: string[] = [];
    for (let i = 0; i < state.players.length; i++) {
        const cardList = state.players[i].battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const role = cardList[j];
            if (!role.attachedTo || !role.subtypes.includes("Role")) continue;
            newest ??= new Map();
            const key = `${role.controllerId}|${role.attachedTo}`;
            const kept = newest.get(key);
            if (kept && (kept.staticSeq ?? 0) > (role.staticSeq ?? 0)) {
                doomed.push(role.id);
                continue;
            }
            if (kept) doomed.push(kept.id);
            newest.set(key, role);
        }
    }
    for (let i = 0; i < doomed.length; i++) {
        removePermanentTo(state, doomed[i], "graveyard");
    }
    return doomed.length > 0;
}

/** CR 702.16c with the 702.16n exemption: true when the aura's color matches
 *  a protection the host has AND the aura does not carry the self-remove
 *  exemption. */
function isAuraBlockedByProtection(
    aura: CardInstanceState,
    host: CardInstanceState
): boolean {
    const cardId = (aura.card as { id?: string }).id;
    const def = cardId ? tryGetDefinition(cardId) : null;
    if (def?.exemptFromProtectionDetach) return false;
    // CR 112.1 — an ATTACHED Aura is a permanent, never a spell (the Aura
    // SPELL's own targeting legality is CR 702.16b, checked at 608.2b).
    return isProtectedFromSource(host, aura, false);
}

function findOnBattlefield(
    state: GameState,
    id: string
): CardInstanceState | null {
    const pList = state.players;
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        const found = p.battlefield.find((c) => c.id === id);
        if (found) return found;
    }
    return null;
}

/** CR 704.5d — a token in any zone other than the battlefield ceases to
 *  exist. The token briefly enters the destination zone (so death triggers
 *  see it leave the battlefield), then this SBA wipes it away.
 *
 *  A zone holding no token is left as it is, not rebuilt (issue #10025): the
 *  sweep runs this at every check over both libraries, and a zone with a
 *  token in it is the rare case. */
export function checkTokenExistenceSBA(state: GameState): boolean {
    let removed = false;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const zoneList = ["graveyard", "exile", "hand", "library"] as const;
        for (let j = 0; j < zoneList.length; j++) {
            const zone = zoneList[j];
            const list = player[zone];
            if (!list.some((c) => c.isToken)) continue;
            const kept = list.filter((c) => !c.isToken);
            if (kept.length !== list.length) {
                player[zone] = kept;
                removed = true;
            }
        }
    }
    return removed;
}

/** CR 715.4 (ADR 0078) — "If the number of lore counters on a Saga permanent
 *  WITH ONE OR MORE CHAPTER ABILITIES is greater than or equal to its final
 *  chapter number, and it isn't the source of a chapter ability that has
 *  triggered but not yet left the stack, that Saga's controller sacrifices it.
 *  This state-based action doesn't use the stack."
 *
 *  Three gates, each load-bearing:
 *
 *  1. **Has at least one EFFECTIVE chapter ability.** New in the 2026 rules.
 *     A Saga under Blood Moon / Humility loses its chapter abilities and is
 *     therefore NOT sacrificed — it keeps the lore counters it had, stops
 *     advancing (the matching gate on the CR 715.3c turn-based action), and
 *     persists inert. The pre-2026 rules had no gate, so a stripped Saga's
 *     final chapter collapsed to 0, `lore >= 0` was trivially true, and it
 *     died immediately. This inversion is the rules working correctly.
 *  2. **`lore >= finalChapter`,** with the final chapter DERIVED from those
 *     effective abilities (CR 715.2d) rather than declared.
 *  3. **No chapter ability of THIS Saga on the stack** — narrower than "any
 *     trigger sourced from this Saga", so a granted trigger (Backup-style)
 *     cannot defer the sacrifice for a turn. See `hasChapterAbilityOnStack`
 *     for the trigger-before-SBA ordering invariant this depends on.
 *
 *  The departure is a genuine sacrifice (CR 701.21), passed as the `cause` so
 *  leave-the-battlefield triggers can tell it from a bounce or a destroy. */
export function checkSagaSacrificeSBA(state: GameState): boolean {
    let sacrificedAny = false;
    for (;;) {
        let sacrificed = false;
        const playerList = state.players;
        for (let i = 0; i < playerList.length; i++) {
            const player = playerList[i];
            const victim = player.battlefield.find((card) => {
                if (!isSaga(card)) return false;
                const final = finalChapter(card);
                // `finalChapter` is 0 exactly when the Saga has no effective
                // chapter abilities, so this single test covers gates 1 and 2.
                if (final === 0) return false;
                if (loreCounters(card) < final) return false;
                return !hasChapterAbilityOnStack(state, card);
            });
            if (victim) {
                removePermanentTo(state, victim.id, "graveyard", "sacrifice");
                sacrificed = true;
                sacrificedAny = true;
                break; // battlefield arrays mutated — restart the scan
            }
        }
        if (!sacrificed) break;
    }
    return sacrificedAny;
}

/** CR 704.5f — a creature with toughness 0 or less is put into its owner's
 *  graveyard. This is a direct zone change, not a "destroy", so regeneration
 *  and indestructible do not apply (CR 704.5f vs 704.5g). Reads effective
 *  toughness (layer 7c) so a creature reduced to 0 by a -X/-X effect or a
 *  copy that entered as a 0/0 (Clone with no target) is swept. Loops until
 *  stable because one death can drop another creature's toughness (e.g. a
 *  Forest-counting Gaea's Liege losing its last Forest). */
/** CR 704.5q — if a permanent has both a +1/+1 counter and a -1/-1 counter on
 *  it, N of each are removed, where N is the smaller of the two counts. The two
 *  kinds annihilate in equal numbers; the survivor keeps the remainder. This is
 *  a pure counter mutation (no zone change), run AFTER every one of the same
 *  pass's zone-change checks so a permanent that leaves in that batch keeps the
 *  pre-batch counters as its last known information (CR 704.8); the net P/T the
 *  death checks read is identical either way. Returns true if any counters were
 *  removed. */
export function checkCounterAnnihilationSBA(state: GameState): boolean {
    let changedAny = false;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            const counters = card.counters;
            if (!counters) continue;
            const plus = counters["+1/+1"] ?? 0;
            const minus = counters["-1/-1"] ?? 0;
            if (plus <= 0 || minus <= 0) continue;
            const n = Math.min(plus, minus);
            const next: Record<string, number> = { ...counters };
            if (plus - n > 0) next["+1/+1"] = plus - n;
            else delete next["+1/+1"];
            if (minus - n > 0) next["-1/-1"] = minus - n;
            else delete next["-1/-1"];
            card.counters = Object.keys(next).length > 0 ? next : undefined;
            changedAny = true;
        }
    }
    return changedAny;
}

/** CR 704.5r — "If a permanent with an ability that says it can't have more
 *  than N counters of a certain kind on it has more than N counters of that
 *  kind on it, all but N of those counters are removed from it." The ability
 *  is the definition's `counterLimits`; a permanent that has lost all
 *  abilities (CR 613.1f) has none to enforce. A pure counter mutation, like
 *  CR 704.5q annihilation, run beside it after the pass's zone changes.
 *  Returns true if any counters were removed. */
export function checkCounterLimitSBA(state: GameState): boolean {
    let changedAny = false;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            const counters = card.counters;
            if (!counters) continue;
            const limits = liveStaticDefinition(card)?.counterLimits;
            if (!limits) continue;
            let next: Record<string, number> | null = null;
            for (let k = 0; k < limits.length; k++) {
                const { counter, max } = limits[k];
                if ((counters[counter] ?? 0) <= max) continue;
                next ??= { ...counters };
                if (max > 0) next[counter] = max;
                else delete next[counter];
            }
            if (!next) continue;
            card.counters = Object.keys(next).length > 0 ? next : undefined;
            changedAny = true;
        }
    }
    return changedAny;
}

export function checkZeroToughnessSBA(state: GameState): boolean {
    let removedAny = false;
    for (;;) {
        let removed = false;
        // One layer-7 pass per SCAN (issue #4462): the scan reads every
        // creature against a board that does not move until a victim is
        // found, so the source set is walked once for all of them. Opened
        // INSIDE the loop — a removal can take a P/T source with it (the
        // "one death can drop another creature's toughness" case above), so
        // the restarted scan opens its own.
        const pass = beginLayer7Pass(state);
        const playerList = state.players;
        for (let i = 0; i < playerList.length; i++) {
            const player = playerList[i];
            const victim = player.battlefield.find(
                (c) =>
                    c.types.includes("Creature") &&
                    getEffectivePT(state, c, { pass }).toughness <= 0
            );
            if (victim) {
                removePermanentTo(state, victim.id, "graveyard");
                removed = true;
                removedAny = true;
                break; // battlefield arrays mutated — restart the scan
            }
        }
        if (!removed) break;
    }
    return removedAny;
}

/** CR 704.5i — a planeswalker with 0 loyalty (no loyalty counters) is put into
 *  its owner's graveyard as a state-based action. This is a direct zone change
 *  (not a "destroy"), so indestructible/regeneration do not apply — a mirror of
 *  the zero-toughness sweep above. A planeswalker reaches 0 loyalty by paying a
 *  `-N` loyalty ability down to 0 (CR 606.5 forbids going below 0) or by taking
 *  loyalty-removing damage (CR 120.3, `removeLoyaltyForDamage`). Loops until
 *  stable because one death can cascade further SBAs.
 *
 *  A `permanent-guard` with `survivesZeroLoyalty` exempts the walkers it
 *  matches, read live per check. */
export function checkZeroLoyaltySBA(state: GameState): boolean {
    let removedAny = false;
    for (;;) {
        let removed = false;
        const playerList = state.players;
        for (let i = 0; i < playerList.length; i++) {
            const player = playerList[i];
            const victim = player.battlefield.find(
                (c) =>
                    isPlaneswalker(c) &&
                    (c.counters?.loyalty ?? 0) <= 0 &&
                    !isGuardedAgainst(state, c, "survivesZeroLoyalty")
            );
            if (victim) {
                // CR 614.1a — a "would die this turn, exile it instead" stamp
                // (Torch the Tower) applies to this CR 704.5i death too.
                removePermanentTo(
                    state,
                    victim.id,
                    victim.exileOnDeath === true ? "exile" : "graveyard"
                );
                removed = true;
                removedAny = true;
                break; // battlefield arrays mutated — restart the scan
            }
        }
        if (!removed) break;
    }
    return removedAny;
}

/** CR 704.5g — a creature with toughness greater than 0 whose marked damage
 *  is greater than or equal to its toughness has been dealt lethal damage and
 *  is destroyed (regeneration can replace it — routed through
 *  `destroyWithReplacements`, so `exileOnDeath` and
 *  `cantBeRegeneratedThisTurn` riders armed later in the SAME resolution
 *  apply, issue #5784). CR 704.3 — a resolving spell or ability only MARKS
 *  damage; the death waits for this check. Zero toughness is the separate
 *  CR 704.5f sweep, which runs first. Indestructible / regenerated creatures
 *  survive; `attempted` keeps an indestructible lethal-marked creature from
 *  looping the scan. */
export function checkLethalDamageSBA(state: GameState): boolean {
    let destroyedAny = false;
    const attempted = new Set<string>();
    for (;;) {
        let destroyed = false;
        const playerList = state.players;
        for (let i = 0; i < playerList.length; i++) {
            const player = playerList[i];
            const victim = player.battlefield.find((c) => {
                if (!isCreature(c) || attempted.has(c.id)) return false;
                const marked = c.damageMarked ?? 0;
                if (marked <= 0) return false;
                const toughness = getEffectiveToughness(state, c);
                return toughness > 0 && marked >= toughness;
            });
            if (victim) {
                attempted.add(victim.id);
                if (
                    destroyWithReplacements(state, victim.id, {
                        stateBased: true,
                    })
                ) {
                    markLethalDamageDeparture(state, victim.id);
                    destroyedAny = true;
                }
                destroyed = true;
                break; // battlefield arrays mutated — restart the scan
            }
        }
        if (!destroyed) break;
    }
    return destroyedAny;
}

/** CR 704.5h / 702.2b — a creature that has been dealt damage this turn by a
 *  source with deathtouch is destroyed as a state-based action. Unlike the
 *  zero-toughness sweep (a direct zone change), this IS a "destroy", so
 *  indestructible and regeneration apply (routed through
 *  `destroyWithReplacements`). The `dealtDeathtouchDamage` mark is set at every
 *  damage sink (`markDeathtouchDamage`) off the source's EFFECTIVE static
 *  abilities, so Humility-stripped deathtouch never marks anything. Loops until
 *  stable because one death can trigger further SBAs. */
export function checkDeathtouchDestroySBA(state: GameState): boolean {
    let destroyedAny = false;
    // Ids already attempted this sweep. An indestructible / regenerated marked
    // creature survives `destroyWithReplacements` and keeps its mark (so it dies
    // if it loses indestructible later this turn, CR 702.12), so tracking
    // attempts here prevents an infinite loop on it while still restarting the
    // scan after any actual removal (a death can cascade further SBAs).
    const attempted = new Set<string>();
    for (;;) {
        let destroyed = false;
        const playerList = state.players;
        for (let i = 0; i < playerList.length; i++) {
            const player = playerList[i];
            const victim = player.battlefield.find(
                (c) =>
                    c.types.includes("Creature") &&
                    c.dealtDeathtouchDamage === true &&
                    !attempted.has(c.id)
            );
            if (victim) {
                attempted.add(victim.id);
                // Indestructible / regeneration survives (CR 702.12, 701.19a);
                // the mark stays until CLEANUP.
                if (
                    destroyWithReplacements(state, victim.id, {
                        stateBased: true,
                    })
                ) {
                    markLethalDamageDeparture(state, victim.id);
                    destroyedAny = true;
                }
                destroyed = true;
                break; // battlefield arrays mutated — restart the scan
            }
        }
        if (!destroyed) break;
    }
    return destroyedAny;
}

/** Returns true while a conditional control change (CR 611.2b) still holds.
 *  The change's source is the entry's `auraId`; a missing source always
 *  fails the condition (the effect ends when its source leaves). */
function controlConditionHolds(
    state: GameState,
    host: CardInstanceState,
    entry: NonNullable<CardInstanceState["controlChanges"]>[number]
): boolean {
    const cond = entry.condition;
    if (!cond) return true;
    const source = findPermanent(state, entry.auraId);
    if (!source) return false;
    if (cond.kind === "controller-controls-source") {
        // Aladdin: holds while the gainer still controls the source.
        return source.controllerId === cond.controllerId;
    }
    if (cond.kind === "source-tapped") {
        // Preacher (CR 611.2b): holds purely while the source stays tapped —
        // no power constraint.
        return source.isTapped === true;
    }
    // Old Man of the Sea: holds while the source is tapped and its power is
    // still >= the controlled creature's power.
    if (!source.isTapped) return false;
    return getEffectivePower(state, source) >= getEffectivePower(state, host);
}

/** SBA for "for as long as" control changes (CR 611.2b). Scans every
 *  permanent's `controlChanges` for entries whose condition has lapsed and
 *  reverts them (returning control to the prior controller). Loops until
 *  stable because a revert moves a permanent between battlefield arrays.
 *  Indefinite control changes (no `condition`, e.g. Ghazbán Ogre) are
 *  untouched. */
export function checkConditionalControlChanges(state: GameState): boolean {
    let revertedAny = false;
    for (;;) {
        let reverted = false;
        const playerList = state.players;
        for (let i = 0; i < playerList.length; i++) {
            const player = playerList[i];
            let hit: { hostId: string; sourceId: string } | null = null;
            const cardList = player.battlefield;
            for (let j = 0; j < cardList.length; j++) {
                const card = cardList[j];
                const entry = card.controlChanges?.find(
                    (e) => e.condition && !controlConditionHolds(state, card, e)
                );
                if (entry) {
                    hit = { hostId: card.id, sourceId: entry.auraId };
                    break;
                }
            }
            if (hit) {
                revertControlChange(state, hit.hostId, hit.sourceId);
                reverted = true;
                revertedAny = true;
                break; // battlefield arrays mutated — restart the scan
            }
        }
        if (!reverted) break;
    }
    return revertedAny;
}

/** CR 611.2b / 701.3d — ends every "for as long as" copy effect whose
 *  condition stopped holding: the Equipment (or Aura, Fortification) it lasts
 *  while is no longer attached to the copy — moved to another object,
 *  unattached, or gone from the battlefield. The permanent stays where it is
 *  and is re-materialised from the copy effects still running (CR 707.4 — a
 *  copy-to-copy change of one object, triggering nothing). Checked here, at
 *  the same point as the conditional control changes above, because every
 *  game action that can unattach something is followed by this pass before a
 *  player receives priority. Returns true when any copy effect ended. */
export function checkTimedCopyConditions(state: GameState): boolean {
    let endedAny = false;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const cardList = playerList[i].battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            const ledger = card.timedCopyEffects;
            if (!ledger) continue;
            const survivors = ledger.effects.filter(
                (e) =>
                    e.condition === undefined ||
                    findPermanent(state, e.condition.sourceId)?.attachedTo ===
                        card.id
            );
            if (survivors.length === ledger.effects.length) continue;
            const expired = ledger.effects.filter(
                (e) => !survivors.includes(e)
            );
            rematerialiseTimedCopies(state, card, survivors, expired);
            endedAny = true;
        }
    }
    return endedAny;
}

/** SBA for "for as long as [the source] remains tapped" effects (CR 611.2;
 *  ATQ cluster E). Strips `sourceTappedPTMods` entries and `untapLockedBy`
 *  ids whose source has left the battlefield or untapped, so the buff /
 *  untap-lock ends the moment its source is no longer tapped. Idempotent and
 *  side-effect-free beyond the splice; the layer system also reads these live
 *  (`getSourceTappedPTBuff`), so this is the bookkeeping pass that keeps the
 *  stored state from accumulating stale entries (and that frees a locked
 *  permanent to untap on its next untap step). */
export function checkSourceTappedEffects(state: GameState): void {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if (card.sourceTappedPTMods?.length) {
                const kept = card.sourceTappedPTMods.filter((m) =>
                    isSourceTappedLive(state, m.sourceId)
                );
                card.sourceTappedPTMods = kept.length > 0 ? kept : undefined;
            }
            if (card.untapLockedBy?.length) {
                const kept = card.untapLockedBy.filter((sourceId) =>
                    isSourceTappedLive(state, sourceId)
                );
                card.untapLockedBy = kept.length > 0 ? kept : undefined;
            }
        }
    }
}

/** Reads a permanent's current definition (honoring copy effects, which
 *  overwrite `card.card.id` — CR 707.2). Returns null when the id is missing
 *  or unregistered (tokens with synthesized defs are still registered). */
function permanentDefinition(card: CardInstanceState) {
    const cardId = (card.card as { id?: string }).id;
    return cardId ? tryGetDefinition(cardId) : null;
}

/** CR 205.4a — true when the permanent currently has the Legendary supertype.
 *  The supertype lives on the (possibly copied) card definition, or on the
 *  instance when a layer-4 effect grants it; a Clone copying a Legendary creature reads Legendary here, and so
 *  does a copy whose "except" clause made it legendary (CR 707.9b). */
function isLegendaryPermanent(card: CardInstanceState): boolean {
    // CR 205.4a + CR 613.1d — a layer-4 `supertype-set` effect adds or removes
    // the supertype on top of the copiable one ("is a legendary Soldier").
    if ((card.grantedSupertypes ?? []).some((g) => g.supertype === "Legendary"))
        return true;
    if ((card.removedSupertypes ?? []).some((r) => r.supertype === "Legendary"))
        return false;
    return hasCopiableSupertype(permanentDefinition(card), card, "Legendary");
}

/** The name the legend rule groups on (CR 704.5j keys off name). Read from the
 *  copied definition so Vesuvan Doppelganger / Clone group with the original.
 *  Undefined when the definition is missing (defensive — never groups). */
function legendName(card: CardInstanceState): string | undefined {
    // CR 707.9b — "except its name is X" (not the copied card's name).
    return copyExceptName(card) ?? permanentDefinition(card)?.name;
}

/** CR 704.5j (modern, per-controller "legend rule") — if a player controls two
 *  or more legendary permanents with the same name, that player chooses one of
 *  them and the rest are put into their owners' graveyards. The choice (which
 *  duplicate to keep) is a genuine tactical decision (the copies can differ in
 *  counters, attached auras, tap/damage state), so per ADR 0003 it is always
 *  surfaced as a prompt — never auto-resolved.
 *
 *  This enqueues at most one `legend-keep` PendingChoice per call (the first
 *  offending controller/name group found). The submit path
 *  (`finalizeLegendKeep`) re-runs `checkStateBasedActions`, so a board with
 *  several simultaneous violations is drained one prompt at a time. Returns
 *  true when a prompt was enqueued (the caller must suspend — priority is
 *  frozen while a choice is pending). */
export function checkLegendRuleSBA(state: GameState): boolean {
    // A pending choice already freezes the game; don't stack another.
    if ((state.pendingChoices?.length ?? 0) > 0) return false;
    // Scanned once, and only for a board that could hold a violation.
    let exemptions: LegendRuleExemption[] | null = null;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        // CR 704.5j needs TWO legendary permanents under one controller: a
        // player with fewer has no group to form, so the grouping below is
        // never built for them (issue #10025 — the sweep runs this at every
        // check, and most boards hold at most one legend per side).
        let legends: CardInstanceState[] | null = null;
        const cardList = player.battlefield;
        for (let k = 0; k < cardList.length; k++) {
            const card = cardList[k];
            if (!isLegendaryPermanent(card)) continue;
            (legends ??= []).push(card);
        }
        if (legends === null || legends.length < 2) continue;
        // "The 'legend rule' doesn't apply to …": an exempt permanent is no
        // member of any group, neither a violation nor a candidate to keep.
        exemptions ??= activeLegendRuleExemptions(state);
        if (exemptions.length > 0) {
            const inForce = exemptions;
            legends = legends.filter((c) => !isLegendRuleExempt(c, inForce));
        }
        // Group this controller's legendary permanents by name.
        const byName = new Map<string, string[]>();
        const cardList2 = legends;
        for (let k = 0; k < cardList2.length; k++) {
            const card = cardList2[k];
            const name = legendName(card);
            if (name === undefined) continue;
            const ids = byName.get(name) ?? [];
            ids.push(card.id);
            byName.set(name, ids);
        }
        // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
        for (const [name, ids] of byName) {
            if (ids.length < 2) continue;
            // Found a violation — enqueue a keep-one prompt for this
            // controller and stop. Remaining violations resolve on the next
            // SBA sweep after this choice is committed.
            state.pendingChoices = [
                ...(state.pendingChoices ?? []),
                {
                    stackItemId: "", // SBA-level (no stack item)
                    step: 0,
                    choiceId: `legend-keep-${player.id}-${name}`,
                    playerId: player.id,
                    zoneOwnerId: player.id,
                    kind: "legend-keep",
                    zone: "battlefield",
                    count: 1,
                    candidateIds: ids,
                    prompt:
                        ids.length === 2
                            ? `Choose which ${name} to keep (the other is put into its owner's graveyard).`
                            : `Choose which ${name} to keep (the rest are put into their owners' graveyards).`,
                },
            ];
            state.priorityPlayerId = player.id;
            return true;
        }
    }
    return false;
}

/** Commits a `legend-keep` PendingChoice (CR 704.5j, #378): the chooser's
 *  single selected duplicate stays; every other candidate (the same-name group
 *  recorded on the choice) is put into its owner's graveyard. Drops the head
 *  choice and re-runs the SBA loop so further violations (or deaths triggered
 *  by these departures) are processed. No-op if the head is not a legend-keep
 *  phase-level choice. */
export function finalizeLegendKeep(
    state: GameState,
    selectedIds: string[]
): void {
    const queue = state.pendingChoices ?? [];
    const head = queue[0];
    if (!head || head.kind !== "legend-keep" || head.stackItemId !== "") {
        return;
    }
    const kept = selectedIds[0];
    // Put every same-name duplicate except the kept one into its owner's
    // graveyard (CR 704.5j — "owners' graveyards"; this is a zone change, not
    // a destroy, so indestructible/regeneration do not apply).
    // CR 704.3 / 603.2c — one simultaneous move, one exile occurrence when a
    // CR 614 replacement redirects the duplicates.
    withCardsExiledBatch(state, () => {
        const idList = head.candidateIds ?? [];
        for (let i = 0; i < idList.length; i++) {
            const id = idList[i];
            if (id === kept) continue;
            removePermanentTo(state, id, "graveyard");
        }
    });
    queue.shift();
    state.pendingChoices = queue.length > 0 ? queue : undefined;
    // Re-run SBAs: the departures may have created new violations, dropped a
    // creature to 0 toughness, ended the game, etc. (CR 704.3 — repeat until
    // no SBA applies). Priority is restored to the active player only once the
    // sweep settles with no further pending choice.
    checkStateBasedActions(state);
    if ((state.pendingChoices?.length ?? 0) === 0 && !state.gameOver) {
        state.priorityPlayerId = state.activePlayerId;
    }
}

/** Commits a `meld-arrange` PendingChoice (CR 713.8a / 713.8b): the
 *  chosen card goes on top of its partner, then the SBA sweep re-runs and
 *  priority returns to the active player once nothing else is pending —
 *  the `finalizeLegendKeep` shape. */
export function finalizeMeldArrangement(
    state: GameState,
    selectedIds: string[]
): void {
    const head = state.pendingChoices?.[0];
    if (!head || head.kind !== "meld-arrange" || head.stackItemId !== "") {
        return;
    }
    // CR 713.8a — the owner "doesn't reveal the order" of the two cards in a
    // library, so the pair's public placement narrows to whoever arranged it.
    if (head.zone === "library" && head.candidateIds) {
        narrowLibraryPositionToChooser(
            state,
            head.zoneOwnerId ?? head.playerId,
            head.candidateIds,
            head.playerId
        );
    }
    applyMeldArrangement(state, selectedIds[0]);
    checkStateBasedActions(state);
    if ((state.pendingChoices?.length ?? 0) === 0 && !state.gameOver) {
        state.priorityPlayerId = state.activePlayerId;
    }
}

/** Commits a `graveyard-order` PendingChoice (CR 404.3, issue #9554):
 *  `topmostFirst` (a permutation of the batch, validated by the submit
 *  handler) becomes the batch's top-down order, then the SBA sweep re-runs —
 *  which also re-evaluates a full-text effect reading the new top card (CR
 *  611.3a, Volrath's Shapeshifter) and raises the next owner's batch — and
 *  priority returns to the active player once nothing else is pending: the
 *  `finalizeMeldArrangement` shape. */
export function finalizeGraveyardArrangement(
    state: GameState,
    topmostFirst: string[]
): void {
    const head = state.pendingChoices?.[0];
    if (!head || head.kind !== "graveyard-order" || head.stackItemId !== "") {
        return;
    }
    applyGraveyardArrangement(state, topmostFirst);
    checkStateBasedActions(state);
    if ((state.pendingChoices?.length ?? 0) === 0 && !state.gameOver) {
        state.priorityPlayerId = state.activePlayerId;
    }
}

/** CR 205.4a — true when the permanent currently has the World supertype.
 *  Read from the (possibly copied) card definition, mirroring the Legendary
 *  check, so a Clone copying a World permanent reads World here. */
function isWorldPermanent(card: CardInstanceState): boolean {
    return hasCopiableSupertype(permanentDefinition(card), card, "World");
}

/** Every World permanent across both players' battlefields (CR 704.5k — the
 *  world rule is global, unlike the per-controller legend rule). */
function allWorldPermanents(state: GameState): CardInstanceState[] {
    const result: CardInstanceState[] = [];
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if (isWorldPermanent(card)) result.push(card);
        }
    }
    return result;
}

/** CR 704.5k — stamp every world permanent not yet stamped with ONE freshly
 *  allocated `worldSeq`, and return every world permanent. Every unstamped one
 *  is part of the same arrival event from the caller's point of view, so they
 *  share the seq (the tie). Shared by the world rule below and by the
 *  Scenario Spec rebuild (`buildStateFromScenario`, issue #12830), which
 *  places a board's lone world permanent the way a sweep would have stamped
 *  it on arrival. */
export function stampWorldPermanents(state: GameState): CardInstanceState[] {
    const worlds = allWorldPermanents(state);
    const unstamped = worlds.filter((c) => c.worldSeq === undefined);
    if (unstamped.length > 0) {
        state.nextWorldSeq = (state.nextWorldSeq ?? 0) + 1;
        for (let i = 0; i < unstamped.length; i++) {
            const card = unstamped[i];
            card.worldSeq = state.nextWorldSeq;
        }
    }
    return worlds;
}

/** CR 704.5k — the "world rule." If two or more permanents have the World
 *  supertype, all except the one that has had the World supertype for the
 *  shortest amount of time are put into their owners' graveyards. In the event
 *  of a tie for the shortest amount of time, ALL tied permanents are put into
 *  their owners' graveyards.
 *
 *  "Shortest time as a world permanent" is tracked by `worldSeq`, a monotonic
 *  timestamp stamped the first time each permanent is observed carrying the
 *  World supertype (CR 613.7m). Higher seq = became a world permanent more
 *  recently = shorter time; the survivor is the permanent with the maximum
 *  seq. Permanents first observed in the same SBA sweep share a seq — that
 *  shared maximum encodes the simultaneous-tie case (a single effect ETB-ing
 *  two World permanents), in which the rule destroys all of them.
 *
 *  Fully automatic — no player choice (CR 704.5k), unlike the legend rule.
 *  Returns true when a permanent was moved (the SBA caller re-runs the sweep
 *  per CR 704.3 until no SBA applies). */
export function checkWorldRuleSBA(state: GameState): boolean {
    const worlds = stampWorldPermanents(state);
    if (worlds.length < 2) return false;
    // Survivor(s): the permanent(s) with the maximum seq (shortest time).
    const maxSeq = Math.max(...worlds.map((c) => c.worldSeq ?? 0));
    const newest = worlds.filter((c) => (c.worldSeq ?? 0) === maxSeq);
    // CR 704.5k — if more than one permanent shares the shortest time (a tie),
    // none survives: every world permanent (including the tied "newest" ones)
    // goes to its owner's graveyard. Otherwise the lone newest survives and
    // every older world permanent is put into its owner's graveyard.
    const doomed =
        newest.length > 1 ? worlds : worlds.filter((c) => c !== newest[0]);
    if (doomed.length === 0) return false;
    // Defer the moves past the read above (removePermanentTo mutates the
    // battlefield arrays). This is a zone change, not a destroy, so
    // indestructible / regeneration do not apply.
    // issue #3242 (CR 603.2c) — one simultaneous SBA event: any of them a CR
    // 614 redirect into a library is still ONE library-entry event.
    withCardsPutIntoLibraryBatch(state, () => {
        for (let i = 0; i < doomed.length; i++) {
            const card = doomed[i];
            removePermanentTo(state, card.id, "graveyard");
        }
    });
    return true;
}

/** Runs every SBA once. Currently: aura attachments (CR 704.5m), zero
 *  toughness (CR 704.5f), token existence (CR 704.5d), the legend rule
 *  (CR 704.5j), +1/+1 / -1/-1 counter annihilation (CR 704.5q), and game-over
 *  (CR 704.5a/b) — see the sweep in `checkStateBasedActions` for the full,
 *  ordered list. Expand as more SBAs come online.
 *
 *  Per CR 117.5, after SBA resolution and before priority is granted, the
 *  game scans for state-triggered abilities (CR 603.8) and puts them on the
 *  stack. The two checkpoints are coupled at every priority handoff, so we
 *  fold the state-trigger scan into this entry point.
 *
 *  Deliberately UNGATED on `state.pendingChoices`: the CR 704.3 schedule
 *  (no sweep while a resolution is suspended on a choice, CR 608.2) is enforced
 *  by the callers that follow a resolution (`passPriority`, the auto-pass
 *  mutations, `resumeAfterChoice`, `submitResolutionChoice`) through
 *  `sweepUnlessResolutionSuspended`. A blanket gate here would swallow the sweep
 *  `finalizeAsEnters` runs while its entry still owes choices (CR 707.6). */
/** CR 506.4 — "A permanent is removed from combat if ... it's an attacking or
 *  blocking creature that ... stops being a creature". Every other cause in
 *  that rule has an event to hang on; a layer-4 type change has none, it is
 *  derived, so the combat record is swept once the derivation has run. An id
 *  nothing on the battlefield answers to is a departed combatant's tombstone
 *  (`retireDepartingCombatant`) and stays in the record. */
function removeNoncreaturesFromCombat(state: GameState): void {
    const combat = state.combat;
    if (!combat) return;
    const combatants = combat.attackerIds.concat(
        Object.keys(combat.blockerAssignments)
    );
    for (let i = 0; i < combatants.length; i++) {
        const id = combatants[i];
        const card = findPermanent(state, id);
        if (card && !card.types.includes("Creature")) {
            removePermanentFromCombat(state, id);
        }
    }
}

/** CR 704.3 / 616.1 (ADR 0190, issue #11884) — one state-based-action check
 *  is a unit of work for the replacement-order seam. Its graveyard-bound
 *  moves (a creature with lethal damage or 0 toughness), its destructions
 *  (regeneration beside umbra armor) and its game losses ask their affected
 *  player which replacement applies first: when two such effects are up
 *  (`rewriteReplacementChoicePossible`, `subjectReplacementChoicePossible`),
 *  the check is probed on a clone first, and an open choice suspends it
 *  BEFORE any of its actions happens (CR 704.3 performs them
 *  simultaneously). The answer re-runs the check
 *  (`resumeStateBasedActions`). Inside another unit (a resolution, a combat
 *  damage step) the check belongs to that unit and is not probed again.
 *  While any replacement-order answer is owed (this check's or another
 *  unit's) it does nothing: a caller that checks again before the answer
 *  would otherwise act on the stand-in order, or clear the picks another
 *  unit committed. */
export function checkStateBasedActions(state: GameState): void {
    if (isReplacementChoiceSessionOpen(state)) {
        checkStateBasedActionsInner(state);
        return;
    }
    if (awaitsReplacementOrder(state)) return;
    if (
        !rewriteReplacementChoicePossible(state) &&
        !subjectReplacementChoicePossible(state)
    ) {
        // Nothing can owe a choice: no session, so the ledger of a unit
        // waiting on its answers is never touched.
        checkStateBasedActionsInner(state);
        return;
    }
    const requests = probeReplacementOrderChoices(state, (probe) =>
        checkStateBasedActionsInner(probe)
    );
    if (requests.length > 0) {
        enqueueReplacementOrderChoices(state, requests, "sba");
        return;
    }
    withReplacementChoiceSession(state, false, () =>
        checkStateBasedActionsInner(state)
    );
}

/** True while any `replacement-order` choice is queued: a unit of work (this
 *  check, a resolution, a combat damage step, ...) is suspended on it, no
 *  player gets priority until it is answered, and the picks already
 *  committed to the ledger must survive until that unit resumes — a live
 *  session closing here would clear them. */
function awaitsReplacementOrder(state: GameState): boolean {
    const queue = state.pendingChoices ?? [];
    for (let i = 0; i < queue.length; i++) {
        if (queue[i].kind === "replacement-order") return true;
    }
    return false;
}

/** Resumes a state-based-action check suspended on a replacement-order
 *  choice (`checkStateBasedActions`) once every choice it raised is
 *  answered: the check runs again, reading the answers back — or suspends
 *  again on a CR 616.1f round they opened — and priority returns to the
 *  active player once nothing else is pending: the `finalizeLegendKeep`
 *  shape. */
export function resumeStateBasedActions(state: GameState): void {
    checkStateBasedActions(state);
    if ((state.pendingChoices?.length ?? 0) === 0 && !state.gameOver) {
        state.priorityPlayerId = state.activePlayerId;
    }
}

function checkStateBasedActionsInner(state: GameState): void {
    // CR 113.6c — same "canonical recompute point" placement as the two
    // refreshes inside the loop below, but hoisted OUT of the fixpoint: it
    // depends only on where cards are, never on what an SBA iteration did to
    // the battlefield, so once per entry is enough.
    refreshOffBattlefieldCharacteristics(state);
    // CR 704.4 — SBAs are performed repeatedly until none applies. A single
    // sweep routinely CREATES the condition for another: a creature dying frees
    // an Aura enchanting it (CR 704.5m), an Aura leaving drops a P/T buff that
    // drops another creature to lethal toughness, etc. A one-pass sweep in the
    // fixed order below would leave the second condition unhandled until the
    // NEXT priority checkpoint (Animate Dead's LTB deferred to the following
    // upkeep — the bug this loop fixes). Iterate the whole set to a fixpoint
    // before any triggered ability is put on the stack (CR 603.3b).
    for (;;) {
        // Worms of the Earth (CR 614 prohibition) — refresh the serializable
        // land-play-lock cache from the live battlefield derivation. Not an SBA
        // per se, but every stable transition runs this sweep, so it is the
        // canonical recompute point; the flag tracks whether any lock source is
        // in play. Idempotent, so it does not gate the fixpoint.
        refreshLandPlayLock(state);
        // CR 613.5 (issue #1711) — same "canonical recompute point" placement:
        // re-materialize every counter-gated static effect. The two counter
        // mutators call this themselves for within-resolution consistency;
        // this sweep is the catch-all for every OTHER counter write path
        // (CR 704.5q annihilation below, Freyalise's Winds' untap-step wind
        // strip, depletion counters on tap, `payRemoveCounterCost`, loyalty).
        // Idempotent, so it does not gate the fixpoint.
        recomputeContinuousEffects(state);
        // CR 506.4 (issue #7212) — not an SBA either, a rule checked at this
        // same point: idempotent, and the removal changes nothing an SBA reads.
        removeNoncreaturesFromCombat(state);
        // CR 404.3 (issue #9554) / CR 704.3 — one pass performs its zone
        // changes simultaneously, so the cards it puts into a graveyard are one
        // batch for their owner to arrange. The legend-rule keep below is its
        // own event (the owner's choice, then the move).
        //
        // CR 704.3 / 603.2c — the same simultaneity makes every permanent the
        // pass puts into exile (a CR 614 redirect: Rest in Peace, Leyline of
        // the Void) ONE exile occurrence: one batched CARDS_EXILED.
        let acted = withGraveyardArrivalBatch(state, () =>
            withCardsExiledBatch(state, () => {
                let zoneActed = false;
                zoneActed = checkAuraAttachmentSBA(state) || zoneActed;
                // CR 704.5n (ADR 0065, issue #1311) — the Equipment-flavored sibling
                // of the Aura attachment SBA above: detach-in-place instead of
                // graveyard-bound.
                zoneActed = checkAttachmentSBA(state) || zoneActed;
                // CR 704.5z — one Role per controller on each permanent.
                zoneActed = checkRoleUniquenessSBA(state) || zoneActed;
                zoneActed = checkConditionalControlChanges(state) || zoneActed;
                // CR 611.2b — a "for as long as <it> remains attached" copy
                // ends once the attachment SBA above (or any earlier action)
                // has moved it; the revert can change toughness, so it asks
                // for another pass.
                zoneActed = checkTimedCopyConditions(state) || zoneActed;
                // Idempotent bookkeeping (strips stale source-tapped buffs / untap
                // locks); no zone change or event, so it never gates the fixpoint. A
                // buff it strips that drops a creature to 0 toughness is caught by the
                // zero-toughness pass below in this same iteration.
                checkSourceTappedEffects(state);
                zoneActed = checkZeroToughnessSBA(state) || zoneActed;
                // CR 704.5i — a planeswalker with 0 loyalty is put into its owner's
                // graveyard. Sits beside the zero-toughness sweep: both are direct
                // "reduce a stat to 0 → leave the battlefield" state-based actions.
                zoneActed = checkZeroLoyaltySBA(state) || zoneActed;
                // CR 704.5h / 702.2b — a creature dealt damage by a deathtouch source
                // this turn is destroyed. Runs after zero-toughness (a creature already
                // at 0 toughness leaves via the direct move first) and respects
                // indestructible.
                zoneActed = checkDeathtouchDestroySBA(state) || zoneActed;
                // CR 704.5g — lethal marked damage destroys. Beside deathtouch: both
                // are damage-driven destroys through the same replacement pipeline.
                zoneActed = checkLethalDamageSBA(state) || zoneActed;
                zoneActed = checkTokenExistenceSBA(state) || zoneActed;
                // CR 704.5e + 723.3c — a copy of a card off the stack and the
                // battlefield ceases to exist, save a prepare spell's exiled copy
                // while its permanent is on the battlefield and prepared.
                zoneActed = checkPreparedCopySBA(state) || zoneActed;
                zoneActed = checkCardCopySBA(state) || zoneActed;
                // CR 715.4 — a Saga past its final chapter with no chapter ability of
                // its own still on the stack is sacrificed. Placed after the
                // death/removal checks and before the world/legend rules: it is an
                // ordinary zone-change SBA whose condition never depends on them.
                zoneActed = checkSagaSacrificeSBA(state) || zoneActed;
                // CR 704.5k — world rule. Fully automatic (no player choice): keeps the
                // newest World permanent and graveyards the rest (all of them on a
                // tie). Runs before the legend-rule prompt so its automatic moves
                // settle before any choice suspends the sweep.
                zoneActed = checkWorldRuleSBA(state) || zoneActed;
                return zoneActed;
            })
        );
        // CR 704.5j — legend rule. Enqueues a keep-one prompt and returns early;
        // priority is frozen until the controller commits via
        // finalizeLegendKeep. Run before game-over so a legend death that would
        // change life totals is resolved first; the choice itself suspends the
        // rest of the sweep (including the trigger scan below).
        if (checkLegendRuleSBA(state)) return;
        // CR 704.5q — +1/+1 / -1/-1 counters annihilate in equal numbers.
        // Run AFTER every zone-change check of this same pass (deaths, saga,
        // world rule, legend rule), never before:
        // CR 704.3 performs every applicable state-based action simultaneously,
        // and CR 704.8 derives the last known information of a permanent that
        // leaves in that batch from the state BEFORE any of them — so a
        // permanent dying here must leave with the counters annihilation would
        // have removed (Persist: a creature with a -1/-1 and a +1/+1 counter
        // that dies in the same check had a -1/-1 counter on it, CR 702.79a).
        // The death checks cannot read the order: annihilating N of each kind
        // leaves the counter-derived P/T unchanged. A survivor's annihilation
        // sets `acted`, so the next pass re-checks against the new state. A
        // legend-rule prompt returns above before this runs; the re-sweep
        // after `finalizeLegendKeep` annihilates then, so the legend put
        // into the graveyard by that answer still leaves with its counters.
        acted = checkCounterAnnihilationSBA(state) || acted;
        // CR 704.5r — a permanent over its own counter cap loses the excess.
        // Same placement as annihilation: a counter mutation, after the
        // pass's zone changes (CR 704.8).
        acted = checkCounterLimitSBA(state) || acted;
        // CR 704.5aa — in the sweep, not after it: a permanent with start your
        // engines! that another SBA of this same check removes still gave its
        // controller speed (CR 704.3 performs them simultaneously).
        acted = checkStartYourEnginesSBA(state) || acted;
        acted = checkGameOverSBA(state) || acted;
        if (state.gameOver) return;
        if (!acted) break;
    }
    // CR 713.8a / 713.8b (ADR 0161) — a melded permanent that split into two
    // cards in one player's zone during this action is arranged by its owner
    // (or exiler) before anything else proceeds. Not an SBA: raised here, at
    // the sweep's settle point, because this is where the engine already
    // suspends for an SBA-level prompt; `finalizeMeldArrangement` re-runs
    // the sweep, so the trigger scan below happens after the answer.
    if (raiseMeldArrangement(state)) return;
    // CR 404.3 (issue #9554) — cards one event put into a graveyard together
    // are arranged by their owner before anything else proceeds, raised at the
    // same settle point and for the same reason as the meld arrangement above.
    if (raiseGraveyardArrangement(state)) return;
    // CR 702.131b (issue #1460) — the PERMANENT form of Ascend: a continuous
    // check granting the city's blessing to any player who controls an Ascend
    // permanent and ten or more permanents. Runs AFTER the fixpoint (it depends
    // on the settled battlefield count, and being monotonic/idempotent it can
    // never itself unsettle the loop). Not a literal CR 704 state-based action
    // — it grants a designation, moving nothing — and, being a STATIC ability
    // (CR 604.1), it is NOT ALLOWED to wait for this sweep either: every
    // battlefield-entry site calls `checkStaticDesignationGrants` eagerly so a
    // mid-resolution tenth permanent grants the blessing immediately (Ocelot
    // Pride, `gre/cityBlessing.ts`). This call is the stable-point BACKSTOP for
    // any entry path that does not (a deserialized state, a hand-built board).
    checkStaticDesignationGrants(state);
    // CR 702.145c/d/f/g — the same backstop for daybound and nightbound, which
    // also covers a keyword gained or regained without an entry.
    checkDayNight(state);
    // CR 603.3b — triggered abilities that triggered from the SBA-driven zone
    // changes above (an Aura's "when this leaves" LTB, a creature's death
    // trigger from an SBA-lethal move, ...) are put on the stack now, before any
    // player receives priority. Event-based triggers (CR 603.2) are drained
    // from the pending-event queue first, then state-triggered abilities
    // (CR 603.8). Reached only once the sweep has stabilised and the game has
    // not ended (no priority handoff to satisfy otherwise).
    processPendingActionTriggers(state);
    applyStateTriggers(state);
}

/** CR 116.3 / 117.5 — what follows a special action that can raise triggers
 *  (the CR 702.37e morph turn-face-up): the pass count resets, SBAs run, the
 *  triggers the sweep drains go on the stack, and then the player who TOOK the
 *  action receives priority. `processPendingActionTriggers` hands priority to
 *  the active player, which is wrong here: either player may take a special
 *  action. Left where the flush parked it when that flush suspended on a choice
 *  (CR 603.3b ordering, CR 603.3d a trigger's targets): the chooser holds it
 *  until they answer. */
export function checkStateBasedActionsAfterSpecialAction(
    state: GameState,
    actorId: string
): void {
    state.passCount = 0;
    const choicesBefore = state.pendingChoices?.length ?? 0;
    const targetBefore = state.pendingTarget;
    checkStateBasedActions(state);
    if (state.gameOver) return;
    const suspended =
        (state.pendingChoices?.length ?? 0) > choicesBefore ||
        state.pendingTarget !== targetBefore;
    if (!suspended) {
        state.priorityPlayerId = actorId;
        return;
    }
    // The announcement lands later, from its own submit handler: carry the
    // actor there (`landTriggerAnnouncementPriority`). Only for a TRIGGER
    // announcement — any other suspension ends in its own handler, which
    // would never consume the field.
    const head = state.pendingChoices?.[0]?.kind;
    const announcing =
        state.pendingTarget?.kind === "trigger" ||
        head === "trigger-order" ||
        head === "trigger-mode";
    if (announcing && actorId !== state.activePlayerId)
        state.priorityAfterTriggerAnnouncement = actorId;
}
