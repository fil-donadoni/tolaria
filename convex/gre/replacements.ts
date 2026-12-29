// Replacement effects engine (CR 614 / 616).
//
// Replacement effects intercept a game event BEFORE the original action runs
// and either rewrite the event payload (damage redirected, lifegain converted
// to draw) or cancel the event entirely (Lich's "don't lose the game"). They
// are continuous effects active while their source is on the battlefield —
// with ONE narrow exception (issue #2106): a self-referential "would be put
// into a graveyard from anywhere ... instead" clause is intrinsic to the
// object itself, not to it sitting on a battlefield, so `ReplacementEffect
// .appliesFromAnyZone` lets `collectReplacementCandidates` also find it by instance id
// while the card sits in hand/library/on the stack. See that flag's doc
// comment and `collectReplacementCandidates` below.
//
// CR 616.1 — which effect applies first is ONE question: the candidate set
// `collectReplacementCandidates` builds, ordered by `orderReplacementCandidates`.
// Every class of effect that can modify an event is a member of one candidate
// set (`ReplacementCandidate`), ranked by class and then by an explicit
// seat/slot key:
//   1. `source-prevention` — CR 615 source-scoped shields (damage only);
//   2. `replacement` — CR 614 continuous replacements, APNAP from the active
//      player, then battlefield-declaration order; `draw-replacement` — the
//      draw family's CR 614 replacements, the drawing player's own first;
//   3. `one-shot-replacement` — CR 614 transient shields
//      (`state.damageRedirections`, destroy shields, graveyard grants);
//      `destroy-shield` — the destroyed permanent's regeneration (CR 614.8)
//      and the umbra armor Auras on it (CR 702.89a), after the destroy
//      shields;
//   4. `target-prevention` — CR 615 shields keyed to the FINAL recipient, and
//      protection's damage leg (CR 702.16e).
// The apply loop below applies classes 1–3, except the damage store's
// one-shot shields; it leaves those and class 4 to their own appliers once
// the loop has settled the event (`applyTransientDamageRedirections`, the
// funnel tail, the sinks' `consumePreventionIfAny` /
// `applyPlayerDamagePrevention` / protection / `applyTargetPrevention`), in
// exactly that rank — unless the affected player picks one (below).
//
// For a DAMAGE event inside a decision session (ADR 0190,
// `gre/replacementOrder.ts`), the affected player answers: when
// `isReplacementChoiceOwed` says the order among the applicable effects can
// change the outcome, the loop reads their pick from the ledger (a probe
// records the open choice instead). Every damage candidate joins that choice
// when it applies to the event as it stands, the class 3–4 damage stores too
// (`isDownstreamDamageCandidate`): each is applied in the loop by its own
// per-entry applier when picked (`applyDamageRedirectionAt`,
// `gre/damageTargetCandidates.ts`), and at its downstream rank otherwise.
// A DRAW event asks the same way: its candidates are the `draw-replacement`
// class (ranked with the CR 614 replacements, the drawing player's own
// first), applied one per round by `resolveDrawReplacements`, and the
// drawing player picks when `isReplacementChoiceOwed` says the order matters.
// A GRAVEYARD-BOUND or ENTRY event asks its affected object's controller (or
// owner) when two applicable redirects would settle it differently
// (`isDestinationRewriteChoiceOwed`); once one sends the object elsewhere no
// other applies (`isDestinationRewritten`, CR 616.1f).
// Every other family the loop serves — life change, discard, losing the
// game, tap, destroy, token creation, counter placement — asks its affected
// player (or the affected permanent's controller) when two applicable
// effects lead to different outcomes (`isOutcomeChoiceOwed`, which applies
// each choice on a clone and compares what it leaves).
// The session is open inside a unit of work: a stack resolution, a combat
// damage step, the draw step's draw, a state-based-action check, the cleanup
// hand-size discard, an as-enters answer, a cost commit, a cost-paying
// choice answer and a mana ability's own cost paid at any tap: by hand or by
// an auto-tap plan, for a cast, an activation, the attack mana tax or at
// priority (ADR 0190, `gre/costPaymentUnit.ts`). An event outside one (a
// mana ability's own cost paid inside a may-pay window, whose choice is
// already queued, ADR 0190 Amendment VII) takes the order above as the
// engine's fixed stand-in for the affected player's choice (CR 616.1e).
//
// CR 616.1a–d ladder: before the order above is consulted,
// `narrowByPrecedenceLadder` forces the pick onto the highest rung any
// applicable candidate occupies (a declared `ReplacementEffect
// .precedenceRung`); the order then picks within it, or the affected player
// does. No shipped effect declares a rung, and per family (census:
// `replacementOrderCensus.test.ts`):
//   damage, draw, graveyard-bound, life-change, discard, lose-game, tap,
//   destroy, token-created, counter-placed — 616.1a implicitly satisfied as
//   well: a self-replacement (CR
//   614.15) is part of the resolving effect's own script and settles the event
//   BEFORE it reaches its entry point; 616.1b–d name entry events and cannot
//   arise.
//   enters-battlefield — 616.1a–d hold among the CR 614 entry replacements.
//   An "as it enters" copy choice (CR 614.1c, 616.1c) is not a candidate but
//   is answered first: a nontoken entry owing one parks before this loop
//   runs, and the loop runs on the resume against the copy
//   (`enterBattlefieldDestinationFor`); a token's resume does not re-run it.
//   The entry-counter clauses (CR 614.1c) apply in the entry tail once
//   the loop has let the object enter; every shipped entry replacement only
//   redirects the destination, which no counter changes. A token's entry is
//   asked after its creation (CR 616.1g: `createTokenPermanents` applies the
//   token-created replacements before any token's entry).
//
// CR 614.5: a given replacement applies at most once per event. The loop
// tracks one key per candidate to honor that, and is bounded by a sanity cap
// (64 iterations) against pathological cycles.

import { shieldNamesDamageSource } from "./damageSourceIdentity";
import { cloneGameState } from "./clone";
import { findPermanent } from "./lookup";
import { addGameCount } from "./gameRecord";
import { drawsLeftThisTurn } from "./drawCaps";
import type {
    AsEntersChoice,
    CardType,
    Color,
    CounterPlacedReplacementEvent,
    DamageEffectKind,
    DamageLifeLossReplacementEvent,
    DamageReplacementEvent,
    DestroyReplacementEvent,
    DiscardReplacementEvent,
    DrawReplacementEffect,
    DrawReplacementEvent,
    DrawReplacementOutcome,
    EntersBattlefieldReplacementEvent,
    GraveyardBoundReplacementEvent,
    LifeChangeReplacementEvent,
    LoseGameReplacementEvent,
    PermanentView,
    ReplacementApplyContext,
    ReplacementEffect,
    ReplacementEvent,
    ReplacementEventKind,
    ReplacementPrecedenceRung,
    ReplacementStateView,
    SourceDamagePreventionShield,
    TapReplacementEvent,
    TokenCreatedReplacementEvent,
} from "../cards/types";
import { tryGetDefinition } from "../cards";
import { dredgeCountOf, dredgeReplacement } from "../cards/abilities/dredge";
import { getCardColors } from "../cards/colors";
import { isDamageablePermanent, liveStaticDefinition } from "./constants";
import { turnFaceUpOnBattlefield } from "./faceDown";
import { resolveZoneKeywords } from "./zoneCharacteristics";
import {
    cardNameOf,
    nextDamageEventKey,
    nextDrawEventKey,
    nextEntryEventKey,
    nextGraveyardBoundEventKey,
    nextSubjectEventKey,
    readReplacementOrderPick,
    recordReplacementOrderRequest,
    replacementChoiceSession,
    type ReplacementOrderRequest,
    type SubjectReplacementEvent,
} from "./replacementOrder";
import { STATIC_EFFECT_CTX } from "./layers";
import type {
    CardInstanceState,
    DamageRedirection,
    GameState,
    GraveyardBoundRedirectGrant,
} from "./state";
import { UMBRA_ARMOR_KEYWORD, umbraArmorAurasOf } from "./umbraArmor";
import {
    applyTargetCandidate,
    protectionMayPreventDamage,
    protectionPreventsDamage,
    targetCandidateApplies,
    targetCandidateLabel,
} from "./damageTargetCandidates";
import {
    addCounterToCard,
    applyUmbraArmor,
    bumpDamageDealtToPlayer,
    emitLifeLost,
    enqueuePublicRevealNotice,
    gainLifeEmitting,
    healPermanent,
    getPlayer,
    moveCard,
    putHandCardOnTopOfLibrary,
    payRemoveCounterCost,
    putHandCardOntoBattlefield,
    reduceLifeFromDamage,
    regeneratePermanent,
    sourceShieldCoversEvent,
    type PendingPreventionRider,
} from "./state";

/** Finds a card instance ANYWHERE in the game — every zone of every player,
 *  plus the stack — by its instance id. Used only by the self-referential
 *  graveyard-bound / discard lookup below: unlike the battlefield scan `collectReplacementCandidates`
 *  otherwise runs, this looks up exactly ONE known instance (never a wide
 *  scan), so it cannot leak a replacement onto a different copy of the same
 *  card. */
function findCardInstanceAnywhere(
    state: GameState,
    instanceId: string
): CardInstanceState | undefined {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const zoneList = [
            player.battlefield,
            player.hand,
            player.library,
            player.graveyard,
            player.exile,
        ];
        for (let j = 0; j < zoneList.length; j++) {
            const zone = zoneList[j];
            const hit = zone.find((c) => c.id === instanceId);
            if (hit) return hit;
        }
    }
    return state.stack.find((s) => s.id === instanceId);
}

/** The event kinds whose `collectReplacementCandidates` also runs the self-only lookup
 *  honouring `ReplacementEffect.appliesFromAnyZone` — the kinds whose event
 *  names ONE specific card that may be off the battlefield. `"graveyard-bound"`
 *  (issue #2106 — Blightsteel Colossus, anywhere) and `"discard"` (issue #3814
 *  — Dodecapod, in hand). The single authority both the lookup and the
 *  catalogue guard (`appliesFromAnyZone.catalogue.test.ts`) read. */
export const SELF_LOOKUP_EVENT_KINDS: ReadonlySet<ReplacementEventKind> =
    new Set(["graveyard-bound", "discard"]);

/** CR 616.1 — the class of an effect that can modify an event, in the rank
 *  `orderReplacementCandidates` resolves it at (see the header). */
export type ReplacementCandidateClass =
    | "source-prevention"
    | "replacement"
    | "draw-replacement"
    | "draw-look"
    | "one-shot-replacement"
    | "destroy-shield"
    | "target-prevention";

/** Lower applies first. The single ranking every class is compared by. A
 *  draw replacement is a CR 614 replacement; it is the only class a draw
 *  event's set holds. */
const CANDIDATE_CLASS_RANK: Record<ReplacementCandidateClass, number> = {
    "source-prevention": 0,
    replacement: 1,
    "draw-replacement": 1,
    "draw-look": 1,
    "one-shot-replacement": 2,
    "destroy-shield": 2,
    "target-prevention": 3,
};

/** CR 614.8 / 702.89a / 122.1c — the destruction replacements a permanent's
 *  own state or attachments generate, in their conservative order after
 *  Pyramids' one-shot shield (seat 0 of the same rank): a regeneration shield,
 *  then the continuous `auto-regenerate` (the shield is the conservative pick,
 *  the perpetual one is left for the next destruction), then each umbra armor
 *  Aura, then the shield counters' replacement (a counter is the last thing
 *  spent: it also prevents damage). */
export type DestroyShieldShape =
    | "regeneration-shield"
    | "auto-regenerate"
    | "umbra-armor"
    | "shield-counter";

const DESTROY_SHIELD_SEAT: Record<DestroyShieldShape, number> = {
    "regeneration-shield": 1,
    "auto-regenerate": 2,
    "umbra-armor": 3,
    "shield-counter": 4,
};

/** The event kinds of one player or one object whose replacements may do
 *  more than rewrite the event: their choice is decided by
 *  `isOutcomeChoiceOwed`. */
const SUBJECT_EVENT_KINDS = [
    "lifegain",
    "lifeloss",
    "damage-lifeloss",
    "discard",
    "lose-game",
    "tap",
    "destroy",
    "token-created",
    "counter-placed",
] as const satisfies readonly SubjectReplacementEvent["kind"][];

function isSubjectEvent(
    event: ReplacementEvent
): event is SubjectReplacementEvent {
    return (SUBJECT_EVENT_KINDS as readonly string[]).includes(event.kind);
}

/** The transient CR 614 stores, in the order their appliers consult them. */
export type OneShotReplacementStore =
    | "damageRedirections"
    | "destroyReplacementShields"
    | "graveyardBoundRedirectThisTurn";

/** The CR 615 shields keyed to an event's FINAL recipient, protection's
 *  damage leg (CR 702.16e) and the shield counters' prevention (CR 122.1c), in
 *  the order the damage funnel (the first two) and then every sink (the last
 *  five) consult them. Each candidate's `seat` is its store's index here.
 *  `protection` and `shield-counter` are no stored entry: each one's single
 *  candidate is collected for an event whose recipient it protects
 *  (`protectionPreventsDamage`, `shieldCounterPreventsDamage`). */
export const TARGET_PREVENTION_STORES = [
    "recipientPreventionShields",
    "recipientKeyedSourceShields",
    "preventionEffects",
    "protection",
    "shield-counter",
    "playerDamagePrevention",
    "targetPreventionShields",
] as const;

export type TargetPreventionStore = (typeof TARGET_PREVENTION_STORES)[number];

type CandidateOrderKey = {
    /** Every candidate's effect kind for the CR 615.12 / 614.9 damage locks;
     *  undefined off the damage family and for an unclassified replacement. */
    damageEffectKind: DamageEffectKind | undefined;
    /** Second sort key: a player's APNAP position for a CR 614 replacement,
     *  a store's position for a stored shield. */
    seat: number;
    /** Third sort key: the position within the seat. */
    slot: number;
};

/** CR 616.1 — one member of the candidate set an event's replacement walk
 *  orders: every effect that could modify the event, whichever store holds
 *  it, tagged by class and (damage) effect kind. */
export type ReplacementCandidate =
    | (CandidateOrderKey & {
          candidateClass: "source-prevention";
          shield: SourceDamagePreventionShield;
      })
    | (CandidateOrderKey & {
          candidateClass: "replacement";
          source: CardInstanceState;
          effect: ReplacementEffect;
      })
    /** CR 614 — a draw replacement (`CardDefinition.drawReplacement`, ADR
     *  0061). Its outcome is data the draw seam interprets, not a
     *  `replace()` closure. */
    | (CandidateOrderKey & {
          candidateClass: "draw-replacement";
          source: CardInstanceState;
          effect: DrawReplacementEffect;
      })
    /** CR 614.1a — an armed one-shot draw look (`drawLookReplacements`,
     *  "the next time you would draw a card this turn, instead look at the
     *  top X cards…"): a draw replacement held by the game, not a permanent.
     *  `slot` is its index in the store; `x` how many cards it looks at. */
    | (CandidateOrderKey & {
          candidateClass: "draw-look";
          x: number;
      })
    | (CandidateOrderKey & {
          candidateClass: "one-shot-replacement";
          store: OneShotReplacementStore;
      })
    /** A destruction replacement carried by the destroyed permanent itself
     *  (regeneration) or by an Aura on it (umbra armor). `holder` is that
     *  permanent, or the Aura. */
    | (CandidateOrderKey & {
          candidateClass: "destroy-shield";
          shape: DestroyShieldShape;
          holder: CardInstanceState;
      })
    | (CandidateOrderKey & {
          candidateClass: "target-prevention";
          store: TargetPreventionStore;
      });

/** The comparator: class rank, then seat, then slot. Total over the keys the
 *  collector assigns, so the order never depends on the input array's. */
export function compareReplacementCandidates(
    a: ReplacementCandidate,
    b: ReplacementCandidate
): number {
    return (
        CANDIDATE_CLASS_RANK[a.candidateClass] -
            CANDIDATE_CLASS_RANK[b.candidateClass] ||
        a.seat - b.seat ||
        a.slot - b.slot
    );
}

/** CR 616.1 — the order in which the engine applies `candidates`: its fixed
 *  stand-in for the affected player's choice (CR 616.1e). Returns a new
 *  array; the input is untouched. */
export function orderReplacementCandidates(
    candidates: readonly ReplacementCandidate[]
): ReplacementCandidate[] {
    return candidates.slice().sort(compareReplacementCandidates);
}

/** CR 616.1a–d, top rung first. */
export const PRECEDENCE_LADDER: readonly ReplacementPrecedenceRung[] = [
    "self-replacement",
    "enters-control",
    "enters-as-copy",
    "enters-back-face-up",
];

/** The index in `PRECEDENCE_LADDER` of the rung `c` occupies for `event`, or
 *  -1 (CR 616.1e).
 *  Only a CR 614 replacement declares one (`ReplacementEffect
 *  .precedenceRung`): a stored shield or a CR 615 prevention is never a
 *  self-replacement and never names an entry. Rungs b–d are about an object
 *  ENTERING the battlefield, so they force a pick only on an
 *  `"enters-battlefield"` event. */
function precedenceRungIndex(
    c: ReplacementCandidate,
    event: ReplacementEvent
): number {
    if (c.candidateClass !== "replacement") return -1;
    const rung = c.effect.precedenceRung;
    if (rung === undefined) return -1;
    if (rung !== "self-replacement" && event.kind !== "enters-battlefield")
        return -1;
    return PRECEDENCE_LADDER.indexOf(rung);
}

/** CR 616.1a–e — narrows `candidates` by the precedence ladder: the members
 *  of the highest rung any of them occupies (616.1a–d: one of THEM must be
 *  chosen), or `candidates` itself, the same array, when none does (616.1e:
 *  any may be chosen). Pure: it mutates nothing and keeps the input order.
 *  CR 616.1f repeats the question after each application, so a caller
 *  re-narrows over what is still applicable every round. */
export function narrowByPrecedenceLadder(
    candidates: readonly ReplacementCandidate[],
    event: ReplacementEvent
): readonly ReplacementCandidate[] {
    let top = -1;
    for (let i = 0; i < candidates.length; i++) {
        const rung = precedenceRungIndex(candidates[i], event);
        if (rung !== -1 && (top === -1 || rung < top)) top = rung;
    }
    if (top === -1) return candidates;
    return candidates.filter((c) => precedenceRungIndex(c, event) === top);
}

/** CR 616.1e — how a free-choice candidate behaves under EVERY order, for the
 *  two shapes whose behaviour the data proves; any other candidate has none.
 *  - `zeroes-whole-event`: a recipient-agnostic source-scoped shield (CR 615,
 *    or the CR 510.1c assignment restriction riding its list). It removes the
 *    whole event, is never spent (turn-scoped, cleared at cleanup), reports
 *    nothing, and keys only on the source and on combat-ness — which a
 *    redirect never changes — so it still applies to whatever event a
 *    redirect rewrites this one into.
 *  - `rewrites-recipient`: a CR 614.9 continuous redirection. It rewrites the
 *    recipient and nothing else — no rider, nothing spent; the contract is
 *    checked catalogue-wide by `damageReplacementKinds.test.ts`. A one-shot
 *    redirect (`damageRedirections`) is NOT this shape: applying it spends it. */
type OrderNeutralShape = "zeroes-whole-event" | "rewrites-recipient";

function orderNeutralShape(
    c: ReplacementCandidate
): OrderNeutralShape | undefined {
    if (c.candidateClass === "source-prevention") return "zeroes-whole-event";
    if (
        c.candidateClass === "replacement" &&
        c.effect.eventKind === "damage" &&
        c.damageEffectKind === "redirection"
    )
        return "rewrites-recipient";
    return undefined;
}

/** CR 616.1e — is the affected player's choice among `choices` owed, i.e. can
 *  the order they pick change the final event or any side effect? False means
 *  every order ends the same, so the engine applies its conservative order
 *  (`orderReplacementCandidates`) and nobody is asked.
 *
 *  `choices` is the free-choice set: the effects applicable to the event now,
 *  after the CR 616.1a–d ladder and the damage locks. `others` is the rest of
 *  the event kind's candidate set (`collectReplacementCandidates`): effects
 *  that do not apply now but could apply to a rewritten event at the next
 *  CR 616.1f round. Over-including `others` costs at most a prompt.
 *
 *  Total and fail-loud: a candidate of any shape but the two proven ones makes
 *  the choice owed, never silently auto-picked. Not owed only when:
 *  - there is at most one choice (nothing to choose); or
 *  - every choice is a `zeroes-whole-event` shield: whichever is chosen ends
 *    the event, and none is spent; or
 *  - the choices are such shields and CR 614.9 redirects, and no unproven
 *    effect sits in `others`: a redirect chosen first leaves the shield
 *    applicable (CR 614.5 — it has not applied yet), so every order ends with
 *    no event and no side effect, the redirect having nothing left to redirect
 *    once the shield is chosen first. The `others` condition covers an effect
 *    that applies only to the redirected recipient, whose controller could
 *    then choose it ahead of the shield (CR 616.1f).
 *  Two or more redirects with no shield are owed: where the damage lands
 *  depends on which redirects first. A set of draw replacements is decided
 *  by `isDrawReplacementChoiceOwed`. */
export function isReplacementChoiceOwed(
    choices: readonly ReplacementCandidate[],
    others: readonly ReplacementCandidate[]
): boolean {
    if (choices.length > 0 && choices.every(isDrawCandidate)) {
        return isDrawReplacementChoiceOwed(choices);
    }
    if (choices.length < 2) return false;
    let shields = 0;
    let redirects = 0;
    for (let i = 0; i < choices.length; i++) {
        const shape = orderNeutralShape(choices[i]);
        if (shape === undefined) return true;
        if (shape === "zeroes-whole-event") shields++;
        else redirects++;
    }
    if (shields === 0) return true;
    if (redirects === 0) return false;
    return others.some((c) => orderNeutralShape(c) === undefined);
}

type DrawCandidate = Extract<
    ReplacementCandidate,
    { candidateClass: "draw-replacement" | "draw-look" }
>;

type CardDrawCandidate = Extract<
    ReplacementCandidate,
    { candidateClass: "draw-replacement" }
>;

function isDrawCandidate(c: ReplacementCandidate): c is DrawCandidate {
    return (
        c.candidateClass === "draw-replacement" ||
        c.candidateClass === "draw-look"
    );
}

/** What a draw candidate does to the draw: a card's declared outcome, or the
 *  armed look's — terminal, it replaces the draw outright. */
type DrawCandidateOutcome =
    | DrawReplacementOutcome
    | { kind: "look-keep"; x: number };

function drawCandidateOutcome(c: DrawCandidate): DrawCandidateOutcome {
    return c.candidateClass === "draw-look"
        ? { kind: "look-keep", x: c.x }
        : c.effect.outcome;
}

/** CR 616.1e — do two TERMINAL draw replacements end the draw the same way?
 *  Proven only where the outcome's whole result is in the data: the same
 *  kind, and the same beneficiary, token, count, card type or life where the
 *  kind has one. The `reveal-others-may-pay-life` chooser is the drawing
 *  player's opponent whichever source it comes from (`planDrawStep`). */
function drawTerminalsEquivalent(a: DrawCandidate, b: DrawCandidate): boolean {
    if (a.candidateClass === "draw-look" || b.candidateClass === "draw-look")
        return false;
    const x = a.effect.outcome;
    const y = b.effect.outcome;
    switch (x.kind) {
        case "prevent":
            return y.kind === "prevent";
        case "win":
            return (
                y.kind === "win" &&
                a.source.controllerId === b.source.controllerId
            );
        case "reveal-type-to-graveyard":
            return (
                y.kind === "reveal-type-to-graveyard" &&
                x.cardType === y.cardType
            );
        case "reveal-others-may-pay-life":
            return y.kind === "reveal-others-may-pay-life" && x.life === y.life;
        case "redirect-to-token":
            return (
                y.kind === "redirect-to-token" &&
                x.token === y.token &&
                x.count === y.count &&
                a.source.controllerId === b.source.controllerId
            );
        case "modify-count":
        case "multiply-count":
            return false;
        case "dredge":
            // CR 702.52a — each dredger returns ITSELF to hand: two never end
            // the draw the same way.
            return false;
    }
}

/** CR 702.52a — "you MAY instead": an optional replacement, never applied
 *  unless the drawing player picks it. Every other draw outcome is
 *  mandatory. */
export function isOptionalDrawOutcome(
    outcome: DrawReplacementOutcome
): boolean {
    return outcome.kind === "dredge";
}

function isOptionalDrawCandidate(c: DrawCandidate): boolean {
    return (
        c.candidateClass === "draw-replacement" &&
        isOptionalDrawOutcome(c.effect.outcome)
    );
}

/** The option id of the CR 616.1e "apply none of them" answer: offered on a
 *  draw's round when every replacement still applicable is optional. */
export const DRAW_NORMALLY_OPTION_ID = "draw-normally";

/** CR 616.1e — can the drawing player's order among the draw replacements
 *  `choices` change how the draw ends? The draw seam
 *  (`resolveDrawReplacements`) applies one per CR 616.1f round: a count
 *  outcome resizes the draw and the process repeats; the first TERMINAL
 *  outcome applied replaces the draw outright and ends it. So:
 *  - with a terminal among the choices, owed when two terminals end it
 *    differently (`drawTerminalsEquivalent`), or when a count beside it
 *    resizes the draw: applied first, that count makes the draw individual
 *    draws (CR 121.2), each of which the terminal is asked about again;
 *    applied after it, there is no draw left to resize;
 *  - with counts alone, `+N` deltas commute with each other and factors
 *    with each other, but a delta beside a factor does not (`+1` then `x2`
 *    reads 4, `x2` then `+1` reads 3) — owed iff both kinds are present;
 *  - an optional replacement (dredge) is owed even alone. */
export function isDrawReplacementChoiceOwed(
    choices: readonly DrawCandidate[]
): boolean {
    // CR 702.52a — an optional replacement is always a choice, even alone:
    // declining it is a real option.
    if (choices.some(isOptionalDrawCandidate)) return true;
    if (choices.length < 2) return false;
    let firstTerminal: DrawCandidate | undefined;
    let adds = false;
    let multiplies = false;
    for (let i = 0; i < choices.length; i++) {
        const c = choices[i];
        const outcome = drawCandidateOutcome(c);
        if (outcome.kind === "modify-count") {
            adds ||= outcome.delta !== 0;
            continue;
        }
        if (outcome.kind === "multiply-count") {
            multiplies ||= outcome.factor !== 1;
            continue;
        }
        if (firstTerminal === undefined) firstTerminal = c;
        else if (!drawTerminalsEquivalent(firstTerminal, c)) return true;
    }
    if (firstTerminal !== undefined) return adds || multiplies;
    return adds && multiplies;
}

/** The seat of a self-only lookup entry (`appliesFromAnyZone`): the affected
 *  object's OWN replacement goes ahead of every battlefield source, for a
 *  discard and a graveyard-bound event alike — the conservative stand-in for
 *  the choice CR 616.1 gives that object's controller (or owner). */
const SELF_LOOKUP_SEAT = -1;

/** The candidates the apply loop does NOT apply (classes 3–4), one per
 *  stored entry, so the set is whole for whoever orders it. */
function collectStoredCandidates(
    state: GameState,
    kind: ReplacementEventKind,
    out: ReplacementCandidate[]
): void {
    const pushStore = (
        candidateClass: "one-shot-replacement" | "target-prevention",
        store: OneShotReplacementStore | TargetPreventionStore,
        seat: number,
        kinds: readonly (DamageEffectKind | undefined)[]
    ) => {
        for (let slot = 0; slot < kinds.length; slot++) {
            out.push({
                candidateClass,
                store,
                damageEffectKind: kinds[slot],
                seat,
                slot,
            } as ReplacementCandidate);
        }
    };
    if (kind === "damage") {
        pushStore(
            "one-shot-replacement",
            "damageRedirections",
            0,
            (state.damageRedirections ?? []).map(
                (sh) => SHIELD_DAMAGE_EFFECT_KIND[sh.kind]
            )
        );
        const prevention = (n: number) =>
            new Array<DamageEffectKind>(n).fill("prevention");
        const counts: Record<TargetPreventionStore, number> = {
            recipientPreventionShields: (state.recipientPreventionShields ?? [])
                .length,
            recipientKeyedSourceShields: (
                state.sourcePreventionShields ?? []
            ).filter((sh) => sh.recipientPlayerId !== undefined).length,
            preventionEffects: (state.preventionEffects ?? []).length,
            protection: 0,
            "shield-counter": 0,
            playerDamagePrevention: (state.playerDamagePrevention ?? []).length,
            targetPreventionShields: (state.targetPreventionShields ?? [])
                .length,
        };
        for (let seat = 0; seat < TARGET_PREVENTION_STORES.length; seat++) {
            const store = TARGET_PREVENTION_STORES[seat];
            pushStore(
                "target-prevention",
                store,
                seat,
                prevention(counts[store])
            );
        }
    } else if (kind === "destroy") {
        pushStore(
            "one-shot-replacement",
            "destroyReplacementShields",
            0,
            new Array((state.destroyReplacementShields ?? []).length).fill(
                undefined
            )
        );
    } else if (kind === "graveyard-bound") {
        pushStore(
            "one-shot-replacement",
            "graveyardBoundRedirectThisTurn",
            0,
            new Array((state.graveyardBoundRedirectThisTurn ?? []).length).fill(
                undefined
            )
        );
    }
}

/** CR 616.1 — every candidate that could modify an event of `kind`, unordered
 *  (`orderReplacementCandidates` orders them). */
export function collectReplacementCandidates(
    state: GameState,
    kind: ReplacementEventKind,
    /** The event currently being resolved, when known. Only consulted for
     *  the `"graveyard-bound"` self-referential lookup below — every other
     *  kind ignores it and keeps the pure battlefield scan. */
    event?: ReplacementEvent,
    /** The card instance the event names when it is no longer in any zone
     *  array (a stack item already popped by its caller). */
    departing?: CardInstanceState
): ReplacementCandidate[] {
    const out: ReplacementCandidate[] = [];
    if (kind === "damage") {
        // CR 615 — the recipient-AGNOSTIC source-scoped shields. A shield that
        // is a CR 510.1c assignment restriction (`assignsNone`) is not a
        // prevention effect, so no CR 615.12 lock suppresses it.
        const shields = state.sourcePreventionShields ?? [];
        for (let slot = 0; slot < shields.length; slot++) {
            const shield = shields[slot];
            if (shield.recipientPlayerId !== undefined) continue;
            out.push({
                candidateClass: "source-prevention",
                shield,
                damageEffectKind: shield.assignsNone ? "other" : "prevention",
                seat: 0,
                slot,
            });
        }
    }
    if (kind === "draw") {
        collectDrawCandidates(
            state,
            event?.kind === "draw" ? event.drawingPlayer : undefined,
            out
        );
    }
    collectContinuousCandidates(state, kind, out, event, departing);
    collectStoredCandidates(state, kind, out);
    // CR 702.16e — protection's damage leg, when it protects the event's
    // current recipient from its source.
    if (event?.kind === "damage" && protectionPreventsDamage(state, event))
        out.push({
            candidateClass: "target-prevention",
            store: "protection",
            damageEffectKind: "prevention",
            seat: TARGET_PREVENTION_STORES.indexOf("protection"),
            slot: 0,
        });
    // CR 122.1c — the shield counters' prevention, when the event's current
    // recipient carries one.
    if (event?.kind === "damage" && shieldCounterHolder(state, event))
        out.push({
            candidateClass: "target-prevention",
            store: "shield-counter",
            damageEffectKind: "prevention",
            seat: TARGET_PREVENTION_STORES.indexOf("shield-counter"),
            slot: 0,
        });
    if (event?.kind === "destroy") collectDestroyShields(state, event, out);
    return out;
}

/** CR 614.8 / 702.89a — the destroyed permanent's regeneration (a shield,
 *  the continuous `auto-regenerate`) and each umbra armor Aura on it, as
 *  candidates of its destroy event, whether or not they apply now. */
function collectDestroyShields(
    state: GameState,
    event: DestroyReplacementEvent,
    out: ReplacementCandidate[]
): void {
    const card = findPermanent(state, event.targetInstanceId);
    if (card === undefined) return;
    const push = (shape: DestroyShieldShape, holder: CardInstanceState) =>
        out.push({
            candidateClass: "destroy-shield",
            shape,
            holder,
            damageEffectKind: undefined,
            seat: DESTROY_SHIELD_SEAT[shape],
            slot: out.length,
        });
    if ((card.regenerationShields ?? 0) > 0) push("regeneration-shield", card);
    if (card.staticAbilities.includes("auto-regenerate"))
        push("auto-regenerate", card);
    const auras = umbraArmorAurasOf(state, card.id);
    for (let i = 0; i < auras.length; i++) push("umbra-armor", auras[i]);
    // CR 122.1c — "if this permanent would be destroyed as the result of an
    // effect": a state-based destruction is no candidate.
    if (hasShieldCounter(card) && event.stateBased !== true)
        push("shield-counter", card);
}

/** CR 701.19c — a regeneration does not apply to this destruction: the
 *  destroying effect says "can't be regenerated", the permanent can't be
 *  regenerated this turn, or a "would die → exile" stamp (Disintegrate)
 *  carries the same clause. */
function regenerationBlocked(
    card: CardInstanceState,
    event: DestroyReplacementEvent
): boolean {
    return (
        event.cantBeRegenerated === true ||
        card.exileOnDeath === true ||
        card.cantBeRegeneratedThisTurn === true
    );
}

/** Does the destroy-shield candidate `c` apply to `event` now? */
function destroyShieldApplies(
    state: GameState,
    c: Extract<ReplacementCandidate, { candidateClass: "destroy-shield" }>,
    event: ReplacementEvent
): boolean {
    if (event.kind !== "destroy") return false;
    const card = findPermanent(state, event.targetInstanceId);
    if (card === undefined) return false;
    switch (c.shape) {
        case "regeneration-shield":
            return (
                (card.regenerationShields ?? 0) > 0 &&
                !regenerationBlocked(card, event)
            );
        case "auto-regenerate":
            return (
                card.staticAbilities.includes("auto-regenerate") &&
                !regenerationBlocked(card, event)
            );
        case "umbra-armor":
            return (
                c.holder.attachedTo === card.id &&
                c.holder.staticAbilities.includes(UMBRA_ARMOR_KEYWORD) &&
                findPermanent(state, c.holder.id) !== undefined
            );
        case "shield-counter":
            return hasShieldCounter(card) && event.stateBased !== true;
    }
}

/** Applies the destroy-shield candidate `c` to `event`: the destruction is
 *  replaced (CR 614.8 regeneration, CR 702.89a umbra armor). */
function applyDestroyShield(
    state: GameState,
    c: Extract<ReplacementCandidate, { candidateClass: "destroy-shield" }>,
    event: DestroyReplacementEvent
): void {
    const card = findPermanent(state, event.targetInstanceId);
    if (card === undefined) return;
    if (c.shape === "umbra-armor") applyUmbraArmor(state, card, c.holder);
    else if (c.shape === "shield-counter") removeShieldCounter(state, card);
    else regeneratePermanent(state, card, c.shape === "regeneration-shield");
}

/** The Pyramids shield at `slot` of `state.destroyReplacementShields`, when
 *  it is keyed to the destroyed permanent and has a charge left. */
function destroyReplacementShieldApplies(
    state: GameState,
    slot: number,
    event: ReplacementEvent
): boolean {
    const shield = state.destroyReplacementShields?.[slot];
    return (
        event.kind === "destroy" &&
        shield !== undefined &&
        shield.targetInstanceId === event.targetInstanceId &&
        shield.remaining > 0
    );
}

/** Consumes the transient destroy-replacement shield at `slot` (Pyramids
 *  mode 2): removes one charge and heals the saved permanent's marked damage
 *  (oracle "remove all damage marked on it instead"), so the same lethal hit
 *  doesn't re-destroy it. */
function applyDestroyReplacementShield(
    state: GameState,
    slot: number,
    event: DestroyReplacementEvent
): void {
    const shields = state.destroyReplacementShields ?? [];
    const shield = shields[slot];
    const kept = shields
        .slice(0, slot)
        .concat(
            shield.remaining - 1 > 0
                ? [{ ...shield, remaining: shield.remaining - 1 }]
                : [],
            shields.slice(slot + 1)
        );
    state.destroyReplacementShields = kept.length > 0 ? kept : undefined;
    const saved = findPermanent(state, event.targetInstanceId);
    if (saved && saved.damageMarked !== undefined) {
        delete saved.damageMarked;
    }
}

/** CR 614 / 616.1 (ADR 0061) — the draw replacements on the battlefield
 *  (`CardDefinition.drawReplacement`; a source that lost its abilities
 *  replaces nothing, CR 613.1f), then the dredge cards in the drawing
 *  player's graveyard. The conservative order puts the drawing
 *  player's own permanents first (seat 0), then everyone else's (seat 1),
 *  each in player-then-battlefield order (the slot counts across the whole
 *  scan). With no drawing player named, every candidate takes seat 0. */
function collectDrawCandidates(
    state: GameState,
    drawingPlayer: string | undefined,
    out: ReplacementCandidate[]
): void {
    let slot = 0;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const cardList = playerList[i].battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            const effect = liveStaticDefinition(card)?.drawReplacement;
            if (!effect) continue;
            out.push({
                candidateClass: "draw-replacement",
                source: card,
                effect,
                damageEffectKind: undefined,
                seat:
                    drawingPlayer === undefined ||
                    card.controllerId === drawingPlayer
                        ? 0
                        : 1,
                slot: slot++,
            });
        }
    }
    // CR 702.52a / 113.6b — dredge functions from its card's owner's
    // graveyard, and only for that player's own draws: the drawing player's
    // graveyard is the only one scanned.
    const drawer =
        drawingPlayer === undefined
            ? undefined
            : playerList.find((p) => p.id === drawingPlayer);
    const graveyard = drawer?.graveyard ?? [];
    for (let j = 0; j < graveyard.length; j++) {
        const card = graveyard[j];
        const n = graveyardDredgeCount(card);
        if (n === undefined) continue;
        out.push({
            candidateClass: "draw-replacement",
            source: card,
            effect: dredgeReplacement(n),
            damageEffectKind: undefined,
            seat: 0,
            slot: slot++,
        });
    }
}

/** CR 702.52a — the N of a graveyard card's `dredge N`, read in the
 *  graveyard through the zone authority (CR 113.6b). */
function graveyardDredgeCount(card: CardInstanceState): number | undefined {
    const cardId = (card.card as { id?: string } | undefined)?.id;
    if (!cardId) return undefined;
    return dredgeCountOf(
        resolveZoneKeywords(tryGetDefinition(cardId), "graveyard")
    );
}

function collectContinuousCandidates(
    state: GameState,
    kind: ReplacementEventKind,
    out: ReplacementCandidate[],
    event?: ReplacementEvent,
    departing?: CardInstanceState
): void {
    const active = state.players.find((p) => p.id === state.activePlayerId);
    const opponents = state.players.filter(
        (p) => p.id !== state.activePlayerId
    );
    // CR 101.4 — APNAP: the active player's seat is 0.
    const ordered = active ? [active].concat(opponents) : state.players;

    const battlefieldSourceIds = new Set<string>();
    for (let seat = 0; seat < ordered.length; seat++) {
        const player = ordered[seat];
        const cardList = player.battlefield;
        let slot = 0;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            battlefieldSourceIds.add(card.id);
            // CR 613.1f — a source that lost its abilities replaces nothing.
            const effects =
                liveStaticDefinition(card)?.replacementEffects ?? [];
            for (let k = 0; k < effects.length; k++) {
                const r = effects[k];
                if (r.eventKind !== kind) continue;
                out.push({
                    candidateClass: "replacement",
                    source: card,
                    effect: r,
                    damageEffectKind: r.damageEffectKind,
                    seat,
                    slot: slot++,
                });
            }
        }
    }

    // CR 614.1a "would be put into a graveyard from anywhere ... instead"
    // self-effects (issue #2106): the effect is intrinsic to the object
    // itself, so per its own oracle text it keeps applying no matter which
    // zone the object currently occupies — battlefield presence is NOT
    // required (Blightsteel Colossus). Opt-in via `appliesFromAnyZone` so
    // every other permanent-bound `replacementEffects[]` entry (the
    // overwhelming majority, e.g. Dauthi Voidwalker) is completely
    // unaffected. Only `"graveyard-bound"` events carry a `cardInstanceId`
    // identifying a SPECIFIC card that may be off the battlefield mid
    // mill/discard/library-move/stack-resolution; this looks up exactly
    // that one instance (never a battlefield-wide scan), so a second copy
    // of the same card elsewhere is never touched. Skipped when the card is
    // ALREADY on a battlefield — the loop above already found it there,
    // and re-adding it here would be a harmless but pointless duplicate.
    //
    // The same self-only lookup serves `"discard"` (issue #3814): a discarded
    // card is by definition in its owner's HAND (CR 701.9a), so "If a spell or
    // ability an opponent controls causes you to discard this card … instead"
    // (Dodecapod) can only ever be found here, never by the battlefield scan.
    if (
        event &&
        (event.kind === "graveyard-bound" || event.kind === "discard") &&
        event.kind === kind &&
        SELF_LOOKUP_EVENT_KINDS.has(kind) &&
        !battlefieldSourceIds.has(event.cardInstanceId)
    ) {
        const self =
            findCardInstanceAnywhere(state, event.cardInstanceId) ?? departing;
        if (self) {
            const cardId = (self.card as { id?: string }).id;
            const def = cardId ? tryGetDefinition(cardId) : undefined;
            const effects = def?.replacementEffects ?? [];
            // CR 616.1 — the object's own clause (Dodecapod: onto the
            // battlefield; Blightsteel Colossus: into the library) ranks
            // ahead of a battlefield source in the conservative order; a
            // graveyard-bound event inside a decision session asks its
            // controller instead (see the header).
            const seat = SELF_LOOKUP_SEAT;
            let slot = 0;
            for (let k = 0; k < effects.length; k++) {
                const r = effects[k];
                if (r.eventKind !== kind || !r.appliesFromAnyZone) continue;
                out.push({
                    candidateClass: "replacement",
                    source: self,
                    effect: r,
                    damageEffectKind: r.damageEffectKind,
                    seat,
                    slot: slot++,
                });
            }
        }
    }
}

/** Exported for tests that need to call a `ReplacementEffect.appliesTo`
 *  predicate directly (issue #1853 review) — the SAME conversion the engine
 *  itself runs before every `appliesTo` call, so a hand-built `GameState`
 *  fixture and the real dispatch loop can never disagree on the view shape. */
export function buildStateView(state: GameState): ReplacementStateView {
    let combat: ReplacementStateView["combat"];
    if (state.combat) {
        const blockersByAttacker: Record<string, string[]> = {};
        const idList = state.combat.attackerIds;
        for (let i = 0; i < idList.length; i++) {
            const id = idList[i];
            blockersByAttacker[id] = [];
        }
        const entries2 = Object.entries(state.combat.blockerAssignments);
        for (let i = 0; i < entries2.length; i++) {
            const [blockerId, attackerIds] = entries2[i];
            const attackerIdList = attackerIds;
            for (let j = 0; j < attackerIdList.length; j++) {
                const attackerId = attackerIdList[j];
                if (blockersByAttacker[attackerId])
                    blockersByAttacker[attackerId].push(blockerId);
            }
        }
        combat = {
            attackerIds: state.combat.attackerIds,
            blockersByAttacker,
            bands: state.combat.bands?.map((b) => ({
                memberIds: b.memberIds,
            })),
        };
    }
    return {
        players: state.players.map((p) => ({
            id: p.id,
            life: p.life,
            handSize: p.hand.length,
            librarySize: p.library.length,
            // CR 702.179 — a "Max speed —" replacement reads its gate here.
            ...(p.speed !== undefined ? { speed: p.speed } : {}),
            battlefield: p.battlefield.map((c) => ({
                id: c.id,
                controllerId: c.controllerId,
                ownerId: c.ownerId,
                types: c.types,
                subtypes: c.subtypes,
                staticAbilities: c.staticAbilities,
                isToken: c.isToken === true,
                // CR 202.2 / 613.1e layer 5 (issue #1083) — the same effective
                // color reader static-effect predicates use, so a replacement
                // predicate can read a TARGET creature's color (Well-Laid
                // Plans), not just the damage source's (already on the event).
                colors: STATIC_EFFECT_CTX.getColors(c),
            })),
            preferences: state.playerPreferences?.[p.id],
        })),
        combat,
    };
}

export function buildPermanentView(card: CardInstanceState): PermanentView {
    return {
        id: card.id,
        controllerId: card.controllerId,
        ownerId: card.ownerId,
        types: card.types,
        subtypes: card.subtypes,
        isTapped: card.isTapped,
        power: card.power,
        toughness: card.toughness,
        attachedTo: card.attachedTo,
        faceDownBy: card.faceDownBy,
        chosenModeId: card.chosenModeId,
        counters: card.counters,
        // CR 717.2a — a replacement printed in a class level bar reads its own
        // level (`classLevelOf`); without it every Class reads as level 1.
        classLevel: card.classLevel,
        // CR 702.169b — likewise one printed in a Case's "Solved" section.
        solved: card.solved,
        card: card.card as Record<string, unknown>,
    };
}

/** CR 614 / 616.1 (ADR 0061) — every draw replacement applicable to `event`,
 *  in the conservative order (`orderReplacementCandidates` over the draw
 *  candidates, `collectDrawCandidates`): the order the engine applies them in
 *  when the drawing player is not asked. The draw seam itself walks the
 *  rounds in `resolveDrawReplacements`. */
export function getApplicableDrawReplacements(
    state: GameState,
    event: DrawReplacementEvent,
    /** A hypothetical view to evaluate the predicates against (default: the
     *  live one). Only `drawFromEmptyLibraryWins` passes one. */
    view?: ReplacementStateView
): { source: CardInstanceState; effect: DrawReplacementEffect }[] {
    return applicableDrawCandidates(state, event, view).map((c) => ({
        source: c.source,
        effect: c.effect,
    }));
}

/** The draw candidates applicable to `event`, ordered. Applicability is
 *  read once per draw: no outcome rewrites what the predicates read (a count
 *  outcome resizes the draw, a terminal one ends it). Reads the draw
 *  collector alone: a draw is replaced only through `drawReplacement`, and
 *  every draw pays this scan. */
function applicableDrawCandidates(
    state: GameState,
    event: DrawReplacementEvent,
    /** Built only when a candidate exists (default: the live view). */
    view: ReplacementStateView | undefined
): CardDrawCandidate[] {
    const collected: ReplacementCandidate[] = [];
    collectDrawCandidates(state, event.drawingPlayer, collected);
    if (collected.length === 0) return [];
    const candidates = orderReplacementCandidates(collected);
    view ??= buildStateView(state);
    const out: CardDrawCandidate[] = [];
    for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        if (c.candidateClass !== "draw-replacement") continue;
        if (!c.effect.applies(event, buildPermanentView(c.source), view))
            continue;
        out.push(c);
    }
    return out;
}

/** How the draw replacements settled one draw (`resolveDrawReplacements`):
 *  the resized count, and the TERMINAL replacement that replaced the draw
 *  outright, if one did (its outcome then decides alone). A count other than
 *  1 with no terminal is that many individual draws (CR 121.2), each one an
 *  event of its own the seam settles again, `applied` naming the count
 *  replacements that already modified it (CR 614.5). */
export type DrawReplacementResolution = {
    count: number;
    terminal?: { source: CardInstanceState; effect: DrawReplacementEffect };
    /** The armed draw look that replaced the draw outright: its index in
     *  `drawLookReplacements` and how many cards it looks at. */
    drawLook?: { slot: number; x: number };
    applied?: readonly string[];
};

/** CR 614.1a — the armed draw look ("the next time you would draw a card
 *  this turn, instead look at the top X cards…") applicable to `event`: the
 *  drawing player's first armed entry (FIFO, one per draw). Any draw this
 *  turn is the next one — the draw step's, a resolution's, an individual
 *  draw of a resized draw (CR 121.2: the look is terminal, so a count
 *  replacement that applied first never spent it, CR 614.5) — but only a
 *  caller that can suspend on its keep prompt offers it (`offerDrawLook`):
 *  the synchronous `drawCards` primitive cannot, and leaves it armed.
 *  Seated ahead of every card replacement, so the conservative order applies
 *  it first. */
function armedDrawLookCandidate(
    state: GameState,
    event: DrawReplacementEvent,
    offerDrawLook: boolean
): DrawCandidate | undefined {
    if (!offerDrawLook) return undefined;
    const armed = state.drawLookReplacements ?? [];
    const slot = armed.findIndex((r) => r.playerId === event.drawingPlayer);
    if (slot === -1) return undefined;
    return {
        candidateClass: "draw-look",
        x: armed[slot].x,
        damageEffectKind: undefined,
        seat: -1,
        slot,
    };
}

/** CR 616.1 — applies the draw replacements applicable to `event`, one per
 *  CR 616.1f round, each at most once (CR 614.5). Each round narrows the
 *  remaining set by the CR 616.1a–d ladder; when `isReplacementChoiceOwed`
 *  says the order can change how the draw ends, the drawing player (the
 *  affected player) picks inside a decision session (ADR 0190,
 *  `gre/replacementOrder.ts`) — a probe records the open round instead —
 *  and otherwise the conservative order picks. A `modify-count` adds its
 *  delta, a `multiply-count` multiplies (two compound, CR 614.5's own
 *  example), and the first terminal outcome applied ends the draw. A terminal
 *  picked once the count is no longer 1 does not apply to the resized event:
 *  that event is `count` individual draws (CR 121.2), each an event
 *  contained within it (CR 616.1g), and the caller sends each back through
 *  the seam, where the terminal is re-evaluated (CR 616.1f). `applied` names the count replacements that already modified
 *  the event this draw came from: they get no second opportunity
 *  (CR 614.5). */
export function resolveDrawReplacements(
    state: GameState,
    event: DrawReplacementEvent,
    applied: readonly string[] = [],
    /** The caller can suspend on the armed draw look's keep prompt
     *  (`armedDrawLookCandidate`). */
    offerDrawLook = false
): DrawReplacementResolution {
    let remaining: DrawCandidate[] = applicableDrawCandidates(
        state,
        event,
        undefined
    );
    if (applied.length > 0)
        remaining = remaining.filter(
            (c) => !applied.includes(replacementCandidateId(c))
        );
    const look = armedDrawLookCandidate(state, event, offerDrawLook);
    if (look !== undefined) remaining = [look, ...remaining];
    if (remaining.length === 0) return { count: 1 };
    const appliedHere = applied.slice();
    const session = replacementChoiceSession(state);
    let eventKey: string | undefined;
    let round = 0;
    // A probe asks only the FIRST open round of an event: the rounds after it
    // depend on the answer (CR 616.1f).
    let asked = false;
    let count = 1;
    while (remaining.length > 0) {
        const forced = narrowByPrecedenceLadder(
            remaining,
            event
        ) as readonly DrawCandidate[];
        // The conservative stand-in never volunteers an optional replacement
        // (CR 702.52a "you may"): only its chooser applies one.
        let pick: DrawCandidate | undefined = forced.find(
            (c) => !isOptionalDrawCandidate(c)
        );
        if (
            session !== undefined &&
            isReplacementChoiceOwed(
                forced,
                remaining.filter((c) => !forced.includes(c))
            )
        ) {
            eventKey ??= nextDrawEventKey(session, event);
            // CR 616.1e — with only optional replacements left, applying
            // none of them is a choice too.
            const declinable = remaining.every(isOptionalDrawCandidate);
            const chosenId = readReplacementOrderPick(state, eventKey, round);
            const chosen = forced.find(
                (c) => replacementCandidateId(c) === chosenId
            );
            if (chosen !== undefined) pick = chosen;
            else if (declinable && chosenId === DRAW_NORMALLY_OPTION_ID)
                pick = undefined;
            else if (session.probe && !asked) {
                asked = true;
                recordReplacementOrderRequest(
                    session,
                    buildDrawReplacementOrderRequest(
                        state,
                        event,
                        forced,
                        declinable,
                        eventKey,
                        round
                    )
                );
            }
            round++;
        }
        if (pick === undefined) {
            // Declined: no optional replacement applies to this draw.
            remaining = remaining.filter((c) => !isOptionalDrawCandidate(c));
            continue;
        }
        const outcome = drawCandidateOutcome(pick);
        const resizes =
            outcome.kind === "modify-count" ||
            outcome.kind === "multiply-count";
        // CR 121.2 — a resized draw is individual draws; a terminal replaces
        // each of them, never the resized event whole.
        if (!resizes && count !== 1) return { count, applied: appliedHere };
        // CR 614.5 — each effect gets one opportunity per event.
        remaining = remaining.filter((c) => c !== pick);
        if (outcome.kind === "modify-count") count += outcome.delta;
        else if (outcome.kind === "multiply-count") count *= outcome.factor;
        else if (pick.candidateClass === "draw-look")
            return { count, drawLook: { slot: pick.slot, x: pick.x } };
        else
            return {
                count,
                terminal: { source: pick.source, effect: pick.effect },
            };
        appliedHere.push(replacementCandidateId(pick));
    }
    return count === 1 ? { count } : { count, applied: appliedHere };
}

/** The open round of a draw event as a `replacement-order` request: the
 *  drawing player chooses (CR 616.1), each option naming its card and
 *  clause. */
function buildDrawReplacementOrderRequest(
    state: GameState,
    event: DrawReplacementEvent,
    choices: readonly DrawCandidate[],
    declinable: boolean,
    eventKey: string,
    round: number
): ReplacementOrderRequest {
    const options: ReplacementOrderRequest["options"] = choices.map((c) => {
        const option = {
            id: replacementCandidateId(c),
            label: drawCandidateLabel(state, c),
        };
        // CR 702.52a — a dredge card acts from the graveyard, a public zone:
        // the chooser's client shows it with its N.
        if (
            c.candidateClass === "draw-replacement" &&
            c.effect.outcome.kind === "dredge"
        )
            return {
                ...option,
                sourceInstanceId: c.source.id,
                sourceZone: "graveyard" as const,
                dredge: c.effect.outcome.mill,
            };
        return option;
    });
    if (declinable)
        options.push({
            id: DRAW_NORMALLY_OPTION_ID,
            label: "Draw normally",
            declinesReplacement: true,
        });
    return {
        eventKey,
        round,
        chooserId: event.drawingPlayer,
        options,
        prompt: declinable
            ? "You would draw a card. Choose an effect to apply instead, or draw normally."
            : "You would draw a card. Choose which effect applies first.",
    };
}

/** A draw candidate's option label: its card and clause, or the armed
 *  look's own instruction (it has no permanent to name). */
function drawCandidateLabel(state: GameState, c: DrawCandidate): string {
    if (c.candidateClass === "draw-look")
        return `Next draw this turn: look at the top ${c.x} card${c.x === 1 ? "" : "s"} of your library, put all but one of them on the bottom in a random order, then draw a card.`;
    // A dredge card sits in a graveyard, a public zone (CR 702.52a).
    const name =
        c.source.zone === "graveyard"
            ? cardNameOf(c.source)
            : publicCardName(state, c.source.id);
    return `${name}: ${c.effect.oracleText}`;
}

/** CR 614.1a / 104.3c — would `playerId`'s next draw, attempted from an EMPTY
 *  library, be replaced by a win for `playerId` (Jace, Wielder of Mysteries)?
 *  Asked hypothetically — the predicates see a view where that player's
 *  library is empty, whatever it holds now — and answered by the draw seam's
 *  conservative order: the first TERMINAL outcome in it decides (a count
 *  outcome resizes, never replaces). A drawing player who would be asked
 *  (`resolveDrawReplacements`) is priced as if they took that order.
 *  For readers that must not price an empty library as a CR 704.5b loss when it
 *  is the opposite: the Bot's decking terms (`gre/ai/decking.ts`,
 *  `evaluate.ts`). Pure — no state is touched. */
export function drawFromEmptyLibraryWins(
    state: GameState,
    playerId: string
): boolean {
    const live = buildStateView(state);
    const view: ReplacementStateView = {
        ...live,
        players: live.players.map((p) =>
            p.id === playerId ? { ...p, librarySize: 0 } : p
        ),
    };
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return false;
    const event: DrawReplacementEvent = {
        kind: "draw",
        drawingPlayer: playerId,
        drawIndexThisTurn: (player.drawnThisTurn ?? []).length,
        isTurnBasedDrawStepDraw: false,
        requestedCount: 1,
    };
    const terminal = getApplicableDrawReplacements(state, event, view).find(
        (m) => !isDrawCountOutcome(m.effect.outcome)
    );
    return (
        terminal?.effect.outcome.kind === "win" &&
        terminal.source.controllerId === playerId
    );
}

/** CR 121.3 / 121.2b — can `playerId` draw `count` cards now, as far as "can't
 *  draw" effects go? The one answer behind an optional draw's offer: every one
 *  of the individual draws (CR 121.2) must be allowed. Only a `prevent` outcome
 *  counts — a replacement (dredge, Hullbreacher) or an empty library does not
 *  stop the choice. Pure: nothing is drawn. */
export function canDrawCards(
    state: GameState,
    playerId: string,
    count: number
): boolean {
    const collected: ReplacementCandidate[] = [];
    collectDrawCandidates(state, playerId, collected);
    const limits = collected.filter(
        (c): c is CardDrawCandidate =>
            c.candidateClass === "draw-replacement" &&
            c.effect.outcome.kind === "prevent"
    );
    if (limits.length === 0) return true;
    const view = buildStateView(state);
    const drawn = getPlayer(state, playerId).drawnThisTurn?.length ?? 0;
    for (let i = 0; i < count; i++) {
        const event: DrawReplacementEvent = {
            kind: "draw",
            drawingPlayer: playerId,
            drawIndexThisTurn: drawn + i,
            isTurnBasedDrawStepDraw: false,
            requestedCount: count,
        };
        if (
            limits.some((c) =>
                c.effect.applies(event, buildPermanentView(c.source), view)
            )
        )
            return false;
    }
    return true;
}

/** CR 616.1f — a count outcome resizes the draw rather than replacing it, so
 *  every applicable one applies; any other outcome is terminal. */
export function isDrawCountOutcome(outcome: DrawReplacementOutcome): boolean {
    return outcome.kind === "modify-count" || outcome.kind === "multiply-count";
}

/** The FIRST draw replacement applicable to `event` in the conservative
 *  order, or undefined. Kept for callers that only ask WHETHER the draw is
 *  replaced at all; the seam itself walks the rounds
 *  (`resolveDrawReplacements`). */
export function getFirstApplicableDrawReplacement(
    state: GameState,
    event: DrawReplacementEvent
): { source: CardInstanceState; effect: DrawReplacementEffect } | undefined {
    return getApplicableDrawReplacements(state, event)[0];
}

/** The context the dispatch loop hands a replacement's `replace`. Exported
 *  for the Bot's replacement pricing (`ai/replacementPricing.ts`), which asks
 *  a count rewrite about a hypothetical event the way the loop would. */
export function buildApplyCtx(
    state: GameState,
    source: CardInstanceState
): ReplacementApplyContext {
    return {
        apNapOrder: () => {
            const active = state.activePlayerId;
            const others = state.players
                .filter((p) => p.id !== active)
                .map((p) => p.id);
            return [active].concat(others);
        },
        drawCards: (playerId, amount) => {
            const player = getPlayer(state, playerId);
            for (let i = 0; i < amount; i++) {
                // CR 121.2b — a draw past the turn's cap can't happen.
                if (drawsLeftThisTurn(state, playerId) === 0) return;
                if (player.library.length === 0) {
                    player.hasDrawnFromEmpty = true;
                    return;
                }
                const drawn = moveCard(
                    player,
                    player.library[0].id,
                    "library",
                    "hand"
                );
                // Track the last card drawn this turn (CR — Jandor's Ring).
                player.lastDrawnCardId = drawn.id;
                // Full per-turn draw tally (CR 121.1) — Sylvan Library.
                player.drawnThisTurn = (player.drawnThisTurn ?? []).concat([
                    drawn.id,
                ]);
                // CR 121.1 — the end-of-game draw count (`gre/gameRecord.ts`).
                addGameCount(player, "cardsDrawn", 1);
            }
        },
        moveHandCardToLibraryTop: (playerId, cardInstanceId) =>
            putHandCardOnTopOfLibrary(
                state,
                getPlayer(state, playerId),
                cardInstanceId
            ),
        putHandCardOntoBattlefield: (playerId, cardInstanceId, counters) =>
            putHandCardOntoBattlefield(
                state,
                playerId,
                cardInstanceId,
                counters
            ),
        revealHandCard: () => {
            // CR 701.20 reveal: publicly note the card's identity. Currently a
            // no-op for state — the replacement caller already inspects the
            // card via state, and the UI surfaces hand contents through the
            // game projection. A future event-log entry would land here.
        },
        adjustLifeRaw: (playerId, delta) => {
            getPlayer(state, playerId).life += delta;
        },
        removeCounter: (type, count) => {
            if (!source.counters) return 0;
            const current = source.counters[type] ?? 0;
            const removed = Math.min(current, count);
            if (removed <= 0) return 0;
            source.counters[type] = current - removed;
            if (source.counters[type] === 0) delete source.counters[type];
            return removed;
        },
        addCounters: (permanentId, type, count) => {
            const card = findPermanent(state, permanentId);
            if (!card) return 0;
            // CR 122.6 — the replacement's controller puts them on.
            return addCounterToCard(
                state,
                card,
                type,
                count,
                source.controllerId
            );
        },
        heal: (permanentId) => {
            const card = findPermanent(state, permanentId);
            return card ? healPermanent(card) : 0;
        },
        turnSelfFaceUp: () => {
            turnFaceUpOnBattlefield(state, source);
            return {
                power: source.power ?? 0,
                toughness: source.toughness ?? 0,
            };
        },
        state: buildStateView(state),
        self: buildPermanentView(source),
    };
}

/** CR 615.12 / 614.9 (issue #2231) — the two independent damage locks, threaded
 *  from `runDamageReplacement` into both CR 614 loops. Empty (both false) for
 *  every non-damage event kind and for ordinary damage. */
export type DamageLocks = {
    /** CR 615.12 — "this damage can't be prevented". */
    unpreventable: boolean;
    /** CR 614.9 — "…or dealt instead to another permanent or player". */
    unredirectable: boolean;
};

const NO_DAMAGE_LOCKS: DamageLocks = {
    unpreventable: false,
    unredirectable: false,
};

/** True when `locks` suppresses a damage replacement of the given class.
 *
 *  An UNCLASSIFIED damage replacement (`damageEffectKind` absent) is suppressed
 *  by either lock — fail CLOSED. The catalogue guard
 *  (`damageReplacementKinds.test.ts`) makes that unreachable for a shipped
 *  card, so the branch only covers a hand-built fixture; suppressing is the
 *  conservative side, because a leaked lock is a silent CR violation while an
 *  over-suppressed unclassified effect is a loud one in that effect's own
 *  test. */
function damageLockSuppresses(
    locks: DamageLocks,
    effectKind: DamageEffectKind | undefined
): boolean {
    if (!locks.unpreventable && !locks.unredirectable) return false;
    if (effectKind === "other") return false;
    if (effectKind === "prevention") return locks.unpreventable;
    if (effectKind === "redirection") return locks.unredirectable;
    return true;
}

/** CR 616.1e — could a damage event owe its affected player a choice now?
 *  True when at least two effects that can join the free choice are up: a
 *  source-scoped shield, a CR 614 damage replacement, a transient damage
 *  entry (`damageRedirections`), a recipient-keyed CR 615 shield, or
 *  protection or a shield counter on some permanent, or protection on a
 *  player (counted once: one event has one recipient). A cheap over-approximation; the decision probes
 *  (`gre/replacementOrder.ts`) run only when it holds, so the common board
 *  pays one candidate scan per unit of work and no clone. */
export function damageReplacementChoicePossible(state: GameState): boolean {
    const candidates = collectReplacementCandidates(state, "damage");
    let joinable = 0;
    for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        // An optional effect is asked even alone (`declinableRound`).
        if (c.candidateClass === "replacement" && c.effect.optional)
            return true;
        if (
            c.candidateClass === "source-prevention" ||
            c.candidateClass === "replacement" ||
            isDownstreamDamageCandidate(c)
        )
            joinable++;
        if (joinable >= 2) return true;
    }
    if (
        joinable === 1 &&
        (protectionMayPreventDamage(state) || shieldCounterOnBoard(state))
    )
        return true;
    return false;
}

/** CR 616.1e — could a graveyard-bound or entry event owe its affected
 *  object's controller a choice now? True when at least two effects of one
 *  of those kinds are up: CR 614 replacements on the battlefield, the
 *  turn-scoped graveyard redirect grants, and — once one of those is up —
 *  the graveyard-bound clauses objects carry for themselves in any zone
 *  (`appliesFromAnyZone`, Blightsteel Colossus). A cheap over-approximation,
 *  like `damageReplacementChoicePossible`; no card carries two clauses of its
 *  own, so the any-zone scan runs only beside a battlefield or granted
 *  effect. */
export function rewriteReplacementChoicePossible(state: GameState): boolean {
    let graveyard = (state.graveyardBoundRedirectThisTurn ?? []).length;
    let entry = 0;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const cardList = playerList[i].battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const effects = liveStaticDefinition(
                cardList[j]
            )?.replacementEffects;
            if (effects === undefined) continue;
            for (let k = 0; k < effects.length; k++) {
                const kind = effects[k].eventKind;
                if (kind === "graveyard-bound") graveyard++;
                else if (kind === "enters-battlefield") entry++;
                else continue;
                // An optional effect is asked even alone (`declinableRound`).
                if (effects[k].optional) return true;
            }
        }
    }
    if (graveyard >= 2 || entry >= 2) return true;
    if (graveyard === 0) return false;
    for (let i = 0; i < playerList.length; i++) {
        const p = playerList[i];
        const zones = [p.hand, p.library, p.graveyard, p.exile];
        for (let z = 0; z < zones.length; z++) {
            if (zones[z].some(carriesOwnGraveyardClause)) return true;
        }
    }
    return state.stack.some((item) =>
        carriesOwnGraveyardClause(item as CardInstanceState)
    );
}

/** CR 616.1e — could a life-change, discard, game-loss, tap, destroy,
 *  token-creation or counter-placement event owe its affected player a choice
 *  now? True when two effects of one of those kinds could meet on one event:
 *  two CR 614 replacements of the kind on the battlefield; a discard replacement beside a card in hand that
 *  carries its own (Dodecapod); or, for one permanent, two among the
 *  battlefield's destroy replacements, the Pyramids shields keyed to it, its
 *  regeneration, the umbra armor Auras on it and its shield counters. One optional effect of
 *  those kinds is enough (`declinableRound`). A cheap over-approximation,
 *  like `damageReplacementChoicePossible`. */
export function subjectReplacementChoicePossible(state: GameState): boolean {
    const counts = new Map<ReplacementEventKind, number>();
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const cardList = playerList[i].battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const effects = liveStaticDefinition(
                cardList[j]
            )?.replacementEffects;
            if (effects === undefined) continue;
            for (let k = 0; k < effects.length; k++) {
                const kind = effects[k].eventKind;
                if (!SUBJECT_KIND_SET.has(kind)) continue;
                // An optional effect is asked even alone (`declinableRound`).
                if (effects[k].optional) return true;
                const n = (counts.get(kind) ?? 0) + 1;
                if (n >= 2) return true;
                counts.set(kind, n);
            }
        }
    }
    if (
        (counts.get("discard") ?? 0) > 0 &&
        playerList.some((p) => p.hand.some(carriesOwnDiscardClause))
    )
        return true;
    const continuousDestroy = counts.get("destroy") ?? 0;
    const shields = state.destroyReplacementShields ?? [];
    const umbraHosts = new Map<string, number>();
    for (let i = 0; i < playerList.length; i++) {
        const cardList = playerList[i].battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const host = cardList[j].attachedTo;
            if (
                host !== undefined &&
                cardList[j].staticAbilities.includes(UMBRA_ARMOR_KEYWORD)
            )
                umbraHosts.set(host, (umbraHosts.get(host) ?? 0) + 1);
        }
    }
    for (let i = 0; i < playerList.length; i++) {
        const cardList = playerList[i].battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            let n = continuousDestroy + (umbraHosts.get(card.id) ?? 0);
            if ((card.regenerationShields ?? 0) > 0) n++;
            if (card.staticAbilities.includes("auto-regenerate")) n++;
            if (hasShieldCounter(card)) n++;
            for (let k = 0; k < shields.length; k++) {
                if (shields[k].targetInstanceId === card.id) n++;
            }
            if (n >= 2) return true;
        }
    }
    return false;
}

const SUBJECT_KIND_SET: ReadonlySet<ReplacementEventKind> = new Set(
    SUBJECT_EVENT_KINDS
);

/** Does `card`'s definition replace its own discard (`appliesFromAnyZone`,
 *  Dodecapod)? */
function carriesOwnDiscardClause(card: CardInstanceState): boolean {
    const cardId = (card.card as { id?: string } | undefined)?.id;
    const effects = cardId
        ? tryGetDefinition(cardId)?.replacementEffects
        : undefined;
    return (
        effects?.some(
            (r) => r.eventKind === "discard" && r.appliesFromAnyZone
        ) ?? false
    );
}

/** Does `card`'s definition replace its own trip to a graveyard from any
 *  zone (`appliesFromAnyZone`)? */
function carriesOwnGraveyardClause(card: CardInstanceState): boolean {
    const cardId = (card.card as { id?: string } | undefined)?.id;
    const effects = cardId
        ? tryGetDefinition(cardId)?.replacementEffects
        : undefined;
    return (
        effects?.some(
            (r) => r.eventKind === "graveyard-bound" && r.appliesFromAnyZone
        ) ?? false
    );
}

/** CR 616.1e — could a draw owe the drawing player a choice now? True when
 *  at least two permanents carry a draw replacement — or one does beside an
 *  armed draw look, which any draw this turn can meet
 *  (`armedDrawLookCandidate`) — or a graveyard holds a dredge card (CR
 *  702.52a, optional, so asked alone). A cheap over-approximation, like
 *  `damageReplacementChoicePossible`. */
export function drawReplacementChoicePossible(state: GameState): boolean {
    let carriers = (state.drawLookReplacements?.length ?? 0) > 0 ? 1 : 0;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const cardList = playerList[i].battlefield;
        for (let j = 0; j < cardList.length; j++) {
            if (
                liveStaticDefinition(cardList[j])?.drawReplacement === undefined
            )
                continue;
            if (++carriers >= 2) return true;
        }
        // CR 702.52a — a lone dredger owes its choice: declining is one.
        const graveyard = playerList[i].graveyard;
        for (let j = 0; j < graveyard.length; j++) {
            if (graveyardDredgeCount(graveyard[j]) !== undefined) return true;
        }
    }
    return false;
}

/** CR 616.1 — the id of a candidate: its CR 614.5 bookkeeping key within an
 *  event and the option id of a replacement-order choice. Stable across a
 *  re-derivation of the same candidate set (a resumed unit of work re-collects
 *  from the same state). */
export function replacementCandidateId(c: ReplacementCandidate): string {
    switch (c.candidateClass) {
        case "source-prevention":
            return `source-prevention|${c.slot}`;
        case "replacement":
        case "draw-replacement":
            return `${c.source.id}|${c.effect.id}`;
        case "draw-look":
            return `drawLookReplacements|${c.slot}`;
        case "one-shot-replacement":
        case "target-prevention":
            return `${c.store}|${c.slot}`;
        case "destroy-shield":
            return `${c.shape}|${c.holder.id}`;
    }
}

/** The candidate classes the apply loop itself can apply. A draw
 *  replacement is applied by the draw seam (`resolveDrawReplacements`). */
type LoopCandidate = Exclude<
    ReplacementCandidate,
    { candidateClass: "draw-replacement" | "draw-look" }
>;

/** CR 616.1e (issue #11835) — a DOWNSTREAM damage candidate: a transient
 *  damage entry (`damageRedirections`: Reverse Damage, Jade Monolith /
 *  Mirrorwood Treefolk, Personal Incarnation, Eye for an Eye, Captain's
 *  Maneuver) or a recipient-keyed CR 615 shield / protection
 *  (`target-prevention`). Each has its own applier after the loop
 *  (`applyTransientDamageRedirections`, the funnel tail, the sinks), which is
 *  the conservative order; inside a decision session it also joins the free
 *  choice, and the loop applies it when the affected player picks it
 *  (`applyDamageRedirectionAt`, `applyTargetCandidate`). */
function isDownstreamDamageCandidate(c: ReplacementCandidate): boolean {
    return (
        c.candidateClass === "target-prevention" ||
        (c.candidateClass === "one-shot-replacement" &&
            c.store === "damageRedirections")
    );
}

/** What the loop needs to apply a downstream damage candidate the affected
 *  player picked, threaded from `runDamageReplacement`: the simultaneous
 *  batch a "next time" redirect is spent in (CR 510.2), where a split
 *  remainder goes (CR 614.9), where a CR 615.5 rider waits in combat, and the
 *  stored entries the event already used (CR 614.5), which the downstream
 *  appliers skip. A stored entry is tracked by identity, not by its
 *  `store|slot` id: an entry used up shifts every later slot. */
export type DamageLoopContext = {
    batch?: SimultaneousDamageBatch;
    residualOut?: TransientRedirectionResidual;
    deferRiders?: PendingPreventionRider[];
    spent: Set<object>;
};

/** The stored entry a downstream damage candidate names, for the CR 614.5
 *  identity check; undefined for protection and for any other candidate. */
function downstreamEntryOf(
    state: GameState,
    c: ReplacementCandidate
): object | undefined {
    if (
        c.candidateClass === "one-shot-replacement" &&
        c.store === "damageRedirections"
    )
        return state.damageRedirections?.[c.slot];
    return undefined;
}

/** CR 616.1e — a turn-scoped graveyard-bound redirect grant (`state
 *  .graveyardBoundRedirectThisTurn`, Yawgmoth's Will) as a candidate: it
 *  joins the graveyard-bound choice and the loop applies it like any CR 614
 *  replacement. It is not spent (cleared at cleanup, CR 514.2). */
function graveyardRedirectGrantOf(
    state: GameState,
    c: ReplacementCandidate
): GraveyardBoundRedirectGrant | undefined {
    if (
        c.candidateClass !== "one-shot-replacement" ||
        c.store !== "graveyardBoundRedirectThisTurn"
    )
        return undefined;
    return state.graveyardBoundRedirectThisTurn?.[c.slot];
}

/** CR 400.3 — the grant redirects a card bound for its player's OWN
 *  graveyard; a card always goes to its owner's. */
function graveyardRedirectGrantApplies(
    grant: GraveyardBoundRedirectGrant,
    event: ReplacementEvent
): boolean {
    return (
        event.kind === "graveyard-bound" &&
        event.destination === "graveyard" &&
        event.ownerId === grant.ownerId
    );
}

/** The event a graveyard redirect grant rewrites `event` into: exiled
 *  instead, with the grant's counters. */
function applyGraveyardRedirectGrant(
    grant: GraveyardBoundRedirectGrant,
    event: GraveyardBoundReplacementEvent
): GraveyardBoundReplacementEvent {
    return {
        ...event,
        destination: "exile",
        tagCounters: grant.tagCounters,
    };
}

/** Whether the loop can apply the one-shot candidate `c` of an event of
 *  `kind`: a graveyard redirect grant and a Pyramids destroy shield always
 *  (neither has a downstream applier), a transient damage entry only when it
 *  is offered in a decision session (it keeps its own downstream applier
 *  otherwise). */
function loopAppliesOneShot(
    kind: ReplacementEventKind,
    c: ReplacementCandidate,
    sessionOpen: boolean
): boolean {
    if (c.candidateClass !== "one-shot-replacement") return false;
    if (c.store === "graveyardBoundRedirectThisTurn")
        return kind === "graveyard-bound";
    if (c.store === "destroyReplacementShields") return kind === "destroy";
    return c.store === "damageRedirections" && sessionOpen;
}

/** Every candidate of `candidates` (ordered) that applies to `event` now, in
 *  order — or, with `firstOnly`, the first of them alone. A downstream damage
 *  candidate (`isDownstreamDamageCandidate`) is a member only when the loop
 *  can apply it, inside a decision session (`offerOneShot`); otherwise the
 *  walk ends at the first candidate of a downstream class, as the set is
 *  ordered by class. */
function applicableCandidates(
    state: GameState,
    kind: ReplacementEventKind,
    event: ReplacementEvent,
    candidates: readonly ReplacementCandidate[],
    used: Set<string>,
    locks: DamageLocks,
    replacementsSpent: boolean,
    /** Built at the first `appliesTo` it serves: it maps every permanent of
     *  every player, the only expensive step of an iteration. */
    view: { stateView?: ReplacementStateView },
    firstOnly: boolean,
    offerOneShot: boolean,
    /** The damage event's loop context (`DamageLoopContext`). */
    damage: DamageLoopContext
): LoopCandidate[] {
    const out: LoopCandidate[] = [];
    for (let j = 0; j < candidates.length; j++) {
        const c = candidates[j];
        if (
            c.candidateClass === "target-prevention" &&
            !(offerOneShot && kind === "damage")
        )
            break;
        if (isDrawCandidate(c)) continue;
        if (
            c.candidateClass === "one-shot-replacement" &&
            !loopAppliesOneShot(kind, c, offerOneShot)
        )
            break;
        if (used.has(replacementCandidateId(c))) continue;
        // CR 614.5 — a stored damage entry the event already used, followed
        // by identity (its slot may have shifted).
        const entry = downstreamEntryOf(state, c);
        if (entry !== undefined && damage.spent.has(entry)) continue;
        // CR 615.12 / 614.9 (issue #2231) — a locked damage event skips the
        // suppressed CLASS of replacement and nothing else. It is skipped
        // ENTIRELY rather than applied-and-discarded: CR 615.12's "any
        // additional effects they have will take place" is about riders
        // measured on the amount PREVENTED, which is zero here, so every
        // catalogue member behaves identically either way (Reverse Damage
        // gains life "equal to the damage prevented"). It also keeps the
        // one-shot bookkeeping honest — "existing damage prevention shields
        // won't be reduced by damage that can't be prevented".
        if (
            kind === "damage" &&
            damageLockSuppresses(locks, c.damageEffectKind)
        )
            continue;
        let applies: boolean;
        if (c.candidateClass === "destroy-shield") {
            applies = destroyShieldApplies(state, c, event);
        } else if (c.candidateClass === "target-prevention") {
            applies =
                event.kind === "damage" &&
                targetCandidateApplies(
                    state,
                    c,
                    event,
                    damage.spent,
                    damage.batch
                );
        } else if (c.candidateClass === "one-shot-replacement") {
            const sh =
                c.store === "damageRedirections"
                    ? state.damageRedirections?.[c.slot]
                    : undefined;
            const grant = graveyardRedirectGrantOf(state, c);
            applies =
                (sh !== undefined &&
                    event.kind === "damage" &&
                    damageRedirectionApplies(state, sh, event, damage.batch)) ||
                (grant !== undefined &&
                    graveyardRedirectGrantApplies(grant, event)) ||
                (c.store === "destroyReplacementShields" &&
                    destroyReplacementShieldApplies(state, c.slot, event));
        } else if (c.candidateClass === "source-prevention") {
            // CR 615 — covering the event prevents the whole event.
            applies =
                event.kind === "damage" &&
                sourceShieldCoversEvent(
                    state,
                    c.shield,
                    event.sourceInstanceId,
                    event.isCombat
                );
        } else {
            if (replacementsSpent) continue;
            view.stateView ??= buildStateView(state);
            applies = c.effect.appliesTo(
                event,
                buildPermanentView(c.source),
                view.stateView
            );
        }
        if (!applies) continue;
        out.push(c);
        if (firstOnly) break;
    }
    return out;
}

/** The affected player of a damage event (CR 616.1): the player dealt the
 *  damage, or the controller of the permanent dealt it (its owner if it has
 *  no controller). */
function damageEventChooser(
    state: GameState,
    event: DamageReplacementEvent
): string {
    if (event.target.type === "player") return event.target.id;
    const card = findPermanent(state, event.target.id);
    return card?.controllerId ?? card?.ownerId ?? state.activePlayerId;
}

/** A damage source or recipient as the chooser reads it. A face-down
 *  permanent is never named: its identity is hidden from the opponent, and
 *  the choice crosses the wire to both seats. */
function publicCardName(state: GameState, instanceId: string): string {
    const card =
        findPermanent(state, instanceId) ??
        (state.stack.find((s) => s.id === instanceId) as
            | CardInstanceState
            | undefined);
    if (card?.faceDownBy !== undefined) return "a face-down permanent";
    return cardNameOf(card);
}

function damageRecipientName(
    state: GameState,
    event: DamageReplacementEvent,
    chooserId: string
): string {
    if (event.target.type === "permanent")
        return publicCardName(state, event.target.id);
    if (event.target.id === chooserId) return "you";
    return getPlayer(state, event.target.id).name;
}

/** The option label of a candidate: the card and the clause it comes from. */
function replacementCandidateLabel(
    state: GameState,
    c: LoopCandidate,
    event: DamageReplacementEvent,
    chooserId: string
): string {
    const sourceName = publicCardName(state, event.sourceInstanceId);
    if (c.candidateClass === "source-prevention") {
        if (c.shield.assignsNone)
            return `${sourceName} assigns no combat damage this turn`;
        return `Prevention shield: prevent all ${c.shield.combatOnly ? "combat " : ""}damage ${sourceName} would deal this turn`;
    }
    if (c.candidateClass === "target-prevention")
        return targetCandidateLabel(state, c, event, {
            source: sourceName,
            recipient: damageRecipientName(state, event, chooserId),
        });
    if (c.candidateClass === "one-shot-replacement") {
        const sh = state.damageRedirections?.[c.slot];
        return sh === undefined
            ? "Shield"
            : damageRedirectionLabel(state, sh, event, chooserId);
    }
    if (c.candidateClass === "destroy-shield") return subjectCandidateLabel(c);
    return `${publicCardName(state, c.source.id)}: ${c.effect.oracleText}`;
}

/** A player or permanent a transient damage entry names, as the chooser
 *  reads it. */
function damageSelectionName(
    state: GameState,
    selection: { type: "player" | "permanent"; id: string },
    chooserId: string
): string {
    if (selection.type === "permanent")
        return publicCardName(state, selection.id);
    if (selection.id === chooserId) return "you";
    return getPlayer(state, selection.id).name;
}

/** The option label of a transient damage entry (`damageRedirections`). */
function damageRedirectionLabel(
    state: GameState,
    sh: DamageRedirection,
    event: DamageReplacementEvent,
    chooserId: string
): string {
    switch (sh.kind) {
        case "prevent-from-source-gain-life":
            return `${sh.origin ?? "Shield"}: prevent this damage and gain ${event.amount} life`;
        case "to-self-redirect-to-owner": {
            const ownerId = findPermanent(state, sh.targetInstanceId)?.ownerId;
            const owner =
                ownerId === undefined
                    ? "its owner"
                    : damageSelectionName(
                          state,
                          { type: "player", id: ownerId },
                          chooserId
                      );
            return `Redirection: this damage is dealt to ${owner} instead`;
        }
        case "reflect-to-source-controller":
            return `Reflection: ${damageSelectionName(state, { type: "player", id: event.sourceControllerId }, chooserId)} is also dealt ${event.amount} damage`;
        case "from-source-to-permanent-redirect":
            return `Redirection: this damage is dealt to ${damageSelectionName(state, sh.redirectTo, chooserId)} instead`;
        case "next-n-to-recipient-redirect":
            return `Redirection: ${Math.min(event.amount, sh.remaining)} of this damage is dealt to ${damageSelectionName(state, sh.redirectTo, chooserId)} instead`;
    }
}

function buildDamageReplacementOrderRequest(
    state: GameState,
    event: DamageReplacementEvent,
    choices: readonly LoopCandidate[],
    eventKey: string,
    round: number
): ReplacementOrderRequest {
    const chooserId = damageEventChooser(state, event);
    const sourceName = publicCardName(state, event.sourceInstanceId);
    const recipient = damageRecipientName(state, event, chooserId);
    return {
        eventKey,
        round,
        chooserId,
        options: choices.map((c) => ({
            id: replacementCandidateId(c),
            label: replacementCandidateLabel(state, c, event, chooserId),
        })),
        prompt: `${sourceName} would deal ${event.amount} ${event.isCombat ? "combat " : ""}damage to ${recipient}. Choose which effect applies first.`,
    };
}

/** CR 616.1 — the event kinds whose affected player is asked inside a
 *  decision session (ADR 0190): every kind the loop serves. Draw events are
 *  asked by their own seam (`resolveDrawReplacements`). */
const SEAM_EVENT_KINDS: ReadonlySet<ReplacementEventKind> = new Set([
    "damage",
    "graveyard-bound",
    "enters-battlefield",
    ...SUBJECT_EVENT_KINDS,
]);

/** CR 614.6 / 616.1f — has a replacement already sent this event somewhere
 *  else? A graveyard-bound event rewritten away from the graveyard is no
 *  longer one that would put the object into a graveyard, and an entry
 *  rewritten away from the battlefield no longer one that would put it onto
 *  the battlefield, so no further replacement of the kind applies to it: of
 *  two diverging redirects, the one chosen applies and the other does
 *  nothing (CR 616.1f's first example). */
export function isDestinationRewritten(event: ReplacementEvent): boolean {
    if (event.kind === "graveyard-bound")
        return event.destination !== "graveyard";
    if (event.kind === "enters-battlefield")
        return event.destination !== "battlefield";
    return false;
}

/** A canonical spelling of an event for equality: keys sorted, undefined
 *  fields dropped. */
function canonicalEvent(event: ReplacementEvent | null): string {
    if (event === null) return "null";
    const record = event as unknown as Record<string, unknown>;
    const keys = Object.keys(record)
        .filter((k) => record[k] !== undefined)
        .sort();
    return JSON.stringify(keys.map((k) => [k, record[k]]));
}

/** CR 616.1e — is the affected player's choice owed among redirects of a
 *  graveyard-bound or entry event, given the event each choice would
 *  rewrite it into (`rewrites`, aligned with the choices)? Each such
 *  replacement only rewrites the event (`destinationRewriteReplacements
 *  .catalogue.test.ts`), and once one sends the event elsewhere no other
 *  applies (`isDestinationRewritten`), so the first choice decides alone.
 *  Not owed when every choice rewrites the event into the same settled
 *  event (Rest in Peace beside Leyline of the Void). Owed when two differ
 *  (exile against a shuffle into the library, or an exile that stamps a
 *  counter or a link), or when a choice leaves the event bound where it was:
 *  then a later round follows, and its order is unproven. */
export function isDestinationRewriteChoiceOwed(
    rewrites: readonly (ReplacementEvent | null)[]
): boolean {
    if (rewrites.length < 2) return false;
    const first = canonicalEvent(rewrites[0]);
    for (let i = 0; i < rewrites.length; i++) {
        const r = rewrites[i];
        if (r === null || !isDestinationRewritten(r)) return true;
        if (i > 0 && canonicalEvent(r) !== first) return true;
    }
    return false;
}

/** The event the loop candidate `c` would rewrite `event` into. Read
 *  speculatively by the choice predicate for a graveyard-bound or entry
 *  event, whose replacements rewrite the event and do nothing else. */
function rewriteOf(
    state: GameState,
    c: LoopCandidate,
    event: ReplacementEvent
): ReplacementEvent | null {
    if (c.candidateClass === "one-shot-replacement") {
        const grant = graveyardRedirectGrantOf(state, c);
        return grant !== undefined && event.kind === "graveyard-bound"
            ? applyGraveyardRedirectGrant(grant, event)
            : null;
    }
    if (c.candidateClass !== "replacement") return null;
    const result = c.effect.replace(event, buildApplyCtx(state, c.source));
    return result.kind === "consumed" ? null : result.event;
}

/** Is the affected player's choice among `applicable` owed? */
function isLoopChoiceOwed(
    state: GameState,
    kind: ReplacementEventKind,
    event: ReplacementEvent,
    applicable: readonly LoopCandidate[],
    others: readonly ReplacementCandidate[],
    used: ReadonlySet<string>,
    departing: CardInstanceState | undefined
): boolean {
    if (applicable.length < 2) return false;
    if (event.kind === "graveyard-bound" || event.kind === "enters-battlefield")
        return isDestinationRewriteChoiceOwed(
            applicable.map((c) => rewriteOf(state, c, event))
        );
    if (kind === "damage") return isReplacementChoiceOwed(applicable, others);
    return isOutcomeChoiceOwed(
        applicable.map((c) => {
            const probe = cloneGameState(state);
            const result = applyReplacementsLoop(
                probe,
                kind,
                event,
                NO_DAMAGE_LOCKS,
                departing,
                false,
                { firstPick: replacementCandidateId(c), used }
            );
            return { event: result, state: probe };
        })
    );
}

/** CR 616.1e — is the affected player's choice owed, given what each choice
 *  leads to (`outcomes`, one per choice: the settled event and the state the
 *  rest of the event's replacements leave)? Owed exactly when two outcomes
 *  differ in the event or in anything on the state — a card drawn, a shield
 *  spent, an Aura destroyed, a permanent tapped. The family-agnostic
 *  predicate of every event family whose replacements may do more than
 *  rewrite the event (life change, discard, losing the game, tapping,
 *  destruction): it reads the effects' behaviour off the engine itself, so a
 *  new effect of these families needs no declaration to be ordered right.
 *  Each outcome continues past its first choice in the conservative order;
 *  a later round the affected player could still order is asked when it
 *  comes (CR 616.1f). */
export function isOutcomeChoiceOwed(
    outcomes: readonly {
        event: ReplacementEvent | null;
        state: GameState;
    }[]
): boolean {
    if (outcomes.length < 2) return false;
    const first = outcomeFingerprint(outcomes[0].event, outcomes[0].state);
    for (let i = 1; i < outcomes.length; i++) {
        if (outcomeFingerprint(outcomes[i].event, outcomes[i].state) !== first)
            return true;
    }
    return false;
}

/** A canonical spelling of an outcome for equality. A card's definition is
 *  spelled by its id: the engine replaces the reference, never edits it. */
function outcomeFingerprint(
    event: ReplacementEvent | null,
    state: GameState
): string {
    return `${canonicalEvent(event)}\u0000${JSON.stringify(
        state,
        (key, value) =>
            key === "card" &&
            value !== null &&
            typeof value === "object" &&
            !("card" in value)
                ? (value as { id?: string }).id
                : value
    )}`;
}

/** CR 614.1a / 616.1e — the round's effects when every one of them is
 *  optional (`ReplacementEffect.optional`) and controlled by the affected
 *  player: one alone, or several that may all be declined (two Libraries of
 *  Leng, which leave the same game in either order). That player is asked
 *  whether any applies, through the same `replacement-order` choice as an
 *  order between two effects, with one decline option for them all. So
 *  every event an optional effect meets pauses inside a unit of work, and
 *  the other seat cannot tell the card's own clause (Dodecapod beside
 *  Library of Leng) from no clause at all (CR 701.9c: the card may end up
 *  hidden). */
function declinableRound(
    state: GameState,
    event: ReplacementEvent,
    applicable: readonly LoopCandidate[]
): Extract<LoopCandidate, { candidateClass: "replacement" }>[] | undefined {
    if (applicable.length === 0) return undefined;
    const out: Extract<LoopCandidate, { candidateClass: "replacement" }>[] = [];
    for (let i = 0; i < applicable.length; i++) {
        const c = applicable[i];
        if (c.candidateClass !== "replacement" || c.effect.optional !== true)
            return undefined;
        out.push(c);
    }
    const chooser = loopEventChooser(state, event);
    return out.every((c) => c.source.controllerId === chooser)
        ? out
        : undefined;
}

/** The option that declines every effect of a `declinableRound`. */
function declineOption(
    round: readonly Extract<LoopCandidate, { candidateClass: "replacement" }>[]
): { id: string; label: string } {
    return {
        id: `decline|${replacementCandidateId(round[0])}`,
        label:
            round.length === 1
                ? `Don't apply ${candidateSourceName(round[0].source)}'s effect`
                : "Don't apply any of these effects",
    };
}

/** The affected player of an event the apply loop serves (CR 616.1). */
function loopEventChooser(state: GameState, event: ReplacementEvent): string {
    if (event.kind === "graveyard-bound" || event.kind === "enters-battlefield")
        return event.controllerId;
    if (isSubjectEvent(event)) return subjectEventChooser(state, event);
    return damageEventChooser(state, event as DamageReplacementEvent);
}

/** CR 616.1e — a simulation's forced first choice (`isLoopChoiceOwed`): the
 *  candidate applied at the current round, and the candidates the event
 *  already used (CR 614.5). Every later round takes the conservative order. */
type ForcedFirstPick = {
    firstPick: string;
    used: ReadonlySet<string>;
};

/** The key of the event the loop asks about, numbered by the session. */
function nextLoopEventKey(
    session: NonNullable<ReturnType<typeof replacementChoiceSession>>,
    event: ReplacementEvent
): string {
    if (event.kind === "graveyard-bound")
        return nextGraveyardBoundEventKey(session, event);
    if (event.kind === "enters-battlefield")
        return nextEntryEventKey(session, event);
    if (isSubjectEvent(event)) return nextSubjectEventKey(session, event);
    return nextDamageEventKey(session, event as DamageReplacementEvent);
}

/** A replacement's source as the chooser reads it: never a face-down
 *  permanent's identity (the choice crosses the wire to both seats). */
function candidateSourceName(source: CardInstanceState): string {
    if (source.faceDownBy !== undefined) return "a face-down permanent";
    return cardNameOf(source);
}

/** The object a graveyard-bound or entry event names, as the chooser reads
 *  it. */
function eventObjectName(
    state: GameState,
    cardInstanceId: string,
    departing: CardInstanceState | undefined
): string {
    const card = findCardInstanceAnywhere(state, cardInstanceId) ?? departing;
    if (card === undefined) return "A permanent";
    if (card.faceDownBy !== undefined) return "A face-down permanent";
    return cardNameOf(card);
}

/** The open round of a graveyard-bound or entry event as a
 *  `replacement-order` request. CR 616.1: the affected object's controller
 *  chooses, or its owner when it has none — the event's `controllerId`,
 *  which names the owner for a card in no battlefield and no stack (CR
 *  108.4a), and the player it enters under for an entry. */
function buildRewriteReplacementOrderRequest(
    state: GameState,
    event: GraveyardBoundReplacementEvent | EntersBattlefieldReplacementEvent,
    choices: readonly LoopCandidate[],
    eventKey: string,
    round: number,
    departing: CardInstanceState | undefined
): ReplacementOrderRequest {
    const name = eventObjectName(state, event.cardInstanceId, departing);
    const happening =
        event.kind === "graveyard-bound"
            ? "would be put into a graveyard"
            : "would enter the battlefield";
    return {
        eventKey,
        round,
        chooserId: event.controllerId,
        options: choices.map((c) => ({
            id: replacementCandidateId(c),
            label:
                c.candidateClass === "replacement"
                    ? `${candidateSourceName(c.source)}: ${c.effect.oracleText}`
                    : "Graveyard redirect this turn: exile it instead",
        })),
        prompt: `${name} ${happening}. Choose which effect applies first.`,
    };
}

function buildReplacementOrderRequest(
    state: GameState,
    event: ReplacementEvent,
    choices: readonly LoopCandidate[],
    eventKey: string,
    round: number,
    departing: CardInstanceState | undefined
): ReplacementOrderRequest {
    if (event.kind === "graveyard-bound" || event.kind === "enters-battlefield")
        return buildRewriteReplacementOrderRequest(
            state,
            event,
            choices,
            eventKey,
            round,
            departing
        );
    if (isSubjectEvent(event))
        return buildSubjectReplacementOrderRequest(
            state,
            event,
            choices,
            eventKey,
            round
        );
    return buildDamageReplacementOrderRequest(
        state,
        event as DamageReplacementEvent,
        choices,
        eventKey,
        round
    );
}

/** The affected player of a subject event (CR 616.1): the player whose life
 *  changes, who discards (a card in hand has no controller, so its owner
 *  chooses) or who would lose the game; the controller of the permanent that
 *  would become tapped, be destroyed or get counters; the player the tokens
 *  would be created under. */
function subjectEventChooser(
    state: GameState,
    event: SubjectReplacementEvent
): string {
    if (event.kind === "token-created" || event.kind === "counter-placed")
        return event.controllerId;
    if (event.kind === "tap" || event.kind === "destroy") {
        const id =
            event.kind === "tap"
                ? event.cardInstanceId
                : event.targetInstanceId;
        const card = findPermanent(state, id);
        return card?.controllerId ?? card?.ownerId ?? state.activePlayerId;
    }
    return event.playerId;
}

/** What is about to happen, as both seats read it. A discarded card is not
 *  named: the prompt reaches the other seat before the discard happens. The
 *  pause itself names nothing either: an optional effect that can hide the
 *  card (Library of Leng) asks on every discard it meets
 *  (`declinableRound`). */
function subjectEventHappening(
    state: GameState,
    event: SubjectReplacementEvent
): string {
    const player = (id: string) => getPlayer(state, id).name;
    switch (event.kind) {
        case "lifegain":
            return `${player(event.playerId)} would gain ${event.amount} life`;
        case "lifeloss":
        case "damage-lifeloss":
            return `${player(event.playerId)} would lose ${event.amount} life`;
        case "discard":
            return `${player(event.playerId)} would discard a card`;
        case "lose-game":
            return `${player(event.playerId)} would lose the game`;
        case "tap":
            return `${eventObjectName(state, event.cardInstanceId, undefined)} would become tapped`;
        case "destroy":
            return `${eventObjectName(state, event.targetInstanceId, undefined)} would be destroyed`;
        case "token-created":
            return `${player(event.controllerId)} would create ${event.count} ${event.tokenName} token${event.count === 1 ? "" : "s"}`;
        case "counter-placed":
            return `${event.onPlayer === true ? player(event.controllerId) : eventObjectName(state, event.cardInstanceId, undefined)} would get ${event.count} ${event.counterType} counter${event.count === 1 ? "" : "s"}`;
    }
}

/** The option label of a subject event's candidate: the card and the clause
 *  it comes from. */
function subjectCandidateLabel(c: LoopCandidate): string {
    switch (c.candidateClass) {
        case "replacement":
            return `${candidateSourceName(c.source)}: ${c.effect.oracleText}`;
        case "destroy-shield": {
            const name = candidateSourceName(c.holder);
            if (c.shape === "regeneration-shield")
                return `Regeneration shield on ${name}: regenerate it`;
            if (c.shape === "auto-regenerate")
                return `${name}: if it would be destroyed, regenerate it`;
            if (c.shape === "shield-counter")
                return `Shield counter on ${name}: remove a shield counter from it instead`;
            return `${name} (umbra armor): remove all damage marked on the enchanted permanent and destroy ${name} instead`;
        }
        case "one-shot-replacement":
            return "Destruction shield this turn: remove all damage marked on it instead";
        case "source-prevention":
        case "target-prevention":
            return "Prevention shield";
    }
}

/** The open round of a subject event as a `replacement-order` request. */
function buildSubjectReplacementOrderRequest(
    state: GameState,
    event: SubjectReplacementEvent,
    choices: readonly LoopCandidate[],
    eventKey: string,
    round: number
): ReplacementOrderRequest {
    return {
        eventKey,
        round,
        chooserId: subjectEventChooser(state, event),
        options: choices.map((c) => ({
            id: replacementCandidateId(c),
            label: subjectCandidateLabel(c),
        })),
        prompt: `${subjectEventHappening(state, event)}. Choose which effect applies first.`,
    };
}

function applyReplacementsLoop(
    state: GameState,
    kind: ReplacementEventKind,
    initial: ReplacementEvent,
    locks: DamageLocks = NO_DAMAGE_LOCKS,
    departing?: CardInstanceState,
    /** CR 614.5 — the event is a modified event whose CR 614 replacements
     *  already had their one opportunity (a split damage remainder): only the
     *  `source-prevention` candidates are consulted. */
    replacementsSpent: boolean = false,
    forced?: ForcedFirstPick,
    damage: DamageLoopContext = { spent: new Set() }
): ReplacementEvent | null {
    let event = initial;
    const used = new Set<string>(forced?.used);
    let forcedPick = forced?.firstPick;
    // CR 616.1e — the affected player's choice is asked only for an event of
    // a seam kind inside a decision session (`gre/replacementOrder.ts`); a
    // split damage remainder has no CR 614 candidate left to order.
    const session =
        SEAM_EVENT_KINDS.has(kind) && !replacementsSpent
            ? replacementChoiceSession(state)
            : undefined;
    let eventKey: string | undefined;
    let round = 0;
    // A probe asks only the FIRST open round of an event: the rounds after it
    // depend on the answer (CR 616.1f), and are asked when the unit re-runs
    // with it.
    let asked = false;
    for (let i = 0; i < 64; i++) {
        // CR 616.1f — a redirected graveyard-bound or entry event has no
        // replacement of its kind left to apply.
        if (isDestinationRewritten(event)) return event;
        const candidates = orderReplacementCandidates(
            collectReplacementCandidates(state, kind, event, departing)
        );
        // Nothing on the board carries this kind at all — the overwhelmingly
        // common case at the two HOT chokepoints this loop now also serves
        // (every counter placed, every token created).
        if (candidates.length === 0) return event;
        const view: { stateView?: ReplacementStateView } = {};
        // CR 616.1a–d — a forced rung is walked alone. The ladder is asked of
        // the effects actually attempting to modify the event, so a rung none
        // of whose members applies forces nothing: drop it and ask again.
        // With no rung declared the narrowing returns the whole pool and this
        // is one walk over the whole ordered set. The narrowed set is a
        // subset, so an unchanged size means nothing was forced.
        let pool: readonly ReplacementCandidate[] = candidates;
        let applicable: LoopCandidate[];
        for (;;) {
            const forced = narrowByPrecedenceLadder(pool, event);
            applicable = applicableCandidates(
                state,
                kind,
                event,
                forced,
                used,
                locks,
                replacementsSpent,
                view,
                session === undefined && forcedPick === undefined,
                session !== undefined,
                damage
            );
            if (applicable.length > 0 || forced.length === pool.length) break;
            pool = pool.filter((c) => !forced.includes(c));
        }
        // The conservative order's pick: the first applicable effect. A
        // downstream damage candidate is left to its own applier after the
        // loop unless the affected player picks it here.
        let pick: LoopCandidate | undefined = applicable.find(
            (c) => !isDownstreamDamageCandidate(c)
        );
        if (forcedPick !== undefined) {
            // A simulation's forced first choice (`isLoopChoiceOwed`).
            const id = forcedPick;
            pick = applicable.find((c) => replacementCandidateId(c) === id);
            forcedPick = undefined;
        }
        const offered: readonly ReplacementCandidate[] = applicable;
        const declinable =
            session !== undefined
                ? declinableRound(state, event, applicable)
                : undefined;
        if (
            session !== undefined &&
            (declinable !== undefined ||
                isLoopChoiceOwed(
                    state,
                    kind,
                    event,
                    applicable,
                    candidates.filter((c) => !offered.includes(c)),
                    used,
                    departing
                ))
        ) {
            // CR 616.1e — the affected player picks; CR 616.1f — each round
            // of one event is its own pick.
            eventKey ??= nextLoopEventKey(session, initial);
            const chosenId = readReplacementOrderPick(state, eventKey, round);
            if (
                declinable !== undefined &&
                chosenId === declineOption(declinable).id
            ) {
                // A declined optional effect has had its one opportunity
                // (CR 614.5); the next round re-collects without it.
                for (let d = 0; d < declinable.length; d++)
                    used.add(replacementCandidateId(declinable[d]));
                round++;
                continue;
            }
            const chosen = applicable.find(
                (c) => replacementCandidateId(c) === chosenId
            );
            if (chosen !== undefined) pick = chosen;
            else if (session.probe && !asked) {
                asked = true;
                const request = buildReplacementOrderRequest(
                    state,
                    event,
                    applicable,
                    eventKey,
                    round,
                    departing
                );
                if (declinable !== undefined)
                    request.options.push(declineOption(declinable));
                recordReplacementOrderRequest(session, request);
            }
            round++;
        }
        if (pick === undefined) return event;
        // CR 614.5 — each effect gets one opportunity per event. A stored
        // damage entry is followed by identity instead (`damage.spent`): its
        // `store|slot` id moves when an earlier entry is used up.
        if (downstreamEntryOf(state, pick) === undefined)
            used.add(replacementCandidateId(pick));
        if (pick.candidateClass === "source-prevention") return null;
        if (pick.candidateClass === "target-prevention") {
            const next = applyTargetCandidate(
                state,
                pick,
                event as DamageReplacementEvent,
                damage
            );
            if (next === null) return null;
            event = next;
            continue;
        }
        if (pick.candidateClass === "destroy-shield") {
            applyDestroyShield(state, pick, event as DestroyReplacementEvent);
            return null;
        }
        if (pick.candidateClass === "one-shot-replacement") {
            const grant = graveyardRedirectGrantOf(state, pick);
            if (grant !== undefined) {
                event = applyGraveyardRedirectGrant(
                    grant,
                    event as GraveyardBoundReplacementEvent
                );
                continue;
            }
            if (pick.store === "destroyReplacementShields") {
                applyDestroyReplacementShield(
                    state,
                    pick.slot,
                    event as DestroyReplacementEvent
                );
                return null;
            }
            const next = applyDamageRedirectionAt(
                state,
                pick.slot,
                event as DamageReplacementEvent,
                damage
            );
            if (next === null) return null;
            event = next;
            continue;
        }
        const ctx = buildApplyCtx(state, pick.source);
        const result = pick.effect.replace(event, ctx);
        if (result.kind === "consumed") return null;
        // CR 616.1f — the next iteration re-collects and re-narrows over
        // what is applicable to the modified event.
        event = result.event;
    }
    return event;
}

/** Counter name of the CR 122.1d stun counter. */
export const STUN_COUNTER = "stun";

/** CR 122.1c — does any permanent carry a shield counter? The cheap
 *  over-approximation `damageReplacementChoicePossible` counts beside
 *  protection (one event has one recipient). */
function shieldCounterOnBoard(state: GameState): boolean {
    return state.players.some((p) => p.battlefield.some(hasShieldCounter));
}

/** Counter name of the CR 122.1c shield counter. */
export const SHIELD_COUNTER = "shield";

/** CR 122.1c — does `card` carry a shield counter? Counter-driven, so a
 *  permanent that lost all its abilities is still protected. */
export function hasShieldCounter(card: CardInstanceState): boolean {
    return (card.counters?.[SHIELD_COUNTER] ?? 0) > 0;
}

/** CR 122.1c — "instead remove a shield counter from it": ONE counter per
 *  event however many are present (the effect is single), with the same
 *  COUNTER_REMOVED event `SpellContext.removeCounter` emits. */
export function removeShieldCounter(
    state: GameState,
    card: CardInstanceState
): void {
    const before = card.counters?.[SHIELD_COUNTER] ?? 0;
    if (before <= 0) return;
    payRemoveCounterCost(state, card, { type: SHIELD_COUNTER, count: 1 });
    state.pendingEvents = (state.pendingEvents ?? []).concat([
        {
            type: "COUNTER_REMOVED",
            instanceId: card.id,
            controllerId: card.controllerId,
            counterType: SHIELD_COUNTER,
            removed: 1,
            remaining: before - 1,
        },
    ]);
}

/** CR 122.1c — the permanent a damage event's current recipient names, when
 *  its shield counters' prevention applies to the event: it carries a shield
 *  counter, or this simultaneous instance (CR 510.2) already spent one on it. */
export function shieldCounterHolder(
    state: GameState,
    event: { target: { type: string; id: string }; amount: number },
    batch?: SimultaneousDamageBatch
): CardInstanceState | undefined {
    if (event.amount <= 0 || event.target.type !== "permanent")
        return undefined;
    const card = findPermanent(state, event.target.id);
    if (card === undefined) return undefined;
    if (batch?.shieldCountersSpent?.has(card.id) === true) return card;
    return hasShieldCounter(card) ? card : undefined;
}

/** CR 122.1c — "If damage would be dealt to this permanent, prevent that
 *  damage and remove a shield counter from it." Returns true when the damage
 *  is prevented. One simultaneous instance (CR 510.2, `batch`) removes one
 *  counter: the rest of its damage to the permanent is prevented for free.
 *  CR 615.12 — damage that can't be prevented is dealt, and the counter is
 *  still removed (the effect's other part takes place), once per instance. */
export function applyShieldCounterPrevention(
    state: GameState,
    event: { target: { type: string; id: string }; amount: number },
    unpreventable: boolean,
    batch?: SimultaneousDamageBatch
): boolean {
    const card = shieldCounterHolder(state, event, batch);
    if (card === undefined) return false;
    if (batch?.shieldCountersSpent?.has(card.id) !== true) {
        removeShieldCounter(state, card);
        if (batch !== undefined)
            (batch.shieldCountersSpent ??= new Set()).add(card.id);
    }
    return !unpreventable;
}

/** CR 122.1d — "One or more stun counters on a permanent create a single
 *  replacement effect that stops the permanent from untapping: if a permanent
 *  with a stun counter on it would become untapped, instead remove a stun
 *  counter from it." Counter-driven and intrinsic to the permanent, so it is
 *  read off `card.counters` rather than declared as a `ReplacementEffect`.
 *  ONE counter goes per untap event regardless of how many are present (the
 *  effect is single, CR 122.1d), and the permanent stays tapped.
 *  Returns true when the untap was replaced (the caller must not untap).
 *  The sole caller is `untapPermanent`, the choke point for the untap step
 *  (CR 502.3), untap effects and the optional-untap picks; an already-untapped
 *  permanent never reaches it because it does not "become untapped". */
export function applyUntapReplacements(
    state: GameState,
    card: CardInstanceState
): boolean {
    if ((card.counters?.[STUN_COUNTER] ?? 0) <= 0) return false;
    const before = card.counters?.[STUN_COUNTER] ?? 0;
    payRemoveCounterCost(state, card, { type: STUN_COUNTER, count: 1 });
    // Same COUNTER_REMOVED event `SpellContext.removeCounter` emits.
    state.pendingEvents = (state.pendingEvents ?? []).concat([
        {
            type: "COUNTER_REMOVED",
            instanceId: card.id,
            controllerId: card.controllerId,
            counterType: STUN_COUNTER,
            removed: 1,
            remaining: before - 1,
        },
    ]);
    return true;
}

/** Runs the damage event's `source-prevention` and `replacement` candidates
 *  (CR 615 source-scoped shields, then CR 614 replacements). Called only from
 *  `runDamageReplacement` in production, the one funnel every damage sink
 *  calls — which is what keeps the source-scoped shield consulted for every
 *  damage path.
 *  `replacementsSpent` (CR 614.5) consults the shields alone. */
export function applyDamageReplacements(
    state: GameState,
    event: DamageReplacementEvent,
    locks: DamageLocks = NO_DAMAGE_LOCKS,
    replacementsSpent: boolean = false,
    /** What a picked downstream candidate needs (`DamageLoopContext`). */
    damage?: DamageLoopContext
): DamageReplacementEvent | null {
    const result = applyReplacementsLoop(
        state,
        "damage",
        event,
        locks,
        undefined,
        replacementsSpent,
        undefined,
        damage
    );
    return result === null ? null : (result as DamageReplacementEvent);
}

/** Runs CR 614 tap replacements (face-down turn-up, ADR 0013). Returns the
 *  (possibly rewritten) event, or null if a replacement cancels the tap. The
 *  face-down turn-up effect never cancels — it turns the creature up and lets
 *  the tap proceed against its real self. */
export function applyTapReplacements(
    state: GameState,
    event: TapReplacementEvent
): TapReplacementEvent | null {
    const result = applyReplacementsLoop(state, "tap", event);
    return result === null ? null : (result as TapReplacementEvent);
}

/** Runs the destroy event's replacement set (ADR 0125, CR 616.1): the
 *  permanent-bound `replacementEffects[]` with `eventKind: "destroy"`, the
 *  transient `state.destroyReplacementShields` (Pyramids mode 2), and the
 *  destroyed permanent's regeneration and umbra armor (CR 614.8 /
 *  702.89a), ranked in that order. Returns the event if the destruction
 *  should proceed, or null if a replacement intercepted it — in which case
 *  the permanent stays on the battlefield. Called by
 *  `destroyWithReplacements`, after the indestructible check. */
export function applyDestroyReplacements(
    state: GameState,
    event: DestroyReplacementEvent
): DestroyReplacementEvent | null {
    const result = applyReplacementsLoop(state, "destroy", event);
    return result === null ? null : (result as DestroyReplacementEvent);
}

/** Applies transient one-shot damage shields stored in
 *  `state.damageRedirections` (CR 614 — Reverse Damage / Jade Monolith /
 *  Personal Incarnation activated). Runs AFTER continuous replacements so a
 *  permanent-bound redirect (Veteran Bodyguard) gets first crack at the
 *  event. Each kind of shield is one-shot: consumed shields are spliced out
 *  of `state.damageRedirections`. Returns the (possibly rewritten) event,
 *  or null if a shield consumed the event entirely. */
/** CR 615.12 / 614.9 (issue #2231) — which chapter each transient shield kind
 *  belongs to, and therefore which lock suppresses it. Typed as a TOTAL record
 *  over `DamageRedirection["kind"]`, so a fifth kind cannot be added without
 *  classifying it: tsc is the fail-closed discriminator here, and the name
 *  `damageRedirections` is a misnomer for the array — only two of the four
 *  kinds actually redirect.
 *
 *  - `prevent-from-source-gain-life` (Reverse Damage) PREVENTS — its Oracle
 *    text uses the word "prevent" (CR 615.1a).
 *  - `to-self-redirect-to-owner` and `from-source-to-permanent-redirect`
 *    (Jade Monolith, Mirrorwood Treefolk) REDIRECT — CR 614.9.
 *  - `reflect-to-source-controller` (Eye for an Eye) is NEITHER: the damage to
 *    the chosen player proceeds unchanged and a SECOND, separate amount is
 *    dealt to the source's controller. Nothing is prevented and nothing is
 *    dealt "instead", so it fires under both locks — which is why the map
 *    exists rather than a `kind.includes("redirect")` test. */
const SHIELD_DAMAGE_EFFECT_KIND: Record<
    DamageRedirection["kind"],
    DamageEffectKind
> = {
    "prevent-from-source-gain-life": "prevention",
    "to-self-redirect-to-owner": "redirection",
    "reflect-to-source-controller": "other",
    "from-source-to-permanent-redirect": "redirection",
    "next-n-to-recipient-redirect": "redirection",
};

/** CR 614.9 (issue #3810) — the un-redirected REMAINDER of a split damage
 *  event. `next-n-to-recipient-redirect` carries a points budget, so an event
 *  larger than what is left splits in two: the budget is redirected (it rides
 *  the returned event, so it goes through the caller's full CR 615 →
 *  CR 702.16e → application pipeline) and this is what is still dealt to the
 *  ORIGINAL recipient. The out-parameter shape keeps the function's own return
 *  type — the one every existing caller and test reads — unchanged. */
export type TransientRedirectionResidual = {
    residuals: { target: DamageReplacementEvent["target"]; amount: number }[];
};

type NextTimeRedirectShield = Extract<
    DamageRedirection,
    { kind: "from-source-to-permanent-redirect" }
>;

/** CR 510.2 — "all combat damage that's been assigned is dealt
 *  simultaneously". The engine still deals that damage one event per source,
 *  so a "the next time damage would be dealt to <creature>" redirect
 *  (`from-source-to-permanent-redirect`: Jade Monolith, Mirrorwood Treefolk)
 *  would otherwise be spent by the FIRST source and miss every other source
 *  hitting the creature in the same step. Mirrorwood Treefolk's ruling: "During
 *  combat it is possible for multiple sources to damage the Treefolk at one
 *  time, in which case damage from all of those sources is redirected." A batch spans one simultaneous damage step: a
 *  shield spent inside it keeps redirecting every later matching event of
 *  the same batch, and is never charged twice by it.
 *
 *  Opened by the caller that deals the simultaneous damage
 *  (`applyAllCombatDamage`) and threaded through `runDamageReplacement`;
 *  never persisted — it lives for one function call. */
export interface SimultaneousDamageBatch {
    /** Shields whose one "next time" this batch already spent. */
    spentRedirects: NextTimeRedirectShield[];
    /** Surviving (decremented) copies of those shields, still in
     *  `state.damageRedirections`: skipped for the rest of the batch, so one
     *  simultaneous instance charges a multi-charge shield once. */
    charged: Set<DamageRedirection>;
    /** CR 122.1c — permanents whose shield counters' prevention this batch
     *  already applied: it removed one counter and prevents the rest of the
     *  instance's damage to that permanent for free. */
    shieldCountersSpent?: Set<string>;
}

export function beginSimultaneousDamageBatch(): SimultaneousDamageBatch {
    return { spentRedirects: [], charged: new Set() };
}

function nextTimeRedirectMatches(
    state: GameState,
    sh: NextTimeRedirectShield,
    event: DamageReplacementEvent
): boolean {
    return (
        (sh.sourceInstanceId === undefined ||
            shieldNamesDamageSource(
                state,
                sh.sourceInstanceId,
                event.sourceInstanceId
            )) &&
        event.target.type === "permanent" &&
        event.target.id === sh.targetInstanceId
    );
}

/** CR 614.9 — the redirect itself. Official ruling (Mirrorwood Treefolk,
 *  Scryfall/Gatherer): "If the target creature is not on the battlefield (or
 *  is not a creature) at the time the damage would be redirected, then the
 *  damage goes on this card." So a permanent destination is re-validated at
 *  redirection time (`findPermanent` + `isDamageablePermanent`, the same gate
 *  the sibling `to-self-redirect-to-owner` branch applies to ITS target); on
 *  an illegal destination the event is returned untouched — its target
 *  already IS the shielded creature — so the damage lands there instead of
 *  vanishing. */
function redirectToShieldDestination(
    state: GameState,
    sh: NextTimeRedirectShield,
    event: DamageReplacementEvent
): DamageReplacementEvent {
    if (sh.redirectTo.type === "permanent") {
        const destCard = findPermanent(state, sh.redirectTo.id);
        if (destCard === undefined || !isDamageablePermanent(destCard))
            return event;
    }
    return { ...event, target: sh.redirectTo };
}

export function applyTransientDamageRedirections(
    state: GameState,
    event: DamageReplacementEvent,
    locks: DamageLocks = NO_DAMAGE_LOCKS,
    residualOut?: TransientRedirectionResidual,
    batch?: SimultaneousDamageBatch,
    /** CR 614.5 — entries the event's replacement-order loop already applied
     *  to it (`applyDamageRedirectionAt`), each with its one opportunity
     *  spent. */
    spent?: ReadonlySet<object>
): DamageReplacementEvent | null {
    let current = event;
    // CR 510.2 — a "next time" redirect already spent by this simultaneous
    // batch applies to this event too, without being charged again. The
    // shield may have left `state.damageRedirections` already, so this runs
    // before the empty-array fast path below.
    if (
        batch !== undefined &&
        !damageLockSuppresses(
            locks,
            SHIELD_DAMAGE_EFFECT_KIND["from-source-to-permanent-redirect"]
        )
    ) {
        // A chain (A's shield → B, B's shield → a player) re-reads the batch
        // after each hop; each spent shield applies at most once per event
        // (CR 614.5).
        const applied = new Set<NextTimeRedirectShield>();
        for (;;) {
            const spentRedirect = batch.spentRedirects.find(
                (sh) =>
                    !applied.has(sh) &&
                    !spent?.has(sh) &&
                    nextTimeRedirectMatches(state, sh, current)
            );
            if (spentRedirect === undefined) break;
            applied.add(spentRedirect);
            current = redirectToShieldDestination(
                state,
                spentRedirect,
                current
            );
        }
    }
    const shields = state.damageRedirections;
    if (!shields || shields.length === 0) return current;
    const kept: DamageRedirection[] = [];
    let consumed = false;
    // Reverse Damage's life gain is DEFERRED to after the shield array is
    // written back (see below). `gainLifeEmitting` runs the CR 614 lifegain
    // replacement layer, which can execute arbitrary card effects (Lich's
    // "draw that many cards instead"); running it mid-loop would let a nested
    // effect mutate `state.damageRedirections` only for this function's
    // end-of-loop `kept` writeback to clobber it. Deferring keeps the
    // in-flight damage event and the shield bookkeeping untouched.
    let pendingLifeGain: { playerId: string; amount: number } | undefined;
    for (let i = 0; i < shields.length; i++) {
        const sh = shields[i];
        // CR 615.12 / 614.9 (issue #2231) — the locked class is skipped without
        // being consumed, so an unspent shield survives the locked event
        // ("existing damage prevention shields won't be reduced by damage that
        // can't be prevented", and CR 614.9's redirect simply "does nothing").
        // CR 614.5 — an entry the loop already applied to this event is kept
        // as it is.
        if (
            consumed ||
            spent?.has(sh) ||
            damageLockSuppresses(locks, SHIELD_DAMAGE_EFFECT_KIND[sh.kind])
        ) {
            kept.push(sh);
            continue;
        }
        const step = stepDamageRedirection(
            state,
            sh,
            current,
            residualOut,
            batch
        );
        if (step === undefined) {
            kept.push(sh);
            continue;
        }
        if (step.kept !== undefined) kept.push(step.kept);
        if (step.lifeGain !== undefined) pendingLifeGain = step.lifeGain;
        if (step.event === null) consumed = true;
        else current = step.event;
    }
    state.damageRedirections = kept.length > 0 ? kept : undefined;
    // Reverse Damage's gain, now that the shield bookkeeping is committed.
    if (pendingLifeGain !== undefined) {
        gainLifeEmitting(
            state,
            pendingLifeGain.playerId,
            pendingLifeGain.amount
        );
    }
    return consumed ? null : current;
}

/** CR 614 / 615 — does the transient damage entry `sh` apply to `event`
 *  now? Reads the event's CURRENT recipient and source; the CR 615.12 /
 *  614.9 lock is the caller's. The single test both the downstream walk
 *  (`applyTransientDamageRedirections`) and the CR 616.1 candidate walk
 *  read. */
function damageRedirectionApplies(
    state: GameState,
    sh: DamageRedirection,
    event: DamageReplacementEvent,
    batch: SimultaneousDamageBatch | undefined
): boolean {
    switch (sh.kind) {
        case "prevent-from-source-gain-life":
            return (
                event.target.type === "player" &&
                event.target.id === sh.playerId &&
                shieldNamesDamageSource(
                    state,
                    sh.sourceInstanceId,
                    event.sourceInstanceId
                )
            );
        case "to-self-redirect-to-owner":
            return (
                event.target.type === "permanent" &&
                event.target.id === sh.targetInstanceId &&
                sh.remaining > 0 &&
                findPermanent(state, sh.targetInstanceId) !== undefined
            );
        case "reflect-to-source-controller":
            return (
                event.target.type === "player" &&
                event.target.id === sh.playerId &&
                shieldNamesDamageSource(
                    state,
                    sh.sourceInstanceId,
                    event.sourceInstanceId
                ) &&
                sh.remaining > 0
            );
        case "from-source-to-permanent-redirect":
            return (
                !batch?.charged.has(sh) &&
                nextTimeRedirectMatches(state, sh, event) &&
                sh.remaining > 0
            );
        case "next-n-to-recipient-redirect": {
            if (
                event.target.type !== sh.from.type ||
                event.target.id !== sh.from.id ||
                sh.remaining <= 0 ||
                event.amount <= 0
            )
                return false;
            // CR 614.9 — "If one of those permanents is no longer on the
            // battlefield when the damage would be redirected, or is no
            // longer a battle, creature, or planeswalker when the damage
            // would be redirected, the effect does nothing." Captain's
            // Maneuver's own ruling spells out the consequence: "the damage
            // is dealt to the first target as if this spell was not cast".
            // The budget is a points budget spent only on damage actually
            // MOVED, so an effect that does nothing spends nothing — unlike
            // the charge-counting shields, which spend the "next time" either
            // way.
            if (sh.redirectTo.type !== "permanent") return true;
            const destCard = findPermanent(state, sh.redirectTo.id);
            return destCard !== undefined && isDamageablePermanent(destCard);
        }
    }
}

/** What applying one transient damage entry did: the event left (null when
 *  it is replaced whole), the entry that stays in the store (its decremented
 *  copy; absent when it is used up), and a deferred life gain. */
type DamageRedirectionStep = {
    event: DamageReplacementEvent | null;
    kept?: DamageRedirection;
    lifeGain?: { playerId: string; amount: number };
};

/** Applies the transient damage entry `sh` to `event`, or returns undefined
 *  when it does not apply (`damageRedirectionApplies`). The caller writes
 *  the store back and runs the life gain after it. */
function stepDamageRedirection(
    state: GameState,
    sh: DamageRedirection,
    event: DamageReplacementEvent,
    residualOut: TransientRedirectionResidual | undefined,
    batch: SimultaneousDamageBatch | undefined
): DamageRedirectionStep | undefined {
    if (!damageRedirectionApplies(state, sh, event, batch)) return undefined;
    switch (sh.kind) {
        case "prevent-from-source-gain-life":
            // Reverse Damage: prevent the damage and gain life equal to the
            // amount that was prevented. The shield is one-shot. The gain is
            // routed through the single life-gain choke point (CR 119.3),
            // deferred by the caller so the tally/LIFE_GAINED emission can't
            // disturb the shield bookkeeping.
            return {
                event: null,
                lifeGain: { playerId: sh.playerId, amount: event.amount },
            };
        case "to-self-redirect-to-owner": {
            // Redirect this damage to the permanent's owner. Decrement the
            // shield's remaining count and keep it if it still has charges
            // (Personal Incarnation's "{0}: next 1 damage to this creature"
            // stacks one charge per activation). A partial redirect (more
            // damage than charges) redirects the full amount and spends the
            // shield: splitting one event across target and owner would take
            // two events, and the LEA scope keeps `remaining` at 1.
            const ownerId = findPermanent(state, sh.targetInstanceId)!.ownerId;
            const left = sh.remaining - event.amount;
            return {
                event: { ...event, target: { type: "player", id: ownerId } },
                kept: left > 0 ? { ...sh, remaining: left } : undefined,
            };
        }
        case "reflect-to-source-controller": {
            // Eye for an Eye (CR 614): the damage to the chosen player is NOT
            // reduced — it proceeds unchanged. Additionally, deal an equal
            // amount to the source's controller, applied as a raw life
            // adjustment + tally rather than re-entering the full damage
            // pipeline. CR 119.3 — this reflected damage causes life loss;
            // LIFE_LOST is emitted so "whenever you lose life" triggers fire.
            const reflectTo = event.sourceControllerId;
            emitLifeLost(
                state,
                reflectTo,
                reduceLifeFromDamage(state, reflectTo, event.amount),
                true
            );
            bumpDamageDealtToPlayer(state, reflectTo, event.amount);
            return {
                event,
                kept:
                    sh.remaining - 1 > 0
                        ? { ...sh, remaining: sh.remaining - 1 }
                        : undefined,
            };
        }
        case "from-source-to-permanent-redirect": {
            // Jade Monolith / Mirrorwood Treefolk (CR 614.9): redirect damage
            // to the chosen destination — a player or a permanent. The "next
            // time" is spent whether or not the redirect actually landed
            // (charges decrement per match). CR 510.2 — the rest of a
            // simultaneous batch is the same "time": the spend is recorded so
            // later events of the batch are redirected too, and their charge
            // is not taken again.
            if (batch !== undefined) batch.spentRedirects.push(sh);
            let kept: DamageRedirection | undefined;
            if (sh.remaining - 1 > 0) {
                const rest = { ...sh, remaining: sh.remaining - 1 };
                batch?.charged.add(rest);
                kept = rest;
            }
            return {
                event: redirectToShieldDestination(state, sh, event),
                kept,
            };
        }
        case "next-n-to-recipient-redirect": {
            // The budget is DAMAGE POINTS, not a charge (CR 615.7's vocabulary
            // on the prevention side, which this mirrors): an event bigger
            // than what is left splits. The redirected half rides the
            // returned event, so it goes through the caller's whole CR 615 →
            // protection → application pipeline against the NEW recipient;
            // the remainder is handed back through `residualOut` for the
            // caller to deal to the original one.
            const moved = Math.min(event.amount, sh.remaining);
            const residual = event.amount - moved;
            if (residual > 0) {
                // Fail CLOSED rather than silently losing the remainder: a
                // caller that does not pass the accumulator is a damage path
                // that would deal `moved` and drop `residual`, with no error
                // and no type complaint. A LIST, not one slot, because a
                // second shield keyed on this shield's DESTINATION can split
                // the moved half again and the two remainders land on
                // different recipients.
                if (residualOut === undefined)
                    throw new Error(
                        "applyTransientDamageRedirections: a recipient-keyed redirect split the event but the caller passed no `residualOut` — the remainder has nowhere to go (CR 614.9)"
                    );
                residualOut.residuals.push({
                    target: event.target,
                    amount: residual,
                });
            }
            return {
                event: { ...event, target: sh.redirectTo, amount: moved },
                kept:
                    sh.remaining - moved > 0
                        ? { ...sh, remaining: sh.remaining - moved }
                        : undefined,
            };
        }
    }
}

/** CR 616.1e — applies the transient damage entry at `slot` alone to
 *  `event`, as the affected player's pick in the replacement-order loop: the
 *  store is written back (the entry used up, or its decremented copy in its
 *  place), the copy is kept out of the downstream walk for this event
 *  (CR 614.5, `ctx.spent`), and a life gain runs after the writeback.
 *  Returns the event left, or null when it is replaced whole. */
function applyDamageRedirectionAt(
    state: GameState,
    slot: number,
    event: DamageReplacementEvent,
    ctx: DamageLoopContext
): DamageReplacementEvent | null {
    const shields = state.damageRedirections ?? [];
    const sh = shields[slot];
    if (sh === undefined) return event;
    const step = stepDamageRedirection(
        state,
        sh,
        event,
        ctx.residualOut,
        ctx.batch
    );
    if (step === undefined) return event;
    ctx.spent.add(sh);
    const replacement = step.kept === undefined ? [] : [step.kept];
    if (step.kept !== undefined) ctx.spent.add(step.kept);
    const next = shields
        .slice(0, slot)
        .concat(replacement, shields.slice(slot + 1));
    state.damageRedirections = next.length > 0 ? next : undefined;
    if (step.lifeGain !== undefined)
        gainLifeEmitting(state, step.lifeGain.playerId, step.lifeGain.amount);
    return step.event;
}

export function applyLifeChangeReplacements(
    state: GameState,
    event: LifeChangeReplacementEvent
): LifeChangeReplacementEvent | null {
    const kind = event.kind === "lifegain" ? "lifegain" : "lifeloss";
    const result = applyReplacementsLoop(state, kind, event);
    return result === null ? null : (result as LifeChangeReplacementEvent);
}

/** CR 120.4c — runs the replacement effects that interact with the RESULT of
 *  damage dealt to a player (the life loss of CR 120.3a), after prevention.
 *  Returns the possibly-rewritten loss, or null if consumed. */
export function applyDamageLifeLossReplacements(
    state: GameState,
    event: DamageLifeLossReplacementEvent
): DamageLifeLossReplacementEvent | null {
    const result = applyReplacementsLoop(state, "damage-lifeloss", event);
    return result === null ? null : (result as DamageLifeLossReplacementEvent);
}

export function applyDiscardReplacements(
    state: GameState,
    event: DiscardReplacementEvent
): DiscardReplacementEvent | null {
    const result = applyReplacementsLoop(state, "discard", event);
    return result === null ? null : (result as DiscardReplacementEvent);
}

export function applyLoseGameReplacements(
    state: GameState,
    event: LoseGameReplacementEvent
): LoseGameReplacementEvent | null {
    const result = applyReplacementsLoop(state, "lose-game", event);
    return result === null ? null : (result as LoseGameReplacementEvent);
}

/** CR 614.1 + CR 704.5 — whether `playerId`, meeting the loss condition
 *  `reason` names, does lose: false when a replacement consumes that loss
 *  ("You don't lose the game for having 0 or less life"). */
export function lossApplies(
    state: GameState,
    playerId: string,
    reason: LoseGameReplacementEvent["reason"]
): boolean {
    return (
        applyLoseGameReplacements(state, {
            kind: "lose-game",
            playerId,
            reason,
        }) !== null
    );
}

/** Runs CR 614 graveyard-bound replacements (issue #1145) — "if a card
 *  would be put into a/your/an opponent's graveyard from anywhere, exile it
 *  instead" (Yawgmoth's Will, Dauthi Voidwalker). Unlike `destroy`/`discard`
 *  this event never fully cancels: a card entering a graveyard always ends
 *  up somewhere, so a matching replacement rewrites `event.destination` to
 *  `"exile"` (and optionally `event.tagCounters`) rather than returning
 *  `{kind:"consumed"}`. Always returns a non-null event; the `?? event`
 *  fallback only guards a replacement author misusing `"consumed"` (a
 *  contract violation caught by validation/tests, not expected at runtime).
 *  The turn-scoped grants (Yawgmoth's Will) are candidates of the same set,
 *  ranked after the continuous replacements (CR 616.1). */
export function applyGraveyardBoundReplacements(
    state: GameState,
    event: GraveyardBoundReplacementEvent,
    departing?: CardInstanceState
): GraveyardBoundReplacementEvent {
    const result = applyReplacementsLoop(
        state,
        "graveyard-bound",
        event,
        NO_DAMAGE_LOCKS,
        departing
    );
    return (result as GraveyardBoundReplacementEvent | null) ?? event;
}

/** CR 105.2 — the colours of the object a graveyard-bound event names, read
 *  where it still sits (a dying permanent is still on the battlefield, so its
 *  layer-5 colours apply) or off the lifted `departing` instance. */
function graveyardBoundColors(
    state: GameState,
    cardInstanceId: string,
    departing: CardInstanceState | undefined
): Color[] {
    const card = findCardInstanceAnywhere(state, cardInstanceId) ?? departing;
    return card ? STATIC_EFFECT_CTX.getColors(card) : [];
}

/** Convenience wrapper around `applyGraveyardBoundReplacements` for the
 *  zone-change chokepoints (mill, discard-resolution, SBA/sacrifice/destroy
 *  death path, spell resolution/countering) that only need the resolved
 *  destination + any counters to stamp, not the full event shape. */
export function graveyardDestinationFor(
    state: GameState,
    cardInstanceId: string,
    ownerId: string,
    fromZone: GraveyardBoundReplacementEvent["fromZone"],
    /** The card when its caller already lifted it out of every zone array
     *  (a spell popped off the stack before it is countered). */
    departing?: CardInstanceState
): GraveyardRedirect {
    const card = findCardInstanceAnywhere(state, cardInstanceId) ?? departing;
    const result = applyGraveyardBoundReplacements(
        state,
        {
            kind: "graveyard-bound",
            cardInstanceId,
            ownerId,
            // CR 108.4a — only a permanent or a spell has a controller; a card
            // in any other zone answers with its owner.
            controllerId:
                card !== undefined &&
                (fromZone === "battlefield" || fromZone === "stack")
                    ? card.controllerId
                    : ownerId,
            ...(card?.isToken === true ? { isToken: true } : {}),
            fromZone,
            colors: graveyardBoundColors(state, cardInstanceId, departing),
            destination: "graveyard",
        },
        departing
    );

    // CR 701.20a — a redirect whose text reveals the card announces it to
    // every player, from whatever zone and whether or not a stack item is
    // resolving (a hidden origin → hidden library would otherwise leak nothing).
    if (result.revealed === true) {
        const cardId = (
            (findCardInstanceAnywhere(state, cardInstanceId) ?? departing)
                ?.card as { id?: string } | undefined
        )?.id;
        if (cardId) {
            enqueuePublicRevealNotice(state, {
                idPrefix: `graveyard-redirect:${cardInstanceId}`,
                source: cardId,
                kind: "reveal",
                cards: [{ instanceId: cardInstanceId, cardId }],
                retained: true,
            });
        }
    }
    return {
        destination: result.destination,
        tagCounters: result.tagCounters,
        ...(result.destination === "exile" &&
        result.exiledWithSourceId !== undefined
            ? { exiledWithSourceId: result.exiledWithSourceId }
            : {}),
    };
}

/** What a settled graveyard-bound event leaves the moving card with: where it
 *  lands, and the marks it carries there ({@link applyGraveyardRedirectStamp}). */
export interface GraveyardRedirect {
    destination: "graveyard" | "exile" | "library";
    tagCounters?: Record<string, number>;
    /** CR 607.2b — the replacing permanent the exiled card is linked to. */
    exiledWithSourceId?: string;
}

/** Everything a graveyard-bound replacement marks a redirected card with, put
 *  on it once it has landed: its counters (Dauthi Voidwalker's void counter)
 *  and, CR 607.2b, the link to the permanent whose replacement exiled it
 *  (`exiledBySourceId`, Valgavoth, Terror Eater). The ONE stamp every
 *  zone-change chokepoint that consults `graveyardDestinationFor` applies, so
 *  no path can exile a card and drop its link. A no-op for a card that went
 *  to the graveyard. */
export function applyGraveyardRedirectStamp(
    card: CardInstanceState,
    redirect: Pick<GraveyardRedirect, "tagCounters" | "exiledWithSourceId">
): void {
    applyGraveyardRedirectCounters(card, redirect.tagCounters);
    // `graveyardDestinationFor` sets the link only on an exile redirect.
    if (redirect.exiledWithSourceId !== undefined) {
        card.exiledBySourceId = redirect.exiledWithSourceId;
    }
}

/** Stamps `tagCounters` (Dauthi Voidwalker's void counter) onto a card that
 *  a graveyard-bound replacement redirected away from the graveyard. No-op
 *  when there's nothing to tag. */
export function applyGraveyardRedirectCounters(
    card: CardInstanceState,
    tagCounters: Record<string, number> | undefined
): void {
    if (!tagCounters) return;
    const counters: Record<string, number> = { ...(card.counters ?? {}) };
    const entries2 = Object.entries(tagCounters);
    for (let i = 0; i < entries2.length; i++) {
        const [type, count] = entries2[i];
        if (count <= 0) continue;
        counters[type] = (counters[type] ?? 0) + count;
    }
    if (Object.keys(counters).length > 0) card.counters = counters;
}

/** Runs CR 614 enters-the-battlefield replacements (issue #1148) — "If a
 *  nontoken creature would enter and it wasn't cast, exile it instead"
 *  (Containment Priest). Like `applyGraveyardBoundReplacements`, this event
 *  never fully cancels: a permanent that would enter always ends up
 *  somewhere, so a matching replacement rewrites `event.destination` to
 *  `"exile"` rather than returning `{kind:"consumed"}`. Always returns a
 *  non-null event; the `?? event` fallback only guards a replacement author
 *  misusing `"consumed"` on this event kind (a contract violation caught by
 *  validation/tests, not expected at runtime). */
export function applyEnterBattlefieldReplacements(
    state: GameState,
    event: EntersBattlefieldReplacementEvent
): EntersBattlefieldReplacementEvent {
    const result = applyReplacementsLoop(state, "enters-battlefield", event);
    return (result as EntersBattlefieldReplacementEvent | null) ?? event;
}

/** Runs CR 614 token-creation replacements (issue #3230) — "If one or more
 *  tokens would be created under your control, twice that many of those tokens
 *  are created instead" (Elspeth, Storm Slayer; the Doubling Season / Parallel
 *  Lives / Anointed Procession family).
 *
 *  Called from the single token chokepoint, `createTokenPermanents`
 *  (`gre/state.ts`), BEFORE its per-token loop — CR 616.1g: creating a token
 *  contains the token's entry as a sub-event, and the containing event's
 *  replacement is chosen first (the rule's own worked example is this family
 *  plus a token copy of Voice of All).
 *
 *  ORDER WHEN SEVERAL APPLY (CR 616.1). Inside a unit of work the player the
 *  tokens would be created under picks when the order can change the count
 *  (`isOutcomeChoiceOwed`): two multipliers commute (two doublers give 4
 *  either way, CR 614.5's own example) and raise nothing; an additive member
 *  beside a multiplier does not commute. Otherwise the conservative order
 *  holds — APNAP from the active player, then battlefield-declaration order.
 *
 *  Never returns null. "No tokens" is `count: 0`, so a `{ kind: "consumed" }`
 *  from a replacement author is a contract violation, not a shape to
 *  interpret — the `?? event` below is that guard, not an expected path. */
export function applyTokenCreatedReplacements(
    state: GameState,
    event: TokenCreatedReplacementEvent
): TokenCreatedReplacementEvent {
    const result = applyReplacementsLoop(state, "token-created", event);
    return (result as TokenCreatedReplacementEvent | null) ?? event;
}

/** Runs CR 614 counter-placement replacements (issue #3230) — "If one or more
 *  +1/+1 counters would be put on a creature you control, that many plus one
 *  +1/+1 counters are put on it instead" (Michelangelo, Weirdness to 11; the
 *  Hardened Scales / Corpsejack Menace / Winding Constrictor family).
 *
 *  Called from BOTH counter-placement seams — `addCounterToCard` (the shared
 *  low-level mutator every effect, keyword action and damage form goes through)
 *  and `applyEntersWithCounters` (the CR 614.1c "enters with N counters"
 *  declaration, which writes `card.counters` directly and so cannot route
 *  through the mutator). Two call sites, ONE replacement seam: the discovery,
 *  the CR 614.5 one-shot bookkeeping and the ordering all live here, so the two
 *  seams cannot answer differently.
 *
 *  ORDER WHEN SEVERAL APPLY (CR 616.1): Michelangelo's "+1" and a doubler do
 *  not commute (1 → (1+1)×2 = 4 vs 1 → 1×2+1 = 3). Inside a unit of work the
 *  affected permanent's controller picks when the order can change the count
 *  (`isOutcomeChoiceOwed`); otherwise the conservative order holds — APNAP
 *  from the active player, then battlefield-declaration order.
 *
 *  Never returns null, for the same reason the token twin does not. */
export function applyCounterPlacedReplacements(
    state: GameState,
    event: CounterPlacedReplacementEvent
): CounterPlacedReplacementEvent {
    const result = applyReplacementsLoop(state, "counter-placed", event);
    return (result as CounterPlacedReplacementEvent | null) ?? event;
}

/** ADR 0100 D1 — what the CR 614 entry chokepoint answers. It used to answer
 *  "which zone"; it now answers "what happens next":
 *  - `"enter"` — nothing replaces the entry, the caller runs its entry tail;
 *  - `"exile"` — a CR 614 replacement redirected the permanent (Containment
 *    Priest); it never enters and the caller bins it;
 *  - `{ asEnters }` — the permanent owes one or more CR 614.1c / 614.12a
 *    "as it enters" choices, which must be answered BEFORE it enters. The
 *    caller parks it off every zone (`stageAsEntersEntry`) and returns; the
 *    entry resumes from the as-enters finalize (ADR 0100 D5). */
export type EntryVerdict =
    | "enter"
    | "exile"
    | { asEnters: readonly AsEntersChoice[] };

/** Convenience wrapper around `applyEnterBattlefieldReplacements` for the
 *  zone-change chokepoints (cast-resolution `finalizeSpellResolution`,
 *  reanimation/tutor/hand-cheat via `stageReanimatedOnBattlefield`, token
 *  creation via `createToken`) that only need the resolved verdict, not the
 *  full event shape.
 *
 *  ADR 0100 D1 — this function has EXACTLY THREE callers, one per census row
 *  A/B/C, and gains none: an entry path that skipped it would already miss the
 *  Containment Priest replacement (#1148), so the same invariant that keeps
 *  CR 614 honest keeps the as-enters choice point honest. The caller count is
 *  asserted structurally by
 *  `convex/gre/__tests__/entersBattlefieldReplacement.test.ts`.
 *
 *  `declaredEntersWith` lets a caller that holds the entering object's
 *  declaration directly (token creation, whose `TokenSpec` is not a printed
 *  `CardDefinition`) supply it; every other caller leaves it undefined and the
 *  clause is read off the definition the instance currently presents — which is
 *  the copied definition after a mid-resolution `becomeCopyOf` (CR 707.2).
 *  `asEntersResolved` is set by the RESUME path (`runStagedEntryTail`) so a
 *  re-entered entry tail does not park a second time on choices it has already
 *  answered. */
export function enterBattlefieldDestinationFor(
    state: GameState,
    card: {
        id: string;
        ownerId: string;
        types: ReadonlyArray<CardType>;
        card?: unknown;
    },
    controllerId: string,
    isToken: boolean,
    wasCast: boolean,
    opts?: {
        declaredEntersWith?: { asEnters?: AsEntersChoice[] };
        asEntersResolved?: boolean;
    }
): EntryVerdict {
    // CR 614.1c — the "as it enters" clause is a copiable value read off the
    // definition the object PRESENTS (`card.card.id`), not off its printed
    // identity, so a Clone that copied during its own resolution owes the
    // copied card's choices (CR 707.2).
    const declared = opts?.declaredEntersWith?.asEnters;
    const presentedId = (card.card as { id?: string } | undefined)?.id;
    const fromDefinition = presentedId
        ? tryGetDefinition(presentedId)?.entersWith?.asEnters
        : undefined;
    const asEnters = opts?.asEntersResolved
        ? undefined
        : (declared ?? fromDefinition);
    // CR 616.1c — an effect making the object enter as a copy must be chosen
    // before every other entry replacement, and CR 614.12 has those read the
    // object as the copy would exist. So an entry owing a copy choice parks
    // before the CR 614 replacements are consulted; they run on the resume
    // (`asEntersResolved`), against the copied characteristics. A token's
    // resume (`finishTokenEntry`) never re-enters this chokepoint, so a token
    // still meets the replacements before it parks.
    if (!isToken && asEnters?.some((c) => c.kind === "copy"))
        return { asEnters: asEnters.slice() };
    const result = applyEnterBattlefieldReplacements(state, {
        kind: "enters-battlefield",
        cardInstanceId: card.id,
        ownerId: card.ownerId,
        controllerId,
        isToken,
        wasCast,
        types: card.types,
        destination: "battlefield",
    });
    if (result.destination === "exile") return "exile";
    if (asEnters && asEnters.length > 0) return { asEnters: asEnters.slice() };
    return "enter";
}

/** Public helper for resolving a damage source's identity at the moment a
 *  damage event is emitted. Used by `dealDamage` and combat damage paths to
 *  populate `DamageReplacementEvent.sourceColors / sourceTypes /
 *  sourceStaticAbilities` so source-filtering replacements (Veteran
 *  Bodyguard's "except damage from sources with flying") can read them, and
 *  by `DAMAGE_DEALT` event emitters for last-known-information snapshots
 *  consumed by damage trigger factories (CR 603.10). */
/** CardDefinition id of Ghostly Flame (ICE). While it is on the battlefield,
 *  every black and/or red source of damage is treated as colourless for damage
 *  purposes (CR 119.4 / 614). The override is applied inside
 *  `describeDamageSource`, the single point every damage site reads source
 *  colours from. */
const GHOSTLY_FLAME_ID = "6314344b-6493-4142-9c76-da9b90b8d3e1";

/** True if any player controls Ghostly Flame (the colour override exists only
 *  while the enchantment does, CR 614). */
function hasGhostlyFlameInPlay(state: GameState): boolean {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if ((card.card as { id?: string }).id === GHOSTLY_FLAME_ID) {
                return true;
            }
        }
    }
    return false;
}

/** Applies Ghostly Flame's "black and/or red sources of damage are colourless"
 *  override (CR 614): a source whose colours include black or red becomes a
 *  colourless source of damage (empty colour set) while Ghostly Flame is in
 *  play. Other colours / colourless sources are unaffected. */
function applyGhostlyFlameColorOverride(
    state: GameState,
    colors: ReadonlyArray<Color>
): ReadonlyArray<Color> {
    if (colors.length === 0) return colors;
    if (!colors.includes("B") && !colors.includes("R")) return colors;
    if (!hasGhostlyFlameInPlay(state)) return colors;
    return [];
}

export function describeDamageSource(
    state: GameState,
    sourceInstanceId: string
): {
    colors: ReadonlyArray<Color>;
    types: ReadonlyArray<CardType>;
    subtypes: ReadonlyArray<string>;
    staticAbilities: ReadonlyArray<string>;
} {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if (card.id !== sourceInstanceId) continue;
            const cardId = (card.card as { id?: string }).id;
            const def = cardId ? tryGetDefinition(cardId) : null;
            const rawColors = def ? getCardColors(def) : [];
            return {
                colors: applyGhostlyFlameColorOverride(state, rawColors),
                types: card.types,
                subtypes: card.subtypes,
                staticAbilities: card.staticAbilities,
            };
        }
    }
    const stackItem = state.stack.find((s) => s.id === sourceInstanceId);
    if (stackItem) {
        const cardId = (stackItem.card as { id?: string }).id;
        const def = cardId ? tryGetDefinition(cardId) : null;
        const rawColors = def ? getCardColors(def) : [];
        return {
            colors: applyGhostlyFlameColorOverride(state, rawColors),
            types: stackItem.types,
            subtypes: stackItem.subtypes,
            staticAbilities: stackItem.staticAbilities,
        };
    }
    // CR 608.2h — a source dealing damage from outside both zones (a
    // CR 615.5 prevention rider's spell, long resolved) is its last known
    // information.
    const lki = state.damageSourceLki?.[sourceInstanceId];
    if (lki) {
        const def = lki.cardId ? tryGetDefinition(lki.cardId) : null;
        const rawColors = def ? getCardColors(def) : [];
        return {
            colors: applyGhostlyFlameColorOverride(state, rawColors),
            types: lki.types,
            subtypes: lki.subtypes,
            staticAbilities: lki.staticAbilities,
        };
    }
    return { colors: [], types: [], subtypes: [], staticAbilities: [] };
}
