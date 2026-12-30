// Shared, frontend-safe evaluation of the "this permanent enters with N
// counters on it" REPLACEMENT effect (CR 121.6 + CR 614.1c) — issue #1693.
//
// CR 121.6: "If an effect says a permanent enters the battlefield with counters
// on it, those counters are put onto that permanent as it enters." CR 614.1c
// classifies that as a self-replacement effect — it modifies HOW the object
// enters the battlefield. Consequences the engine must honour:
//   * the counters are on the permanent the first instant it is observable;
//     there is never a window where it sits on the battlefield with zero;
//   * nothing goes on the stack and nobody gets priority for the placement;
//   * the clause is NOT an ability, so it never renders on the stack or in the
//     ability list;
//   * state-based actions (CR 704) and the layer system (CR 613) see the
//     counters on their very first look at the new permanent.
//
// Lives under `convex/cards/` (NOT `convex/gre/`) for the same reason
// `entersTapped.ts` does: it is a pure read over a `CardDefinition` plus the
// entering object's cast-time snapshot, so the client can evaluate it too.
// The GRE calls it — via the shared `applyEntersWithCounters` applier in
// `gre/state.ts`, which adds the CR 122.1c keyword-counter grant on top — at
// EVERY permanent-entry site, so the sites can never drift out of sync (the
// same "single oracle" shape `resolveEntersTapped` established for the tapped
// clause). The full census (issue #1693):
//   * `finalizeSpellResolution` — a resolving permanent spell, reading the
//     cast-time X / kicker tally. Its definition is re-derived from the stack
//     item AFTER the resolve, so a Clone that copied something during its own
//     resolution gets the COPIED card's entry counters (CR 707.2);
//   * `stageReanimatedOnBattlefield` — reanimation, a library/hand tutor's
//     "put it onto the battlefield", and blink/flicker returns. Applied above
//     the `entersTappedUnlessPay` early return so a deferred land-entry choice
//     doesn't skip it;
//   * `createTokenPermanents` — ONE call site with two branches (the
//     token-copy path shares the token entry path, so the copy
//     is stamped on before the CR 614 chokepoint reads it). Plain token: the
//     token spec's own `entersWith.counters` (Incubate N), the ONE branch NOT
//     gated by the CR 613.1f ability-loss probe below, because those counters
//     come from the effect CREATING the token, not from an ability of the
//     token, so "loses all abilities" cannot remove them.
//     `copyOf` token: a token COPY inherits the copied card's clause, a
//     copiable value (CR 706.2 / 707.2), and IS gated;
//   * `settleEnteredLand` (`gre/playLand.ts`) — every play-a-land path
//     (hand / exile / graveyard / post-pay-choice). Live:
//     the Mercadian Masques depletion lands (`sets/mmq/colorless.cards.ts`) enter
//     tapped with two depletion counters, so this site is load-bearing.
// A NONMODAL back face entering already transformed ("exile it, then return
// it transformed", `exileAndReturnTransformed` → `stampBackFaceForEntry` in
// `gre/transform.ts`) is no extra site: it reaches
// `stageReanimatedOnBattlefield` pointing at the synthesized back-face
// definition, whose `entersWith.counters` is the face's own
// `CardBackFace.entersWith`, carried through the content-derived id as
// `TokenSpec.copiableEntersWithCounters`. A planeswalker face's
// CR 306.5b starting loyalty is placed beside it, so "an additional loyalty
// counter" lands on top of the printed loyalty.
// Every call but a second one for the same entry also adds what OTHER
// permanents put on as this one enters ("Other creatures you control enter with
// an additional +1/+1 counter on them", `additionalEntryCounters` below).
// Two sites deliberately do NOT run the applier: `finalizeLandEntry`'s
// effect-entry branch (the permanent already got its counters when
// `stageReanimatedOnBattlefield` staged it) and `returnExiledForSource`'s
// noted-counter restore, which MERGES onto the counters the entry placed
// rather than overwriting them.
//
// `gre/scenarioBuilder.ts` is not an entry site — a debug board PLACES a
// permanent — but it defaults an entry's counters to this oracle's output so a
// staged board matches what a real entry would produce.

import { MANA_COLORS } from "../gre/manaColors";
import { tryGetDefinition } from ".";
import { ATTACK_RESTRICTION_CTX } from "./attackRestrictions";
import {
    castProvenanceHolds,
    type CastProvenanceTest,
    type CastRecord,
} from "./castProvenance";
import type { CompiledCdaTerm } from "./compiledStatics";
import { liveStaticEffectsOf } from "./liveStatics";
import type {
    CardDefinition,
    CardType,
    PermanentView,
    StaticEffectStateView,
} from "./types";

/** The card-definition surface that declares the replacement. Structurally
 *  identical to `CardDefinition.entersWith` — restated as a bare shape so this
 *  module stays importable from anywhere without dragging the whole
 *  `CardDefinition` type graph in (mirrors `resolveEntersTapped`'s
 *  parameter). */
export interface EntersWithDeclaration {
    counters?: { type: string; count: EntersWithCount }[];
}

/** The count vocabulary of one entry-counter declaration. See
 *  `CardDefinition.entersWith` for each member; `{ additionalCostPaid }` is
 *  the PER-KICKER twin of `"kicker"` (CR 702.33f), named after the Effect
 *  Script value that reads the same payment record. */
export type EntersWithCount =
    | number
    | "X"
    | "kicker"
    | "sunburst"
    | "additionalCostMv"
    | { readonly additionalCostPaid: string }
    // CR 702.176a — "If you chose to pay this permanent's impending cost, it
    // enters with N time counters on it": N when the entering object's
    // impending cost was paid, else nothing.
    | { readonly ifImpended: number }
    // CR 614.1c + CR 119.3 — "This creature enters with a +1/+1 counter on it
    // if an opponent lost life this turn": N when any opponent of the entering
    // permanent's controller has lost life this turn, else nothing. A board
    // read like `spellsCastThisTurn`, so it counts however the permanent
    // enters.
    | { readonly ifOpponentLostLifeThisTurn: number }
    // CR 614.1c + CR 400.7d — "enters with N counters on it if you cast it
    // [from your hand]", "… if you didn't cast it from your hand": N when the
    // spell that became this permanent, or its absence, answers the question.
    // "You" is the player the permanent enters under (CR 109.5).
    | { readonly ifCast: CastProvenanceTest; readonly count: number }
    // CR 607.2q — "for each [type] card exiled with it": the cards exiled to
    // pay the cost of the spell that became this permanent (Delve, CR 702.66,
    // or any other cast-time exile cost), still in exile as it enters (CR
    // 607.2a — a linked ability "refers only to cards in the exile zone").
    // `types` keeps a card having ANY listed card type ("instant and sorcery
    // card" = an instant OR a sorcery card); absent counts every such card.
    | { readonly cardsExiledWithIt: { readonly types?: readonly CardType[] } }
    // CR 601.2i (issue #9434) — "for each [type] spell you've cast this turn":
    // the entering permanent's CONTROLLER's spells cast during the current
    // turn, read off `PlayerState.spellsCastThisTurn` /
    // `spellTypesCastThisTurn` (Ral, Leyline Prodigy: "for each instant and
    // sorcery spell you've cast this turn"). `types` keeps a spell having ANY
    // listed card type; absent counts every spell. Not a cast-time value: it
    // is read off the board AS the permanent enters, so it counts however the
    // permanent enters (cast, put onto the battlefield, returned transformed).
    | {
          readonly spellsCastThisTurn: {
              readonly types?: readonly CardType[];
          };
      }
    // CR 614.1c + CR 614.12 — "for each creature card in your graveyard",
    // "for each other Elf you control": the static counted set a
    // characteristic-defining size reads (`CompiledCdaTerm`), counted ONCE as
    // the permanent enters, on the board as it is before the permanent is on
    // it (`EntersWithCastValues.countOnEntry`).
    | { readonly countedSet: CompiledCdaTerm };

/** Cast-time values the count vocabulary may read off the entering object.
 *
 *  `chosenX` / `kickerCount` are OPTIONAL and absent for a permanent that was
 *  never cast (reanimation, a library tutor's "put it onto the battlefield")
 *  — CR 107.3b: X is 0 anywhere other than on the stack, and an uncast
 *  permanent was never kicked.
 *
 *  `manaSpentToCast` is deliberately REQUIRED (issue #2378). There are six
 *  producers of this record — the five `applyEntersWithCounters` call sites
 *  censused in this module's header (`createTokenPermanents` contributes two,
 *  one per branch) plus `gre/scenarioBuilder.ts` — and only
 *  ONE of them (a resolving spell) can ever supply a non-empty value. An
 *  optional field would let a SEVENTH producer be added that silently passes
 *  `undefined`; requiring it makes every site state its answer out loud and
 *  turns "a new entry path forgot sunburst" into a compile error rather than a
 *  silent zero. */
export interface EntersWithCastValues {
    /** CR 107.3 — the value chosen for X as the spell was cast. */
    chosenX?: number;
    /** CR 702.33e — how many times the spell was kicked (0/1 for a plain
     *  Kicker, 0..N for Multikicker — Everflowing Chalice). */
    kickerCount?: number;
    /** CR 702.33f — the per-kicker-id payment record (`KickerPayments`), for a
     *  card with two or more Kicker costs whose entry counters differ by WHICH
     *  kicker was paid (the Apocalypse Volvers). The tally above cannot say
     *  that. Absent on the same uncast paths `kickerCount` is. */
    kickerPayments?: Readonly<Record<string, number>>;
    /** CR 118.8 / 608.2h — the mana value of the single card given up to pay
     *  the spell's additional cost (a Kicker's discard leg — Dralnu's Pet),
     *  snapshotted at cast commit because the card has left its zone by the
     *  time the permanent enters. Absent on the same uncast paths
     *  `kickerCount` is, and when no card was given up. */
    additionalCostMv?: number;
    /** CR 702.44b — the per-colour mana ACTUALLY spent to cast the spell whose
     *  resolution is putting this permanent onto the battlefield, as captured
     *  by `manaSpentDelta` (CR 106.10) at the cast-commit step and carried on
     *  the stack item as `notedManaSpent`. `{}` — never `undefined` — at every
     *  entry path that is not "entering from the stack as a resolving spell",
     *  which CR 702.44b makes the only path sunburst counts at all. */
    manaSpentToCast: Record<string, number>;
    /** CR 702.176a — the entering object's impending cost was paid
     *  (`CardInstanceState.impended`, stamped at cast commit). Absent on
     *  every uncast path: only a spell can have had a cost paid for it. */
    impended?: boolean;
    /** CR 607.2q — the card types of each card exiled to pay the cost of the
     *  spell that became this permanent and STILL in exile as it enters (CR
     *  607.2a; a card that left exile is a new object, CR 400.7). Resolved
     *  by the entry site from the stack item's `castExiledCardIds`; absent on
     *  every uncast path, where no cost was paid. */
    cardsExiledWithIt?: readonly { readonly types: readonly string[] }[];
    /** CR 601.2i (issue #9434) — the entering permanent's controller's
     *  spells cast this turn: `total` is `PlayerState.spellsCastThisTurn`,
     *  `byType` its per-card-type split `spellTypesCastThisTurn`. A board
     *  read, not a cast-time value — filled by the GRE's one applier
     *  (`applyEntersWithCounters`, `gre/state.ts`) from the state it is
     *  handed, so no entry site can forget it. Absent reads 0 (a fixture with
     *  no board, a debug placement). */
    spellsCastThisTurn?: {
        readonly total: number;
        readonly byType: Readonly<Partial<Record<CardType, number>>>;
    };
    /** CR 119.3 — some opponent of the entering permanent's controller has
     *  lost life this turn (`GameState.lifeLostThisTurn`). A board read,
     *  filled by the same one applier as `spellsCastThisTurn`; absent reads
     *  false (a fixture with no board, a debug placement). */
    opponentLostLifeThisTurn?: boolean;
    /** CR 400.7d — the cast that became the entering permanent. Absent on
     *  every uncast path, which is that path's true answer: "if you didn't
     *  cast it" holds there. */
    cast?: CastRecord;
    /** CR 109.5 — the player the permanent enters under, filled by the same
     *  one applier as `spellsCastThisTurn`. */
    controllerId?: string;
    /** CR 614.12 — a `countedSet` term counted on the board as the permanent
     *  enters. A board read, filled by the same one applier as
     *  `spellsCastThisTurn`; absent reads 0 (a fixture with no board). */
    countOnEntry?: (term: CompiledCdaTerm) => number;
}

/** CR 601.2i (issue #9434) — how many spells the entering permanent's
 *  controller cast this turn having any of `types` (all of them when `types`
 *  is absent). Sums the per-type tallies of the listed types, so a spell
 *  carrying TWO listed types would count twice: exact for the type sets a
 *  card can name together without overlap (instant and sorcery — no spell is
 *  both), which is every declaration this count serves. */
export function countSpellsCastThisTurn(
    tally: EntersWithCastValues["spellsCastThisTurn"],
    types: readonly CardType[] | undefined
): number {
    if (!tally) return 0;
    if (!types) return Math.max(0, tally.total);
    let n = 0;
    new Set(types).forEach((t) => {
        n += tally.byType[t] ?? 0;
    });
    return Math.max(0, n);
}

/** CR 607.2q — how many of `exiled` (the cards exiled with the entering
 *  object, see `EntersWithCastValues.cardsExiledWithIt`) have any of `types`,
 *  or all of them when `types` is absent. */
export function countCardsExiledWithIt(
    exiled: EntersWithCastValues["cardsExiledWithIt"],
    types: readonly CardType[] | undefined
): number {
    if (!exiled) return 0;
    if (!types) return exiled.length;
    return exiled.filter((c) =>
        c.types.some((t) => types.includes(t as CardType))
    ).length;
}

/** CR 400.7d — whether the cast payment of this card records the mana spent on
 *  it: the card reads the record itself (`noteManaSpent`), or it may enter as a
 *  copy (CR 707.5). A permanent that entered as a copy has the copied card's
 *  abilities, and one of them reading "the mana spent to cast it" means the
 *  mana spent on THIS spell, which no declaration on the copied card can ask
 *  the payment to record. */
export function recordsManaSpentToCast(
    def:
        | Partial<Pick<CardDefinition, "noteManaSpent" | "entersWith">>
        | null
        | undefined
): boolean {
    if (!def) return false;
    return (
        def.noteManaSpent === true ||
        (def.entersWith?.asEnters?.some((c) => c.kind === "copy") ?? false)
    );
}

/** CR 702.44a + CR 105.1 — how many DISTINCT COLORS of mana a record of spent
 *  mana represents.
 *
 *  CR 105.1 names exactly five colors (white, blue, black, red, green), so
 *  `C` — colorless — is skipped: mana spent on the generic part of a cost
 *  contributes the COLOR of the mana that paid it, and generic paid with
 *  colorless mana contributes nothing. It counts COLORS, not symbols and not
 *  pips: `{R}{R}` spent is one color, `{W}{U}{B}{R}{G}` is five. The cap is
 *  therefore five, structurally — there are only five keys it can match. */
export function distinctColorsSpent(spent: Record<string, number>): number {
    let n = 0;
    const colorList = MANA_COLORS;
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        if (color === "C") continue;
        if ((spent[color] ?? 0) > 0) n++;
    }
    return n;
}

/** CR 121.6 / 614.1c — resolves a permanent's declared entry counters into a
 *  concrete `{ counterType: count }` delta, applied AS the permanent enters.
 *
 *  Entries of the same counter type SUM (that is what lets "if this creature
 *  was kicked, it enters with five +1/+1 counters" be five `count: "kicker"`
 *  entries — the established idiom, `inv/green.cards.ts` Llanowar Elite — instead of
 *  a bespoke multiplier field). Non-positive results are dropped: an unkicked
 *  kicker card and an X=0 cast both enter with no counters at all, not with a
 *  zero-valued counter entry. */
export function resolveEntersWithCounters(
    def: { entersWith?: EntersWithDeclaration } | undefined,
    cast: EntersWithCastValues
): Record<string, number> {
    const delta: Record<string, number> = {};
    const declared = def?.entersWith?.counters;
    if (!declared || declared.length === 0) return delta;
    for (let i = 0; i < declared.length; i++) {
        const entry = declared[i];
        const n =
            entry.count === "X"
                ? Math.max(0, cast.chosenX ?? 0)
                : entry.count === "kicker"
                  ? Math.max(0, cast.kickerCount ?? 0)
                  : entry.count === "additionalCostMv"
                    ? Math.max(0, cast.additionalCostMv ?? 0)
                    : typeof entry.count === "object" &&
                        "countedSet" in entry.count
                      ? Math.max(
                            0,
                            cast.countOnEntry?.(entry.count.countedSet) ?? 0
                        )
                      : typeof entry.count === "object" &&
                          "cardsExiledWithIt" in entry.count
                        ? countCardsExiledWithIt(
                              cast.cardsExiledWithIt,
                              entry.count.cardsExiledWithIt.types
                          )
                        : typeof entry.count === "object" &&
                            "spellsCastThisTurn" in entry.count
                          ? countSpellsCastThisTurn(
                                cast.spellsCastThisTurn,
                                entry.count.spellsCastThisTurn.types
                            )
                          : typeof entry.count === "object" &&
                              "ifOpponentLostLifeThisTurn" in entry.count
                            ? // CR 614.1c + CR 119.3 — the count only when an
                              // opponent has lost life this turn.
                              cast.opponentLostLifeThisTurn === true
                                ? entry.count.ifOpponentLostLifeThisTurn
                                : 0
                            : typeof entry.count === "object" &&
                                "ifImpended" in entry.count
                              ? // CR 702.176a — the impending count, only when that
                                // cost was paid for the entering object.
                                cast.impended === true
                                  ? entry.count.ifImpended
                                  : 0
                              : typeof entry.count === "object" &&
                                  "ifCast" in entry.count
                                ? // CR 400.7d — the printed count, only when
                                  // the cast answers the question.
                                  castProvenanceHolds(
                                      entry.count.ifCast,
                                      cast.cast,
                                      cast.controllerId ?? ""
                                  )
                                    ? entry.count.count
                                    : 0
                                : typeof entry.count === "object"
                                  ? // CR 702.33f — "if this creature was kicked with its
                                    // {1}{U} kicker": how many times THAT kicker was paid,
                                    // read by id. An unknown id reads 0 (fail-closed, the
                                    // `kickerPaidCount` rule in `gre/kicker.ts`, not
                                    // imported here to keep this module frontend-light).
                                    Math.max(
                                        0,
                                        cast.kickerPayments?.[
                                            entry.count.additionalCostPaid
                                        ] ?? 0
                                    )
                                  : // CR 702.44a — Sunburst: "it enters with a charge counter
                                    // on it for each color of mana spent to cast it" (a +1/+1
                                    // counter instead if the object is entering as a creature,
                                    // ignoring type-changing effects — which is why the counter
                                    // TYPE is declared per card and this vocabulary word only
                                    // supplies the COUNT). CR 702.44b restricts it to a
                                    // resolving spell, which is exactly the one entry site that
                                    // can pass a non-empty `manaSpentToCast`.
                                    entry.count === "sunburst"
                                    ? distinctColorsSpent(cast.manaSpentToCast)
                                    : entry.count;
        if (n <= 0) continue;
        delta[entry.type] = (delta[entry.type] ?? 0) + n;
    }
    return delta;
}

/** CR 614.1c + 613.1f (issue #1882) — would a layer-6 "loses all abilities"
 *  static ALREADY on the battlefield apply to `entering` once it has entered?
 *
 *  "[This permanent] enters with N counters on it" is a replacement effect
 *  GENERATED BY AN ABILITY of the permanent (CR 614.1c). An effect that removes
 *  all of a permanent's abilities removes that one too, so the permanent enters
 *  with NO counters at all — the canonical Blood Moon / Dark Depths ruling, and
 *  equally Humility, Titania's Song, and Blood Moon's CR 305.7 land-type change
 *  (which the catalogue models as a paired `ability-loss` static, `drk/red.cards.ts`).
 *
 *  A PROBE, not a read of materialized state: at every entry site the permanent
 *  is not yet reconciled against the board (`applyExistingGrantsTo` runs AFTER
 *  the counter applier), so `abilitiesSuppressedBy` is still empty and cannot be
 *  consulted. Instead this scans every permanent already on the battlefield for
 *  `ability-loss` statics and asks each one's own `applies` predicate about the
 *  newcomer — the exact shape `entersTappedByReplacement` (`entersTapped.ts`)
 *  uses for the tapped clause, and card-agnostic for the same reason (the
 *  predicate owns the type/supertype filter, so no card is hardcoded here).
 *
 *  `entering` is skipped as a SOURCE: `finalizeSpellResolution` pushes the
 *  permanent onto the battlefield before calling the applier, so it would
 *  otherwise scan itself.
 *
 *  NOT applicable to counters a token is created with (`TokenSpec.entersWith`,
 *  Incubate N): those come from the resolving effect that creates the token, not
 *  from an ability of the token, so ability-loss cannot remove them. That site
 *  opts out explicitly — see `applyEntersWithCounters`'s `fromCreatingEffect`. */
export function entryAbilitiesSuppressed(
    entering: PermanentView,
    state: StaticEffectStateView
): boolean {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const sourceList = player.battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            if (source.id === entering.id) continue;
            const cardId = (source.card as { id?: string }).id;
            if (!cardId) continue;
            const def = tryGetDefinition(cardId);
            if (!def?.staticEffects) continue;
            const effectList = def.staticEffects;
            for (let k = 0; k < effectList.length; k++) {
                const effect = effectList[k];
                if (effect.kind !== "ability-loss") continue;
                if (effect.applies(entering, source, ATTACK_RESTRICTION_CTX)) {
                    return true;
                }
            }
        }
    }
    return false;
}

/** CR 614.1c / 614.12 — the counters OTHER permanents' "<permanents> enter with
 *  an additional <kind> counter on them" effects give `entering`, whose
 *  `controllerId` is already the player it enters under. The source must be on
 *  the battlefield before the event: `entering` itself never counts, and
 *  `enteringTogether` names the members of a simultaneous entry the caller has
 *  already put there. */
export function additionalEntryCounters(
    entering: PermanentView,
    state: StaticEffectStateView,
    enteringTogether: ReadonlySet<string> | undefined
): Record<string, number> {
    const delta: Record<string, number> = {};
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const sourceList = playerList[i].battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            if (source.id === entering.id) continue;
            if (enteringTogether?.has(source.id)) continue;
            const effectList = liveStaticEffectsOf(source);
            for (let k = 0; k < effectList.length; k++) {
                const effect = effectList[k];
                if (effect.kind !== "additional-entry-counters") continue;
                const ctx = ATTACK_RESTRICTION_CTX;
                if (effect.condition && !effect.condition(source, state, ctx))
                    continue;
                if (!effect.applies(entering, source, state, ctx)) continue;
                const n = effect.countFor(source, state);
                if (n <= 0) continue;
                delta[effect.counterType] =
                    (delta[effect.counterType] ?? 0) + n;
            }
        }
    }
    return delta;
}
