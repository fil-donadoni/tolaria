// Graveyard REACHABILITY — the gate on the leaf evaluator's `graveyardReach`
// term (issue #3042, map #1892: evaluation fidelity).
//
// WHY THIS MODULE EXISTS. Before it, a card put into a graveyard was worth
// exactly zero to the Bot, whoever owned it and whatever it was. A CORRECT
// Entomb — a fat reanimation target buried with the reanimation spell already
// in hand — evaluated as a strict loss: the hand term dropped by the tutor,
// nothing came back, and the whole line ranked below doing nothing unless the
// reanimation happened to resolve inside the rollout horizon.
//
// THE GATING IS THE WHOLE DESIGN. An ungated graveyard term is worse than none
// at all: it would make a creature dying a wash (value merely moves from the
// `creatures` term into a graveyard term) and the bot would start chump-
// blocking and trading for free. So a graveyard is a DEAD ZONE BY DEFAULT and
// must evaluate as exactly zero; a card in it earns credit only to the extent
// its owner can actually REACH it. Two reach shapes, both read off the
// engine's own authorities rather than any per-card knowledge (ADR 0102 — no
// card names, no archetype classifier, no "is this a reanimator deck"):
//
//   1. SELF-REACHABLE — the card is usable out of the graveyard on its own:
//      castable from there (`graveyardCastMechanism`, the single authority
//      covering escape / flashback / retrace / a per-card grant / an intrinsic
//      permission / a player-wide permission / a permanent's permission), or
//      carrying an activated ability that activates from the graveyard
//      (`ActivatedAbility.activateFromGraveyard`, CR 113.6 — Ashen Ghoul).
//   2. RECURSION ACCESS — the player controls or holds a card that can move a
//      card OUT of a graveyard into a zone where it does something (the
//      `recursion` dimension of the fixed feature basis, `featureBasis.ts`).
//
// WHY THE RECURSION HALF READS THE OP, NOT THE `recursion` TAG. The tag is the
// right DIMENSION but the wrong PREDICATE here: it is emitted by
// `moveZonePoints` for ANY `moveZone` whose destination is the battlefield
// (Sneak Attack puts a creature there from HAND) and by `shuffleSelfIntoLibrary`
// (a card returning ITSELF to the library — no graveyard reach at all). Both
// are false positives, and a false positive on this predicate is precisely the
// failure the term must not have: it would credit a dead zone. So the walk asks
// the sharper question the tag summarises — is there a `moveZone` whose SOURCE
// is a graveyard and whose DESTINATION is a zone the card can act from? That is
// the same feature dimension, read exactly instead of approximately.

import type {
    CardType,
    ExpandedCardDefinition,
    EffectOp,
    TargetRequirement,
} from "../../cards/types";
import { CARD_TYPES } from "../../cards/types";
import { tryGetDefinition } from "../../cards";
import { cardValueById } from "../cardValue";
import {
    DEFAULT_EVAL_WEIGHTS,
    type LatentCreatureDiscounts,
    type LatentWeights,
} from "./evalWeights";
import type { CardInstanceState, GameState, PlayerState } from "../state";
import { graveyardCastMechanismForMember } from "../castCost";
import { getPrintedEscape } from "../escape";
import { canPlayLandsFromGraveyard } from "../rules";
import { isLand, manaValue } from "../constants";

/** The committed vector's discounts — what a caller with no vector of its own
 *  (the choice-candidate pricing, which carries no `EvalWeights`) reads. */
const DEFAULT_CREATURE_DISCOUNTS: LatentCreatureDiscounts = Object.freeze({
    creature: DEFAULT_EVAL_WEIGHTS.latentCreatureDiscount,
    flash: DEFAULT_EVAL_WEIGHTS.latentFlashCreatureDiscount,
});
// The DSL's nesting constructs, enumerated ONCE for every static script walk in
// `gre/ai/**` (issue #3041 added a third caller — `searchDestination.ts`).
import { childOpArrays } from "./effectOpChildren";

/** A destination a recovered card can actually be used from. Returning a card
 *  to the LIBRARY (a shuffle-back, Elixir of Immortality) is deliberately not
 *  reach: it un-mills, it does not make the card playable, and crediting it
 *  would credit a graveyard nobody can spend. */
function isUsableDestination(to: string): boolean {
    return to === "battlefield" || to === "hand";
}

/** Does this single Op move a card OUT of a graveyard into a usable zone?
 *
 *  `moveZone` has four shapes (`cards/types.ts`) and they name their SOURCE
 *  differently:
 *
 *  - the picked-cards and whole-zone shapes carry an explicit `from`;
 *  - the filter-driven sweep carries `fromZones`;
 *  - the ANNOUNCED-TARGET shape carries neither in the general case — its
 *    `from` is a re-derivation hint for a graveyard-card snapshot, not the
 *    shape's source zone. What actually decides the source there is the
 *    announcement: `targetRequirement.zone`, which is exactly where "target
 *    card in YOUR GRAVEYARD" is declared (Regrowth) and where a bounce
 *    (target creature on the BATTLEFIELD → hand) is not. So the target shape
 *    is answered from the requirement that governs the script, threaded in as
 *    `targetZone`, and fails CLOSED when there is none to read.
 *
 *  A SELF-recovery — `target: { ref: "$source" }`, "return THIS card from your
 *  graveyard" (Ashen Ghoul, Bloodghast, Sword of the Meek, Enduring Innocence)
 *  — is deliberately NOT access, whatever zone it names. The card reaches
 *  exactly itself, and only while it is in the graveyard; read as access it
 *  credits the top of the WHOLE graveyard off a card sitting in hand or on the
 *  battlefield, which is the "credit a dead graveyard" failure this gate
 *  exists to prevent. It is real reach, so it is not discarded — it moves to
 *  `isSelfReachableInGraveyard`, where it applies to the one card it can
 *  actually return.
 *
 *  A target shape naming no zone at all is the `$ref` / `$source` case: the
 *  card moves something an EARLIER Op bound, and this shape's `from` admits
 *  only `"graveyard"` or `"exile"` with `"graveyard"` the documented default.
 *  Read naively that sweeps in every BLINK — measured on the catalogue (3,481
 *  cards): Ephemerate, Displacer Kitten, Guardian Scalelord all exile a
 *  permanent and return it, and grant no graveyard reach whatsoever. So the
 *  ref case is allowed only when the script does not EXILE anything itself
 *  (`scriptExiles`), which is exactly what separates a blink from Replenish /
 *  Shallow Grave / Ashen Ghoul returning a card that was already in the
 *  graveyard. A script that both exiles and reanimates under-counts; that is
 *  the correct direction to be wrong in — crediting a dead graveyard is the
 *  failure this gate exists to prevent. */
/** The DSL selector naming the script's OWN source object. `$source` is the
 *  spelling every card in the catalogue uses; `$self` is accepted alongside it
 *  so a future alias cannot silently turn a self-recovery back into blanket
 *  access. */
function isSelfTargetRef(target: unknown): boolean {
    if (typeof target !== "object" || target === null) return false;
    const ref = (target as { ref?: unknown }).ref;
    return ref === "$source" || ref === "$self";
}

//
// The answer says HOW the Op names what it returns: `"announced"` when the
// governing graveyard target requirement decided it (so that requirement's
// card types bound the reach), `"other"` for every other recovering shape,
// `null` when the Op recovers nothing.
function opGraveyardRecoveryShape(
    op: EffectOp,
    targetZone: string | undefined,
    scriptExiles: boolean
): "announced" | "other" | null {
    if (op.op !== "moveZone") return null;
    const shape = op as {
        to?: string;
        from?: string;
        fromZones?: readonly string[];
        target?: unknown;
    };
    if (typeof shape.to !== "string" || !isUsableDestination(shape.to)) {
        return null;
    }
    // Self-recovery is reach over ONE card — `isSelfReachableInGraveyard`'s,
    // never blanket access. Checked before every branch: the shape spells it
    // both with an explicit `from: "graveyard"` (Sword of the Meek) and
    // without one (Ashen Ghoul).
    if (isSelfTargetRef(shape.target)) return null;
    if (shape.fromZones) {
        return shape.fromZones.includes("graveyard") ? "other" : null;
    }
    if (shape.from !== undefined) {
        return shape.from === "graveyard" ? "other" : null;
    }
    if (shape.target === undefined) return null;
    if (targetZone === "graveyard") return "announced";
    // With no zone announced, only `to: "battlefield"` can still mean the
    // graveyard: a permanent already ON the battlefield cannot move there, so
    // the source is a non-battlefield zone (this shape admits `"graveyard"` or
    // `"exile"`, defaulting to graveyard) — while `to: "hand"` with no zone is
    // the ordinary BOUNCE of a battlefield permanent (Unsummon, Boomerang,
    // Repulse), which reaches no graveyard at all.
    return shape.to === "battlefield" && !scriptExiles ? "other" : null;
}

/** Does this script exile something it could then be RETURNING? A blink (exile
 *  a permanent, then put it back) is the shape that would otherwise read as
 *  graveyard recovery through the un-zoned `$ref` case above. Covers both
 *  spellings — the dedicated `exile` Op and a `moveZone` with `to: "exile"`.
 *
 *  It descends every nested script EXCEPT a delayed or reflexive trigger's,
 *  and that exception is the whole precision of the predicate: those fire
 *  LATER, so their exile cannot be the source of a return happening now. It is
 *  the "reanimate it, then exile it at end of turn" clause — Corpse Dance,
 *  Shallow Grave — and counting it read two genuine reanimation spells as
 *  blinks. A real blink exiles INLINE and returns the object it just bound,
 *  which this still sees. */
function scriptExiles(effects: readonly EffectOp[]): boolean {
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        if (op.op === "exile") return true;
        if (op.op === "moveZone" && (op as { to?: string }).to === "exile") {
            return true;
        }
        if (op.op === "delayedTrigger" || op.op === "reflexiveTrigger")
            continue;
        const childList = childOpArrays(op);
        for (let j = 0; j < childList.length; j++) {
            const child = childList[j];
            if (scriptExiles(child)) return true;
        }
    }
    return false;
}

/** What a card's recursion can return out of a graveyard: any card, only
 *  cards of the listed types (OR'd, as a requirement lists them), or nothing
 *  (`null`). */
export type GraveyardReach = "any" | readonly CardType[] | null;

function mergeReach(a: GraveyardReach, b: GraveyardReach): GraveyardReach {
    if (a === null) return b;
    if (b === null) return a;
    if (a === "any" || b === "any") return "any";
    return [...new Set([...a, ...b])];
}

/** The card types a graveyard target requirement restricts its target to, or
 *  `undefined` when it names anything broader ("card", "any"): CR 115.1a —
 *  "target artifact card in your graveyard" can name an artifact card and
 *  nothing else. */
function requirementCardTypes(
    req: TargetRequirement | undefined
): readonly CardType[] | undefined {
    if (!req) return undefined;
    const types = Array.isArray(req.type) ? req.type : [req.type];
    const cardTypes: CardType[] = [];
    for (let i = 0; i < types.length; i++) {
        const t = types[i];
        if (!(CARD_TYPES as readonly string[]).includes(t)) return undefined;
        cardTypes.push(t as CardType);
    }
    return cardTypes.length > 0 ? cardTypes : undefined;
}

/** The reach of every recovering Op in `effects`, at any nesting depth: an
 *  announced graveyard target reaches its requirement's types, every other
 *  recovering shape reaches any card. */
function scriptRecoveryReach(
    effects: readonly EffectOp[],
    targetZone: string | undefined,
    targetTypes: readonly CardType[] | undefined,
    exiles: boolean = scriptExiles(effects)
): GraveyardReach {
    let reach: GraveyardReach = null;
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        const shape = opGraveyardRecoveryShape(op, targetZone, exiles);
        if (shape !== null) {
            reach = mergeReach(
                reach,
                shape === "announced" && targetTypes ? targetTypes : "any"
            );
            if (reach === "any") return reach;
        }
        const childList = childOpArrays(op);
        for (let j = 0; j < childList.length; j++) {
            // `exiles` is a property of the WHOLE script, so nested calls keep
            // the top-level answer rather than re-deriving it per branch.
            reach = mergeReach(
                reach,
                scriptRecoveryReach(
                    childList[j],
                    targetZone,
                    targetTypes,
                    exiles
                )
            );
            if (reach === "any") return reach;
        }
    }
    return reach;
}

/** The mirror of `scriptRecoveryReach` for SELF-recovery: a `moveZone`
 *  that moves this script's own source out of a graveyard into a zone it can
 *  act from. Split out rather than folded in with a flag because the two
 *  answer different questions about different cards — this one is about the
 *  card in the graveyard, the other about a card that can reach one. */
function scriptSelfRecoversFromGraveyard(
    effects: readonly EffectOp[] | undefined
): boolean {
    if (!effects) return false;
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        if (op.op === "moveZone") {
            const shape = op as {
                to?: string;
                from?: string;
                target?: unknown;
            };
            if (
                typeof shape.to === "string" &&
                isUsableDestination(shape.to) &&
                isSelfTargetRef(shape.target) &&
                (shape.from === undefined || shape.from === "graveyard")
            ) {
                return true;
            }
        }
        const childList = childOpArrays(op);
        for (let j = 0; j < childList.length; j++) {
            const child = childList[j];
            if (scriptSelfRecoversFromGraveyard(child)) return true;
        }
    }
    return false;
}

/** Does any Op of `effects`, at any nesting depth, satisfy `test`? */
function someOp(
    effects: readonly EffectOp[],
    test: (op: EffectOp) => boolean
): boolean {
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        if (test(op)) return true;
        const childList = childOpArrays(op);
        for (let j = 0; j < childList.length; j++) {
            if (someOp(childList[j], test)) return true;
        }
    }
    return false;
}

/** A `moveZone` that exiles cards OUT of a graveyard and links them to the
 *  resolving source — the first leg of a relay. */
function opExilesGraveyardLinked(op: EffectOp): boolean {
    if (op.op !== "moveZone") return false;
    const shape = op as {
        to?: string;
        from?: string;
        fromZones?: readonly string[];
        linkToSource?: boolean;
    };
    if (shape.to !== "exile" || shape.linkToSource !== true) return false;
    return (
        shape.from === "graveyard" ||
        (shape.fromZones?.includes("graveyard") ?? false)
    );
}

/** A `forEach` over the cards the resolving source exiled that moves each one
 *  to a usable zone — the second leg of a relay. */
function opReturnsExiledWithSource(op: EffectOp): boolean {
    if (op.op !== "forEach") return false;
    const shape = op as {
        select?: { set?: string };
        effects?: readonly EffectOp[];
    };
    if (shape.select?.set !== "exiledWithSource" || !shape.effects) {
        return false;
    }
    return someOp(shape.effects, (inner) => {
        if (inner.op !== "moveZone") return false;
        const to = (inner as { to?: string }).to;
        return typeof to === "string" && isUsableDestination(to);
    });
}

/** Issue #12018 — the RELAY: "exile all creature cards from your graveyard,
 *  … then put all cards exiled this way onto the battlefield". The return's
 *  source is exile, so `opGraveyardRecoveryShape` reads no recovery in it, and
 *  the inline exile is exactly what its blink discriminator refuses. But the
 *  cards exiled are the graveyard's and the cards returned are the cards
 *  exiled: both legs are read here, each off the script's own link
 *  (`linkToSource` / `exiledWithSource`), so a blink — which exiles from the
 *  battlefield — and a graveyard exile that returns nothing both stay out. */
function scriptRelaysGraveyardThroughExile(
    effects: readonly EffectOp[]
): boolean {
    return (
        someOp(effects, opExilesGraveyardLinked) &&
        someOp(effects, opReturnsExiledWithSource)
    );
}

/** Every script a definition can bring to bear: its spell script, its cast-time
 *  modes, and each activated / triggered ability's script — real `effects[]`
 *  first, else the `aiEffects` shadow script a `resolve()` card carries for
 *  exactly this kind of reader (issue #1431). Each script is paired with the
 *  `targetRequirement` that governs ITS announcement — the spell's own for
 *  the card script and its modes, the ability's own for an ability script.
 *  Reading the card-level requirement for an ability (or vice versa) is how a
 *  bounce ability on a reanimation spell would read as recovery. */
type GoverningScript = [
    readonly EffectOp[] | undefined,
    string | undefined,
    readonly CardType[] | undefined,
];

function definitionScripts(def: ExpandedCardDefinition): GoverningScript[] {
    const spellReq = def.targetRequirement;
    const spellZone = spellReq?.zone;
    const spellTypes = requirementCardTypes(spellReq);
    return [
        [def.effects, spellZone, spellTypes],
        [def.aiEffects, spellZone, spellTypes],
        // A cast-time `SpellMode` carries no `aiEffects` shadow of its own.
        // A `SpellMode` announces its own target (Darigaaz's Charm's regrowth
        // mode declares `zone: "graveyard"` while the card does not), so the
        // mode's requirement governs the mode's script; the card-level one is
        // only the fallback.
        ...(def.modes ?? []).map(
            (m): GoverningScript =>
                m.targetRequirement
                    ? [
                          m.effects,
                          m.targetRequirement.zone ?? spellZone,
                          requirementCardTypes(m.targetRequirement),
                      ]
                    : [m.effects, spellZone, spellTypes]
        ),
        ...[
            ...(def.activatedAbilities ?? []),
            ...(def.triggeredAbilities ?? []),
        ].flatMap((a): GoverningScript[] => {
            const zone = a.targetRequirement?.zone;
            const types = requirementCardTypes(a.targetRequirement);
            return [
                [a.effects, zone, types],
                [a.aiEffects, zone, types],
            ];
        }),
    ];
}

function definitionRecoveryReach(def: ExpandedCardDefinition): GraveyardReach {
    const pairs = definitionScripts(def);
    let reach: GraveyardReach = null;
    for (let i = 0; i < pairs.length; i++) {
        const [script, targetZone, targetTypes] = pairs[i];
        if (!script) continue;
        // The relay returns whatever its exile took: any card.
        if (scriptRelaysGraveyardThroughExile(script)) return "any";
        reach = mergeReach(
            reach,
            scriptRecoveryReach(script, targetZone, targetTypes)
        );
        if (reach === "any") return reach;
    }
    return reach;
}

/** Memo keyed by REGISTRY id. The answer is a property of the frozen
 *  `CardDefinition` alone — no game state enters it — so it is computed once
 *  per card id for the life of the process. This is what keeps the term off
 *  the hot path's budget: `evaluate` runs per ISMCTS leaf, and walking every
 *  hand + battlefield card's full Effect Script per leaf is not affordable. */
const RECOVERY_BY_ID = new Map<string, GraveyardReach>();

function idRecoveryReach(cardId: string): GraveyardReach {
    const hit = RECOVERY_BY_ID.get(cardId);
    if (hit !== undefined) return hit;
    const def = tryGetDefinition(cardId);
    const answer = def ? definitionRecoveryReach(def) : null;
    RECOVERY_BY_ID.set(cardId, answer);
    return answer;
}

function idRecoversFromGraveyard(cardId: string): boolean {
    return idRecoveryReach(cardId) !== null;
}

function instanceRecoveryReach(card: CardInstanceState): GraveyardReach {
    const id = (card.card as { id?: string }).id;
    return id ? idRecoveryReach(id) : null;
}

/** CR 702.85a — the mana value a cascade walk compares against, for a card
 *  whose scripts hold the `cascade` Op: "a nonland card whose mana value is
 *  less than this spell's mana value". `null` for a card with no cascade.
 *  A property of the frozen definition, memoized by registry id like the
 *  recovery answer above. */
const CASCADE_CEILING_BY_ID = new Map<string, number | null>();

function cascadeCeiling(card: CardInstanceState): number | null {
    const id = (card.card as { id?: string }).id;
    if (!id) return null;
    const hit = CASCADE_CEILING_BY_ID.get(id);
    if (hit !== undefined) return hit;
    const def = tryGetDefinition(id);
    const cascades =
        def &&
        definitionScripts(def).some(
            ([script]) =>
                script !== undefined &&
                someOp(script, (op) => op.op === "cascade")
        );
    const answer = def && cascades ? manaValue(def.manaCost) : null;
    CASCADE_CEILING_BY_ID.set(id, answer);
    return answer;
}

/** Issue #12018 — does a cascade walk under `ceiling` through `library`
 *  always end on a card that recovers from a graveyard?
 *
 *  Read off the library's COMPOSITION, never its order: every nonland card
 *  below the ceiling is a card the walk can stop at, and the answer is yes
 *  only when all of them recover (and there is at least one). A library that
 *  also holds an ordinary cheap spell fails closed — which card the walk
 *  finds there is the order, and crediting a dead graveyard is the failure
 *  this gate exists to prevent. A card with no definition (a hidden
 *  placeholder) may be such a spell, so it closes the gate too. */
function cascadeFindsOnlyRecovery(
    library: readonly CardInstanceState[],
    ceiling: number
): boolean {
    let found = false;
    for (let i = 0; i < library.length; i++) {
        const card = library[i];
        const id = (card.card as { id?: string }).id;
        const def = id ? tryGetDefinition(id) : undefined;
        if (!id || !def) return false;
        if (isLand(card)) continue;
        if (manaValue(def.manaCost) >= ceiling) continue;
        if (!idRecoversFromGraveyard(id)) return false;
        found = true;
    }
    return found;
}

/** Latent worth of a graveyard card, memoized by LATENT VECTOR first and
 *  REGISTRY id second.
 *
 *  `cardValue` walks the card's whole Effect Script and queries the layer
 *  system for P/T on every call, and the term needs a value for every
 *  reachable card on every ISMCTS leaf. For a card in a GRAVEYARD the
 *  id-keyed `cardValueById` is the same derivation off the same
 *  `CardDefinition` — no continuous effect applies to it (CR 611.2c), so
 *  there is nothing live to read — which makes the answer a pure function of
 *  the id AND the vector it is priced at, and safe to cache for as long as
 *  that vector lives.
 *
 *  Issue #3406 — the vector is half the key because the value depends on it.
 *  A memo keyed by the id alone hands whichever vector ran first to every
 *  vector after it: under the Weight Fit's probe (one bumped vector per
 *  fittable weight) that reads as "this weight moves nothing", which is a
 *  basis of zeros and a term the fit can never price. A `WeakMap` because a
 *  probe vector is transient — its per-id map dies with it, while the
 *  production vector's lives as long as the module, exactly as before.
 *
 *  The key is object IDENTITY, so a latent vector MUTATED in place after its
 *  first use here would be served its old prices. Every producer today either
 *  spreads into a fresh object or freezes (`evalWeights.ts`,
 *  `searchVariant.ts`, `verdicts/features.ts`), and this is the invariant
 *  that keeps it true. */
const LATENT_BY_VECTOR = new WeakMap<LatentWeights, Map<string, number>>();

export function latentGraveyardValue(
    card: CardInstanceState,
    /** Issue #3406 — the latent unit prices the reading evaluation runs at. */
    latent: LatentWeights = DEFAULT_EVAL_WEIGHTS.latent,
    /** Issue #5012 — the creature-in-hand discounts of the same vector. They
     *  live beside `latent` on `EvalWeights`, not inside it, so they join the
     *  cache key: two vectors can share a `latent` object and differ here. */
    discounts: LatentCreatureDiscounts = DEFAULT_CREATURE_DISCOUNTS
): number {
    const id = (card.card as { id?: string }).id;
    if (!id) return 0;
    // Issue #4897 — a card that escapes on its own leaves this graveyard by
    // escape, so its latent worth is the ESCAPED cast's: "sacrifice it unless
    // it escaped" never happens and the body stays. The route is half the key.
    const route = getPrintedEscape(card) !== undefined ? "escape" : "hand";
    const key = `${id}|${route}|${discounts.creature}|${discounts.flash}`;
    let byId = LATENT_BY_VECTOR.get(latent);
    if (!byId) {
        byId = new Map<string, number>();
        LATENT_BY_VECTOR.set(latent, byId);
    }
    const hit = byId.get(key);
    if (hit !== undefined) return hit;
    const value = cardValueById(id, latent, route, discounts);
    byId.set(key, value);
    return value;
}

/** REACH SHAPE 2 — does `player` hold or control a card that can pull a card
 *  back out of a graveyard?
 *
 *  Read over the zones the Bot may LEGITIMATELY see: its own hand and the
 *  battlefield, both public to the evaluating seat under the determinization
 *  the search already performed. A recursion spell the player has not drawn
 *  is not access, and the library's ORDER is information no seat holds.
 *
 *  ONE READING OF THE LIBRARY (issue #12018): a held spell that casts a card
 *  out of it. A cascade spell in hand reaches the recursion its walk must
 *  end on (`cascadeFindsOnlyRecovery`) — one cast removed, and read off the
 *  library's composition alone, which is the decklist the search already
 *  plays with. Hand only: the trigger is the cast's (CR 702.85a), so a
 *  cascade permanent already on the battlefield finds nothing.
 *
 *  SYMMETRY. Called for BOTH seats by the evaluator, exactly like every other
 *  term: an opponent's filled graveyard credits the OPPONENT, and is gated on
 *  the OPPONENT's own reach by this same predicate — never assumed hostile,
 *  never assumed harmless. */
export function hasGraveyardRecursionAccess(player: PlayerState): boolean {
    return graveyardRecursionReach(player) !== null;
}

/** The union of what every recursion `player` holds or controls can return
 *  (see {@link hasGraveyardRecursionAccess}): a typed one ("return target
 *  artifact card") reaches only cards of its types. */
export function graveyardRecursionReach(player: PlayerState): GraveyardReach {
    let reach: GraveyardReach = null;
    const cardList = player.hand;
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        reach = mergeReach(reach, instanceRecoveryReach(card));
        if (reach === "any") return reach;
        const ceiling = cascadeCeiling(card);
        if (
            ceiling !== null &&
            cascadeFindsOnlyRecovery(player.library, ceiling)
        ) {
            return "any";
        }
    }
    const permList = player.battlefield;
    for (let i = 0; i < permList.length; i++) {
        reach = mergeReach(reach, instanceRecoveryReach(permList[i]));
        if (reach === "any") return reach;
    }
    return reach;
}

/** Can a recursion of this reach return `card`? A typed reach needs one of
 *  the card's own types (CR 205.2a); a card with no definition fails
 *  closed. */
export function reachesGraveyardCard(
    reach: GraveyardReach,
    card: CardInstanceState
): boolean {
    if (reach === null) return false;
    if (reach === "any") return true;
    const id = (card.card as { id?: string }).id;
    const types = id ? tryGetDefinition(id)?.types : undefined;
    if (!types) return false;
    for (let i = 0; i < reach.length; i++) {
        if ((types as readonly string[]).includes(reach[i])) return true;
    }
    return false;
}

/** REACH SHAPE 1 — is this card in `player`'s graveyard usable from there on
 *  its own, with no other card required?
 *
 *  Castability routes through `graveyardCastMechanism` (`castCost.ts`), the
 *  single authority on the question — the same function the enumerator and the
 *  cost path ask, so the evaluator can never come to believe a card is
 *  reachable that the Bot could not then actually cast. The activated-ability
 *  half reads `ActivatedAbility.activateFromGraveyard` (CR 113.6) off the
 *  registry definition, keyed by the id that survives the wire projection.
 *
 *  THE ONE SUBTRACTION — no double count with `graveyardEngineTerm`. A
 *  battlefield engine that GRANTS escape to the whole graveyard (CR 702.138,
 *  Underworld Breach) makes `graveyardCastMechanism` answer `"escape"` for
 *  every nonland card in it, and `graveyardEngineTerm` has already priced that
 *  pile — as throughput, which is the better model for it, since the fodder to
 *  pay the escape cost is the real limiter. So a granted escape is NOT reach
 *  here; only a PRINTED one is (`getPrintedEscape`, the same split
 *  `getEscapeCost` draws). Without this the two terms stack and every
 *  Breach board is valued twice. */
export function isSelfReachableInGraveyard(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): boolean {
    // PRECONDITION: `card` is in `player.graveyard` (every caller iterates it).
    // The caller iterates `player.graveyard`, so membership is established and
    // the checked entry point's O(n) scan would make the loop O(n²).
    const mechanism = graveyardCastMechanismForMember(
        state,
        player,
        card,
        player.id
    );
    if (mechanism !== undefined) {
        // Everything except a BATTLEFIELD-GRANTED escape is this term's to
        // credit; a granted one belongs to `graveyardEngineTerm` alone.
        if (mechanism !== "escape" || getPrintedEscape(card) !== undefined) {
            return true;
        }
    }
    // CR 305.9 — a LAND is played, never cast, so `graveyardCastMechanism` is
    // silent on it. The land half of the same question lives in
    // `canPlayLandsFromGraveyard` (Crucible of Worlds, Ramunap Excavator,
    // Yawgmoth's Will's land-inclusive permission).
    if (isLand(card) && canPlayLandsFromGraveyard(state, player)) return true;
    const id = (card.card as { id?: string }).id;
    const def = id ? tryGetDefinition(id) : undefined;
    if (!def) return false;
    // A graveyard-zone ability that returns THE CARD ITSELF (CR 113.6) — the
    // self-recovery `hasGraveyardRecursionAccess` deliberately refuses, landing
    // here where it applies to the one card it can actually return. Two
    // spellings: an ACTIVATED ability declaring `activateFromGraveyard`
    // (Ashen Ghoul), and a TRIGGERED ability scoped to the graveyard zone
    // whose script moves `$source` out of it (Bloodghast's landfall return,
    // Squee, Goblin Nabob, Sword of the Meek). Only triggered abilities carry
    // `zone` — an activated one says the same thing with
    // `activateFromGraveyard`, checked just above.
    if (
        (def.activatedAbilities ?? []).some(
            (ability) => ability.activateFromGraveyard === true
        )
    ) {
        return true;
    }
    return (def.triggeredAbilities ?? []).some(
        (ability) =>
            ability.zone === "graveyard" &&
            scriptSelfRecoversFromGraveyard(ability.effects)
    );
}

/** A self-return script with nothing between the card and its owner's hand:
 *  only cost-free "you may" decisions (`mayPay` with no `cost`), the `if`
 *  reading them, and the `moveZone` putting `$source` into `"hand"`. Any other
 *  Op — a payment, a sacrifice, a discard, a mana cost on the `mayPay` — makes
 *  the return a trade rather than a certainty, and the card is not a held one.
 *  Under-reading is the safe direction: such a card keeps its reach credit. */
function scriptOnlyReturnsSelfToHand(
    effects: readonly EffectOp[] | undefined
): boolean {
    if (!effects || effects.length === 0) return false;
    let returns = false;
    const walk = (ops: readonly EffectOp[]): boolean => {
        for (let i = 0; i < ops.length; i++) {
            const op = ops[i];
            if (op.op === "mayPay") {
                if ((op as { cost?: unknown }).cost !== undefined) return false;
                continue;
            }
            if (op.op === "if") {
                const shape = op as {
                    then?: readonly EffectOp[];
                    else?: readonly EffectOp[];
                };
                if (shape.then && !walk(shape.then)) return false;
                if (shape.else && !walk(shape.else)) return false;
                continue;
            }
            if (op.op === "moveZone") {
                const shape = op as {
                    to?: string;
                    from?: string;
                    target?: unknown;
                };
                if (
                    shape.to !== "hand" ||
                    !isSelfTargetRef(shape.target) ||
                    (shape.from !== undefined && shape.from !== "graveyard")
                ) {
                    return false;
                }
                returns = true;
                continue;
            }
            return false;
        }
        return true;
    };
    return walk(effects) && returns;
}

/** CR 503.1a / 603.2b / 113.6b — a graveyard-zone triggered ability that fires at
 *  the beginning of its OWNER's upkeep, every upkeep, with no condition, and
 *  returns the card itself to that player's hand for free ("At the beginning
 *  of your upkeep, you may return this card from your graveyard to your
 *  hand"). Such a card in its owner's graveyard is a hand card that arrives
 *  late (`heldCardsWorth`, evaluate.ts), never reach to a payoff. A property
 *  of the frozen definition, memoized by registry id like the recovery
 *  answer above. */
const UPKEEP_SELF_RETURN_BY_ID = new Map<string, boolean>();

function definitionReturnsToHandAtOwnUpkeep(
    def: ExpandedCardDefinition
): boolean {
    return (def.triggeredAbilities ?? []).some((ability) => {
        if (ability.zone !== "graveyard") return false;
        const head = ability.head;
        if (
            head?.kind !== "phase" ||
            head.phase !== "UPKEEP" ||
            head.phases !== undefined ||
            head.scope !== "your"
        ) {
            return false;
        }
        if (
            ability.headCondition !== undefined ||
            ability.headNarrow !== undefined ||
            ability.gate !== undefined ||
            ability.interveningIf !== undefined ||
            ability.resolve !== undefined
        ) {
            return false;
        }
        return scriptOnlyReturnsSelfToHand(ability.effects);
    });
}

export function returnsToHandAtOwnUpkeep(card: CardInstanceState): boolean {
    const id = (card.card as { id?: string }).id;
    if (!id) return false;
    const hit = UPKEEP_SELF_RETURN_BY_ID.get(id);
    if (hit !== undefined) return hit;
    const def = tryGetDefinition(id);
    const answer = def ? definitionReturnsToHandAtOwnUpkeep(def) : false;
    UPKEEP_SELF_RETURN_BY_ID.set(id, answer);
    return answer;
}
