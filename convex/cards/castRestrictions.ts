// Shared, frontend-safe evaluation of battlefield-scanned, player-scoped
// casting restrictions (CR 601.3a / 601.2) — Brand of Ill Omen (#669).
//
// Lives under `convex/cards/` (NOT `convex/gre/`) so the React client can call
// it directly to gray out a hand card the player can't legally cast, while the
// GRE (`getLegalActions`) and the cast mutation (`playCard` / cast path) call it
// server-side. A `cast-restriction` static declared by ANY permanent can forbid
// a player from casting a class of spell — the player-scoped analogue of how
// `global-attack-restriction` (Moat) scans all permanents to forbid attacks.
//
// Mirrors `attackRestrictions.ts`: the same shared, state-free
// `StaticEffectContext` and the same "scan every battlefield, return the first
// matching source's oracle text" shape. Read-time only: a `cast-restriction`
// never mutates a permanent (`beginApplyingStaticEffects` ignores the kind), so
// it carries no per-instance flag and auto-reverts when the source leaves play.

import { liveDefinitionOf } from "./liveStatics";
import { getInstanceManaCost, tryGetDefinition } from ".";
import { countDevotion } from "./devotion";
import { playerHasRestriction } from "../gre/playerRestrictions";
import type { PlayerRestriction } from "../gre/state/declarations";
import { stackManaValue } from "../gre/constants";
import { splitSecondSpellOnStack } from "./abilities/splitSecond";
import type { SplitSecondStackView } from "./abilities/splitSecond";
import { objectHasChosenName } from "./cardNames";
import { getEffectiveColors } from "./effectiveColors";
import { matchesPermanentFilter, matchesSpellFilter } from "./filters";
import type { MatchablePermanent } from "./filters";
import { copyExceptSupertypes, liveSupertypesOf } from "./snowReads";
import type { SupertypeView } from "./snowReads";
import type {
    CardType,
    CastCondition,
    CastCountCapRelation,
    Color,
    PermanentView,
    StaticCastCountCap,
    StaticCastManaValueLock,
    StaticEffectContext,
} from "./types";

/** Pure, state-free `StaticEffectContext` shared by the engine and the client
 *  for cast-restriction predicates. Mirrors `ATTACK_RESTRICTION_CTX` in
 *  `attackRestrictions.ts` — only the helpers a cast-restriction predicate
 *  needs (`isCreature`, `getPrintedTypes`, `getColors`, `getName`) carry real
 *  logic; the rest delegate to the same registry lookups. */
export const CAST_RESTRICTION_CTX: StaticEffectContext = {
    // CR 613.1d layer 5 — the single colour authority
    // (`./effectiveColors.ts`), `grantedColors` included (this copy dropped
    // them: a "you can't cast black spells" restriction must see a colour a
    // layer-5 grant added).
    getColors: getEffectiveColors,
    isCreature(card: PermanentView): boolean {
        return card.types.includes("Creature");
    },
    hasSubtype(card: PermanentView, subtype: string): boolean {
        return card.subtypes.includes(subtype);
    },
    hasSupertype(card: PermanentView, supertype: string): boolean {
        // CR 707.9b — a copy effect's "except he's legendary" clause.
        if (copyExceptSupertypes(card as SupertypeView).includes(supertype)) {
            return true;
        }
        const embedded = (card.card as { supertypes?: string[] }).supertypes;
        if (embedded) return embedded.includes(supertype);
        const cardId = (card.card as { id?: string }).id;
        const def = cardId ? tryGetDefinition(cardId) : undefined;
        return def?.supertypes?.includes(supertype as never) ?? false;
    },
    getManaValue(card: PermanentView): number {
        // Single authority (`cards/registry.ts`): instance `manaCostOverride`
        // (CR 707.2 "except it has no mana cost" — an Eternalize token) →
        // embedded fixture cost → registry definition.
        const cost = getInstanceManaCost(card);
        if (!cost) return 0;
        let total = 0;
        const entries2 = Object.entries(cost);
        for (let i = 0; i < entries2.length; i++) {
            const [k, v] = entries2[i];
            if (k === "xFactor") continue;
            if (typeof v === "number") total += v;
        }
        return total;
    },
    getPrintedTypes(card: PermanentView): CardType[] {
        const cardId = (card.card as { id?: string }).id;
        const def = cardId ? tryGetDefinition(cardId) : undefined;
        return (def?.types ?? []) as CardType[];
    },
    getName(card: PermanentView): string {
        const embedded = (card.card as { name?: string }).name;
        if (embedded) return embedded;
        const cardId = (card.card as { id?: string }).id;
        const def = cardId ? tryGetDefinition(cardId) : undefined;
        return def?.name ?? "";
    },
    // CR 709.4a / 716.5 — every name the object HAS, not the one string a
    // definition happens to print. Shared with the other two contexts
    // (`attackRestrictions.ts`, `gre/layers.ts`), so a name-keyed restriction
    // and a name-keyed static cannot disagree about what an object is called.
    hasChosenName(card: PermanentView, name: string): boolean {
        return objectHasChosenName(card, name, tryGetDefinition);
    },
    getCounterCount(card: PermanentView, type: string): number {
        return card.counters?.[type] ?? 0;
    },
    // CR 700.5 — the one devotion counter (`./devotion.ts`).
    getDevotion: countDevotion,
};

/** One player as the cast gate reads it: the battlefield the static scan walks,
 *  and the CR 601.2i spell tally a `cast-count-cap` compares against. `id` is
 *  required — both real constructors (the server's `GameState`, the client's
 *  projected players, which spread every non-zone `PlayerState` field) carry
 *  it. The two tallies are optional only because `PlayerState` stores them
 *  that way: absent IS zero there (`advanceTurn` resets them to undefined), so
 *  reading absent as 0 is the engine's own convention, not a fallback. */
export interface CastRestrictionPlayerView {
    id: string;
    battlefield: ReadonlyArray<PermanentView>;
    spellsCastThisTurn?: number;
    spellTypesCastThisTurn?: Readonly<Partial<Record<CardType, number>>>;
    /** Read by the "only from your hand" lock. Absent counts as not holding
     *  the spell, so the lock fails CLOSED. */
    hand?: ReadonlyArray<{ id?: string } | null>;
}

/** Minimal board view the scan needs — each player's battlefield as
 *  `PermanentView`-compatible instances. Both `GameState` (server) and the
 *  client's `Player[]` satisfy this structurally. */
export interface CastRestrictionStateView extends SplitSecondStackView {
    players: ReadonlyArray<CastRestrictionPlayerView>;
    /** CR 601.3a / 514.2 — players under a turn-scoped "can't cast spells this
     *  turn" lock (Xantid Swarm, issue #1057; Abeyance narrows it via
     *  `cardTypes`, issue #1124). A per-player turn flag set by an effect and
     *  cleared at CLEANUP — distinct from the battlefield-scanned,
     *  permanent-sourced `cast-restriction` statics below. Survives the wire
     *  projection (`projectPublicState` spreads it), so the client's cast gate
     *  reads it too. An omitted/empty `cardTypes` forbids every spell. */
    cannotCastSpellsThisTurn?: ReadonlyArray<{
        playerId: string;
        cardTypes?: readonly CardType[];
        excludeCardTypes?: readonly CardType[];
    }>;
    /** CR 702.50b — game-long player locks. The epic one forbids every spell;
     *  it survives the projection like the turn lock above. */
    playerRestrictions?: ReadonlyArray<PlayerRestriction>;
    /** CR 601.3b (Teferi, Time Raveler +1) — per-player "cast spells of these
     *  types as though they had flash" grants. Read by `hasCastTimingFlashGrant`
     *  to widen a sorcery-speed card's timing window. Survives the wire
     *  projection (`projectPublicState` spreads it), so the client's cast gate
     *  reads it too. An omitted/empty `cardTypes` grants flash for every spell. */
    castTimingFlashGrants?: ReadonlyArray<{
        playerId: string;
        cardTypes?: readonly CardType[];
    }>;
    /** CR 601.2i — the colours of the spell most recently cast this turn,
     *  read by a `cast-shared-color-lock`. Absent: no spell yet this turn.
     *  Survives the wire projection (`projectPublicState` spreads it). */
    lastSpellCastThisTurn?: { readonly colors: readonly Color[] };
}

/** Scans EVERY permanent on the battlefield for `cast-timing-lock` static
 *  effects (CR 601.3a — Teferi, Time Raveler's static: "Each opponent can cast
 *  spells only any time they could cast a sorcery") and returns `true` when one
 *  restricts `casterId` to sorcery-speed casting. The TIMING analogue of
 *  `castProhibitionReason` (which forbids a CLASS of spell). Used by the GRE
 *  (`getLegalActions`), the cast mutation, and the client so all three agree.
 *  The lock narrows WHEN a spell can be cast; the caller (`getLegalActions`)
 *  combines it with the phase/stack/priority timing check it already has. */
export function isCastTimingSorcerySpeedLocked(
    casterId: string,
    state: CastRestrictionStateView
): boolean {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const sourceList = player.battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            const def = liveDefinitionOf(source);
            if (!def?.staticEffects) continue;
            const effectList = def.staticEffects;
            for (let k = 0; k < effectList.length; k++) {
                const effect = effectList[k];
                if (effect.kind !== "cast-timing-lock") continue;
                if (
                    effect.locks(
                        casterId,
                        source,
                        state as never,
                        CAST_RESTRICTION_CTX
                    )
                ) {
                    return true;
                }
            }
        }
    }
    return false;
}

/** CR 601.3b — `true` when `casterId` holds a `castTimingFlashGrant` (Teferi's
 *  +1) covering `spell`: an entry for that player whose `cardTypes` intersect
 *  the spell's printed types (or an entry with no `cardTypes`, covering every
 *  spell). Lets the caller treat an otherwise sorcery-speed spell as if it had
 *  flash. */
export function hasCastTimingFlashGrant(
    casterId: string,
    spell: PermanentView,
    state: CastRestrictionStateView
): boolean {
    const grants = state.castTimingFlashGrants;
    if (!grants) return false;
    const printedTypes = CAST_RESTRICTION_CTX.getPrintedTypes(spell);
    for (let i = 0; i < grants.length; i++) {
        const g = grants[i];
        if (g.playerId !== casterId) continue;
        if (!g.cardTypes || g.cardTypes.some((t) => printedTypes.includes(t))) {
            return true;
        }
    }
    return false;
}

/** CR 601.3 / 601.3c — `true` when the SPELL'S OWN definition carries a
 *  cast-timing permission for whoever is casting it, as opposed to the
 *  player-scoped {@link hasCastTimingFlashGrant} above (Teferi's +1, an effect
 *  handed to a PLAYER). Two declarations reach this one seam:
 *
 *   1. `CardDefinition.flashSurcharge` — the CONDITIONAL rider, "You may cast
 *      this spell as though it had flash if you pay {2} more to cast it." (the
 *      Invasion cycle, issue #2146). CR 601.3c says the player may BEGIN the
 *      cast as though it had flash, i.e. announcement is legal before the
 *      payment is known.
 *   2. `CardDefinition.castAsThoughFlash` — the UNCONDITIONAL one, "You may
 *      cast this spell as though it had flash." (Necromancy, issue #2392).
 *      CR 601.3: "A player can begin to cast a spell only if a rule or effect
 *      allows that player to cast it"; the permission is that effect, and
 *      CR 702.8a fixes what "as though it had flash" buys — "You may play this
 *      card any time you could cast an instant."
 *
 *  Both are card-level self-grants, so both belong to the SAME tier: the
 *  timing authority (`castTimingBaseLegal`, `convex/gre/rules.ts`) keeps
 *  exactly three (intrinsic keyword → player grant → card self-permission),
 *  never a fourth parallel leg per declaration shape.
 *
 *  Deliberately says nothing about the COST: it answers "may this cast be
 *  announced", never "is anything owed". Whether a surcharge is actually
 *  payable is `flashSurchargeRequired` (`convex/gre/rules.ts`), decided once
 *  at announcement — and it keys on the DECLARED surcharge, so clause 2 owes
 *  nothing. */
export function hasCardSelfFlashPermission(spell: PermanentView): boolean {
    const cardId = (spell.card as { id?: string }).id;
    if (!cardId) return false;
    const def = tryGetDefinition(cardId);
    if (!def) return false;
    return def.flashSurcharge !== undefined || def.castAsThoughFlash === true;
}

/** Adapts a `PermanentView` — the board shape `GameState`, the client's
 *  `Player[]` and the wire-projected state all satisfy — to the
 *  `MatchablePermanent` `matchesPermanentFilter` reads.
 *
 *  Live-first, printed-fallback: `supertypes` come from `liveSupertypesOf`
 *  (CR 205.4a — honouring Melting / Arcum's Weathervane supertype mutations,
 *  not just the printed line), `staticAbilities` from the instance where an
 *  aura/layer-6 grant wrote them and from the definition otherwise, colours
 *  from the single layer-5 authority `CAST_RESTRICTION_CTX.getColors`.
 *
 *  `enteredThisTurn` / `controlledSinceTurnStart` are deliberately NOT
 *  populated: both need data outside this board view (`GameState.turn`, the
 *  `controlChangedThisTurn` ledger).
 *
 *  DO NOT use either field in a `CastCondition.filter` until they are.
 *  `matchesPermanentFilter` (`./filters.ts`) compares
 *  `filter.X !== (card.X === true)`, so an ABSENT datum reads `false` and the
 *  direction depends on what the filter asserts: `X: true` matches nothing
 *  (fail CLOSED — the spell stays uncastable, harmless), but `X: false`
 *  matches EVERY permanent (fail OPEN — the condition is satisfied by
 *  anything and the spell becomes freely castable). No live card hits this
 *  today; the note is here so the next author doesn't write the fail-open
 *  half. Populating the two fields here — which needs `CastRestrictionStateView`
 *  widened with `turn` and the control ledger — is the real fix. */
function toMatchablePermanent(perm: PermanentView): MatchablePermanent {
    const granted = (perm as { staticAbilities?: readonly string[] })
        .staticAbilities;
    const cardId = (perm.card as { id?: string }).id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    return {
        id: perm.id,
        name: CAST_RESTRICTION_CTX.getName(perm),
        types: perm.types,
        subtypes: perm.subtypes,
        supertypes: liveSupertypesOf(perm as unknown as SupertypeView),
        staticAbilities: granted ?? def?.staticAbilities ?? [],
        controllerId: perm.controllerId,
        isToken: perm.isToken,
        colors: CAST_RESTRICTION_CTX.getColors(perm),
        power: perm.power,
        toughness: perm.toughness,
        isAttacking: perm.isAttacking,
        isBlocking: perm.isBlocking,
        isTapped: perm.isTapped,
    };
}

/** Whether a single `CastCondition` currently holds for `casterId`.
 *
 *  The `switch` on `kind` is the EXPLICIT, fail-CLOSED discriminator (see
 *  `CastCondition`): a `kind` this evaluator does not recognise returns
 *  `false`, so the spell is uncastable and the omission is loud, rather than
 *  returning `true` and silently dropping the card's Oracle clause. */
function castConditionMet(
    condition: CastCondition,
    casterId: string,
    state: CastRestrictionStateView
): boolean {
    switch (condition.kind) {
        // CR 109.4 / 205.4a — "…only if you control <filter>". Control, not
        // ownership: scan EVERY battlefield and keep the permanents whose
        // live `controllerId` is the caster's, so a permanent stolen by
        // Control Magic counts for its new controller (`applyControlChange`
        // flips `controllerId` and moves the instance together).
        case "control": {
            const need = Math.max(1, condition.minCount ?? 1);
            let found = 0;
            const playerList = state.players;
            for (let i = 0; i < playerList.length; i++) {
                const player = playerList[i];
                const permList = player.battlefield;
                for (let j = 0; j < permList.length; j++) {
                    const perm = permList[j];
                    if (perm.controllerId !== casterId) continue;
                    // No `supertypesOf` fallback is injected:
                    // `toMatchablePermanent` ALWAYS sets `supertypes` (live,
                    // snow-aware), and `matchesPermanentFilter` reads
                    // `card.supertypes ?? ctx?.supertypesOf?.(card)` — so the
                    // callback could never fire, and a `MatchablePermanent`
                    // carries no `card`/`grantedSupertypes` for
                    // `liveSupertypesOf` to read anyway.
                    if (
                        !matchesPermanentFilter(
                            toMatchablePermanent(perm),
                            condition.filter,
                            { selfControllerId: casterId }
                        )
                    ) {
                        continue;
                    }
                    found += 1;
                    if (found >= need) return true;
                }
            }
            return false;
        }
        default:
            // Fail CLOSED (CR 601.3a): an unrecognised discriminator means
            // this build cannot evaluate the card's cast clause, so it must
            // not let the spell through.
            return false;
    }
}

/** CR 601.3a — the card's OWN cast condition ("Cast this spell only if you
 *  control a snow land", Blizzard). Returns the condition's player-facing
 *  `reason` when it is currently UNMET, else `undefined`.
 *
 *  Read from the `CardDefinition` of the would-be-cast `spell`, so it survives
 *  the wire projection (which strips `card.card` to `{ id }`) — the definition
 *  is re-resolved through `tryGetDefinition` exactly as every other read in
 *  this module does. Called by `castProhibitionReason` — the single shared
 *  gate; see its docstring for the two chokepoints that reach it. */
export function castConditionUnmetReason(
    casterId: string,
    spell: PermanentView,
    state: CastRestrictionStateView
): string | undefined {
    const cardId = (spell.card as { id?: string }).id;
    if (!cardId) return undefined;
    const condition = tryGetDefinition(cardId)?.castCondition;
    if (!condition) return undefined;
    return castConditionMet(condition, casterId, state)
        ? undefined
        : condition.reason;
}

/** The single shared cast gate (CR 601.3a). Returns a player-facing reason when
 *  `casterId` may not cast `spell` right now, else `undefined` — folding the
 *  card's OWN `castCondition`, the per-player turn lock, and a battlefield scan
 *  for `cast-restriction` statics into one answer.
 *
 *  `chosenX` is the X announced for the spell (CR 601.2b), given by the callers
 *  that know it; absent, an `{X}` counts as 0 (CR 202.3e), the most permissive
 *  announcement (CR 601.3a). Only a mana-value lock reads it.
 *
 *  It is the single EVALUATOR, but it is NOT reached through a single call
 *  site. Two chokepoints call it, and a cast-legality change must keep both
 *  wired:
 *
 *   1. `getLegalActions` (`convex/gre/rules.ts`) — the ANNOUNCE path, shared by
 *      the GRE, the cast mutation (via `assertLegalAction`), the wire
 *      `legalActions` the client's Cast affordance reads, and the Bot's
 *      `enumerateCastMoves`.
 *   2. `castChosenSpell` / `castFaceDown` (`convex/gre/state.ts`) — the
 *      RESOLUTION-TIME cast primitives. Casting during a resolution
 *      (`castDuringResolution`, CR 608.2g), Word of Command's controlled cast
 *      and Illusionary Mask's face-down cast never produce a legal ACTION at
 *      all, so they never pass through `getLegalActions`; before issue #2102's
 *      review they bypassed this gate entirely.
 *
 *  The client never calls this itself: it consumes the result indirectly, via
 *  the server-computed `legalActions` carried on the wire. Every caller listed
 *  above CALLS this function — none re-implements a restriction — so there is
 *  still exactly one place a rule is evaluated. */
export function castProhibitionReason(
    casterId: string,
    spell: PermanentView,
    state: CastRestrictionStateView,
    chosenX?: number
): string | undefined {
    // CR 601.3a (issue #2102) — the card's OWN "Cast this spell only if
    // <board predicate>" clause (Blizzard). Checked FIRST and inside this
    // shared gate on purpose: one declaration on the card then covers server,
    // client and bot through both chokepoints above, with no second
    // implementation to drift.
    const conditionUnmet = castConditionUnmetReason(casterId, spell, state);
    if (conditionUnmet !== undefined) return conditionUnmet;
    // CR 702.61a — no other spell while a spell with split second is on the
    // stack. Here rather than at a priority gate because a cast during
    // resolution (CR 608.2g) is refused too: the prohibition names the cast,
    // not the window.
    if (splitSecondSpellOnStack(state)) {
        return "Players can't cast spells while a spell with split second is on the stack.";
    }
    // CR 601.3a (issue #1057) — a turn-scoped per-player cast lock (Xantid
    // Swarm: "defending player can't cast spells this turn"; Abeyance, issue
    // #1124, narrows it to instant/sorcery via `cardTypes`). Unlike the
    // permanent-sourced statics scanned below, this is a PlayerState-turn flag
    // set by an effect and cleared at CLEANUP (CR 514.2), so it is checked
    // directly rather than via a battlefield scan. Lands are unaffected —
    // rules.ts only calls this on the spell-cast path, never on land plays.
    // Several narrow locks can stand on one player (instant/sorcery AND
    // noncreature), so every entry is read, not the first.
    const locks = state.cannotCastSpellsThisTurn?.filter(
        (e) => e.playerId === casterId
    );
    if (locks?.length) {
        const printedTypes = CAST_RESTRICTION_CTX.getPrintedTypes(spell);
        const covered = locks.some(
            (lock) =>
                (!lock.cardTypes ||
                    lock.cardTypes.some((t) => printedTypes.includes(t))) &&
                !lock.excludeCardTypes?.some((t) => printedTypes.includes(t))
        );
        if (covered) {
            return "That player can't cast spells this turn.";
        }
    }
    // CR 702.50b — "can't cast spells once a spell with epic they control
    // resolves". Lands are unaffected, for the same reason as just above.
    if (playerHasRestriction(state, casterId, "cantCastSpells")) {
        return "That player can't cast spells for the rest of the game.";
    }
    // CR 601.3 — "can't cast spells from anywhere other than their hands"
    // (Avatar's Wrath). Their OWN hand: a card held by another player is
    // somewhere else.
    if (
        playerHasRestriction(state, casterId, "cantCastOutsideHand") &&
        !state.players
            .find((p) => p.id === casterId)
            ?.hand?.some((c) => c?.id === spell.id)
    ) {
        return "That player can't cast spells from anywhere other than their hand.";
    }
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const sourceList = player.battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            const def = liveDefinitionOf(source);
            if (!def?.staticEffects) continue;
            const effectList = def.staticEffects;
            for (let k = 0; k < effectList.length; k++) {
                const effect = effectList[k];
                if (effect.kind === "cast-count-cap") {
                    if (
                        castCountCapReached(
                            effect,
                            casterId,
                            spell,
                            source,
                            state
                        )
                    ) {
                        return effect.oracleText;
                    }
                    continue;
                }
                if (effect.kind === "cast-mana-value-lock") {
                    if (
                        castManaValueLocked(
                            effect,
                            casterId,
                            spell,
                            source,
                            state,
                            chosenX
                        )
                    ) {
                        return effect.oracleText;
                    }
                    continue;
                }
                if (effect.kind === "cast-shared-color-lock") {
                    if (castSharesColorWithLastSpell(spell, state)) {
                        return effect.oracleText;
                    }
                    continue;
                }
                if (effect.kind !== "cast-restriction") continue;
                if (
                    effect.forbids(
                        casterId,
                        spell,
                        source,
                        state as never,
                        CAST_RESTRICTION_CTX
                    )
                ) {
                    return effect.oracleText;
                }
            }
        }
    }
    return undefined;
}

/** CR 109.5 — whether a player-scoped static on `source` names `playerId`,
 *  relative to the source's controller. */
export function relationNamesPlayer(
    relation: CastCountCapRelation,
    playerId: string,
    source: Pick<PermanentView, "controllerId">
): boolean {
    if (relation === "you") return playerId === source.controllerId;
    if (relation === "opponent") return playerId !== source.controllerId;
    return true;
}

/** The lands `playerId` controls right now, by live type and live controller,
 *  whichever battlefield array holds them. */
function countLandsControlledBy(
    playerId: string,
    state: CastRestrictionStateView
): number {
    return state.players.reduce(
        (sum, player) =>
            sum +
            player.battlefield.filter(
                (perm) =>
                    perm.controllerId === playerId &&
                    perm.types.includes("Land")
            ).length,
        0
    );
}

/** CR 601.3 + CR 105.2 — whether `spell` shares a colour with the spell most
 *  recently cast this turn, as a `cast-shared-color-lock` asks. No spell yet
 *  this turn shares nothing; a colourless object has no colour to share
 *  (CR 105.2c). */
export function castSharesColorWithLastSpell(
    spell: PermanentView,
    state: CastRestrictionStateView
): boolean {
    const last = state.lastSpellCastThisTurn?.colors;
    if (last === undefined || last.length === 0) return false;
    return CAST_RESTRICTION_CTX.getColors(spell).some((c) => last.includes(c));
}

/** CR 601.3 — whether `lock` (a `cast-mana-value-lock` static on `source`)
 *  forbids `casterId` from casting `spell` with `chosenX` announced: the caster
 *  is one the lock names, the spell is of the locked class, and its mana value
 *  on the stack (CR 202.3e) is one the bound forbids. */
export function castManaValueLocked(
    lock: StaticCastManaValueLock,
    casterId: string,
    spell: PermanentView,
    source: PermanentView,
    state: CastRestrictionStateView,
    chosenX?: number
): boolean {
    if (!relationNamesPlayer(lock.players.relation, casterId, source)) {
        return false;
    }
    if (
        lock.spells !== undefined &&
        !matchesSpellFilter(
            {
                types: spell.types,
                subtypes: spell.subtypes,
                colors: CAST_RESTRICTION_CTX.getColors(spell),
            },
            lock.spells
        )
    ) {
        return false;
    }
    const spellManaValue = stackManaValue(getInstanceManaCost(spell), chosenX);
    return lock.bound.atLeast !== undefined
        ? spellManaValue >= lock.bound.atLeast
        : spellManaValue > countLandsControlledBy(casterId, state);
}

/** CR 601.3 — whether `cap` (a `cast-count-cap` static on `source`) forbids
 *  `casterId` from casting `spell` now: the caster is one the cap names
 *  (CR 109.5, relative to the source's controller), the spell is of the capped
 *  class, and the caster has already cast `max` spells of that class this turn
 *  (CR 601.2i — the tally counts every cast spell, countered or not, and no
 *  copy, CR 707.10). An unknown caster fails CLOSED: a gate that cannot find
 *  the player cannot prove the cap is unmet. */
export function castCountCapReached(
    cap: StaticCastCountCap,
    casterId: string,
    spell: PermanentView,
    source: PermanentView,
    state: CastRestrictionStateView
): boolean {
    if (!relationNamesPlayer(cap.players.relation, casterId, source)) {
        return false;
    }
    // CR 205.2b — the spell's live card types, the same read the per-type
    // tally (`emitSpellCastEvent`) records at the cast.
    const filter = cap.spells;
    if (filter?.types !== undefined && !spell.types.includes(filter.types)) {
        return false;
    }
    if (
        filter?.excludeTypes !== undefined &&
        spell.types.includes(filter.excludeTypes)
    ) {
        return false;
    }
    const caster = state.players.find((p) => p.id === casterId);
    if (!caster) return true;
    const total = caster.spellsCastThisTurn ?? 0;
    const byType = caster.spellTypesCastThisTurn ?? {};
    const counted =
        filter?.types !== undefined
            ? (byType[filter.types] ?? 0)
            : filter?.excludeTypes !== undefined
              ? total - (byType[filter.excludeTypes] ?? 0)
              : total;
    return counted >= cap.max;
}
