// `in-graveyard` (Capability Registry, a family of ADR 0192 Amendment I,
// point 4): the goal is a card of a kind in its controller's graveyard. Its
// variants are filters on that card — any card, land cards, creature cards
// (`CAPABILITY_FAMILIES`) — and one rule per role reads them all.
//
// ENABLER — a card that can put a card into its controller's graveyard, by
// any means (Amendment I, point 2). Each means yields the filter of the cards
// it can move; the card enables every variant whose kind passes one of them
// (`variantPasses`): a mill lets every variant through, a discard of creature
// cards the creature variant (and the any-card one: a creature card is a
// card), a land that sacrifices itself the land variant.
//
//   * From the battlefield: a card that spends itself as the cost of an
//     ability of its own (a fetch land that sacrifices itself, CR 701.21;
//     cycling, CR 702.29a; a land also by its script) — its own card types
//     pass — or a sacrifice of its
//     controller's permanents whose filter lets the kind through ("a
//     permanent": Claws of Gix). A cost of an ability, its own or one it
//     grants, or of the spell, a kicker, a flashback cost, a retrace
//     cost (retrace discards a land card, CR 702.81a), an upkeep cost
//     that accumulates, a choice as it enters, a choice or a payment in its
//     script, asked of its controller, of every
//     player (Tremble) or offered to whoever controls the permanent it targets
//     (Chain of Vapor); one paid to avoid a drawback (Minion of Leshrac), or
//     one of its controller's an opponent picks (Demonic Hordes). Or every
//     land its controller has destroyed (Armageddon), or lands they choose
//     (Sundering Titan).
//   * From hand: a discard, as a cost or as an effect, of a card its
//     controller chooses, of their whole hand, or asked of every player
//     (Faithless Looting, Mind Over Matter, Wheel of Fortune).
//   * From the library: a search into the graveyard (Entomb), or cards off the
//     top (CR 701.17a): a mill, a surveil (CR 701.25a), an explore (CR 701.44a,
//     a nonland card only), a manifest dread, what a look, a dig or a reveal
//     does not keep, a pile — its controller's library, every player's, or a
//     target player's when they may be the target (Thought Scour).
//
// HOW MUCH (Amendment I, point 6; `CAPABILITY_QUANTITIES`). Each means
// carries how many cards it moves, whether its controller chooses them and
// whether it moves them again; an enabler gives a variant the most cards one
// of its means passing that variant moves, and is chosen (repeatable) when
// any such means is. A card chosen as a cost — a sacrifice, a discard, a
// search, the card itself — is chosen; the top of the library, a random
// discard, a whole hand, a sweep and an opponent's pick are not. A spell, a
// cost to cast it, a choice as it enters, an enters trigger and an ability
// that spends its own card act once; another ability, a trigger that keeps
// firing, a cumulative upkeep, a granted ability and retrace act again. A
// count computed in play (X, a whole hand, a mill repeated while a condition
// holds, a reveal until a card is found, every land) is reported unread and
// counts nothing, as `go-wide`'s tokens are.
//
// Three limits (Amendment I, point 3, as Amendment IV amends it): the card
// does it itself, the kind can be the card moved (a discard of creature cards
// puts no land there), and it happens on its controller's side. A sacrifice
// or a mill its controller makes to avoid a drawback counts (an upkeep
// payment, damage: Lord of the Pit, Deep Spawn's two cards), and so does a
// land of theirs an opponent picks (Demonic Hordes): the card still goes to
// its controller's graveyard. Not the drawback itself, the card lost for not
// paying (Rupture Spire, Deep Spawn), nor one paid as a tax on casting or
// attacking (Drought); one land type destroyed (Boil), or one target (Stone
// Rain, Misguided Rage), is aimed at an opponent, and so is a discard asked
// of a target player.
//
// PAYOFF — the variant the card's own text checks (Amendment I, point 1).
//
//   * Land cards: a card that counts the land cards in a graveyard (an amount
//     of its script, or the amount or condition of a static effect, as data),
//     returns them by a choice, a target or a sweep whose filter names lands
//     (Life from the Loam, Splendid Reclamation), pays with them, enters as a
//     copy of one, plays lands from its controller's graveyard (a permission,
//     CR 305.1 + ADR 0093, or an Op granting one), or triggers on a land going
//     there (a `left-to-graveyard` or `graveyard-entry` head over lands).
//   * Any card: a cost that exiles cards from its controller's graveyard
//     (delve, CR 702.66; escape, CR 702.138; an "exile N cards from your
//     graveyard" cost, evidence collected, CR 701.59a), a spell that costs
//     less for each card there (Tolarian Terror), or an amount or a condition
//     counting cards there (threshold's seven, on a static, an activated
//     ability or a trigger); or a card taken back or used from there — returned
//     to hand, chosen or at random (Regrowth), to the battlefield or on top of the library, cast
//     or given flashback (Snapcaster Mage). A card of any graveyard it only
//     exiles is graveyard hate, no payoff.
//   * Creature cards: the same cost, count or return, of creature cards only
//     (Raise Dead; Animate Dead, which enables the cheat with it).
//
// A count or cost of another kind of card (artifact cards) has no variant of
// its own: the any-card variant is the one whose filter lets it through. A
// static effect whose amount or condition is a closure is unread: nothing
// says what it counts.

import {
    familyVariantFilters,
    type CapabilityVariantFilter,
} from "../../../../cards/capabilityRegistry";
import type { CompiledStaticEffect } from "../../../../cards/compiledStatics";
import type { ExpandedCardDefinition } from "../../../../cards/types";
import type {
    CapabilityAsk,
    CapabilityRule,
    EnablerQuantities,
    FamilyMeetsReading,
    FamilyNeedsReading,
    UnreadShape,
} from "../types";
import {
    asList,
    cardCanAnswer,
    costSpendsItself,
    countsCreaturesBuriedThisTurn,
    countsIn,
    countsOwn,
    destroysChosenLands,
    fields,
    filtersLands,
    grantedSacrificeCostsOf,
    graveyardCastCosts,
    graveyardConditions,
    graveyardCostReduction,
    graveyardGuises,
    graveyardPicks,
    graveyardReturns,
    graveyardSearchesOf,
    hasKeyword,
    hasType,
    landCanAnswer,
    linkedReturnsOf,
    namesLand,
    offeredSacrificesOf,
    onlyType,
    opponentPickedSacrificesOf,
    ownDiscardSourcesOf,
    ownMillsOf,
    ownSacrificesOf,
    sharedSacrificesOf,
    scriptSpendsItself,
    staticReadsOf,
    sweepsOwnLands,
    typeCanAnswer,
} from "./reads";
import {
    grantedAbilitySitesOf,
    grantedSitesOf,
    scriptedSitesOf,
    tokenSitesOf,
    type ScriptedSite,
} from "./sites";

const FAMILY = "in-graveyard";

/** The family's variants, as the registry declares them: id and filter. */
const VARIANTS = familyVariantFilters(FAMILY);

/** A land card: what a land-only means moves. */
const LAND_CARD = { type: "Land" };

/** One means of putting cards into the controller's graveyard: what it
 *  moves and how much, where it sits on the card, and whether it does it
 *  again. */
interface GraveyardMove {
    readonly filter: unknown;
    readonly cards: number | null;
    readonly chosen: boolean;
    readonly repeatable: boolean;
    readonly site: string;
}

/** Whether the means at `site` acts again: an ability whose cost does not
 *  spend its own card, a trigger that fires while the card stays in play, a
 *  granted ability, a cumulative upkeep — never the spell, a cost to cast
 *  it, a choice as it enters or an enters trigger. */
function siteRepeats(
    def: ExpandedCardDefinition,
    sites: readonly ScriptedSite[],
    site: string
): boolean {
    if (site === "cumulativeUpkeep" || site.startsWith("grantTemplates")) {
        return true;
    }
    if (site.startsWith("activatedAbilities")) {
        const at = Number(site.slice(site.indexOf("[") + 1, -1));
        const ability = (def.activatedAbilities ?? [])[at];
        return ability !== undefined && !abilitySpendsItself(ability.cost);
    }
    if (site.startsWith("triggeredAbilities")) {
        const trigger = sites.find((s) => s.site === site);
        return (
            trigger !== undefined &&
            trigger.suppliesFrom !== "hand" &&
            !headActsOnce(trigger.head)
        );
    }
    return false;
}

/** The heads on the card's own arrival or departure (CR 603.6a, 603.6c): it
 *  passes that way once. */
const OWN_PASSAGE_KINDS: ReadonlySet<string> = new Set([
    "entered",
    "died",
    "left",
    "sacrificed",
    "left-to-graveyard",
    "graveyard-entry",
]);
const ARRIVAL_OR_DEPARTURE_KINDS: ReadonlySet<string> = new Set([
    "enters-or-leaves",
    "enters-or-sacrificed",
]);

/** Whether a Trigger Head fires only on the card's own arrival or
 *  departure — every head of a union so. */
function headActsOnce(head: ScriptedSite["head"]): boolean {
    if (head === undefined) return false;
    const f = fields(head);
    if (f.kind === "union") {
        return asList(f.heads as unknown).every((member) =>
            headActsOnce(member as ScriptedSite["head"])
        );
    }
    if (ARRIVAL_OR_DEPARTURE_KINDS.has(f.kind as string)) return true;
    return OWN_PASSAGE_KINDS.has(f.kind as string) && f.scope === "self";
}

/** Whether an activation cost spends the card it is on (CR 701.21, 702.29a):
 *  sacrificed, discarded, exiled or returned to hand. */
function abilitySpendsItself(cost: {
    readonly sacrifice?: boolean;
    readonly discardThis?: boolean;
    readonly cyclingCost?: boolean;
    readonly exileThis?: boolean;
    readonly returnThisToHand?: boolean;
}): boolean {
    return (
        cost.sacrifice === true ||
        cost.discardThis === true ||
        cost.cyclingCost === true ||
        cost.exileThis === true ||
        cost.returnThisToHand === true
    );
}

/** Every means by which the card can put cards into its controller's
 *  graveyard, with what each moves and how much. */
function graveyardMovesOf(def: ExpandedCardDefinition): GraveyardMove[] {
    const sites = scriptedSitesOf(def);
    const out: GraveyardMove[] = [];
    const push = (
        site: string,
        moved: { filter: unknown; cards: number | null; chosen: boolean },
        repeatable = siteRepeats(def, sites, site)
    ): void => {
        out.push({ ...moved, site, repeatable });
    };
    // A land spends itself whenever its own text says so; any other card
    // only as a cost its controller chooses to pay — a trigger sacrificing
    // it (an Aura whose creature left, an end-step sacrifice) is a drawback.
    const spends = hasType(def, "Land")
        ? costSpendsItself(def) || scriptSpendsItself(sites)
        : costSpendsItself(def);
    if (def.types.length > 0 && spends) {
        const itself = { filter: { type: [...def.types] }, cards: 1 };
        push("self", { ...itself, chosen: true }, false);
    }
    // Retrace discards a land card each time the card is cast from the
    // graveyard (CR 702.81a), so it does it again.
    const retrace = { filter: LAND_CARD, cards: 1, chosen: true };
    if (hasKeyword(def, "retrace")) push("spell", retrace, true);
    if (def.grantsRetraceToOwnGraveyard !== undefined) {
        push("grantsRetraceToOwnGraveyard", retrace, true);
    }
    const own = ownSacrificesOf(def, sites);
    for (let i = 0; i < own.length; i++) {
        push(own[i].site, { ...own[i], chosen: true });
    }
    const shared = sharedSacrificesOf(sites);
    for (let i = 0; i < shared.length; i++) push(shared[i].site, shared[i]);
    const granted = grantedSacrificeCostsOf(def);
    for (let i = 0; i < granted.length; i++) {
        push("grantTemplates", granted[i]);
    }
    for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        const offered = offeredSacrificesOf(site);
        for (let o = 0; o < offered.length; o++) push(site.site, offered[o]);
        const picked = opponentPickedSacrificesOf(site);
        for (let o = 0; o < picked.length; o++) push(site.site, picked[o]);
        // Every land it has: how many is the board's.
        if (sweepsOwnLands(site.ops)) {
            push(site.site, { filter: LAND_CARD, cards: null, chosen: false });
        }
        if (destroysChosenLands(site.ops)) {
            push(site.site, { filter: LAND_CARD, cards: null, chosen: true });
        }
    }
    const milling = [
        ...sites,
        ...grantedAbilitySitesOf(def),
        ...sites.flatMap(tokenSitesOf),
    ];
    for (let i = 0; i < milling.length; i++) {
        const mills = ownMillsOf(milling[i]);
        for (let m = 0; m < mills.length; m++) {
            push(milling[i].site, mills[m]);
        }
    }
    const discards = ownDiscardSourcesOf(def, sites);
    for (let i = 0; i < discards.length; i++) {
        push(discards[i].site, discards[i]);
    }
    const searches = graveyardSearchesOf(sites);
    for (let i = 0; i < searches.length; i++) {
        push(searches[i].site, searches[i]);
    }
    return out;
}

/** Whether a card a means moves (`filter`) can be of the variant's kind. */
function variantPasses(
    variant: CapabilityVariantFilter,
    filter: unknown
): boolean {
    const types = variant.cardTypes;
    if (types === undefined) return cardCanAnswer(filter);
    return types.some((type) =>
        type === "Land" ? landCanAnswer(filter) : typeCanAnswer(filter, type)
    );
}

const COMPUTED_COUNT =
    "a count of cards computed in play: the cards quantity does not count it";

/** How much the means `passing` give one variant: the most cards one of them
 *  moves, and whether any is chosen, any repeatable. */
function quantitiesOf(passing: readonly GraveyardMove[]): EnablerQuantities {
    let cards = 0;
    let chosen = 0;
    let repeatable = 0;
    for (let i = 0; i < passing.length; i++) {
        const move = passing[i];
        cards = Math.max(cards, move.cards ?? 0);
        if (move.chosen) chosen = 1;
        if (move.repeatable) repeatable = 1;
    }
    return { cards, chosen, repeatable };
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const moves = graveyardMovesOf(def);
    const variants: string[] = [];
    const quantities: EnablerQuantities[] = [];
    const computed = new Set<string>();
    for (let v = 0; v < VARIANTS.length; v++) {
        const [variant, filter] = VARIANTS[v];
        const passing = moves.filter((move) =>
            variantPasses(filter, move.filter)
        );
        if (passing.length === 0) continue;
        variants.push(variant);
        quantities.push(quantitiesOf(passing));
        for (let i = 0; i < passing.length; i++) {
            if (passing[i].cards === null) computed.add(passing[i].site);
        }
    }
    const unread: UnreadShape[] = [...computed].map((site) => ({
        site,
        reason: COMPUTED_COUNT,
    }));
    return { variants, quantities, unread };
}

/** The variant a count or a cost of the cards `filter` passes checks: the
 *  one whose card types are the only ones it passes, else the variant of any
 *  card (an artifact-card count is fed by whatever lets artifacts through). */
function variantChecking(filter: unknown): string {
    for (let i = 0; i < VARIANTS.length; i++) {
        const [variant, { cardTypes }] = VARIANTS[i];
        if (cardTypes === undefined || cardTypes.length !== 1) continue;
        const only =
            cardTypes[0] === "Land"
                ? filtersLands(filter)
                : onlyType(filter, cardTypes[0]);
        if (only) return variant;
    }
    return VARIANTS.find(([, { cardTypes }]) => cardTypes === undefined)![0];
}

const ON_BATTLEFIELD: CapabilityAsk = {
    from: "battlefield",
    suppliedIn: "graveyard",
};

function headAsk(def: ExpandedCardDefinition): CapabilityAsk | null {
    const watches = (def.triggeredAbilities ?? []).some((ability) => {
        const head = ability.head;
        if (!head) return false;
        if (head.kind === "left-to-graveyard") {
            return filtersLands(head.filter);
        }
        if (head.kind === "graveyard-entry") {
            return (
                head.scope !== "self" &&
                head.graveyard !== "opponents" &&
                (head.cardTypes ?? []).length > 0 &&
                (head.cardTypes ?? []).every((t) => t === "Land")
            );
        }
        return false;
    });
    return watches ? ON_BATTLEFIELD : null;
}

/** The kinds of static amount or condition that count graveyard cards. */
const GRAVEYARD_COUNTS: ReadonlySet<unknown> = new Set([
    "graveyard-cards",
    "controller-graveyard-cards",
    "graveyard-count",
    "graveyard-card-types",
]);

/** Whether a static effect's amount, or the condition it exists under, counts
 *  land cards in a graveyard. */
function staticCountsLands(descriptor: CompiledStaticEffect): boolean {
    const { count, condition } = fields(descriptor);
    return [fields(count), fields(condition)].some(
        (read) => GRAVEYARD_COUNTS.has(read.kind) && filtersLands(read)
    );
}

/** Whether the script sweeps the land cards of its controller's graveyard,
 *  pays with them, or lets its controller play lands from there. */
function scriptUsesGraveyardLands(site: ScriptedSite): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        switch (f.op) {
            case "forEach": {
                const select = fields(f.select);
                return (
                    select.set === "graveyard" &&
                    countsOwn({
                        zone: select.set,
                        controller: select.controller,
                        filter: select.filter,
                    }) &&
                    namesLand(select.filter)
                );
            }
            case "mayPay":
                return (
                    f.player === "controller" &&
                    namesLand(fields(fields(f.cost).graveyard).filter)
                );
            case "grantGraveyardPlay":
                return (
                    f.player === "controller" &&
                    (f.actions === undefined ||
                        (f.actions as readonly string[]).includes("play-land"))
                );
            default:
                return false;
        }
    });
}

/** What a land-card payoff asks, or null when its text checks no land card
 *  in a graveyard. */
function landAsk(
    def: ExpandedCardDefinition,
    statics: readonly CompiledStaticEffect[]
): CapabilityAsk | null {
    const permission = def.graveyardPlayPermission;
    if (permission?.actions.includes("play-land")) return ON_BATTLEFIELD;
    const watched = headAsk(def);
    if (watched) return watched;
    const paysWithOne = (def.activatedAbilities ?? []).some(
        ({ cost }) => cost.exileFromGraveyard?.cardType === "Land"
    );
    if (paysWithOne || statics.some(staticCountsLands)) return ON_BATTLEFIELD;
    const copiesOne = (def.entersWith?.asEnters ?? []).some((entry) =>
        namesLand(fields(entry).fromGraveyard)
    );
    if (copiesOne) return { from: "hand", suppliedIn: "graveyard" };
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const reads =
            countsIn(site.ops).some(
                (read) =>
                    read.zone === "graveyard" &&
                    countsOwn(read) &&
                    filtersLands(read.filter)
            ) ||
            graveyardPicks(site).some(namesLand) ||
            scriptUsesGraveyardLands(site);
        if (reads) return { from: site.home, suppliedIn: "graveyard" };
    }
    return null;
}

/** A card cast from hand that spends or counts its graveyard. */
const FROM_HAND: CapabilityAsk = { from: "hand", suppliedIn: "graveyard" };

/** The variant of a cost's card type: `cardType` absent is any card. */
function variantOfType(cardType: string | undefined): string {
    return variantChecking(cardType === undefined ? {} : { type: cardType });
}

/** Each variant a graveyard-spending cost, a graveyard count, a condition or
 *  a permission to cast from there checks, with
 *  what it asks, in the order the card's fields are read: delve spends any
 *  card (CR 702.66a), and so does escape (CR 702.138a); a cost taking cards
 *  from the graveyard spends those of its type, a count those its filter
 *  passes. */
function countAsks(
    def: ExpandedCardDefinition,
    statics: readonly CompiledStaticEffect[]
): [string, CapabilityAsk][] {
    const out: [string, CapabilityAsk][] = [];
    const any = variantOfType(undefined);
    if (hasKeyword(def, "delve") || def.escape !== undefined) {
        out.push([any, FROM_HAND]);
    }
    const additional = def.additionalCosts?.exileFromGraveyard;
    if (additional !== undefined) {
        out.push([
            variantOfType(fields(additional).cardType as string),
            FROM_HAND,
        ]);
    }
    if (def.grantsEscapeToOwnGraveyard !== undefined) {
        out.push([any, ON_BATTLEFIELD]);
    }
    const castCosts = graveyardCastCosts(def);
    for (let i = 0; i < castCosts.length; i++) {
        out.push([variantChecking(castCosts[i]), FROM_HAND]);
    }
    const reduction = graveyardCostReduction(def);
    if (reduction !== undefined) {
        out.push([variantChecking(reduction), FROM_HAND]);
    }
    (def.entersWith?.asEnters ?? []).forEach((entry) => {
        const f = fields(entry);
        if (f.kind === "exileFromGraveyard") {
            out.push([variantChecking(f.filter), FROM_HAND]);
        }
    });
    const guises = graveyardGuises(def);
    for (let i = 0; i < guises.length; i++) {
        out.push([variantChecking(guises[i]), FROM_HAND]);
    }
    const permission = def.graveyardPlayPermission;
    if (permission?.actions.includes("cast")) {
        const { cardTypes } = permission;
        const castable = cardTypes === undefined ? {} : { type: cardTypes };
        out.push([variantChecking(castable), ON_BATTLEFIELD]);
    }
    const conditions = graveyardConditions(def);
    for (let i = 0; i < conditions.length; i++) {
        out.push([variantChecking(conditions[i]), ON_BATTLEFIELD]);
    }
    const abilityList = def.activatedAbilities ?? [];
    for (let abilityAt = 0; abilityAt < abilityList.length; abilityAt++) {
        const cost = abilityList[abilityAt].cost.exileFromGraveyard;
        if (cost !== undefined) {
            out.push([variantOfType(cost.cardType), ON_BATTLEFIELD]);
        }
    }
    for (let i = 0; i < statics.length; i++) {
        const { count, condition } = fields(statics[i]);
        const reads = [fields(count), fields(condition)];
        for (let r = 0; r < reads.length; r++) {
            if (GRAVEYARD_COUNTS.has(reads[r].kind)) {
                out.push([variantChecking(reads[r]), ON_BATTLEFIELD]);
            }
        }
    }
    const linked = linkedReturnsOf(scriptedSitesOf(def));
    for (let i = 0; i < linked.length; i++) {
        if (linked[i].from !== "graveyard") continue;
        out.push([
            variantChecking(linked[i].filter),
            { from: linked[i].site.home, suppliedIn: "graveyard" },
        ]);
    }
    const siteList = [...scriptedSitesOf(def), ...grantedSitesOf(def)];
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const counts = countsIn(site.ops);
        for (let c = 0; c < counts.length; c++) {
            const read = counts[c];
            if (read.zone === "graveyard" && countsOwn(read)) {
                out.push([
                    variantChecking(read.filter),
                    { from: site.home, suppliedIn: "graveyard" },
                ]);
            }
        }
        if (countsCreaturesBuriedThisTurn(site.ops)) {
            out.push([
                variantOfType("Creature"),
                { from: site.home, suppliedIn: "graveyard" },
            ]);
        }
        const returned = graveyardReturns(site);
        for (let t = 0; t < returned.length; t++) {
            out.push([
                variantChecking(returned[t]),
                { from: site.home, suppliedIn: "graveyard" },
            ]);
        }
    }
    return out;
}

function readNeeds(def: ExpandedCardDefinition): FamilyNeedsReading {
    const statics = staticReadsOf(def);
    const found = new Map<string, CapabilityAsk>();
    const land = landAsk(def, statics.descriptors);
    if (land !== null) found.set(variantChecking(LAND_CARD), land);
    const counted = countAsks(def, statics.descriptors);
    for (let i = 0; i < counted.length; i++) {
        const [variant, asks] = counted[i];
        if (!found.has(variant)) found.set(variant, asks);
    }
    const needs = VARIANTS.filter(([variant]) => found.has(variant)).map(
        ([variant]) => ({ variant, asks: found.get(variant)! })
    );
    const unread: readonly UnreadShape[] =
        needs.length === 0 ? statics.unread : [];
    return { needs, unread };
}

export const IN_GRAVEYARD_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
    { family: FAMILY, role: "needs", read: readNeeds },
];
