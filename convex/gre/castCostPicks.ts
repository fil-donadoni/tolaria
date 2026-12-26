// Cast-side mandatory park picks (ADR 0091, issue #2135) — the concrete cards a
// player names to pay a CAST's mandatory additional-cost parks, carried ON the
// `cast-spell` Move the same way the activation side already carries
// `costPicks` (`activationCostPicks.ts`).
//
// The activation side won its picks first (issue #1209 / #2155 / #2297); the
// cast side never did. A cast whose card declares `additionalCosts
// .sacrificeFilter` (Natural Order's "sacrifice a green creature",
// `pls/black.cards.ts`, `arn/green.cards.ts`, `fem/red.cards.ts`) or `additionalCosts.exileFilter`
// (Soul Exchange, `fem/black.cards.ts`), or one subject to a board-wide static
// additional sacrifice (Drought, CR 118.8) parks a `pendingCast` at announcement
// and blocks commit until the caster names the victim. The search sandboxes
// (`applyMoveForSearch` / `applyMoveInSearch`) charged NOTHING for those parks —
// a spell that must sacrifice a creature to cast was valued as if the sacrifice
// were free — while the live bot answered them reactively through
// `pickForOwedPayment` (`paymentPicks.ts`), cheapest-first.
//
// K=1 for every cast-side park (ADR 0091 decision 4, issue #2135): the pick is
// fungible, so the conservative cheapest-first victim is carried on the move and
// the search applies exactly what the executor later submits. The one
// "all-payable-legs" axis on the cast side is the CASTER-CHOSEN `oneOf`
// disjunction (`additionalCostLegId`), already shipped as its own axis of the
// `announceVariants` cross-product (`moves.ts` `legVariants`) and charged by
// `applyAdditionalCostLegForSearch` — that is NOT a park, so it does not appear
// here.
//
// The one exception is the NON-FUNGIBLE victim (ADR 0091 Amendment I): a spell
// whose own script reads the cost-sacrifice snapshot (`{ sacrificed: { read }
// }`, CR 608.2h — Eldritch Evolution's "X is 2 plus the sacrificed creature's
// mana value") resolves differently per victim, so cheapest-first is the worst
// pick for that class. `enumerateCastCostPicks` emits one variant per distinct
// snapshot for it; every other cast keeps `planCastCostPicks`'s single plan.
// The per-kind K table (which also delimits the kicker optional-cost axis,
// `gre/kicker.ts`, and the activation victim axis, `gre/activationCostPicks.ts`)
// lives in `gre/parkKinds.ts`.

import { resolveAdditionalCosts } from "./additionalCost";
import { getStaticAdditionalSacrifices } from "./state";
import { getInstanceManaCost } from "../cards";
import {
    buildCastPermanentCostChoice,
    canPayKickerLegsAlongside,
    hasKickerPermanentLeg,
    resolveCastPermanentSelection,
    paidCollectEvidence,
    type KickerPayments,
} from "./kicker";
import { altCostPermanentLegSparesTapPlan } from "./alternativeCost";
import { emergeVictimOf, largestEmergeVictim } from "./emerge";
import {
    applySacrificeSelection,
    sacrificeSnapshotFromResults,
    tapPaymentPickIds,
    autoResolveFungible,
    buildSacrificeRequirements,
    sacrificeSourceSnapshot,
    type SacrificeRequirement,
    type SacrificeSelection,
} from "./sacrificeChoice";
import {
    castExileViewFor,
    cheapestFirst,
    chooseCastExileCost,
    completeSacrificeSelection,
    nextSacrificeCandidates,
} from "./paymentPicks";
import { buildCastExileCostChoice, type CastFromZone } from "./castCost";
import { getFlashbackAdditionalCost } from "./flashback";
import {
    canCollectEvidence,
    withCollectEvidenceExile,
} from "./collectEvidence";
import { hasEscape } from "./escape";
import { manaValue } from "./constants";
import { matchesPermanentFilter } from "../cards/filters";
import { effectivePermanentView } from "./permanentView";
import type {
    AdditionalCostSpec,
    AlternativeCost,
    CardDefinition,
    CostLegs,
} from "../cards/types";
import type { PermanentFilter } from "../cards/filters";
import type {
    CardInstanceState,
    GameState,
    PlayerState,
    StackItem,
} from "./state";

/** The cost-victim snapshot a cast's stack item carries (CR 118.8 / 608.2h),
 *  named once here so both search sandboxes stamp the same shape the mutation
 *  path does. */
type AdditionalSacrificeSnapshot = NonNullable<
    StackItem["additionalSacrificeSnapshot"]
>;

/** CR 702.78a — the creatures a Move's paid tap leg will take: the live answer
 *  (`pickForOwedPayment`) is this same cheapest-first completion over the board
 *  as it stands at announcement. The enumerator keeps them out of the tap plan,
 *  since a creature spoken for this way cannot also tap for mana and the executor
 *  announces before it taps. Null when the leg cannot be completed. */
export function kickerTapLegPicks(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    def: CardDefinition,
    payments: KickerPayments | undefined
): ReadonlySet<string> | null {
    const selection = buildCastPermanentCostChoice(
        state,
        player.id,
        undefined,
        def,
        payments,
        def.name ?? "Kicker",
        card
    );
    if (!selection) return new Set();
    if (!completeSacrificeSelection(state, selection)) return null;
    return new Set(tapPaymentPickIds(selection));
}

/** The cards named to pay one cast's mandatory additional-cost parks. Every
 *  field is absent when the cast has no such park, so a Move for an ordinary
 *  cast carries no `castCostPicks` at all. */
export type CastCostPicks = {
    /** CR 701.21 / 118.5 — permanents sacrificed to pay `additionalCosts
     *  .sacrificeFilter` (plus any static additional-sacrifice tax, CR 601.2f),
     *  or given up to pay the chosen ALTERNATIVE cost's permanent leg (CR 118.9 —
     *  Fireblast's "sacrifice two Mountains", Daze's "return an Island": return
     *  or sacrifice, the cast has ONE permanent-cost park and it submits through
     *  `selectSacrifice` either way).
     *  Only the picks the payer must SUBMIT: a fungible board is auto-resolved
     *  server-side at announcement (`autoResolveFungible`), and those victims
     *  are already recorded, so re-naming them would be rejected. */
    sacrificeIds?: string[];
    /** CR 118.9d / 601.2f — an alternative cost's permanent leg beside an own
     *  sacrifice (Drought's tax): the victims the announcement auto-resolves,
     *  which `sacrificeIds` never names. The sandbox pays them from here, because
     *  it charges the leg after the tap plan, and a tapped land splits a pool of
     *  interchangeable victims (`identityKey`) so it could no longer re-derive
     *  them. Also set for a leg that takes only TAPPED permanents beside a mana
     *  leg (CR 702.188a), whose pool the tap plan can grow. Never submitted. */
    announcedSacrificeIds?: string[];
    /** CR 701.13 / 118.8 — the single permanent exiled to pay `additionalCosts
     *  .exileFilter` (Soul Exchange). */
    additionalCostCardId?: string;
    /** CR 702.138a escape / 702.34a flashback / 118.8 — the cards exiled to pay a
     *  GRAVEYARD cast's non-mana exile cost: escape's "exile N other cards from
     *  your graveyard" (Uro, Phlage, and everything Underworld Breach grants
     *  escape to), Flash of Insight's `flashbackExileFromGraveyard`, or the
     *  flashback-only "exile a card from your HAND" leg. All three park on the
     *  ONE `PendingCast.exileFromGraveyardChoice` slot and submit through the
     *  ONE `selectCastExileCost` mutation, so they share one field here; the
     *  source zone is re-derived from the same builder wherever it matters.
     *
     *  Charging this in the search sandboxes is not an accuracy nicety, it is
     *  what BOUNDS the line: escape (unlike flashback, CR 702.34a) exiles
     *  nothing on resolution, so an escaped card returns to the graveyard and
     *  is escapable again — exactly the unbounded-recast shape the retrace land
     *  discard exists to bound. A sandbox that skipped the exile would model an
     *  escape creature as infinitely recurring. */
    exileCostCardIds?: string[];
};

/** GRE mirror of `game.ts`'s `buildCastSacrificeSelection` (issue #2135): the
 *  cast's filtered-sacrifice selection — the card's OWN `additionalCosts
 *  .sacrificeFilter` (after the caster-chosen `oneOf` leg is flattened, CR
 *  601.2b), the flashback-only "Sacrifice a <filter>" cost on a GRAVEYARD cast
 *  (CR 702.34a flashback / 118.8 — Lava Dart's "Sacrifice a Mountain"), and
 *  every board-wide static additional sacrifice (Drought, CR 118.8) — plus its
 *  exile additional-cost filter. This lives in the GRE because `game.ts` is the
 *  mutation SURFACE (ADR 0074), not a library the engine's own move-generation
 *  and search sandboxes depend on.
 *
 *  Requirement ORDER matches `buildCastSacrificeSelection` line for line — own
 *  filter, then the flashback leg, then the statics — because
 *  `completeSacrificeSelection` walks the requirements in order and takes the
 *  cheapest still-unused match for each: a different order names different
 *  victims, and the whole point of the pick riding on the Move is that the
 *  search charges exactly what the server accepts. */
export function buildCastCostSelection(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    additionalCosts: AdditionalCostSpec | undefined,
    reason: string,
    /** CR 601.3 / 702.34 — the zone this cast leaves. Only a `"graveyard"` cast
     *  owes the flashback sacrifice leg, so the cost never leaks onto the hand
     *  cast of the same card. Defaults to `"hand"`, which is what every
     *  pre-#2980 caller meant. */
    castFromZone: CastFromZone = "hand"
): {
    selection?: SacrificeSelection;
    exileFilter?: PermanentFilter;
} {
    const specs: SacrificeRequirement[] = [];
    if (additionalCosts?.sacrificeFilter) {
        const owed = additionalCosts.sacrificeFilterCount ?? 1;
        specs.push({
            filter: additionalCosts.sacrificeFilter,
            // CR 601.2f / 118.8 (issue #3808) — "sacrifice five lands"
            // (Gaea's Balance). `SacrificeRequirement.count` has carried the
            // counted form since the board-wide statics (Drought); the cost
            // just stopped hard-coding 1.
            count: owed,
            // "The sacrificed permanent" has a referent only when the cost
            // ate exactly one — `gre/activation.ts` states the rule for the
            // activated twin and `activationCostPicks.ts` applies it the same
            // way. A counted cost stamps nothing rather than an arbitrary one
            // of five, so a reader gets `undefined` and not a plausible lie.
            snapshot: owed === 1,
        });
    }
    // CR 702.34a / 118.8 — the flashback-only "Sacrifice a <filter>" cost (Lava
    // Dart), owed ONLY on a FLASHBACK cast. Exactly one permanent, and NOT
    // snapshot-flagged: the flashback resolution reads no sacrificed-permanent
    // data. Mirrors `buildCastSacrificeSelection`'s own branch exactly.
    //
    // The zone alone does not decide it — `hasEscape` does, in the SAME
    // precedence `castRawManaCost` and `graveyardCastStackFlags` use (CR
    // 702.138 escape beats CR 702.34 flashback). Underworld Breach grants
    // escape to EVERY nonland card in its controller's graveyard, Lava Dart
    // included, and a Breach-granted escape cast of Lava Dart owes the escape
    // cost — never the flashback one. Charging both made the search tap a
    // Mountain for the escape's {R} and sacrifice that same Mountain in the
    // same move (measured, issue #2980).
    if (castFromZone === "graveyard" && !hasEscape(state, card)) {
        const fbSacrifice = getFlashbackAdditionalCost(card)?.sacrifice;
        if (fbSacrifice) specs.push({ filter: fbSacrifice, count: 1 });
    }
    // CR 601.2f / 118.5 — the board-wide static additional sacrifice (Drought),
    // per effect, per colour symbol in the PRINTED mana cost.
    const reqList = getStaticAdditionalSacrifices(
        state,
        getInstanceManaCost(card),
        card,
        "spell"
    );
    for (let i = 0; i < reqList.length; i++) {
        const req = reqList[i];
        specs.push({ filter: req.filter, count: req.count });
    }
    const requirements = buildSacrificeRequirements(specs);
    let selection: SacrificeSelection | undefined;
    if (requirements.length > 0) {
        selection = { playerId: player.id, reason, requirements, picked: [] };
        autoResolveFungible(state, selection);
    }
    return {
        ...(selection ? { selection } : {}),
        ...(additionalCosts?.exileFilter
            ? { exileFilter: additionalCosts.exileFilter }
            : {}),
    };
}

/** CR 601.2f / 601.2h — can the caster pay a paid Kicker's permanent legs on top
 *  of the sacrifices this cast already owes (the card's own, with the `oneOf` leg
 *  `chosenLegId` flattened on, and Drought's tax)? The offer-side twin of
 *  `assertCastPermanentCostsPayable`, read by the Bot's enumerator and the
 *  cast-cost dialog, so neither offers a kicked cast the announcement refuses.
 *
 *  Both walks must succeed: the announcement's first-match reservation, and the
 *  cheapest-first one the Bot will answer the merged selection with, so a board
 *  this plan cannot finish is never a Move the Bot then stalls on. A broad own
 *  sacrifice that would eat the one permanent a narrower Kicker leg needs reads as
 *  unpayable, the fail-closed side of that shape. */
export function canPayKickerAlongsideCastSacrifices(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    def: CardDefinition,
    chosenLegId: string | undefined,
    payments: KickerPayments | undefined,
    castFromZone: CastFromZone = "hand"
): boolean {
    if (!hasKickerPermanentLeg(def, payments)) return true;
    const reason = def.name ?? "Sacrifice";
    const { selection } = buildCastCostSelection(
        state,
        player,
        card,
        resolveAdditionalCosts(def.additionalCosts, chosenLegId),
        reason,
        castFromZone
    );
    if (
        !canPayKickerLegsAlongside(
            state,
            player.id,
            def,
            payments,
            selection?.requirements ?? [],
            card,
            undefined
        )
    ) {
        return false;
    }
    const merged = resolveCastPermanentSelection(
        state,
        buildCastPermanentCostChoice(
            state,
            player.id,
            undefined,
            def,
            payments,
            reason,
            card
        ),
        selection
    );
    return !merged || completeSacrificeSelection(state, merged) !== null;
}

/** CR 118.9d / 601.2f — can the caster pay the alternative cost's permanent leg
 *  on top of the sacrifices this cast already owes (Drought's tax)? The
 *  offer-side twin of `assertCastPermanentCostsPayable`, read by the cast-option
 *  picker so no row is a click the announcement refuses. A cost with no permanent
 *  leg earns no refusal here. */
export function canPayAlternativeCostAlongsideCastSacrifices(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    def: CardDefinition,
    altCost: CostLegs
): boolean {
    if (!altCost.permanent) return true;
    const { selection } = buildCastCostSelection(
        state,
        player,
        card,
        def.additionalCosts,
        def.name ?? "Sacrifice"
    );
    return canPayKickerLegsAlongside(
        state,
        player.id,
        def,
        undefined,
        selection?.requirements ?? [],
        card,
        altCost
    );
}

/** Pay a cast's sacrifice legs on a SEARCH SANDBOX state: every permanent that
 *  actually leaves the battlefield — the victims the server auto-resolved at
 *  announcement PLUS the ones the payer submits (`picks.sacrificeIds`); the
 *  search must apply both, since `sacrificeIds` alone is the submission list,
 *  not the payment.
 *
 *  Returns the snapshot-flagged victim's `additionalSacrificeSnapshot` (CR
 *  118.8 / 608.2h), which the caller stamps onto the pushed stack item exactly
 *  as the mutation path does (`sacrificeSnapshotFromSelection`, `game.ts`).
 *  Without it every card whose resolution reads the victim back —
 *  `SpellContext.getAdditionalSacrificeMv` / `getAdditionalCostSubtypes`
 *  (Metamorphosis, Sacrifice, Burnt Offering, Bone Shards' subtype read) —
 *  resolved for NOTHING inside the tree: the search paid a creature and a card
 *  for a blank, so it could never find the ritual line, and (the reported
 *  symptom) a rollout that washes the material loss out could still pick the
 *  cast on visits.
 *
 *  The removal itself goes through `applySacrificeSelection`, the SAME
 *  authority the three mutation commit sites use, so the sandbox and the
 *  server can never drift on which victim is snapshot-flagged. */
export function applyCastSacrificeVictims(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    additionalCosts: AdditionalCostSpec | undefined,
    picks: CastCostPicks | undefined,
    reason: string,
    castFromZone: CastFromZone = "hand"
): AdditionalSacrificeSnapshot | undefined {
    const { selection } = buildCastCostSelection(
        state,
        player,
        card,
        additionalCosts,
        reason,
        castFromZone
    );
    if (!selection) return undefined;
    const submitted = picks?.sacrificeIds ?? [];
    const picked = selection.picked.slice();
    for (let i = 0; i < submitted.length; i++) {
        const id = submitted[i];
        if (!picked.includes(id)) picked.push(id);
    }
    return sacrificeSnapshotFromResults(
        applySacrificeSelection(state, { ...selection, picked })
    );
}

/** The deterministic (K=1) picks for every mandatory additional-cost park a
 *  cast of `card` owes: the cheapest-first sacrifice victims (CR 701.21 — the
 *  card's own filter, the flashback "Sacrifice a <filter>" leg on a graveyard
 *  cast, and Drought's static tax), the cheapest matching permanent for the
 *  exile leg (CR 701.13, Soul Exchange), and the cards exiled for a graveyard
 *  cast's non-mana exile cost (CR 702.138a escape / CR 702.34a flashback).
 *  `undefined` when the cast owes no such park. `null` when a leg has no legal
 *  payment — the cast is then not a legal move at all.
 *
 *  For the escape / flashback exile leg this `null` is DEFENCE IN DEPTH, not
 *  the only gate: `getLegalActions` already refuses "cast" for a graveyard too
 *  thin to pay (`hasPayableEscapeExileCost` / `hasPayableFlashbackAdditionalCost`,
 *  `gre/rules.ts`), and breaking either one alone leaves the Move correctly
 *  suppressed — it takes breaking BOTH to make the enumerator offer a cast the
 *  announcement throws on (measured, issue #2980 proof-of-failure). The one
 *  shape this gate answers ALONE is the X-dependent `flashbackExileFromGraveyard`
 *  cost, whose X the affordability gate cannot see: it runs before announcement.
 *
 *  `chosenLegId` names the caster-chosen `oneOf` leg (`additionalCostLegId`),
 *  flattened through `resolveAdditionalCosts` so a `oneOf` leg carrying a
 *  sacrifice/exile filter is priced exactly as `announceCast` prices it.
 *
 *  The returned ids are exactly what `executor.ts` names to `selectSacrifice` /
 *  `selectAdditionalCost` / `selectCastExileCost`, and what both search
 *  sandboxes remove — so the search, the greedy sandbox and the live bot can
 *  never drift. */
export function planCastCostPicks(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    def: CardDefinition | undefined,
    chosenLegId: string | undefined,
    /** CR 601.3 (issue #2980) — the zone this cast leaves and, for the
     *  X-dependent `flashbackExileFromGraveyard` cost, the X it announces.
     *  Omitted = a hand cast, which owes neither of the graveyard legs. */
    opts?: {
        castFromZone?: CastFromZone;
        chosenX?: number;
        /** CR 118.9 (issue #4935) — the chosen alternative cost, whose
         *  permanent leg parks the cast's one permanent-cost selection. */
        altCost?: CostLegs;
    }
): CastCostPicks | undefined | null {
    const castFromZone = opts?.castFromZone ?? "hand";
    const spec = resolveAdditionalCosts(def?.additionalCosts, chosenLegId);
    const { selection, exileFilter } = buildCastCostSelection(
        state,
        player,
        card,
        spec,
        def?.name ?? "Sacrifice",
        castFromZone
    );
    const picks: CastCostPicks = {};
    // A sacrifice park the server auto-resolves at announcement (a fungible /
    // forced board) still costs the search a victim — `sacrificeIds` only ever
    // names the picks the payer must SUBMIT, so a fully-auto-resolved selection
    // leaves it empty. Track owed-ness separately so the Move still carries the
    // park and `applyCastCostPicksForSearch` removes the auto-resolved victim
    // via `applyCastSacrificeVictims`.
    let owesSacrifice = false;

    // CR 601.2f / 118.9d — an alternative cost's permanent leg and the cast's own
    // sacrifice (Drought's tax) are one selection, exactly as the announcement
    // merges them (`resolveCastPermanentSelection`), so the plan names what the
    // server parks for.
    if (def && opts?.altCost?.permanent) {
        const merged = resolveCastPermanentSelection(
            state,
            buildCastPermanentCostChoice(
                state,
                player.id,
                opts.altCost,
                def,
                undefined,
                def.name ?? "Alternative cost",
                card
            ),
            selection
        );
        if (merged) {
            // CR 702.119a — the emerge victim is the LARGEST-mana-value match,
            // the one whose reduction `moves.ts` prices the tap plan with; any
            // other alternative cost keeps the cheapest-first default. Named
            // only for the leg's own pick: once an auto-resolved victim holds
            // it, the next pick pays a later requirement.
            const emergeVictim =
                def.emerge !== undefined &&
                opts.altCost === def.emerge &&
                emergeVictimOf(merged) === undefined
                    ? largestEmergeVictim(player, def.emerge)
                    : undefined;
            const announced = merged.picked.slice();
            const submitted = completeSacrificeSelection(
                state,
                merged,
                emergeVictim
                    ? player.battlefield.find((c) => c.id === emergeVictim.id)
                    : undefined
            );
            if (submitted === null) return null;
            if (submitted.length > 0) picks.sacrificeIds = submitted;
            if (selection) owesSacrifice = true;
            // CR 702.188a — a tapped-only leg beside a mana leg needs its
            // auto-resolved victim recorded too: a creature the tap plan taps
            // for mana becomes a candidate the announcement never saw.
            if (
                announced.length > 0 &&
                (selection ||
                    (altCostPermanentLegSparesTapPlan(opts.altCost) &&
                        manaValue(opts.altCost.mana) > 0))
            ) {
                picks.announcedSacrificeIds = announced;
            }
        }
    } else if (selection) {
        owesSacrifice = true;
        const submitted = completeSacrificeSelection(state, selection);
        if (submitted === null) return null;
        if (submitted.length > 0) picks.sacrificeIds = submitted;
    }

    if (exileFilter) {
        // CR 701.13 / 105.2 — the layered view, so a `colors` filter reads the
        // effective colour. Same matcher options the server's own
        // `buildAdditionalCostPicker` and the live fallback
        // (`paymentPicks.ts`'s `cast:additionalCost`) use — `selfControllerId`
        // only, NO `supertypesOf` — so the search names exactly the victim they
        // accept and the two can never diverge.
        const candidates = cheapestFirst(
            player.battlefield.filter((c) =>
                matchesPermanentFilter(
                    effectivePermanentView(state, c),
                    exileFilter,
                    {
                        selfControllerId: player.id,
                    }
                )
            )
        );
        const pick = candidates[0];
        if (!pick) return null;
        picks.additionalCostCardId = pick.id;
    }

    // CR 702.138a escape / 702.34a flashback / 118.8 — the graveyard cast's
    // the SAME builder the announcement parks on (`buildCastExileCostChoice`,
    // `gre/castCost.ts`) and the SAME deterministic answer the live reactive
    // fallback submits for that park (`chooseCastExileCost` over
    // `castExileViewFor`, `gre/paymentPicks.ts`). Two shared authorities rather
    // than a third private pick, so the ids the search charges, the ids the
    // executor names, and the ids `pickForOwedPayment` would have chosen are
    // one and the same list.
    const exileBuild = buildCastExileCostChoice(
        state,
        player,
        card,
        castFromZone,
        { additionalCosts: spec, chosenX: opts?.chosenX }
    );
    if (exileBuild) {
        // Not enough fodder in the graveyard / hand: the cast is unpayable, so
        // fail CLOSED rather than offer a Move whose announcement throws.
        if ("unpayable" in exileBuild) return null;
        // `exileBuild.choice` is defined here, so the view never comes back
        // null (`castExileViewFor` only nulls on an absent picker).
        const view = castExileViewFor(player, exileBuild.choice)!;
        const ids = chooseCastExileCost(view);
        // CR 702.138a — the VARIABLE escape cost (Nethergoyf) is satisfied by
        // COVERAGE, not by count: `view.required` is the whole candidate list
        // for that shape, while the answer is a minimal type-covering subset,
        // so a count comparison would reject every legal payment. The build
        // above already refused an unpayable board (`unpayable`), and
        // `chooseCastExileCost` falls back to the full list when no subset
        // reaches the threshold.
        if (
            view.typeCover === undefined &&
            view.manaValueCover === undefined &&
            ids.length < view.required
        ) {
            return null;
        }
        picks.exileCostCardIds = ids;
    }

    if (
        !owesSacrifice &&
        !picks.sacrificeIds &&
        !picks.announcedSacrificeIds &&
        !picks.additionalCostCardId &&
        !picks.exileCostCardIds
    ) {
        return undefined;
    }
    return picks;
}

/** At most this many victim variants per cast (ADR 0091 Amendment I). Past
 *  the cap the cheapest classes and the single largest are kept, so the
 *  variant a "the bigger the victim, the bigger the effect" spell wants is
 *  never the one truncated. */
export const MAX_CAST_VICTIM_VARIANTS = 4;

const readsCostSacrificeCache = new WeakMap<CardDefinition, boolean>();

/** Does any node of `node` read the cost-sacrifice snapshot — a
 *  `{ sacrificed: { read } }` value or filter field (CR 608.2h)? */
function readsSacrificedValue(node: unknown): boolean {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
            if (readsSacrificedValue(node[i])) return true;
        }
        return false;
    }
    if (node === null || typeof node !== "object") return false;
    const rec = node as Record<string, unknown>;
    const spec = rec.sacrificed;
    if (spec !== null && typeof spec === "object" && "read" in spec) {
        return true;
    }
    const childList = Object.values(rec);
    for (let i = 0; i < childList.length; i++) {
        if (readsSacrificedValue(childList[i])) return true;
    }
    return false;
}

/** CR 608.2h — does the SPELL's resolution read the permanent sacrificed to
 *  cast it: its Effect Script, a mode's script, or the `aiEffects` shadow a
 *  `resolve()` card declares? Then the victim is not fungible — two victims
 *  with different characteristics resolve to different effects. An activated
 *  or triggered ability's script is not the spell's and is not read. */
export function spellReadsCostSacrifice(def: CardDefinition): boolean {
    const cached = readsCostSacrificeCache.get(def);
    if (cached !== undefined) return cached;
    const reads =
        readsSacrificedValue(def.effects) ||
        readsSacrificedValue(def.aiEffects) ||
        (def.modes ?? []).some((m) => readsSacrificedValue(m.effects));
    readsCostSacrificeCache.set(def, reads);
    return reads;
}

/** Every cast-cost plan worth searching over for one cast (ADR 0091
 *  decision 4 and its Amendment I). The head is always
 *  {@link planCastCostPicks}'s deterministic plan, so a caller taking only the
 *  head reproduces the K=1 policy. Empty when a leg has no legal payment.
 *
 *  The sacrifice victim varies only when the victim is NOT fungible: the
 *  spell reads the cost-sacrifice snapshot ({@link spellReadsCostSacrifice}),
 *  the cast owes exactly one submitted victim, and no alternative cost merges
 *  its permanent leg into the selection. One variant per distinct snapshot —
 *  the characteristics CR 608.2h lets the resolution read (mana value, power,
 *  toughness, colours, types, subtypes) — taking the cheapest-first victim of
 *  each class, since two victims the resolution cannot tell apart are the
 *  same decision. */
export function enumerateCastCostPicks(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    def: CardDefinition | undefined,
    chosenLegId: string | undefined,
    opts?: Parameters<typeof planCastCostPicks>[5]
): (CastCostPicks | undefined)[] {
    const base = planCastCostPicks(state, player, card, def, chosenLegId, opts);
    if (base === null) return [];
    if (
        !def ||
        base?.sacrificeIds?.length !== 1 ||
        opts?.altCost?.permanent ||
        !spellReadsCostSacrifice(def)
    ) {
        return [base];
    }
    const { selection } = buildCastCostSelection(
        state,
        player,
        card,
        resolveAdditionalCosts(def.additionalCosts, chosenLegId),
        def.name ?? "Sacrifice",
        opts?.castFromZone ?? "hand"
    );
    // The varying pick must be the snapshot one: the card's own filter is the
    // first requirement (`buildCastCostSelection`'s order) and the only one
    // snapshot-flagged, and nothing auto-resolved ahead of it.
    if (
        !selection ||
        selection.picked.length > 0 ||
        selection.requirements[0]?.snapshot !== true
    ) {
        return [base];
    }
    const seen = new Set<string>();
    const classes: CastCostPicks[] = [];
    const victimList = nextSacrificeCandidates(state, selection);
    for (let i = 0; i < victimList.length; i++) {
        const victim = victimList[i];
        // The snapshot minus its instance id: what the resolution can read.
        const key = JSON.stringify({
            ...sacrificeSourceSnapshot(state, victim),
            cardInstanceId: undefined,
        });
        if (seen.has(key)) continue;
        seen.add(key);
        const trial: SacrificeSelection = {
            ...selection,
            picked: selection.picked.slice(),
        };
        const submitted = completeSacrificeSelection(state, trial, victim);
        if (submitted === null || submitted.length !== 1) continue;
        classes.push({ ...base, sacrificeIds: submitted });
    }
    if (classes.length === 0) return [base];
    if (classes.length <= MAX_CAST_VICTIM_VARIANTS) return classes;
    return [
        ...classes.slice(0, MAX_CAST_VICTIM_VARIANTS - 1),
        classes[classes.length - 1]!,
    ];
}

/** CR 701.59c — the plan for one announce variant's paid collect-evidence
 *  entry, folded onto the rest of the cast's picks. `null` when it cannot be paid
 *  (CR 701.59b) or when another exile cost already holds the cast's one picker
 *  slot: the server refuses that pair at announcement
 *  (`withCollectEvidenceExile`), and a Move whose announcement throws is a Bot
 *  that never moves. `picks` untouched when no evidence was paid. */
export function withKickerEvidencePicks(
    picks: CastCostPicks | undefined | null,
    player: PlayerState,
    def: CardDefinition | undefined,
    payments: KickerPayments | undefined,
    castInstanceId: string
): CastCostPicks | undefined | null {
    if (picks === null || !def) return picks;
    const collectEvidence = paidCollectEvidence(def, payments);
    if (collectEvidence === undefined) return picks;
    if (picks?.exileCostCardIds) return null;
    const planned = planCollectEvidencePicks(
        player,
        { collectEvidence },
        castInstanceId
    );
    return planned ? { ...picks, ...planned } : null;
}

/** CR 701.59a — the Bot's plan for an ALTERNATIVE cost's collect-evidence leg
 *  (Detective's Phoenix's bestow): the cards it will exile, built through the
 *  SAME picker the announcement parks on (`withCollectEvidenceExile`) and
 *  answered by the SAME {@link chooseCastExileCost} the live fallback submits,
 *  so the ids the search charges and the ids the executor names are one list.
 *  `undefined` when the cost has no such leg; `null` when it cannot be paid
 *  (CR 701.59b) — fail CLOSED rather than offer a Move whose announcement
 *  throws. */
export function planCollectEvidencePicks(
    player: PlayerState,
    altCost: Pick<AlternativeCost, "collectEvidence">,
    castInstanceId: string
): CastCostPicks | undefined | null {
    const n = altCost.collectEvidence;
    if (n === undefined) return undefined;
    if (!canCollectEvidence(player.graveyard, n, castInstanceId)) return null;
    const choice = withCollectEvidenceExile(
        player.graveyard,
        altCost,
        castInstanceId,
        undefined
    );
    const view = castExileViewFor(player, choice);
    if (!view) return null;
    return { exileCostCardIds: chooseCastExileCost(view) };
}
