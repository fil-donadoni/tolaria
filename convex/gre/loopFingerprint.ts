/**
 * The state-shape fingerprint behind loop recognition (CR 733.1b: "a set of
 * actions could be repeated indefinitely (thus creating a 'loop')").
 *
 * The question it answers is "is this the SAME game state as that one, apart
 * from the resource the loop is producing?" — so it is a DENYLIST: every field
 * of `GameState` is hashed except an explicit, reasoned exclusion set. A field
 * added to `GameState` later is in the hash by default, which means two states
 * that really differ cannot collide: the failure mode of an unclassified field
 * is a missed loop, never a false certificate.
 *
 * Exhaustiveness is enforced twice. `GAME_STATE_SHAPE_RULES` and
 * `PLAYER_SHAPE_RULES` are typed as total records over `keyof GameState` /
 * `keyof PlayerState`, so `tsc` reds a field nobody classified; and
 * `loopFingerprint.test.ts` checks the record against the key universe
 * `serialize.ts` already classifies (`PERSISTED_OPTIONAL_KEYS` /
 * `TRANSIENT_KEYS`), which catches a key smuggled past the type.
 *
 * What is excluded, and why — every class names its reason:
 *   - always: marked damage and summoning sickness on a card (they wear off on
 *     their own and never decide whether the repeated action is legal), id /
 *     sequence allocators (they mint the next object's id, so they advance
 *     on every repetition by construction), and telemetry / UI notices that
 *     no rule reads.
 *   - the monotone axis being measured: life and poison totals (carried
 *     exactly by the certificate's delta instead), the proposer's mana pool,
 *     the proposer's hand + library (+ its draw history), the +1/+1 counters
 *     the loop is adding, the per-turn life tallies, and every object the
 *     iteration CREATED (the tokens it produced, plus the bookkeeping that
 *     exists only because of them). See `LoopShapeExclusions`.
 *
 * Pure, no mutation: the walker reads the state and returns a canonical string
 * (sorted keys, functions skipped). Two fingerprints are compared by string
 * equality — exact, no hash collisions to argue about.
 */
import type { DelayedTriggerTiming } from "../cards/types";
import type {
    CardInstanceState,
    GameState,
    PlayerState,
} from "./state/declarations";

/** The monotone resources a loop can be measured on (PRD #2687 § Goal 1:
 *  tokens, life, mana, counters, cards — plus poison, the other CR 704.5
 *  loss axis). */
export type LoopAxis =
    | "tokens"
    | "life"
    | "poison"
    | "mana"
    | "cards"
    | "counters";

/** The counter kind the `counters` axis measures. Only +1/+1: a growing count
 *  of any other kind can end the loop through a state-based action or a card's
 *  own threshold (lore, -1/-1, time), so it stays in the hash and such a loop
 *  is missed rather than certified. */
export const LOOP_COUNTER_AXIS_KIND = "+1/+1";

/** The per-comparison exclusion context. Built once from the (anchor,
 *  current) pair by the detector and applied identically to BOTH states, so
 *  an exclusion can never make two states differ — only hide a difference
 *  the certificate's delta already accounts for. */
export type LoopShapeExclusions = {
    /** The seat whose own actions the loop is — never a CR 733.3 fragmented
     *  loop of several players' actions. */
    proposerId: string;
    /** The measured axes (`LoopAxis`) whose fields are left out. */
    axes: ReadonlySet<LoopAxis>;
    /** Tokens the iteration created on the proposer's battlefield (CR 111.1):
     *  the `tokens` axis itself. Left out of every zone, and out of the
     *  top-level collections whose entries exist only because of them. */
    newObjectIds: ReadonlySet<string>;
    /** Per pre-existing instance, the card fields (or `field.key` record
     *  entries) the iteration advanced as part of the measured axis:
     *  `activationsThisTurn.<abilityId>` for an uncapped ability,
     *  `linkedTokenId` pointing at a new token, `counters.+1/+1`. */
    cardFieldDrops: ReadonlyMap<string, ReadonlySet<string>>;
};

/** How one top-level `GameState` key enters the fingerprint. */
export type GameStateShapeRule =
    /** Hashed verbatim (the default class). */
    | { kind: "hash" }
    /** The seats; walked per `PLAYER_SHAPE_RULES`. */
    | { kind: "players" }
    /** Never hashed; `why` says what makes it irrelevant to a repetition. */
    | { kind: "exclude"; why: string }
    /** Left out when `axis` is measured. */
    | { kind: "axis"; axis: LoopAxis }
    /** Hashed after removing the entries that exist only because of the
     *  iteration's new objects. */
    | {
          kind: "new-object-entries";
          strip: (value: unknown, newIds: ReadonlySet<string>) => unknown;
      };

/** How one `PlayerState` key enters the fingerprint. */
export type PlayerShapeRule =
    | { kind: "hash" }
    | { kind: "exclude"; why: string }
    /** A card zone: each card walked per the card rules; the iteration's new
     *  tokens dropped. */
    | { kind: "zone" }
    /** Left out for EVERY seat when `axis` is measured — life and poison are
     *  carried exactly by the certificate's delta. */
    | { kind: "resource"; axis: LoopAxis }
    /** Left out for the PROPOSER's seat when `axis` is measured. */
    | { kind: "proposer-axis"; axis: LoopAxis };

const HASH = { kind: "hash" } as const;
const ZONE = { kind: "zone" } as const;
const ALLOCATOR = {
    kind: "exclude",
    why: "id/sequence allocator: mints the next object's id, so it advances on every repetition by construction",
} as const;
const TELEMETRY = {
    kind: "exclude",
    why: "telemetry / UI notice: written for the client or the game record, read by no rule",
} as const;
const LIFE_TALLY = { kind: "axis", axis: "life" } as const;

/** CR 603.7a — a delayed trigger, created during a resolution, waits for
 *  its `timing`. A STEP timing can only fire at a later step, so one the
 *  iteration created about a new object cannot act inside the loop's priority
 *  window; an EVENT timing can fire mid-loop and is kept in the hash. Total
 *  over the union: a new timing reds `tsc` until it is classified. */
const DELAYED_TIMING_IS_STEP: Record<DelayedTriggerTiming, boolean> = {
    "next-end-step": true,
    "player-next-turn-end-step": true,
    "next-end-of-combat": true,
    "next-draw-step": true,
    "next-main-phase": true,
    "next-upkeep": true,
    "each-own-upkeep": true,
    "each-own-precombat-main": true,
    "next-cleanup-step": true,
    "leaves-battlefield": false,
    dies: false,
    "leaves-battlefield-indefinite": false,
    "control-lost": false,
    "this-turn-creature-blocks": false,
    "becomes-blocked-by": false,
    "this-turn-creature-deals-combat-damage-to-player": false,
    "attacks-unblocked": false,
    "until-next-turn-creature-attacks-you": false,
    "until-next-turn-creatures-attack-your-opponents": false,
    "this-turn-watched-creature-deals-combat-damage": false,
    "this-turn-watched-creature-attacks-monarch": false,
    "this-turn-you-attack": false,
    "this-turn-whenever": false,
    "this-turn-next-instant-sorcery-cast": false,
    "until-end-of-your-next-turn-spell-cast": false,
    "this-turn-damage-prevented-this-way": false,
};

function mentionsAny(value: unknown, ids: ReadonlySet<string>): boolean {
    if (typeof value === "string") return ids.has(value);
    if (Array.isArray(value)) return value.some((v) => mentionsAny(v, ids));
    if (value && typeof value === "object") {
        return Object.values(value).some((v) => mentionsAny(v, ids));
    }
    return false;
}

/** Delayed triggers created about a new object (Splinter Twin's "exile that
 *  token at the beginning of the next end step") on a STEP timing. */
function stripDelayedTriggers(
    value: unknown,
    newIds: ReadonlySet<string>
): unknown {
    if (!Array.isArray(value)) return value;
    return value.filter((entry) => {
        const e = entry as {
            timing?: DelayedTriggerTiming;
            payload?: unknown;
            watchInstanceId?: string;
        };
        const aboutNew =
            mentionsAny(e.payload, newIds) ||
            (e.watchInstanceId !== undefined && newIds.has(e.watchInstanceId));
        const stepTimed =
            e.timing !== undefined && DELAYED_TIMING_IS_STEP[e.timing] === true;
        return !(aboutNew && stepTimed);
    });
}

/** Continuous effects whose affected set is ONLY new objects (the haste a
 *  copy-token is created with). An effect touching any pre-existing object,
 *  or a non-instance affected set, stays in the hash. */
function stripContinuousEffects(
    value: unknown,
    newIds: ReadonlySet<string>
): unknown {
    if (!Array.isArray(value)) return value;
    return value.filter((entry) => {
        const affected = (
            entry as { affected?: { kind?: string; instanceIds?: string[] } }
        ).affected;
        if (affected?.kind !== "instances") return true;
        const ids = affected.instanceIds ?? [];
        return !(ids.length > 0 && ids.every((id) => newIds.has(id)));
    });
}

/** `abilityResolutionCounts` is keyed `<instanceId>:<abilityId>`; a new
 *  object's own tally starts with it. */
function stripResolutionCounts(
    value: unknown,
    newIds: ReadonlySet<string>
): unknown {
    if (!value || typeof value !== "object") return value;
    const out: Record<string, unknown> = {};
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const instanceId = k.split(":")[0];
        if (!newIds.has(instanceId)) out[k] = record[k];
    }
    return out;
}

/** Every top-level `GameState` key, classified. Total by type: a new field
 *  reds `tsc` here until someone decides whether a loop may ignore it. */
export const GAME_STATE_SHAPE_RULES: {
    [K in keyof Required<GameState>]: GameStateShapeRule;
} = {
    players: { kind: "players" },
    stack: HASH,
    turn: HASH,
    activePlayerId: HASH,
    // CR 103.1 — fixed for the whole game, so hashing it never tells two
    // iterations apart.
    startingPlayerId: HASH,
    priorityPlayerId: HASH,
    passCount: HASH,
    phase: HASH,
    rngSeed: HASH,
    // Hashed on purpose: a loop that consumes randomness is not a predictable
    // sequence (CR 733.2a — "the predictable results of the sequence").
    rngCounter: HASH,
    madnessCastWindow: HASH,
    reboundCastWindow: HASH,
    pendingCast: HASH,
    pendingActivation: HASH,
    fundedActivation: HASH,
    pendingCompanionPay: HASH,
    announcementLibraryTops: HASH,
    pendingTarget: HASH,
    queuedCopyRetargets: HASH,
    pendingChoices: HASH,
    pendingTriggerBatch: HASH,
    pendingMeldArrangements: HASH,
    pendingGraveyardArrangements: HASH,
    priorityAfterTriggerAnnouncement: HASH,
    pendingReflexiveTriggers: HASH,
    pendingReveals: HASH,
    autoPassPlayers: HASH,
    singleShotAutoPass: HASH,
    queuedEndTurn: HASH,
    passUntilAction: HASH,
    queuedPassUntilAction: HASH,
    combat: HASH,
    nextGrantSeq: ALLOCATOR,
    nextRevealSeq: ALLOCATOR,
    mulligan: HASH,
    gameOver: HASH,
    extraTurns: HASH,
    scheduledExtraTurns: HASH,
    turnControls: HASH,
    extraPhases: HASH,
    extraCombatsThisTurn: HASH,
    preventionEffects: HASH,
    damageSourceLki: HASH,
    targetPreventionShields: HASH,
    playerDamagePrevention: HASH,
    preventionTallies: HASH,
    delayedTriggers: {
        kind: "new-object-entries",
        strip: stripDelayedTriggers,
    },
    nextDelayedSeq: ALLOCATOR,
    nextTokenSeq: ALLOCATOR,
    emblems: HASH,
    nextEmblemSeq: ALLOCATOR,
    nextWorldSeq: ALLOCATOR,
    nextInstanceId: ALLOCATOR,
    pendingEvents: HASH,
    deathsThisTurn: HASH,
    permanentsToGraveyardThisTurn: HASH,
    spellsCastThisTurn: HASH,
    creatureAttackedThisTurn: HASH,
    controlChangedThisTurn: HASH,
    lastPileChoice: TELEMETRY,
    feedbackEvents: TELEMETRY,
    lifeSeries: TELEMETRY,
    feedbackDraft: TELEMETRY,
    lastChoiceAnnouncement: TELEMETRY,
    lastKnownCopiable: HASH,
    // CR 119.3 / 120.3 — the per-turn life tallies advance with the life
    // axis itself; their values are carried by the certificate's delta.
    damageDealtToPlayerThisTurn: LIFE_TALLY,
    artifactDamageToPlayerThisTurn: LIFE_TALLY,
    lifeGainedThisTurn: LIFE_TALLY,
    lifeLostThisTurn: LIFE_TALLY,
    damageRedirections: HASH,
    replacementOrderDecisions: HASH,
    suspendedCostPayment: HASH,
    combatBlockRestrictions: HASH,
    blocksPredeterminedThisCombat: HASH,
    blocksDeclaredByAttacker: HASH,
    playerPreferences: HASH,
    pendingUntapStep: HASH,
    pendingCleanupDiscard: HASH,
    pendingExtraCleanupStep: HASH,
    cleanupBookkeepingTurn: HASH,
    drawLookReplacements: HASH,
    landManaRidersThisTurn: HASH,
    landPlayLocked: HASH,
    preventAllCombatDamageThisTurn: HASH,
    damageUnpreventableThisTurn: HASH,
    sourcePreventionShields: HASH,
    recipientPreventionShields: HASH,
    cannotCastSpellsThisTurn: HASH,
    cannotActivateAbilitiesThisTurn: HASH,
    cannotPlayLandsThisTurn: HASH,
    extraLandDropsThisTurn: HASH,
    outsideGamePlaysThisTurn: HASH,
    skipDrawStepThisTurn: HASH,
    graveyardPlayPermissionThisTurn: HASH,
    graveyardPlayPermissionUsesThisTurn: HASH,
    combatDamageRedirectToPermanent: HASH,
    turnScopedTriggerGrants: HASH,
    damageCapShields: HASH,
    playerAttackRequirements: HASH,
    playerProtectionFromEverything: HASH,
    spellCounterImmunityThisTurn: HASH,
    nextSpellCounterImmunityThisTurn: HASH,
    playerRestrictions: HASH,
    castTimingFlashGrants: HASH,
    spellCostReductionsThisTurn: HASH,
    spellCostReductionsUntilNextTurn: HASH,
    spellManaSubstitutionGrants: HASH,
    manaSubstitutionGrantsThisTurn: HASH,
    manaProductionColorThisTurn: HASH,
    allCreaturesMustAttack: HASH,
    cantAttackThisTurn: HASH,
    cantAttackThisCombat: HASH,
    allCreaturesCantBlockThisTurn: HASH,
    abilityResolutionCounts: {
        kind: "new-object-entries",
        strip: stripResolutionCounts,
    },
    destroyReplacementShields: HASH,
    graveyardBoundRedirectThisTurn: HASH,
    combatDamageImmunity: HASH,
    damageTriggeredLifegain: HASH,
    phasedOut: HASH,
    exileHeld: HASH,
    monarchId: HASH,
    monarchSourceCardId: HASH,
    monarchCrownings: HASH,
    monarchReturnWatch: HASH,
    cityBlessingIds: HASH,
    dayNight: HASH,
    previousTurnActiveSpells: HASH,
    speedTriggeredOnTurn: HASH,
    lastSpellCastThisTurn: HASH,
    stagedEntries: HASH,
    expectedInput: HASH,
    continuousEffects: {
        kind: "new-object-entries",
        strip: stripContinuousEffects,
    },
    deckColorKnowledge: HASH,
    seatSkipPrefs: HASH,
    autoOrderSeatIds: HASH,
};

/** Every `PlayerState` key, classified. Total by type, like the record
 *  above. */
export const PLAYER_SHAPE_RULES: {
    [K in keyof Required<PlayerState>]: PlayerShapeRule;
} = {
    id: HASH,
    name: HASH,
    bgColor: HASH,
    // CR 704.5a — carried exactly by the certificate's per-seat life delta.
    life: { kind: "resource", axis: "life" },
    hand: { kind: "proposer-axis", axis: "cards" },
    library: { kind: "proposer-axis", axis: "cards" },
    graveyard: ZONE,
    exile: ZONE,
    battlefield: ZONE,
    outsideGame: ZONE,
    manaPool: { kind: "proposer-axis", axis: "mana" },
    restrictedMana: HASH,
    hasDrawnFromEmpty: HASH,
    landsPlayedThisTurn: HASH,
    spellsCastThisTurn: HASH,
    spellTypesCastThisTurn: HASH,
    spellsWarpedThisTurn: HASH,
    equipActivationsThisTurn: HASH,
    manaSpentOnSpellsThisTurn: HASH,
    spellColorsCastThisTurn: HASH,
    spellRecordsCastThisTurn: HASH,
    keywordsUntilEndOfTurn: HASH,
    spellsCastThisGame: HASH,
    gameCounts: TELEMETRY,
    // The draw history advances with the cards axis itself.
    lastDrawnCardId: { kind: "proposer-axis", axis: "cards" },
    drawnThisTurn: { kind: "proposer-axis", axis: "cards" },
    leftGraveyardThisTurn: HASH,
    // Grows with every lap that sends a card to a graveyard, and only ever
    // opens an alternative cost: once open it stays open, so it can never end
    // the loop.
    cardsPutIntoGraveyardThisTurn: {
        kind: "exclude",
        why: "per-turn arrival tally: monotone within the turn, read only as a lower bound (the `opponent-cards-put-into-graveyard-this-turn` alternative-cost condition)",
    },
    // Grows with every lap that discards, and only ever lowers a cost: a
    // cheaper spell never ends a loop.
    cardsDiscardedThisTurn: {
        kind: "exclude",
        why: "per-turn discard tally: monotone within the turn, read only as a cost reduction (the `cards-discarded-this-turn` census)",
    },
    nontokenCreaturesToGraveyardThisTurn: HASH,
    creaturesDiedUnderControlThisTurn: HASH,
    creaturesExiledUnderControlThisTurn: HASH,
    sacrificedThisTurn: HASH,
    // CR 603.6a — grows with every entry a lap makes (a token, a blinked
    // permanent), and only ever opens an "Activate only if … entered … this
    // turn" gate: once open it stays open, so it can never end the loop.
    enteredUnderControlThisTurn: {
        kind: "exclude",
        why: "per-turn entry tally: monotone within the turn, read only as a lower bound (`activationConditionErrors` refuses any other comparison)",
    },
    turnsTaken: HASH,
    grantedAbilities: HASH,
    skipNextTurn: HASH,
    maxHandSizeOverride: HASH,
    qualifyingActionThisTurn: HASH,
    qualifyingActionLastTurn: HASH,
    // CR 704.5c — carried exactly by the certificate's per-seat poison delta.
    poisonCounters: { kind: "resource", axis: "poison" },
    speed: HASH,
    enduringStory: HASH,
    energyCounters: HASH,
    experienceCounters: HASH,
    permanentYouControlledLeftThisTurn: HASH,
    landEnteredUnderYourControlThisTurn: HASH,
    companion: HASH,
};

/** Card fields left out of EVERY fingerprint (issue #3139's decided
 *  exclusions): marked damage (CR 120.6, removed in cleanup) and summoning
 *  sickness (CR 302.6) wear off on their own and do not decide whether the
 *  repeated action is legal. A new card field is hashed by default. */
export const CARD_SHAPE_EXCLUSIONS: ReadonlySet<keyof CardInstanceState> =
    new Set<keyof CardInstanceState>(["damageMarked", "isSummoningSick"]);

/** A member whose canonical value is missing or an empty collection is left
 *  out, so an absent key and `[]` / `{}` read the same — the convention
 *  `compactState` already persists by (`isPlainEmpty`), and what an emptied
 *  entry list or a dropped tally record collapses to. */
function isAbsent(c: string): boolean {
    return c === "" || c === "[]" || c === "{}";
}

/** Canonical form of an arbitrary JSON-like value: sorted keys, `undefined`
 *  and functions skipped. Card definitions (`card`) are walked once per
 *  fingerprint and memoised by identity — they are shared and never carry an
 *  exclusion. */
function canon(value: unknown, memo: WeakMap<object, string>): string {
    if (value === undefined || typeof value === "function") return "";
    if (value === null || typeof value !== "object") {
        return JSON.stringify(value);
    }
    const hit = memo.get(value);
    if (hit !== undefined) return hit;
    let out: string;
    if (Array.isArray(value)) {
        out = `[${value.map((v) => canon(v, memo) || "null").join(",")}]`;
    } else {
        const parts: string[] = [];
        const kList = Object.keys(value).sort();
        for (let kIdx = 0; kIdx < kList.length; kIdx++) {
            const k = kList[kIdx];
            const v = canon((value as Record<string, unknown>)[k], memo);
            if (!isAbsent(v)) parts.push(`${JSON.stringify(k)}:${v}`);
        }
        out = `{${parts.join(",")}}`;
    }
    memo.set(value, out);
    return out;
}

function canonCard(
    card: CardInstanceState,
    ex: LoopShapeExclusions,
    memo: WeakMap<object, string>
): string {
    const drops = ex.cardFieldDrops.get(card.id);
    const parts: string[] = [];
    const kList = Object.keys(card).sort();
    for (let kIdx = 0; kIdx < kList.length; kIdx++) {
        const k = kList[kIdx];
        if (CARD_SHAPE_EXCLUSIONS.has(k as keyof CardInstanceState)) continue;
        if (drops?.has(k)) continue;
        let v: unknown = (card as Record<string, unknown>)[k];
        if (drops && v && typeof v === "object" && !Array.isArray(v)) {
            const record = v as Record<string, unknown>;
            const kept: Record<string, unknown> = {};
            let changed = false;
            const subList = Object.keys(record);
            for (let subIdx = 0; subIdx < subList.length; subIdx++) {
                const sub = subList[subIdx];
                if (drops.has(`${k}.${sub}`)) changed = true;
                else kept[sub] = record[sub];
            }
            if (changed) v = kept;
        }
        const c = canon(v, memo);
        if (!isAbsent(c)) parts.push(`${JSON.stringify(k)}:${c}`);
    }
    return `{${parts.join(",")}}`;
}

function canonZone(
    cards: readonly CardInstanceState[],
    ex: LoopShapeExclusions,
    memo: WeakMap<object, string>
): string {
    const kept = cards.filter((c) => !ex.newObjectIds.has(c.id));
    return `[${kept.map((c) => canonCard(c, ex, memo)).join(",")}]`;
}

function canonPlayer(
    player: PlayerState,
    ex: LoopShapeExclusions,
    memo: WeakMap<object, string>
): string {
    const parts: string[] = [];
    const kList = Object.keys(player).sort();
    for (let kIdx = 0; kIdx < kList.length; kIdx++) {
        const k = kList[kIdx];
        const rule = PLAYER_SHAPE_RULES[k as keyof PlayerState] ?? HASH;
        const v = (player as Record<string, unknown>)[k];
        let c: string;
        switch (rule.kind) {
            case "exclude":
                continue;
            case "resource":
                if (ex.axes.has(rule.axis)) continue;
                c = canon(v, memo);
                break;
            case "proposer-axis":
                if (player.id === ex.proposerId && ex.axes.has(rule.axis)) {
                    continue;
                }
                c = Array.isArray(v)
                    ? canonZone(v as CardInstanceState[], ex, memo)
                    : canon(v, memo);
                break;
            case "zone":
                c = canonZone((v ?? []) as CardInstanceState[], ex, memo);
                break;
            case "hash":
                c = canon(v, memo);
                break;
        }
        if (!isAbsent(c)) parts.push(`${JSON.stringify(k)}:${c}`);
    }
    return `{${parts.join(",")}}`;
}

/** The fingerprint of `state` under `ex`. Two states are the same loop shape
 *  iff their fingerprints under the SAME `ex` are equal. A key the rules do
 *  not name (one smuggled past the type) is hashed — the denylist default. */
export function stateShapeFingerprint(
    state: GameState,
    ex: LoopShapeExclusions
): string {
    const memo = new WeakMap<object, string>();
    const parts: string[] = [];
    const kList = Object.keys(state).sort();
    for (let kIdx = 0; kIdx < kList.length; kIdx++) {
        const k = kList[kIdx];
        const rule = GAME_STATE_SHAPE_RULES[k as keyof GameState] ?? HASH;
        const v = (state as Record<string, unknown>)[k];
        let c: string;
        switch (rule.kind) {
            case "exclude":
                continue;
            case "axis":
                if (ex.axes.has(rule.axis)) continue;
                c = canon(v, memo);
                break;
            case "players":
                c = `[${state.players.map((p) => canonPlayer(p, ex, memo)).join(",")}]`;
                break;
            case "new-object-entries":
                c = canon(
                    ex.newObjectIds.size > 0
                        ? rule.strip(v, ex.newObjectIds)
                        : v,
                    memo
                );
                break;
            case "hash":
                c = canon(v, memo);
                break;
        }
        if (!isAbsent(c)) parts.push(`${JSON.stringify(k)}:${c}`);
    }
    return `{${parts.join(",")}}`;
}
