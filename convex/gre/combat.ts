import type {
    CardInstanceState,
    GameState,
    GrantedAttackRequirement,
} from "./state";
import { copyExceptName } from "../cards/cardNames";
import { matchesPermanentFilter } from "../cards/filters";
import {
    departedCombatantOriginalId,
    isDepartedCombatantId,
    recomputeContinuousEffects,
} from "./state";
import type {
    ManaCost,
    PermanentView,
    StaticAttackRestriction,
    StaticBlockRestriction,
    StaticDeclaredAttackRestriction,
    StaticDeclaredBlockRestriction,
    StaticBlockRequirement,
} from "../cards/types";
import { blockRestrictionAllows } from "../cards/abilities/static/blockRestriction";
import { ringBearerBlockRestrictions } from "./ring";
import { unleashForbidsBlock } from "../cards/abilities/unleash";
import { isProtectedFromSource } from "./protection";
import { getEffectivePower, STATIC_EFFECT_CTX } from "./layers";
import { tryGetDefinition } from "../cards";
import { liveStaticDefinition } from "./constants";
import { getOpponentId } from "./lookup";
import {
    globalAttackProhibitionReason,
    combatDeclarationCap,
    ATTACK_RESTRICTION_CTX,
} from "../cards/attackRestrictions";
import type { CombatDeclarationCap } from "../cards/attackRestrictions";
import {
    evaluateBlockerKeywords,
    evaluateAttackerKeywords,
    describeMinimumBlockers,
} from "./combatRegistry";

/** Card definition id of the Legends World enchantment whose defender-history
 *  attack restriction carries no per-card predicate (cluster C9, #386) — the
 *  rule is global, so the engine recognises the card without a string-parsing
 *  pass. (Its cluster sibling Caverns of Despair no longer needs an id here:
 *  its combat caps are now DATA on the card, a `combat-declaration-cap` static
 *  effect the whole engine reads through `combatDeclarationCap` — #1127.) */
export const ARBORIA_ID = "095078b0-0f26-442f-9d3b-45e30cdb33c4";

/** CR 508.1b — the players the current attackers attack. An attacker with no
 *  `attackTargets` entry attacks the defending player, the active player's one
 *  opponent here; one with an entry attacks that planeswalker or battle. */
export function playersAttackedByAttackers(
    state: GameState
): string[] | undefined {
    const combat = state.combat;
    if (!combat) return undefined;
    const attackedPlayer = combat.attackerIds.some(
        (id) => combat.attackTargets?.[id] === undefined
    );
    const defender = state.players.find((p) => p.id !== state.activePlayerId);
    return attackedPlayer && defender ? [defender.id] : undefined;
}

/** CR 508.1b — record which players the declaration attacked. Runs once, at the
 *  declaration, because nothing later can rebuild it: `attackerIds` loses a
 *  creature removed from combat and gains one put onto the battlefield attacking,
 *  which never "attacked" (CR 508.4). */
export function stampAttackedPlayers(state: GameState): void {
    if (!state.combat) return;
    state.combat.attackedPlayerIds = playersAttackedByAttackers(state);
}

/** CR 702.121a — how many opponents `playerId` attacked with a creature this
 *  combat. The record holds only the attacking player's opponents, so the player
 *  it names attacked nobody. */
export function opponentsAttackedThisCombat(
    state: Pick<GameState, "combat">,
    playerId: string
): number {
    return (state.combat?.attackedPlayerIds ?? []).filter(
        (id) => id !== playerId
    ).length;
}

/** CR 508.1 / 508.4 — marks a permanent as attacking, keeping the engine's TWO
 *  representations of "is this creature attacking" in sync: the combat-scoped
 *  id list (`combat.attackerIds`, membership) and the per-permanent flag
 *  (`CardInstanceState.isAttacking`, read by nearly everything combat-scoped —
 *  the layer system's "attacking creatures get +1/+0" statics,
 *  `combatRoleFilter: "attacking"` targeting, `PermanentFilter.isAttacking`,
 *  `SpellContext.getIsAttacking`, and the frontend wire/UI). Every real
 *  "becomes an attacker" transition MUST route through this ONE function —
 *  before it existed, three call sites hand-wrote both halves separately and
 *  one of them (a token entering the battlefield already attacking, issue
 *  #1195) forgot the `isAttacking` half: `combat.attackerIds` correctly
 *  listed the token but `isAttacking` stayed `undefined`, so the token was
 *  only HALF attacking — invisible to every read keyed off the flag instead
 *  of the id list. Idempotent on `attackerIds` (a caller that already pushed
 *  the id, e.g. the declare-attackers move, doesn't duplicate it).
 *
 *  Callers still own TAPPING — the tap rule differs by site (vigilance-gated
 *  at a normal attacker declaration vs. the unconditional CR 508.4 "enters
 *  tapped" token rule) and is deliberately not this function's concern. */
export function markAttacking(
    state: GameState,
    permanent: CardInstanceState
): void {
    if (!state.combat) return;
    if (!state.combat.attackerIds.includes(permanent.id)) {
        state.combat.attackerIds = state.combat.attackerIds.concat([
            permanent.id,
        ]);
    }
    permanent.isAttacking = true;
}

/** CR 506.3c / 508.4 — a creature PUT onto the battlefield attacking joins the
 *  CURRENT combat without ever having been declared, so it goes through
 *  {@link markAttacking} and deliberately NOT {@link recordAttackerDeclared}:
 *  "whenever a creature attacks" watchers never see it. The one entry for
 *  both such paths — the ninjutsu `moveZone` rider (CR 702.49c) and a token
 *  that enters attacking (`TokenSpec.entersAttacking`, issue #1865).
 *
 *  The defender is the `enterAttackingTarget` stamp: a planeswalker (or
 *  battle) id written by the ninjutsu cost payment or by the as-enters
 *  `attack-target` answer. Absent means the defending player, for which
 *  `combat.attackTargets` holds no entry. Consumed even when it turns out to
 *  be dead, so no later entry inherits it.
 *
 *  CR 508.4a / 506.3c — a stamped defender that is no longer a planeswalker or
 *  battle a DEFENDING player has on the battlefield means the creature "does
 *  enter the battlefield, but it's never considered to be an attacking
 *  creature". Marking it attacking anyway would leave it in `attackerIds` and
 *  `isAttacking` while attacking nothing, which every attacking-creature
 *  static and `combatRoleFilter: "attacking"` target would then believe. */
export function joinCombatAttacking(
    state: GameState,
    card: CardInstanceState
): void {
    const stamped = card.enterAttackingTarget;
    delete card.enterAttackingTarget;
    if (!state.combat) return;
    // CR 506.3a — a noncreature permanent put onto the battlefield attacking
    // enters, but is never an attacking permanent.
    if (!card.types.includes("Creature")) return;
    // CR 506.3b — put onto the battlefield attacking under the control of a
    // player who is not attacking, it enters but is never attacking.
    if (card.controllerId !== state.activePlayerId) return;
    if (stamped === undefined) {
        markAttacking(state, card);
        return;
    }
    const defenderLive = state.players.some(
        (p) =>
            p.id !== card.controllerId &&
            p.battlefield.some(
                (c) =>
                    c.id === stamped &&
                    (c.types.includes("Planeswalker") ||
                        c.types.includes("Battle"))
            )
    );
    if (!defenderLive) return;
    markAttacking(state, card);
    state.combat.attackTargets = {
        ...(state.combat.attackTargets ?? {}),
        [card.id]: stamped,
    };
}

/** CR 506.3 / 508.1 — records that `permanent` was DECLARED as an attacker
 *  this turn. Deliberately separate from {@link markAttacking}: that one means
 *  "is an attacking creature right now" and is also used for a creature PUT
 *  onto the battlefield attacking (CR 506.3c), which was never declared as an
 *  attacker and so must NOT count as having attacked.
 *
 *  Sets two flags that answer the same question at different scopes:
 *  - `permanent.hasAttackedThisTurn` — per creature (Erg Raiders, Whirling
 *    Dervish);
 *  - `state.creatureAttackedThisTurn` — per GAME ("if no creatures attacked
 *    this turn", Keldon Twilight, issue #1944). It is not derivable from the
 *    per-card flags: CR 506.4 keeps a creature that attacked "having attacked"
 *    after it is removed from combat, and an attacker that DIED is no longer on
 *    any battlefield to scan — so a scan would report "no creatures attacked"
 *    on exactly the turns that saw the most combat.
 *
 *  FOUR declaration paths call this, and they are the complete set: the
 *  `confirmAttackers` mutation (`game.ts`), the auto-pass auto-confirm in
 *  `advancePhase` (`phases.ts`), the ISMCTS search sim (`search.ts`), and the
 *  1-ply greedy sim (`applyMove.ts`). Nothing enforces that mechanically — the
 *  greedy path shipped with `markAttacking` alone and left
 *  `state.creatureAttackedThisTurn` unset in every leaf, so the greedy
 *  evaluator read "no creatures attacked this turn" immediately after
 *  attacking (issue #1944 review fixup). A NEW declaration site must call this
 *  next to its `markAttacking`; grep `markAttacking(` and check each hit.
 *
 *  Deliberately excluded, and the reason the two helpers are separate: the
 *  enters-attacking token path (`state.ts`, CR 506.3c) calls `markAttacking`
 *  ONLY — such a creature was never DECLARED as an attacker. */
export function recordAttackerDeclared(
    state: GameState,
    permanent: CardInstanceState
): void {
    permanent.hasAttackedThisTurn = true;
    state.creatureAttackedThisTurn = true;
}

/** The minimum a caller must supply to answer "which attackers are unblocked".
 *
 *  Structural rather than `GameState` so the CLIENT can call the SAME function
 *  on its projected view (ADR 0074 — the frontend may import pure engine
 *  modules; what it never has is authority). A client that re-derived
 *  CR 509.1h from `blockerAssignments` would disagree with the server the
 *  moment a blocker left combat, and the hand menu would offer a ninjutsu
 *  activation the mutation rejects. */
export type UnblockedAttackerScope = {
    combat?: {
        attackerIds: readonly string[];
        blockedAttackerIds?: readonly string[];
        blockersConfirmed: boolean;
    };
    players: readonly { id: string; battlefield: readonly { id: string }[] }[];
};

/** CR 509.1h — the UNBLOCKED attacking creatures `playerId` controls, in
 *  `combat.attackerIds` order.
 *
 *  "Unblocked" is the negation of the explicit blocked list (ADR 0019): an
 *  attacker becomes blocked when one or more creatures are declared as
 *  blockers for it and STAYS blocked even if every blocker leaves combat, so
 *  it is not derivable from `blockerAssignments` alone. Before blockers are
 *  declared there is no blocked list, so every attacker reads as unblocked —
 *  which is what CR 509.1h says (an attacker is neither blocked nor unblocked
 *  until the declare-blockers step) but NOT what a cost that returns "an
 *  unblocked attacker" may act on. Callers that need the CR 702.49a window
 *  gate on `combat.blockersConfirmed` themselves; this function answers only
 *  "which attackers have no blockers declared for them".
 *
 *  The single authority for the question, so the ninjutsu cost's legality
 *  gate, its candidate picker and the Bot's move enumerator cannot disagree
 *  about which creatures qualify. */
export function unblockedAttackerIds(
    state: UnblockedAttackerScope,
    playerId: string
): string[] {
    const combat = state.combat;
    if (!combat) return [];
    const blocked = new Set(combat.blockedAttackerIds ?? []);
    const controlled = new Set(
        state.players
            .find((p) => p.id === playerId)
            ?.battlefield.map((c) => c.id) ?? []
    );
    return combat.attackerIds.filter(
        (id) => controlled.has(id) && !blocked.has(id)
    );
}

/** The minimum of a combat record {@link blockedAttackersWithoutBlocker}
 *  reads. Structural for the same reason as {@link UnblockedAttackerScope}:
 *  the client board asks the same question of its projected view. */
export type BlockedAttackerScope = {
    attackerIds: readonly string[];
    blockedAttackerIds?: readonly string[];
    blockerAssignments: Readonly<Record<string, readonly string[]>>;
    bands?: readonly { memberIds: readonly string[] }[];
};

/** CR 509.1h — "A creature remains blocked even if all the creatures blocking
 *  it are removed from combat." Each attacker still in combat that is BLOCKED
 *  but has no blocker left in combat, mapped to the instance ids of its
 *  blockers that left the battlefield (CR 506.4), recovered from their
 *  tombstones (`departedCombatantOriginalId`). The list is empty when every
 *  blocker was removed from combat some other way (it then has no slot left
 *  in `blockerAssignments`).
 *
 *  These are the attackers a reader of `blockerAssignments` cannot see as
 *  blocked: no live blocker draws an arrow to them, and the record names only
 *  a tombstone. A band member counts its band's blockers (CR 702.22h). */
export function blockedAttackersWithoutBlocker(
    combat: BlockedAttackerScope | undefined
): Map<string, string[]> {
    const out = new Map<string, string[]>();
    if (!combat) return out;
    const blocked = new Set(combat.blockedAttackerIds ?? []);
    for (let i = 0; i < combat.attackerIds.length; i++) {
        const attackerId = combat.attackerIds[i];
        if (!blocked.has(attackerId) || isDepartedCombatantId(attackerId)) {
            continue;
        }
        const group = combat.bands?.find((b) =>
            b.memberIds.includes(attackerId)
        )?.memberIds ?? [attackerId];
        const blockers = Object.entries(combat.blockerAssignments)
            .filter(([, ids]) => ids.some((id) => group.includes(id)))
            .map(([blockerId]) => blockerId);
        if (blockers.some((id) => !isDepartedCombatantId(id))) continue;
        out.set(attackerId, [
            ...new Set(blockers.map(departedCombatantOriginalId)),
        ]);
    }
    return out;
}

/** CR 509.1a / CR 613.1f — the blocker-side counterpart of
 *  {@link markAttacking}: locks in every creature listed in
 *  `combat.blockerAssignments` as a declared blocker, then IMMEDIATELY
 *  re-materializes the continuous effects whose condition reads that fact.
 *
 *  Marking a blocker is THREE writes that must never drift apart:
 *  - `isBlocking` — "is a blocking creature right now" (CR 509.1a). Read by
 *    combat damage, `combatRoleFilter: "blocking"` targeting, the layer
 *    system's `applies` predicates and the wire/UI.
 *  - `hasBlockedThisTurn` — "blocked this combat" (CR 506.4 keeps it true
 *    after the creature leaves combat). Read by Clockwork Beast / Clockwork
 *    Avian's end-of-combat intervening-if and Fungal Bloom-style shroud.
 *  - `recomputeContinuousEffects` — a `keyword-grant` static effect carrying a
 *    `condition` is MATERIALIZED into the affected permanent's
 *    `staticAbilities` array, not recomputed at read time (`gre/state.ts`).
 *    A condition that reads `isBlocking` (Snow Devil's "has first strike as
 *    long as it's blocking and you control a snow land", CR 611.2c) is
 *    therefore STALE for every read between the flag write and the next SBA
 *    pass — and the CR 510.4 "skip the first-strike damage step" decision
 *    (`anyCombatantHasFirstOrDoubleStrike`, `phases.ts`) is taken inside that
 *    window whenever `drainAutoPasses` runs straight off a blocker
 *    confirmation. The window is real and was shipped: with both seats
 *    holding a standing Pass Turn intent, the drain reached `advancePhase`
 *    before any SBA pass and FIRST_STRIKE_DAMAGE was skipped outright
 *    (issue #1826 review).
 *
 *  Every "becomes a declared blocker" transition MUST route through this ONE
 *  function — the `confirmBlockers` mutation (`game.ts`), the two auto-confirm
 *  paths in `advancePhase` (camouflage + the no-legal-block fall-through,
 *  `phases.ts`), the ISMCTS search sim (`search.ts`), the 1-ply greedy sim
 *  (`applyMove.ts`), and the two `SpellContext` block writers (`swapBlockers`,
 *  `predetermineBlocks`, `state.ts`). Before it existed, all seven
 *  hand-wrote the flags: three forgot `hasBlockedThisTurn` and SIX had no
 *  refresh at all. Like {@link markAttacking}, the routing is CONVENTIONAL —
 *  nothing enforces it mechanically, so a new site can still hand-write
 *  `isBlocking`. A `scripts/__tests__` grep guard (no `isBlocking = true`
 *  outside this function) would make it structural.
 *
 *  Idempotent, and keyed off `combat.blockerAssignments` rather than an id
 *  list so a caller cannot mark a set that differs from the declaration
 *  record. Callers own everything else about confirmation (setting
 *  `blockersConfirmed`, `recordBlockedAttackers`, event emission) — those
 *  differ per site, the flags do not. */
export function markDeclaredBlockers(state: GameState): void {
    if (!state.combat) return;
    const blockerIdList = Object.keys(state.combat.blockerAssignments);
    for (let i = 0; i < blockerIdList.length; i++) {
        const blockerId = blockerIdList[i];
        const playerList = state.players;
        for (let j = 0; j < playerList.length; j++) {
            const player = playerList[j];
            const card = player.battlefield.find((c) => c.id === blockerId);
            if (!card) continue;
            card.isBlocking = true;
            card.hasBlockedThisTurn = true;
            break;
        }
    }
    recomputeContinuousEffects(state);
}

/** True when any permanent with the given card id is on any player's
 *  battlefield. Used for global World-enchantment effects (CR 109.2 — the
 *  effect applies regardless of controller). */
function isCardOnBattlefield(state: GameState, cardId: string): boolean {
    return state.players.some((p) =>
        p.battlefield.some((c) => (c.card as { id?: string }).id === cardId)
    );
}

/** CR 508.1a — the battlefield-wide cap on how many creatures may be declared
 *  as attackers this combat, with the Oracle sentence that imposes it. Scans
 *  every permanent for a `combat-declaration-cap` static effect (Caverns of
 *  Despair at two, Dueling Grounds at one) and returns the most restrictive,
 *  else `undefined` (no cap). */
export function getAttackerCapEffect(
    state: GameState
): CombatDeclarationCap | undefined {
    return combatDeclarationCap(state as never, "attack");
}

/** CR 509.1a — the declare-blockers twin of `getAttackerCapEffect`. */
export function getBlockerCapEffect(
    state: GameState
): CombatDeclarationCap | undefined {
    return combatDeclarationCap(state as never, "block");
}

/** CR 508.1a — the declared-attacker cap as a bare number, for callers that
 *  only need to bound a count (the bot's move enumeration). */
export function getAttackerCap(state: GameState): number | undefined {
    return getAttackerCapEffect(state)?.max;
}

/** CR 509.1a — the declared-blocker cap as a bare number. */
export function getBlockerCap(state: GameState): number | undefined {
    return getBlockerCapEffect(state)?.max;
}

/** Generic minimum-blocker threshold (CR 509.1b).
 *
 *  Some restrictions don't forbid a blocker outright — they impose a MINIMUM
 *  on how many creatures must block the attacker together. Menace
 *  (CR 702.111a) sets that minimum to two; the parametrized
 *  `minimum-blockers:N` marker covers the keyword-less rules-text form ("can't
 *  be blocked except by three or more creatures").
 *
 *  Both are declared as rows in `MINIMUM_BLOCKER_RULES`
 *  (`gre/combatRegistry.ts`) — the single census of what can raise the
 *  threshold — and `describeMinimumBlockers` takes the MAXIMUM over every
 *  matching row, because CR 509.1b applies every restriction at once.
 *
 *  Returns the per-attacker minimum number of blockers (default 1, i.e. no
 *  constraint). */
export function getMinimumBlockers(attacker: CardInstanceState): number {
    return describeMinimumBlockers(attacker).min;
}

/** Validates the COMPLETE set of declared blocks against every attacker's
 *  minimum-blocker threshold (CR 509.1b). Unlike pairwise blocker eligibility,
 *  a minimum constraint can only be judged once all blocks are known: an
 *  attacker with menace blocked by exactly one creature is an ILLEGAL block
 *  declaration (CR 509.1c), but the same single block is a legal intermediate
 *  state while the defender is still assigning. Hence this runs at confirm
 *  time, not at per-blocker assignment time.
 *
 *  `blockerAssignments` maps blockerId → the attacker ids it blocks. An
 *  attacker is "blocked" by N distinct creatures; the declaration is legal
 *  only when N is 0 (unblocked) or N ≥ the attacker's minimum. */
export function validateMinimumBlockers(
    state: GameState
): { ok: true } | { ok: false; reason: string } {
    const combat = state.combat;
    if (!combat) return { ok: true };

    // Count distinct blockers per attacker from the assignment map.
    const blockerCountByAttacker = new Map<string, number>();
    const attackerIdsList = Object.values(combat.blockerAssignments);
    for (let i = 0; i < attackerIdsList.length; i++) {
        const attackerIds = attackerIdsList[i];
        for (let j = 0; j < attackerIds.length; j++) {
            const attackerId = attackerIds[j];
            blockerCountByAttacker.set(
                attackerId,
                (blockerCountByAttacker.get(attackerId) ?? 0) + 1
            );
        }
    }

    const activePlayer = state.players.find(
        (p) => p.id === state.activePlayerId
    );
    if (!activePlayer) return { ok: true };

    const attackerIdList = combat.attackerIds;
    for (let i = 0; i < attackerIdList.length; i++) {
        const attackerId = attackerIdList[i];
        const blockedBy = blockerCountByAttacker.get(attackerId) ?? 0;
        if (blockedBy === 0) continue; // unblocked is always legal
        const attacker = activePlayer.battlefield.find(
            (c) => c.id === attackerId
        );
        if (!attacker) continue;
        const { min, sourceLabel } = describeMinimumBlockers(attacker);
        if (blockedBy < min) {
            const cardName = tryGetDefinition(
                (attacker.card as { id?: string }).id ?? ""
            )?.name;
            const label = cardName ?? "This creature";
            // CR 509.1b — name the keyword when there is one (menace); plain
            // rules-text restrictions print no keyword.
            const blame = sourceLabel !== undefined ? ` (${sourceLabel})` : "";
            return {
                ok: false,
                reason: `${label} can't be blocked except by ${min} or more creatures${blame}`,
            };
        }
    }
    return { ok: true };
}

/** Arboria (CR 508.1c) — true when a creature can't be declared as an attacker
 *  against `defenderId` because an Arboria is in play and that player took no
 *  qualifying action (cast a spell / put a nontoken permanent onto the
 *  battlefield) during their last turn. */
export function arboriaForbidsAttack(
    state: GameState,
    defenderId: string
): boolean {
    if (!isCardOnBattlefield(state, ARBORIA_ID)) return false;
    const defender = state.players.find((p) => p.id === defenderId);
    return !defender?.qualifyingActionLastTurn;
}

export type AttackerValidation =
    | { eligible: true }
    | { eligible: false; reason: string };

/** Collects `attack-restriction` static effects from a card's definition
 *  AND from any auras attached to it (CR 303.4 — aura effects apply to their
 *  host), mirroring `collectBlockRestrictions` exactly (issue #1948, Hobble:
 *  "Enchanted creature can't attack" — an Aura-granted restriction, not a
 *  card-own one like Vodalian Serpent/Sea Serpent). `state` is optional to
 *  keep every existing call site (which didn't previously thread it) source
 *  compatible; without it only the card's own restrictions are returned,
 *  same degrade-gracefully contract `collectBlockRestrictions` already
 *  documents.
 *
 *  Exported (issue #5154) so the Brain's restriction pricing
 *  (`ai/restrictionPricing.ts`) reads the SAME collection the declaration
 *  validator does, rather than re-implementing the aura walk. */
export function collectAttackRestrictions(
    card: CardInstanceState,
    state?: GameState
): StaticAttackRestriction[] {
    const restrictions: StaticAttackRestriction[] = [];
    const collect = (source: CardInstanceState) => {
        const def = liveStaticDefinition(source);
        if (!def?.staticEffects) return;
        const effectList = def.staticEffects;
        for (let i = 0; i < effectList.length; i++) {
            const effect = effectList[i];
            if (effect.kind === "attack-restriction") {
                restrictions.push(effect);
            }
        }
    };
    collect(card);
    if (state) {
        const playerList = state.players;
        for (let i = 0; i < playerList.length; i++) {
            const player = playerList[i];
            const permList = player.battlefield;
            for (let j = 0; j < permList.length; j++) {
                const perm = permList[j];
                if (perm.attachedTo !== card.id) continue;
                collect(perm);
            }
        }
    }
    return restrictions;
}

/** Validates whether a card instance is eligible to be declared as an attacker
 *  (CR 508.1a-d). `defenderBattlefield` (CR 508.1c) lets the check evaluate
 *  conditional restrictions whose predicate depends on the defending player's
 *  permanents (Sea Serpent: "can't attack unless defending player controls an
 *  Island"). When omitted the conditional checks are skipped — call sites
 *  that don't yet plumb the defender battlefield retain the previous
 *  behavior, which only matters for the few cards that carry such
 *  restrictions. */
export function validateAttackerEligibility(
    card: CardInstanceState,
    defenderBattlefield?: CardInstanceState[],
    state?: GameState
): AttackerValidation {
    if (!card.types.includes("Creature")) {
        return { eligible: false, reason: "Only creatures can attack" };
    }
    // CR 508.1a (ADR 0053, pile division) — "can't attack this turn" flag.
    // Twin of `cantBlockThisTurn`'s Pass 0 check in
    // `validateBlockerEligibility`; set on the unchosen pile by Fight or
    // Flight.
    if (card.cantAttackThisTurn) {
        return {
            eligible: false,
            reason: "This creature can't attack this turn",
        };
    }
    // CR 508.1c / 611.2c (issue #2002) — the GAME-scoped twin of the per-instance flag
    // above: covers EVERY creature, including one that entered the
    // battlefield after the effect resolved (Orim's Chant's kicked mode).
    // `state` is optional (same degrade-gracefully contract as
    // `collectAttackRestrictions`); a call site that doesn't thread it only
    // loses this one check.
    if (state?.cantAttackThisTurn) {
        return {
            eligible: false,
            reason: "Creatures can't attack this turn",
        };
    }
    // CR 508.1c — the same global restriction, scoped to this combat.
    if (state?.cantAttackThisCombat) {
        return {
            eligible: false,
            reason: "Creatures can't attack this combat",
        };
    }
    // CR 702.3a+ — keyword-level attack restrictions (registry-driven).
    const keywordResult = evaluateAttackerKeywords(card);
    if (!keywordResult.eligible) return keywordResult;
    if (card.isTapped) {
        return { eligible: false, reason: "Tapped creatures cannot attack" };
    }
    // CR 702.10b — haste lets a creature attack ignoring summoning sickness.
    // Reads `staticAbilities` directly, which carries both natively-declared
    // haste and haste granted by `grantAbility` (the Op appends to the array;
    // issue #730 — Ray of Command / Magus of the Unseen grant haste to a
    // freshly-stolen permanent so it can attack the turn control is gained).
    if (card.isSummoningSick && !card.staticAbilities.includes("haste")) {
        return { eligible: false, reason: "Creature has summoning sickness" };
    }
    // CR 508.1c — card-level attack restrictions from staticEffects[].
    if (defenderBattlefield) {
        const controllerBattlefield =
            state?.players.find((p) => p.id === card.controllerId)
                ?.battlefield ?? [];
        const rList = collectAttackRestrictions(card, state);
        for (let i = 0; i < rList.length; i++) {
            const r = rList[i];
            if (
                !r.predicate(card, defenderBattlefield, controllerBattlefield)
            ) {
                return { eligible: false, reason: r.oracleText };
            }
        }
    }
    // CR 508.1c — battlefield-scanned global attack restrictions. A permanent
    // OTHER than the attacker (Moat, Akron Legionnaire) can forbid the attack
    // via a `global-attack-restriction` static effect. Scanned across the whole
    // board, mirroring the Crusade anthem pattern.
    if (state) {
        const reason = globalAttackProhibitionReason(
            card as unknown as PermanentView,
            state as never
        );
        if (reason) {
            return { eligible: false, reason };
        }
    }
    // Arboria (CR 508.1c) — "Creatures can't attack a player unless that player
    // cast a spell or put a nontoken permanent onto the battlefield during
    // their last turn." A defender-history attack restriction; global, so it
    // lives in the engine rather than on the attacker's staticEffects[].
    if (state) {
        const defenderId = state.players.find(
            (p) => p.id !== card.controllerId
        )?.id;
        if (defenderId && arboriaForbidsAttack(state, defenderId)) {
            return {
                eligible: false,
                reason: "Arboria: that player took no qualifying action during their last turn",
            };
        }
    }
    // Island Sanctuary: defender can only be attacked by flying/islandwalk
    if (state?.playerAttackRequirements) {
        const defenderId = state.players.find(
            (p) => p.id !== card.controllerId
        )?.id;
        if (defenderId === state.playerAttackRequirements) {
            const hasFlying = card.staticAbilities.includes("flying");
            const hasIslandwalk = card.staticAbilities.includes("islandwalk");
            if (!hasFlying && !hasIslandwalk) {
                return {
                    eligible: false,
                    reason: "Island Sanctuary: can only be attacked by creatures with flying or islandwalk",
                };
            }
        }
    }
    return { eligible: true };
}

/** Collects `declared-attack-restriction` static effects from a card's own
 *  definition and from auras attached to it (CR 303.4 — aura effects apply to
 *  their host). Mirrors `collectBlockRestrictions`: requires `state` to discover
 *  attached auras (Errantry's "can only attack alone"). */
function collectDeclaredAttackRestrictions(
    card: CardInstanceState,
    state: GameState
): StaticDeclaredAttackRestriction[] {
    const restrictions: StaticDeclaredAttackRestriction[] = [];
    const collect = (source: CardInstanceState) => {
        const def = liveStaticDefinition(source);
        if (!def?.staticEffects) return;
        const effectList = def.staticEffects;
        for (let i = 0; i < effectList.length; i++) {
            const effect = effectList[i];
            if (effect.kind === "declared-attack-restriction") {
                restrictions.push(effect);
            }
        }
    };
    collect(card);
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const permList = player.battlefield;
        for (let j = 0; j < permList.length; j++) {
            const perm = permList[j];
            if (perm.attachedTo !== card.id) continue;
            collect(perm);
        }
    }
    return restrictions;
}

/** CR 508.1d — the maximum number of must-attack REQUIREMENTS any legal
 *  declaration can obey. The rule is not "obey every requirement" and not
 *  "stop when the cap is reached": it is *obey the maximum number possible
 *  without violating any restriction*. The battlefield-wide declared-attacker
 *  cap (CR 508.1a) is a restriction, so it wins on the count — but the
 *  declaration must still spend every slot the cap allows on a requirement
 *  before any voluntary attacker gets one. Two Juggernauts under a Dueling
 *  Grounds means exactly ONE Juggernaut attacks and nothing else may. */
export function maxObeyableAttackRequirements(
    requiredCount: number,
    cap: number | undefined
): number {
    return cap === undefined ? requiredCount : Math.min(requiredCount, cap);
}

/** CR 508.1c/508.1d — normalizes a player's raw attacker SELECTION into the
 *  declaration the rules actually produce, and is the single authority on
 *  which declarations are legal.
 *
 *  Every producer of `combat.attackerIds` routes through this: the
 *  `confirmAttackers` mutation, the auto-pass confirm in `drainAutoPasses`
 *  (`gre/phases.ts`), and the bot's `enumerateAttackerMoves` (`gre/moves.ts`),
 *  which enumerates exactly this function's reachable outputs. Before it
 *  existed the mutation and the enumerator disagreed: the enumerator refused a
 *  declaration that crowded a must-attack creature out of the only slot, while
 *  the mutation accepted it.
 *
 *  Ordering encodes the rule: the player's own picks among the REQUIRED
 *  creatures come first (their choice of which requirement to obey is honoured
 *  before the engine picks for them), the quota is then topped up from the rest
 *  of the required set, and only the leftover cap slack goes to voluntary
 *  picks. A voluntary pick that would leave a requirement unobeyed is dropped —
 *  it was never part of a legal declaration. */
export function foldAttackRequirements(
    selected: readonly string[],
    requiredIds: readonly string[],
    cap: number | undefined
): string[] {
    const requiredSet = new Set(requiredIds);
    const quota = maxObeyableAttackRequirements(requiredIds.length, cap);
    const limit = cap ?? Number.POSITIVE_INFINITY;
    const out: string[] = [];
    for (let i = 0; i < selected.length; i++) {
        const id = selected[i];
        if (out.length >= quota) break;
        if (requiredSet.has(id) && !out.includes(id)) out.push(id);
    }
    for (let i = 0; i < requiredIds.length; i++) {
        const id = requiredIds[i];
        if (out.length >= quota) break;
        if (!out.includes(id)) out.push(id);
    }
    for (let i = 0; i < selected.length; i++) {
        const id = selected[i];
        if (out.length >= limit) break;
        if (!requiredSet.has(id) && !out.includes(id)) out.push(id);
    }
    return out;
}

/** The defending player's battlefield (2-player engine), or `[]`. */
function defenderBattlefieldOf(state: GameState): CardInstanceState[] {
    return (
        state.players.find((p) => p.id !== state.activePlayerId)?.battlefield ??
        []
    );
}

/** Validates the COMPLETE set of declared attackers against every attacker's
 *  count-aware attack restrictions (CR 508.1c). The attack-side twin of
 *  `validateMinimumBlockers`: a restriction such as "can only attack alone"
 *  (Errantry) or "can't attack unless at least two other creatures attack"
 *  (Orcish Conscripts) can only be judged once the whole declared-attacker set
 *  is known, so it runs at confirm time rather than per-attacker at selection.
 *
 *  Also enforces the battlefield-wide declared-attacker CAP (CR 508.1a —
 *  Caverns of Despair, Dueling Grounds). The toggle path in `declareAttacker`
 *  already refuses the surplus selection, but that is not the only way an
 *  attacker joins the set: `confirmAttackers` auto-includes creatures that must
 *  attack (CR 508.1d) and a scripted/bot setup writes `attackerIds` directly, so
 *  the cap must ALSO be judged here, over the complete declared set — the one
 *  place every path passes through.
 *
 *  Returns `{ ok: true }` when the declaration is legal, otherwise the oracle
 *  text of the first violated restriction. */
export function validateDeclaredAttackers(
    state: GameState
): { ok: true } | { ok: false; reason: string } {
    const combat = state.combat;
    if (!combat) return { ok: true };
    const activePlayer = state.players.find(
        (p) => p.id === state.activePlayerId
    );
    if (!activePlayer) return { ok: true };

    const declared = combat.attackerIds
        .map((id) => activePlayer.battlefield.find((c) => c.id === id))
        .filter((c): c is CardInstanceState => c !== undefined);

    // CR 508.1a — battlefield-wide cap on the number of declared attackers.
    const cap = getAttackerCapEffect(state);
    if (cap !== undefined && declared.length > cap.max) {
        return { ok: false, reason: cap.oracleText };
    }

    // CR 508.1d — the declaration must obey the MAXIMUM number of must-attack
    // requirements the restrictions leave room for. Declaring a voluntary
    // attacker in a slot a required creature could have used obeys fewer
    // requirements than possible, so it is illegal even though the cap check
    // above passes. The same rule the fold (`foldAttackRequirements`) and the
    // bot's enumeration apply constructively — this is the backstop for any
    // producer that writes `combat.attackerIds` directly.
    const requiredIds = getRequiredAttackerIds(
        activePlayer.battlefield,
        state,
        defenderBattlefieldOf(state),
        state.allCreaturesMustAttack
    );
    const quota = maxObeyableAttackRequirements(requiredIds.length, cap?.max);
    const obeyed = requiredIds.filter((id) =>
        combat.attackerIds.includes(id)
    ).length;
    if (obeyed < quota) {
        const missing = requiredIds.find(
            (id) => !combat.attackerIds.includes(id)
        );
        const name = missing
            ? (tryGetDefinition(
                  (
                      activePlayer.battlefield.find((c) => c.id === missing)
                          ?.card as { id?: string }
                  )?.id ?? ""
              )?.name ?? "A creature")
            : "A creature";
        return {
            ok: false,
            reason: `${name} must attack this combat if able`,
        };
    }

    // CR 508.1d (issue #3247) — a requirement pinned to a player is obeyed
    // only by attacking THAT player; sending the creature at a planeswalker
    // obeys one requirement fewer than attacking the player would. Selection
    // already refuses that target (`game.ts`); this is the backstop for any
    // producer that writes `combat.attackTargets` directly.
    for (let i = 0; i < declared.length; i++) {
        const attacker = declared[i];
        if (combat.attackTargets?.[attacker.id] === undefined) continue;
        if (pinnedAttackDefenderOf(attacker, state) === undefined) continue;
        return { ok: false, reason: pinnedAttackReason(attacker) };
    }

    const violation = declaredAttackRestrictionViolation(declared, state);
    if (violation !== undefined) return { ok: false, reason: violation };
    return { ok: true };
}

/** The refusal text for a defender-pinned attacker pointed anywhere but the
 *  player it must attack (CR 508.1d, issue #3247). */
export function pinnedAttackReason(card: CardInstanceState): string {
    const name =
        tryGetDefinition((card.card as { id?: string }).id ?? "")?.name ??
        "A creature";
    return `${name} must attack that player this combat if able`;
}

/** CR 508.1c — the oracle text of the first set-dependent attack restriction
 *  ("can't attack unless a black or green creature also attacks", "can only
 *  attack alone", "unless at least two other creatures attack") the declared
 *  set violates, or `undefined`. Exported so the bot's attacker enumeration
 *  (`enumerateAttackerMoves`, `gre/moves.ts`) filters on the SAME predicate
 *  `confirmAttackers` throws on — an enumerated declaration the mutation
 *  rejects freezes the bot (issue #5495). */
export function declaredAttackRestrictionViolation(
    declared: readonly CardInstanceState[],
    state: GameState
): string | undefined {
    const declaredViews = declared as unknown as PermanentView[];
    for (let i = 0; i < declared.length; i++) {
        const attacker = declared[i];
        const rList = collectDeclaredAttackRestrictions(attacker, state);
        for (let j = 0; j < rList.length; j++) {
            const r = rList[j];
            if (
                !r.predicate(
                    attacker as unknown as PermanentView,
                    declaredViews,
                    ATTACK_RESTRICTION_CTX
                )
            ) {
                return r.oracleText;
            }
        }
    }
    return undefined;
}

export type BlockerValidation =
    | { eligible: true }
    | { eligible: false; reason: string };

/** Collects `block-restriction` static effects from a card's definition
 *  and from any auras attached to it (CR 303.4 — aura effects apply to
 *  their host). Requires `state` to discover attached auras; without state
 *  only the card's own restrictions are returned. */
/** Exported (issue #5154) for the same reason as `collectAttackRestrictions`:
 *  the Brain prices a "can't block" restriction off this exact collection. */
export function collectBlockRestrictions(
    card: CardInstanceState,
    side: "attacker" | "blocker",
    state?: GameState
): StaticBlockRestriction[] {
    const restrictions: StaticBlockRestriction[] = [];
    const collect = (source: CardInstanceState) => {
        const def = liveStaticDefinition(source);
        if (!def?.staticEffects) return;
        const effectList = def.staticEffects;
        for (let i = 0; i < effectList.length; i++) {
            const effect = effectList[i];
            if (effect.kind === "block-restriction" && effect.side === side) {
                restrictions.push(effect);
            }
        }
    };
    collect(card);
    // CR 701.54c — the Ring's "can't be blocked by creatures with greater
    // power" names the Ring-bearer, not the emblem.
    if (state && side === "attacker") {
        restrictions.push(...ringBearerBlockRestrictions(state, card));
    }
    if (state) {
        const playerList = state.players;
        for (let i = 0; i < playerList.length; i++) {
            const player = playerList[i];
            const permList = player.battlefield;
            for (let j = 0; j < permList.length; j++) {
                const perm = permList[j];
                if (perm.attachedTo !== card.id) continue;
                collect(perm);
            }
        }
    }
    return restrictions;
}

/**
 * Validates whether `blocker` can be legally assigned to block `attacker`
 * given the defending player's battlefield. Evaluation order:
 *  1. Keyword-level evasion (registry): unblockable, landwalk, intimidate, fear,
 *     flying.
 *  2. Card-level block restrictions from staticEffects[] (Juggernaut,
 *     Invisibility, Ironclaw Orcs, etc.) — predicate-driven via S2.
 *  3. Protection (CR 702.16f).
 *
 * `state` is optional — required for block-restriction predicates that check
 * effective P/T (CR 613 layer 7c). Without state, predicates degrade to
 * base P/T values.
 */
export function validateBlockerEligibility(
    attacker: CardInstanceState,
    blocker: CardInstanceState,
    defenderBattlefield: CardInstanceState[],
    state?: GameState
): BlockerValidation {
    // Pass 0 — "can't block this turn" flag (CR 509.1b). Twin of
    // mustBlockAllThisTurn; set by Ydwen Efreet's lost block flip.
    if (blocker.cantBlockThisTurn) {
        return {
            eligible: false,
            reason: "This creature can't block this turn",
        };
    }

    // Pass 0' — CR 509.1b / 611.2c: the GAME-scoped twin of the flag above
    // (Chaos: "creatures can't block this turn"). A rules modification, so it
    // binds every creature, including one that entered after the effect
    // resolved.
    if (state?.allCreaturesCantBlockThisTurn) {
        return {
            eligible: false,
            reason: "Creatures can't block this turn",
        };
    }

    // Pass 0a' — CR 702.98a: unleash on a creature with a +1/+1 counter.
    if (unleashForbidsBlock(blocker)) {
        return {
            eligible: false,
            reason: "This creature has unleash and a +1/+1 counter, so it can't block",
        };
    }

    // Pass 0b — attacker "can't be blocked this turn" flag (CR 509.1b). Set on
    // the attacker by Tawnos's Wand; rejects every would-be blocker.
    if (attacker.cantBeBlockedThisTurn) {
        return {
            eligible: false,
            reason: "Attacker can't be blocked this turn",
        };
    }

    // Pass 0c — attacker "can't be blocked by [subtype] this turn" (CR 509.1b).
    // Set on the attacker by Tower of Coireall ("can't be blocked by Walls");
    // rejects only blockers carrying one of the listed subtypes.
    if (attacker.cantBeBlockedBySubtypesThisTurn?.length) {
        const blockerSubtypes = blocker.subtypes ?? [];
        const banned = attacker.cantBeBlockedBySubtypesThisTurn.find((s) =>
            blockerSubtypes.includes(s)
        );
        if (banned !== undefined) {
            return {
                eligible: false,
                reason: `Attacker can't be blocked by ${banned}s this turn`,
            };
        }
    }

    // Pass 0c' — attacker "can't be blocked this turn except by <filter>" (CR
    // 509.1b, issue #8168 — Gingerbrute). Evasion is cumulative, so EVERY filter
    // must pass. Reads the blocker's live characteristics at the declaration.
    if (
        attacker.cantBeBlockedExceptByThisTurn?.some(
            (filter) => !matchesPermanentFilter(blocker, filter)
        )
    ) {
        return {
            eligible: false,
            reason: "Attacker can't be blocked by this creature this turn",
        };
    }

    // Pass 0d — CR 702.28b (issue #1156): Shadow is BIDIRECTIONAL — "A
    // creature with shadow can block or be blocked by only creatures with
    // shadow." The attacker-has-shadow half is registry-driven below (the
    // `shadow` `EvasionRule`, keyed on the ATTACKER's keyword like Fear/
    // Flying); this is the reverse half the attacker-keyed `EvasionRule`
    // shape can't express — a BLOCKER carrying shadow is illegal against a
    // non-shadow attacker too. Checked directly (not registry-driven) since
    // it's the only keyword needing a blocker-keyed rule so far (Dauthi
    // Voidwalker, the first and — as of this issue — only shadow creature).
    if (
        blocker.staticAbilities.includes("shadow") &&
        !attacker.staticAbilities.includes("shadow")
    ) {
        return {
            eligible: false,
            reason: "This creature has shadow and can only block creatures with shadow",
        };
    }

    // Pass 1 — keyword-level evasion (registry-driven).
    // Covers: unblockable (509.1b), landwalk (702.14c), intimidate (702.13b),
    // fear (702.36b), flying (702.9b), shadow (702.28b), horsemanship (702.31b),
    // skulk (702.118b).
    const keywordResult = evaluateBlockerKeywords(
        attacker,
        blocker,
        defenderBattlefield,
        state ? (card) => getEffectivePower(state, card) : undefined
    );
    if (!keywordResult.eligible) return keywordResult;

    // Pass 2 — card-level block restrictions from staticEffects[] (S2).
    const attackerRestrictions = collectBlockRestrictions(
        attacker,
        "attacker",
        state
    );
    const blockerRestrictions = collectBlockRestrictions(
        blocker,
        "blocker",
        state
    );
    if (attackerRestrictions.length > 0 || blockerRestrictions.length > 0) {
        const effAttacker = state
            ? { ...attacker, power: getEffectivePower(state, attacker) }
            : attacker;
        const effBlocker = state
            ? { ...blocker, power: getEffectivePower(state, blocker) }
            : blocker;
        for (let i = 0; i < attackerRestrictions.length; i++) {
            const r = attackerRestrictions[i];
            if (!blockRestrictionAllows(r, effAttacker, effBlocker, state)) {
                // CR 509.1b — a restriction with a `bypassCost` (Hipparion) does
                // not forbid the block outright; the controller may pay to
                // declare it. Allow the assignment here and charge the cost at
                // block confirmation (`collectBlockBypassCharges`).
                if (r.bypassCost) continue;
                return { eligible: false, reason: r.oracleText };
            }
        }
        for (let i = 0; i < blockerRestrictions.length; i++) {
            const r = blockerRestrictions[i];
            if (!blockRestrictionAllows(r, effBlocker, effAttacker, state)) {
                if (r.bypassCost) continue;
                return { eligible: false, reason: r.oracleText };
            }
        }
    }

    // Pass 3 — combat-scoped block restrictions not sourced from a card
    // (Raging River pile combat, ADR 0012). A restricted attacker can be
    // blocked only by flying creatures or creatures in the matching pile.
    const pileRestriction = state?.combatBlockRestrictions?.find(
        (r) => r.attackerId === attacker.id
    );
    if (pileRestriction) {
        const blockerFlies = blocker.staticAbilities.includes("flying");
        if (
            !blockerFlies &&
            blocker.pileLabel !== pileRestriction.allowedPileLabel
        ) {
            return {
                eligible: false,
                reason: `Attacker can be blocked only by flying creatures or creatures in the "${pileRestriction.allowedPileLabel}" pile`,
            };
        }
    }

    // Pass 4 — protection (CR 702.16f).
    // CR 112.1 — a blocker is a battlefield permanent, never a spell. The
    // spell-restricted quality (issue #2296) therefore always answers "no"
    // here: CR 702.16f is vacuous for it, but the path still RUNS.
    if (isProtectedFromSource(attacker, blocker, false)) {
        return {
            eligible: false,
            reason: "Attacker has protection from this blocker",
        };
    }

    return { eligible: true };
}

/** Collects `declared-block-restriction` static effects from a card's own
 *  definition and from auras attached to it (CR 303.4). Block-side twin of
 *  `collectDeclaredAttackRestrictions`. */
function collectDeclaredBlockRestrictions(
    card: CardInstanceState,
    state: GameState
): StaticDeclaredBlockRestriction[] {
    const restrictions: StaticDeclaredBlockRestriction[] = [];
    const collect = (source: CardInstanceState) => {
        const def = liveStaticDefinition(source);
        if (!def?.staticEffects) return;
        const effectList = def.staticEffects;
        for (let i = 0; i < effectList.length; i++) {
            const effect = effectList[i];
            if (effect.kind === "declared-block-restriction") {
                restrictions.push(effect);
            }
        }
    };
    collect(card);
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const permList = player.battlefield;
        for (let j = 0; j < permList.length; j++) {
            const perm = permList[j];
            if (perm.attachedTo !== card.id) continue;
            collect(perm);
        }
    }
    return restrictions;
}

/** The first count-aware restriction (CR 509.1b) `blocker` breaks when exactly
 *  `declared` block. */
function brokenDeclaredBlockRestriction(
    blocker: CardInstanceState,
    declared: CardInstanceState[],
    state: GameState
): StaticDeclaredBlockRestriction | undefined {
    return collectDeclaredBlockRestrictions(blocker, state).find(
        (r) =>
            !r.predicate(
                blocker as unknown as PermanentView,
                declared as unknown as PermanentView[]
            )
    );
}

/** The distinct creatures declared as blockers this combat (each blocking at
 *  least one attacker), as instances on the defending player's battlefield. */
function declaredBlockerInstances(state: GameState): CardInstanceState[] {
    const combat = state.combat;
    if (!combat) return [];
    const defender = state.players.find((p) => p.id !== state.activePlayerId);
    if (!defender) return [];
    const out: CardInstanceState[] = [];
    const entries2 = Object.entries(combat.blockerAssignments);
    for (let i = 0; i < entries2.length; i++) {
        const [blockerId, attackerIds] = entries2[i];
        if (!attackerIds || attackerIds.length === 0) continue;
        const inst = defender.battlefield.find((c) => c.id === blockerId);
        if (inst) out.push(inst);
    }
    return out;
}

/** The creatures currently declared as blockers (at least one assignment). */
function distinctBlockerIds(state: GameState): string[] {
    const assignments = state.combat?.blockerAssignments ?? {};
    return Object.keys(assignments).filter(
        (id) => (assignments[id] ?? []).length > 0
    );
}

/** True when `blockerId`'s declared assignment obeys none of the must-block
 *  requirements that name it (CR 509.1c) — i.e. it is occupying a
 *  declared-blocker slot voluntarily. `baseline` is the requirement map
 *  computed against an EMPTY declaration ("who must block what, unconstrained
 *  by what has already been declared"). */
function blocksVoluntarily(
    state: GameState,
    blockerId: string,
    baseline: Record<string, string[]>
): boolean {
    const required = baseline[blockerId];
    if (!required || required.length === 0) return true;
    const declared = state.combat?.blockerAssignments[blockerId] ?? [];
    return !required.some((attackerId) => declared.includes(attackerId));
}

/** The two requirement maps `foldBlockRequirements` and its backstop both need:
 *  `baseline` = who must block what if nothing were declared yet;
 *  `missing` = what the CURRENT declaration still owes. */
function blockRequirementMaps(state: GameState): {
    baseline: Record<string, string[]>;
    missing: Record<string, string[]>;
} {
    const combat = state.combat;
    const attacker = state.players.find((p) => p.id === state.activePlayerId);
    const defender = state.players.find((p) => p.id !== state.activePlayerId);
    if (!combat || !attacker || !defender) {
        return { baseline: {}, missing: {} };
    }
    const args = [
        attacker.battlefield,
        defender.battlefield,
        combat.attackerIds,
    ] as const;
    return {
        baseline: getRequiredBlockerAssignments(...args, {}, state),
        missing: getRequiredBlockerAssignments(
            ...args,
            combat.blockerAssignments,
            state
        ),
    };
}

/** CR 509.1c — the reason string when the fold finds a legal declaration that
 *  obeys more requirements than the one in place, else `undefined`. It asks the
 *  fold itself, so a declaration the fold produced is never refused here. */
function unobeyedBlockRequirement(state: GameState): string | undefined {
    const better = improvedBlockDeclaration(state);
    if (!better) return undefined;
    const current = state.combat?.blockerAssignments ?? {};
    const unobeyedId = Object.keys(better).find(
        (id) =>
            obeyedRequirements(state, { [id]: better[id] }) >
            obeyedRequirements(state, { [id]: current[id] ?? [] })
    );
    const defender = state.players.find((p) => p.id !== state.activePlayerId);
    const inst = defender?.battlefield.find((c) => c.id === unobeyedId);
    const name =
        (inst
            ? (copyExceptName(inst) ??
              tryGetDefinition((inst.card as { id?: string }).id ?? "")?.name)
            : undefined) ?? "A creature";
    return `${name} must block this combat if able`;
}

/** CR 509.1c — how many requirements `assignments` obeys: one for each block
 *  the blocker is told to make, by name, by the attacker (Lure) or because it
 *  must block every attacker (Blaze of Glory). */
function obeyedRequirements(
    state: GameState,
    assignments: Record<string, string[]>
): number {
    const attackingPlayer = state.players.find(
        (p) => p.id === state.activePlayerId
    );
    const defender = state.players.find((p) => p.id !== state.activePlayerId);
    if (!attackingPlayer || !defender) return 0;
    const lured = new Set(
        attackingPlayer.battlefield
            .filter((c) =>
                collectBlockRequirements(c, state).some(
                    (r) => r.scope === "all-able"
                )
            )
            .map((c) => c.id)
    );
    let obeyed = 0;
    const entries2 = Object.entries(assignments);
    for (let i = 0; i < entries2.length; i++) {
        const [blockerId, attackerIds] = entries2[i];
        const blocker = defender.battlefield.find((c) => c.id === blockerId);
        if (!blocker) continue;
        const named = namedBlockRequirements(blocker);
        obeyed += attackerIds.filter(
            (id) =>
                blocker.mustBlockAllThisTurn ||
                named.includes(id) ||
                lured.has(id)
        ).length;
    }
    return obeyed;
}

/** One pass of the fold over the declaration in place: the blocks it arrives
 *  at when they disobey no restriction (CR 509.1b) and obey more requirements
 *  than before (CR 509.1c), else `undefined`. Leaves `state` as it was. */
function improvedBlockDeclaration(
    state: GameState
): Record<string, string[]> | undefined {
    const combat = state.combat;
    if (!combat) return undefined;
    const blockerAssignments = structuredClone(combat.blockerAssignments);
    const trial: GameState = {
        ...state,
        combat: { ...combat, blockerAssignments },
    };
    foldBlockRequirementsOnce(trial);
    const obeysMore =
        obeyedRequirements(state, blockerAssignments) >
        obeyedRequirements(state, combat.blockerAssignments);
    return obeysMore &&
        validateMinimumBlockers(trial).ok &&
        brokenBlockRestriction(trial) === undefined
        ? blockerAssignments
        : undefined;
}

/** CR 509.1c — a creature that is bound to block a particular attacker but has
 *  declared ONLY other blocks, with every block it may make already spent, obeys
 *  none of the requirements it could have obeyed (the maximum is one). The fold
 *  below only ADDS blocks, so such a creature would dodge the requirement by
 *  blocking something else (Rampant Elephant's target blocking a different
 *  attacker). Replace its blocks with the ones it is required to make. A
 *  creature with room left is untouched — the fold adds to it. */
function rerouteFullBlockersToRequirement(state: GameState): void {
    const combat = state.combat;
    const defender = state.players.find((p) => p.id !== state.activePlayerId);
    if (!combat || !defender) return;
    const attacker = state.players.find((p) => p.id === state.activePlayerId);
    const { baseline } = blockRequirementMaps(state);
    const entries2 = Object.entries(baseline);
    for (let i = 0; i < entries2.length; i++) {
        const [blockerId, requiredIds] = entries2[i];
        const declared = combat.blockerAssignments[blockerId] ?? [];
        if (declared.length === 0) continue;
        const blocker = defender.battlefield.find((c) => c.id === blockerId);
        if (!blocker || declared.length < getMaxBlockTargets(blocker)) continue;
        // Blocking ANY attacker that binds this blocker obeys a requirement —
        // `baseline` lists only the first one it could take (Lure, two lured
        // attackers, one block), so membership in it is too narrow a test.
        const obeys = declared.some((id) => {
            if (blocker.mustBlockAllThisTurn) return true;
            if (namedBlockRequirements(blocker).includes(id)) return true;
            const atk = attacker?.battlefield.find((c) => c.id === id);
            return (
                atk !== undefined &&
                collectBlockRequirements(atk, state).some(
                    (r) => r.scope === "all-able"
                )
            );
        });
        if (obeys) continue;
        combat.blockerAssignments[blockerId] = requiredIds.slice();
    }
}

/** True when the fold, not the player, made `blockerId` block `attackerId`. */
function isForcedBlock(
    declared: Record<string, string[]>,
    blockerId: string,
    attackerId: string
): boolean {
    return !(declared[blockerId] ?? []).includes(attackerId);
}

/** The creatures currently assigned to block `attackerId`. */
function blockerIdsOf(
    assignments: Record<string, string[]>,
    attackerId: string
): string[] {
    return Object.keys(assignments).filter((id) =>
        assignments[id].includes(attackerId)
    );
}

/** CR 509.1c — when a forced block leaves its attacker short of its minimum
 *  number of blockers (menace), other able creatures must block it too: that
 *  obeys one requirement more than blocking with nobody. Partners are taken in
 *  the order that costs the player least: a blocker with a block to spare, an
 *  idle creature, a voluntary blocker of something else, then a blocker of
 *  another attacker that is itself short. Changes nothing when the minimum
 *  stays out of reach. */
function completeForcedBlocks(
    state: GameState,
    declared: Record<string, string[]>
): void {
    const combat = state.combat;
    const attackingPlayer = state.players.find(
        (p) => p.id === state.activePlayerId
    );
    const defender = state.players.find((p) => p.id !== state.activePlayerId);
    if (!combat || !attackingPlayer || !defender) return;
    const assignments = combat.blockerAssignments;
    const cap = getBlockerCapEffect(state)?.max ?? Infinity;
    const { baseline } = blockRequirementMaps(state);
    const shortBy = (attackerId: string): number => {
        const attacker = attackingPlayer.battlefield.find(
            (c) => c.id === attackerId
        );
        const count = blockerIdsOf(assignments, attackerId).length;
        if (!attacker || count === 0) return 0;
        return Math.max(0, getMinimumBlockers(attacker) - count);
    };

    for (let i = 0; i < combat.attackerIds.length; i++) {
        const attackerId = combat.attackerIds[i];
        const needed = shortBy(attackerId);
        const current = blockerIdsOf(assignments, attackerId);
        if (
            needed === 0 ||
            !current.some((id) => isForcedBlock(declared, id, attackerId))
        ) {
            continue;
        }
        const attacker = attackingPlayer.battlefield.find(
            (c) => c.id === attackerId
        )!;
        const spare: string[] = [];
        const idle: string[] = [];
        const voluntary: string[] = [];
        const short: string[] = [];
        for (let j = 0; j < defender.battlefield.length; j++) {
            const blocker = defender.battlefield[j];
            if (
                current.includes(blocker.id) ||
                !canBeRequiredToBlock(
                    attacker,
                    blocker,
                    defender.battlefield,
                    state
                )
            ) {
                continue;
            }
            const blocks = assignments[blocker.id] ?? [];
            if (blocks.length === 0) idle.push(blocker.id);
            else if (blocks.length < getMaxBlockTargets(blocker)) {
                spare.push(blocker.id);
            } else if (blocksVoluntarily(state, blocker.id, baseline)) {
                voluntary.push(blocker.id);
            } else if (blocks.every((id) => shortBy(id) > 0)) {
                short.push(blocker.id);
            }
        }
        // Only an idle creature takes a new slot under the declared-blocker cap.
        const freeSlots = Math.max(0, cap - distinctBlockerIds(state).length);
        const partners = spare
            .concat(idle.slice(0, freeSlots), voluntary, short)
            .slice(0, needed);
        if (partners.length < needed) continue;
        for (let j = 0; j < partners.length; j++) {
            const id = partners[j];
            assignments[id] = spare.includes(id)
                ? assignments[id].concat(attackerId)
                : [attackerId];
        }
    }
}

/** CR 509.1c — a requirement is obeyed only as far as no restriction is
 *  disobeyed, so a forced block that still breaks one is taken back, and the
 *  creature returns to the blocks it had. A block declared before the fold is
 *  never touched: that one is the player's to correct. */
function dropIllegalForcedBlocks(
    state: GameState,
    declared: Record<string, string[]>
): void {
    const combat = state.combat;
    const attackingPlayer = state.players.find(
        (p) => p.id === state.activePlayerId
    );
    if (!combat || !attackingPlayer) return;
    const assignments = combat.blockerAssignments;
    // Each pass takes back at least one forced block and adds none.
    for (let changed = true; changed; ) {
        changed = false;
        const takeBack = (blockerId: string, attackerIds: string[]): void => {
            const kept = assignments[blockerId].filter(
                (id) =>
                    !attackerIds.includes(id) ||
                    !isForcedBlock(declared, blockerId, id)
            );
            if (kept.length === assignments[blockerId].length) return;
            changed = true;
            const own = declared[blockerId] ?? [];
            if (kept.length > 0) assignments[blockerId] = kept;
            else if (own.length > 0) assignments[blockerId] = own.slice();
            else delete assignments[blockerId];
        };
        for (let i = 0; i < combat.attackerIds.length; i++) {
            const attackerId = combat.attackerIds[i];
            const attacker = attackingPlayer.battlefield.find(
                (c) => c.id === attackerId
            );
            const blockerIds = blockerIdsOf(assignments, attackerId);
            if (!attacker || blockerIds.length >= getMinimumBlockers(attacker))
                continue;
            for (let j = 0; j < blockerIds.length; j++) {
                takeBack(blockerIds[j], [attackerId]);
            }
        }
        const blockers = declaredBlockerInstances(state);
        for (let i = 0; i < blockers.length; i++) {
            const blocker = blockers[i];
            if (brokenDeclaredBlockRestriction(blocker, blockers, state)) {
                takeBack(blocker.id, assignments[blocker.id]);
            }
        }
    }
}

/** CR 509.1a/509.1c — folds must-block requirements (Lure, Blaze of Glory)
 *  into the declaration in place, obeying as many as the restrictions and the
 *  declared-blocker cap leave room for.
 *
 *  Two rules the naive "add every requirement" loop got wrong:
 *  - Giving an ALREADY-blocking creature another attacker costs no slot (the
 *    cap counts creatures, not assignments — Two-Headed Giant), so it always
 *    goes through.
 *  - When the cap is full, a REQUIREMENT outranks a VOLUNTARY block: the
 *    voluntary blocker is dropped to free the slot rather than the requirement
 *    being silently skipped. Skipping it obeyed zero requirements where one was
 *    possible, which is illegal (and, once the backstop check exists, would
 *    leave the defender unable to confirm at all). */
function foldBlockRequirementsOnce(state: GameState): void {
    const combat = state.combat;
    if (!combat) return;
    const cap = getBlockerCapEffect(state)?.max;
    const assignments = combat.blockerAssignments;
    const declared = structuredClone(assignments);
    const { baseline, missing } = blockRequirementMaps(state);

    const entries2 = Object.entries(missing);
    for (let i = 0; i < entries2.length; i++) {
        const [blockerId, attackerIds] = entries2[i];
        const existing = assignments[blockerId] ?? [];
        if (
            existing.length === 0 &&
            cap !== undefined &&
            distinctBlockerIds(state).length >= cap
        ) {
            const victim = distinctBlockerIds(state).find((id) =>
                blocksVoluntarily(state, id, baseline)
            );
            // Every slot is already obeying a requirement — the cap, not the
            // declaration, is what leaves this one unobeyed. That is legal.
            if (victim === undefined) continue;
            delete assignments[victim];
        }
        assignments[blockerId] = (assignments[blockerId] ?? []).concat(
            attackerIds
        );
    }
    // Last: a blocker the loop above could not add to (every block it may make
    // already spent) but that still obeys nothing it could have obeyed. Runs
    // after the cap trade so that path keeps resolving as it always did.
    rerouteFullBlockersToRequirement(state);
    completeForcedBlocks(state, declared);
    dropIllegalForcedBlocks(state, declared);
}

/** CR 509.1c — brings the declaration to one that obeys the requirements it can
 *  without disobeying a restriction. The block-side twin of
 *  `foldAttackRequirements`, and the single writer of requirement-driven block
 *  assignments. A declaration no pass improves is left exactly as the player
 *  made it, and the empty one always reaches a legal result: the player can
 *  never be left without an answer. Ends because each pass obeys more. */
export function foldBlockRequirements(state: GameState): void {
    const combat = state.combat;
    if (!combat) return;
    for (
        let better = improvedBlockDeclaration(state);
        better;
        better = improvedBlockDeclaration(state)
    ) {
        combat.blockerAssignments = better;
    }
}

/** CR 509.1b — why the COMPLETE set of declared blockers breaks a restriction
 *  of its own (the declared-blocker cap, a blocker's count-aware restriction),
 *  else `undefined`. */
function brokenBlockRestriction(state: GameState): string | undefined {
    const declared = declaredBlockerInstances(state);
    // The cap counts distinct BLOCKING CREATURES, which is exactly what
    // `declaredBlockerInstances` returns (a creature blocking two attackers
    // consumes one slot).
    const cap = getBlockerCapEffect(state);
    if (cap !== undefined && declared.length > cap.max) return cap.oracleText;
    for (let i = 0; i < declared.length; i++) {
        const broken = brokenDeclaredBlockRestriction(
            declared[i],
            declared,
            state
        );
        if (broken) return broken.oracleText;
    }
    return undefined;
}

/** Validates the COMPLETE set of declared blockers against every blocker's
 *  count-aware block restrictions (CR 509.1b). Block-side twin of
 *  `validateDeclaredAttackers`: "can't block unless at least two other
 *  creatures block" (Orcish Conscripts) is judged once the whole declared set
 *  is known, so it runs at block confirmation. Also enforces the
 *  battlefield-wide declared-blocker CAP (CR 509.1a — Caverns of Despair,
 *  Dueling Grounds) over the complete set, the twin of the attacker-cap check
 *  in `validateDeclaredAttackers`. */
export function validateDeclaredBlockers(
    state: GameState
): { ok: true } | { ok: false; reason: string } {
    const broken = brokenBlockRestriction(state);
    if (broken) return { ok: false, reason: broken };
    // CR 509.1c — the block-side twin of the attacker requirement check: when
    // the cap binds, no voluntary block may hold a slot a requirement needs.
    if (getBlockerCapEffect(state) !== undefined) {
        const unobeyed = unobeyedBlockRequirement(state);
        if (unobeyed) return { ok: false, reason: unobeyed };
    }
    return { ok: true };
}

/** A mana cost the defending player must pay to legalize a declared block
 *  (CR 509.1b — Hipparion). One entry per qualifying block. */
export interface BlockBypassCharge {
    controllerId: string;
    cost: ManaCost;
    reason: string;
}

/** The costs `blocker` owes to block `attacker` (CR 509.1b). A restriction whose
 *  predicate already permits the block (Hipparion against power 2 or less)
 *  costs nothing. */
function blockBypassChargesFor(
    attacker: CardInstanceState,
    blocker: CardInstanceState,
    state: GameState
): BlockBypassCharge[] {
    const restrictions = collectBlockRestrictions(
        blocker,
        "blocker",
        state
    ).filter((r) => r.bypassCost);
    if (restrictions.length === 0) return [];
    const effBlocker = { ...blocker, power: getEffectivePower(state, blocker) };
    const effAttacker = {
        ...attacker,
        power: getEffectivePower(state, attacker),
    };
    return restrictions
        .filter(
            (r) => !blockRestrictionAllows(r, effBlocker, effAttacker, state)
        )
        .map((r) => ({
            controllerId: blocker.controllerId,
            cost: r.bypassCost!,
            reason: r.oracleText,
        }));
}

/** Scans the confirmed block assignments for blocks that are only legal because
 *  a `bypassCost`-carrying restriction is being paid (Hipparion). Returns one
 *  charge per qualifying (blocker → attacker) block; the caller pays each at
 *  block confirmation. Read-only — payment happens in `confirmBlockers`. */
export function collectBlockBypassCharges(
    state: GameState
): BlockBypassCharge[] {
    const combat = state.combat;
    if (!combat) return [];
    const activePlayer = state.players.find(
        (p) => p.id === state.activePlayerId
    );
    const defender = state.players.find((p) => p.id !== state.activePlayerId);
    if (!activePlayer || !defender) return [];

    const charges: BlockBypassCharge[] = [];
    const entries2 = Object.entries(combat.blockerAssignments);
    for (let i = 0; i < entries2.length; i++) {
        const [blockerId, attackerIds] = entries2[i];
        if (!attackerIds || attackerIds.length === 0) continue;
        const blocker = defender.battlefield.find((c) => c.id === blockerId);
        if (!blocker) continue;
        for (let j = 0; j < attackerIds.length; j++) {
            const attacker = activePlayer.battlefield.find(
                (c) => c.id === attackerIds[j]
            );
            if (!attacker) continue;
            charges.push(...blockBypassChargesFor(attacker, blocker, state));
        }
    }
    return charges;
}

/** A land-sacrifice cost the attacking player must pay to legalize the declared
 *  attack (CR 508.1c/1g — Flooded Woodlands, Reclamation). `count` is the number
 *  of lands to sacrifice: one per taxed attacker per active tax source. */
export interface AttackSacrificeCharge {
    controllerId: string;
    count: number;
    reason: string;
}

/** Scans the confirmed declared attackers for the battlefield-scanned
 *  `attack-sacrifice-tax` static effect (Flooded Woodlands: green creatures;
 *  Reclamation: black creatures — #733) and returns the per-controller
 *  land-sacrifice cost. The tax scales with the taxed-attacker count and is
 *  imposed independently by EACH active tax source (two Flooded Woodlands each
 *  charge their own land per green attacker — each is a separate CR 508.1c
 *  restriction). Read-only — the sacrifice itself is executed by the caller at
 *  declare-attackers confirmation (`confirmAttackers`), the attack-side analogue
 *  of `collectBlockBypassCharges`. */
export function collectAttackSacrificeTax(
    state: GameState
): AttackSacrificeCharge[] {
    const combat = state.combat;
    if (!combat) return [];
    const activePlayer = state.players.find(
        (p) => p.id === state.activePlayerId
    );
    if (!activePlayer) return [];

    const declared = combat.attackerIds
        .map((id) => activePlayer.battlefield.find((c) => c.id === id))
        .filter((c): c is CardInstanceState => c !== undefined);
    if (declared.length === 0) return [];

    const perController = new Map<string, { count: number; reason: string }>();
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const sourceList = player.battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            const def = liveStaticDefinition(source);
            if (!def?.staticEffects) continue;
            const effectList = def.staticEffects;
            for (let k = 0; k < effectList.length; k++) {
                const effect = effectList[k];
                if (effect.kind !== "attack-sacrifice-tax") continue;
                for (let m = 0; m < declared.length; m++) {
                    const attacker = declared[m];
                    if (
                        !effect.taxes(
                            attacker as unknown as PermanentView,
                            source as unknown as PermanentView,
                            state as never,
                            ATTACK_RESTRICTION_CTX
                        )
                    ) {
                        continue;
                    }
                    const cur = perController.get(attacker.controllerId) ?? {
                        count: 0,
                        reason: effect.oracleText,
                    };
                    cur.count += 1;
                    perController.set(attacker.controllerId, cur);
                }
            }
        }
    }
    return [...perController.entries()].map(([controllerId, v]) => ({
        controllerId,
        count: v.count,
        reason: v.reason,
    }));
}

/** A mana cost the attacking player must pay to legalize an attack against the
 *  taxing player (CR 508.1c/1g — Propaganda, Ghostly Prison, Windborn Muse,
 *  Elephant Grass). One charge per taxed attacker per active tax source; each
 *  charge is `costPerAttacker`, paid by auto-tapping the payer's mana sources at
 *  declare-attackers confirmation. */
export interface AttackManaCharge {
    controllerId: string;
    cost: ManaCost;
    reason: string;
}

/** Scans the confirmed declared attackers for the battlefield-scanned
 *  `attack-mana-tax` static effect (Propaganda / Ghostly Prison / Elephant
 *  Grass clause 3) and returns the per-attacker mana charges. Unlike
 *  `collectAttackSacrificeTax` — a global "green/black creatures can't attack"
 *  tax that fires regardless of the defending player — this kind is DIRECTED at
 *  the source's controller ("creatures can't attack YOU"), so only sources
 *  controlled by the player being ATTACKED (the non-active player in 2-player
 *  combat) impose the tax. Each taxed attacker yields one `costPerAttacker`
 *  charge; the tax is imposed independently by EACH active tax source (two
 *  Propagandas each charge their own {2} per attacker — each is a separate CR
 *  508.1c restriction). Read-only — the mana payment itself is executed by the
 *  caller at declare-attackers confirmation (`confirmAttackers`), the same
 *  auto-tap path as `collectBlockBypassCharges` (Hipparion `bypassCost`). */
export function collectAttackManaTax(state: GameState): AttackManaCharge[] {
    const combat = state.combat;
    if (!combat) return [];
    const activePlayer = state.players.find(
        (p) => p.id === state.activePlayerId
    );
    if (!activePlayer) return [];

    const declared = combat.attackerIds
        .map((id) => activePlayer.battlefield.find((c) => c.id === id))
        .filter((c): c is CardInstanceState => c !== undefined);
    if (declared.length === 0) return [];

    const charges: AttackManaCharge[] = [];
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const sourceList = player.battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            // "Creatures can't attack YOU": only a source controlled by the
            // player BEING attacked (the defending, non-active player in
            // 2-player combat) taxes the attack. A source the attacking player
            // controls taxes nobody.
            if (source.controllerId === state.activePlayerId) continue;
            const def = liveStaticDefinition(source);
            if (!def?.staticEffects) continue;
            const effectList = def.staticEffects;
            for (let k = 0; k < effectList.length; k++) {
                const effect = effectList[k];
                if (effect.kind !== "attack-mana-tax") continue;
                // issue #1066 — `costPerAttacker` may be a fixed `ManaCost` OR
                // a function evaluated ONCE per source at combat time
                // (Collective Restraint's Domain-scaled `{X}`). Computed
                // outside the attacker loop: the charge is identical for
                // every taxed attacker this source imposes on, so the source
                // controller's board is read once, not per attacker.
                const cost =
                    typeof effect.costPerAttacker === "function"
                        ? effect.costPerAttacker(
                              source as unknown as PermanentView,
                              state as never,
                              ATTACK_RESTRICTION_CTX
                          )
                        : effect.costPerAttacker;
                for (let m = 0; m < declared.length; m++) {
                    const attacker = declared[m];
                    // "Attacking YOU" taxes only creatures attacking the player
                    // (CR 508.1h cost to attack, CR 506.2 who may be attacked);
                    // a `combat.attackTargets` entry names the planeswalker or
                    // battle being attacked instead.
                    if (combat.attackTargets?.[attacker.id] !== undefined) {
                        continue;
                    }
                    if (
                        !effect.taxes(
                            attacker as unknown as PermanentView,
                            source as unknown as PermanentView,
                            state as never,
                            ATTACK_RESTRICTION_CTX
                        )
                    ) {
                        continue;
                    }
                    charges.push({
                        controllerId: attacker.controllerId,
                        cost,
                        reason: effect.oracleText,
                    });
                }
            }
        }
    }
    return charges;
}

/** CR 508.1d / 506.2 (issue #3247) — whether a granted requirement binds
 *  `card` now. An unpinned one always does; one pinned to a player ("attacks
 *  THAT PLAYER this combat if able") only while that player is still in the
 *  game and is not the creature's controller — a requirement to attack a
 *  player who cannot be attacked cannot be obeyed, so it imposes nothing. */
function grantBinds(
    grant: GrantedAttackRequirement,
    card: CardInstanceState,
    state: GameState
): boolean {
    if (grant.defenderId === undefined) return true;
    return (
        grant.defenderId !== card.controllerId &&
        state.players.some((p) => p.id === grant.defenderId)
    );
}

/** CR 508.1d (issue #3247) — the player a binding, defender-pinned attack
 *  requirement names for `card`, or `undefined`. Such a requirement is obeyed
 *  only by attacking THAT PLAYER: attacking a planeswalker they control obeys
 *  a plain requirement but not this one, so a declaration that sends the
 *  creature at a planeswalker obeys fewer requirements than attacking the
 *  player does, and is illegal. The one reader every declaration site consults
 *  — selection and retarget (`game.ts`), the batch filter, the Bot's realised
 *  attack targets (`declaredAttackTargets`, `gre/applyMove.ts`) and the
 *  confirm-time backstop (`validateDeclaredAttackers`). */
export function pinnedAttackDefenderOf(
    card: CardInstanceState,
    state: GameState
): string | undefined {
    return card.grantedAttackRequirements?.find(
        (grant) =>
            grant.defenderId !== undefined && grantBinds(grant, card, state)
    )?.defenderId;
}

/** True if `card` is affected by an "attacks each combat if able"
 *  requirement (CR 508.1d), from any of its sources:
 *  - forced to attack this turn by an external effect (Nettling Imp —
 *    `mustAttackThisTurn`) or a mass effect naming its controller;
 *  - GRANTED by a resolving ability (`grantedAttackRequirements`, the
 *    `grantAbility` Op's `attackRequirement` payload — CR 613.1f layer 6,
 *    issue #1972), indefinite or until its duration expires;
 *  - PRINTED as an `attack-requirement` static effect on its definition. A
 *    `condition` on it (CR 611.3a "as long as ...") is evaluated fresh against
 *    `state` here — the recomputed kind, no refresh sweep needed.
 *
 *  This is the ONLY reader of attack requirements. Declaration legality
 *  (`mustAttack` / `getRequiredAttackerIds` → `game.ts`, `phases.ts`), the
 *  Bot's enumeration (`moves.ts`) and the client affordance (the projected
 *  `mustAttack` flag, via `isRequiredAttacker`) all go through it, so a new
 *  source widens THIS function rather than adding a second reader — the
 *  defender-pinned grant (issue #3247) binds here through `grantBinds`, and
 *  WHOM it must attack is `pinnedAttackDefenderOf`'s answer. (The Bot's enumeration passes
 *  no `massAttackPlayerId`, so it sees the per-creature sources but not the
 *  mass one; `confirmAttackers` folds that in regardless.) */
function hasAttackRequirement(
    card: CardInstanceState,
    state: GameState,
    massAttackPlayerId?: string
): boolean {
    if (card.mustAttackThisTurn) return true;
    if (
        card.grantedAttackRequirements?.some((grant) =>
            grantBinds(grant, card, state)
        )
    )
        return true;
    if (
        massAttackPlayerId &&
        card.controllerId === massAttackPlayerId &&
        card.types.includes("Creature")
    )
        return true;
    const def = liveStaticDefinition(card);
    if (!def?.staticEffects) return false;
    return def.staticEffects.some(
        (e) =>
            e.kind === "attack-requirement" &&
            (e.condition === undefined ||
                e.condition(card, state, STATIC_EFFECT_CTX))
    );
}

/**
 * True if `card` is subject to an "attacks each combat if able" requirement
 * (CR 508.1d) and is currently eligible to attack. Creatures with the
 * requirement but no legal attack (tapped, sick, defender, etc.) are not
 * required — CR 508.1d only forces requirements that can be obeyed. Nor is
 * one whose attack would be taxed (`attackIsTaxed`).
 *
 * `state` is REQUIRED (issue #1948 review, BLOCKER 1) — this function used to
 * take it optionally and every real call site simply never supplied it, so
 * `validateAttackerEligibility`'s aura-attached `attack-restriction` scan
 * (Hobble: "enchanted creature can't attack") silently never ran on the
 * must-attack path: a Hobbled Juggernaut ("attacks each combat if able")
 * would be pushed into `combat.attackerIds` by `confirmAttackers` /
 * auto-pass-confirm with NO downstream re-validation, violating CR 508.1a. An
 * optional param on a legality predicate is exactly the fail-open shape —
 * the type system now forces every caller to supply real state. */
export function mustAttack(
    card: CardInstanceState,
    state: GameState,
    defenderBattlefield?: CardInstanceState[],
    massAttackPlayerId?: string
): boolean {
    if (!hasAttackRequirement(card, state, massAttackPlayerId)) return false;
    if (attackIsTaxed(card, state)) return false;
    return validateAttackerEligibility(card, defenderBattlefield, state)
        .eligible;
}

/** CR 508.1d — "If a creature can't attack unless a player pays a cost, that
 *  player is not required to pay that cost": a creature whose attack would be
 *  charged a cost to attack (CR 508.1h) is not a required attacker. Reads the
 *  same two battlefield-scanned taxes the declaration charges — a land
 *  sacrifice (`attack-sacrifice-tax`, any source) and a mana payment
 *  (`attack-mana-tax`, a source an opponent of the creature's controller
 *  controls). The player may still declare it and pay.
 *
 *  Deviation: the mana tax binds only an attack on its controller (CR 506.2),
 *  so with a planeswalker or battle to attack untaxed the CR still demands
 *  that attack; the fold picks no attack target, so the creature is simply
 *  not required (`docs/findings/10746-taxed-attacker-untaxed-walker.md`). */
function attackIsTaxed(card: CardInstanceState, state: GameState): boolean {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const sourceList = playerList[i].battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            const def = liveStaticDefinition(source);
            if (!def?.staticEffects) continue;
            const effectList = def.staticEffects;
            for (let k = 0; k < effectList.length; k++) {
                const effect = effectList[k];
                if (
                    effect.kind !== "attack-sacrifice-tax" &&
                    !(
                        effect.kind === "attack-mana-tax" &&
                        source.controllerId !== card.controllerId
                    )
                ) {
                    continue;
                }
                if (
                    effect.taxes(
                        card as unknown as PermanentView,
                        source as unknown as PermanentView,
                        state as never,
                        ATTACK_RESTRICTION_CTX
                    )
                ) {
                    return true;
                }
            }
        }
    }
    return false;
}

/** CR 508.1d — `mustAttack` for a permanent on the board, with the defending
 *  battlefield and the mass-attack player read off `state` exactly as the
 *  attacker-declaration confirm does. The one-call form for a site that has a
 *  permanent and the game and nothing else: the deselect guard in `game.ts`
 *  and the wire projection's `mustAttack` flag, so the client's "can't
 *  deselect" affordance and the mutation's refusal are the same answer. */
export function isRequiredAttacker(
    card: CardInstanceState,
    state: GameState
): boolean {
    const defender = state.players.find((p) => p.id !== card.controllerId);
    return mustAttack(
        card,
        state,
        defender?.battlefield,
        state.allCreaturesMustAttack
    );
}

/** Ids of creatures on `battlefield` that are required to attack this combat.
 *  `state` is REQUIRED — see `mustAttack`'s doc comment (issue #1948 review,
 *  BLOCKER 1). */
export function getRequiredAttackerIds(
    battlefield: CardInstanceState[],
    state: GameState,
    defenderBattlefield?: CardInstanceState[],
    massAttackPlayerId?: string
): string[] {
    return battlefield
        .filter((c) =>
            mustAttack(c, state, defenderBattlefield, massAttackPlayerId)
        )
        .map((c) => c.id);
}

/**
 * True if the defender has at least one creature that can legally block at
 * least one declared attacker. Used by the phase engine to auto-confirm an
 * empty block DECLARATION when every attacker is unblockable (e.g. all
 * attackers have evasion the defender can't beat) — never to skip the step's
 * priority round, which CR 117.3a owes every step (issue #3086).
 */
export function hasAnyLegalBlock(
    attackers: CardInstanceState[],
    defenderBattlefield: CardInstanceState[],
    state?: GameState
): boolean {
    const candidates = defenderBattlefield.filter(
        (c) => c.types.includes("Creature") && !c.isTapped
    );
    for (let i = 0; i < attackers.length; i++) {
        const attacker = attackers[i];
        for (let j = 0; j < candidates.length; j++) {
            const blocker = candidates[j];
            if (
                validateBlockerEligibility(
                    attacker,
                    blocker,
                    defenderBattlefield,
                    state
                ).eligible
            ) {
                return true;
            }
        }
    }
    return false;
}

/** Collects `block-requirement` static effects from a card's definition
 *  and from any auras attached to it (CR 509.1c). The scope "all-able"
 *  means every eligible creature must block this attacker (Lure). */
function collectBlockRequirements(
    card: CardInstanceState,
    state?: GameState
): StaticBlockRequirement[] {
    const requirements: StaticBlockRequirement[] = [];
    const collect = (source: CardInstanceState) => {
        const def = liveStaticDefinition(source);
        if (!def?.staticEffects) return;
        const effectList = def.staticEffects;
        for (let i = 0; i < effectList.length; i++) {
            const effect = effectList[i];
            if (effect.kind === "block-requirement") {
                requirements.push(effect);
            }
        }
    };
    collect(card);
    if (state) {
        const playerList = state.players;
        for (let i = 0; i < playerList.length; i++) {
            const player = playerList[i];
            const permList = player.battlefield;
            for (let j = 0; j < permList.length; j++) {
                const perm = permList[j];
                if (perm.attachedTo !== card.id) continue;
                collect(perm);
            }
        }
    }
    return requirements;
}

/** Maximum number of attackers a blocker can block. Reads from both the
 *  card definition (static, e.g. Two-Headed Giant) and the instance
 *  (temporary, e.g. Blaze of Glory), taking the max of both. */
export function getMaxBlockTargets(card: CardInstanceState): number {
    // CR 613.1f — a blocker that lost its abilities blocks only one.
    const defVal = liveStaticDefinition(card)?.canBlockAdditional ?? 0;
    const instanceVal = card.canBlockAdditional ?? 0;
    return 1 + Math.max(defVal, instanceVal);
}

/** The attackers this creature is individually required to block, of either
 *  duration (CR 509.1c "this turn", CR 702.39a "this combat"). */
function namedBlockRequirements(blocker: CardInstanceState): string[] {
    return (blocker.mustBlockAttackersThisTurn ?? []).concat(
        blocker.mustBlockAttackersThisCombat ?? []
    );
}

/** True when a requirement can make `blocker` block `attacker` (CR 509.1c): an
 *  untapped creature, a legal block, and nothing to pay, since a player is
 *  never required to pay a cost to block. */
function canBeRequiredToBlock(
    attacker: CardInstanceState,
    blocker: CardInstanceState,
    defenderBattlefield: CardInstanceState[],
    state?: GameState
): boolean {
    return (
        blocker.types.includes("Creature") &&
        !blocker.isTapped &&
        validateBlockerEligibility(
            attacker,
            blocker,
            defenderBattlefield,
            state
        ).eligible &&
        (state === undefined ||
            blockBypassChargesFor(attacker, blocker, state).length === 0)
    );
}

/** Computes mandatory blocker assignments for must-block requirements
 *  (CR 509.1c — Lure, Blaze of Glory mustBlockAll, the attacker-named
 *  requirements of `namedBlockRequirements`). Returns a map of
 *  blockerId → attackerIds[] that must be added to the current
 *  blockerAssignments. Only assigns blockers that are:
 *  - untapped creatures
 *  - not already at their max block limit
 *  - able to legally block the attacker (evasion, protection, etc.) at no cost
 *  An attacker whose minimum number of blockers is out of reach binds nobody. */
export function getRequiredBlockerAssignments(
    attackerBattlefield: CardInstanceState[],
    defenderBattlefield: CardInstanceState[],
    attackerIds: string[],
    currentAssignments: Record<string, string[]>,
    state?: GameState
): Record<string, string[]> {
    const result: Record<string, string[]> = {};

    const candidates = defenderBattlefield.filter(
        (c) => c.types.includes("Creature") && !c.isTapped
    );

    // CR 509.1c — an attacker nobody can block in sufficient number (menace
    // against a lone creature, or under a declared-blocker cap of one) binds
    // no one: obeying the requirement would disobey the restriction.
    const cap = (state && getBlockerCapEffect(state)?.max) ?? Infinity;
    const attackers = attackerIds
        .map((id) => attackerBattlefield.find((c) => c.id === id))
        .filter((c): c is CardInstanceState => c !== undefined)
        .filter((attacker) => {
            const min = getMinimumBlockers(attacker);
            if (min <= 1) return true;
            if (min > cap) return false;
            const able = candidates.filter((blocker) =>
                canBeRequiredToBlock(
                    attacker,
                    blocker,
                    defenderBattlefield,
                    state
                )
            );
            return able.length >= min;
        });

    // Phase 1: Collect attackers that have block requirements (Lure)
    const attackersWithRequirement: CardInstanceState[] = [];
    for (let i = 0; i < attackers.length; i++) {
        const attacker = attackers[i];
        const reqs = collectBlockRequirements(attacker, state);
        if (reqs.some((r) => r.scope === "all-able")) {
            attackersWithRequirement.push(attacker);
        }
    }

    // Phase 2: For each candidate blocker, determine what it must block
    for (let i = 0; i < candidates.length; i++) {
        const blocker = candidates[i];
        const currentBlocks = (currentAssignments[blocker.id] ?? []).concat(
            result[blocker.id] ?? []
        );
        const maxTargets = getMaxBlockTargets(blocker);

        // CR 509.1c — "blocks <attacker> this turn if able" (Rampant Elephant).
        // Only an id naming a CURRENT attacker binds (`attackers` is built from
        // `attackerIds`; an id whose object changed zones is dropped by
        // `resetBattlefieldTransientState`, CR 400.7), and only
        // when the block is legal — evasion, protection or a "can't block"
        // flag excuse it through `validateBlockerEligibility`.
        const attackerIdList = namedBlockRequirements(blocker);
        for (let j = 0; j < attackerIdList.length; j++) {
            const attackerId = attackerIdList[j];
            if (currentBlocks.length >= maxTargets) break;
            if (currentBlocks.includes(attackerId)) continue;
            const attacker = attackers.find((a) => a.id === attackerId);
            if (!attacker) continue;
            if (
                canBeRequiredToBlock(
                    attacker,
                    blocker,
                    defenderBattlefield,
                    state
                )
            ) {
                if (!result[blocker.id]) result[blocker.id] = [];
                result[blocker.id].push(attacker.id);
                currentBlocks.push(attacker.id);
            }
        }

        // Check block requirements from attackers (Lure)
        for (let j = 0; j < attackersWithRequirement.length; j++) {
            const attacker = attackersWithRequirement[j];
            if (currentBlocks.length >= maxTargets) break;
            if (currentBlocks.includes(attacker.id)) continue;
            if (
                canBeRequiredToBlock(
                    attacker,
                    blocker,
                    defenderBattlefield,
                    state
                )
            ) {
                if (!result[blocker.id]) result[blocker.id] = [];
                result[blocker.id].push(attacker.id);
                currentBlocks.push(attacker.id);
            }
        }

        // Check mustBlockAllThisTurn (Blaze of Glory). Runs AFTER the
        // specific requirements: blocking any attacker obeys it, so a creature
        // with a single block left takes the attacker that also obeys the
        // named / Lure requirement (CR 509.1c — maximum requirements).
        if (blocker.mustBlockAllThisTurn) {
            for (let j = 0; j < attackers.length; j++) {
                const attacker = attackers[j];
                if (currentBlocks.length >= maxTargets) break;
                if (currentBlocks.includes(attacker.id)) continue;
                if (
                    canBeRequiredToBlock(
                        attacker,
                        blocker,
                        defenderBattlefield,
                        state
                    )
                ) {
                    if (!result[blocker.id]) result[blocker.id] = [];
                    result[blocker.id].push(attacker.id);
                    currentBlocks.push(attacker.id);
                }
            }
        }
    }

    return result;
}

/** Who declares this combat's blocks (CR 509.1). Normally the defending
 *  player; under Melee (`blocksDeclaredByAttacker`, #669) the ATTACKING (active) player
 *  drives the block declaration instead. The blocking creatures are always the
 *  defender's — only the chooser changes. */
export function getBlockDeclarerId(state: GameState): string {
    return state.blocksDeclaredByAttacker
        ? state.activePlayerId
        : getOpponentId(state, state.activePlayerId);
}
