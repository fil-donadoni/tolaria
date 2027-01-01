// Kicker cost system (CR 702.33 Kicker / CR 702.33e Multikicker, ADR 0079).
//
// A Kicker is an OPTIONAL ADDITIONAL cost (CR 601.2f / 702.33a): it is paid ON
// TOP of the spell's printed cost, unlike an alternative cost (CR 118.9) which
// REPLACES it. That distinction is why this module shares the alternative cost's
// LEG vocabulary (`CostLegs`) but none of its SELECTION helpers — routing a
// Kicker through `getAlternativeCost`/`affordableAlternativeCosts` would make
// paying a Kicker mutually exclusive with paying the card's real cost, which is
// exactly backwards.
//
// Two things this module is the single authority on:
//
//  1. **Plurality.** A card declares `kickers: KickerCost[]` — "Kicker {A}
//     and/or {B}" (the Planeshift Battlemage cycle) is two INDEPENDENTLY payable
//     Kickers on one spell, each with its own intervening-if ETB trigger. Which
//     ones the caster paid is recorded PER ID (`KickerPayments`), never as a bare
//     total: a total can say how many times *a* Kicker was paid but never WHICH
//     of two. Multikicker (CR 702.33e) is therefore a property of ONE Kicker
//     (`KickerCost.multi`), not of the card.
//  2. **The derived total.** `totalKickerCount` is the ONLY way a total is
//     obtained — it is never an independently writable field, so the total and
//     the per-id record cannot drift. Every consumer that only wants a total
//     (`{ kickerCount: true }`, `entersWith.counters` count `"kicker"`, the bot
//     valuers) reads it through here.
import type {
    AdditionalCostKeyword,
    CardDefinition,
    CardType,
    CastCostLegs,
    Color,
    CostLegs,
    KickerCost,
    SpellKickedEvent,
    TargetRequirement,
} from "../cards/types";
import type { CardInstanceState, GameState, PlayerState } from "./state";
import { normalizeManaCost } from "./state";
import { STATIC_EFFECT_CTX } from "./layers";
import { splicedCardIdsOfEntries } from "./splice";
import { targetsAnnounceableTogether } from "./targetFilters";
import {
    autoResolveFungible,
    type SacrificeRequirement,
    type SacrificeSelection,
} from "./sacrificeChoice";
import {
    buildCostLegsPermanentChoice,
    buildCostLegsHandChoice,
    canPayHandCost,
    withAnnouncedX,
    canAffordCostLegsPermanents,
} from "./alternativeCost";
import type { PendingCast } from "./state/declarations";
import {
    canCollectEvidence,
    withCollectEvidenceExile,
} from "./collectEvidence";

/** CR 702.33 — how many times each of a spell's Kickers was paid as it was cast,
 *  keyed by `KickerCost.id`. An absent/0 entry means that Kicker was not paid.
 *  Snapshotted on the resulting `StackItem` at cast commit and read at
 *  resolution. The SINGLE source of truth for "was this kicked" — every total is
 *  derived from it (`totalKickerCount`), never stored beside it (ADR 0079). */
export type KickerPayments = Record<string, number>;

/** CR 702.33d (ADR 0085) — what each {@link AdditionalCostKeyword} in the
 *  family MEANS, as an exhaustive table.
 *
 *  A `Record` over the closed union, deliberately: adding a keyword is a
 *  COMPILE ERROR until this table states its kicked-ness. There is no default
 *  in either direction because both defaults are wrong somewhere — a deny-list
 *  fails OPEN on the next member, an allow-list keyed on the literal name
 *  `"kicker"` fails on **Sticker kicker** (CR 702.33h: it MEANS "Kicker
 *  [cost]", so a sticker-kicked spell genuinely IS kicked).
 *
 *  - `countsAsKicked` — CR 702.33d: does declaring the intention to pay this
 *    cost make the spell "kicked"? The ONE axis every kicked-ness reader
 *    depends on, applied at the WRITE (see
 *    {@link additionalCostPaymentSnapshot}) so no reader has to.
 *  - `gatesTargets` — does paying an entry with this keyword change which
 *    targets the cast announces? CR 702.33g says so for a kicked spell and CR
 *    702.174m for a spell whose gift was promised ("the spell's controller
 *    chooses those targets only if the gift was promised"). Wider than
 *    `countsAsKicked`: a promised gift is not a kick (CR 702.33d), yet it opens
 *    the same two announcement encodings. Read by {@link targetGatePaid}.
 *  - `requiresTrigger` — does the keyword's own CR text pair the cost half with
 *    a twin TRIGGER that must ship with it? CR 702.175a gives offspring one
 *    ("When this permanent enters, if its offspring cost was paid, create a
 *    token that's a copy of it, except it's 1/1"); CR 702.33a gives kicker
 *    none. Read by the catalogue guard that refuses to let one half ship alone.
 *    `"on-permanent"` — CR 702.174b gives gift a twin trigger only on a
 *    permanent card; on an instant or sorcery the second ability is a spell
 *    ability, the first of the spell's effects (CR 702.174j).
 *  - `castCopyTrigger` — is that twin the engine's synthesized CAST-COPY
 *    trigger (ADR 0052) rather than one the card authors in
 *    `triggeredAbilities`? CR 702.56a gives replicate exactly that: "copy it
 *    for each time its replicate cost was paid". Load-bearing, not a guard
 *    exemption: `collectCastTriggers` (`gre/state.ts`) reads THIS flag to put
 *    one cast-copy trigger per paid entry on the stack, and the catalogue
 *    guard therefore demands no card-authored trigger for it. Implies
 *    `requiresTrigger`, asserted in `additionalCostKeywords.test.ts`.
 *  - `allowsMulti` — may an entry with this keyword set {@link KickerCost.multi}
 *    (CR 702.33c "any number of times")? Kicker may — that IS Multikicker,
 *    which CR 702.33c defines as a kicker cost rather than a separate identity.
 *    CR 702.175a has no such clause for offspring, so it may not; enforced at
 *    announcement by {@link resolveKickerPayments}.
 *  - `printedLabel` — the WORD the keyword prints as, per repetition form, or
 *    undefined for a form this keyword never prints in (issue #3220). The
 *    label is a property of the KEYWORD, not of `multi`: "Multikicker" is
 *    what a REPEATABLE kicker prints (CR 702.33c), but a repeatable squad
 *    prints "Squad" and a squad entry that is not repeatable does not exist
 *    at all (CR 702.157a folds "any number of times" into the keyword). One
 *    table so the catalogue guard that compares a `description` against its
 *    own cost (`kickerDeclarations.test.ts` — the Everflowing Chalice class,
 *    issue #962) and any future renderer read the same answer instead of
 *    each branching on `multi`. `repeated` present ⟺ `allowsMulti`, asserted
 *    in `additionalCostKeywords.test.ts` so the two cannot drift.
 *  - `countFromModes` — is the payment count DERIVED from the announced mode
 *    list rather than chosen by the caster? `"per-extra-mode"` is escalate
 *    (CR 702.120a: "for each mode you choose beyond the first … you pay an
 *    additional [cost]"); `"per-chosen-mode"` is spree (CR 702.172a: "pay the
 *    costs associated with those modes"), whose entries each name their mode
 *    ({@link KickerCost.forMode}). Such an entry is never a toggle: the caster
 *    names the modes and {@link withModeDerivedPayments} writes the count, so
 *    the client's dialog ({@link isCasterChosenCostEntry}) and the Bot's kicker
 *    axis ({@link enumerateKickerVariants}) both leave it out. */
export const ADDITIONAL_COST_KEYWORDS: Record<
    AdditionalCostKeyword,
    {
        countsAsKicked: boolean;
        gatesTargets: boolean;
        requiresTrigger: boolean | "on-permanent";
        castCopyTrigger: boolean;
        allowsMulti: boolean;
        printedLabel: { single?: string; repeated?: string };
        countFromModes: false | "per-extra-mode" | "per-chosen-mode";
    }
> = {
    // CR 702.33a/d — the original, and the only identity "kicked" is defined
    // over. CR 702.33c folds Multikicker in here rather than beside it, which
    // is why this is the one row whose two repetition forms print DIFFERENT
    // words.
    kicker: {
        countsAsKicked: true,
        gatesTargets: true,
        requiresTrigger: false,
        castCopyTrigger: false,
        allowsMulti: true,
        printedLabel: { single: "Kicker", repeated: "Multikicker" },
        countFromModes: false,
    },
    // CR 702.175a — same cost half word for word, a DIFFERENT consequence, and
    // never "kicked". Its twin trigger is what issue #2079 ships; until then
    // no shipped card may declare it (`additionalCostKeywords.test.ts`).
    offspring: {
        countsAsKicked: false,
        gatesTargets: false,
        requiresTrigger: true,
        castCopyTrigger: false,
        allowsMulti: false,
        printedLabel: { single: "Offspring" },
        countFromModes: false,
    },
    // CR 702.157a (issue #3220) — the family's third member, and the first to
    // set BOTH repeatability flags: "you may pay [cost] any number of times"
    // is the same clause Multikicker rides (CR 702.33c, reworded but not
    // redefined), read here through `KickerCost.multi`, and the twin
    // "create a token that's a copy of it for each time its squad cost was
    // paid" is a real triggered ability the card must ship. Never kicked —
    // CR 702.33d defines "kicked" over KICKER costs alone, so a squad payment
    // lands in `unkickedCostPayments` and is invisible to `wasKicked`, the
    // `count: "kicker"` ETB tally, `{ kickerCount: true }`, the kicked
    // target-requirement swap and the client's `spellWasKicked` filter, while
    // `{ additionalCostPaid: "squad" }` still reads it. CR 702.157b (each
    // instance paid and triggered separately) is the per-id record's own
    // shape — the count is keyed by `KickerCost.id`, never by keyword.
    squad: {
        countsAsKicked: false,
        gatesTargets: false,
        requiresTrigger: true,
        castCopyTrigger: false,
        allowsMulti: true,
        // CR 702.157a — "any number of times" is part of the keyword's own
        // definition, so a squad entry only ever exists in the REPEATED form
        // and prints the same word in it: there is no "Multisquad", and a
        // `multi`-less squad entry is a mis-declared card with no printed
        // form at all, which is exactly what an absent `single` says.
        printedLabel: { repeated: "Squad" },
        countFromModes: false,
    },
    // CR 702.56a/b (issue #2100) — repeatable like Multikicker, never
    // "kicked": the payment count buys COPIES, not a bigger effect, so a
    // merely-replicated spell must not answer to "counter target spell if it
    // was kicked". Its twin is the synthesized cast-copy trigger ("copy it for
    // each time its replicate cost was paid"), the same mechanism Storm uses
    // with a different count provider (ADR 0052). CR 702.56b (each instance
    // paid and triggered separately) is again the per-id record's own shape.
    replicate: {
        countsAsKicked: false,
        gatesTargets: false,
        requiresTrigger: true,
        castCopyTrigger: true,
        allowsMulti: true,
        // CR 702.56a — "any number of times" is in the keyword's definition,
        // exactly as for squad: only the repeated form exists.
        printedLabel: { repeated: "Replicate" },
        countFromModes: false,
    },
    // CR 702.47a/b (issue #2394) — the first member whose entries are
    // SYNTHESIZED rather than declared: the cost prices a card revealed from
    // HAND, so `gre/splice.ts` builds one entry per splice-eligible hand card
    // at every cast of a matching-subtype spell and no `CardDefinition.kickers`
    // array ever contains one. Never "kicked" (CR 702.33d is kicker costs
    // only), no twin trigger — CR 702.47c's consequence is a TEXT CHANGE on the
    // spell, applied at resolution by merging the revealed card's own Effect
    // Script in — and never repeatable: CR 702.47b, "You can't splice any one
    // card onto the same spell more than once", which `allowsMulti: false`
    // makes `resolveKickerPayments` reject at announcement.
    splice: {
        countsAsKicked: false,
        gatesTargets: false,
        requiresTrigger: false,
        castCopyTrigger: false,
        allowsMulti: false,
        printedLabel: { single: "Splice" },
        countFromModes: false,
    },
    // CR 702.120a (issue #2267) — "For each mode you choose beyond the first
    // as you cast this spell, you pay an additional [cost]." The cost half is
    // this family's verbatim (any leg kind: Collective Brutality's discard,
    // Collective Defiance's mana), so it rides the same `kickers[]` entry,
    // folds and pickers. What differs is WHO sets the count: the mode list
    // does, so `countFromModes` makes `withModeDerivedPayments` write it
    // and keeps it out of every caster-chosen axis. Never "kicked" (CR 702.33d
    // is kicker costs only), no twin trigger, and no "any number of times"
    // clause — so `allowsMulti: false`, and the derived count is admitted by
    // `resolveKickerPayments` on the row flag instead.
    escalate: {
        countsAsKicked: false,
        gatesTargets: false,
        requiresTrigger: false,
        castCopyTrigger: false,
        allowsMulti: false,
        printedLabel: { single: "Escalate" },
        countFromModes: "per-extra-mode",
    },
    // CR 702.172a — "Choose one or more modes. As an additional cost to cast
    // this spell, pay the costs associated with those modes." One entry per
    // mode, each owed exactly when its mode is chosen; the head's "one or more"
    // is the list's own `ModeSelection`. Never "kicked" (CR 702.33d is kicker
    // costs only) and no twin trigger. CR 702.172b — each cost prints behind a
    // plus sign, not behind the keyword's name.
    spree: {
        countsAsKicked: false,
        gatesTargets: false,
        requiresTrigger: false,
        castCopyTrigger: false,
        allowsMulti: false,
        printedLabel: { single: "+" },
        countFromModes: "per-chosen-mode",
    },
    // CR 702.183a — "Choose one. As an additional cost to cast this spell, pay
    // the cost associated with that mode." Spree's per-mode cost half under a
    // mode list of exactly one (the head's "Choose one" is the absent
    // `ModeSelection`). Never "kicked" (CR 702.33d is kicker costs only) and no
    // twin trigger. Each cost prints between the mode's name and its effect.
    tiered: {
        countsAsKicked: false,
        gatesTargets: false,
        requiresTrigger: false,
        castCopyTrigger: false,
        allowsMulti: false,
        printedLabel: { single: "Tiered" },
        countFromModes: "per-chosen-mode",
    },
    // CR 702.78a/b (issue #4012) — an optional cost whose twin is the synthesized
    // cast-copy trigger, with no "any number of times" clause: each instance is
    // paid at most once, so the trigger's count is 1. Never "kicked": CR 702.33d
    // defines that over kicker costs alone.
    conspire: {
        countsAsKicked: false,
        gatesTargets: false,
        requiresTrigger: true,
        castCopyTrigger: true,
        allowsMulti: false,
        printedLabel: { single: "Conspire" },
        countFromModes: false,
    },
    // CR 701.59c (issue #7723) — "As an additional cost to cast this spell, you
    // may collect evidence N". The linked "if evidence was collected" ability
    // reads the entry's own payment record (`{ additionalCostPaid }`), so it
    // lands in `unkickedCostPayments`: never kicked (CR 702.33d), no twin
    // trigger of the keyword's own, and paid at most once.
    "collect-evidence": {
        countsAsKicked: false,
        gatesTargets: false,
        requiresTrigger: false,
        castCopyTrigger: false,
        allowsMulti: false,
        printedLabel: { single: "Collect evidence" },
        countFromModes: false,
    },
    // CR 702.174a — "As an additional cost to cast this spell, you may choose
    // an opponent": an optional cost with no legs, read back by "the gift was
    // promised" (CR 702.174k) through `{ additionalCostPaid }`.
    // Never kicked (CR 702.33d), paid at most once (no "any number of times"
    // clause). Its second ability is a twin trigger on a permanent only
    // (CR 702.174b); on an instant or sorcery it is the spell's first spell
    // ability (`giftSpellOps`, `cards/abilities/gift.ts`).
    gift: {
        countsAsKicked: false,
        gatesTargets: true,
        requiresTrigger: "on-permanent",
        castCopyTrigger: false,
        allowsMulti: false,
        printedLabel: { single: "Gift" },
        countFromModes: false,
    },
    // CR 702.166a/b — "As an additional cost to cast this spell, you may
    // sacrifice an artifact, enchantment, or token": one permanent leg, paid at
    // most once, read back as "bargained" through `{ additionalCostPaid }`.
    // Never "kicked": CR 702.33d defines that over kicker costs alone.
    //
    // A part that has its effect only if the spell was bargained chooses its
    // targets only then (CR 702.166d) — the gift's announcement gate, so
    // `gatesTargets`.
    bargain: {
        countsAsKicked: false,
        gatesTargets: true,
        requiresTrigger: false,
        castCopyTrigger: false,
        allowsMulti: false,
        printedLabel: { single: "Bargain" },
        countFromModes: false,
    },
    // CR 701.68a / 118.8b — "As an additional cost to cast this spell, you may
    // blight N": one optional entry whose blight leg the cast's permanent
    // picker pays, read back by "if this spell's additional cost was paid"
    // through `{ additionalCostPaid }`. Never "kicked" (CR 702.33d), no twin
    // trigger, paid at most once.
    blight: {
        countsAsKicked: false,
        gatesTargets: false,
        requiresTrigger: false,
        castCopyTrigger: false,
        allowsMulti: false,
        printedLabel: { single: "Blight" },
        countFromModes: false,
    },
};

/** CR 702.33c / 702.157a (issue #3220) — the word this cost entry PRINTS as,
 *  or undefined when the keyword has no printed form for that repetition
 *  (a `multi`-less squad; a repeatable offspring). The single authority for
 *  the label: "Multikicker" is not what `multi` means, it is what the KICKER
 *  keyword prints when repeatable, and reading it off {@link ADDITIONAL_COST_KEYWORDS}
 *  is what keeps the next member of the family from being mislabelled by a
 *  `multi ? … : …` ternary somewhere else. */
export function additionalCostPrintedLabel(
    kicker: Pick<KickerCost, "keyword" | "multi">
): string | undefined {
    const row = ADDITIONAL_COST_KEYWORDS[additionalCostKeywordOf(kicker)];
    return kicker.multi ? row.printedLabel.repeated : row.printedLabel.single;
}

/** CR 702.33a (ADR 0085) — the keyword identity of ONE cost entry. The SINGLE
 *  place the omitted-field default is applied: an entry that does not say which
 *  keyword it is, is a Kicker, which is what every entry in the catalogue was
 *  before the family existed. */
export function additionalCostKeywordOf(
    kicker: Pick<KickerCost, "keyword">
): AdditionalCostKeyword {
    return kicker.keyword ?? "kicker";
}

/** CR 702.33d — does paying THIS cost entry make the spell "kicked"? Answered
 *  only through {@link ADDITIONAL_COST_KEYWORDS}, never by comparing names. */
export function costEntryCountsAsKicked(
    kicker: Pick<KickerCost, "keyword">
): boolean {
    return ADDITIONAL_COST_KEYWORDS[additionalCostKeywordOf(kicker)]
        .countsAsKicked;
}

/** Which announced modes set THIS cost entry's payment count, or `false` when
 *  the caster chooses it. Answered only through
 *  {@link ADDITIONAL_COST_KEYWORDS}. */
function countFromModesOf(
    kicker: Pick<KickerCost, "keyword">
): false | "per-extra-mode" | "per-chosen-mode" {
    return ADDITIONAL_COST_KEYWORDS[additionalCostKeywordOf(kicker)]
        .countFromModes;
}

/** CR 702.120a (issue #2267) — is THIS entry owed once per mode chosen beyond
 *  the first (escalate)? */
export function isPaidPerExtraMode(
    kicker: Pick<KickerCost, "keyword">
): boolean {
    return countFromModesOf(kicker) === "per-extra-mode";
}

/** CR 702.172a — is THIS entry the cost associated with one mode (spree), owed
 *  exactly when that mode ({@link KickerCost.forMode}) is chosen? */
export function isPaidPerChosenMode(
    kicker: Pick<KickerCost, "keyword">
): boolean {
    return countFromModesOf(kicker) === "per-chosen-mode";
}

/** The cost entries the CASTER decides on — every entry but the ones whose
 *  count the mode list sets (CR 702.120a, CR 702.172a). The cast-cost dialog
 *  renders one control per entry this admits; a mode-derived entry is not a
 *  decision, so offering a toggle for it would let the caster announce a count
 *  the mode list then contradicts. */
export function isCasterChosenCostEntry(
    kicker: Pick<KickerCost, "keyword">
): boolean {
    return countFromModesOf(kicker) === false;
}

/** How many times the announced modes make the caster pay one mode-derived
 *  entry: once per mode beyond the first (CR 702.120a), or once per time the
 *  entry's own mode was chosen (CR 702.172a; CR 700.2d treats a repeated mode
 *  as appearing that many times). */
function modeDerivedCount(
    entry: Pick<KickerCost, "keyword" | "forMode">,
    chosenModeIds: readonly string[]
): number {
    return isPaidPerExtraMode(entry)
        ? Math.max(0, chosenModeIds.length - 1)
        : chosenModeIds.filter((id) => id === entry.forMode).length;
}

/** CR 601.2b — write every mode-derived entry's count
 *  ({@link modeDerivedCount}) into a requested payment record. These costs are
 *  announced in the SAME CR 601.2b step as the mode choice, so the count is
 *  known exactly when the modes are, and the caster never names it separately.
 *
 *  Throws when the request names a mode-derived entry with any OTHER count: a
 *  client or Bot that sends one disagreeing with its own mode list has
 *  announced an impossible cast. Sending none is the normal case. The result is
 *  still RAW — it goes through {@link resolveKickerPayments} like any requested
 *  record. Identity for a card with no mode-derived entry. */
export function withModeDerivedPayments(
    cardDef: Pick<CardDefinition, "kickers">,
    requested: KickerPayments | undefined,
    chosenModeIds: readonly string[]
): KickerPayments | undefined {
    const derived = (cardDef.kickers ?? []).filter(
        (k) => !isCasterChosenCostEntry(k)
    );
    if (derived.length === 0) return requested;
    const out: KickerPayments = { ...(requested ?? {}) };
    for (let i = 0; i < derived.length; i++) {
        const entry = derived[i];
        const owed = modeDerivedCount(entry, chosenModeIds);
        const sent = out[entry.id];
        if (sent !== undefined && sent !== 0 && sent !== owed) {
            throw new Error(
                isPaidPerExtraMode(entry)
                    ? "Escalate is paid once for each mode chosen beyond the first (CR 702.120a)"
                    : "A mode's additional cost is paid exactly when that mode is chosen (CR 702.172a)"
            );
        }
        if (owed > 0) out[entry.id] = owed;
        else delete out[entry.id];
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** CR 702.172a — whether every announcement of this spell owes at least one
 *  mode's cost, so the printed cost alone never casts it. */
export function owesChosenModeCost(
    cardDef: Pick<CardDefinition, "kickers"> | undefined | null
): boolean {
    return (cardDef?.kickers ?? []).some(isPaidPerChosenMode);
}

/** CR 601.2f — the mana the announced modes add to the total. Empty for a card
 *  with no mode-derived mana cost. */
export function modeDerivedManaCost(
    cardDef: Pick<CardDefinition, "kickers">,
    chosenModeIds: readonly string[]
): Record<string, number> {
    const cost: Record<string, number> = {};
    foldKickerCosts(
        cost,
        cardDef as CardDefinition,
        withModeDerivedPayments(cardDef, undefined, chosenModeIds),
        undefined
    );
    return cost;
}

/** CR 702.120a / 601.2h (issue #2267) — the largest mode count, up to
 *  `upTo`, whose per-extra-mode cost legs (escalate's discard, life,
 *  permanents) the caster can pay right now; `upTo` itself for a card with no
 *  per-extra-mode entry. Mana legs are not priced, exactly as
 *  {@link canPayKickerLegs} does not: they fold into the total and are paid by
 *  the ordinary mana path.
 *
 *  The one authority the client's mode picker reads to cap how many modes it
 *  lets the caster tick, so a pick the picker allows is a pick `announceCast`
 *  accepts. Never below 1 — a single mode owes no escalate cost at all. */
export function perExtraModeAffordableModeCap(
    state: GameState,
    player: PlayerState,
    cardDef: CardDefinition,
    castInstanceId: string,
    upTo: number
): number {
    if (!(cardDef.kickers ?? []).some(isPaidPerExtraMode)) return upTo;
    let cap = 1;
    for (let n = 2; n <= upTo; n++) {
        const payments: KickerPayments = {};
        (cardDef.kickers ?? []).filter(isPaidPerExtraMode).forEach((k) => {
            payments[k.id] = n - 1;
        });
        // An escalate cost is priced here, and no such entry has a tap leg.
        if (
            !canPayKickerLegs(
                state,
                player,
                cardDef,
                payments,
                castInstanceId,
                undefined
            )
        )
            break;
        cap = n;
    }
    return cap;
}

/** CR 702.33 — the DERIVED total: how many times ANY of the spell's Kickers was
 *  paid (0 = not kicked at all). Backs `SpellContext.getKickerCount()`, the
 *  `{ kickerCount: true }` Effect Script value, `entersWith.counters` count
 *  `"kicker"` and the `wasKicked` permanent snapshot. */
export function totalKickerCount(payments: KickerPayments | undefined): number {
    if (!payments) return 0;
    let total = 0;
    const nList = Object.values(payments);
    for (let i = 0; i < nList.length; i++) {
        const n = nList[i];
        if (typeof n === "number" && n > 0) total += n;
    }
    return total;
}

/** CR 702.33 — how many times the NAMED Kicker was paid (0 = not paid). Backs
 *  `SpellContext.getKickerPaidCount()` and the `{ additionalCostPaid: "<id>" }` value.
 *  Fail-closed on an unknown id: an unrecognised name reads 0, so a mistyped
 *  intervening-if simply never fires rather than throwing mid-resolution. */
export function kickerPaidCount(
    payments: KickerPayments | undefined,
    kickerId: string
): number {
    const n = payments?.[kickerId];
    return typeof n === "number" && n > 0 ? n : 0;
}

/** The pair of per-id payment records an object carries once
 *  {@link additionalCostPaymentSnapshot} has partitioned them (ADR 0085): the
 *  KICKED-counting one, and its sibling. Structurally satisfied by `StackItem`,
 *  `CardInstanceState` and the client's `PermanentView` alike, so one merged
 *  read serves all three. */
export type AdditionalCostPaymentRecords = {
    kickerPayments?: KickerPayments;
    unkickedCostPayments?: KickerPayments;
    /** CR 702.47c (issue #2394) — the PRINTED card ids whose rules text this
     *  cast's spell gained by a splice reveal, in execution order. A THIRD
     *  snapshot field rather than a derivation of the record above, because the
     *  record keys the revealed INSTANCE and CR 702.47a lets that instance
     *  leave the hand before the spell resolves (its own example discards it to
     *  the spell's cost) — see {@link splicedCardIdsFromPayments}. */
    splicedCardIds?: string[];
};

/** CR 702.33a / 702.175a (ADR 0085) — how many times the NAMED cost entry was
 *  paid, ACROSS BOTH records (0 = not paid). The single authority for every
 *  per-id question — `SpellContext.getKickerPaidCount()`, the
 *  `{ additionalCostPaid: "<id>" }` Effect Script value and the permanent-side
 *  `additionalCostPaidCondition` — because a per-id question is about ONE cost
 *  entry, never about kicked-ness: "was its offspring cost paid?" must answer
 *  yes even though the spell was never kicked.
 *
 *  The split is the other direction's job: kicked-ness reads `kickerPayments`
 *  ALONE and needs no card definition, which is exactly why the partition
 *  happens at the write. Ids are unique within a card
 *  (`kickerDeclarations.test.ts`), so at most one record can answer; summing
 *  rather than short-circuiting keeps that a fact about the catalogue instead
 *  of an assumption this function would silently rely on. */
export function additionalCostPaidCount(
    records: AdditionalCostPaymentRecords,
    costEntryId: string
): number {
    return (
        kickerPaidCount(records.kickerPayments, costEntryId) +
        kickerPaidCount(records.unkickedCostPayments, costEntryId)
    );
}

/** The card's Kicker with this id, or undefined. */
export function findKicker(
    cardDef: Pick<CardDefinition, "kickers">,
    kickerId: string
): KickerCost | undefined {
    return cardDef.kickers?.find((k) => k.id === kickerId);
}

/** Whether the card has at least one Kicker (CR 702.33). */
export function hasKicker(cardDef: Pick<CardDefinition, "kickers">): boolean {
    return (cardDef.kickers?.length ?? 0) > 0;
}

/** The Kickers the caster actually paid, each with its payment count, in
 *  DECLARATION order (so a two-Kicker card's merged legs are assembled
 *  deterministically). */
export function paidKickers(
    cardDef: Pick<CardDefinition, "kickers">,
    payments: KickerPayments | undefined
): { kicker: KickerCost; times: number }[] {
    if (!payments) return [];
    const out: { kicker: KickerCost; times: number }[] = [];
    const kickerList = cardDef.kickers ?? [];
    for (let i = 0; i < kickerList.length; i++) {
        const kicker = kickerList[i];
        const times = kickerPaidCount(payments, kicker.id);
        if (times > 0) out.push({ kicker, times });
    }
    return out;
}

/** CR 702.33 — validate a requested per-Kicker tally against a card and return
 *  the canonical record (`undefined` = not kicked). Throws when:
 *   - a positive count names a Kicker the card does not declare (CR 702.33 — no
 *     such additional cost exists to pay);
 *   - a count is not a non-negative integer;
 *   - a SINGLE (non-Multikicker) Kicker is asked to be paid more than once — only
 *     Multikicker may be paid repeatedly (CR 702.33e);
 *   - a paid Kicker carries an ENERGY leg (CR 122.1). No printed Kicker does, and
 *     the cast pipeline has no energy payment step, so the shape fails CLOSED
 *     rather than silently costing nothing.
 *   - the paid Kickers' permanent legs disagree on their terminal action. The
 *     cast has ONE `SacrificeSelection` slot and the action rides on the
 *     selection, so "sacrifice a land AND return a creature" in one cast is not
 *     expressible; no printed card composes two non-mana Kickers, and failing
 *     closed here beats silently bouncing what should have been sacrificed. */
export function resolveKickerPayments(
    cardDef: CardDefinition,
    requested: KickerPayments | undefined
): KickerPayments | undefined {
    if (!requested) return undefined;
    const canonical: KickerPayments = {};
    const entries2 = Object.entries(requested);
    for (let i = 0; i < entries2.length; i++) {
        const [id, raw] = entries2[i];
        const n = raw ?? 0;
        if (n === 0) continue;
        if (!Number.isInteger(n) || n < 0) {
            throw new Error("Invalid kicker count");
        }
        const kicker = findKicker(cardDef, id);
        if (!kicker) throw new Error("This spell has no kicker");
        // CR 702.120a / 702.172a — a mode-derived entry (escalate, spree) may
        // be owed more than once without being "any number of times": the count
        // was written by `withModeDerivedPayments`, never chosen.
        if (!kicker.multi && n > 1 && isCasterChosenCostEntry(kicker)) {
            throw new Error("This spell's kicker can only be paid once");
        }
        // CR 702.33c / 702.175a (ADR 0085) — repeatability is a property of the
        // KEYWORD as well as of the entry: "any number of times" is Multikicker
        // (a kicker cost, CR 702.33c), and no other member of the family has
        // that clause. A `multi: true` entry on a keyword whose table row says
        // `allowsMulti: false` is a mis-declared card, not a payable cost, so
        // it fails CLOSED at announcement rather than quietly charging twice.
        if (
            kicker.multi &&
            !ADDITIONAL_COST_KEYWORDS[additionalCostKeywordOf(kicker)]
                .allowsMulti
        ) {
            throw new Error("This spell's kicker can only be paid once");
        }
        if (kicker.energy !== undefined || kicker.graveyard !== undefined) {
            throw new Error("This kicker's cost cannot be paid");
        }
        canonical[id] = n;
    }
    if (Object.keys(canonical).length === 0) return undefined;
    // Reject a mixed sacrifice/return composition up front (see the docstring).
    const actions = new Set(
        paidKickers(cardDef, canonical)
            .map((p) => p.kicker.permanent?.action)
            .filter(
                (a): a is "return" | "sacrifice" =>
                    a !== undefined && a !== "tap" && a !== "blight"
            )
    );
    if (actions.size > 1) {
        throw new Error("These kickers' costs cannot be paid together");
    }
    return canonical;
}

/** CR 702.33d (ADR 0085) — THE split. Partition one cast's per-id payment
 *  record by keyword and return it as the pair of fields to spread onto the
 *  resulting `StackItem`: `kickerPayments` receives only the entries whose
 *  keyword `countsAsKicked`, everything else goes to `unkickedCostPayments`.
 *  Either field is omitted when its half is empty, so an unkicked cast still
 *  carries neither and the shape on the wire is unchanged for every card in
 *  today's catalogue.
 *
 *  **Why here and not at the reads.** "Was this spell kicked?" is observable in
 *  six places — the `kickedTargetRequirement` swap (`game.ts`), the `wasKicked`
 *  permanent snapshot, the `count: "kicker"` ETB tally, `{ kickerCount: true }`,
 *  the `spellWasKicked` target filter, and that filter again from the CLIENT,
 *  which receives a slim stack item with no card definition at all and
 *  therefore cannot be made definition-aware. Narrowing six readers needs a
 *  definition lookup at each and leaves a SEVENTH reader, added later, silently
 *  wrong. Splitting once at the write means every reader — present, future and
 *  client-side — is correct by construction with no edit at all
 *  (ADR 0085 § Decision 2).
 *
 *  Fail-CLOSED on an id the card does not declare: it goes to the sibling, so a
 *  stray or mistyped key can never invent a KICK. (`resolveKickerPayments`
 *  already rejects such an id at announcement; this is the second line, for the
 *  Bot's sandboxes, which build stack items from a `Move`.) */
export function additionalCostPaymentSnapshot(
    cardDef: Pick<CardDefinition, "kickers"> | undefined | null,
    payments: KickerPayments | undefined
): AdditionalCostPaymentRecords {
    if (!payments) return {};
    const kicked: KickerPayments = {};
    const unkicked: KickerPayments = {};
    const entries: KickerCost[] = [];
    const entries2 = Object.entries(payments);
    for (let i = 0; i < entries2.length; i++) {
        const [id, raw] = entries2[i];
        if (typeof raw !== "number" || raw <= 0) continue;
        const entry = cardDef ? findKicker(cardDef, id) : undefined;
        if (entry) entries.push(entry);
        if (entry && costEntryCountsAsKicked(entry)) {
            kicked[id] = raw;
        } else {
            unkicked[id] = raw;
        }
    }
    // CR 702.47c (issue #2394) — resolve the splice reveals of this cast to the
    // PRINTED cards whose text the spell gained. Read off the synthesized cost
    // ENTRY (`splicedCardId`), which is why this needs no hand: by the time a
    // cast commits, its own additional costs have been paid and CR 702.47a's
    // example ("It can even be discarded to pay a 'discard a card' cost of the
    // spell it's spliced onto") puts the revealed card anywhere at all.
    const splicedCardIds = splicedCardIdsOfEntries(entries);
    return {
        ...(Object.keys(kicked).length > 0 ? { kickerPayments: kicked } : {}),
        ...(Object.keys(unkicked).length > 0
            ? { unkickedCostPayments: unkicked }
            : {}),
        ...(splicedCardIds ? { splicedCardIds } : {}),
    };
}

/** CR 702.33d (ADR 0085) — how many KICKS a not-yet-partitioned payment record
 *  represents, for the consumers that run BEFORE the snapshot exists: the mode
 *  count a kicked cast may announce (CR 601.2b / 601.4 — the kick decision
 *  precedes mode selection, so this question is asked while the record is still
 *  the single one `resolveKickerPayments` returned), in `game.ts`'s
 *  `announceCast`, its `moves.ts` twin and the client's mode picker. Which
 *  TARGETS the cast announces is {@link targetGatePaid}'s question, not this
 *  one: a promised gift changes them without being a kick.
 *
 *  Those consumers already hold the `CardDefinition`, so asking the keyword
 *  question costs them nothing. What matters is that the ANSWER still comes from
 *  {@link additionalCostPaymentSnapshot}: kicked-ness is decided in exactly one
 *  function whether it is asked before the write or after it, so the two can
 *  never disagree about the same cast. Every consumer that runs after the
 *  write — five of the six, the client's included — keeps reading
 *  `totalKickerCount(item.kickerPayments)` with no definition at all. */
export function kickedCountOfPayments(
    cardDef: Pick<CardDefinition, "kickers"> | undefined | null,
    payments: KickerPayments | undefined
): number {
    // `enumerateCastMoves` (`moves.ts`) asks this once per (leg × kicker
    // variant × mode) combination on every ISMCTS node, and the overwhelming
    // majority of those casts pay nothing — answer them without allocating.
    if (!payments) return 0;
    return totalKickerCount(
        additionalCostPaymentSnapshot(cardDef, payments).kickerPayments
    );
}

/** CR 702.33d + CR 603.2 (issue #1097) — the `SPELL_KICKED` events for ONE
 *  freshly-CAST spell, backing "whenever a player kicks a spell" triggers
 *  (Saproling Infestation, `cards/sets/inv/green.cards.ts`).
 *
 *  ONE EVENT PER KICK, never one per spell. CR 702.33d: a spell with two
 *  Kickers, or with Multikicker, "may be kicked multiple times" — so a
 *  Multikicker paid three times was kicked three times and the trigger fires
 *  three times, as three separate stack objects. `paidKickers` already reports
 *  the per-Kicker tally; this flattens it to one event per payment.
 *
 *  FAIL-CLOSED on two independent axes, both deliberate. Note carefully what
 *  each one does and does NOT buy — the first is narrower than it looks:
 *
 *  1. **Declaration-gated.** The tally is read through `paidKickers`, which
 *     iterates the CARD'S OWN declared `kickers` and looks each id up in the
 *     record — never the record's own keys. So a `kickerPayments` entry naming
 *     an id the card does not declare contributes NOTHING: a mistyped or
 *     foreign key cannot invent a kick.
 *
 *     This does **not** make the function safe against a STALE record. A
 *     leftover snapshot from an EARLIER cast of the same card names that
 *     card's own kicker id, so it passes this gate cleanly. What actually
 *     rules a stale record out is CR 400.7 zone hygiene, enforced in two
 *     independent places: `clearCastKickerSnapshot` at every stack exit to a
 *     recastable zone, and `resetBattlefieldTransientState` (via
 *     `removeFromZone`) at cast-commit. Either one alone is sufficient —
 *     verified by mutation: with BOTH removed, `cast Burst Lightning kicked →
 *     graveyard → Regrowth → recast unkicked` emits a phantom SPELL_KICKED and
 *     hands out a free Saproling; with either one present, it does not.
 *  2. **Cast-gated.** Only the single cast choke point calls this
 *     (`emitSpellCastEvent`, `gre/state.ts`). Two consequences that a
 *     `kickerPayments !== undefined` test could not give:
 *       - A COPY of a kicked spell emits nothing (CR 707.10 — "a copy of a
 *         spell isn't cast"). `cloneSpellOntoStack` deliberately carries
 *         `kickerPayments` onto the copy (CR 707.10 copies "additional or
 *         alternative costs", so the copy IS kicked for `wasKicked` /
 *         `{ additionalCostPaid }` purposes) but never calls the cast choke point —
 *         nobody paid a kicker for the copy, so nobody kicked it.
 *       - A spell that RESOLVES and snapshots its payments onto the entering
 *         permanent (`CardInstanceState.kickerPayments`, the intervening-if
 *         twin) does not re-emit: resolution is not a cast.
 *
 *  A kicked spell that is COUNTERED later still emitted here — the kick
 *  happened during casting (CR 601.2b/h) and a countered spell was still cast
 *  and still kicked. */
export function buildSpellKickedEvents(
    cardDef: Pick<CardDefinition, "kickers">,
    item: {
        id: string;
        castById: string;
        kickerPayments?: KickerPayments;
        types: ReadonlyArray<CardType>;
        subtypes: ReadonlyArray<string>;
    },
    spellCardId: string,
    spellColors: ReadonlyArray<Color>
): SpellKickedEvent[] {
    const events: SpellKickedEvent[] = [];
    const entries = paidKickers(cardDef, item.kickerPayments);
    for (let j = 0; j < entries.length; j++) {
        const { kicker, times } = entries[j];
        for (let i = 0; i < times; i++) {
            events.push({
                type: "SPELL_KICKED",
                casterId: item.castById,
                spellInstanceId: item.id,
                spellCardId,
                kickerId: kicker.id,
                spellTypes: item.types,
                spellSubtypes: item.subtypes,
                spellColors,
            });
        }
    }
    return events;
}

/** CR 107.3a / 601.2b — does this Kicker's MANA leg carry a variable `{X}`
 *  ("Kicker {X}", Verdeloth the Ancient; "Kicker {X}{2}", Kangee)? Paying such
 *  a Kicker is paying a variable cost as the spell is cast, so the caster
 *  announces X for it. */
export function kickerAnnouncesX(kicker: Pick<KickerCost, "mana">): boolean {
    return typeof kicker.mana?.X === "string";
}

/** CR 107.3a / 601.2h (issue #4506) — does this Kicker's `{X}` also carry the
 *  "spend only coloured mana, no more than one of each colour" restriction
 *  (Emblazoned Golem)? Distinct from `kickerAnnouncesX` because a card can
 *  announce X for a Kicker without this extra colour-distinctness rule
 *  (Verdeloth's `{X}` is plain generic). */
export function kickerAnnouncesDistinctColorX(
    kicker: Pick<KickerCost, "mana">
): boolean {
    return (
        kickerAnnouncesX(kicker) && kicker.mana?.xSpendDistinctColors === true
    );
}

/** CR 107.3a / 601.2h (issue #4506) — does THIS cast owe a caster-chosen
 *  DISTINCT-colour set for X because of a paid Kicker (`kickerAnnouncesDistinctColorX`)?
 *  Sibling of `paidKickersAnnounceX`, same "one X per spell" reasoning (CR
 *  107.3a). */
export function paidKickersRequireDistinctColorX(
    cardDef: CardDefinition,
    payments: KickerPayments | undefined
): boolean {
    return paidKickers(cardDef, payments).some(({ kicker }) =>
        kickerAnnouncesDistinctColorX(kicker)
    );
}

/** CR 107.3a / 601.2b — does THIS cast owe an announced X because of a paid
 *  Kicker? True iff at least one Kicker the caster chose to pay carries `{X}`
 *  in its mana leg. An unpaid `{X}` Kicker is not a cost "that will be paid as
 *  it's being cast" (CR 601.2b), so it announces nothing. There is ONE X per
 *  spell (CR 107.3a — "any X in its mana cost or in any … additional cost it
 *  has equals the announced value"), so this never adds a second variable: it
 *  only widens WHEN the one `chosenX` is owed. */
export function paidKickersAnnounceX(
    cardDef: CardDefinition,
    payments: KickerPayments | undefined
): boolean {
    return paidKickers(cardDef, payments).some(({ kicker }) =>
        kickerAnnouncesX(kicker)
    );
}

/** CR 107.3 / 601.2b (issue #3248) — the smallest X THIS cast may announce
 *  because of a paid Kicker's `minX` ("Kicker {X}. X can't be 0.", Thieving
 *  Skydiver). The largest bound among the paid Kickers that announce X; 0 when
 *  none does — an unpaid Kicker's bound never applies (CR 601.2b announces X
 *  only for a cost that will be paid). The one authority the cast mutation,
 *  the Bot's X enumeration and the cost dialog read. */
export function paidKickersMinX(
    cardDef: CardDefinition,
    payments: KickerPayments | undefined
): number {
    let min = 0;
    const entries = paidKickers(cardDef, payments);
    for (let i = 0; i < entries.length; i++) {
        const { kicker } = entries[i];
        if (kickerAnnouncesX(kicker)) min = Math.max(min, kicker.minX ?? 0);
    }
    return min;
}

/** CR 107.3 / 601.2b (issue #3248) — refuse an announcement whose X is below
 *  the paid Kickers' floor (`paidKickersMinX`). Kicking for less is an illegal
 *  announcement; not kicking at all stays legal, because an unpaid Kicker
 *  imposes no floor. A missing X is the caller's own "Must choose X" rung. */
export function assertKickerMinX(
    cardDef: CardDefinition,
    payments: KickerPayments | undefined,
    chosenX: number | undefined
): void {
    const floor = paidKickersMinX(cardDef, payments);
    if (floor > 0 && chosenX !== undefined && chosenX < floor) {
        throw new Error(
            `X can't be less than ${floor} for a kicked ${cardDef.name}`
        );
    }
}

/** CR 702.33a / 601.2f — fold every paid Kicker's MANA leg into a normalized
 *  mana-cost record, mutating it in place. A Multikicker paid N times contributes
 *  its mana leg N times (CR 702.33e). No-op when nothing was kicked. Applied to
 *  the total mana cost BEFORE cost modifiers (CR 601.2f — an additional cost
 *  joins the total, then increases/reductions apply).
 *
 *  CR 107.3a — a `{X}` in a Kicker's mana leg equals the spell's ONE announced
 *  X, so `chosenX` is the same value the printed cost is normalized with. */
export function foldKickerCosts(
    cost: Record<string, number>,
    cardDef: CardDefinition,
    payments: KickerPayments | undefined,
    chosenX: number | undefined,
    /** CR 107.3a / 601.2h (issue #4506) — the caster's announced DISTINCT
     *  colours for a Kicker's `xSpendDistinctColors` `{X}` (Emblazoned Golem).
     *  Forwarded to `normalizeManaCost` untouched; irrelevant (and unused) for
     *  every Kicker without that flag. */
    chosenXColors?: Color[]
): void {
    const entries2 = paidKickers(cardDef, payments);
    for (let i = 0; i < entries2.length; i++) {
        const { kicker, times } = entries2[i];
        if (!kicker.mana) continue;
        const per = normalizeManaCost(kicker.mana, { chosenX, chosenXColors });
        const entries3 = Object.entries(per);
        for (let j = 0; j < entries3.length; j++) {
            const [sym, amt] = entries3[j];
            cost[sym] = (cost[sym] ?? 0) + amt * times;
        }
    }
}

/** CR 702.33a / 118.4 — total LIFE owed by the paid Kickers' life legs (Phyrexian
 *  Scuta's "pay 3 life"). A Multikicker paid N times owes N × its life leg. */
export function kickerLifeCost(
    cardDef: CardDefinition,
    payments: KickerPayments | undefined
): number {
    let life = 0;
    const entries = paidKickers(cardDef, payments);
    for (let i = 0; i < entries.length; i++) {
        const { kicker, times } = entries[i];
        life += (kicker.life ?? 0) * times;
    }
    return life;
}

/** The paid Kickers' legs expanded to ONE leg per payment (a Multikicker paid N
 *  times contributes its legs N times, CR 702.33e), in declaration order. The
 *  shared input to every non-mana Kicker payment path — pickers and
 *  affordability alike read the same expansion, so the client's Pay gate prices
 *  a Kicker exactly as the server does. */
export function kickerCostLegs(
    cardDef: CardDefinition,
    payments: KickerPayments | undefined
): CastCostLegs[] {
    const legs: CastCostLegs[] = [];
    const entries = paidKickers(cardDef, payments);
    for (let j = 0; j < entries.length; j++) {
        const { kicker, times } = entries[j];
        for (let i = 0; i < times; i++) legs.push(kicker);
    }
    return legs;
}

/** Does any paid Kicker owe a PERMANENT leg (CR 702.33a — "sacrifice two
 *  lands", "return a creature you control")? The only leg kind that joins the
 *  cast's `SacrificeSelection`; a mana leg folds into the total and a life leg
 *  into `payLife`, neither of which needs a picker. */
export function hasKickerPermanentLeg(
    cardDef: CardDefinition,
    payments: KickerPayments | undefined
): boolean {
    return kickerCostLegs(cardDef, payments).some(
        (leg) => leg.permanent !== undefined
    );
}

/** CR 702.78a — `legs` with `sharesColorWithCastSpell` written out as a `colors`
 *  clause holding the cast spell's LIVE colours (CR 105.2, through the layer
 *  authority every other colour read uses). The filter then crosses the wire as
 *  plain data, so server, Bot and client highlight read one answer. No cast card
 *  or a colourless spell yields an empty list, which matches nothing. */
function bindCastSpellColors(
    legs: CastCostLegs,
    castCard: CardInstanceState | undefined
): CastCostLegs {
    const leg = legs.permanent;
    if (leg?.action !== "tap" || !leg.sharesColorWithCastSpell) return legs;
    const colors = castCard ? STATIC_EFFECT_CTX.getColors(castCard) : [];
    return {
        ...legs,
        permanent: {
            ...leg,
            filter: { ...leg.filter, colors: colors.slice() },
        },
    };
}

/** CR 601.2f / 601.2h — the total cost includes every additional cost, so the
 *  chosen alternative cost's permanent leg and a paid Kicker's are owed ALONGSIDE
 *  the cast's own sacrifices: can the caster cover them all from DISTINCT
 *  permanents? The joint question {@link canPayKickerLegs} cannot ask, because it
 *  prices the Kicker alone: Bog Down under Drought owes a Swamp and two lands, so
 *  two Swamps pass each half and cannot pay the whole. A tap leg counts too — the
 *  selection holds one pick per permanent whatever each pick does to it.
 *
 *  Reserved in the order {@link resolveCastPermanentSelection} allocates picks. */
export function canPayKickerLegsAlongside(
    state: GameState,
    playerId: string,
    cardDef: CardDefinition,
    payments: KickerPayments | undefined,
    ownSacrifices: readonly SacrificeRequirement[],
    /** CR 702.78a — the instance being cast, for a leg priced against its
     *  colours. */
    castCard: CardInstanceState | undefined,
    /** CR 118.9d — the chosen alternative cost, whose permanent leg is owed
     *  ahead of the own sacrifices. Required so a new caller decides. */
    altCost: CostLegs | undefined
): boolean {
    return canAffordCostLegsPermanents(
        state,
        playerId,
        kickerCostLegs(cardDef, payments).map((leg) =>
            bindCastSpellColors(leg, castCard)
        ),
        ownSacrifices,
        altCost
    );
}

/** CR 601.2f / 601.2h — the gate on the cast's permanent costs, run at
 *  announcement before anything parks. The chosen ALTERNATIVE cost's permanent
 *  leg (CR 118.9d) and a paid Kicker's join the cast's own additional-cost
 *  sacrifices in one selection ({@link resolveCastPermanentSelection}), so the
 *  only refusal they earn is a board that cannot cover them all (CR 601.2h:
 *  unpayable costs can't be paid). */
export function assertCastPermanentCostsPayable(
    state: GameState,
    playerId: string,
    cardDef: CardDefinition,
    payments: KickerPayments | undefined,
    ownSacrifice: SacrificeSelection | undefined,
    /** CR 118.9 — the chosen alternative cost. Omitted by callers that never
     *  see one (the non-alt commit branch). */
    altCost: CostLegs | undefined,
    castCard: CardInstanceState | undefined
): void {
    if (!ownSacrifice) return;
    if (
        !canPayKickerLegsAlongside(
            state,
            playerId,
            cardDef,
            payments,
            ownSacrifice.requirements,
            castCard,
            altCost
        )
    ) {
        throw new Error(
            "Can't pay the additional cost (not enough permanents to sacrifice)"
        );
    }
}

/** CR 601.2f / 601.2h — the cast's ONE permanent-cost selection, folding the
 *  chosen ALTERNATIVE cost's permanent leg (CR 118.9) and every paid KICKER's
 *  permanent legs (CR 702.33a) into a single explicit pick. Returns `undefined`
 *  when neither contributes a permanent leg.
 *
 *  Kicker requirements are marked `explicit`, so they are NEVER auto-resolved —
 *  not even with exactly one legal permanent (ADR 0079: a forced pick is still
 *  information the caster must see). The alternative cost's own requirement keeps
 *  its historical auto-resolve behaviour untouched. */
export function buildCastPermanentCostChoice(
    state: GameState,
    playerId: string,
    altCost: CostLegs | undefined,
    cardDef: CardDefinition,
    payments: KickerPayments | undefined,
    reason: string,
    /** CR 702.78a — the instance being cast, for a leg priced against its
     *  colours. */
    castCard: CardInstanceState | undefined
): SacrificeSelection | undefined {
    return buildCostLegsPermanentChoice(
        state,
        playerId,
        [
            ...(altCost ? [{ legs: altCost }] : []),
            ...kickerCostLegs(cardDef, payments).map((legs) => ({
                legs: bindCastSpellColors(legs, castCard),
                explicit: true,
            })),
        ],
        reason
    );
}

/** CR 601.2f / 601.2h — the cast's SINGLE permanent-cost selection: what
 *  `buildCastPermanentCostChoice` produced (the chosen alt cost's own permanent
 *  leg + every paid Kicker's) joined with the board-wide/own additional-cost
 *  sacrifice (`buildCastSacrificeSelection`'s `selection` — Drought's "Sacrifice
 *  a Swamp", CR 118.8, or the card's own). Shared by all three commit paths
 *  (`finalizeTargetSelection`'s targeted path, `announceCast`'s no-target
 *  alt-cost branch and its no-target plain/kicker branch) so the rule cannot
 *  drift between them.
 *
 *  Picks are allocated to requirements in order, so the order is the contract:
 *  the alternative cost's leg (the one non-`explicit` requirement of
 *  `castPermSel`), then the own sacrifices, then the `explicit` Kicker legs. The
 *  alternative leg leads because CR 702.119c's emerge reduction reads its victim
 *  off the first pick (`emergeVictimOf`). With no alternative leg the own side's
 *  auto-resolved picks stand; with one they belong to a different allocation, so
 *  the merged selection auto-resolves once, as a whole.
 *
 *  Each joining requirement carries its own terminal action, because the merged
 *  selection keeps the own side's: without it Arctic Merfolk's returned creature
 *  would be sacrificed instead. `assertCastPermanentCostsPayable` has already
 *  refused a board that cannot cover the whole selection. */
export function resolveCastPermanentSelection(
    state: GameState,
    castPermSel: SacrificeSelection | undefined,
    ownSacrifice: SacrificeSelection | undefined
): SacrificeSelection | undefined {
    if (!castPermSel || !ownSacrifice) return castPermSel ?? ownSacrifice;
    const joining = castPermSel.requirements.map((req) => ({
        ...req,
        action: req.action ?? castPermSel.action,
    }));
    const altLeg = joining.filter((req) => !req.explicit);
    const kickerLegs = joining.filter((req) => req.explicit);
    if (altLeg.length === 0) {
        return {
            ...ownSacrifice,
            requirements: ownSacrifice.requirements.concat(kickerLegs),
        };
    }
    const merged: SacrificeSelection = {
        ...ownSacrifice,
        requirements: [...altLeg, ...ownSacrifice.requirements, ...kickerLegs],
        picked: [],
    };
    autoResolveFungible(state, merged);
    return merged;
}

/** CR 601.2f / 601.2h — the cast's ONE hand-cost picker, folding the chosen
 *  ALTERNATIVE cost's hand leg (CR 118.9 — Force of Will's "exile a blue card"),
 *  every paid KICKER's hand legs (CR 702.33a — Dralnu's Pet's "discard a
 *  creature card") and any further leg the caller supplies into a single
 *  selection. Returns `undefined` when none contributes a hand leg.
 *
 *  `extraLegs` is how every hand cost the CARD DEFINITION does not itself
 *  declare joins: the card's OWN additional cost (CR 118.8 / 701.9 — Bitter
 *  Triumph's "discard a card", via `additionalCostHandLeg`) and the keyword-
 *  derived retrace cost (CR 702.81a — "discard a land card", issue #2358). An
 *  ADDITIONAL cost is paid alongside the mana cost, so its hand leg belongs in
 *  the SAME single picker as the CR 118.9/702.33a ones rather than in a
 *  parallel slot the cast has no room for. Legs concatenate in argument order,
 *  so `CostLegs.hand`'s most-restrictive-requirement-first authoring constraint
 *  extends across them.
 *
 *  `extraLegs` is REQUIRED, deliberately (issue #2358 review): it used to
 *  default to `[]`, and the one cast-commit path that forgot to pass it charged
 *  no retrace discard at all while type-checking clean. A new commit path now
 *  cannot compile without deciding — and the decision it should make is
 *  `castExtraHandCostLegs` (`convex/game.ts`), the single authority on what
 *  belongs in this list. */
export function buildCastHandCostChoice(
    player: PlayerState,
    altCost: CostLegs | undefined,
    cardDef: CardDefinition,
    payments: KickerPayments | undefined,
    castInstanceId: string,
    extraLegs: readonly CostLegs[],
    /** CR 107.3a — the announced X an alternative cost's hand leg names. */
    chosenX?: number
): ReturnType<typeof buildCostLegsHandChoice> {
    return buildCostLegsHandChoice(
        player,
        [
            ...(altCost ? [withAnnouncedX(altCost, chosenX)] : []),
            ...kickerCostLegs(cardDef, payments),
            ...extraLegs,
        ],
        castInstanceId
    );
}

/** CR 701.59c — the threshold `N` of the collect-evidence entry this cast PAID,
 *  or undefined. The one reader of {@link KickerCost.collectEvidence} on a paid
 *  record, shared by the picker's build, affordability and the Bot's plan. */
export function paidCollectEvidence(
    cardDef: Pick<CardDefinition, "kickers">,
    payments: KickerPayments | undefined
): number | undefined {
    const entries = paidKickers(cardDef, payments);
    for (let i = 0; i < entries.length; i++) {
        const { kicker } = entries[i];
        if (kicker.collectEvidence !== undefined) return kicker.collectEvidence;
    }
    return undefined;
}

/** CR 701.59c / 601.2h — fold a paid collect-evidence entry into the cast's ONE
 *  graveyard-exile picker, UNPICKED, exactly as an alternative cost's leg is
 *  (`withCollectEvidenceExile`). `existing` when nothing was paid. Called by all
 *  three commit paths in `game.ts`; refuses when another exile cost holds the
 *  slot (an escape cast, say), which the Bot's plan refuses in the same way. */
export function withPaidCollectEvidenceExile(
    player: Pick<PlayerState, "graveyard">,
    cardDef: Pick<CardDefinition, "kickers">,
    payments: KickerPayments | undefined,
    castInstanceId: string,
    existing: PendingCast["exileFromGraveyardChoice"]
): PendingCast["exileFromGraveyardChoice"] {
    const collectEvidence = paidCollectEvidence(cardDef, payments);
    if (collectEvidence === undefined) return existing;
    return withCollectEvidenceExile(
        player.graveyard,
        { collectEvidence },
        castInstanceId,
        existing
    );
}

/** CR 702.33a / 601.2f affordability of the paid Kickers' NON-MANA legs, checked
 *  at announcement before the cast is parked: enough matching permanents for
 *  every permanent leg (from DISTINCT permanents), enough life for the life legs
 *  (CR 119.4), and enough matching hand cards for every hand leg. The mana legs
 *  are folded into the spell's total and priced by the ordinary mana path. */
export function canPayKickerLegs(
    state: GameState,
    player: PlayerState,
    cardDef: CardDefinition,
    payments: KickerPayments | undefined,
    castInstanceId: string,
    /** CR 702.78a — the instance being cast, for a leg priced against its
     *  colours. Required so a new caller decides; absent reads as colourless. */
    castCard: CardInstanceState | undefined
): boolean {
    const printedLegs = kickerCostLegs(cardDef, payments);
    if (printedLegs.length === 0) return true;
    const legs = printedLegs.map((leg) => bindCastSpellColors(leg, castCard));
    if (player.life < kickerLifeCost(cardDef, payments)) return false;
    // CR 701.59b — "can't choose to collect evidence" below the threshold.
    const evidence = paidCollectEvidence(cardDef, payments);
    if (
        evidence !== undefined &&
        !canCollectEvidence(player.graveyard, evidence, castInstanceId)
    ) {
        return false;
    }
    if (!canAffordCostLegsPermanents(state, player.id, legs)) return false;
    // CR 118.8 / 601.2h — the hand legs: EVERY leg's requirements together must be coverable
    // from DISTINCT hand cards: one card cannot pay two legs, and the combined
    // picker (`buildCastHandCostChoice`) demands them all at once. Checking
    // leg-by-leg passed a Multikicker or escalate cost paid N times with one
    // card in hand and then parked a picker no hand could complete (issue
    // #2267: Collective Brutality's "discard a card" × 2 extra modes). The
    // action (discard vs exile) does not change the count, so the
    // requirements are pooled under one leg for the same greedy the picker
    // uses.
    const requirements = legs.flatMap((leg) => leg.hand?.requirements ?? []);
    if (requirements.length === 0) return true;
    return canPayHandCost(
        player,
        { hand: { action: "discard", requirements } },
        castInstanceId
    );
}

/** CR 702.27a / 601.2f — fold the BUYBACK cost into a normalized mana-cost
 *  record, mutating it in place, when the caster chose to pay it. Byte-for-byte
 *  the same fold `game.ts`'s private (same-named, unexported) helper applies at
 *  cast commit — duplicated here rather than imported because `game.ts` is the
 *  mutation SURFACE (ADR 0074), not a library the engine's own move-generation
 *  and search sandboxes depend on, and issue #2081's batch explicitly forbids
 *  editing `game.ts` to add an export. `CardDefinition.buyback` is a bare
 *  `ManaCost`, so — unlike a Kicker — there is no non-mana leg to fold
 *  alongside it. */
export function foldBuybackCost(
    cost: Record<string, number>,
    cardDef: CardDefinition,
    buybackPaid: boolean | undefined
): void {
    if (!buybackPaid || !cardDef.buyback) return;
    const per = normalizeManaCost(cardDef.buyback);
    const entries2 = Object.entries(per);
    for (let i = 0; i < entries2.length; i++) {
        const [sym, amt] = entries2[i];
        cost[sym] = (cost[sym] ?? 0) + amt;
    }
}

/** CR 601.2c — did this cast pay an additional cost that decides which targets
 *  it announces: a kicker cost (CR 702.33g), or a gift cost, i.e. the gift was
 *  promised (CR 702.174k, CR 702.174m)? The keyword's `gatesTargets` row
 *  answers; any other additional cost (CR 702.175a Offspring) leaves the
 *  announcement alone. The single authority for both encodings,
 *  `kickedTargetRequirement` and `announcedOnlyIfKicked`, whose names keep the
 *  first keyword that opened them. `payments` is a not-yet-partitioned record;
 *  {@link stackItemTargetGatePaid} asks the same of a stack item. Declaration
 *  gated, so an id the card does not declare opens nothing. */
export function targetGatePaid(
    cardDef: Pick<CardDefinition, "kickers"> | undefined | null,
    payments: KickerPayments | undefined
): boolean {
    // Asked per (leg × kicker variant × mode) combination on every ISMCTS node
    // and mostly of casts that pay nothing: answer those without allocating.
    if (!payments || !cardDef) return false;
    return paidKickers(cardDef, payments).some(
        ({ kicker }) =>
            ADDITIONAL_COST_KEYWORDS[additionalCostKeywordOf(kicker)]
                .gatesTargets
    );
}

/** {@link targetGatePaid} read off a spell on the stack, whose payments
 *  {@link additionalCostPaymentSnapshot} split in two: a gift's record is the
 *  unkicked one. */
export function stackItemTargetGatePaid(
    cardDef: Pick<CardDefinition, "kickers"> | undefined | null,
    records: AdditionalCostPaymentRecords
): boolean {
    return (
        targetGatePaid(cardDef, records.kickerPayments) ||
        targetGatePaid(cardDef, records.unkickedCostPayments)
    );
}

/** CR 608.2b / 707.10 — the card-level requirement a spell on the stack was
 *  announced under: the swapped-in one when its gate was paid, else the printed
 *  one. Read by the resolution-time legality re-check and the retarget offers,
 *  which must judge the targets by the announcement that chose them. */
export function announcedCardRequirement(
    cardDef: Pick<
        CardDefinition,
        "targetRequirement" | "kickedTargetRequirement" | "kickers"
    >,
    records: AdditionalCostPaymentRecords
): TargetRequirement | undefined {
    return cardDef.kickedTargetRequirement !== undefined &&
        stackItemTargetGatePaid(cardDef, records)
        ? cardDef.kickedTargetRequirement
        : cardDef.targetRequirement;
}

/** CR 601.2b (issue #2081, mirroring `game.ts`'s private
 *  `castAdjustedTargetRequirement`, KICKER branch only) — the target
 *  requirement a cast actually uses once its Kicker payment is known: the
 *  card's declared `kickedTargetRequirement` when a target-gating cost was
 *  paid ({@link targetGatePaid}) AND the card declares one (Bloodchief's
 *  Thirst, Tear Asunder), else the ordinary `targetRequirement`. Bestow/Morph's own target substitutions
 *  are NOT mirrored here — `moves.ts` enumerates those as separate variant
 *  branches that never combine with a Kicker on any shipped card (the same
 *  fact the `game.ts` twin's doc records), so this function only ever needs
 *  to answer the Kicker question. */
export function kickedTargetRequirement(
    cardDef: Pick<
        CardDefinition,
        "targetRequirement" | "kickedTargetRequirement" | "kickers"
    >,
    payments: KickerPayments | undefined
): TargetRequirement | undefined {
    // An offspring payment must leave the base requirement in place: only a
    // `gatesTargets` keyword swaps it.
    if (cardDef.kickedTargetRequirement && targetGatePaid(cardDef, payments)) {
        return cardDef.kickedTargetRequirement;
    }
    return cardDef.targetRequirement;
}

/** CR 702.33g / 601.2c (issue #4220) — the target GROUPS a cast actually
 *  announces, in declaration order, once its Kicker payment is known.
 *
 *  `groups` is the announcement's printed list — the primary requirement (when
 *  the site declares one) followed by every `additionalTargetRequirements`
 *  entry, card- or mode-level — with `undefined` allowed in the primary slot so
 *  a card whose ONLY target sits inside a kicker gate can be expressed at all.
 *  What comes back is that list minus every group CR 702.33g says is not
 *  announced: "Otherwise, the spell is cast as if it did not have those
 *  targets."
 *
 *  ONE authority because THREE callers must agree to the group, or the cast
 *  dead-ends: `announceCast` (`game.ts`) opens the selection with group 0 and
 *  queues the rest on `remainingRequirements`; `enumerateCastMoves`
 *  (`gre/moves.ts`) enumerates one tuple per group PER KICKER VARIANT — a Bot
 *  that announced a gated group on an unkicked variant would hand the mutation
 *  a move it rejects; and the resolution reads the flat picks POSITIONALLY, so
 *  both must drop the same groups in the same order.
 *
 *  A gated group is dropped, never merely skipped over: the surviving groups
 *  close up, so the Effect Script's `{ target: n }` indices are the ones the
 *  kicked branch of the script reads. That is why the compiler refuses to
 *  allocate anything AFTER a gated group (`TargetSlots.allocate`) — a later
 *  group's index would shift with the kicker decision. */
export function castAnnouncedTargetGroups(
    groups: readonly (TargetRequirement | undefined)[],
    gatePaid: boolean
): TargetRequirement[] {
    const announced: TargetRequirement[] = [];
    for (let i = 0; i < groups.length; i++) {
        const group = groups[i];
        if (!group) continue;
        if (group.announcedOnlyIfKicked && !gatePaid) continue;
        announced.push(group);
    }
    return announced;
}

/** Why an announced group list cannot be filled: the index of the first group
 *  that falls short, and whether it had no candidate at all (`none`, only the
 *  primary group reports it) or too few (`short`). */
export interface CastGroupShortfall {
    group: number;
    kind: "none" | "short";
}

/** CR 601.2c / 115.3 — the ONE predicate "can every announced target group be
 *  filled?", evaluated by the cast announcement (`announceCast`, `game.ts`) and
 *  by the castability gate (`hasEnoughLegalTargets`, `gre/rules.ts`) alike, so
 *  the Cast affordance can never offer a spell the announcement refuses.
 *
 *  `groups` is {@link castAnnouncedTargetGroups}' output (primary first).
 *  `candidatesOf` answers a group's legal candidates, `requiredOf` its minimum
 *  count (the callers differ only in how X resolves). A group whose picks are
 *  bound to one controller, or to different ones, is measured by how many of
 *  its candidates fit one announcement. A group marked
 *  `excludePriorTargets` ("another target") needs enough candidates DISTINCT
 *  from the primary group's, when `sameInstanceAsPrimary` says the pair
 *  belongs together (ADR 0094: another mode instance may re-pick, CR 700.2d).
 *  Returns `undefined` when every group can be filled. */
export function firstUnfillableCastGroup(
    state: GameState,
    groups: readonly TargetRequirement[],
    candidatesOf: (
        req: TargetRequirement
    ) => readonly { type?: string; id: string; playerId?: string }[],
    requiredOf: (req: TargetRequirement, index: number) => number,
    sameInstanceAsPrimary: (index: number) => boolean = () => true
): CastGroupShortfall | undefined {
    if (groups.length === 0) return undefined;
    const primaryLegal = candidatesOf(groups[0]);
    const primaryRequired = requiredOf(groups[0], 0);
    if (
        targetsAnnounceableTogether(state, groups[0], primaryLegal) <
        primaryRequired
    ) {
        return {
            group: 0,
            kind: primaryLegal.length === 0 ? "none" : "short",
        };
    }
    for (let i = 1; i < groups.length; i++) {
        const extra = groups[i];
        const extraLegal = candidatesOf(extra);
        const extraRequired = requiredOf(extra, i);
        if (
            targetsAnnounceableTogether(state, extra, extraLegal) <
            extraRequired
        ) {
            return { group: i, kind: "short" };
        }
        if (extra.excludePriorTargets && sameInstanceAsPrimary(i)) {
            const distinct = new Set(
                primaryLegal.concat(extraLegal).map((t) => t.id)
            );
            if (distinct.size < primaryRequired + extraRequired) {
                return { group: i, kind: "short" };
            }
        }
    }
    return undefined;
}

// ---------------------------------------------------------------------------
// Bot enumeration bound (issue #2081)
// ---------------------------------------------------------------------------
//
// THE BOUND, decided up front per the issue's AC #1 (also restated in the PR
// description): treat each of a card's OPTIONALLY-PAYABLE Kicker ids as an
// INDEPENDENT binary axis ("pay the minimal instance" / "don't"), cross them,
// and cap a MULTIKICKER leg's repetition axis at a small FIXED sample
// (`MULTIKICKER_REPEAT_SAMPLES`) rather than searching every affordable
// repeat count. This is bound #2 from the issue ("one variant per individual
// cost plus the empty one") generalized to the small cartesian product the
// shipped catalogue actually needs — at most 2 independently-payable Kickers
// per card today (the Planeshift "Kicker U and/or B" Battlemage cycle), never
// more — rather than either extreme:
//
//  - NOT all-or-nothing (bound #1): wrong on the Battlemage cycle, whose two
//    Kickers are situational ALTERNATIVES ("and/or"), not a single lever.
//  - NOT the full power set over every affordable Multikicker repeat count
//    (bound #3): Everflowing Chalice is the sole shipped Multikicker card
//    (catalogue census, issue #2081 investigation) and its value (mana-rock
//    charge counters) is monotonic in payment count with no real downside
//    beyond the opportunity cost of the mana spent — a cost the ordinary
//    `planManaPayment` affordability gate downstream (`moves.ts`) already
//    prices for every OTHER spell that turn. Exhaustively sampling every N
//    from 0 to "however much mana is on the battlefield" buys the search
//    almost nothing over a bounded sample and sits squarely on ISMCTS's hot
//    path (this function runs inside `enumerateCastMoves`, called every
//    search node).
//  - NOT valuer-driven pruning (bound #4): the catalogue's real branching
//    factor (≤2 independent Kickers, no card mixing Kicker with Buyback) is
//    already so small that a static cartesian bound matches what a
//    valuer-driven one would prune TO, without coupling the enumerator to
//    `opValuers.ts` or making the bound harder to reason about/test.
//
// A HAND-leg Kicker combo is never enumerated (fail CLOSED, not silently
// mispaid): no shipped Kicker carries one (catalogue census, issue #2081), and
// paying one would require the same non-fungible, always-parked picker
// machinery the PERMANENT leg uses (`buildCastPermanentCostChoice`) plus a
// hand-card assignment neither search sandbox builds for Kicker today. If a
// future card ships a hand-leg Kicker, this must grow before that card's
// cast enumerates paying it — tracked by the same guard that already fails a
// shipped-but-inert mechanic (Guard A, `.claude/rules/gre-development.md`).

/** How many DISTINCT repeat counts (beyond 0) a MULTIKICKER leg samples,
 *  bounded rather than searched to the affordable maximum. See the bound
 *  rationale above. */
const MULTIKICKER_REPEAT_SAMPLES = [1, 2] as const;

/** Hard backstop on the cartesian product below, independent of how many cost
 *  entries a cast offers.
 *
 *  It was a theoretical guard while every entry was DECLARED on the card (max 2
 *  Kickers × {0,1} states = 4). Splice (CR 702.47, issue #2394) made the entry
 *  list a function of the caster's HAND — `spliceAugmentedDefinition` appends
 *  one per splice-eligible card — so five reveals in hand is 32 combinations
 *  and this backstop is REACHED. What it then does is truncate, and the
 *  truncation is biased rather than a sample: `break outer` drops the
 *  later axes' combinations wholesale. The Bot therefore cannot see some
 *  multi-reveal combinations on a hand that deep. That is fail-CLOSED (a Move
 *  it never offers, never an illegal one) and is the same bound every other
 *  cost axis accepts, but it is a real horizon, not the unreachable ceiling
 *  this constant used to describe. */
const MAX_KICKER_COMBINATIONS = 16;

/** CR 702.33 (issue #2081) — every Kicker-payment variant the Bot's cast
 *  enumerator (`moves.ts`) should offer for `cardDef`, including the
 *  always-present `undefined` (not kicked at all). Each non-`undefined`
 *  entry is a CANONICAL `KickerPayments` record (validated through
 *  {@link resolveKickerPayments}, the same validator `announceCast` uses),
 *  already filtered for LIFE/PERMANENT-leg affordability
 *  ({@link canPayKickerLegs}) — the MANA leg is left unfiltered, folded by
 *  the caller (`foldKickerCosts`) into the ordinary per-(mode, X) tap-plan
 *  loop, which already drops an unaffordable combination exactly like every
 *  other cost axis it crosses. A HAND-leg combo is skipped outright (fail
 *  CLOSED — see the file-level bound comment above). A permanent leg's price
 *  alongside the cast's own sacrifices depends on the `oneOf` leg, which is not
 *  known yet: `moves.ts` asks `canPayKickerAlongsideCastSacrifices` once the two
 *  axes cross. */
export function enumerateKickerVariants(
    state: GameState,
    player: PlayerState,
    cardDef: CardDefinition,
    card: CardInstanceState
): (KickerPayments | undefined)[] {
    const castInstanceId = card.id;
    const kickers = cardDef.kickers ?? [];
    if (kickers.length === 0) return [undefined];

    // CR 702.120a / 702.172a — a mode-derived entry (escalate, spree) is not a
    // caster choice: its count follows the mode combination, which `moves.ts`
    // writes per combination through `withModeDerivedPayments`. Its axis here
    // is pinned at 0 so the kicker cross-product never invents one.
    const axisStates: number[][] = kickers.map((k) =>
        !isCasterChosenCostEntry(k)
            ? [0]
            : k.multi
              ? [0, ...MULTIKICKER_REPEAT_SAMPLES]
              : [0, 1]
    );

    let combos: number[][] = [[]];
    for (let j = 0; j < axisStates.length; j++) {
        const states = axisStates[j];
        const next: number[][] = [];
        const prefixList = combos;
        outer: for (let m = 0; m < prefixList.length; m++) {
            const prefix = prefixList[m];
            for (let i2 = 0; i2 < states.length; i2++) {
                const s = states[i2];
                if (next.length >= MAX_KICKER_COMBINATIONS) break outer;
                next.push(prefix.concat([s]));
            }
        }
        combos = next;
    }

    const variants: (KickerPayments | undefined)[] = [undefined];
    const seen = new Set<string>();
    const comboList = combos;
    for (let j = 0; j < comboList.length; j++) {
        const combo = comboList[j];
        if (combo.every((n) => n === 0)) continue; // the baseline, already included
        const requested: KickerPayments = {};
        combo.forEach((n, i) => {
            if (n > 0) requested[kickers[i].id] = n;
        });
        let canonical: KickerPayments | undefined;
        try {
            canonical = resolveKickerPayments(cardDef, requested);
        } catch {
            // An invalid composition (e.g. two colliding permanent-leg
            // actions) — fail CLOSED, never offer it as a Move.
            continue;
        }
        if (!canonical) continue;
        const key = Object.entries(canonical)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([id, n]) => `${id}:${n}`)
            .join(",");
        if (seen.has(key)) continue;
        seen.add(key);
        // Fail CLOSED on a hand leg — see the file-level bound comment.
        if (kickerCostLegs(cardDef, canonical).some((leg) => leg.hand)) {
            continue;
        }
        if (
            !canPayKickerLegs(
                state,
                player,
                cardDef,
                canonical,
                castInstanceId,
                card
            )
        ) {
            continue;
        }
        variants.push(canonical);
    }
    return variants;
}
