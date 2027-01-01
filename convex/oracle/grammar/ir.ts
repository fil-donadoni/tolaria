/**
 * The intermediate form — what a slot grammar produces and `lower.ts` consumes.
 *
 * The IR exists so that "did we understand the line?" and "how does the engine
 * encode it?" are separate questions with separate failure modes, and so the
 * Card Zoom engine view (PRD #2693) has something to render that is closer to
 * the sentence than a `CardDefinition` is.
 *
 * It is a CLOSED discriminated union, and `lower.ts` switches on `kind` with an
 * exhaustiveness check. Adding a slot without lowering it is a type error, not
 * a card that compiles to a definition missing an ability.
 */

import type {
    AlternativeCost,
    Color,
    BoardManaAmountSource,
    EffectCardFilter,
    KeywordTypeParameter,
    ManaCost,
    ModeSelection,
    PermanentFilter,
    TargetRequirement,
} from "../../cards/types";
import type { GiftKind } from "../../cards/abilities/gift";
import type { Phase } from "../../gre/types";
import type { ActivationCostIR } from "./shared/cost";
import type { DescriptorIR } from "./shared/targetFilter";
import type { TriggerConditionIR } from "./shared/condition";
import type { ModeCountUpgradeIR } from "./shared/modeCount";
import type { EffectSentenceIR, RestrictionIR } from "./shared/effectClause";
import type { StaticClauseIR } from "./shared/staticClause";
import type { TriggerHeadIR } from "./shared/triggerHead";

/** One keyword ability named on a keyword line (CR 702.1). */
export interface KeywordIR {
    /** Mechanics Registry row id — the single name authority. */
    readonly registryId: string;
    /** The string the engine reads out of `staticAbilities[]`. */
    readonly ability: string;
    /** Registry status; `planned` is a quarantine reason, never a silent pass. */
    readonly status: "implemented" | "planned" | "out-of-scope";
}

/** CR 700.2 — the cardinality a modal head prints, its condition in the
 *  sentence's own words until lowering names the cost it reads. */
export type ModeSelectionIR = Omit<ModeSelection, "when"> & {
    readonly when?: ModeCountUpgradeIR;
};

/**
 * CR 700.2 — one bullet of a modal spell.
 *
 * The bullet's own text is kept beside its sentences because a mode has a
 * DISPLAY identity the engine shows in the picker (`SpellMode.label` /
 * `oracleText`) as well as a resolution body, and neither is derivable from
 * the other.
 */
export interface SpellModeIR {
    /** The bullet, without its marker and without its full stop. */
    readonly text: string;
    readonly effects: readonly EffectSentenceIR[];
    /** CR 700.2i / 107.18 — the {P} symbols a pawprint mode prints. */
    readonly pawprints?: number;
    /** CR 700.2h — the additional cost a spree (CR 702.172a) or tiered
     *  (CR 702.183a) mode lists before its effect, that cost as printed, and a
     *  tiered mode's printed name. */
    readonly modeCost?: {
        readonly keyword: "spree" | "tiered";
        readonly printed: string;
        readonly mana: ManaCost;
        readonly name?: string;
    };
}

/** CR 702.34a — the cost of casting the card from a graveyard. */
export interface FlashbackCostIR {
    readonly mana?: ManaCost;
    /** CR 701.21a — the non-mana half, e.g. Lava Dart's "Sacrifice a Mountain". */
    readonly sacrifice?: PermanentFilter;
    /** CR 701.21a — how many the sacrifice takes when more than one ("Sacrifice
     *  three creatures", Dread Return). */
    readonly sacrificeCount?: number;
    /** CR 118.8 / 701.26a — "Tap three untapped white creatures you control"
     *  (Battle Screech). */
    readonly tap?: { readonly filter: PermanentFilter; readonly count: number };
    /** CR 119.4 — the "Pay N life" leg, e.g. Deep Analysis's "Pay 3 life". */
    readonly life?: number;
    /** CR 702.34a / 107.3a — "Exile X blue cards from your graveyard": the
     *  caster-announced X; `color` filters the eligible cards (CR 105.2). */
    readonly exileXFromGraveyard?: { readonly color?: Color };
    /** CR 701.9a — the "Discard a card" leg, e.g. Twinned Vision's. */
    readonly discard?: { readonly count: number };
}

/**
 * CR 702.33a — ONE Kicker cost, as printed on a "Kicker …" line.
 *
 * Carries the cost in the engine's own leg vocabulary (`CostLegs`, ADR 0079)
 * rather than as cost atoms: every leg below is a field a `KickerCost` already
 * declares, and an atom with no such field was refused by the grammar, so
 * there is nothing left for lowering to narrow. The `id` is NOT here — it is a
 * fact about the card's whole kicker list (a lone Kicker is `"kicker"`, an
 * "and/or" pair names each one by its colour), assigned in `lower.ts`.
 */
export interface KickerIR {
    /** The cast-dialog text, as the catalogue writes it ("Kicker {2}{U}",
     *  "Kicker—Sacrifice a land") — the printed cost without its stop. */
    readonly description: string;
    readonly mana?: ManaCost;
    /** CR 119.4 — "Pay N life". */
    readonly life?: number;
    /** CR 701.21a — "Sacrifice <N> <permanents>". */
    readonly sacrifice?: {
        readonly filter: PermanentFilter;
        readonly count: number;
    };
    /** CR 701.9a — "Discard <N> <cards>": the cards leave the caster's hand. */
    readonly discard?: {
        readonly filter: EffectCardFilter;
        readonly count: number;
    };
    /** CR 702.33c — Multikicker: payable any number of times. */
    readonly multi: boolean;
    /** CR 701.59c — "you may collect evidence N" as an optional additional
     *  cost: the threshold. Marks the entry `keyword: "collect-evidence"`. */
    readonly collectEvidence?: number;
    /** CR 702.56a — Replicate: the entry is `keyword: "replicate"`, whose
     *  engine row adds the cast-copy trigger. Always `multi`. */
    readonly replicate?: boolean;
    /** CR 701.68a / 118.8b — "you may blight N" as an optional additional
     *  cost: the N -1/-1 counters one creature you control takes. Marks the
     *  entry `keyword: "blight"`. */
    readonly blight?: number;
}

/**
 * CR 118.9 — ONE alternative cost, as printed on a "You may … rather than pay
 * this spell's mana cost." line, in the engine's own leg vocabulary
 * (`AlternativeCost`, `CostLegs`): every field below is one the engine already
 * pays, so lowering narrows nothing.
 */
export interface AlternativeCostIR {
    readonly id: string;
    readonly description: string;
    /** CR 118.9 — mana paid instead of the printed mana cost. */
    readonly mana?: NonNullable<AlternativeCost["mana"]>;
    /** CR 701.9 discard / CR 701.13 exile, from the payer's hand. */
    readonly hand?: NonNullable<AlternativeCost["hand"]>;
    /** CR 701.21a sacrifice / CR 400.3 return to hand, of permanents the
     *  payer controls. */
    readonly permanent?: NonNullable<AlternativeCost["permanent"]>;
    /** CR 701.13 exile, from the TOP of the payer's own graveyard (CR 404.2). */
    readonly graveyard?: NonNullable<AlternativeCost["graveyard"]>;
    /** When the cost may be chosen at all; absent = always. */
    readonly condition?: AlternativeCost["condition"];
    /** CR 701.20a — paying the cost reveals the payer's hand. */
    readonly revealHand?: true;
}

/** What a mana ability adds (CR 605.1a). */
/**
 * CR 605.1a — a rider SENTENCE after a mana production: a non-mana additional
 * effect the ability carries and still resolves without the stack (the Wall of
 * Roots shape). Each lowers to the one `ActivatedAbility` field the engine
 * already reads for it — except a draw, which disqualifies the mana ability.
 */
export type ManaRiderIR =
    /** "This land deals N damage to you" after a FIXED production
     *  (`dealsDamageToControllerOnTap`, Ancient Tomb). */
    | { readonly kind: "damage-to-controller"; readonly amount: number }
    /** CR 605.1a — "Draw a card" (Chromatic Sphere): the draw moves a card
     *  from a library, so the ability is NOT a mana ability and lowers to a
     *  stack ability (`lowerActivated.ts`'s `lowerDrawingManaShape`). */
    | { readonly kind: "draw-card" }
    /** CR 122.1 / 701.21 — "If there are no <kind> counters on this land,
     *  sacrifice it" (`sacrificesSourceWhenNoCountersRemain`, the depletion
     *  lands). */
    | { readonly kind: "sacrifice-without-counters"; readonly counter: string }
    /** CR 502.3 — "During your next untap step, as you untap your
     *  permanents, return this land to its owner's hand"
     *  (`manaAbilityEffects` → `returnToHandAtNextUntap $source`, Undiscovered
     *  Paradise; issue #5509). */
    | { readonly kind: "return-source-at-next-untap" }
    /** CR 602.5b — "Activate only once each turn." (`oncePerTurn`, an
     *  activation gate rather than a tap-route effect). */
    | { readonly kind: "once-per-turn" }
    /** CR 602.5e — "Activate only as an instant." (`instantSpeedOnly`): only
     *  with priority, never to pay a cost. */
    | { readonly kind: "instant-only" }
    /** CR 106.6 — "This mana can't be spent to cast nonartifact spells."
     *  (`manaRestriction: "not-nonartifact-spell"`). */
    | { readonly kind: "not-nonartifact-spells" }
    /** CR 106.6 — "Spend this mana only to cast a creature spell."
     *  (`manaRestriction: "creature-spell"`). */
    | { readonly kind: "creature-spells-only" }
    /** CR 106.6 — "Spend this mana only to cast an instant or sorcery spell."
     *  (`manaRestriction: "instant-or-sorcery-spell"`). */
    | { readonly kind: "instant-or-sorcery-spells-only" }
    /** CR 106.6 — "… creature spells with mana value 4 or greater or creature
     *  spells with {X} in their mana costs."
     *  (`manaRestriction: "creature-spell-mv4-or-x"`). */
    | { readonly kind: "creature-spells-mv4-or-x-only" }
    /** CR 602.1b — "Activate only if A or if B." after a production: either
     *  clause opens the ability (`activationCondition`'s `anyOf`). */
    | {
          readonly kind: "activate-only-if-any";
          readonly clauses: readonly ManaActivationClauseIR[];
      };

/** One clause of a mana ability's "Activate only if …" rider. */
export type ManaActivationClauseIR =
    /** CR 400.7 — "this land entered this turn": the source's entry stamp. */
    | { readonly kind: "source-entered-this-turn" }
    /** CR 109.5 — "you control a <permanent>": at least one match among the
     *  controller's permanents. */
    | { readonly kind: "you-control-a"; readonly filter: PermanentFilter };

export type ManaProductionIR =
    | {
          readonly kind: "fixed";
          readonly mana: ManaCost;
          readonly riders?: readonly ManaRiderIR[];
      }
    | {
          readonly kind: "choice";
          readonly riders?: readonly ManaRiderIR[];
          readonly options: readonly ManaCost[];
          /**
           * CR 605.1a — the painland rider: "This land deals N damage to
           * you" on a CHOICE production, gated on the coloured pick (`cards/
           * types.ts`'s `dealsDamageToControllerOnColoredTap`, Adarkar
           * Wastes). Absent on a plain choice ("{T}: Add {B} or {R}."). The
           * SAME sentence after a FIXED production is the unconditional
           * `dealsDamageToControllerOnTap` rider (Ancient Tomb) — a
           * different field, a different grammar rule, not carried here.
           */
          readonly dealsDamageToControllerOnColoredTap?: number;
      }
    /**
     * CR 608.2h / 605.1a — "Add {G} for each creature you control": `unit`
     * added once per permanent `filter` matches when the ability resolves
     * (`ActivatedAbility.manaAmountSource`, Gaea's Cradle). The filter's
     * `controllerRelation` carries "you control"; its absence is "on the
     * battlefield" (CR 109.2 — every player's permanents).
     */
    | {
          readonly kind: "for-each";
          readonly unit: ManaCost;
          readonly filter: PermanentFilter;
          readonly riders?: readonly ManaRiderIR[];
      }
    /**
     * CR 608.2d + CR 608.2h — the activator picks one of `options` and gets it
     * times `amount`, read when the ability resolves
     * (`ActivatedAbility.manaAmountSource` beside `manaChoices`): "X mana of
     * any one color, where X is <self>'s power" (Helga, Skittish Seer),
     * "Choose a color. Add an amount of mana of that color equal to the number
     * of <permanents>" (Three Tree City).
     */
    | {
          readonly kind: "scaled-choice";
          readonly options: readonly ManaCost[];
          readonly amount: BoardManaAmountSource;
          readonly riders?: readonly ManaRiderIR[];
      }
    /**
     * CR 106.7 — "one mana of any type that a land you control could
     * produce": the offered set is read off the board when the ability
     * resolves (`ActivatedAbility.manaColorSource`, Reflecting Pool). `read`
     * is the printed word: "type" ({C} included, CR 106.1b) or "color" (the
     * five colours only, CR 106.1a — "any color that a land an opponent
     * controls could produce", Fellwar Stone).
     */
    | {
          readonly kind: "board-choice";
          readonly read: "type" | "color";
          readonly filter: PermanentFilter;
          readonly riders?: readonly ManaRiderIR[];
      }
    /**
     * CR 614.12a — "one mana of the chosen color": the colour the source
     * stored as it entered (`manaColorSource: { colors: "chosen-color" }`).
     * `lower.ts` ties it to the as-enters choice on the same card.
     */
    | {
          readonly kind: "chosen-color";
          readonly riders?: readonly ManaRiderIR[];
      }
    /**
     * CR 701.10f — "Double the amount of each type of unspent mana you have":
     * for each type of mana, as much again as the activator's pool holds once
     * the cost is paid (Doubling Cube).
     */
    | {
          readonly kind: "double-unspent";
          readonly riders?: readonly ManaRiderIR[];
      }
    /**
     * CR 608.2d + CR 118.12a — "Choose a color. Add one mana of that color
     * unless any player pays {1}": the pick, then the offer of `cost` to each
     * player in turn, then the mana if nobody paid (Rhystic Cave).
     */
    | {
          readonly kind: "chosen-color-unless-any-player-pays";
          readonly cost: ManaCost;
          readonly riders?: readonly ManaRiderIR[];
      };

export type SlotIR =
    | { readonly kind: "keywords"; readonly keywords: readonly KeywordIR[] }
    /**
     * CR 702.5a — "Enchant [object]": what an Aura spell can target and what
     * the Aura can enchant. Kept as the `TargetRequirement` the engine reads
     * it from (`resolveEnchantRestriction`), because the descriptor's two
     * sites — cast-time target and attachment legality — are one field there.
     * The two READ different subsets of it, though: attachment legality keeps
     * only the card types (docs/findings/3825-aura-attachment-legality-reads-
     * only-card-types.md).
     */
    | {
          readonly kind: "enchant";
          readonly requirement: TargetRequirement;
      }
    /**
     * CR 702.33a / 702.33c / 702.33f — a "Kicker [cost]", "Kicker [cost 1]
     * and/or [cost 2]" or "Multikicker [cost]" line: one or two independently
     * payable additional costs, lowered onto `CardDefinition.kickers`.
     */
    | { readonly kind: "kicker"; readonly kickers: readonly KickerIR[] }
    /**
     * CR 118.9 — a "You may [cost] rather than pay this spell's mana cost."
     * line, lowered onto `CardDefinition.alternativeCosts`.
     */
    | { readonly kind: "alternative-cost"; readonly cost: AlternativeCostIR }
    | {
          readonly kind: "mana-ability";
          readonly cost: ActivationCostIR;
          readonly produces: ManaProductionIR;
          /** CR 702.178a — printed behind "Max speed —": the object has the
           *  ability only as long as "your" speed is 4. */
          readonly maxSpeed?: true;
          /** CR 702.177a — printed behind "Exhaust —": activate only once. */
          readonly exhaust?: true;
      }
    /**
     * CR 113.3b — an activated ability that uses the stack. Its cost is the
     * SAME `ActivationCostIR` a mana ability carries (CR 602.1a makes no
     * distinction), and the split between the two IR nodes is only about how
     * they lower: a mana ability's effect is a mana descriptor and
     * `useStack: false` (CR 605.3a), everything else is an Effect Script.
     */
    | {
          readonly kind: "activated";
          readonly cost: ActivationCostIR;
          readonly effects: readonly EffectSentenceIR[];
          readonly restrictions: readonly RestrictionIR[];
          /** CR 702.178a — printed behind "Max speed —": the object has the
           *  ability only as long as "your" speed is 4. */
          readonly maxSpeed?: true;
          /** CR 702.177a — printed behind "Exhaust —": activate only once. */
          readonly exhaust?: true;
          /** CR 601.2f — "This ability costs {N} less to activate for each
           *  <permanents you control>". */
          readonly selfReduction?: SelfActivationReductionIR;
      }
    /**
     * CR 113.3c — a triggered ability: a trigger EVENT, an optional CR 603.4
     * intervening-if, and one or more effect sentences. The head is kept in
     * the sentence's vocabulary (`self-enters`) rather than the engine's
     * (`PERMANENT_ENTERED` + `scope: "self"`) for the reason this file's
     * header gives: a lowering bug must not read as a parse bug.
     */
    | {
          readonly kind: "triggered";
          readonly head: TriggerHeadIR;
          readonly condition?: TriggerConditionIR;
          /** CR 603.2 — "This ability triggers only twice each turn.": the
           *  most times the ability triggers in one turn, per source. */
          readonly maxTriggersPerTurn?: number;
          /** CR 608.2c — "… unless it came under your control this turn": the
           *  body's one instruction is skipped when its source came under its
           *  controller's control this turn, read as the ability resolves. */
          readonly unlessSourceCameUnderControlThisTurn?: true;
          /** CR 603.2h — "Do this only once each turn.": the body's one
           *  optional instruction is taken at most once each turn. */
          readonly oncePerTurnAction?: true;
          /** CR 603.7a / 603.7b — "Until end of turn, whenever …": printed on
           *  a spell, whose resolution creates the ability for that turn. */
          readonly untilEndOfTurn?: true;
          readonly effects: readonly EffectSentenceIR[];
      }
    /**
     * CR 700.2b — a triggered ability whose body is a mode list: the head, then
     * "choose one —" or "choose one. If …", and its bullets. The modes are the body, so no `effects`
     * ride beside them (`TriggeredAbility.modes` excludes a body).
     */
    | {
          readonly kind: "triggered-modal";
          readonly head: TriggerHeadIR;
          readonly modes: readonly SpellModeIR[];
          /** CR 700.2 — how many modes the head prints; absent = exactly one. */
          readonly selection?: ModeSelectionIR;
      }
    /**
     * CR 715.2b / 715.2c — a Saga's chapter line: the chapter numbers its
     * symbols name, and the effect that triggers on any of them.
     */
    | {
          readonly kind: "chapter";
          readonly chapters: readonly number[];
          readonly effects: readonly EffectSentenceIR[];
      }
    /**
     * CR 113.3d — a continuous static ability written as a sentence rather
     * than as a keyword. Unlike every other member this one carries no
     * effects: a static ability never resolves, so there is nothing for the
     * Effect Script interpreter to run and the whole meaning is in the clause.
     */
    | { readonly kind: "static"; readonly clause: StaticClauseIR }
    /**
     * CR 113.3a — the rules text of an instant or sorcery: an instruction
     * carried out on resolution and then gone (CR 608.2n), with no permanent
     * to hang an ability on. Its body is the SAME sentence list an activated
     * or triggered ability's is, which is the whole reason the effect-sentence
     * sub-grammar is shared: "Destroy target creature." means one thing, and
     * where it is printed changes only where the resulting Effect Script hangs.
     */
    | { readonly kind: "spell"; readonly effects: readonly EffectSentenceIR[] }
    /**
     * CR 700.2 — a modal spell. Its modes are the ONE place a card carries
     * several independent bodies with several independent target requirements,
     * so they cannot collapse into the `spell` member above: folding them into
     * one effect list would compile a spell that does one of N things into a
     * spell that does all N.
     */
    | {
          readonly kind: "spell-modal";
          readonly modes: readonly SpellModeIR[];
          /** CR 700.2 — how many modes the head prints; absent = exactly one. */
          readonly selection?: ModeSelectionIR;
      }
    /**
     * CR 601.2f / 118.8 — "As an additional cost to cast this spell, …". Its
     * own printed line, and not an effect at all: it is paid as the spell is
     * CAST (CR 601.2h), so a grammar that read it as a resolution instruction
     * would make an unpayable spell castable and then do the cost's work to
     * the wrong player at the wrong time.
     */
    | { readonly kind: "additional-cost"; readonly cost: ActivationCostIR }
    /**
     * CR 701.43d — "You may exert this creature as it attacks.": an optional
     * cost to attack, and the "When you do, …" ability printed in the same
     * paragraph, which is linked to it (CR 607.2h). One line, two abilities:
     * `linked` is the second as a line of its own.
     */
    | {
          readonly kind: "exert-offer";
          readonly offer: string;
          readonly linked?: LineParse;
      }
    /** CR 701.61a + 601.2b — "forage or pay {B}": the caster announces which. */
    | {
          readonly kind: "additional-forage-or-mana";
          readonly mana: ManaCost;
          /** The printed symbols, for the leg's picker label. */
          readonly printed: string;
      }
    /** CR 601.2b — "discard a card or pay {5}", "sacrifice a creature or pay
     *  {3}", "pay {4} or sacrifice …": the caster announces which. */
    | {
          readonly kind: "additional-cost-or-mana";
          readonly cost: ActivationCostIR;
          /** The printed halves, for the two legs' picker labels. */
          readonly printedCost: string;
          readonly mana: ManaCost;
          readonly printed: string;
          /** The mana half is printed first, so its leg is offered first. */
          readonly manaFirst?: boolean;
      }
    /** CR 702.34a — a "Flashback [cost]" line (a graveyard-cast permission). */
    | { readonly kind: "flashback"; readonly cost: FlashbackCostIR }
    /**
     * CR 601.3 + CR 506.1 — "Cast this spell only during combat [after
     * blockers are declared]." The spell's own casting window, a cast-time
     * prohibition (not an effect), lowered onto
     * `CardDefinition.castPhaseRestriction`: the steps it may be cast in.
     */
    | { readonly kind: "cast-window"; readonly phases: readonly Phase[] }
    /**
     * CR 702.29a — a "Cycling [cost]" line: an activated ability usable from
     * the hand, lowered through the `cyclingAbility` factory the catalogue
     * uses, so the compiled ability IS the hand-written one.
     */
    | { readonly kind: "cycling"; readonly cost: ManaCost }
    /**
     * CR 702.29e — a "[Type]cycling [cost]" line: the same cycling ability
     * with a library search for its type parameter, lowered through the
     * `typecyclingAbility` factory the catalogue uses.
     */
    | {
          readonly kind: "typecycling";
          readonly cost: ManaCost;
          readonly parameter: KeywordTypeParameter;
      }
    /**
     * CR 702.35a — a "Madness [cost]" line: the cost to cast the card when it
     * is discarded, lowered onto `CardDefinition.madness`.
     */
    | { readonly kind: "madness"; readonly cost: ManaCost }
    /**
     * CR 702.170a — a "Plot [cost]" line: the cost of the plot special action,
     * lowered onto `CardDefinition.plot`.
     */
    | { readonly kind: "plot"; readonly cost: ManaCost }
    /**
     * CR 702.143a — a "Foretell [cost]" line: the cost a foretold card is cast
     * for from exile, lowered onto `CardDefinition.foretell`.
     */
    | { readonly kind: "foretell"; readonly cost: ManaCost }
    /**
     * CR 702.180a — a "Harmonize [cost]" line: the alternative cost a card is
     * cast for from its owner's graveyard, lowered onto
     * `CardDefinition.harmonize`.
     */
    | { readonly kind: "harmonize"; readonly cost: ManaCost }
    /**
     * CR 702.187b — a "Mayhem [cost]" line: the alternative cost a card its
     * owner discarded this turn is cast for from their graveyard, lowered onto
     * `CardDefinition.mayhem`. The costless form is a registry keyword.
     */
    | { readonly kind: "mayhem"; readonly cost: ManaCost }
    /**
     * CR 702.41a — an "Affinity for [text]" line whose text is one type
     * noun: the printed plural and the type parameter it counts, lowered
     * through the `affinity` factory onto the declared keyword AND its self
     * cost reduction.
     */
    | {
          readonly kind: "affinity";
          readonly quality: string;
          readonly parameter: KeywordTypeParameter;
      }
    /**
     * CR 702.94a — a "Miracle [cost]" line: the cost a card revealed as its
     * owner's first draw of the turn is cast for, lowered onto
     * `CardDefinition.miracle`.
     */
    | { readonly kind: "miracle"; readonly cost: ManaCost }
    /**
     * CR 702.47a — a "Splice onto [quality] [cost]" line: the cost its owner
     * pays to reveal it from hand as they cast a spell of that subtype,
     * lowered onto `CardDefinition.splice`. `description` is the printed line,
     * as the catalogue writes it ("Splice onto Arcane {2}{R}{R}").
     */
    | {
          readonly kind: "splice";
          readonly subtype: string;
          readonly cost: ManaCost;
          readonly description: string;
      }
    /**
     * CR 702.96a — an "Overload [cost]" line: the alternative cost that turns
     * every "target" of the spell into "each", lowered onto
     * `CardDefinition.overload`. `description` is the printed line, as the
     * catalogue writes it ("Overload {2}{W}{W}").
     */
    | {
          readonly kind: "overload";
          readonly cost: ManaCost;
          readonly description: string;
      }
    /**
     * CR 702.37e — a "Morph [cost]" line: the cost to turn the permanent face
     * up, lowered onto `CardDefinition.morph`.
     */
    | { readonly kind: "morph"; readonly cost: ManaCost }
    /**
     * CR 702.176a — an "Impending N—[cost]" line: the alternative cost,
     * lowered onto `CardDefinition.impending`, and the `"impending N"`
     * keyword string the `getDefinition` seam expands into the keyword's
     * other three abilities. `description` is the printed line.
     */
    | {
          readonly kind: "impending";
          readonly count: number;
          readonly cost: ManaCost;
          readonly description: string;
      }
    /**
     * CR 702.62a — a "Suspend N—[cost]" line: the cost of the suspend special
     * action, lowered onto `CardDefinition.suspend`, and the `"suspend N"`
     * keyword string the `getDefinition` seam expands into the keyword's two
     * exile-zone triggered abilities.
     */
    | {
          readonly kind: "suspend";
          readonly count: number;
          readonly cost: ManaCost;
      }
    /**
     * CR 702.185a — a "Warp [cost]" line: the alternative cost, lowered onto
     * `CardDefinition.warp`, and the `"warp"` keyword `gre/warp.ts` reads.
     * `description` is the printed line.
     */
    | {
          readonly kind: "warp";
          readonly cost: ManaCost;
          readonly description: string;
      }
    /**
     * CR 702.103a — a "Bestow [cost]" line: the alternative cost, lowered onto
     * `CardDefinition.bestow`, which the `getDefinition` seam expands into the
     * bestowed Aura's characteristics. `description` is the printed line.
     */
    | {
          readonly kind: "bestow";
          readonly cost: ManaCost;
          readonly description: string;
      }
    /**
     * CR 702.137a — a "Spectacle [cost]" line: an alternative cost available
     * only if an opponent lost life this turn, lowered onto one
     * `CardDefinition.alternativeCosts` entry. `description` is the printed
     * line.
     */
    | {
          readonly kind: "spectacle";
          readonly cost: ManaCost;
          readonly description: string;
      }
    /**
     * CR 702.188a — a "Web-slinging [cost]" line: an alternative cost of the
     * printed mana plus returning a tapped creature the caster controls,
     * lowered onto one `CardDefinition.alternativeCosts` entry. `description`
     * is the printed line.
     */
    | {
          readonly kind: "web-slinging";
          readonly cost: ManaCost;
          readonly description: string;
      }
    /**
     * CR 702.30a — an "Echo [cost]" line, lowered onto `CardDefinition.echo`
     * (ADR 0155): the `getDefinition` expander derives the upkeep trigger.
     */
    | { readonly kind: "echo"; readonly cost: ManaCost }
    /**
     * CR 702.24a — a "Cumulative upkeep [cost]" line (the printed, one-age-
     * counter cost), lowered onto `CardDefinition.cumulativeUpkeep`.
     */
    | {
          readonly kind: "cumulativeUpkeep";
          readonly cost: ManaCost | { readonly life: number };
      }
    /**
     * CR 702.6a — an "Equip [cost]" line: an activated ability of the
     * Equipment, lowered through the catalogue's `equipAbility` factory.
     */
    | { readonly kind: "equip"; readonly cost: ManaCost }
    /**
     * CR 702.151a — a "Reconfigure [cost]" line: two activated abilities of
     * the Equipment, lowered through the catalogue's `reconfigureAbilities`
     * factory, plus the CR 702.151b `type-remove` descriptor. `costText` is
     * the cost as printed, which the unattach ability's own text repeats.
     */
    | {
          readonly kind: "reconfigure";
          readonly cost: ManaCost;
          readonly costText: string;
      }
    /**
     * CR 702.122a — a "Crew N" line: the Vehicle's activated ability, lowered
     * through the catalogue's `crewAbility` factory with the card's printed
     * power and toughness (CR 301.7b), plus the `"crew N"` keyword string.
     */
    | { readonly kind: "crew"; readonly count: number }
    /**
     * CR 702.171a — a "Saddle N" line: the Mount's activated ability, lowered
     * through the catalogue's `saddleAbility` factory, plus the `"saddle N"`
     * keyword string.
     */
    | { readonly kind: "saddle"; readonly count: number }
    /**
     * CR 702.49a — a "Ninjutsu [cost]" line: an activated ability usable from
     * the hand, lowered through the catalogue's `ninjutsuAbility` factory.
     */
    | { readonly kind: "ninjutsu"; readonly cost: ManaCost }
    /**
     * CR 702.53a — a "Transmute [cost]" line: an activated ability usable from
     * the hand, lowered through the catalogue's `transmuteAbility` factory
     * with the card's printed mana value (CR 202.3).
     */
    | { readonly kind: "transmute"; readonly cost: ManaCost }
    /**
     * CR 702.84a — an "Unearth [cost]" line: an activated ability usable from
     * the graveyard, lowered through the catalogue's `unearthAbility` factory.
     */
    | { readonly kind: "unearth"; readonly cost: ManaCost }
    /**
     * CR 702.138a — an "Escape—[mana], Exile N other cards from your
     * graveyard" line: the graveyard-cast permission, lowered onto
     * `CardDefinition.escape` with a fixed exile count.
     */
    | {
          readonly kind: "escape";
          readonly cost: ManaCost;
          readonly exileCount: number;
      }
    /**
     * CR 702.175a — an "Offspring [cost]" line: the additional cost (a
     * `kickers[]` entry with `keyword: "offspring"`) and its token-copy
     * trigger. `description` is the printed line.
     */
    | {
          readonly kind: "offspring";
          readonly cost: ManaCost;
          readonly description: string;
      }
    /**
     * CR 702.174a — a "Gift a [something]" line: the optional choose-an-
     * opponent cost (a `kickers[]` entry with `keyword: "gift"`) and its
     * second ability, which lowering places by the card's type (CR 702.174b).
     */
    | { readonly kind: "gift"; readonly gift: GiftKind };

/** A line, the slot that consumed it, and what it means. */
export interface LineParse {
    readonly line: string;
    readonly slot: string;
    readonly ir: SlotIR;
}

export type { Color };
export type { StaticClauseIR } from "./shared/staticClause";

/** CR 601.2f — the activated ability's own per-permanent cost reduction. */
export interface SelfActivationReductionIR {
    readonly generic: number;
    readonly census: DescriptorIR;
}

/** CR 113.3c — a triggered ability, apart from the line it is printed on. */
export type TriggeredAbilityIR = Extract<SlotIR, { kind: "triggered" }>;
