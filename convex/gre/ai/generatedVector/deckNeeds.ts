// Deck-relative distance columns of the generated vector (ADR 0186,
// Decisions 3 and 4): how far the position is from what a seat's cards
// require, and whether what the seat holds can fetch the missing pieces.
// Read for both sides (ADR 0192, Amendment VI), each from its own list —
// what is read differs by side, under WHAT EACH SIDE READS below.
//
// A multi-turn intention is carried by the value of the positions on the way
// (Decision 3). "One tutor away from the full set, holding the tutor" is such
// a position, and nothing in the per-card columns sees it: they count what is
// in each zone, never how far the deck is from what its cards ask for. These
// columns are that distance, as unit counts the Weight Fit can price.
//
// WHAT A REQUIREMENT IS. A card in the seat's list (its Deck Knowledge) that
// states a condition on the permanents its controller controls. The condition
// becomes a list of SLOTS — "N cards from this set of the deck's card ids" —
// plus the requirer's own slot (it has to be where it functions). Four shapes
// are read:
//
//   * `manaAmount` — a board-conditional mana ability, which is a closure.
//     It is read as a pure function of a hypothetical battlefield, never as
//     code: the full list is put on the board, then cut down one card at a
//     time while the ability still yields its full `manaProduced`; what is
//     left is one minimal set of pieces, and each piece's slot accepts every
//     card id of the list that can stand in for it. Deck-relative by
//     construction, and kept per (definition, list).
//   * `castCondition` — "cast this spell only if you control N <filter>".
//   * an Effect Script `if` whose predicate compares a `count` of the
//     controller's battlefield with a literal — "if you control three or more
//     artifacts".
//   * a needed CAPABILITY goal (ADR 0192, Decision 4; a family or a variant
//     of one, Amendment I) — "one card of the list that meets it", on the
//     other side of the goal, in the zone the needing card reads
//     (`CapabilityAsk`): a reanimation spell's payoff in the graveyard, a
//     landfall payoff's enabler where it works from (an extra land drop in
//     play, a ramp sorcery in hand: it never reaches the battlefield). A goal
//     that is a KIND OF CARD in the graveyard (`GRAVEYARD_GOALS`: a land card,
//     a creature card) is met by such a card lying there, whoever put it
//     there, and its enablers only set the distance (Amendment I, point 7).
//     One meeting card is asked for, so two meet the Need once. Read only
//     while BOTH sides of the goal are admitted: without the side that meets
//     it nothing could say how far it is. Admitted today, both sides:
//     `land-enters` and `in-graveyard.land`, `discard` (issue
//     #12726).
//
// Everything else that could hold a requirement is NOT read, and
// `requirementShapes` names it: an alternative cost's or a mode count's
// condition, a count of another zone, and every closure that is a predicate
// (`canActivate`, a trigger's `interveningIf`, a static effect's `condition`,
// `entersTappedUnless`) — a requirement behind an opaque predicate yields no
// column (ADR 0186).
//
// HOW FAR. A slot is filled by the cheapest copies still available, each copy
// used once, slots in declaration order. A copy costs the zone moves between
// where it is and where it functions: a permanent piece is 0 on the seat's
// battlefield, 1 in hand, 2 in the library; a spell requirer is 0 in hand and
// 1 in the library; a meeting card read in the graveyard is 0 there, 1 in hand or
// on the battlefield, 2 in the library. An enabler of a graveyard goal costs
// the same, except in the graveyard: spent there, it serves nothing, unless it
// still works from there (1). "Each copy used once" holds for it too: the
// payoff's own copy is never its enabler, a second one is. A slot no copy can
// fill makes the requirement unreachable. Where a copy is comes from the list
// and the PUBLIC zones only (`unseenRemainder`): the library is never read, so
// a full-information state and the Brain's projection of it give the same
// distances.
//
// FETCHING. A search is a `choice { kind: "search-library" }` of the seat's
// own library, on a spell in hand, an ability activated from hand, or an
// ability of a permanent the seat controls. Its finds are the list's card ids
// with a copy left in the library that its filter accepts
// (`definitionMatchesFilter`, the engine's definition-level matcher); a
// ceiling that reads the cost-sacrificed permanent (CR 608.2h) is the largest
// the site's own sacrifice cost can take from the board now. It is
// payable when the seat's untapped mana pays its mana cost now (`canPayCost`,
// the castability gate's own greedy) and a `{T}` it asks for is untapped.
//
// WHAT EACH SIDE READS. The OBSERVER is the seat the vector is read for.
//
//   * `self` — the observer's own list, its own hand, and its library as the
//     list minus what is public, in its hand, or put face down by it (it
//     knows what it put there). Its searches: a spell or a from-hand
//     ability in hand, an ability of a permanent it controls.
//   * `opp` — the other seat's list, where the level grants it
//     (`DIFFICULTY_KNOWS_OPPONENT`). Its hand is never read, a card of it the
//     observer was shown included: the search fills that hand with SAMPLED
//     cards, so a column reading it would change with the sample. Hand and
//     library are one unseen set, the list minus what the OBSERVER sees in
//     public zones (`unseenRemainder` with the observer's id), and an unseen
//     copy costs what a library copy costs — never the hand's cost, which
//     would say the seat holds every card it has not shown. Its own
//     face-down cards stay in that set: the observer cannot subtract them.
//     Its searches: an ability of a permanent it controls, never a card in
//     its hand.
//
// A SEAT WITH NO DECK KNOWLEDGE yields no column: zero, never a guess. The
// recognised deck stands in for no list.

import { tryGetDefinition } from "../../../cards/registry";
import {
    matchesPermanentFilter,
    type PermanentFilter,
} from "../../../cards/filters";
import type {
    CardDefinition,
    ExpandedCardDefinition,
    ActivatedAbility,
    EffectCardFilter,
    EffectOp,
    EffectPredicate,
    EffectValue,
    ManaCost,
} from "../../../cards/types";
import {
    definitionMatchesFilter,
    sacrificeCandidateReads,
    type SacrificeCandidateRead,
} from "../../alternativeCost";
import { isTapLockedBySummoningSickness, manaValue } from "../../constants";
import { unseenRemainder } from "../../deckKnowledge";
import { isFaceDownExile } from "../../faceDown";
import { canPayCost, type ManaUnits } from "../../manaAvailability";
import { RETRACE_KEYWORD } from "../../retrace";
import type { CardInstanceState, GameState, PlayerState } from "../../state";
import { familyGoals } from "../../../cards/capabilityRegistry";
import { capabilitiesOf, capabilityRuleKey } from "../capabilities/derive";
import { actsOnSource } from "../capabilities/rules/reads";
import { scriptedSitesOf } from "../capabilities/rules/sites";
import {
    WHERE_IT_WORKS,
    type CapabilityAsk,
    type NeedHome,
    type SupplyZone,
} from "../capabilities/types";
import { childOpArrays } from "../effectOpChildren";
import { columnLayout, type NeedMeasure } from "./columns";

/** Where a requirer functions from. */
type Home = NeedHome;

/** "`copies` cards whose id is in `accepts`, in zone `zone`." */
type Slot = {
    /** Distinct card ids, in list order. */
    readonly accepts: readonly string[];
    readonly copies: number;
    /** Where the cards have to be: one zone for all of them, or each card
     *  id's own (a provider read where it works from). */
    readonly zone: SupplyZone | ReadonlyMap<string, SupplyZone>;
    /** Set on a graveyard goal: the slot is met by one of `metBy` lying in
     *  the graveyard, and `accepts` are its enablers, which only set the
     *  distance to it. */
    readonly goal?: {
        /** Distinct card ids, in list order. */
        readonly metBy: readonly string[];
        /** The enablers still usable from the graveyard. */
        readonly reusable: ReadonlySet<string>;
    };
};

/** One requirement a card of the list states. */
type Requirement = {
    readonly requirerId: string;
    /** The requirer's own slot first, then the pieces. */
    readonly slots: readonly Slot[];
};

/** A requirement shape, as `requirementShapes` reports it. */
export type RequirementShape =
    | "read.manaAmount"
    | "read.castCondition"
    | "read.scriptCount"
    | "read.capability"
    | "unread.manaAmount"
    | "unread.alternativeCostCondition"
    | "unread.modeCountCondition"
    | "unread.scriptCountOtherZone"
    | "unread.canActivate"
    | "unread.interveningIf"
    | "unread.staticCondition"
    | "unread.entersTappedUnless";

// ---------------------------------------------------------------------------
// Reading a definition's requirements
// ---------------------------------------------------------------------------

type ScriptSite = {
    effects?: readonly EffectOp[];
    aiEffects?: readonly EffectOp[];
    modes?: readonly ScriptSite[];
};

/** A site's scripts: real, else shadow, else each mode's — the same choice
 *  `profile.ts` makes. */
function siteScripts(site: ScriptSite): (readonly EffectOp[])[] {
    if (site.effects && site.effects.length > 0) return [site.effects];
    if (site.aiEffects && site.aiEffects.length > 0) return [site.aiEffects];
    return (site.modes ?? []).flatMap(siteScripts);
}

/** Every Op of `scripts`, at any depth. */
function eachOp(
    scripts: readonly (readonly EffectOp[])[],
    visit: (op: EffectOp) => void
): void {
    for (let s = 0; s < scripts.length; s++) {
        const script = scripts[s];
        for (let i = 0; i < script.length; i++) {
            visit(script[i]);
            eachOp(childOpArrays(script[i]), visit);
        }
    }
}

/** The scripts of `def` with where they function from. */
function scriptHomes(
    def: ExpandedCardDefinition
): { scripts: (readonly EffectOp[])[]; home: Home }[] {
    const out: { scripts: (readonly EffectOp[])[]; home: Home }[] = [
        { scripts: siteScripts(def), home: "hand" },
    ];
    const activated = def.activatedAbilities ?? [];
    for (let i = 0; i < activated.length; i++) {
        out.push({
            scripts: siteScripts(activated[i]),
            home: activated[i].activateFromHand ? "hand" : "battlefield",
        });
    }
    const triggered = def.triggeredAbilities ?? [];
    for (let i = 0; i < triggered.length; i++) {
        out.push({ scripts: siteScripts(triggered[i]), home: "battlefield" });
    }
    return out;
}

type CountThreshold = {
    readonly zone: string;
    readonly mine: boolean;
    readonly filter?: EffectCardFilter;
    /** How many matching cards make the predicate hold. */
    readonly atLeast: number;
};

function countSpecOf(value: EffectValue): {
    zone: string;
    mine: boolean;
    filter?: EffectCardFilter;
    times: number;
} | null {
    if (typeof value !== "object" || value === null || !("count" in value)) {
        return null;
    }
    const spec = value.count;
    return {
        zone: spec.zone,
        mine:
            spec.controller === "controller" &&
            !spec.acrossAllPlayers &&
            !spec.smallestAcrossPlayers,
        filter: spec.filter,
        times: spec.times ?? 1,
    };
}

/** `count(...) >= N` in any of its spellings, or null. */
function countThreshold(predicate: EffectPredicate): CountThreshold | null {
    if (!("left" in predicate) || !("right" in predicate)) return null;
    const { left, op, right } = predicate;
    let spec = countSpecOf(left);
    let literal = right;
    let cmp = op;
    if (!spec) {
        spec = countSpecOf(right);
        literal = left;
        // `N <= count` is `count >= N`.
        const mirror = { lt: "gt", le: "ge", gt: "lt", ge: "le" } as const;
        cmp = op in mirror ? mirror[op as keyof typeof mirror] : op;
    }
    if (!spec || typeof literal !== "number") return null;
    let needed: number;
    if (cmp === "ge") needed = literal;
    else if (cmp === "gt") needed = literal + 1;
    else return null;
    if (needed <= 0) return null;
    return {
        zone: spec.zone,
        mine: spec.mine,
        filter: spec.filter,
        atLeast: Math.ceil(needed / spec.times),
    };
}

/** The threshold `if` predicates of a definition's scripts. */
function scriptThresholds(
    def: ExpandedCardDefinition
): { threshold: CountThreshold; home: Home }[] {
    const out: { threshold: CountThreshold; home: Home }[] = [];
    const homes = scriptHomes(def);
    for (let i = 0; i < homes.length; i++) {
        const home = homes[i].home;
        eachOp(homes[i].scripts, (op) => {
            if (op.op !== "if") return;
            const threshold = countThreshold(op.predicate);
            if (threshold) out.push({ threshold, home });
        });
    }
    return out;
}

function manaTotal(cost: ManaCost | null | undefined): number {
    return cost ? manaValue(cost) : 0;
}

/** A card of the list as the battlefield would hold it, untapped and under
 *  `playerId`'s control. */
function boardCard(
    cardId: string,
    def: CardDefinition,
    playerId: string,
    index: number
): CardInstanceState {
    return {
        id: `deck-needs:${index}`,
        card: { id: cardId },
        types: def.types ?? [],
        subtypes: def.subtypes ?? [],
        power: def.power,
        toughness: def.toughness,
        staticAbilities: def.staticAbilities ?? [],
        controllerId: playerId,
        ownerId: playerId,
        zone: "battlefield",
        isTapped: false,
    };
}

/** The pieces a board-conditional mana ability waits for, as slots over the
 *  list. `"none"` when it waits for nothing (its full output with the source
 *  alone); `"unread"` when even the whole list on the battlefield does not
 *  make it yield its full output — it waits for something that is not a
 *  permanent (a linked exiled card, a counter), which this does not read. */
function manaAmountSlots(
    requirerId: string,
    ability: ActivatedAbility,
    list: readonly string[],
    defs: ReadonlyMap<string, ExpandedCardDefinition>
): Slot[] | "none" | "unread" {
    const amount = ability.manaAmount;
    const full = manaTotal(ability.manaProduced);
    if (!amount || full === 0) return "none";
    const requirer = defs.get(requirerId) as CardDefinition;
    const source = boardCard(requirerId, requirer, "seat", -1);
    const yields = (ids: readonly string[]): boolean => {
        const board = [source];
        for (let i = 0; i < ids.length; i++) {
            board.push(
                boardCard(ids[i], defs.get(ids[i]) as CardDefinition, "seat", i)
            );
        }
        try {
            return manaTotal(amount(source as never, board as never)) >= full;
        } catch {
            return false;
        }
    };
    if (yields([])) return "none";
    // The list minus the requirer's own copy, which is the source.
    const pool = [...list];
    pool.splice(pool.indexOf(requirerId), 1);
    if (!yields(pool)) return "unread";
    // Cut the board down one card at a time while the ability still yields
    // its full output: what is left is minimal.
    let kept = pool;
    for (let i = kept.length - 1; i >= 0; i--) {
        const without = kept.slice(0, i).concat(kept.slice(i + 1));
        if (yields(without)) kept = without;
    }
    // One slot per distinct piece; it accepts every id that can stand in.
    const distinct = [...new Set(list)];
    const slots: Slot[] = [];
    const seen = new Set<string>();
    for (let p = 0; p < kept.length; p++) {
        const piece = kept[p];
        if (seen.has(piece)) continue;
        seen.add(piece);
        const copies = kept.filter((id) => id === piece).length;
        const accepts: string[] = [];
        for (let c = 0; c < distinct.length; c++) {
            const swapped = kept.slice();
            swapped[p] = distinct[c];
            if (yields(swapped)) accepts.push(distinct[c]);
        }
        slots.push({ accepts, copies, zone: "battlefield" });
    }
    return slots;
}

/** Whether the card `def` names, as a permanent, matches a count's filter.
 *  `powerAtLeast` is battlefield state the definition-level matcher refuses;
 *  for a card not yet on the battlefield it is read off the printed power. */
function permanentCardMatches(
    def: CardDefinition,
    filter: EffectCardFilter | undefined
): boolean {
    if (!filter) return true;
    const { powerAtLeast, ...rest } = filter;
    if (powerAtLeast !== undefined) {
        if (typeof def.power !== "number" || def.power < powerAtLeast) {
            return false;
        }
    }
    return definitionMatchesFilter(def, rest, "hand");
}

function idsMatching(
    distinct: readonly string[],
    defs: ReadonlyMap<string, ExpandedCardDefinition>,
    accepts: (def: ExpandedCardDefinition) => boolean
): string[] {
    const out: string[] = [];
    for (let i = 0; i < distinct.length; i++) {
        if (accepts(defs.get(distinct[i]) as ExpandedCardDefinition)) {
            out.push(distinct[i]);
        }
    }
    return out;
}

/** The goals that are a kind of card in the graveyard, with the filter that
 *  kind passes (ADR 0192, Amendment I, point 7): the `in-graveyard` variants
 *  whose registry filter names card types — land cards, creature cards. The
 *  cards meeting them are enablers: cards that put such a card there, not the
 *  card itself. The any-card variant is absent: its payoff counts many cards
 *  (delve, threshold's seven), so one card lying there says nothing, and its
 *  enablers meet it. A goal absent from here is met by the card meeting it
 *  (`cheat.creature-from-graveyard`: the creature card IS its payoff). */
const GRAVEYARD_GOALS: ReadonlyMap<
    string,
    (def: ExpandedCardDefinition) => boolean
> = new Map(
    familyGoals("in-graveyard").flatMap((goal) => {
        const types = goal.variant?.filter.cardTypes;
        if (types === undefined) return [];
        return [
            [
                goal.key,
                (def: ExpandedCardDefinition) =>
                    types.some((type) => def.types.includes(type as never)),
            ] as const,
        ];
    })
);

/** Whether an enabler of `capability` lying in its owner's graveyard can
 *  still be used from there by its own text. It is cast again:
 *  flashback (CR 702.34a), retrace (CR 702.81a),
 *  escape (CR 702.138a), harmonize (CR 702.180a).
 *  Or it has an ability activated from the graveyard that puts the card back
 *  into play, or that enables the goal itself — which the row's own rule
 *  answers, read on a card that has that ability and nothing else. */
function worksFromGraveyard(
    def: ExpandedCardDefinition,
    capability: string
): boolean {
    if (
        def.flashback !== undefined ||
        def.escape !== undefined ||
        def.harmonize !== undefined ||
        (def.staticAbilities ?? []).includes(RETRACE_KEYWORD)
    ) {
        return true;
    }
    const abilities = (def.activatedAbilities ?? []).filter(
        (ability) => ability.activateFromGraveyard
    );
    if (abilities.length === 0) return false;
    const alone: ExpandedCardDefinition = {
        id: def.id,
        name: def.name,
        rarity: def.rarity,
        types: [],
        activatedAbilities: abilities,
    };
    return (
        capabilitiesOf(alone).meets.includes(capability) ||
        scriptedSitesOf(alone).some((site) =>
            site.ops.some(
                (op) =>
                    op.op === "moveZone" &&
                    op.to === "battlefield" &&
                    actsOnSource(op)
            )
        )
    );
}

/** The positions of the admitted rows (`columns.ts`): which rows count, and
 *  a new object whenever that changes. */
type Admitted = ReadonlyMap<string, number>;

/** What `def` asks of each Capability it needs, for the rows admitted on
 *  both sides. */
function capabilityAsks(
    def: ExpandedCardDefinition,
    admitted: Admitted
): (CapabilityAsk & { capability: string })[] {
    if (admitted.size === 0) return [];
    const { needs, asks } = capabilitiesOf(def);
    const out: (CapabilityAsk & { capability: string })[] = [];
    for (let i = 0; i < needs.length; i++) {
        const capability = needs[i];
        if (
            admitted.has(capabilityRuleKey(capability, "enabler")) &&
            admitted.has(capabilityRuleKey(capability, "payoff"))
        ) {
            out.push({ capability, ...asks[i] });
        }
    }
    return out;
}

/** Every requirement the cards of `list` state, read once per list. */
function deriveRequirements(
    list: readonly string[],
    admitted: Admitted
): Requirement[] {
    const defs = definitionsOf(list);
    const readable = list.filter((id) => defs.has(id));
    const distinct = [...defs.keys()];
    const out: Requirement[] = [];
    const self = (id: string, zone: Home): Slot => ({
        accepts: [id],
        copies: 1,
        zone,
    });

    for (let r = 0; r < distinct.length; r++) {
        const requirerId = distinct[r];
        const def = defs.get(requirerId) as ExpandedCardDefinition;

        const activated = def.activatedAbilities ?? [];
        for (let i = 0; i < activated.length; i++) {
            const slots = manaAmountSlots(
                requirerId,
                activated[i],
                readable,
                defs
            );
            if (typeof slots === "string") continue;
            out.push({
                requirerId,
                slots: [self(requirerId, "battlefield"), ...slots],
            });
        }

        const cast = def.castCondition;
        if (cast?.kind === "control") {
            out.push({
                requirerId,
                slots: [
                    self(requirerId, "hand"),
                    {
                        accepts: idsMatching(distinct, defs, (d) =>
                            matchesPermanentFilter(
                                {
                                    id: d.id,
                                    name: d.name,
                                    types: d.types ?? [],
                                    subtypes: d.subtypes ?? [],
                                    supertypes: d.supertypes ?? [],
                                    staticAbilities: d.staticAbilities ?? [],
                                },
                                cast.filter
                            )
                        ),
                        copies: cast.minCount ?? 1,
                        zone: "battlefield",
                    },
                ],
            });
        }

        const thresholds = scriptThresholds(def);
        for (let i = 0; i < thresholds.length; i++) {
            const { threshold, home } = thresholds[i];
            if (threshold.zone !== "battlefield" || !threshold.mine) continue;
            const filter = threshold.filter;
            // A requirer waiting on the battlefield counts itself when it
            // matches its own filter ("if you control three or more
            // artifacts" on an artifact): one piece fewer to find.
            const selfCounts =
                home === "battlefield" && permanentCardMatches(def, filter);
            const pieces = threshold.atLeast - (selfCounts ? 1 : 0);
            out.push({
                requirerId,
                slots: [
                    self(requirerId, home),
                    {
                        accepts: idsMatching(distinct, defs, (d) =>
                            permanentCardMatches(d, filter)
                        ),
                        copies: pieces,
                        zone: "battlefield",
                    },
                ],
            });
        }

        const asks = capabilityAsks(def, admitted);
        for (let i = 0; i < asks.length; i++) {
            const { capability, from, suppliedIn } = asks[i];
            const accepts = idsMatching(distinct, defs, (d) =>
                capabilitiesOf(d).meets.includes(capability)
            );
            const isGoalCard = GRAVEYARD_GOALS.get(capability);
            out.push({
                requirerId,
                slots: [
                    self(requirerId, from),
                    {
                        accepts,
                        copies: 1,
                        zone:
                            suppliedIn === WHERE_IT_WORKS
                                ? meetingHomes(accepts, defs, capability)
                                : suppliedIn,
                        ...(isGoalCard && suppliedIn === "graveyard"
                            ? {
                                  goal: {
                                      metBy: idsMatching(
                                          distinct,
                                          defs,
                                          isGoalCard
                                      ),
                                      reusable: new Set(
                                          accepts.filter((id) =>
                                              worksFromGraveyard(
                                                  defs.get(id)!,
                                                  capability
                                              )
                                          )
                                      ),
                                  },
                              }
                            : {}),
                    },
                ],
            });
        }
    }
    return out;
}

/** Where each card meeting `capability` supplies it from. */
function meetingHomes(
    ids: readonly string[],
    defs: ReadonlyMap<string, ExpandedCardDefinition>,
    capability: string
): Map<string, SupplyZone> {
    const out = new Map<string, SupplyZone>();
    for (let i = 0; i < ids.length; i++) {
        const { meets, homes } = capabilitiesOf(defs.get(ids[i])!);
        const home = homes[meets.indexOf(capability)];
        out.set(ids[i], home ?? "battlefield");
    }
    return out;
}

/** The definitions of a list's card ids, in list order; an id the catalogue
 *  does not hold is left out. */
function definitionsOf(
    list: readonly string[]
): Map<string, ExpandedCardDefinition> {
    const defs = new Map<string, ExpandedCardDefinition>();
    for (let i = 0; i < list.length; i++) {
        if (defs.has(list[i])) continue;
        const def = tryGetDefinition(list[i]);
        if (def) defs.set(list[i], def);
    }
    return defs;
}

/** Per list, and good only for the admitted rows it was derived under. */
const requirementCache = new WeakMap<
    readonly string[],
    { admitted: Admitted; requirements: Requirement[] }
>();

function requirementsOf(list: readonly string[]): Requirement[] {
    const admitted = columnLayout().capabilityIndex;
    let cached = requirementCache.get(list);
    if (!cached || cached.admitted !== admitted) {
        cached = { admitted, requirements: deriveRequirements(list, admitted) };
        requirementCache.set(list, cached);
    }
    return cached.requirements;
}

/** The requirement shapes `def` carries in the list `list`, read or not —
 *  the census of what this family can and cannot see. A shape is named once
 *  per card. */
export function requirementShapes(
    def: ExpandedCardDefinition,
    list: readonly string[]
): RequirementShape[] {
    const shapes = new Set<RequirementShape>();
    const defs = definitionsOf(list);
    defs.set(def.id, def);
    const readable = list.filter((id) => defs.has(id));
    if (!readable.includes(def.id)) readable.push(def.id);
    const activated = def.activatedAbilities ?? [];
    for (let i = 0; i < activated.length; i++) {
        const ability = activated[i];
        if (ability.manaAmount) {
            const read = manaAmountSlots(def.id, ability, readable, defs);
            if (read === "unread") shapes.add("unread.manaAmount");
            else if (read !== "none") shapes.add("read.manaAmount");
        }
        if (ability.canActivate) shapes.add("unread.canActivate");
    }
    if (def.castCondition?.kind === "control") {
        shapes.add("read.castCondition");
    }
    const thresholds = scriptThresholds(def);
    for (let i = 0; i < thresholds.length; i++) {
        const threshold = thresholds[i].threshold;
        shapes.add(
            threshold.zone === "battlefield" && threshold.mine
                ? "read.scriptCount"
                : "unread.scriptCountOtherZone"
        );
    }
    if (capabilityAsks(def, columnLayout().capabilityIndex).length > 0) {
        shapes.add("read.capability");
    }
    if (def.alternativeCosts?.some((alt) => alt.condition !== undefined)) {
        shapes.add("unread.alternativeCostCondition");
    }
    const modeSites = [
        def,
        ...(def.activatedAbilities ?? []),
        ...(def.triggeredAbilities ?? []),
    ];
    if (modeSites.some((site) => site.modeSelection?.when !== undefined)) {
        shapes.add("unread.modeCountCondition");
    }
    if ((def.triggeredAbilities ?? []).some((t) => t.interveningIf)) {
        shapes.add("unread.interveningIf");
    }
    if (
        (def.staticEffects ?? []).some(
            (effect) =>
                typeof (effect as { condition?: unknown }).condition ===
                "function"
        )
    ) {
        shapes.add("unread.staticCondition");
    }
    if (def.entersTappedUnless) shapes.add("unread.entersTappedUnless");
    return [...shapes];
}

// ---------------------------------------------------------------------------
// Reading a position against them
// ---------------------------------------------------------------------------

/** Where the seat's copies of each card id are, read from public zones and,
 *  for the observer's own seat, its hand. On the other seat `hand` is empty
 *  and `library` is the whole unseen set. */
type Copies = {
    battlefield: Map<string, number>;
    hand: Map<string, number>;
    graveyard: Map<string, number>;
    library: Map<string, number>;
};

function bump(map: Map<string, number>, id: string): void {
    map.set(id, (map.get(id) ?? 0) + 1);
}

function cardIdOf(card: { card: unknown }): string {
    return String((card.card as { id?: string } | undefined)?.id ?? "");
}

function copiesOf(
    state: GameState,
    seat: PlayerState,
    list: readonly string[],
    observerId: string
): Copies {
    const copies: Copies = {
        battlefield: new Map(),
        hand: new Map(),
        graveyard: new Map(),
        library: new Map(),
    };
    for (let i = 0; i < seat.battlefield.length; i++) {
        const card = seat.battlefield[i];
        if (!card.faceDown) bump(copies.battlefield, cardIdOf(card));
    }
    for (let i = 0; i < seat.graveyard.length; i++) {
        bump(copies.graveyard, cardIdOf(seat.graveyard[i]));
    }
    // The decklist minus every copy the observer accounts for in a public
    // zone is the hand plus the library.
    const unseen = new Map<string, number>();
    const remainder = unseenRemainder(state, seat, list, observerId);
    for (let i = 0; i < remainder.length; i++) bump(unseen, remainder[i]);
    if (seat.id !== observerId) {
        // The other seat: its hand is never read, and every unseen copy
        // costs what a library copy costs (ADR 0192, Amendment VI).
        copies.library = unseen;
        return copies;
    }
    for (let i = 0; i < seat.hand.length; i++) {
        bump(copies.hand, cardIdOf(seat.hand[i]));
    }
    // The seat's own face-down cards are not in its library, though no
    // OBSERVER could subtract them: the seat knows what it put face down.
    const ownFaceDown = new Map<string, number>();
    for (let p = 0; p < state.players.length; p++) {
        const player = state.players[p];
        const zones = [player.battlefield, player.exile];
        for (let z = 0; z < zones.length; z++) {
            const zone = zones[z];
            for (let i = 0; i < zone.length; i++) {
                const c = zone[i];
                if (c.ownerId !== seat.id) continue;
                if (c.faceDown === true || isFaceDownExile(c)) {
                    bump(ownFaceDown, cardIdOf(c));
                }
            }
        }
    }
    unseen.forEach((n, id) => {
        const left =
            n - (copies.hand.get(id) ?? 0) - (ownFaceDown.get(id) ?? 0);
        if (left > 0) copies.library.set(id, left);
    });
    return copies;
}

/** The zone moves from each zone to the one a slot's cards have to be in;
 *  null where a copy does not serve the slot. */
const STEP_COST: Record<SupplyZone, Record<keyof Copies, number | null>> = {
    battlefield: { battlefield: 0, hand: 1, graveyard: null, library: 2 },
    hand: { battlefield: null, hand: 0, graveyard: null, library: 1 },
    graveyard: { battlefield: 1, hand: 1, graveyard: 0, library: 2 },
    // A cheat from library (Tinker, Natural Order) finds its provider where
    // it sits; a drawn or played copy no longer serves it.
    library: { battlefield: null, hand: null, graveyard: null, library: 0 },
};

/** What a copy of `id` in `zone` costs the slot, or null when it serves
 *  nothing there. */
function stepCost(slot: Slot, id: string, zone: keyof Copies): number | null {
    if (slot.goal && zone === "graveyard") {
        // The card that meets the goal is looked for first (`distanceOf`):
        // an enabler lying here is one more use away, or spent.
        return slot.goal.reusable.has(id) ? 1 : null;
    }
    const home = typeof slot.zone === "string" ? slot.zone : slot.zone.get(id)!;
    return STEP_COST[home][zone];
}

const ZONES: readonly (keyof Copies)[] = [
    "battlefield",
    "hand",
    "graveyard",
    "library",
];

type Distance = {
    /** Null when some slot cannot be filled. */
    readonly steps: number | null;
    /** The card ids taken from the library, per slot. */
    readonly fromLibrary: readonly ReadonlySet<string>[];
};

function distanceOf(requirement: Requirement, copies: Copies): Distance {
    const used = new Map<string, number>();
    const usedKey = (zone: string, id: string): string => `${zone}\u0000${id}`;
    let steps = 0;
    const fromLibrary: Set<string>[] = [];
    for (let s = 0; s < requirement.slots.length; s++) {
        const slot = requirement.slots[s];
        const fetched = new Set<string>();
        if (slot.goal?.metBy.some((id) => copies.graveyard.has(id))) {
            fromLibrary.push(fetched);
            continue;
        }
        for (let n = 0; n < slot.copies; n++) {
            let best: { zone: keyof Copies; id: string; cost: number } | null =
                null;
            for (let z = 0; z < ZONES.length; z++) {
                const zone = ZONES[z];
                for (let a = 0; a < slot.accepts.length; a++) {
                    const id = slot.accepts[a];
                    const cost = stepCost(slot, id, zone);
                    if (cost === null || (best && best.cost <= cost)) continue;
                    const have = copies[zone].get(id) ?? 0;
                    if (have - (used.get(usedKey(zone, id)) ?? 0) > 0) {
                        best = { zone, id, cost };
                    }
                }
            }
            if (!best) return { steps: null, fromLibrary };
            const key = usedKey(best.zone, best.id);
            used.set(key, (used.get(key) ?? 0) + 1);
            steps += best.cost;
            if (best.zone === "library") fetched.add(best.id);
        }
        fromLibrary.push(fetched);
    }
    return { steps, fromLibrary };
}

/** One search effect the seat can use. */
type Search = {
    readonly filter: EffectCardFilter;
    readonly payable: boolean;
    /** What the site's "sacrifice a <filter>" cost could take, so a ceiling
     *  reading the sacrificed permanent (CR 608.2h) is bounded by the board. */
    readonly sacrificeCandidates?: readonly SacrificeCandidateRead[];
};

function searchFiltersOf(
    scripts: readonly (readonly EffectOp[])[]
): EffectCardFilter[] {
    const out: EffectCardFilter[] = [];
    eachOp(scripts, (op) => {
        if (
            op.op === "choice" &&
            op.kind === "search-library" &&
            op.player === "controller" &&
            (op.zone === undefined || op.zone === "library")
        ) {
            out.push((op as { filter?: EffectCardFilter }).filter ?? {});
        }
    });
    return out;
}

function searchesOf(
    state: GameState,
    seat: PlayerState,
    now: ManaUnits,
    readsHand: boolean
): Search[] {
    const out: Search[] = [];
    const life = seat.life;
    const push = (
        scripts: (readonly EffectOp[])[],
        cost: ManaCost | undefined,
        untapped: boolean,
        sacrificeFilter?: PermanentFilter
    ): void => {
        const filters = searchFiltersOf(scripts);
        if (filters.length === 0) return;
        const payable = untapped && canPayCost(now, cost, { life });
        const sacrificeCandidates = sacrificeFilter
            ? sacrificeCandidateReads(state, seat.id, sacrificeFilter)
            : undefined;
        for (let i = 0; i < filters.length; i++) {
            out.push({
                filter: filters[i],
                payable,
                ...(sacrificeCandidates ? { sacrificeCandidates } : {}),
            });
        }
    };
    // The other seat's hand is never read: only a search on a permanent it
    // controls is counted.
    const hand = readsHand ? seat.hand : [];
    for (let h = 0; h < hand.length; h++) {
        const def = tryGetDefinition(cardIdOf(hand[h]));
        if (!def) continue;
        if (!def.types.includes("Land")) {
            push(
                siteScripts(def),
                def.manaCost,
                true,
                def.additionalCosts?.sacrificeFilter
            );
        }
        const activated = def.activatedAbilities ?? [];
        for (let i = 0; i < activated.length; i++) {
            const ability = activated[i];
            if (!ability.activateFromHand) continue;
            push(
                siteScripts(ability),
                ability.cost.mana,
                !ability.cost.tap,
                ability.cost.sacrificeFilter
            );
        }
    }
    for (let b = 0; b < seat.battlefield.length; b++) {
        const card = seat.battlefield[b];
        if (card.faceDown) continue;
        const def = tryGetDefinition(cardIdOf(card));
        if (!def) continue;
        const activated = def.activatedAbilities ?? [];
        for (let i = 0; i < activated.length; i++) {
            const ability = activated[i];
            if (ability.activateFromHand) continue;
            // CR 302.6 — a creature's {T} ability can't be activated unless
            // it has been under its controller's control since their most
            // recent turn began; any {T} needs the permanent untapped.
            push(
                siteScripts(ability),
                ability.cost.mana,
                !(
                    ability.cost.tap &&
                    (card.isTapped || isTapLockedBySummoningSickness(card))
                ),
                ability.cost.sacrificeFilter
            );
        }
    }
    return out;
}

function findsOf(search: Search, library: ReadonlyMap<string, number>) {
    const finds: string[] = [];
    library.forEach((_n, id) => {
        const def = tryGetDefinition(id);
        if (
            def &&
            definitionMatchesFilter(
                def,
                search.filter,
                "hand",
                search.sacrificeCandidates
            )
        ) {
            finds.push(id);
        }
    });
    return finds;
}

const FAR = 4;

/**
 * The deck-relative distance measures of `seat`, read by `observerId`, keyed
 * by `NEED_MEASURES` position. `list` is `seat`'s decklist (its Deck
 * Knowledge); with no list there is nothing to read and every measure is
 * zero. `now` is the mana the seat can pay with right now. `seat` is the
 * observer's own (`self`) or the other one (`opp`): what each reads is the
 * header's WHAT EACH SIDE READS.
 *
 * `distanceMin` is zero in three positions — every requirement met, none
 * reachable, none stated — which `met`, `unreachable` and `requirements`
 * tell apart.
 */
export function deckNeedMeasures(
    state: GameState,
    seat: PlayerState,
    list: readonly string[] | undefined,
    now: ManaUnits,
    observerId: string
): Map<NeedMeasure, number> {
    const out = new Map<NeedMeasure, number>();
    if (!list || list.length === 0) return out;
    const add = (measure: NeedMeasure, by: number): void => {
        if (by !== 0) out.set(measure, (out.get(measure) ?? 0) + by);
    };

    const copies = copiesOf(state, seat, list, observerId);
    const searches = searchesOf(state, seat, now, seat.id === observerId);
    const finds = searches.map((search) => findsOf(search, copies.library));
    const findSets = finds.map((ids) => new Set(ids));
    const searchIds = new Set<string>();
    copies.library.forEach((_n, id) => {
        const def = tryGetDefinition(id);
        if (def && searchesOfDefinition(def)) searchIds.add(id);
    });

    const requirements = requirementsOf(list);
    add("requirements", requirements.length);
    let closest: number | null = null;
    const pieceIds = new Set<string>();
    for (let r = 0; r < requirements.length; r++) {
        const requirement = requirements[r];
        const { steps, fromLibrary } = distanceOf(requirement, copies);
        if (steps === null) {
            add("unreachable", 1);
            continue;
        }
        if (steps === 0) {
            add("met", 1);
            continue;
        }
        closest = closest === null ? steps : Math.min(closest, steps);
        add(
            steps >= FAR ? "distanceFar" : (`distance${steps}` as NeedMeasure),
            1
        );
        // A slot that had to come from the library is a slot a find of the
        // same slot can shorten.
        let fetchable = false;
        let fetchableNow = false;
        for (let s = 0; s < requirement.slots.length; s++) {
            if (fromLibrary[s].size === 0) continue;
            const accepts = requirement.slots[s].accepts;
            for (let a = 0; a < accepts.length; a++) {
                const id = accepts[a];
                if (!copies.library.has(id)) continue;
                pieceIds.add(id);
                for (let k = 0; k < searches.length; k++) {
                    if (!findSets[k].has(id)) continue;
                    fetchable = true;
                    if (searches[k].payable) fetchableNow = true;
                }
            }
        }
        add("fetchable", fetchable ? 1 : 0);
        add("fetchableNow", fetchableNow ? 1 : 0);
    }
    add("distanceMin", closest ?? 0);

    add("searches", searches.length);
    let findsManaValueMax = 0;
    for (let k = 0; k < searches.length; k++) {
        add("searchesPayable", searches[k].payable ? 1 : 0);
        let piece = false;
        let search = false;
        for (let f = 0; f < finds[k].length; f++) {
            const id = finds[k][f];
            if (pieceIds.has(id)) piece = true;
            if (searchIds.has(id)) search = true;
            const def = tryGetDefinition(id);
            if (def) {
                findsManaValueMax = Math.max(
                    findsManaValueMax,
                    manaValue(def.manaCost)
                );
            }
        }
        add("findsPiece", piece ? 1 : 0);
        add("findsSearch", search ? 1 : 0);
    }
    add("findsManaValueMax", findsManaValueMax);
    return out;
}

/** Whether a card carries a search of its controller's library anywhere a
 *  seat could use it. */
function searchesOfDefinition(def: CardDefinition): boolean {
    if (searchFiltersOf(siteScripts(def)).length > 0) return true;
    return (def.activatedAbilities ?? []).some(
        (ability) => searchFiltersOf(siteScripts(ability)).length > 0
    );
}

// ---------------------------------------------------------------------------
// The Evaluation's reading: a board-conditional mana source's shortfall
// ---------------------------------------------------------------------------

/** Per (requirer, the seat's own cards): the slots of its mana ability, the
 *  minimal set `manaAmountSlots` cuts. The seat's cards rarely change inside
 *  one search, so the key hits. */
const shortfallSlotCache = new Map<string, Slot[] | "none" | "unread">();
const SHORTFALL_CACHE_LIMIT = 512;

function shortfallSlots(
    requirerId: string,
    ability: ActivatedAbility,
    abilityIndex: number,
    own: readonly string[]
): Slot[] | "none" | "unread" {
    const counts = new Map<string, number>();
    for (let i = 0; i < own.length; i++) bump(counts, own[i]);
    const ids = [...counts.keys()].sort();
    let key = `${requirerId}#${abilityIndex}`;
    for (let i = 0; i < ids.length; i++) {
        key += `\u0000${ids[i]}*${counts.get(ids[i])}`;
    }
    const hit = shortfallSlotCache.get(key);
    if (hit) return hit;
    const slots = manaAmountSlots(requirerId, ability, own, definitionsOf(own));
    if (shortfallSlotCache.size >= SHORTFALL_CACHE_LIMIT) {
        shortfallSlotCache.clear();
    }
    shortfallSlotCache.set(key, slots);
    return slots;
}

/** The search filters `seat` holds: on a nonland card in its hand, an
 *  ability activated from its hand, an ability of a permanent it controls.
 *  Whether it can pay for them now is not asked: this is what the seat can
 *  STILL fetch, on this turn or a later one. */
function heldSearchFilters(seat: PlayerState): EffectCardFilter[] {
    const out: EffectCardFilter[] = [];
    for (let h = 0; h < seat.hand.length; h++) {
        const def = tryGetDefinition(cardIdOf(seat.hand[h]));
        if (!def) continue;
        if (!def.types.includes("Land")) {
            out.push(...searchFiltersOf(siteScripts(def)));
        }
        const fromHand = def.activatedAbilities ?? [];
        for (let i = 0; i < fromHand.length; i++) {
            if (fromHand[i].activateFromHand) {
                out.push(...searchFiltersOf(siteScripts(fromHand[i])));
            }
        }
    }
    for (let b = 0; b < seat.battlefield.length; b++) {
        const card = seat.battlefield[b];
        if (card.faceDown) continue;
        const def = tryGetDefinition(cardIdOf(card));
        if (!def) continue;
        const onBoard = def.activatedAbilities ?? [];
        for (let i = 0; i < onBoard.length; i++) {
            if (!onBoard[i].activateFromHand) {
                out.push(...searchFiltersOf(siteScripts(onBoard[i])));
            }
        }
    }
    return out;
}

/** Per card id: whether a mana ability of the card reads a `manaAmount`
 *  closure. Definitions do not change, so the answer is kept. */
const readsBoardForMana = new Map<string, boolean>();

/**
 * The mana `seat`'s board-conditional mana sources are still short of, each
 * unit discounted by `decay` per zone move between the missing pieces and the
 * battlefield — the Evaluation's reading of "one tutor away from the set"
 * (ADR 0186, Decision 3: a multi-turn intention is carried by the value of
 * the positions on the way).
 *
 * A source is a permanent on `seat`'s battlefield with a `manaAmount` mana
 * ability that yields less than its full `manaProduced` on this board. Its
 * missing pieces are the minimal set `manaAmountSlots` cuts from the seat's
 * own cards (battlefield, hand, library: every zone a piece can still come
 * from), and each copy is filled from the cheapest zone, each copy used
 * once: on the battlefield 0, in hand 1 (played), in the library 2 (drawn,
 * then played) — or 1 when a search the seat holds finds it, each search
 * used once, since the search is what the draw would have been. A source
 * whose pieces no copy can supply adds nothing.
 *
 * The library is read as the multiset it holds, never its order: the seat
 * knows its own decklist, and what is left of it is that list minus what it
 * has seen. A card whose definition cannot be read (a hidden placeholder)
 * supplies nothing.
 */
export function boardConditionalManaShortfall(
    seat: PlayerState,
    decay: number
): number {
    let sources: { card: CardInstanceState; def: CardDefinition }[] | null =
        null;
    for (let b = 0; b < seat.battlefield.length; b++) {
        const card = seat.battlefield[b];
        if (card.faceDown) continue;
        const id = cardIdOf(card);
        let reads = readsBoardForMana.get(id);
        if (reads === undefined) {
            reads = !!tryGetDefinition(id)?.activatedAbilities?.some(
                (a) => a.manaAmount
            );
            readsBoardForMana.set(id, reads);
        }
        if (!reads) continue;
        (sources ??= []).push({ card, def: tryGetDefinition(id)! });
    }
    if (!sources) return 0;

    const onBoard = new Map<string, number>();
    const inHand = new Map<string, number>();
    const inLibrary = new Map<string, number>();
    const own: string[] = [];
    const count = (
        zone: readonly CardInstanceState[],
        into: Map<string, number>
    ) => {
        for (let i = 0; i < zone.length; i++) {
            const card = zone[i];
            if (card.faceDown) continue;
            const id = cardIdOf(card);
            if (!id || !tryGetDefinition(id)) continue;
            bump(into, id);
            own.push(id);
        }
    };
    count(seat.battlefield, onBoard);
    count(seat.hand, inHand);
    count(seat.library, inLibrary);
    let filters: EffectCardFilter[] | null = null;

    let total = 0;
    for (let s = 0; s < sources.length; s++) {
        const { card, def } = sources[s];
        const sourceId = cardIdOf(card);
        const abilities = def.activatedAbilities ?? [];
        for (let a = 0; a < abilities.length; a++) {
            const ability = abilities[a];
            if (!ability.manaAmount) continue;
            const full = manaTotal(ability.manaProduced);
            let now: number;
            try {
                now = manaTotal(
                    ability.manaAmount(card as never, seat.battlefield as never)
                );
            } catch {
                continue;
            }
            if (now >= full) continue;
            const slots = shortfallSlots(sourceId, ability, a, own);
            if (slots === "none" || slots === "unread") continue;
            const steps = shortfallSteps(
                slots,
                sourceId,
                onBoard,
                inHand,
                inLibrary,
                seat.library.length,
                (filters ??= heldSearchFilters(seat))
            );
            if (steps === null) continue;
            total += (full - now) * Math.pow(decay, steps);
        }
    }
    return total;
}

/** The steps the missing pieces of `slots` are away, the source's own copy
 *  on the battlefield taken out first; null when a slot cannot be filled.
 *
 *  A piece in hand is one step (it is played). A piece in the library is one
 *  step when a search the seat holds finds it (searched, then played), else
 *  one plus the draws its first copy is expected to take — `(n + 1) / (k +
 *  1)` with `k` copies left among the library's `n` cards — so the last copy
 *  of a piece is further off than one of four. Searches go to the library
 *  pieces that would take the most draws, each search used once. */
function shortfallSteps(
    slots: readonly Slot[],
    sourceId: string,
    onBoard: ReadonlyMap<string, number>,
    inHand: ReadonlyMap<string, number>,
    inLibrary: ReadonlyMap<string, number>,
    librarySize: number,
    filters: readonly EffectCardFilter[]
): number | null {
    const board = new Map(onBoard);
    board.set(sourceId, (board.get(sourceId) ?? 0) - 1);
    const hand = new Map(inHand);
    const library = new Map(inLibrary);
    const take = (zone: Map<string, number>, id: string): boolean => {
        const n = zone.get(id) ?? 0;
        if (n <= 0) return false;
        zone.set(id, n - 1);
        return true;
    };
    let steps = 0;
    const drawn: { id: string; draws: number }[] = [];
    for (let s = 0; s < slots.length; s++) {
        const slot = slots[s];
        for (let n = 0; n < slot.copies; n++) {
            if (slot.accepts.some((id) => take(board, id))) continue;
            if (slot.accepts.some((id) => take(hand, id))) {
                steps += 1;
                continue;
            }
            let left = 0;
            for (let a = 0; a < slot.accepts.length; a++) {
                left += library.get(slot.accepts[a]) ?? 0;
            }
            const id = slot.accepts.find((x) => (library.get(x) ?? 0) > 0);
            if (id === undefined) return null;
            take(library, id);
            drawn.push({ id, draws: (librarySize + 1) / (left + 1) });
        }
    }
    drawn.sort((a, b) => b.draws - a.draws);
    const searchUsed = filters.map(() => false);
    for (let d = 0; d < drawn.length; d++) {
        const def = tryGetDefinition(drawn[d].id);
        const k = def
            ? filters.findIndex(
                  (filter, i) =>
                      !searchUsed[i] &&
                      definitionMatchesFilter(def, filter, "hand")
              )
            : -1;
        if (k >= 0) searchUsed[k] = true;
        steps += k >= 0 ? 1 : 1 + drawn[d].draws;
    }
    return steps;
}
