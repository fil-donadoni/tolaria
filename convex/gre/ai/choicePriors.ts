// The `priorFor` seam — choice-node ordering priors (PRD #1423, issue #1425).
//
// A choice node's candidate set is opened top-K by PRIOR (see
// `choiceCandidates.ts`). A prior is a soft ordering score in [0, 1]: it biases
// which candidate the tree opens first and adds a decaying bonus to UCB1 — it
// NEVER changes legality and is always washed out by accumulated reward.
//
// The seam is deliberately PLUGGABLE. v1 wired the heuristics the live bot
// already uses at a resolution choice (`src/lib/ai/brain.ts`, ADR 0016 minimal
// policy: "accept iff trivially affordable", "decline a life-for-unknown-card
// pay", "give up the least material") — kept below as `heuristicChoicePrior`.
// Issue #1433 swaps the DEFAULT provider to `dslChoicePrior`, which reads the
// DSL semantic layer (issue #1426, `OP_VALUERS`) CONTEXT-AWARE: a
// `search-library` find's own script value (what it actually does, not a
// flat per-kind guess), grounded against the REAL board
// (`contextAwareGroundingForChoice`, `candidateValue.ts` — issue #1433
// review finding 2), plus a real-board bonus for a removal-tagged find.
// `heuristicChoicePrior` remains the fallback for every OTHER choice kind —
// `may-pay` (issue #1433 review finding 3: its material is already summed by
// the candidate generator through the same worth functions, so a separate
// DSL leg only duplicates that read less robustly), `land-entry-tapped`,
// `draw-replacement` (a pure cost-payment yes/no with no underlying card
// material) — "heuristics may remain as fallback where no Op maps" (issue
// #1433's acceptance criterion). No call-site change: every consumer still
// goes through the single `priorFor` entry point below.

import type { CardInstanceState, GameState, PendingChoice } from "../state";
import { getOpponentId, getPlayer } from "../state";
import type { Move } from "../moves";
import { assertNever } from "../assertNever";
import type { Color } from "../../cards/types";
import {
    contextAwareGroundingForChoice,
    graveyardRecursionAccessFor,
    libraryTargetWorth,
    permanentWorth,
    scriptOpValueOf,
} from "./candidateValue";
import type { GroundingContext } from "./grounding";
import { searchFindDestination } from "./searchDestination";
import { isNoOpChoiceAnswer } from "./dominance";
import { observedOpponentColors } from "./observedColors";
import { CREATURE_SUBTYPES } from "../../oracle/grammar/shared/subtypes";

/** A candidate as seen by a prior function: its stable identity key, the move
 *  it would play, and the generator's structural hints (what the candidate
 *  costs / gives up). Priors read hints rather than re-deriving them so the
 *  generator stays the single place that knows a choice kind's cost shape. */
export type PriorCandidate = {
    key: string;
    move: Move;
    hint?: ChoiceCandidateHint;
};

/** Structural facts a candidate generator hands the prior seam. Every field is
 *  optional — a prior must degrade gracefully when a generator supplies none. */
export type ChoiceCandidateHint = {
    /** Summed board worth of the material this candidate gives up (sacrificed
     *  permanents / discarded cards). 0 when it gives up none. */
    materialGivenUp?: number;
    /** Life this candidate pays (CR 119.4). 0 / undefined when it pays none. */
    lifePaid?: number;
    /** Summed latent worth of the material this candidate GAINS — the cards a
     *  library search finds (CR 701.23). 0 for a "fail to find" (CR 701.23b).
     *  The mirror of `materialGivenUp`: same rough point currency, opposite
     *  sign of intent. */
    materialGained?: number;
    /** Set when this candidate IS a genuine PROTECTION-colour-mode pick
     *  (issue #2306, narrowed by review finding 1) — an `option-pick` /
     *  `trigger-mode` candidate whose option carried
     *  `PendingChoice.options[].protectionColor`, threaded onto the
     *  candidate's hint by `optionPickCandidates`' `toCandidate`.
     *  Deliberately NOT every option carrying `EffectMode.color`: that field
     *  is a UI rendering tag shared by `protectionColorModes` (dodge a
     *  colour) AND `colorChoiceModes`/`COLOR_OPTIONS` ("become a colour" — a
     *  different, sometimes opposite, intent — out of scope per the issue).
     *  `"C"` (colourless, Giver of Runes) is a legal value but carries no
     *  colour-EVIDENCE opinion — `colorModePrior` scores it neutral rather
     *  than against the opponent's footprint. Absent for a non-colour modal
     *  option (Primal Clay's body modes) AND for a "become a colour" pick. */
    colorMode?: Color;
    /** Set when this candidate names ONE creature type (CR 205.3m) at an
     *  as-enters `{ kind: "subtypes" }` choice — threaded from
     *  `PendingChoice.options[].subtype` by `optionPickCandidates`. Absent for
     *  every other `option-pick` candidate and for a multi-type pick (the
     *  ordered land pair), which names no single type. */
    subtypeMode?: string;
};

/** The pluggable prior seam: score a candidate at a choice node. Higher = try
 *  first. Pure — must never mutate `state`. */
export type ChoicePriorFn = (
    state: GameState,
    choice: PendingChoice,
    candidate: PriorCandidate
) => number;

/** Neutral prior for a candidate no heuristic has an opinion about. Every
 *  branch of `heuristicChoicePrior` is expressed as a deviation from it. */
export const NEUTRAL_PRIOR = 0.5;

/** Board worth (in the evaluator's rough point currency) at which giving up
 *  material drives an accept's prior to the floor. A 12/12 Phyrexian Dreadnought
 *  sits far above it, so "sacrifice the Dreadnought" opens LAST — the search
 *  still explores it and can still choose it on reward. */
const MATERIAL_PRIOR_SCALE = 400;

/** Life total fraction at which paying life stops looking cheap. */
const LIFE_PRIOR_SCALE = 20;

/** Prior of a `search-library` candidate that finds nothing of worth — and so
 *  of "fail to find" (CR 701.23b) itself. Every real find scores above it by
 *  its `materialGained`, which is exactly the ordering first-play urgency
 *  wants; the floor stays inside the band so failing to find is still reachable
 *  (a search that shuffles away a stacked library CAN be the right answer). */
const SEARCH_FIND_PRIOR_FLOOR = 0.3;

/** Prior floor / ceiling. A candidate is never pruned by its prior — pruning is
 *  the generator's job (`candidates()` is self-pruning) — so priors stay inside
 *  a band that keeps every candidate reachable. */
const PRIOR_MIN = 0.05;
const PRIOR_MAX = 0.95;

function clampPrior(v: number): number {
    return v < PRIOR_MIN ? PRIOR_MIN : v > PRIOR_MAX ? PRIOR_MAX : v;
}

function acceptOf(move: Move): boolean | undefined {
    return move.kind === "may-pay" ||
        move.kind === "land-entry" ||
        move.kind === "draw-replacement"
        ? move.accept
        : undefined;
}

// ---------------------------------------------------------------------------
// Colour-mode prior (issue #2306) — "protection from the colour of your
// choice" and its siblings (`protectionColorModes`), scored against the
// opponent's OBSERVED colour footprint instead of the flat NEUTRAL_PRIOR
// every `option-pick` candidate fell to before (no branch existed for a
// `resolution-choice` move — `acceptOf` returns `undefined` for it, so every
// colour mode was indistinguishable at this seam).
// ---------------------------------------------------------------------------

/** How much of the prior BAND (`PRIOR_MIN`..`PRIOR_MAX`) a colour mode's
 *  SHARE of the opponent's total observed evidence claims. A colour with
 *  ZERO evidence sits at `PRIOR_MIN`; a colour that is the opponent's ENTIRE
 *  footprint sits at `PRIOR_MAX`; an even split across N shown colours sits
 *  proportionally between — never a hard filter, `choiceCandidates` still
 *  opens every mode (CHOICE_TOP_K comfortably covers 5-6 colour modes), so a
 *  low-share colour is still explorable and still choosable on real reward
 *  (the "lethal threat on the stack" case). */
function colorModePrior(
    state: GameState,
    choice: PendingChoice,
    candidate: PriorCandidate
): number {
    const color = candidate.hint?.colorMode;
    // No colour hint (a non-colour modal option) or colourless (CR 105.2a —
    // "protection from colourless" has no colour-EVIDENCE opinion, and must
    // stay pickable per the issue's acceptance criteria): neutral, same as
    // every other kind this seam has no opinion about.
    if (color === undefined || color === "C") return NEUTRAL_PRIOR;
    const opponentId = getOpponentId(state, choice.playerId);
    const evidence = observedOpponentColors(state, opponentId);
    const total = Object.values(evidence).reduce((sum, n) => sum + (n ?? 0), 0);
    // Edge case (acceptance criteria): no colour evidence at all — every mode
    // stays at the neutral baseline, any pick is acceptable, nothing stalls.
    if (total <= 0) return NEUTRAL_PRIOR;
    const share = (evidence[color] ?? 0) / total;
    return clampPrior(PRIOR_MIN + share * (PRIOR_MAX - PRIOR_MIN));
}

// ---------------------------------------------------------------------------
// Subtype prior (issue #2710) — the as-enters "choose a creature type" choice
// (Engineered Plague, Conspiracy) and its land-type sibling. CR 205.3m's table
// alone is ~280 entries, so this is the one `option-pick` whose option list
// dwarfs `CHOICE_TOP_K`: at the flat NEUTRAL_PRIOR every type ties and the
// stable top-K keeps the first eight ALPHABETICALLY, so the bot named Advisor
// on every board it ever saw.
// ---------------------------------------------------------------------------

/** Census weight of one permanent on EITHER battlefield, against
 *  `OWN_HIDDEN_SUBTYPE_WEIGHT` for one card in the chooser's own hand or
 *  library. A permanent outweighs a hidden card because it is in play NOW —
 *  for an effect about the board (a -1/-1 to the chosen type) it is the only
 *  evidence that matters — while a library card is one draw among many that
 *  may never come. Two to one, not more: a decklist of one tribe must still be
 *  able to outrank a lone permanent of another, because a choice whose payoff
 *  is the chooser's own future creature spells (a mana source restricted to
 *  the chosen type) has nothing else to go on. The seam is read for ORDER
 *  (top-K), so only the ratio matters. */
const BATTLEFIELD_SUBTYPE_WEIGHT = 2;
const OWN_HIDDEN_SUBTYPE_WEIGHT = 1;

/** Whether a subtype line names every CR 205.3m creature type — a CR 702.73a
 *  changeling: its line is its printed subtypes followed by the whole table
 *  (`cards/abilities/changeling.ts`), so the length alone settles it, as no
 *  printed line comes near the table's size. Such a card is evidence for no
 *  type in particular, and counting it would add the same mass to all ~280
 *  options at once, so the census skips it whole. */
function namesEveryCreatureType(subtypeList: readonly string[]): boolean {
    return subtypeList.length >= CREATURE_SUBTYPES.size;
}

/** Add `weight` per literal subtype of each card in `cardList` to `census`,
 *  skipping a changeling line (`namesEveryCreatureType`). */
function addSubtypes(
    census: Map<string, number>,
    cardList: readonly CardInstanceState[],
    weight: number
): void {
    for (let j = 0; j < cardList.length; j++) {
        const subtypeList = cardList[j].subtypes ?? [];
        if (namesEveryCreatureType(subtypeList)) continue;
        for (let k = 0; k < subtypeList.length; k++) {
            const subtype = subtypeList[k];
            census.set(subtype, (census.get(subtype) ?? 0) + weight);
        }
    }
}

/** The weighted subtype census an as-enters `subtypes` choice is ranked
 *  against: every permanent on EITHER battlefield, plus the cards in the
 *  CHOOSER's own hand and library.
 *
 *  The battlefield is read off the live (post-layer-4) `subtypes`, so a
 *  type-changing effect is reflected — Conspiracy's "creatures you control are
 *  the chosen type" moves this census, which is the point. EVERY permanent,
 *  not only creatures: the choice serves CR 205.3m creature types AND CR 205.3i
 *  land types (Illusionary Terrain), and a census that knew only creatures
 *  would score a count-1 LAND-type card as "no evidence anywhere". The wider
 *  domain costs the creature-type case nothing: a type's ORDER is its weighted
 *  count, and a land subtype is never one of its options.
 *
 *  The chooser's own hand and library are information the chooser HAS: its
 *  hand, and its library's composition as its known decklist (the order is
 *  never read). For a choice whose payoff is the chooser's own future creature
 *  spells they are the only evidence there is: on a creature-less board a
 *  battlefield-only census left every type tied, and the stable top-K handed
 *  the search the alphabet's first eight. The OPPONENT's hand and library are
 *  hidden zones (CR 400.2) and are never read. The hidden zones count every
 *  literal subtype, as the battlefield does, not only creature types: a
 *  creature-type choice's order is unmoved by the land types in a decklist,
 *  and a land-type choice leans toward the chooser's own basics, which is
 *  the same presence evidence for that table.
 *
 *  DELIBERATELY NOT MEMOIZED on the state (PR review, issue #2710). The obvious
 *  one-slot cache keyed on `GameState` reference identity is WRONG here, unlike
 *  `choiceCandidates`' own: `applyMoveInSearch` mutates ONE `GameState` object
 *  in place for a whole descent and rollout (`gre/search.ts`), so the second
 *  as-enters choice in an iteration — a second Plague, or a Plague then a
 *  Conspiracy — would be scored against the board as it stood at the first, and
 *  the alphabetical top-K this prior exists to remove would come back silently. */
function subtypeCensus(
    state: GameState,
    chooserId: string
): Map<string, number> {
    const census = new Map<string, number>();
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        addSubtypes(census, player.battlefield, BATTLEFIELD_SUBTYPE_WEIGHT);
        if (player.id !== chooserId) continue;
        addSubtypes(census, player.hand, OWN_HIDDEN_SUBTYPE_WEIGHT);
        addSubtypes(census, player.library, OWN_HIDDEN_SUBTYPE_WEIGHT);
    }
    return census;
}

/** A subtype's share of the weighted census mass (`subtypeCensus`), mapped onto
 *  the prior BAND exactly as `colorModePrior` maps a colour's share of the
 *  opponent's footprint: a type with no evidence sits at `PRIOR_MIN`, a type
 *  carried by everything counted sits at `PRIOR_MAX`.
 *
 *  UNSIGNED BY DESIGN. This seam says which types are worth OPENING, never
 *  which is good: "-1/-1 to all creatures of the chosen type" wants the
 *  opponent's tribe and a lord or a restricted mana source wants its own, and
 *  the two are the same candidate set. Ranking by presence hands the search a
 *  top-K of types that actually exist — on the board or in the chooser's own
 *  cards — and lets `evaluate` decide between them; scoring one side's types
 *  up would be a card-shaped assumption about the sign of an effect this seam
 *  cannot see (ADR 0102).
 *
 *  TWO CONSEQUENCES worth stating, because neither is a bug and both are
 *  visible in play. A census empty in every counted zone (no creature anywhere
 *  the chooser can see or owns) leaves every type at the neutral baseline: no
 *  evidence, any pick is as good as another, nothing stalls. And once ANY
 *  subtype is counted, every ABSENT type ties at `PRIOR_MIN`, so the K slots
 *  the counted types do not fill go to the alphabetical tail — a tribe that
 *  sits only in the opponent's hidden zones is a read this seam does not have.
 *  Nothing is ever PRUNED by a prior, so that pick stays legal and reachable;
 *  it is simply not one the search is handed. */
function subtypeModePrior(
    state: GameState,
    choice: PendingChoice,
    candidate: PriorCandidate
): number {
    const subtype = candidate.hint?.subtypeMode;
    if (subtype === undefined) return NEUTRAL_PRIOR;
    const census = subtypeCensus(state, choice.playerId);
    let total = 0;
    census.forEach((n) => {
        total += n;
    });
    if (total <= 0) return NEUTRAL_PRIOR;
    const share = (census.get(subtype) ?? 0) / total;
    return clampPrior(PRIOR_MIN + share * (PRIOR_MAX - PRIOR_MIN));
}

/** v1 prior: the live bot's existing choice heuristics (`brain.ts`, ADR 0016),
 *  restated as an ORDERING score instead of a hard answer.
 *
 *  - `may-pay` (CR 117.3a / 118.4): a cost that gives up nothing but mana/small
 *    life is worth trying first; the more material an accept sacrifices or
 *    discards, the later it opens (brain.ts picks victims worst-first for the
 *    same reason). Declining is always the neutral baseline.
 *  - `land-entry-tapped` (CR 614.12 / ADR 0051, shock lands): paying a couple of
 *    life to enter untapped is the standard play — brain.ts pays iff affordable.
 *  - `draw-replacement` (CR 614 / ADR 0061, Zur's Weirding): brain.ts DECLINES —
 *    paying life to bin an unknown card is speculative.
 *  - `search-library` (CR 701.23, fetchlands / tutors): the better the card
 *    found, the earlier that branch opens; failing to find (CR 701.23b) sits at
 *    the bottom of the band but is never pruned.
 *  - `option-pick` / `trigger-mode` colour modes (issue #2306): scored by
 *    `colorModePrior` against the opponent's observed colour footprint,
 *    checked BEFORE the accept/decline dispatch below — a `resolution-choice`
 *    move has no `.accept`, so `acceptOf` returns `undefined` and every
 *    colour mode would otherwise fall through to the flat NEUTRAL_PRIOR. */
export function heuristicChoicePrior(
    state: GameState,
    choice: PendingChoice,
    candidate: PriorCandidate
): number {
    // CR 701.23 — a library search is not a yes/no answer: it is ranked purely
    // by what it FINDS, so it is scored before the accept/decline dispatch.
    if (choice.kind === "search-library") {
        return clampPrior(
            SEARCH_FIND_PRIOR_FLOOR +
                (candidate.hint?.materialGained ?? 0) / MATERIAL_PRIOR_SCALE
        );
    }
    if (choice.kind === "option-pick" || choice.kind === "trigger-mode") {
        // CR 205.3m / 205.3i (issue #2710) — a subtype option is scored
        // against the board and the chooser's own cards (`subtypeCensus`);
        // every other option-pick keeps the colour branch (itself neutral
        // without a `colorMode` hint).
        if (candidate.hint?.subtypeMode !== undefined) {
            return subtypeModePrior(state, choice, candidate);
        }
        return colorModePrior(state, choice, candidate);
    }
    // CR 702.35a / 702.88a (issue #2983) — a reflexive cast window is not a
    // yes/no `accept` move either: its two halves are a `cast-spell` and a
    // dedicated decline Move, so `acceptOf` returns `undefined` for both and
    // every candidate would otherwise fall to the flat `NEUTRAL_PRIOR`,
    // leaving cast-vs-decline pure rollout noise.
    if (choice.kind === "madness-cast" || choice.kind === "rebound-cast") {
        return castWindowPrior(choice, candidate);
    }
    // CR 701.22 / 701.25 / 701.44a (issue #2996) — an ordered-top answer is a
    // PARTITION, not a yes/no: `acceptOf` returns `undefined` for it, so every
    // keep/bin policy would otherwise sit at the flat `NEUTRAL_PRIOR` and the
    // whole decision would be rollout noise at the opening.
    if (choice.kind === "order-top") {
        return signedMaterialPrior(candidate);
    }
    // CR 404.3 (issue #9555) — a graveyard batch's arrangement is a partition
    // too (which card goes on TOP, under a graveyard-position reader): the
    // generator's `materialGained` is the top card's worth, and the engine
    // order carries no hint, so it sits at the neutral baseline below every
    // readable top.
    if (choice.kind === "graveyard-order") {
        return signedMaterialPrior(candidate);
    }
    // CR 608.2c (issue #3388) — an optional hand pick is not a yes/no answer
    // either: its answers are `resolution-choice` submissions, so `acceptOf`
    // returns `undefined` and every branch would sit at the flat
    // `NEUTRAL_PRIOR`, leaving pick-vs-decline (and pick-WHICH) pure rollout
    // noise. The generator now says which way the pick points — `materialGivenUp`
    // for a discard/exile cost, `materialGained` for a pick whose destination is
    // the mover's own battlefield — so the same signed band the ordered-top
    // choice uses reads both shapes with one formula and no second copy of the
    // rule.
    //
    // OWN HAND ONLY (PR review finding C1). A pick out of ANOTHER player's hand
    // (`zoneOwnerId` — the Deep-Cavern Bat / Elite Spellbinder strip) carries a
    // `materialGivenUp` hint measuring the OPPONENT's card, and reading it here
    // would subtract their loss from the decider's prior: exiling their best
    // card would open LAST. Those picks keep the flat `NEUTRAL_PRIOR`; the
    // generator orders them best first and drops the far weaker ones instead
    // (`handPickCandidates`, issue #8271).
    if (
        choice.kind === "choose-hand-card" &&
        (choice.zoneOwnerId ?? choice.playerId) === choice.playerId
    ) {
        return signedMaterialPrior(candidate);
    }

    // CR 107.1b / 107.3f (issue #1701) — a numeric nomination gets NO branch
    // here, deliberately, and so falls through to the flat `NEUTRAL_PRIOR`
    // below (`acceptOf` returns undefined for it). A cheap-first bias was
    // written and removed at review: `0.6 - paid / 12` put a 12x prior gap
    // against the MAX on a monotone consequence — Decree of Justice with ten
    // spare mana wants every Soldier it can buy, and the bias is not just an
    // expansion order, it is how PUCT allocates visits. The shipped families
    // pull in opposite directions (monotone wants the max, capped wants a
    // small value), so there is no direction to bias without evidence, and
    // `.claude/rules/bot-development.md` asks for a discriminating blade pair
    // before a preference ships. Flat is the honest prior until one exists.
    const accept = acceptOf(candidate.move);
    if (accept === undefined) return NEUTRAL_PRIOR;

    const material = candidate.hint?.materialGivenUp ?? 0;
    const life = candidate.hint?.lifePaid ?? 0;
    const lifeDrag = life / LIFE_PRIOR_SCALE;

    switch (choice.kind) {
        case "may-pay": {
            if (!accept) return NEUTRAL_PRIOR;
            return clampPrior(
                0.75 - material / MATERIAL_PRIOR_SCALE - lifeDrag
            );
        }
        case "land-entry-tapped":
            // Entering untapped is the tempo default; the life is the only cost.
            return accept ? clampPrior(0.7 - lifeDrag) : 0.4;
        case "draw-replacement":
            // Denying an UNKNOWN card for life: speculative, opens second.
            return accept ? clampPrior(0.35 - lifeDrag) : 0.65;
        case "miracle-reveal":
            // CR 702.94a — the generator emits ONE policy candidate (reveal
            // iff the Bot will cast), so there is nothing to order.
            return NEUTRAL_PRIOR;
        // Issue #4441 — every other kind is listed, so a NEW `PendingChoiceKind`
        // reds `check:ts` here until its author decides its prior rather than
        // inheriting the flat one by omission. None of these has an accept /
        // decline shape or a structural hint this function reads: a numeric
        // nomination is flat on purpose (issue #1701, above); the rest are
        // zone / player / pile / order picks whose candidates carry no signed
        // hint yet, or kinds the Brain answers outside the tree.
        case "keep-permanents":
        case "sacrifice-permanents":
        case "keep-hand":
        case "pick-source":
        case "untap-pick":
        case "discard-hand":
        case "reorder-library":
        case "reveal-hand":
        case "choose-permanents":
        case "partition":
        case "choose-hand-card":
        case "choose-graveyard-card":
        case "choose-exile-card":
        case "choose-library-card":
        case "choose-outside-game-card":
        case "choose-damage-target":
        case "choose-player":
        case "draw-look-keep":
        case "look-distribute":
        case "choose-categorized":
        case "legend-keep":
        case "meld-arrange":
        case "choose-aura-host":
        case "mulligan-bottom":
        case "opening-hand-action":
        case "trigger-order":
        case "name-card":
        case "random-reveal":
        case "divide-piles":
        case "pick-pile":
        case "number-pick":
        case "shortcut-response":
        case "replacement-order":
            // CR 616.1 — the replacement-order options are valued by search
            // (each option's resumed outcome), not by a prior.
            return NEUTRAL_PRIOR;
        default:
            return assertNever(
                choice.kind,
                "PendingChoiceKind in heuristicChoicePrior"
            );
    }
}

/** CR 702.35a / 702.88a (issue #2983) — prior for a reflexive CAST WINDOW
 *  candidate: the Madness window ("cast it for its madness cost or put it into
 *  your graveyard") and the Rebound window ("you may cast this card from exile
 *  without paying its mana cost").
 *
 *  Both open the CAST above the decline, because in both the decline is the
 *  branch that throws value away and the cast is the branch that spends
 *  something to keep it — that asymmetry is structural, not card knowledge:
 *
 *    * Madness: declining BINS the card (`declineMadness`, gre/madness.ts).
 *      The card is leaving the player's hand either way; the only question is
 *      whether it leaves to the graveyard or onto the stack. The cast is
 *      therefore favoured, but only mildly — the madness cost is real mana that
 *      could buy something else this turn.
 *    * Rebound: the recast is FREE (CR 702.88a) and the window never comes
 *      back — declining leaves the card exiled forever (CR 702.88c). A free
 *      spell is close to strictly better than no spell, so this opens higher
 *      than Madness's.
 *
 *  Neither is a filter. A cast the generator could not build never reaches this
 *  seam at all (it emits the decline alone), and a cast that IS built but plays
 *  badly loses on reward like any other branch — `PRIOR_MIN`/`PRIOR_MAX` keep
 *  the decline reachable in both directions. */
function castWindowPrior(
    choice: PendingChoice,
    candidate: PriorCandidate
): number {
    const isDecline =
        candidate.move.kind === "madness-decline" ||
        candidate.move.kind === "rebound-decline";
    if (choice.kind === "rebound-cast") {
        return isDecline ? 0.25 : 0.8;
    }
    return isDecline ? 0.4 : 0.65;
}

/** CR 701.22 / 701.25 / 701.44a (issue #2996) — the SIGNED-MATERIAL prior:
 *  one formula for every choice whose answers are `resolution-choice`
 *  submissions rather than a yes/no `accept`, read off the two hints the
 *  generator already fills in. Written for one keep/bin policy at an
 *  ordered-top choice; shared since issue #3388 with the optional HAND pick,
 *  whose answers have the same shape and the same two directions (a discard or
 *  exile cost is `materialGivenUp`, a put-onto-the-battlefield pick is
 *  `materialGained`).
 *
 *  Keeping everything is the baseline: it is what the pre-#2996 default did and
 *  it is never illegal. Every bin is scored by what the generator says that bin
 *  actually costs — `materialGivenUp` is the worth the binned cards had as the
 *  next draw MINUS whatever they are still worth where they land, and
 *  `materialGained` is the same difference when it comes out the other way
 *  (a reanimation target surveilled into a graveyard the owner can reach).
 *
 *  So binning near-worthless cards opens FIRST, binning a bomb opens LAST, and
 *  binning something the graveyard wants opens above the baseline. It is bias
 *  only — the band keeps every policy reachable, and which one is actually
 *  chosen is settled by reward, on a top the search can now see because
 *  `determinize` pins the peeked run (issue #1524 + the open-peek pin here). */
function signedMaterialPrior(candidate: PriorCandidate): number {
    const givenUp = candidate.hint?.materialGivenUp ?? 0;
    const gained = candidate.hint?.materialGained ?? 0;
    // Keep-everything: no cards move, so both hints are 0 and this is exactly
    // the neutral baseline.
    if (givenUp === 0 && gained === 0) return NEUTRAL_PRIOR;
    return clampPrior(
        NEUTRAL_PRIOR + (gained - givenUp) / MATERIAL_PRIOR_SCALE
    );
}

// ---------------------------------------------------------------------------
// v2 prior: OP_VALUERS, context-aware (issue #1433)
// ---------------------------------------------------------------------------

/** How much of the OPPONENT's biggest real battlefield threat's worth
 *  (`permanentWorth` — CR 613 effective P/T, live board state) a
 *  removal-tagged candidate's context-aware bonus reads. This is the ONE
 *  genuinely context-aware signal `dslChoicePrior` adds on top of a card's
 *  own (context-free) script value: a Terror found across the table from a
 *  Craw Wurm is a better find than the same Terror across an empty board —
 *  issue #1433's "removal targets the biggest threat" acceptance example.
 *  Deliberately narrow rather than re-deriving full live-amount grounding for
 *  a card that hasn't been cast yet (a library/hand card has no `$X`/`$paid`
 *  binding to read — see `grounding.ts`'s CONTEXT-AWARE doc comment). */
const REMOVAL_TARGET_BONUS_SCALE = 0.5;

/** The biggest real creature `perspectivePlayerId`'s OPPONENT controls right
 *  now, in `permanentWorth`'s currency. 0 with no creatures on the board (a
 *  removal-tagged candidate still scores its own latent worth; it just gets
 *  no urgency bump). */
function biggestOpposingThreat(
    state: GameState,
    perspectivePlayerId: string
): number {
    const opponent = getPlayer(
        state,
        getOpponentId(state, perspectivePlayerId)
    );
    let best = 0;
    const cList = opponent.battlefield;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        if (!c.types.includes("Creature")) continue;
        best = Math.max(best, permanentWorth(state, c));
    }
    return best;
}

/** Context-aware bump on top of a card's own script worth: a targeted board-
 *  removal script (`boardRemoval` + `targeted` tags, `opValuers.ts`) reads
 *  urgency from the REAL opposing board. Every other tag is unaffected.
 *  Reads the merged spell+ABILITY script (`scriptOpValueOf`, issue #1433
 *  review finding 1) so an ABILITY-only removal permanent (Icy Manipulator,
 *  Royal Assassin — no spell `effects[]` of their own) is not silently
 *  invisible to the tag check. */
function contextAwareRemovalBonus(
    state: GameState,
    perspectivePlayerId: string,
    card: CardInstanceState,
    ctx: GroundingContext
): number {
    const scripted = scriptOpValueOf(card, ctx);
    if (!scripted) return 0;
    const isTargetedRemoval =
        scripted.tags.includes("boardRemoval") &&
        scripted.tags.includes("targeted");
    if (!isTargetedRemoval) return 0;
    return (
        biggestOpposingThreat(state, perspectivePlayerId) *
        REMOVAL_TARGET_BONUS_SCALE
    );
}

/** `search-library` (CR 701.23): re-reads the REAL library (the choice is
 *  still live — the found cards haven't left it yet) for the candidate's
 *  named ids, and scores their summed `libraryTargetWorth` PLUS the
 *  context-aware removal bonus. Mirrors `heuristicChoicePrior`'s banding
 *  (`SEARCH_FIND_PRIOR_FLOOR` + worth / `MATERIAL_PRIOR_SCALE`) so the two
 *  providers stay on one calibrated scale. Grounds `libraryTargetWorth`'s
 *  noncreature script read with `contextAwareGroundingForChoice` (issue
 *  #1433 review finding 2) — the seam's first live, non-test caller of
 *  `contextAwareGrounding` — so a script whose magnitude depends on the
 *  REAL board (a `count`-scaled amount) prices differently than its
 *  context-free representative-1 floor. */
function dslSearchLibraryPrior(
    state: GameState,
    choice: PendingChoice,
    candidate: PriorCandidate
): number {
    if (candidate.move.kind !== "resolution-choice") return NEUTRAL_PRIOR;
    const ids = candidate.move.cardInstanceIds ?? [];
    if (ids.length === 0) {
        // CR 701.23b — "fail to find" carries no material of its own.
        return clampPrior(SEARCH_FIND_PRIOR_FLOOR);
    }
    const zoneOwner = getPlayer(state, choice.zoneOwnerId ?? choice.playerId);
    const ctx = contextAwareGroundingForChoice(state, choice.playerId);
    // Issue #3041 — the SAME destination the candidate generator ranked and
    // admitted on (`choiceCandidates.ts`), derived by the same function, so the
    // ordering here can never disagree with the admission there.
    const destination = searchFindDestination(state, choice);
    const pricing = {
        destination,
        handNeed: true,
        ...(destination === "graveyard"
            ? {
                  recursionAccess: graveyardRecursionAccessFor(
                      state,
                      zoneOwner.id
                  ),
              }
            : {}),
    };
    // The removal bonus prices "what this card would do WHEN CAST at the
    // opposing board", so it is exactly as destination-blind as the worth was:
    // a Swords to Plowshares buried in a graveyard kills nothing, and adding
    // the bonus on top of a near-floor graveyard worth would lift it back over
    // the reanimation target this fix exists to rank first.
    //
    // The gate is the GRAVEYARD destination specifically, NOT "every zone the
    // card could be cast from" — `"exile"` (Jester's Cap, Lobotomy) keeps the
    // bonus even though the card is not castable from there either. That is
    // deliberate and is the same narrowness the worth itself has: this fix
    // changes graveyard-bound pricing and leaves every other destination
    // byte-identical, so exile's own (separate) mis-pricing stays exactly as it
    // was rather than being half-corrected here on the way past.
    const buriedInGraveyard = destination === "graveyard";
    let worth = 0;
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const card = zoneOwner.library.find((c) => c.id === id);
        if (!card) continue;
        worth += libraryTargetWorth(state, choice.playerId, card, ctx, pricing);
        if (!buriedInGraveyard) {
            worth += contextAwareRemovalBonus(
                state,
                choice.playerId,
                card,
                ctx
            );
        }
    }
    return clampPrior(SEARCH_FIND_PRIOR_FLOOR + worth / MATERIAL_PRIOR_SCALE);
}

// ---------------------------------------------------------------------------
// Degenerate-branch penalty (issue #1888 item 3)
// ---------------------------------------------------------------------------

/** Prior for a candidate PROVED to resolve to no change at all — an empty
 *  selection on an optional pick that nothing downstream reads (Chrome Mox
 *  resolving its imprint trigger having imprinted nothing). Pinned to the band
 *  floor rather than removed: this is still an ordering score, so the branch
 *  opens LAST and the search can still choose it on reward. Was `NEUTRAL_PRIOR`
 *  — indistinguishable from every answer that does something. */
const DEGENERATE_PRIOR = PRIOR_MIN;

/** Whether this candidate is the provably-does-nothing branch of the choice.
 *
 *  The probe is the `dominance.ts` one (issue #1887), applied one level down —
 *  the SAME exact-equality proof on a clone, not a second parallel prober. It
 *  is deliberately gated to the EMPTY-SELECTION shape before any clone is made:
 *  the probe costs a clone plus a whole-`GameState` deep compare, and priors are
 *  scored for every candidate at every choice ply, so it may only ever be paid
 *  for the at-most-one candidate per node that could plausibly be degenerate.
 *  A non-empty answer moves cards by construction and can never prove out.
 *
 *  That shape gate bounds the probe per VISIT; what bounds it per SEARCH is
 *  `dominance.ts`' per-decision memo (`beginDominanceDecision`, opened by
 *  `searchWithTrace`). This function runs at every in-tree choice-node visit of
 *  every iteration — without the memo the probe count would be O(iterations),
 *  the #1905 review-finding-3 regression (PR #1914 review finding 1). With it,
 *  each distinct choice identity is proved once per decision and every later
 *  visit reads the cached verdict. */
function isDegenerateChoiceCandidate(
    state: GameState,
    choice: PendingChoice,
    candidate: PriorCandidate
): boolean {
    const move = candidate.move;
    if (move.kind !== "resolution-choice") return false;
    if ((move.cardInstanceIds?.length ?? 0) > 0) return false;
    // CR 701.23b — "fail to find" always SHUFFLES, so a search-library empty
    // pick is never a no-op. Skipping the probe for that kind keeps the one
    // high-traffic choice node free of a clone it can only ever answer "no".
    if (choice.kind === "search-library") return false;
    return isNoOpChoiceAnswer(state, choice, move);
}

/** v2 prior (issue #1433): reads `OP_VALUERS` context-aware for the choice
 *  kind whose candidates carry real card material with no cheaper structural
 *  hint to lean on (`search-library`'s finds — a library card's worth is
 *  genuinely the card's own script, not a cost paid). Falls back to the v1
 *  heuristic for every other kind, including `may-pay` (issue #1433 review
 *  finding 3): a `may-pay` accept's material is ALREADY summed by the
 *  candidate generator (`mayPayCandidates`, `choiceCandidates.ts`) through
 *  the SAME `permanentWorth`/`prospectiveCardWorth` this module would
 *  otherwise re-derive — a separate `dslMayPayPrior` leg would only
 *  recompute `hint.materialGivenUp` from scratch (and, unlike the hint,
 *  silently score an unresolvable instance id as "free" rather than falling
 *  back to the hint), so deleting it and reading `heuristicChoicePrior`'s
 *  `hint`-driven band directly is both simpler and strictly more robust.
 *  This IS the "heuristics may remain as fallback where no Op maps" the
 *  acceptance criteria call for, not a separate escape hatch. */
export const dslChoicePrior: ChoicePriorFn = (state, choice, candidate) => {
    if (isDegenerateChoiceCandidate(state, choice, candidate)) {
        return DEGENERATE_PRIOR;
    }
    switch (choice.kind) {
        case "search-library":
            return dslSearchLibraryPrior(state, choice, candidate);
        default:
            return heuristicChoicePrior(state, choice, candidate);
    }
};

let activePriorFn: ChoicePriorFn = dslChoicePrior;

/** Bumped on every `setChoicePriorFn`/`resetChoicePriorFn` call (issue
 *  #1520). `priorFor` reads the module-level `activePriorFn`, so it is only
 *  pure ACROSS TIME while nothing swaps the provider — true throughout a real
 *  search (the provider is never swapped mid-run) but not in a test that
 *  installs a stub between two calls over the same `(state, choice)`. A
 *  downstream cache (`choiceCandidates`' one-slot memo) reads this counter
 *  instead of assuming purity it can't verify. */
let priorFnGeneration = 0;

/** Install a different prior provider (a stub in a test, or a rollback to
 *  `heuristicChoicePrior`). Returns the previous provider so a caller can
 *  restore it. */
export function setChoicePriorFn(fn: ChoicePriorFn): ChoicePriorFn {
    const previous = activePriorFn;
    activePriorFn = fn;
    priorFnGeneration++;
    return previous;
}

/** Restore the default DSL-derived provider (`dslChoicePrior`, issue
 *  #1433). */
export function resetChoicePriorFn(): void {
    activePriorFn = dslChoicePrior;
    priorFnGeneration++;
}

/** Current prior-provider generation (issue #1520) — see `priorFnGeneration`. */
export function getChoicePriorGeneration(): number {
    return priorFnGeneration;
}

/** Score a choice-node candidate through the currently-installed provider.
 *  The ONLY entry point search / candidate generation may call. */
export function priorFor(
    state: GameState,
    choice: PendingChoice,
    candidate: PriorCandidate
): number {
    return activePriorFn(state, choice, candidate);
}
