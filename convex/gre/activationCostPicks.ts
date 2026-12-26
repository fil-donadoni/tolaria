// Activation-cost PICKS (CR 602.1 / 118) — the concrete cards a player names to
// pay an activated ability's non-mana cost legs.
//
// Four of an ability's cost legs are deferred by the server: it parks a
// `pendingActivation` carrying an unanswered picker and refuses to commit until
// the activator names the cards (`game.ts`: `needsDiscardChoice` /
// `needsExileChoice` / `needsTapOtherChoice` are unconditional;
// `needsSacrificeChoice` whenever the board is not fungible).
//
//   `cost.discardFilter`      → `selectActivationDiscardCost`  (CR 118.3)
//   `cost.exileFromGraveyard` → `selectActivationExileCost`    (CR 118.5)
//   `cost.tapOtherFilter`     → `selectActivationCost`         (CR 118.8)
//   `cost.sacrificeFilter`    → `selectSacrifice`              (CR 701.21 / 118.5)
//   `cost.returnToHandFilter` → `selectSacrifice`              (CR 602.1a / 118.3)
//   `cost.exileFilter`        → `selectSacrifice`              (CR 602.1a / 118.3)
//
// The bot has to answer them exactly like a human does, so the picks are part of
// the `activate-ability` Move (`moves.ts`) rather than re-derived at each site:
// the search applies THE SAME cards the executor later names to the server. When
// they were derived independently the two disagreed silently; when they were
// derived nowhere at all the bot could not pay the cost, the server never
// committed, the abandoned payment rolled back (`rollbackPendingActivation`),
// and the identical position re-produced the identical move forever — the
// tap-a-land-then-untap-it loop Survival of the Fittest showed.
//
// This module is the single authority for BOTH the candidate ordering and the
// default plan; `moves.ts` enumerates the variants worth searching over,
// `applyMove.ts` applies whatever the Move carries, `executor.ts` submits it.
import type { ActivatedAbility } from "../cards/types";
import type { CardInstanceState, GameState, PlayerState } from "./state";
import type { ManaTap } from "./moves";
import { getStaticAdditionalSacrifices } from "./state";
import { liveStaticDefinition, permanentGiveUpCostLegs } from "./constants";
import { ninjutsuReturnRequirement } from "./ninjutsu";
import type {
    SacrificeRequirement,
    SacrificeSelection,
} from "./sacrificeChoice";
import {
    buildSacrificeRequirements,
    autoResolveFungible,
    identityKey,
} from "./sacrificeChoice";
// The conservative pick primitives are SHARED with the live bot's reactive
// park answers (`gre/paymentPicks.ts`, ADR 0091 / issue #1209) — one
// implementation, so the search's plan and the bot's fallback can never drift.
import {
    cheapestFirst,
    completeSacrificeSelection,
    nextSacrificeCandidates,
    planEvidenceCardIds,
} from "./paymentPicks";
import { getEffectivePower } from "./layers";
import { effectivePermanentView } from "./permanentView";
import { tryGetDefinition } from "../cards/index";
// Bot-side only (issue #2297): the enumerator below is reached from
// `moves.ts`/`applyMove.ts`, never from `game.ts`, whose sole import from this
// module is `buildActivationSacrificeSelection`.
import { abilityBenefitIsConfinedToSource } from "./ai/sourceConfinedBenefit";
import {
    matchesPermanentFilter,
    resolveExcludeSource,
    resolveHostOfSource,
} from "../cards/filters";
import { liveSupertypesOf } from "./snow";
import { handCardMatchesFilter } from "./alternativeCost";
import {
    crewPowerContribution,
    isTapOtherSelectionComplete,
    manaCostAfterSubstitution,
    pickTapOtherPayment,
} from "./tapOtherCost";

/** The cards named to pay one activation's deferred cost legs. Every field is
 *  absent when the ability has no such leg, so a Move for an ordinary
 *  tap-or-mana ability carries no `costPicks` at all. */
export type ActivationCostPicks = {
    /** CR 118.3 — hand cards discarded to pay `cost.discardFilter`. */
    discardIds?: string[];
    /** CR 118.5 — cards exiled from ONE graveyard to pay
     *  `cost.exileFromGraveyard` (the whole cost comes from a single
     *  graveyard, so the owner travels with the ids). */
    exileFromGraveyard?: {
        graveyardOwnerId: string;
        cardInstanceIds: string[];
    };
    /** CR 118.8 — other permanents tapped to pay `cost.tapOtherFilter`
     *  (Hand of Justice's fixed N, Crew N's power threshold). */
    tapOtherIds?: string[];
    /** CR 701.21 / 118.5 — permanents sacrificed to pay `cost.sacrificeFilter`
     *  or returned to hand to pay `cost.returnToHandFilter` /
     *  `cost.returnUnblockedAttacker` (plus any static additional-sacrifice
     *  tax, CR 601.2f): one selection, one pick list. Only the picks
     *  the payer must SUBMIT: a fungible board is auto-resolved server-side at
     *  announcement (`autoResolveFungible`), and those victims are already
     *  recorded, so re-naming them would be rejected. */
    sacrificeIds?: string[];
};

/** Hand cards that can pay `cost.discardFilter`, CHEAPEST FIRST (CR 118.3).
 *  Ascending mana value is the conservative default — the cheapest matching
 *  card is the least material given up — and it is also the order the search
 *  enumerates variants in, so the first variant reproduces the historical
 *  deterministic pick exactly. Ties break as `cheapestFirst` documents
 *  (definition id, then instance id). */
export function activationDiscardCandidates(
    player: PlayerState,
    ability: ActivatedAbility
): CardInstanceState[] {
    const leg = ability.cost.discardFilter;
    if (!leg) return [];
    return cheapestFirst(
        player.hand.filter((c) => handCardMatchesFilter(c, leg.filter))
    );
}

/** Untapped non-source permanents that can pay `cost.tapOtherFilter`
 *  (CR 118.8), with the crew power each contributes (CR 702.122a/b).
 *  Exported (issue #2420) because it is also the fodder scan the mana
 *  CONVERTER model reads (`manaConverters.ts`), shared by the castability
 *  census and the bot's payment planner so "who can be tapped to pay this"
 *  is decided in exactly one place. */
export function tapOtherCandidates(
    state: GameState,
    player: PlayerState,
    source: CardInstanceState,
    ability: ActivatedAbility
): { id: string; power: number }[] {
    const leg = ability.cost.tapOtherFilter;
    if (!leg) return [];
    return player.battlefield
        .filter(
            (c) =>
                c.id !== source.id &&
                !c.isTapped &&
                // The layered view (`gre/permanentView.ts`, CR 105.2 / 613),
                // matching the server's own candidate scan
                // (`tapOtherCandidates`, `game.ts`) and the legality check that
                // let the activation be announced. WITHOUT it a `colors`
                // filter — Hand of Justice's "three untapped WHITE creatures
                // you control" — matched nothing (a raw `CardInstanceState`
                // carries no `colors` field at all), so
                // `planActivationCostPicks` returned null and the enumerator
                // treated every coloured tap-other activation as illegal: dead
                // for the bot rather than stalling. Issue #1209.
                matchesPermanentFilter(
                    effectivePermanentView(state, c),
                    leg.filter,
                    {
                        selfControllerId: player.id,
                        supertypesOf: liveSupertypesOf,
                    }
                )
        )
        .map((c) => ({
            id: c.id,
            power: crewPowerContribution(
                getEffectivePower(state, c),
                liveStaticDefinition(c)?.crewPowerBonus ?? 0
            ),
        }));
}

/** The graveyard that will pay `cost.exileFromGraveyard`, and the cards taken
 *  from it (CR 118.5 — the WHOLE cost comes from one graveyard). Prefers an
 *  OPPONENT's graveyard when the cost may be paid from any (Night Soil): the
 *  activator's own graveyard is a resource for its own recursion, an
 *  opponent's is one it wants gone anyway. `owner: "you"` (Grim Lavamancer)
 *  admits only the activator's own. */
function planExilePick(
    state: GameState,
    player: PlayerState,
    ability: ActivatedAbility
): ActivationCostPicks["exileFromGraveyard"] {
    const leg = ability.cost.exileFromGraveyard;
    if (!leg) return undefined;
    // CR 701.59a — collect evidence: a cover of the threshold, not a count.
    if (leg.minTotalManaValue !== undefined) {
        const cardInstanceIds = planEvidenceCardIds(
            player.graveyard,
            leg.minTotalManaValue
        );
        return cardInstanceIds
            ? { graveyardOwnerId: player.id, cardInstanceIds }
            : undefined;
    }
    const sources =
        leg.owner === "you"
            ? [player]
            : state.players
                  .filter((p) => p.id !== player.id)
                  .concat(state.players.filter((p) => p.id === player.id));
    for (let i = 0; i < sources.length; i++) {
        const p = sources[i];
        const matching = p.graveyard.filter(
            (c) => leg.cardType === undefined || c.types.includes(leg.cardType)
        );
        if (matching.length < leg.count) continue;
        // Cheapest first, mirroring the discard leg: the least valuable cards
        // in that graveyard pay the cost.
        const picked = cheapestFirst(matching).slice(0, leg.count);
        return {
            graveyardOwnerId: p.id,
            cardInstanceIds: picked.map((c) => c.id),
        };
    }
    return undefined;
}

/** The sacrifice selection an activation announces (CR 701.21 / 601.2f): the
 *  ability's own `sacrificeFilter` leg plus any static additional-sacrifice tax
 *  (Drought), already collapsed by `autoResolveFungible` where the board offers
 *  no real choice. Lives here rather than in `game.ts` because BOTH the server
 *  (at announcement) and the bot's move enumerator (deciding what it must
 *  submit, and whether a victim choice is worth searching) need the identical
 *  selection — the two disagreeing is exactly how the bot ends up naming a
 *  victim the server never asked for, or naming none when it did. */
export function buildActivationSacrificeSelection(
    state: GameState,
    ability: ActivatedAbility,
    source: CardInstanceState,
    player: PlayerState,
    reason: string
): SacrificeSelection | undefined {
    const specs: SacrificeRequirement[] = [];
    // CR 702.49a — Ninjutsu's return leg is a give-up-a-permanent cost like any
    // other, so it rides this same layer; what differs is only its terminal
    // action, which the REQUIREMENT carries (`action: "return"`). Pushed FIRST
    // and then falling through to everything below, because an activation can
    // owe this leg AND a static additional-sacrifice tax (Drought,
    // `ice/white.cards.ts`, taxes any activation cost with a black pip — which
    // Fallen Shinobi's {2}{U}{B} has). An earlier version returned here
    // instead, which skipped the tax loop entirely and let the activation pay
    // nothing for it: fail-open on a mandatory additional cost.
    if (ability.cost.returnUnblockedAttacker) {
        specs.push(ninjutsuReturnRequirement(state, player.id));
    }
    // CR 602.1a / 118.3 — the filtered give-up legs, `sacrificeFilter`,
    // `returnToHandFilter` and `exileFilter`, read through their one authority so a leg is never
    // gated in one place and missing from the payment here.
    const legList = permanentGiveUpCostLegs(ability.cost);
    for (let i = 0; i < legList.length; i++) {
        const leg = legList[i];
        specs.push({
            // CR 109.2 (issue #2367) — "Sacrifice ANOTHER artifact". This is
            // the one point where the ability's STATIC, per-card filter becomes
            // per-ACTIVATION data: from here it is persisted on
            // `pendingActivation`, crosses the wire, and is re-read by
            // `sacrificeCandidates` / `autoResolveFungible` /
            // `isSacrificeCandidateLegal` / `legalActions` / the Brain / the
            // client's battlefield picker — none of which sees the source
            // again. Baking `excludeSource` into a concrete
            // `excludeInstanceIds` entry here makes all of them correct at
            // once; the matcher's fail-closed branch is what makes forgetting
            // it safe rather than permissive.
            // "Sacrifice enchanted creature": `hostOfSource` bakes
            // to the source's `attachedTo` host at the same point, for the
            // same reason.
            filter: resolveHostOfSource(
                resolveExcludeSource(leg.filter, source.id),
                source.attachedTo
            ),
            // CR 602.1 / 118.5 (issue #2398) — "Sacrifice TEN nonland
            // permanents" (Bolas's Citadel). The mana-value snapshot is taken
            // only for a single SACRIFICE — "the sacrificed permanent"
            // (Priest of Yawgmoth's `getAdditionalSacrificeMv()`) names no
            // single victim above that, and `sacrificeSnapshotFromSelection`
            // picks the first flagged result, which would be an arbitrary one
            // of ten. A returned permanent is never read back.
            count: leg.count,
            ...(leg.action === "return"
                ? {
                      // CR 602.1a — Wirewood Symbiote's "Return an Elf you
                      // control to its owner's hand": the pick goes to its
                      // owner's HAND, per requirement, so it can share one
                      // payment with a static sacrifice tax (Drought).
                      action: "return" as const,
                  }
                : leg.action === "exile"
                  ? {
                        // CR 701.13a — City of Shadows' "Exile a creature you
                        // control": the pick goes to exile, per requirement.
                        action: "exile" as const,
                    }
                  : { snapshot: leg.count === 1 }),
        });
    }
    const reqList = getStaticAdditionalSacrifices(
        state,
        ability.cost.mana,
        source,
        "ability"
    );
    for (let i = 0; i < reqList.length; i++) {
        const req = reqList[i];
        specs.push({ filter: req.filter, count: req.count });
    }
    const requirements = buildSacrificeRequirements(specs);
    if (requirements.length === 0) return undefined;
    const selection: SacrificeSelection = {
        playerId: player.id,
        reason,
        requirements,
        picked: [],
    };
    autoResolveFungible(state, selection);
    return selection;
}

/** The selection an activation of `ability` would announce, built with the same
 *  inputs the server uses. */
function activationSacrificeSelection(
    state: GameState,
    player: PlayerState,
    source: CardInstanceState,
    ability: ActivatedAbility
): SacrificeSelection | undefined {
    const def = tryGetDefinition((source.card as { id?: string }).id ?? "");
    return buildActivationSacrificeSelection(
        state,
        ability,
        source,
        player,
        def?.name ?? "Sacrifice"
    );
}

/** CR 701.67a — the Bot's payment of a generic-substitution cost: the FEWEST
 *  taps that leave the rest of the mana leg fundable, so a board that can pay
 *  in mana keeps its creatures untapped. `fund` is the caller's planner for the
 *  reduced cost. A permanent the plan already taps for mana can't also be a
 *  pick, or the commit would find it tapped and drop the activation. Cheapest
 *  body first, ties on id. `null` when no mix pays.
 *
 *  Not a variant per mix: which permanents tap is not what these abilities are
 *  about, and the search would pay a branch per subset of the board for it. */
export function planGenericSubstitution<F extends { plan: ManaTap[] | null }>(
    state: GameState,
    player: PlayerState,
    source: CardInstanceState,
    ability: ActivatedAbility,
    manaCost: Readonly<Record<string, number>>,
    fund: (cost: Record<string, number>) => F
): { tapOtherIds: string[]; funded: F } | null {
    const cap = ability.cost.tapOtherFilter?.substitutesGeneric ?? 0;
    const candidates = tapOtherCandidates(state, player, source, ability).sort(
        (a, b) => a.power - b.power || a.id.localeCompare(b.id)
    );
    const maxTaps = Math.min(cap, manaCost.X ?? 0, candidates.length);
    for (let taps = 0; taps <= maxTaps; taps++) {
        const funded = fund(manaCostAfterSubstitution(manaCost, taps));
        if (funded.plan === null) continue;
        const spent = new Set(
            funded.plan.flatMap((t) =>
                [t.cardInstanceId].concat(t.tapOtherIds ?? [])
            )
        );
        const picks = candidates.filter((c) => !spent.has(c.id)).slice(0, taps);
        if (picks.length === taps) {
            return { tapOtherIds: picks.map((c) => c.id), funded };
        }
    }
    return null;
}

/** The default (conservative, fully deterministic) picks for every deferred
 *  cost leg the ability has. Returns `undefined` when the ability has no
 *  deferred leg, and `null` when a leg has no legal payment — the activation
 *  is then not a legal move at all (`enumerateMoves` gates on the same
 *  conditions the server does). */
export function planActivationCostPicks(
    state: GameState,
    player: PlayerState,
    source: CardInstanceState,
    ability: ActivatedAbility
): ActivationCostPicks | undefined | null {
    const { discardFilter, exileFromGraveyard, tapOtherFilter } = ability.cost;
    const sacSelection = activationSacrificeSelection(
        state,
        player,
        source,
        ability
    );
    if (
        !discardFilter &&
        !exileFromGraveyard &&
        !tapOtherFilter &&
        !sacSelection
    ) {
        return undefined;
    }
    const picks: ActivationCostPicks = {};

    if (sacSelection) {
        const submitted = completeSacrificeSelection(state, sacSelection);
        if (submitted === null) return null;
        if (submitted.length > 0) picks.sacrificeIds = submitted;
    }

    if (discardFilter) {
        const candidates = activationDiscardCandidates(player, ability);
        if (candidates.length < discardFilter.count) return null;
        picks.discardIds = candidates
            .slice(0, discardFilter.count)
            .map((c) => c.id);
    }
    if (exileFromGraveyard) {
        const plan = planExilePick(state, player, ability);
        if (!plan) return null;
        picks.exileFromGraveyard = plan;
    }
    if (tapOtherFilter) {
        const picked = pickTapOtherPayment(
            tapOtherFilter,
            tapOtherCandidates(state, player, source, ability)
        );
        // CR 602.5b — an unpayable leg makes the whole activation illegal.
        if (!isTapOtherSelectionComplete(tapOtherFilter, picked)) return null;
        picks.tapOtherIds = picked.map((c) => c.id);
    }
    return picks;
}

/** The activation's filtered-sacrifice selection with the payer's submissions
 *  FOLDED IN — the complete payment, ready to hand to `applySacrificeSelection`
 *  (`gre/sacrificeChoice.ts`, the single authority that both removes the
 *  victims and returns the CR 608.2h snapshot for the snapshot-flagged one).
 *
 *  `sel.picked` alone is only what the server auto-resolved at announcement;
 *  `picks.sacrificeIds` alone is only what the payer named. The search must
 *  apply both, and it must apply them THROUGH the selection rather than as a
 *  bare id list, because the per-requirement `snapshot` flag — which victim's
 *  mana value / power the resulting stack item carries — lives on the
 *  selection's requirements and is recoverable from nowhere else. */
export function activationSacrificePayment(
    state: GameState,
    player: PlayerState,
    source: CardInstanceState,
    ability: ActivatedAbility,
    picks: ActivationCostPicks | undefined
): SacrificeSelection | undefined {
    const sel = activationSacrificeSelection(state, player, source, ability);
    if (!sel) return undefined;
    const submitted = picks?.sacrificeIds ?? [];
    const picked = sel.picked.slice();
    for (let i = 0; i < submitted.length; i++) {
        const id = submitted[i];
        if (!picked.includes(id)) picked.push(id);
    }
    return { ...sel, picked };
}

/** Every permanent that actually leaves the battlefield to pay the activation's
 *  sacrifice legs: the victims the server auto-resolved at announcement PLUS
 *  the ones the payer submits (`picks.sacrificeIds`). The search must apply
 *  both — `sacrificeIds` alone is the submission list, not the payment.
 *
 *  Thin id projection of {@link activationSacrificePayment}; prefer that when
 *  the caller also needs the cost snapshot. */
export function activationSacrificeVictims(
    state: GameState,
    player: PlayerState,
    source: CardInstanceState,
    ability: ActivatedAbility,
    picks: ActivationCostPicks | undefined
): string[] {
    return (
        activationSacrificePayment(state, player, source, ability, picks)
            ?.picked ?? []
    );
}

/** How many VICTIM variants the enumerator may emit for one activation. WHICH
 *  card a tutor engine eats (Survival of the Fittest) or which creature a sac
 *  outlet swallows (Goblin Chirurgeon) is the decision the card is about, so
 *  that leg is searched rather than fixed — and so is which PAIR (or more)
 *  a multi-card discard gives up (Zombie Infestation). The same cap holds for
 *  combinations: each counts as one variant. The branching factor is
 *  capped, indistinguishable candidates collapse to one variant, and a victim
 *  that would defeat the ability's own effect is skipped outright
 *  ({@link sacrificeMustSpareSource}). */
export const MAX_VICTIM_VARIANTS = 4;

/** Whether the bot must keep the ability's OWN SOURCE off the list of victims
 *  it names for the activation's sacrifice leg (issue #2297).
 *
 *  A bare "Sacrifice a creature:" cost does not say "another" (CR 109.2), so
 *  the source is a legal victim and the SERVER will keep offering it — a human
 *  may still name it, and `buildActivationSacrificeSelection` above is
 *  unchanged. But when every effect the ability produces is delivered to
 *  `$source` (`abilityBenefitIsConfinedToSource`), paying with the source
 *  leaves the resolution with nothing to do (CR 609.3): the bot has spent a
 *  creature for an empty resolution, which is strictly worse than not
 *  activating. That variant is not worth a node, and when it is the ONLY
 *  variant the activation itself is not worth a move — `enumerateMoves` drops
 *  an activation whose pick list comes back empty.
 *
 *  Two costs are deliberately exempt, both because losing the source IS the
 *  intended price and the ability was designed around it (CR 118.1 / 601.2h):
 *  a fixed self-sacrifice (`cost.sacrifice` — "Sacrifice this creature:"),
 *  its exile twin (`cost.exileThis`) and its bounce twin
 *  (`cost.returnThisToHand` — Attunement). */
function sacrificeMustSpareSource(ability: ActivatedAbility): boolean {
    if (
        ability.cost.sacrifice ||
        ability.cost.exileThis ||
        ability.cost.returnThisToHand
    )
        return false;
    return abilityBenefitIsConfinedToSource(ability);
}

/** Every pick-plan worth searching over for one activation, cheapest-discard
 *  first. The first entry is always {@link planActivationCostPicks}'s default,
 *  so a caller that takes only the head reproduces the deterministic policy.
 *  Empty when a leg has no legal payment — or when every payment the board
 *  offers would defeat the ability's own effect
 *  ({@link sacrificeMustSpareSource}). */
export function enumerateActivationCostPicks(
    state: GameState,
    player: PlayerState,
    source: CardInstanceState,
    ability: ActivatedAbility
): (ActivationCostPicks | undefined)[] {
    const spareSource = sacrificeMustSpareSource(ability);
    const variants = enumerateActivationCostPickVariants(
        state,
        player,
        source,
        ability,
        spareSource
    );
    if (!spareSource) return variants;
    // The catch-all for every path the in-loop skip and the multi-victim
    // re-plan below cannot reach: a discard-varying ability with a sacrifice
    // leg, and — the one that actually bites — a selection
    // `autoResolveFungible` already settled server-side, where the source is
    // the ONLY candidate and never appears in `sacrificeIds` at all.
    // `activationSacrificeVictims` is the same union `applyMove.ts` removes,
    // so this sees exactly what the search would sacrifice. It is a LAST
    // resort: a path that can pay around the source re-plans instead of being
    // dropped whole ({@link replanSacrificeSparingSource}).
    return variants.filter(
        (picks) =>
            !activationSacrificeVictims(
                state,
                player,
                source,
                ability,
                picks
            ).includes(source.id)
    );
}

function enumerateActivationCostPickVariants(
    state: GameState,
    player: PlayerState,
    source: CardInstanceState,
    ability: ActivatedAbility,
    spareSource: boolean
): (ActivationCostPicks | undefined)[] {
    const base = planActivationCostPicks(state, player, source, ability);
    if (base === null) return [];
    if (base === undefined) return [undefined];

    // ONE leg varies per activation, never the cartesian product of two: the
    // discard leg when there is one (any count), else the sacrifice leg. The exile and
    // tap-other legs never vary — they give up fungible resources (cards
    // already in a graveyard, an untapped body for one turn) and a second
    // variant would multiply the branching factor for a decision no evaluator
    // term can tell apart.
    if (ability.cost.discardFilter && base.discardIds) {
        return discardVariants(player, ability, base, base.discardIds);
    }

    // CR 701.21 — the sacrifice victim, when the board leaves a real choice.
    // `base.sacrificeIds` is undefined when `autoResolveFungible` already
    // settled the whole selection server-side, and a multi-victim payment
    // (a Drought tax on top of the ability's own leg) keeps the deterministic
    // cheapest-first plan rather than enumerating combinations.
    if (base.sacrificeIds?.length === 1) {
        const sel = activationSacrificeSelection(
            state,
            player,
            source,
            ability
        );
        if (!sel) return [base];
        const seen = new Set<string>();
        const variants: ActivationCostPicks[] = [];
        const victimList = nextSacrificeCandidates(state, sel);
        for (let i = 0; i < victimList.length; i++) {
            const victim = victimList[i];
            // Skipped HERE, before the cap, rather than only in the caller's
            // filter: a self-defeating victim that ate one of the four slots
            // would silently cost a real candidate its variant.
            if (spareSource && victim.id === source.id) continue;
            // Same fungibility notion the server's auto-resolve uses, so the
            // two agree on what counts as the same decision.
            const key = identityKey(state, victim);
            if (seen.has(key)) continue;
            seen.add(key);
            const trial: SacrificeSelection = {
                ...sel,
                picked: sel.picked.slice(),
            };
            const submitted = completeSacrificeSelection(state, trial, victim);
            if (submitted === null) continue;
            variants.push({ ...base, sacrificeIds: submitted });
            if (variants.length >= MAX_VICTIM_VARIANTS) break;
        }
        return variants.length > 0 ? variants : [base];
    }

    // Everything the two varying branches above do not reach: a MULTI-victim
    // payment (the ability's own leg plus a board-wide additional sacrifice,
    // CR 601.2h) and a selection `autoResolveFungible` settled whole. Neither
    // is enumerated combination-by-combination — the deterministic
    // cheapest-first plan stands. But when that plan happens to name the
    // SOURCE, the caller's catch-all would drop it WHOLE, killing an
    // activation the board can pay around the source instead of re-planning.
    // So re-plan once, sparing it, before giving up.
    if (
        spareSource &&
        activationSacrificeVictims(
            state,
            player,
            source,
            ability,
            base
        ).includes(source.id)
    ) {
        const spared = replanSacrificeSparingSource(
            state,
            player,
            source,
            ability,
            base
        );
        return spared ? [spared] : [];
    }
    return [base];
}

/** How many distinct discard combinations {@link discardVariants} weighs
 *  before choosing. Generation takes the most of the earliest (cheapest)
 *  groups first, so a hand past this many combinations keeps those leaning
 *  cheap and drops some made only of dearer cards; ten distinct cards for a
 *  "discard three" is 120, well inside it. */
const MAX_DISCARD_COMBINATIONS = 256;

/** CR 118.3 — the discard combinations worth searching over, for a cost of
 *  any count; each is one variant against {@link MAX_VICTIM_VARIANTS}.
 *
 *  The head is `base`, the cheapest N ({@link planActivationCostPicks}). The
 *  rest are chosen greedily from every distinct combination the hand holds:
 *  first the one that discards the most cards no chosen variant discards yet,
 *  then the cheapest (lowest sum of cheapest-first ranks, ties in
 *  cheapest-first order). Coverage first is what keeps the cap from hiding the
 *  useful choices: the variants never all keep, or all throw, the same cheap
 *  card, and a pair disjoint from the cheapest pair is reachable. For a count
 *  of one this is one variant per distinct card, cheapest first.
 *
 *  Two copies of the same card are the same decision (CR 400.7 — identity is
 *  the card, not the instance): the hand is grouped by definition id and a
 *  combination is a multiset of those groups, so no two variants discard the
 *  same cards by name. */
function discardVariants(
    player: PlayerState,
    ability: ActivatedAbility,
    base: ActivationCostPicks,
    cheapest: string[]
): ActivationCostPicks[] {
    const cardList = activationDiscardCandidates(player, ability);
    const groups: { key: string; ids: string[] }[] = [];
    const groupOf = new Map<string, number>();
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        const key = (card.card as { id?: string }).id ?? card.id;
        let g = groupOf.get(key);
        if (g === undefined) {
            g = groups.length;
            groupOf.set(key, g);
            groups.push({ key, ids: [] });
        }
        groups[g].ids.push(card.id);
    }
    // A combination is a count per group (cheapest-first group order). Each
    // group's instances are taken in cheapest-first order, so the base plan's
    // own combination maps back to exactly `cheapest`.
    const n = cheapest.length;
    const combos: number[][] = [];
    const counts = new Array<number>(groups.length).fill(0);
    const walk = (g: number, left: number) => {
        if (combos.length >= MAX_DISCARD_COMBINATIONS) return;
        if (left === 0) {
            combos.push(counts.slice());
            return;
        }
        if (g >= groups.length) return;
        const most = Math.min(left, groups[g].ids.length);
        for (let take = most; take >= 0; take--) {
            counts[g] = take;
            walk(g + 1, left - take);
        }
        counts[g] = 0;
    };
    walk(0, n);

    const comboKey = (c: number[]) => c.join(",");
    const baseCounts = new Array<number>(groups.length).fill(0);
    for (let i = 0; i < cheapest.length; i++) {
        const g = groups.findIndex((gr) => gr.ids.includes(cheapest[i]));
        if (g >= 0) baseCounts[g]++;
    }
    const rankSum = (c: number[]) => {
        let sum = 0;
        let rank = 0;
        for (let g = 0; g < c.length; g++) {
            for (let t = 0; t < groups[g].ids.length; t++, rank++) {
                if (t < c[g]) sum += rank;
            }
        }
        return sum;
    };
    const covered = new Set<number>();
    const cover = (c: number[]) => {
        for (let g = 0; g < c.length; g++) if (c[g] > 0) covered.add(g);
    };
    cover(baseCounts);
    const chosen = new Set<string>([comboKey(baseCounts)]);
    const variants: ActivationCostPicks[] = [base];
    while (variants.length < MAX_VICTIM_VARIANTS) {
        let best: number[] | null = null;
        let bestNew = -1;
        let bestRank = Infinity;
        for (let i = 0; i < combos.length; i++) {
            const c = combos[i];
            if (chosen.has(comboKey(c))) continue;
            let fresh = 0;
            for (let g = 0; g < c.length; g++) {
                if (c[g] > 0 && !covered.has(g)) fresh++;
            }
            const rank = rankSum(c);
            if (fresh > bestNew || (fresh === bestNew && rank < bestRank)) {
                best = c;
                bestNew = fresh;
                bestRank = rank;
            }
        }
        if (!best) break;
        chosen.add(comboKey(best));
        cover(best);
        const ids: string[] = [];
        for (let g = 0; g < best.length; g++) {
            ids.push(...groups[g].ids.slice(0, best[g]));
        }
        variants.push({ ...base, discardIds: ids });
    }
    return variants;
}

/** The same deterministic sacrifice plan, re-picked with the ability's own
 *  source spared (issue #2297). `null` when the board cannot pay around it —
 *  including when the server already auto-resolved the source into the
 *  selection at announcement (`autoResolveFungible`), which the payer never
 *  gets to re-choose. */
function replanSacrificeSparingSource(
    state: GameState,
    player: PlayerState,
    source: CardInstanceState,
    ability: ActivatedAbility,
    base: ActivationCostPicks
): ActivationCostPicks | null {
    const sel = activationSacrificeSelection(state, player, source, ability);
    if (!sel || sel.picked.includes(source.id)) return null;
    const submitted = completeSacrificeSelection(
        state,
        sel,
        undefined,
        new Set([source.id])
    );
    if (submitted === null) return null;
    return submitted.length > 0
        ? { ...base, sacrificeIds: submitted }
        : { ...base, sacrificeIds: undefined };
}
