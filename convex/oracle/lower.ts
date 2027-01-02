/**
 * Lowering — intermediate form → `CardDefinition` fields.
 *
 * The second place a clause can go missing. A grammar can consume a line
 * perfectly and then lower only half of what it understood, and the result
 * looks exactly like a correct compile. Two things stop that here:
 *
 *  1. `lowerLine` switches on `SlotIR["kind"]` with an exhaustiveness check, so
 *     a slot that has no lowering is a TYPE ERROR at build time rather than a
 *     silently ignored ability at run time.
 *  2. Every field it writes is derived from the whole IR node. There is no
 *     "take the first keyword" or "take the first mana option" anywhere below —
 *     the IR nodes carry lists, and the lists are lowered whole.
 */

import type { CastProvenanceTest } from "../cards/castProvenance";
import type {
    ActivatedAbility,
    AlternativeCost,
    EscapeCost,
    CardDefinition,
    ExpandedCardDefinition,
    AbilityMode,
    BeholdCost,
    Color,
    DamageLifeFloor,
    DeckConstructionAbility,
    EffectOp,
    KickerCost,
    ManaCost,
    MayPayCost,
    ModeSelection,
    OpeningHandAction,
    SelfCostReduction,
    SpellMode,
    SpliceAbility,
    TargetRequirement,
    ChapterAbilityDefinition,
} from "../cards/types";
import { printedSelfName, SELF_MARKER } from "./normalize";
import type {
    CompiledCdaTerm,
    CompiledStaticEffect,
} from "../cards/compiledStatics";
import type { CompiledReplacementEffect } from "../cards/compiledReplacements";
import type {
    CompiledControlsCondition,
    TriggerDescriptor,
    TriggerCondition,
} from "../cards/compiledTriggers";
import { headTakesModes } from "../cards/compiledTriggers";
import { affinity, affinityCountFilter } from "../cards/abilities/affinity";
import { asEntersColorModes } from "../cards/abilities/chooseColor";
import { lowerActivatedAbility, lowerManaAbility } from "./lowerActivated";
import {
    lowerAdditionalCosts,
    lowerForageOrMana,
    lowerCostOrMana,
    lowerFlashback,
    lowerKickers,
    lowerOverloadSweep,
    lowerSpellBody,
    modeSentence,
    lowerSpellModes,
    lowerModeCosts,
} from "./lowerSpell";
import { lowerModeSelection } from "./lowerModeCount";
import {
    isDefinitionLevelKeyword,
    lowerStaticClause,
    type AsEntersCost,
    type LoweredStatic,
} from "./lowerStatic";
import type { HostNoun } from "./grammar/shared/staticClause";
import { destroysEveryLand, type SiteOptions } from "./lowerEffects";
import { lowerChapterAbility } from "./lowerChapter";
import { lowerTriggeredAbility } from "./lowerTriggered";
// Registers how a created token's quoted ability is lowered.
import "./lowerTokenAbilities";
import {
    captureLinkedExile,
    linkExileAndReturn,
    linkPileReader,
} from "./linkExile";
import { linkedTokenRefusal } from "./linkToken";
import { sortKeys } from "./gates";
import { readManaCost } from "./manaCost";
import { manaValue } from "../gre/constants";
import { readsSourceManaSpentOnCast } from "../gre/effects/targetRef";
import { spliceCardIsSupported } from "../gre/splice";
import type { Phase } from "../gre/types";
import type { CompiledDefinition, OracleCard, ParsedTypeLine } from "./types";
import { readTypeLine } from "./typeLine";
import type { KeywordIR, LineParse, SlotIR } from "./grammar/ir";
import type { TriggerHeadIR } from "./grammar/shared/triggerHead";
import type { EffectSentenceIR } from "./grammar/shared/effectClause";
import {
    CYCLING_ABILITY_ID,
    cyclingAbility,
    typecyclingAbility,
} from "../cards/abilities/cycling";
import {
    equipAbility,
    reconfigureAbilities,
} from "../cards/abilities/equipment";
import { ninjutsuAbility } from "../cards/abilities/ninjutsu";
import {
    TRANSMUTE_ABILITY_ID,
    transmuteAbility,
} from "../cards/abilities/transmute";
import { unearthAbility } from "../cards/abilities/unearth";
import { CONSPIRE_KEYWORD, conspireCost } from "../cards/abilities/conspire";
import { BARGAIN_KEYWORD, bargainCost } from "../cards/abilities/bargain";
import { offspringTriggerParts } from "../cards/abilities/offspring";
import {
    giftCost,
    giftSpellOps,
    giftTriggerParts,
    type GiftKind,
} from "../cards/abilities/gift";
import { crewAbility, crewKeyword } from "../cards/abilities/vehicle";
import { saddleAbility, saddleKeyword } from "../cards/abilities/mount";
import { keywordVocabulary } from "./grammar/shared/keywordVocabulary";
import { CREATURE_SUBTYPES } from "./grammar/shared/subtypes";

export type LowerResult =
    | {
          readonly ok: true;
          readonly definition: CompiledDefinition;
          readonly plannedMechanics: readonly string[];
          readonly ungrantableKeywords: readonly string[];
      }
    | {
          readonly ok: false;
          readonly reason: string;
          readonly fragment: string;
      };

/** A factory takes fixed generic mana as `generic`, as every catalogue call
 *  writes it; the mana reader writes a numeric `X`. */
function factoryManaCost(cost: ManaCost): ManaCost {
    const { X: generic, ...coloured } = cost;
    return typeof generic === "number" ? { generic, ...coloured } : cost;
}

/** Deterministic, stable ability ids — the catalogue's own `<card>-mana` shape. */
export function slugify(name: string): string {
    return name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

interface Accumulator {
    staticAbilities: string[];
    activatedAbilities: ActivatedAbility[];
    triggerDescriptors: TriggerDescriptor[];
    /** CR 715.2 — a Saga's chapter lines, in printed order. */
    chapterAbilities: ChapterAbilityDefinition[];
    compiledStaticEffects: CompiledStaticEffect[];
    entersTapped: boolean;
    /** CR 614.12 — the shockland pay-choice, or CR 701.4a — the behold
     *  land's. */
    entersTappedUnlessPay?: { life: number } | { behold: BeholdCost };
    /** CR 614.1d — "enters tapped unless you control …". */
    entersTappedUnlessControls?: CompiledControlsCondition;
    entersTappedUnlessYourTurn?: true;
    /** CR 723.3a — "This creature enters prepared." */
    entersPrepared: boolean;
    drawStepReplacement: boolean;
    shuffleFromAnywhere: boolean;
    /** CR 305.1 + CR 601.3 — play lands and cast spells from the library top. */
    playsFromLibraryTop: LoweredStatic["playsFromLibraryTop"];
    /** CR 702.8a — "You may cast this spell as though it had flash." */
    castAsThoughFlash: boolean;
    /** CR 601.3c — "… as though it had flash if you pay {N} more to cast it." */
    flashSurcharge: ManaCost | undefined;
    sacrificeCostReduction: CardDefinition["sacrificeCostReduction"];
    handExileCostReduction: CardDefinition["handExileCostReduction"];
    /** CR 601.2f — the spell's own cost reduction. */
    selfCostReduction: SelfCostReduction | undefined;
    damagePreventionCounterRemoval: boolean;
    damageLifeFloor: DamageLifeFloor | undefined;
    /** CR 614.1a — compiled replacement descriptors, in line order. */
    compiledReplacements: CompiledReplacementEffect[];
    /** CR 305.2 — the sum of the "additional land" lines read. */
    extraLandDrops: number;
    /** CR 401.5 — a "play with the top card of your library revealed" line. */
    revealsLibraryTop: boolean;
    /** CR 701.18c — a "Your opponents play with their hands revealed" line. */
    revealsHand: "opponents" | undefined;
    /** CR 401.5 — "You may look at the top card of your library any time". */
    looksAtLibraryTop: boolean;
    /** CR 305.1-analog — "You may play lands from your graveyard". */
    graveyardLandPlay: boolean;
    /** CR 601.3 — a standing permission to cast from the graveyard. */
    graveyardCast: LoweredStatic["graveyardCast"];
    /** CR 601.3 — "You may cast this card from your graveyard", and whether
     *  every such line read was behind "Max speed —" (CR 702.178a). */
    castableFromOwnGraveyard: boolean;
    castableFromOwnGraveyardUngated: boolean;

    /** CR 614.1a — the "instead" cost lines read (discard / sacrifice). */
    asEntersCosts: AsEntersCost[];
    /** CR 614.12a — the "as this enters, choose a creature type" lines read. */
    asEntersCreatureTypeLines: string[];
    /** CR 614.12a — the "as this enters, choose a nonland card name" lines. */
    asEntersCardNameLines: string[];
    /** CR 201.4 / 201.4a — which names the one card-name choice allows. */
    asEntersCardNames?: "nonland" | "any";
    /** CR 614.12a — the "as this enters, choose an opponent" lines read. */
    asEntersOpponentLines: string[];
    /** CR 614.12a — the "as this enters, choose a color" lines read. */
    asEntersColorLines: string[];
    /** CR 614.12a — the mana lines that read the stored colour. */
    readsChosenColorLines: string[];
    /** CR 614.12a — the trigger lines whose condition reads the stored
     *  opponent ("the chosen player controls …"). */
    readsChosenPlayerLines: string[];
    /** CR 601.3a — lines that read the card's `chosenName`. */
    readsChosenNameLines: string[];
    /** CR 607.2d — lines that read the card's `chosenSubtypes` ("the chosen type"). */
    readsChosenTypeLines: string[];
    /** CR 612.6 — the full-text effect read, its retained ability still text. */
    fullText: NonNullable<LoweredStatic["fullText"]> | undefined;
    entersWithCounters: {
        type: string;
        count:
            | number
            | "X"
            | "kicker"
            | "additionalCostMv"
            | { additionalCostPaid: string }
            | { ifOpponentLostLifeThisTurn: number }
            | { ifCast: CastProvenanceTest; count: number }
            | { countedSet: CompiledCdaTerm };
    }[];
    /** CR 702.33e — how each kicker-counted entry rider reads the tally, and
     *  (CR 702.33f) which one kicker a "with its {A} kicker" rider names. */
    kickerRiders: {
        per: "kicked" | "each-kick";
        line: string;
        kickerId?: string;
    }[];
    /** CR 702.33a — the card's kicker costs, lowered BEFORE every other line
     *  so a line that reads a kicker back can name it (see `lowerCard`). */
    kickers?: KickerCost[];
    plannedMechanics: string[];
    ungrantableKeywords: string[];
    /** CR 113.3a — the spell site: ONE resolution body per card, however
     *  many Oracle lines print it (see `lowerLine`). */
    spellEffects?: EffectOp[];
    /** CR 608.2c — every spell-text sentence read so far, in printed order;
     *  `spellEffects` is always this list lowered as one body. */
    spellSentences?: EffectSentenceIR[];
    /** CR 113.1a — the template ids the spell body's quoted grants put on
     *  the card, taken back before the body is lowered again. */
    spellGrantIds?: string[];
    spellTargetRequirement?: TargetRequirement;
    /** CR 115.3 — the spell's SECOND and later target groups ("… Another
     *  target creature gets -2/-2"), chosen after the primary one. */
    spellAdditionalTargetRequirements?: TargetRequirement[];
    /** CR 702.33g — the announcement a kicked cast swaps in. */
    spellKickedTargetRequirement?: TargetRequirement;
    /** CR 702.5a — the Aura's printed enchant restriction, at most one. */
    enchantRequirement?: TargetRequirement;
    /** CR 303.4b — every "enchanted <noun>" a static line named, checked
     *  against `enchantRequirement` once every line is read. */
    hostNouns: HostNoun[];
    /** CR 113.1a — abilities granted in quotation marks, by template id. */
    grantTemplates: ActivatedAbility[];
    /** CR 113.1a / 614.1c — the TRIGGERED twin of `grantTemplates` above, as
     *  compiled descriptors (see `CardDefinition.triggerGrantDescriptors`). */
    triggeredGrantTemplates: TriggerDescriptor[];
    /** CR 702.16n — "This effect doesn't remove this Aura." */
    exemptFromProtectionDetach?: true;
    /** CR 113.6g — "This spell can't be countered." */
    cantBeCountered?: true;
    /** CR 103.6a — the card's opening-hand action. */
    openingHandAction?: OpeningHandAction;
    /** CR 113.6n — the card's deck-construction ability. */
    deckConstructionAbility?: DeckConstructionAbility;
    /** Every id this card has handed out, so a second one is never minted. */
    mintedIds: Set<string>;
    spellModes?: SpellMode[];
    spellModeSelection?: ModeSelection;
    additionalCosts?: NonNullable<CardDefinition["additionalCosts"]>;
    flashback?: NonNullable<CardDefinition["flashback"]>;
    /** CR 601.3 — the steps the spell may be cast in. */
    castPhaseRestriction?: Phase[];
    /** CR 118.9 — the card's alternative costs, one per printed line. */
    alternativeCosts?: AlternativeCost[];
    /** CR 702.35a — the cost to cast the card when it is discarded. */
    madness?: ManaCost;
    /** CR 702.170a — the cost of the plot special action. */
    plot?: ManaCost;
    /** CR 702.62a — the card's suspend cost (N rides on the keyword string). */
    suspend?: ManaCost;
    /** CR 702.143a — the cost a foretold card is cast for from exile. */
    foretell?: ManaCost;
    /** CR 702.94a — the cost a card revealed for miracle is cast for. */
    miracle?: ManaCost;
    /** CR 702.180a — the alternative cost the card is cast for from its graveyard. */
    harmonize?: ManaCost;
    /** CR 702.187b — the alternative cost a discarded card is cast for from its graveyard. */
    mayhem?: ManaCost;
    /** CR 702.47a — the card's splice ability (quality + cost). */
    splice?: SpliceAbility;
    /** CR 702.96a — the card's overload alternative cost. */
    overload?: AlternativeCost;
    /** CR 702.37e — the cost to turn the permanent face up. */
    morph?: ManaCost;
    /** CR 702.176a — the card's impending alternative cost. */
    impending?: AlternativeCost;
    /** CR 702.185a — the card's warp alternative cost. */
    warp?: AlternativeCost;
    /** CR 702.103a — the "Bestow [cost]" alternative cost. */
    bestow?: AlternativeCost;
    /** CR 702.138a — the card's escape cost (mana + other cards exiled). */
    escape?: EscapeCost;
    echo?: MayPayCost;
    cumulativeUpkeep?: MayPayCost;
    /** CR 702.6a — the equip line, checked against the Equipment subtype. */
    equipLine?: string;
    /** CR 702.151a — the reconfigure line, checked against the Equipment
     *  subtype. */
    reconfigureLine?: string;
    /** CR 702.122a — the crew line, checked against the Vehicle subtype. */
    crewLine?: string;
    /** CR 702.171a — the saddle line, checked against the Mount subtype. */
    saddleLine?: string;
    /** CR 301.7a — a Vehicle's printed P/T, which crew animates it to. */
    vehiclePt?: { power: number; toughness: number };
    /**
     * CR 702.175a — the offspring cost entry, kept apart from `kickers` until
     * the card is assembled: it is not a kicker (CR 702.33d), so no kicker
     * rider read while lowering may count it.
     */
    offspring?: KickerCost;
    /** CR 702.78a — the conspire cost entry, kept apart from `kickers` for the
     * reason `offspring` is: `lowerCard`'s kicker pre-pass and its rider checks
     * read that field. */
    conspire?: KickerCost;
    /**
     * CR 702.174a — the gift cost entry and the [something] it gives, kept
     * apart from `kickers` for the reason `offspring` is. A permanent's twin
     * trigger is pushed as the line is lowered; an instant or sorcery's gift
     * ability opens its Effect Script at assembly (CR 702.174j).
     */
    gift?: { cost: KickerCost; kind: GiftKind };
    /** CR 702.166a — the bargain cost entry, kept apart from `kickers` for the
     * reason `offspring` is; a spell's "if this spell was bargained" reads it
     * (`linkedCostKickers`). */
    bargain?: KickerCost;
    /** CR 702.172a / 702.183a — a spree or tiered spell's cost entries, one
     * per mode, kept apart from `kickers` for the reason `offspring` is. */
    modeCosts?: KickerCost[];
}

/**
 * CR 702.1 / #962 — census the keywords an effect SENTENCE grants.
 *
 * The mirror of what `lowerStatic.ts` does for a `keyword-grant` static
 * clause, and it exists for the same reason: `status: "implemented"` is the
 * only thing standing between a grant and a card that resolves and does
 * nothing. Guard A polices `staticAbilities[]`, which a `grantAbility` Op
 * never touches — the grant writes the TARGET instance's abilities at
 * resolution — so nothing else in the pipeline asks the question.
 *
 * Called from every slot whose IR carries effect sentences, rather than from
 * `lowerSentence`, because the census is a CARD-level tally (`plannedMechanics`
 * quarantines the card, not the ability) and routing it through the per-Op
 * lowering would mean threading an accumulator through three call sites to
 * reach the same list.
 */
function censusGrantedKeywords(
    effects: readonly EffectSentenceIR[],
    acc: Accumulator
): void {
    for (const outer of effects) {
        // A WRAPPER (`optional`, `kicked`) gates its inner sentence without
        // changing what it grants, so the census reads through it — a grant
        // behind "If this spell was kicked," is still a grant.
        let sentence = outer;
        // An "If you do" / "When you do" behind an action (CR 118.12, CR
        // 603.12) is a sentence of its own, censused on its own, whatever the
        // action was.
        if ("then" in sentence && sentence.then !== undefined)
            censusGrantedKeywords([sentence.then], acc);
        // CR 603.12 — every sentence after "When you do" runs in the
        // reflexive ability's body, so each one is censused too.
        if (
            "reflexiveFollowers" in sentence &&
            sentence.reflexiveFollowers !== undefined
        )
            censusGrantedKeywords(sentence.reflexiveFollowers, acc);
        while (
            sentence.kind === "optional" ||
            sentence.kind === "kicked" ||
            sentence.kind === "controls-more" ||
            sentence.kind === "pay-mana-then" ||
            sentence.kind === "pay-variable-then" ||
            sentence.kind === "optional-hand-cost-then"
        )
            sentence = sentence.effect;
        // Either half of a replaced effect may be the one that grants.
        if (sentence.kind === "replace-if-kicked") {
            censusGrantedKeywords([sentence.base, sentence.replacement], acc);
            continue;
        }
        // A frame chain grants through two frames: the trailing gate wraps a
        // sentence of its own (CR 608.2c), and the permanents half of "You and
        // permanents you control gain …" (CR 611.2c) grants every keyword.
        if (sentence.kind === undefined) {
            for (const frame of sentence.frames) {
                if (frame.frame === "inOrder")
                    censusGrantedKeywords(frame.effects, acc);
                if (frame.frame === "gate")
                    censusGrantedKeywords(
                        frame.otherwise === undefined
                            ? [frame.effect]
                            : [frame.effect, frame.otherwise],
                        acc
                    );
                if (
                    frame.frame === "unlessPlayerPays" ||
                    frame.frame === "forEachSourceCounter"
                )
                    censusGrantedKeywords([frame.effect], acc);
                if (frame.frame === "exiledCreatureCards")
                    censusGrantedKeywords(
                        [frame.exile, ...frame.gates.map((g) => g.effect)],
                        acc
                    );
                if (frame.frame === "topCard" && frame.then === "effect")
                    censusGrantedKeywords([frame.effect], acc);
                if (frame.frame === "controlledPermanentsKeyword")
                    for (const keyword of frame.keywords)
                        censusGrantedKeyword(keyword, acc);
            }
            continue;
        }
        // "Choose a color. … gain protection from the chosen color …" grants
        // the SAME base keyword ("protection") as the parameterised
        // `grant-ability` case below, just five times over — one per colour
        // mode — so it is censused against the same registry row rather than
        // against a `keyword` field it carries none of.
        if (sentence.kind === "choose-color-grant-protection") {
            const protection = keywordVocabulary().get("protection");
            if (protection !== undefined && protection.status !== "implemented")
                acc.plannedMechanics.push("protection");
            continue;
        }
        // CR 613.1f — an animation that prints "with <keyword>", or a pump
        // that prints "and gains <keyword>[ and <keyword>]", grants it the
        // same way a bare grant does, so each is censused against its row.
        if (sentence.kind === "pump") {
            for (const keyword of sentence.grants ?? [])
                censusGrantedKeyword(keyword, acc);
            continue;
        }
        // CR 111.3 — a created token's quoted ability grants what its own
        // body grants.
        if (sentence.kind === "create-token") {
            if ("token" in sentence)
                for (const { ability } of sentence.token.abilities ?? [])
                    if (
                        ability.kind === "activated" ||
                        ability.kind === "triggered"
                    )
                        censusGrantedKeywords(ability.effects, acc);
            continue;
        }
        if (sentence.kind === "animate") {
            for (const keyword of sentence.line?.keywords ?? [])
                censusGrantedKeyword(keyword, acc);
            continue;
        }
        const granted =
            sentence.kind === "grant-ability" ? sentence.keyword : undefined;
        if (granted === undefined) continue;
        censusGrantedKeyword(granted, acc);
        if (sentence.kind === "grant-ability")
            for (const keyword of [
                ...(sentence.orKeywords ?? []),
                ...(sentence.andKeywords ?? []),
            ])
                censusGrantedKeyword(keyword, acc);
    }
}

/** One granted keyword against its registry row (`censusGrantedKeywords`). */
function censusGrantedKeyword(granted: KeywordIR, acc: Accumulator): void {
    const { ability, status } = granted;
    if (status !== "implemented") acc.plannedMechanics.push(ability);
    // CR 702.1 — a keyword whose behaviour comes from an ADR 0054
    // definition-level expander produces NOTHING when granted to another
    // permanent, because the expander never reads the target instance's
    // `staticAbilities` (issue #2700).
    else if (isDefinitionLevelKeyword(ability))
        acc.ungrantableKeywords.push(ability);
}

/**
 * CR 605.1a — the painland cycle prints TWO mana abilities ("{T}: Add {C}."
 * then "{T}: Add <c1> or <c2>. This land deals 1 damage to you.", issue
 * #3828) that the hand-written catalogue models as ONE `manaChoices` ability
 * whose first option is the painless colourless tap and whose coloured
 * options carry `dealsDamageToControllerOnColoredTap` (Adarkar Wastes,
 * `cards/sets/ice/colorless.cards.ts`). Two abilities sharing an activation cost are
 * the same choice to a player who can pay that cost only once, so folding the
 * colourless line into the very next coloured-choice-with-rider line that
 * shares its cost changes no behaviour — it reproduces the shape the
 * catalogue already ships, which is what lets those cards round-trip
 * (Guard C).
 *
 * `prior` must be EXACTLY what this `case`'s own fixed-production branch
 * constructs below — no other field, and no colour in `manaProduced` — so the
 * merge never reaches for a hand-authored ability this compiler did not just
 * build; a card printing "{T}: Add {C}." as its ONLY mana line is untouched.
 */
const FIXED_MANA_ABILITY_KEYS: ReadonlySet<string> = new Set([
    "id",
    "oracleText",
    "cost",
    "useStack",
    "manaProduced",
]);

function isPainlessColorlessTap(ability: ActivatedAbility): boolean {
    const mana = ability.manaProduced;
    return (
        ability.useStack === false &&
        mana !== undefined &&
        mana.C !== undefined &&
        Object.keys(mana).every((k) => k === "C") &&
        Object.keys(ability).every((k) => FIXED_MANA_ABILITY_KEYS.has(k))
    );
}

function sameCost(
    a: ActivatedAbility["cost"],
    b: ActivatedAbility["cost"]
): boolean {
    return JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
}

/** A card-unique id: `base`, then `base-2`, `base-3` … on reuse. */
function mintId(acc: Accumulator, base: string): string {
    let id = base;
    for (let n = 2; acc.mintedIds.has(id); n++) id = `${base}-${n}`;
    acc.mintedIds.add(id);
    return id;
}

/**
 * CR 113.1a — an ability granted in quotation marks, lowered into the
 * template the `activated-grant` / `triggered-grant` descriptor names.
 *
 * "This creature" inside the quote is the HOST, because the ability is the
 * host's (the engine resolves a granted ability with the host as its source —
 * `StaticActivatedGrant` / `StaticTriggeredGrant`), and the ordinary `$source`
 * lowering already says exactly that. The census a printed ability pays is
 * paid here too.
 *
 * A TRIGGERED grant (CR 614.1c — Necravolver's "… and with 'Whenever this
 * creature deals damage, you gain that much life.'") lowers to a
 * `TriggerDescriptor` DESCRIPTOR, not a real `TriggeredAbility`:
 * `matches` is a required closure and the compiler emits JSON only (see
 * `triggerDescriptors`'s own doc comment) — the descriptor is
 * rebuilt at the `expandDefinition` seam by `expandCompiledTriggers`, through
 * the SAME `resolveCompiledTrigger` a printed trigger uses.
 */
function lowerQuotedAbility(
    quoted: NonNullable<LoweredStatic["quotedAbilities"]>[number],
    card: OracleCard,
    acc: Accumulator
):
    | { ok: true; kind: "activated"; ability: ActivatedAbility }
    | { ok: true; kind: "triggered"; ability: TriggerDescriptor }
    | { ok: false; reason: string } {
    const ir = quoted.ability;
    if (ir.kind === "mana-ability") {
        const lowered = lowerManaAbility({
            id: quoted.id,
            oracleText: quoted.text,
            cost: ir.cost,
            produces: ir.produces,
            ...(ir.maxSpeed === true ? { maxSpeed: true as const } : {}),
            ...(ir.exhaust === true ? { exhaust: true as const } : {}),
        });
        // CR 607.2d — a granted line would read the HOST's choice.
        if (lowered.ok && manaReadsChosenType(lowered.ability))
            return {
                ok: false,
                reason: '"the chosen type" in a granted ability reads no choice the host made',
            };
        return lowered.ok
            ? { ok: true, kind: "activated", ability: lowered.ability }
            : lowered;
    }
    if (ir.kind === "triggered") {
        // CR 201.5 — a granted ability's "this creature" is whatever object
        // gains it, whose printed types this card does not state.
        if (selfOrAnotherTypeLine(ir.head) !== null)
            return {
                ok: false,
                reason: 'a granted "this or another" head has no printed source to check',
            };
        if (ir.untilEndOfTurn === true)
            return {
                ok: false,
                reason: 'a granted "Until end of turn, whenever …" has no spell to create it',
            };
        censusGrantedKeywords(ir.effects, acc);
        const lowered = lowerTriggeredAbility({
            id: quoted.id,
            oracleText: quoted.text,
            cardName: quoted.selfName ?? card.name,
            head: ir.head,
            ...(ir.condition !== undefined ? { condition: ir.condition } : {}),
            ...(ir.maxTriggersPerTurn !== undefined
                ? { maxTriggersPerTurn: ir.maxTriggersPerTurn }
                : {}),
            ...(ir.oncePerTurnAction === true
                ? { oncePerTurnAction: true as const }
                : {}),
            ...(ir.unlessSourceCameUnderControlThisTurn === true
                ? { unlessSourceCameUnderControlThisTurn: true as const }
                : {}),
            effects: ir.effects,
        });
        return lowered.ok
            ? { ok: true, kind: "triggered", ability: lowered.ability }
            : lowered;
    }
    // A granted ability has no battlefield source to count from, so a
    // self cost reduction is refused here rather than lowered inert.
    if (ir.selfReduction !== undefined)
        return {
            ok: false,
            reason: "a granted ability carrying a self cost reduction is not read",
        };
    censusGrantedKeywords(ir.effects, acc);
    const lowered = lowerActivatedAbility({
        id: quoted.id,
        oracleText: quoted.text,
        cardName: quoted.selfName ?? card.name,
        cost: ir.cost,
        effects: ir.effects,
        restrictions: ir.restrictions,
        ...(ir.maxSpeed === true ? { maxSpeed: true as const } : {}),
        ...(ir.exhaust === true ? { exhaust: true as const } : {}),
    });
    return lowered.ok
        ? { ok: true, kind: "activated", ability: lowered.ability }
        : lowered;
}

/**
 * CR 113.1a — the templates an ability's own text grants in quotation marks
 * (`SiteOptions.grantQuotedAbility`), held back until `commit`: a line refused
 * after its quote was read leaves nothing on the card.
 */
function quotedGrants(
    card: OracleCard,
    acc: Accumulator
): {
    readonly grantQuotedAbility: NonNullable<SiteOptions["grantQuotedAbility"]>;
    /** Puts the held templates on the card; returns their ids. */
    readonly commit: () => string[];
} {
    const activated: ActivatedAbility[] = [];
    const triggered: TriggerDescriptor[] = [];
    return {
        grantQuotedAbility: (quoted) => {
            const template = lowerQuotedAbility(
                {
                    id: mintId(acc, `${slugify(card.name)}-grant`),
                    text: quoted.text,
                    ability: quoted.ability,
                },
                card,
                acc
            );
            if (!template.ok) return { ok: false, reason: template.reason };
            if (template.kind === "triggered") triggered.push(template.ability);
            else activated.push(template.ability);
            return {
                ok: true,
                value: { id: template.ability.id, kind: template.kind },
            };
        },
        commit: () => {
            acc.grantTemplates.push(...activated);
            acc.triggeredGrantTemplates.push(...triggered);
            return [...activated, ...triggered].map((a) => a.id);
        },
    };
}

/** CR 113.1a — takes the spell body's granted templates off the card, and
 *  their ids out of the minted set, before the body is lowered again. */
function retractSpellGrants(acc: Accumulator): void {
    const ids = new Set(acc.spellGrantIds ?? []);
    if (ids.size === 0) return;
    acc.grantTemplates = acc.grantTemplates.filter((a) => !ids.has(a.id));
    acc.triggeredGrantTemplates = acc.triggeredGrantTemplates.filter(
        (a) => !ids.has(a.id)
    );
    for (const id of ids) acc.mintedIds.delete(id);
    acc.spellGrantIds = undefined;
}

function lowerLine(
    parsed: LineParse,
    card: OracleCard,
    acc: Accumulator
): string | null {
    const ir: SlotIR = parsed.ir;
    switch (ir.kind) {
        case "keywords": {
            for (const kw of ir.keywords) {
                acc.staticAbilities.push(kw.ability);
                // CR 702.78a — the keyword's cost half is a cost-family entry;
                // its cast-copy trigger is the engine's, read off that row.
                if (kw.ability === CONSPIRE_KEYWORD)
                    acc.conspire = conspireCost();
                // CR 702.166a — likewise bargain's optional sacrifice.
                if (kw.ability === BARGAIN_KEYWORD) acc.bargain = bargainCost();
                // CR 702.1 — a keyword IS its rule; if the engine does not
                // implement it, the card would ship silently inert (the Guard A
                // shape, #962). Recorded, then quarantined by the gates.
                if (kw.status !== "implemented")
                    acc.plannedMechanics.push(kw.ability);
            }
            return null;
        }
        case "affinity": {
            // CR 702.41b — every instance applies; the definition carries one
            // reduction, so a second is refused rather than dropped.
            if (acc.selfCostReduction !== undefined)
                return "a card declares two self cost reductions (one field)";
            const declared = affinity({
                quality: ir.quality,
                filter: affinityCountFilter(ir.parameter),
            });
            acc.staticAbilities.push(...declared.staticAbilities);
            acc.selfCostReduction = declared.selfCostReduction;
            // CR 702.1 — the Guard A shape: a keyword the engine does not
            // implement is quarantined by the gates, never shipped inert.
            if (keywordVocabulary().get("affinity")?.status !== "implemented")
                acc.plannedMechanics.push("affinity");
            return null;
        }
        case "kicker":
            // Lowered by `lowerCard`'s pre-pass, before any line that reads
            // it back — see there.
            return null;
        case "enchant": {
            // CR 702.5c — several instances of enchant all apply, but the
            // engine reads ONE printed restriction off `targetRequirement`;
            // merging two into it would keep one and drop the other.
            if (acc.enchantRequirement !== undefined)
                return "a card declares enchant twice (CR 702.5c)";
            acc.enchantRequirement = ir.requirement;
            return null;
        }
        case "mana-ability": {
            const index = acc.activatedAbilities.length;
            const id =
                index === 0
                    ? `${slugify(card.name)}-mana`
                    : `${slugify(card.name)}-mana-${index + 1}`;
            const lowered = lowerManaAbility({
                id,
                oracleText: parsed.line,
                cost: ir.cost,
                produces: ir.produces,
                ownLine: true,
                ...(ir.maxSpeed === true ? { maxSpeed: true as const } : {}),
                ...(ir.exhaust === true ? { exhaust: true as const } : {}),
            });
            if (!lowered.ok) return lowered.reason;
            const ability = lowered.ability;
            if (ir.produces.kind === "chosen-color")
                acc.readsChosenColorLines.push(parsed.line);
            if (manaReadsChosenType(ability))
                acc.readsChosenTypeLines.push(parsed.line);
            // See `isPainlessColorlessTap`'s doc comment — the painland merge.
            if (
                ir.produces.kind === "choice" &&
                ir.produces.dealsDamageToControllerOnColoredTap !== undefined
            ) {
                const prior =
                    acc.activatedAbilities[acc.activatedAbilities.length - 1];
                if (
                    prior !== undefined &&
                    isPainlessColorlessTap(prior) &&
                    sameCost(prior.cost, ability.cost)
                ) {
                    const colorless = prior.manaProduced!;
                    delete prior.manaProduced;
                    prior.manaChoices = [
                        colorless,
                        ...(ir.produces.options as ManaCost[]),
                    ];
                    prior.dealsDamageToControllerOnColoredTap =
                        ir.produces.dealsDamageToControllerOnColoredTap;
                    prior.oracleText = `${prior.oracleText}\n${parsed.line}`;
                    return null;
                }
            }
            acc.activatedAbilities.push(ability);
            return null;
        }
        case "activated": {
            const index = acc.activatedAbilities.length;
            const id =
                index === 0
                    ? `${slugify(card.name)}-ability`
                    : `${slugify(card.name)}-ability-${index + 1}`;
            censusGrantedKeywords(ir.effects, acc);
            // CR 113.1a — templates the ability's own text grants; committed
            // to the card only once the whole ability has lowered.
            const grants = quotedGrants(card, acc);
            const lowered = lowerActivatedAbility({
                id,
                oracleText: parsed.line,
                cardName: card.name,
                cost: ir.cost,
                effects: ir.effects,
                restrictions: ir.restrictions,
                ...(ir.maxSpeed === true ? { maxSpeed: true as const } : {}),
                ...(ir.exhaust === true ? { exhaust: true as const } : {}),
                ...(ir.selfReduction !== undefined
                    ? { selfReduction: ir.selfReduction }
                    : {}),
                grantQuotedAbility: grants.grantQuotedAbility,
            });
            if (!lowered.ok) return lowered.reason;
            grants.commit();
            acc.activatedAbilities.push(lowered.ability);
            return null;
        }
        case "triggered": {
            const index = acc.triggerDescriptors.length;
            const id =
                index === 0
                    ? `${slugify(card.name)}-trigger`
                    : `${slugify(card.name)}-trigger-${index + 1}`;
            censusGrantedKeywords(ir.effects, acc);
            // CR 603.7a — "Until end of turn, whenever …" is created by a
            // spell's resolution; a permanent's line would never be armed.
            if (ir.untilEndOfTurn === true) {
                const printed = readTypeLine(card.typeLine);
                if (!printed.ok) return printed.reason;
                if (
                    !printed.parsed.types.includes("Instant") &&
                    !printed.parsed.types.includes("Sorcery")
                )
                    return '"Until end of turn, whenever …" on a permanent: only a spell\'s resolution creates the delayed trigger (CR 603.7a)';
            }
            const grants = quotedGrants(card, acc);
            const printedSource = readTypeLine(card.typeLine);
            const lowered = lowerTriggeredAbility({
                id,
                oracleText: parsed.line,
                cardName: card.name,
                ...(printedSource.ok &&
                !printedSource.parsed.subtypes.includes("Aura")
                    ? { sourceNotAura: true as const }
                    : {}),
                castX: castAnnouncesX(card.manaCost, acc),
                head: ir.head,
                ...(ir.condition !== undefined
                    ? { condition: ir.condition }
                    : {}),
                ...(ir.maxTriggersPerTurn !== undefined
                    ? { maxTriggersPerTurn: ir.maxTriggersPerTurn }
                    : {}),
                ...(ir.oncePerTurnAction === true
                    ? { oncePerTurnAction: true as const }
                    : {}),
                ...(ir.unlessSourceCameUnderControlThisTurn === true
                    ? { unlessSourceCameUnderControlThisTurn: true as const }
                    : {}),
                ...(ir.untilEndOfTurn === true
                    ? { untilEndOfTurn: true as const }
                    : {}),
                effects: ir.effects,
                grantQuotedAbility: grants.grantQuotedAbility,
                ...linkedCostKickers(acc),
            });
            if (!lowered.ok) return lowered.reason;
            grants.commit();
            const condition = lowered.ability.condition;
            if (
                readsChosenColor(condition) ||
                addsChosenColorMana(lowered.ability.effects)
            )
                acc.readsChosenColorLines.push(parsed.line);
            if (readsChosenPlayer(condition))
                acc.readsChosenPlayerLines.push(parsed.line);
            acc.triggerDescriptors.push(lowered.ability);
            return null;
        }
        // CR 701.43d + CR 607.2h — the offer is a static ability; the "When
        // you do" behind it lowers as the triggered ability it is.
        case "exert-offer": {
            acc.compiledStaticEffects.push({
                kind: "may-exert-as-attacks",
                id: mintId(acc, `${slugify(card.name)}-exert-offer`),
                oracleText: ir.offer,
            });
            return ir.linked === undefined
                ? null
                : lowerLine(ir.linked, card, acc);
        }
        case "triggered-modal": {
            // CR 700.2b / 603.3c — each bullet lowers as a triggered body of
            // its own (its target, its ops); the descriptor keeps the bodies
            // as `modes` and no ability-level `effects`.
            const index = acc.triggerDescriptors.length;
            const slug = slugify(card.name);
            const id =
                index === 0
                    ? `${slug}-trigger`
                    : `${slug}-trigger-${index + 1}`;
            const lowered = lowerTriggeredAbility({
                id,
                oracleText: parsed.line,
                cardName: card.name,
                castX: castAnnouncesX(card.manaCost, acc),
                head: ir.head,
                effects: [],
                ...linkedCostKickers(acc),
            });
            if (!lowered.ok) return lowered.reason;
            // CR 700.2b / 603.3c — modes are chosen as the ability is put on
            // the stack, whatever its trigger event; the gate is the
            // engine's: a mana ability or a state trigger is never announced.
            if (!headTakesModes(lowered.ability.head.kind))
                return "a modal trigger needs a head whose ability is announced on the stack (CR 603.3c)";
            const modes: AbilityMode[] = [];
            for (const [at, mode] of ir.modes.entries()) {
                censusGrantedKeywords(mode.effects, acc);
                const body = lowerTriggeredAbility({
                    id,
                    oracleText: parsed.line,
                    cardName: card.name,
                    castX: castAnnouncesX(card.manaCost, acc),
                    head: ir.head,
                    effects: mode.effects,
                    ...linkedCostKickers(acc),
                });
                if (!body.ok) return body.reason;
                // CR 601.2c — a trigger mode declares one group: a second
                // one would leave its Ops pointing at a slot nothing fills.
                if (body.ability.additionalTargetRequirements !== undefined)
                    return "a mode of a triggered ability announces one target group at most (CR 601.2c)";
                // CR 201.5 — the marker in both display strings becomes the
                // printed name in `restorePrintedSelf` (issue #10429).
                modes.push({
                    id: `${id}-mode-${at + 1}`,
                    label: mode.text,
                    oracleText: modeSentence(mode.text),
                    ...(body.ability.targetRequirement !== undefined
                        ? { targetRequirement: body.ability.targetRequirement }
                        : {}),
                    effects: [...body.ability.effects],
                });
            }
            // CR 700.2b — an ability is put on the stack, not cast: no cost
            // of the card's is its own to have paid.
            const selection =
                ir.selection === undefined
                    ? undefined
                    : lowerModeSelection(ir.selection, []);
            if (selection !== undefined && !selection.ok)
                return selection.reason;
            acc.triggerDescriptors.push({
                ...lowered.ability,
                modes,
                ...(selection !== undefined
                    ? { modeSelection: selection.value }
                    : {}),
            });
            return null;
        }
        case "chapter": {
            censusGrantedKeywords(ir.effects, acc);
            const lowered = lowerChapterAbility({
                chapters: ir.chapters,
                oracleText: parsed.line,
                cardName: card.name,
                effects: ir.effects,
            });
            if (!lowered.ok) return lowered.reason;
            // The engine keys a chapter ability's id on its numbers, so one
            // number on two lines is refused rather than left to collide.
            const printed = acc.chapterAbilities.flatMap((a) => a.chapters);
            if (ir.chapters.some((n) => printed.includes(n)))
                return "a chapter number printed on two lines";
            acc.chapterAbilities.push(lowered.ability);
            return null;
        }
        case "static": {
            const slug = slugify(card.name);
            const lowered = lowerStaticClause(
                ir.clause,
                parsed.line,
                (suffix) => mintId(acc, `${slug}-${suffix}`),
                acc.kickers
            );
            if (!lowered.ok) return lowered.reason;
            const out = lowered.lowered;
            // CR 113.1a — a granted ability is lowered by the SAME function a
            // printed one is, so a quoted ability is exactly as well read as
            // the line it would be if it were printed on the host. Lowered
            // BEFORE anything is committed to `acc`, so a refusal here leaves
            // the card with no half-applied line.
            const templates: ActivatedAbility[] = [];
            const triggeredTemplates: TriggerDescriptor[] = [];
            for (const quoted of out.quotedAbilities ?? []) {
                const template = lowerQuotedAbility(quoted, card, acc);
                if (!template.ok) return template.reason;
                if (template.kind === "triggered")
                    triggeredTemplates.push(template.ability);
                else templates.push(template.ability);
            }
            // A card holds ONE `drawReplacement` (`cards/types.ts`), so a
            // second draw replacement line has no slot to land in.
            const draws = [
                ...acc.compiledReplacements,
                ...(out.replacements ?? []),
            ];
            if (draws.filter((r) => r.kind === "draw-count").length > 1)
                return "a second draw replacement on one card (one drawReplacement slot)";
            // A card holds ONE `deckConstructionAbility`, so a second line
            // declaring one has no slot to land in.
            if (
                out.deckConstructionAbility !== undefined &&
                acc.deckConstructionAbility !== undefined
            )
                return "a second deck-construction ability on one card (one deckConstructionAbility slot)";
            if (templates.length > 0) acc.grantTemplates.push(...templates);
            if (triggeredTemplates.length > 0)
                acc.triggeredGrantTemplates.push(...triggeredTemplates);
            acc.compiledStaticEffects.push(...(out.effects ?? []));
            if (out.host !== undefined) acc.hostNouns.push(out.host);
            if (out.exemptFromProtectionDetach === true)
                acc.exemptFromProtectionDetach = true;
            if (out.cantBeCountered === true) acc.cantBeCountered = true;
            if (out.openingHandAction !== undefined)
                acc.openingHandAction = out.openingHandAction;
            if (out.deckConstructionAbility !== undefined)
                acc.deckConstructionAbility = out.deckConstructionAbility;
            // CR 702.1 — see `lowerStatic.ts`: a granted keyword is censused
            // exactly like a printed one, so an unimplemented grant
            // quarantines instead of shipping an inert card.
            for (const granted of out.grantedKeywords ?? [])
                if (!granted.implemented)
                    acc.plannedMechanics.push(granted.ability);
            acc.ungrantableKeywords.push(...(out.ungrantableKeywords ?? []));
            if (out.entersTapped === true) acc.entersTapped = true;
            if (out.entersTappedUnlessPay !== undefined)
                acc.entersTappedUnlessPay = out.entersTappedUnlessPay;
            if (out.entersTappedUnlessControls !== undefined)
                acc.entersTappedUnlessControls = out.entersTappedUnlessControls;
            if (out.entersTappedUnlessYourTurn === true)
                acc.entersTappedUnlessYourTurn = true;
            if (out.entersPrepared === true) acc.entersPrepared = true;
            if (out.drawStepReplacement === true)
                acc.drawStepReplacement = true;
            if (out.optionalDrawSkip !== undefined) {
                // CR 614.1a / 614.10 — declining the skip draws the replaced
                // card, so the DRAW-step trigger offers both answers (the flag
                // above suppressed the turn-based draw).
                const skipped =
                    OPTIONAL_DRAW_SKIP_WORDING[out.optionalDrawSkip.skips];
                const body = lowerTriggeredAbility({
                    id: `${slug}-draw-choice`,
                    oracleText: parsed.line,
                    cardName: card.name,
                    head: { kind: "phase", phase: "DRAW", scope: "your" },
                    effects: out.optionalDrawSkip.effects,
                    ...(acc.kickers !== undefined
                        ? { kickers: acc.kickers }
                        : {}),
                });
                if (!body.ok) return body.reason;
                // CR 603.3d — a target is announced as the trigger goes on the
                // stack, BEFORE the skip-or-draw answer, so a targeting body
                // would be announced even when the skip is declined.
                if (body.ability.targetRequirement !== undefined)
                    return "a targeting body cannot sit behind the draw-skip choice";
                acc.triggerDescriptors.push({
                    ...body.ability,
                    effects: [
                        {
                            op: "optionChoice",
                            prompt: `Skip your ${skipped}? (${card.name})`,
                            modes: [
                                {
                                    id: "yes",
                                    label: `Skip the ${skipped}`,
                                    effects: [...body.ability.effects],
                                },
                                {
                                    id: "no",
                                    label: "Draw a card",
                                    effects: [
                                        {
                                            op: "draw",
                                            player: "controller",
                                            count: 1,
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                });
            }
            if (out.shuffleFromAnywhere === true)
                acc.shuffleFromAnywhere = true;
            if (out.castAsThoughFlash === true) acc.castAsThoughFlash = true;
            if (out.flashSurcharge !== undefined)
                acc.flashSurcharge = out.flashSurcharge;
            if (
                out.sacrificeCostReduction !== undefined ||
                out.handExileCostReduction !== undefined
            ) {
                if (
                    acc.sacrificeCostReduction !== undefined ||
                    acc.handExileCostReduction !== undefined
                )
                    return "a card declares two optional cost reductions (one picker)";
                acc.sacrificeCostReduction = out.sacrificeCostReduction;
                acc.handExileCostReduction = out.handExileCostReduction;
            }
            if (out.selfCostReduction !== undefined) {
                if (acc.selfCostReduction !== undefined)
                    return "a card declares two self cost reductions (one field)";
                acc.selfCostReduction = out.selfCostReduction;
            }
            if (out.playsFromLibraryTop !== undefined) {
                if (acc.playsFromLibraryTop !== undefined)
                    return "a card declares two library-top permissions (one field)";
                acc.playsFromLibraryTop = out.playsFromLibraryTop;
            }
            acc.triggerDescriptors.push(...(out.triggeredAbilities ?? []));
            if (out.damagePreventionCounterRemoval === true)
                acc.damagePreventionCounterRemoval = true;
            if (out.damageLifeFloor !== undefined)
                acc.damageLifeFloor = out.damageLifeFloor;
            acc.compiledReplacements.push(...(out.replacements ?? []));
            if (out.extraLandDrops !== undefined)
                acc.extraLandDrops += out.extraLandDrops;
            if (out.revealsLibraryTop !== undefined)
                acc.revealsLibraryTop = true;
            if (out.revealsHand !== undefined)
                acc.revealsHand = out.revealsHand;
            if (out.looksAtLibraryTop !== undefined)
                acc.looksAtLibraryTop = true;
            if (out.graveyardLandPlay === true) acc.graveyardLandPlay = true;
            if (out.graveyardCast !== undefined) {
                if (acc.graveyardCast !== undefined)
                    return "a card declares two graveyard cast permissions (one record, ADR 0093)";
                acc.graveyardCast = out.graveyardCast;
            }
            if (out.castableFromOwnGraveyard === true) {
                acc.castableFromOwnGraveyard = true;
                if (out.castableFromOwnGraveyardRequiresMaxSpeed !== true)
                    acc.castableFromOwnGraveyardUngated = true;
            }

            if (out.asEntersCost !== undefined)
                acc.asEntersCosts.push(out.asEntersCost);
            if (out.asEntersCreatureType === true) {
                // Two such lines are two choices; `entersWith.asEnters` would
                // ask both, but "the chosen type" (CR 607.2d) could no longer
                // say which one it reads — refuse rather than guess.
                if (acc.asEntersCreatureTypeLines.length > 0)
                    return "a card declares an as-enters creature-type choice twice";
                acc.asEntersCreatureTypeLines.push(parsed.line);
            }
            if (out.asEntersCardName !== undefined) {
                // Same argument as the creature type: two name choices make
                // "the chosen name" (CR 607.2d) ambiguous.
                if (acc.asEntersCardNameLines.length > 0)
                    return "a card declares an as-enters card-name choice twice";
                acc.asEntersCardNameLines.push(parsed.line);
                acc.asEntersCardNames = out.asEntersCardName;
            }
            if (out.asEntersOpponent === true) {
                // Two opponent choices make "the chosen player" ambiguous.
                if (acc.asEntersOpponentLines.length > 0)
                    return "a card declares an as-enters opponent choice twice";
                acc.asEntersOpponentLines.push(parsed.line);
            }
            if (out.asEntersColor === true) {
                // Two colour choices make "the chosen color" ambiguous.
                if (acc.asEntersColorLines.length > 0)
                    return "a card declares an as-enters color choice twice";
                acc.asEntersColorLines.push(parsed.line);
            }
            if (out.readsChosenName === true)
                acc.readsChosenNameLines.push(parsed.line);
            if (out.readsChosenType === true)
                acc.readsChosenTypeLines.push(parsed.line);
            if (out.fullText !== undefined) {
                if (acc.fullText !== undefined)
                    return "a card declares two full-text effects";
                acc.fullText = out.fullText;
            }
            if (out.entersWithCounters !== undefined) {
                // CR 107.3m — "enters with X counters" reads the X chosen for
                // the spell; a card whose cost prints no {X} never chooses one.
                if (
                    out.entersWithCounters.count === "X" &&
                    !hasVariableX(card.manaCost)
                )
                    return "an enters-with-X-counters rider on a card with no {X} to announce (CR 107.3m)";
                acc.entersWithCounters.push(out.entersWithCounters);
            }
            if (out.kickerCounters !== undefined) {
                // Same-type entries SUM, so a second rider reading the SAME
                // payment would add to the first silently — a sign a line was
                // misread, as a marker named twice is. The one printed shape
                // with two is CR 702.33f's: each rider names a DIFFERENT one
                // of the card's kickers ("with its {1}{U} kicker" / "with its
                // {B} kicker", the Apocalypse Volvers), so each reads its own
                // payment record and the sums are the printed ones.
                const kickerId = out.kickerCounters.kickerId;
                if (
                    acc.kickerRiders.some(
                        (r) =>
                            r.kickerId === undefined ||
                            kickerId === undefined ||
                            r.kickerId === kickerId
                    )
                )
                    return "a card declares a kicked entry rider twice";
                acc.entersWithCounters.push(...out.kickerCounters.counters);
                acc.kickerRiders.push({
                    per: out.kickerCounters.per,
                    line: parsed.line,
                    ...(kickerId !== undefined ? { kickerId } : {}),
                });
            }
            if (out.staticAbility !== undefined) {
                // The same duplicate check the keyword-line slot pays: a
                // marker named twice on one card is a sign a line was misread,
                // not something to silently dedupe.
                if (acc.staticAbilities.includes(out.staticAbility))
                    return `"${out.staticAbility}" is declared twice on one card`;
                acc.staticAbilities.push(out.staticAbility);
            }
            return null;
        }
        case "spell": {
            // CR 113.3a / 608.2c — a spell has ONE resolution body, and its
            // controller follows the instructions "in the order written". An
            // Oracle paragraph break ("Destroy target artifact.\nDraw a
            // card.") is layout, not a second spell: every spell-text line is
            // one more run of sentences in that single body. Each line routed
            // here was consumed WHOLE by the spell slot, so appending it
            // cannot swallow an unread clause.
            //
            // The body is re-lowered from the whole prefix on every line, not
            // line by line: the sentence walk carries referents and target
            // slots ACROSS sentences ("it", a second "target" becoming slot
            // 1), and a failure is charged to the line whose sentences broke
            // it — the same fragment a single-line card reports.
            if (acc.spellModes !== undefined)
                return "a card declares spell text twice (CR 113.3a)";
            censusGrantedKeywords(ir.effects, acc);
            const sentences = [...(acc.spellSentences ?? []), ...ir.effects];
            // CR 113.1a — the whole body is lowered again, so the templates
            // its earlier lines granted are taken back first and minted anew
            // under the same ids.
            retractSpellGrants(acc);
            const grants = quotedGrants(card, acc);
            const body = lowerSpellBody(sentences, {
                grantQuotedAbility: grants.grantQuotedAbility,
                // CR 107.3 — a spell announces X for the `{X}` pip in its own
                // printed mana cost, and only then. Judged HERE because it is
                // a fact about the cost rather than about the sentence
                // (`lowerEffects.ts` — `SiteOptions`).
                allowX: announcesX(card.manaCost, acc),
                selfName: card.name,
                resolvingSpell: true,
                ...linkedCostKickers(acc),
                // CR 601.2f — the additional-cost line precedes the spell
                // text, so its sacrificed victim is known here.
                ...(acc.additionalCosts?.sacrificeFilter !== undefined
                    ? {
                          costSacrificeFilter:
                              acc.additionalCosts.sacrificeFilter,
                      }
                    : {}),
                ...(discardsExactlyOneCard(acc)
                    ? { costDiscardedCard: true as const }
                    : {}),
            });
            if (!body.ok) return body.reason;
            acc.spellGrantIds = grants.commit();
            acc.spellSentences = sentences;
            acc.spellEffects = body.value.effects;
            if (body.value.targetRequirement !== undefined)
                acc.spellTargetRequirement = body.value.targetRequirement;
            if (body.value.additionalTargetRequirements !== undefined)
                acc.spellAdditionalTargetRequirements =
                    body.value.additionalTargetRequirements;
            if (body.value.kickedTargetRequirement !== undefined)
                acc.spellKickedTargetRequirement =
                    body.value.kickedTargetRequirement;
            return null;
        }
        case "spell-modal": {
            if (acc.spellEffects !== undefined || acc.spellModes !== undefined)
                return "a card declares spell text twice (CR 113.3a)";
            for (const mode of ir.modes)
                censusGrantedKeywords(mode.effects, acc);
            const modes = lowerSpellModes(
                ir.modes,
                { slug: slugify(card.name), name: card.name },
                {
                    allowX: announcesX(card.manaCost, acc),
                    selfName: card.name,
                    // CR 700.2 — a mode is the resolving spell's own text.
                    resolvingSpell: true,
                    ...(acc.kickers !== undefined
                        ? { kickers: acc.kickers }
                        : {}),
                }
            );
            if (!modes.ok) return modes.reason;
            acc.spellModes = modes.value;
            const modeCosts = lowerModeCosts(ir.modes, modes.value);
            if (modeCosts.length > 0) acc.modeCosts = modeCosts;
            if (ir.selection !== undefined) {
                const selection = lowerModeSelection(
                    ir.selection,
                    acc.kickers ?? []
                );
                if (!selection.ok) return selection.reason;
                acc.spellModeSelection = selection.value;
            }
            return null;
        }
        case "additional-cost": {
            // CR 601.2f — two additional-cost lines would both be paid, and
            // merging them into one `additionalCosts` record would silently
            // drop whichever field the second reuses.
            if (acc.additionalCosts !== undefined)
                return "a card declares an additional cost twice (CR 601.2f)";
            const costs = lowerAdditionalCosts(ir.cost.atoms);
            if (!costs.ok) return costs.reason;
            acc.additionalCosts = costs.value;
            return null;
        }
        case "additional-forage-or-mana": {
            if (acc.additionalCosts !== undefined)
                return "a card declares an additional cost twice (CR 601.2f)";
            acc.additionalCosts = lowerForageOrMana(ir.mana, ir.printed);
            return null;
        }
        case "additional-cost-or-mana": {
            if (acc.additionalCosts !== undefined)
                return "a card declares an additional cost twice (CR 601.2f)";
            const costs = lowerCostOrMana(
                ir.cost.atoms,
                ir.printedCost,
                ir.mana,
                ir.printed,
                ir.manaFirst
            );
            if (!costs.ok) return costs.reason;
            acc.additionalCosts = costs.value;
            return null;
        }
        case "alternative-cost": {
            // The id is the key `announceCast.alternativeCostId` names; two
            // lines minting one id would make the later unreachable.
            const costs = (acc.alternativeCosts ??= []);
            if (costs.some((c) => c.id === ir.cost.id))
                return `a card declares the alternative cost "${ir.cost.id}" twice (CR 118.9)`;
            costs.push({ ...ir.cost });
            return null;
        }
        case "flashback": {
            if (acc.flashback !== undefined)
                return "a card declares flashback twice (CR 702.34a)";
            const flashback = lowerFlashback(ir.cost);
            if (!flashback.ok) return flashback.reason;
            acc.flashback = flashback.value;
            // CR 702.34a / 107.3a — "Exile X <colour> cards from your
            // graveyard" rides `additionalCosts.flashbackExileFromGraveyard`:
            // X is the card's own {X} (it drives the exile count AND the
            // effect), so a card with no {X} pip has no X to announce.
            const exile = ir.cost.exileXFromGraveyard;
            if (exile !== undefined) {
                if (!hasVariableX(card.manaCost))
                    return "a flashback exile-X cost on a card with no {X} to announce (CR 107.3a)";
                if (acc.additionalCosts !== undefined)
                    return "a card declares an additional cost twice (CR 601.2f)";
                acc.additionalCosts = { flashbackExileFromGraveyard: exile };
            }
            return null;
        }
        case "cast-window": {
            // CR 601.3 — two windows on one spell would each prohibit casting
            // outside itself; one allow-list cannot hold their intersection
            // without a reading no card prints.
            if (acc.castPhaseRestriction !== undefined)
                return "a card declares its casting window twice (CR 601.3)";
            acc.castPhaseRestriction = [...ir.phases];
            return null;
        }
        case "cycling":
        case "typecycling": {
            // One cycling ability per card is the engine's limit, not the
            // CR's: the factory's ability id is the keyword's own ("cycling"),
            // which a second would repeat (CR 702.29f — a typecycling ability
            // is a cycling ability, so it shares the id).
            if (acc.activatedAbilities.some((a) => a.id === CYCLING_ABILITY_ID))
                return "a card declares cycling twice (CR 702.29a)";
            // `cyclingAbility` takes fixed generic mana as `generic` (every
            // catalogue call writes it so), where the mana reader writes a
            // numeric `X`; the label renderer reads only `generic`.
            const { X: generic, ...coloured } = ir.cost;
            const cost =
                typeof generic === "number"
                    ? { generic, ...coloured }
                    : ir.cost;
            acc.activatedAbilities.push(
                ir.kind === "cycling"
                    ? cyclingAbility(cost)
                    : typecyclingAbility(cost, ir.parameter)
            );
            return null;
        }
        case "madness": {
            if (acc.madness !== undefined)
                return "a card declares madness twice (CR 702.35a)";
            acc.madness = ir.cost;
            return null;
        }
        case "suspend": {
            if (acc.suspend !== undefined)
                return "a card declares suspend twice (CR 702.62a)";
            acc.suspend = ir.cost;
            acc.staticAbilities.push(`suspend ${ir.count}`);
            return null;
        }
        case "plot": {
            if (acc.plot !== undefined)
                return "a card declares plot twice (CR 702.170a)";
            acc.plot = ir.cost;
            return null;
        }
        case "foretell": {
            if (acc.foretell !== undefined)
                return "a card declares foretell twice (CR 702.143a)";
            acc.foretell = ir.cost;
            return null;
        }
        case "miracle": {
            if (acc.miracle !== undefined)
                return "a card declares miracle twice (CR 702.94a)";
            acc.miracle = ir.cost;
            return null;
        }
        case "harmonize": {
            if (acc.harmonize !== undefined)
                return "a card declares harmonize twice (CR 702.180a)";
            acc.harmonize = ir.cost;
            // CR 702.180a — the keyword IS its rule; while its registry row is
            // not `implemented`, the card would ship inert (the Guard A shape),
            // so it is recorded and quarantined by the gates.
            const row = keywordVocabulary().get("harmonize");
            if (row?.status !== "implemented")
                acc.plannedMechanics.push("harmonize");
            return null;
        }
        case "mayhem": {
            if (acc.mayhem !== undefined)
                return "a card declares mayhem twice (CR 702.187b)";
            acc.mayhem = ir.cost;
            // CR 702.187b — the keyword IS its rule: quarantined while its
            // registry row is not `implemented` (the Guard A shape).
            const row = keywordVocabulary().get("mayhem");
            if (row?.status !== "implemented")
                acc.plannedMechanics.push("mayhem");
            return null;
        }
        case "splice": {
            if (acc.splice !== undefined)
                return "a card declares splice on two lines (one splice ability per card definition)";
            acc.splice = {
                subtype: ir.subtype,
                cost: { mana: ir.cost },
                description: ir.description,
            };
            return null;
        }
        case "overload": {
            if (acc.overload !== undefined)
                return "a card declares overload twice (CR 702.96a)";
            // The id is the convention `isOverloadCastId` reads (`gre/overload.ts`).
            acc.overload = {
                id: "overload",
                description: ir.description,
                mana: ir.cost,
            };
            return null;
        }
        case "impending": {
            if (acc.impending !== undefined)
                return "a card declares impending twice (CR 702.176a)";
            // The id is the `CardDefinition.impending` convention; N rides on
            // the keyword string the `getDefinition` seam expands.
            acc.impending = {
                id: "impending",
                description: ir.description,
                mana: ir.cost,
            };
            acc.staticAbilities.push(`impending ${ir.count}`);
            return null;
        }
        case "warp": {
            if (acc.warp !== undefined)
                return "a card declares warp twice (CR 702.185a)";
            acc.warp = {
                id: "warp",
                description: ir.description,
                mana: ir.cost,
            };
            acc.staticAbilities.push("warp");
            return null;
        }
        case "bestow": {
            if (acc.bestow !== undefined)
                return "a card declares bestow twice (CR 702.103a)";
            acc.bestow = {
                id: "bestow",
                description: ir.description,
                mana: ir.cost,
            };
            return null;
        }
        case "spectacle": {
            // CR 702.137a — the alternative cost, gated on an opponent's life
            // loss this turn. The id is the key `announceCast` names.
            const costs = (acc.alternativeCosts ??= []);
            if (costs.some((c) => c.id === "spectacle"))
                return "a card declares spectacle twice (CR 702.137a)";
            costs.push({
                id: "spectacle",
                description: ir.description,
                mana: ir.cost,
                condition: { kind: "opponent-lost-life-this-turn" },
            });
            return null;
        }
        case "web-slinging": {
            // CR 702.188a — the alternative cost: the printed mana and the
            // return of a tapped creature the caster controls. The id is the
            // key `announceCast` names.
            const costs = (acc.alternativeCosts ??= []);
            if (costs.some((c) => c.id === "web-slinging"))
                return "a card declares web-slinging twice (CR 702.188a)";
            costs.push({
                id: "web-slinging",
                description: ir.description,
                mana: ir.cost,
                permanent: {
                    action: "return",
                    filter: { types: "Creature", tapped: true },
                    count: 1,
                },
            });
            return null;
        }
        case "morph": {
            if (acc.morph !== undefined)
                return "a card declares morph twice (CR 702.37a)";
            acc.morph = ir.cost;
            return null;
        }
        case "echo": {
            if (acc.echo !== undefined)
                return "a card declares echo twice (CR 702.30a)";
            acc.echo = ir.cost;
            return null;
        }
        case "cumulativeUpkeep": {
            if (acc.cumulativeUpkeep !== undefined)
                return "a card declares cumulative upkeep twice (CR 702.24a)";
            acc.cumulativeUpkeep = ir.cost;
            return null;
        }
        case "equip": {
            // CR 702.6d permits several equip abilities, but the factory's id
            // convention (`<slug>-equip`) names one; a second would repeat it.
            if (acc.equipLine !== undefined)
                return "a card declares equip twice (one ability id per card)";
            acc.equipLine = parsed.line;
            acc.activatedAbilities.push(
                equipAbility({
                    id: `${slugify(card.name)}-equip`,
                    cost: factoryManaCost(ir.cost),
                    oracleText: parsed.line,
                })
            );
            return null;
        }
        case "reconfigure": {
            if (acc.reconfigureLine !== undefined)
                return "a card declares reconfigure twice (one ability id per card)";
            acc.reconfigureLine = parsed.line;
            acc.activatedAbilities.push(
                ...reconfigureAbilities({
                    slug: slugify(card.name),
                    cost: factoryManaCost(ir.cost),
                    costText: ir.costText,
                    oracleText: parsed.line,
                })
            );
            // CR 702.151b — "stop being a creature until it becomes unattached".
            acc.compiledStaticEffects.push({
                kind: "type-remove",
                appliesTo: "self-while-attached",
                types: ["Creature"],
            });
            return null;
        }
        case "crew": {
            if (acc.crewLine !== undefined)
                return "a card declares crew twice (one ability id per card)";
            // CR 301.7b — crewed, the Vehicle "immediately has its printed
            // power and toughness"; a `*` is the 0 a CDA printed above adds to.
            const power = readSide(card, "power", acc.compiledStaticEffects);
            if (typeof power !== "number") return power.error;
            const toughness = readSide(
                card,
                "toughness",
                acc.compiledStaticEffects
            );
            if (typeof toughness !== "number") return toughness.error;
            acc.crewLine = parsed.line;
            acc.vehiclePt = { power, toughness };
            acc.staticAbilities.push(crewKeyword(ir.count));
            acc.activatedAbilities.push(
                crewAbility({ name: card.name, n: ir.count, power, toughness })
            );
            return null;
        }
        case "saddle": {
            if (acc.saddleLine !== undefined)
                return "a card declares saddle twice (one ability id per card)";
            acc.saddleLine = parsed.line;
            acc.staticAbilities.push(saddleKeyword(ir.count));
            acc.activatedAbilities.push(
                saddleAbility({ name: card.name, n: ir.count })
            );
            return null;
        }
        case "ninjutsu": {
            // The factory's ability id is the keyword's own ("ninjutsu").
            if (acc.activatedAbilities.some((a) => a.id === "ninjutsu"))
                return "a card declares ninjutsu twice (CR 702.49a)";
            acc.activatedAbilities.push(ninjutsuAbility(ir.cost));
            return null;
        }
        case "transmute": {
            // The factory's ability id is the keyword's own ("transmute").
            if (
                acc.activatedAbilities.some(
                    (a) => a.id === TRANSMUTE_ABILITY_ID
                )
            )
                return "a card declares transmute twice (CR 702.53a)";
            // CR 702.53a / 202.3 — "the same mana value as the discarded
            // card": the card's printed mana cost (none = 0, CR 202.3a).
            let printedManaValue = 0;
            if (card.manaCost.trim().length > 0) {
                const printed = readManaCost(card.manaCost);
                if (!printed.ok) return printed.reason;
                printedManaValue = manaValue(printed.cost);
            }
            acc.activatedAbilities.push(
                transmuteAbility(ir.cost, printedManaValue)
            );
            return null;
        }
        case "escape": {
            // CR 702.138a — cast from the graveyard for the mana plus the
            // exile of N OTHER cards from that graveyard.
            if (acc.escape !== undefined)
                return "a card declares escape twice (CR 702.138a)";
            acc.escape = { mana: ir.cost, exile: { count: ir.exileCount } };
            return null;
        }
        case "unearth": {
            // The factory's ability id is the keyword's own ("unearth").
            if (acc.activatedAbilities.some((a) => a.id === "unearth"))
                return "a card declares unearth twice (CR 702.84a)";
            acc.activatedAbilities.push(unearthAbility(ir.cost));
            return null;
        }
        case "offspring": {
            // CR 702.175b — two instances would need two cost ids and two
            // triggers; no fixture reads one.
            if (acc.offspring !== undefined)
                return "a card declares offspring twice (CR 702.175b)";
            const trigger = offspringTriggerParts({ cardName: card.name });
            acc.offspring = {
                id: trigger.costId,
                keyword: "offspring",
                description: ir.description,
                mana: ir.cost,
            };
            acc.triggerDescriptors.push({
                id: trigger.id,
                oracleText: trigger.oracleText,
                head: { kind: "entered", scope: "self" },
                // CR 603.4 — checked as the ability would trigger: an unpaid
                // offspring cost announces nothing. The resolution-time check
                // is the body's own `if`.
                condition: { kind: "kicker-paid", kickerId: trigger.costId },
                effects: trigger.effects,
                additionalCostTwin: {
                    keyword: "offspring",
                    costId: trigger.costId,
                },
            });
            return null;
        }
        case "gift": {
            if (acc.gift !== undefined)
                return "a card declares gift twice (CR 702.174a)";
            acc.gift = { cost: giftCost(ir.gift), kind: ir.gift };
            const printed = readTypeLine(card.typeLine);
            if (!printed.ok) return printed.reason;
            if (
                printed.parsed.types.includes("Instant") ||
                printed.parsed.types.includes("Sorcery")
            )
                return null;
            // CR 702.174b — on a permanent the second ability is "When this
            // permanent enters, if its gift cost was paid, [effect]."
            const trigger = giftTriggerParts({
                cardName: card.name,
                kind: ir.gift,
            });
            acc.triggerDescriptors.push({
                id: trigger.id,
                oracleText: trigger.oracleText,
                head: { kind: "entered", scope: "self" },
                // CR 603.4 — an unpaid gift cost announces nothing; the
                // resolution-time check is the body's own `if`.
                condition: { kind: "kicker-paid", kickerId: trigger.costId },
                effects: trigger.effects,
                additionalCostTwin: {
                    keyword: "gift",
                    costId: trigger.costId,
                },
            });
            return null;
        }
        default: {
            const never: never = ir;
            return `no lowering for slot IR ${JSON.stringify(never)}`;
        }
    }
}

/**
 * The cost entries a triggered ability's intervening-if, or a spell's own
 * clause, may read: the card's kickers plus its gift and bargain entries —
 * "if the gift was promised" (CR 702.174k) and "if this spell was bargained"
 * (CR 702.166b) are read off the entry's payment record, as "if it was
 * kicked" is off a kicker's.
 */
function linkedCostKickers(acc: Accumulator): { kickers?: KickerCost[] } {
    const kickers = [
        ...(acc.kickers ?? []),
        ...(acc.gift !== undefined ? [acc.gift.cost] : []),
        ...(acc.bargain !== undefined ? [acc.bargain] : []),
    ];
    return kickers.length > 0 ? { kickers } : {};
}

/** CR 614.12a — the condition reads the stored as-enters colour: a count "of
 *  the chosen color", or that colour's tally against the others'. */
function readsChosenColor(condition: TriggerCondition | undefined): boolean {
    if (condition === undefined) return false;
    if (condition.kind === "all-of")
        return condition.conditions.some(readsChosenColor);
    return (
        condition.kind === "chosen-color-not-most-common" ||
        ("filter" in condition && condition.filter.colorChosenBySource === true)
    );
}

/** CR 607.2d — an Op adds mana "of the chosen color", at any depth. */
function addsChosenColorMana(effects: readonly EffectOp[]): boolean {
    return effects.some(
        (op) =>
            (op.op === "addMana" && op.mana.chosen !== undefined) ||
            Object.values(op).some(
                (field) =>
                    Array.isArray(field) &&
                    addsChosenColorMana(
                        field.filter(
                            (item): item is EffectOp =>
                                typeof item === "object" &&
                                item !== null &&
                                "op" in item
                        )
                    )
            )
    );
}

/** CR 607.2d — the mana ability counts, or reads the mana of, permanents "of
 *  the chosen type". */
function manaReadsChosenType(ability: ActivatedAbility): boolean {
    return [ability.manaAmountSource, ability.manaColorSource].some(
        (source) =>
            source !== undefined &&
            "filter" in source &&
            source.filter.subtypeChosenBySource === true
    );
}

/** CR 614.12a — the condition reads the stored as-enters opponent. */
function readsChosenPlayer(condition: TriggerCondition | undefined): boolean {
    if (condition?.kind === "all-of")
        return condition.conditions.some(readsChosenPlayer);
    return (
        condition !== undefined &&
        "player" in condition &&
        condition.player === "chosen-player"
    );
}

/** CR 614.12a — the card's one colour choice and one opponent choice are
 *  the same "choose a color and an opponent" line: one entry, two records. */
function colorAndOpponentLine(acc: Accumulator): boolean {
    return (
        acc.asEntersColorLines.length === 1 &&
        acc.asEntersOpponentLines.length === 1 &&
        acc.asEntersColorLines[0] === acc.asEntersOpponentLines[0]
    );
}

/**
 * CR 107.3 — does the printed mana cost announce a value for {X}?
 *
 * Read off the RAW printed string rather than the parsed `ManaCost`, because
 * the parse happens later (and can fail) while this question is asked as each
 * line is lowered. `readManaCost` writes a variable pip as `X: "X"`; the
 * printed form is the literal symbol, and nothing else in a cost string
 * contains it.
 */
function hasVariableX(printedManaCost: string): boolean {
    return printedManaCost.includes("{X}");
}

/**
 * CR 107.3m — whether an entering permanent's triggered ability has a cast-time
 * X to read: the spell chose one for ANY of its costs, the printed mana cost
 * or a Kicker whose mana names {X} ("Kicker {X}{2}"). The kicker line is
 * printed first, so `acc` already holds it when a trigger is lowered.
 */
function castAnnouncesX(
    printedManaCost: string,
    acc: { kickers?: readonly KickerCost[] }
): boolean {
    return (
        hasVariableX(printedManaCost) ||
        (acc.kickers ?? []).some((kicker) => kicker.mana?.X === "X")
    );
}

/**
 * CR 107.3a — a spell announces X for the `{X}` pip in its printed mana cost
 * OR for an additional cost that names X ("discard X cards", CR 601.2b); the
 * additional-cost line is printed before the spell text, so `acc` already
 * holds it when the body is lowered.
 */
function announcesX(
    printedManaCost: string,
    acc: { additionalCosts?: { discard?: { count: number | "X" } } }
): boolean {
    return (
        hasVariableX(printedManaCost) ||
        acc.additionalCosts?.discard?.count === "X"
    );
}

/**
 * CR 118.8 + CR 608.2h — whether the spell's additional cost is discarding
 * exactly one card and nothing else, so "the discarded card" names one card.
 */
function discardsExactlyOneCard(acc: {
    additionalCosts?: NonNullable<CardDefinition["additionalCosts"]>;
}): boolean {
    const costs = acc.additionalCosts;
    return (
        costs?.discard?.count === 1 &&
        Object.values(costs).filter((leg) => leg !== undefined).length === 1
    );
}

/** Whether a script reads the snapshot of a cost's victim (CR 608.2h). */
function readsCostVictim(ops: readonly EffectOp[] | undefined): boolean {
    return JSON.stringify(ops ?? []).includes('"costVictimMatchesFilter"');
}

/** What the draw-skip choice names: the replaced draw (CR 614.1a) or the
 *  replaced step (CR 614.10). */
const OPTIONAL_DRAW_SKIP_WORDING = {
    draw: "draw",
    step: "draw step",
} as const satisfies Record<"draw" | "step", string>;

/** CR 702.155a — the keyword, as the keyword slot reports it. */
const READ_AHEAD = "read ahead";

/** CR 208.1 — a printed power or toughness that is a number; a printed loyalty
 *  is read the same way. */
function readPt(
    value: string | undefined,
    what: string
): number | { error: string } {
    if (value === undefined)
        return { error: `creature has no printed ${what}` };
    if (!/^-?\d+$/.test(value))
        return { error: `non-numeric ${what} "${value}"` };
    return Number(value);
}

/** CR 208.2a — a printed "*", "1+*" or "*+1", as the number beside the star. */
function starOffset(value: string): number | null {
    const match = value.match(/^(?:(\d+)\+)?\*(?:\+(\d+))?$/);
    if (match === null || (match[1] !== undefined && match[2] !== undefined))
        return null;
    return Number(match[1] ?? match[2] ?? 0);
}

/**
 * One side of the printed box. CR 604.3 — a star is read as the base 0 the
 * card's own defining ability adds to, the convention `StaticPTCDA` documents,
 * and box and text check each other: the star carries the number the ability
 * adds ("1+*" beside "1 plus"), and a side no ability defines prints a number.
 */
function readSide(
    card: OracleCard,
    side: "power" | "toughness",
    effects: readonly CompiledStaticEffect[]
): number | { error: string } {
    const value = card[side];
    const definers = effects.filter(
        (e): e is Extract<CompiledStaticEffect, { kind: "pt-cda" }> =>
            e.kind === "pt-cda" &&
            e.appliesTo === "self" &&
            (e.defines ?? side) === side
    );
    const [definer] = definers;
    if (definer === undefined) return readPt(value, side);
    if (definers.length > 1)
        return { error: `two abilities define the ${side}` };
    const added =
        (definer.plus ?? 0) +
        (side === "toughness" ? (definer.toughnessPlus ?? 0) : 0);
    // A hand-written definition holds its base in the star's place, and the
    // round-trip check compiles that: 0, or the number the star would carry.
    return value !== undefined &&
        (starOffset(value) === added || ["0", String(added)].includes(value))
        ? 0
        : { error: `printed ${side} "${value}" is not what the text defines` };
}

/**
 * The type line a "<self> or another <subject>" head needs its source to have
 * (`readSelfOrAnotherSubject`), or `null` for any other head: every card type
 * the subject names, and at least one of its subtypes. A dying or departing-
 * without-dying creature is a creature (CR 700.4), so those verbs name it.
 */
function selfOrAnotherTypeLine(head: TriggerHeadIR): {
    readonly types: readonly string[];
    readonly subtypes: readonly string[];
} | null {
    switch (head.kind) {
        case "enters":
            return head.orSelf === true
                ? {
                      types:
                          head.filter?.types ??
                          (head.creaturesOnly ? ["Creature"] : []),
                      subtypes: head.filter?.subtypes ?? head.subtypes ?? [],
                  }
                : null;
        case "dies":
            return head.orSelf === true
                ? { types: ["Creature"], subtypes: head.filter?.subtypes ?? [] }
                : null;
        case "leaves-without-dying":
            return head.orSelf === true
                ? { types: ["Creature"], subtypes: [] }
                : null;
        default:
            return null;
    }
}

/**
 * CR 201.5 + CR 109.2 — "this creature or another Bird you control" reads as
 * "a Bird you control" (scope `yours` + the subject's filter) only when the
 * source is itself one of the permanents the subject names. Checked against
 * the PRINTED type line, so a card whose own types or subtypes lack the
 * subject's is refused, never read as if it had them (fail-closed, ADR 0105
 * § 2).
 */
function selfOrAnotherRefusal(
    ir: SlotIR,
    typeLine: ParsedTypeLine
): string | null {
    if (ir.kind !== "triggered") return null;
    const needed = selfOrAnotherTypeLine(ir.head);
    if (needed === null) return null;
    const missingType = needed.types.find(
        (t) => !(typeLine.types as readonly string[]).includes(t)
    );
    if (missingType === "Creature")
        return 'a "this creature or another" head on a card that is no creature';
    if (missingType !== undefined)
        return `a "this or another ${missingType.toLowerCase()}" head on a card that is no ${missingType.toLowerCase()}`;
    const named = needed.subtypes;
    return named.length > 0 && !named.some((t) => typeLine.subtypes.includes(t))
        ? `a "this creature or another ${named.join(" or ")}" head on a card that is no ${named.join(" or ")}`
        : null;
}

export function lowerCard(
    card: OracleCard,
    typeLine: ParsedTypeLine,
    lines: readonly LineParse[]
): LowerResult {
    const acc: Accumulator = {
        staticAbilities: [],
        activatedAbilities: [],
        triggerDescriptors: [],
        chapterAbilities: [],
        compiledStaticEffects: [],
        entersTapped: false,
        entersPrepared: false,
        drawStepReplacement: false,
        shuffleFromAnywhere: false,
        playsFromLibraryTop: undefined,
        castAsThoughFlash: false,
        flashSurcharge: undefined,
        sacrificeCostReduction: undefined,
        handExileCostReduction: undefined,
        selfCostReduction: undefined,
        damagePreventionCounterRemoval: false,
        damageLifeFloor: undefined,
        compiledReplacements: [],
        extraLandDrops: 0,
        revealsLibraryTop: false,
        revealsHand: undefined,
        looksAtLibraryTop: false,
        graveyardLandPlay: false,
        graveyardCast: undefined,
        castableFromOwnGraveyard: false,
        castableFromOwnGraveyardUngated: false,

        asEntersCosts: [],
        asEntersCreatureTypeLines: [],
        asEntersOpponentLines: [],
        asEntersColorLines: [],
        readsChosenColorLines: [],
        readsChosenPlayerLines: [],
        asEntersCardNameLines: [],
        readsChosenNameLines: [],
        readsChosenTypeLines: [],
        fullText: undefined,
        entersWithCounters: [],
        kickerRiders: [],
        plannedMechanics: [],
        ungrantableKeywords: [],
        hostNouns: [],
        grantTemplates: [],
        triggeredGrantTemplates: [],
        mintedIds: new Set(),
    };
    // CR 702.33e — a kicker's linked abilities "can refer only to those
    // specific kicker … abilities" printed on the same object, so every line
    // that reads one back needs the card's kicker list, ids assigned. Lowered
    // first, in its own pass, so the answer never depends on line order.
    const kickerLines = lines.filter((line) => line.ir.kind === "kicker");
    if (kickerLines.length > 1)
        return {
            ok: false,
            reason: "a card declares kicker on two lines (one kicker line per card, the catalogue convention)",
            fragment: kickerLines[1]!.line,
        };
    const kickerLine = kickerLines[0];
    if (kickerLine !== undefined && kickerLine.ir.kind === "kicker") {
        const kickers = lowerKickers(kickerLine.ir.kickers);
        if (!kickers.ok)
            return {
                ok: false,
                reason: kickers.reason,
                fragment: kickerLine.line,
            };
        acc.kickers = kickers.value;
    }
    for (const line of lines) {
        const err = lowerLine(line, card, acc);
        if (err !== null)
            return { ok: false, reason: err, fragment: line.line };
        const printed = selfOrAnotherRefusal(line.ir, typeLine);
        if (printed !== null)
            return { ok: false, reason: printed, fragment: line.line };
    }
    // CR 702.155a — Read ahead changes when every chapter on the card can
    // trigger, so a Saga printing it is not one definition short of a keyword
    // but a card whose chapters mean something else: refused, not quarantined.
    if (
        acc.chapterAbilities.length > 0 &&
        acc.plannedMechanics.some((k) => k.toLowerCase() === READ_AHEAD)
    )
        return {
            ok: false,
            reason: "a Saga with Read ahead (CR 702.155a) is not in grammar v0",
            fragment: "Read ahead",
        };
    // CR 610.3 — an "until" exile's return is owed by the whole card, never
    // printed on a line; a printed CR 607.2a return links to the card's one
    // exile instruction, with no duration (`linkExile.ts`).
    const link = linkExileAndReturn(
        [
            ...acc.triggerDescriptors,
            ...acc.chapterAbilities,
            ...acc.activatedAbilities.map((a) => ({
                effects: a.effects ?? [],
                targetRequirement: a.targetRequirement,
            })),
        ],
        [
            ...acc.grantTemplates.map((a) => a.effects ?? []),
            ...acc.triggeredGrantTemplates.map((a) => a.effects),
        ],
        acc.staticAbilities
    );
    if (!link.ok)
        return { ok: false, reason: link.reason, fragment: card.oracleText };
    // CR 607.2a — a printed "exiled with it" reader links the card's exiles.
    linkPileReader(
        [
            ...acc.triggerDescriptors.map((a) => a.effects),
            ...acc.chapterAbilities.map((a) => a.effects),
            ...acc.activatedAbilities.map((a) => a.effects ?? []),
        ],
        card.oracleText
    );
    // CR 607.2a + CR 608.2h — a linked READ of the exiled card ("the exiled
    // card's owner creates …") takes the exile's snapshot across abilities.
    const capture = captureLinkedExile(
        [
            ...acc.triggerDescriptors,
            ...acc.chapterAbilities,
            ...acc.activatedAbilities.map((a) => ({
                effects: a.effects ?? [],
                targetRequirement: a.targetRequirement,
            })),
        ],
        [
            ...acc.grantTemplates.map((a) => a.effects ?? []),
            ...acc.triggeredGrantTemplates.map((a) => a.effects),
        ],
        acc.staticAbilities
    );
    if (!capture.ok)
        return { ok: false, reason: capture.reason, fragment: card.oracleText };
    // CR 603.10a — "the token" of a departure head names what ONE enters
    // ability of this card creates.
    const unlinkedToken = linkedTokenRefusal(
        acc.triggerDescriptors,
        acc.triggeredGrantTemplates,
        [acc.chapterAbilities, acc.activatedAbilities, acc.grantTemplates]
    );
    if (unlinkedToken !== null)
        return { ok: false, reason: unlinkedToken, fragment: card.oracleText };
    // CR 610.3 + 610.3c — the second one-shot effect: when this permanent
    // leaves, what it exiled returns under its owner's control. Gated on a
    // bundle being held, because the effect exists only if the exile did.
    if (link.untilLeaves) {
        const index = acc.triggerDescriptors.length;
        acc.triggerDescriptors.push({
            id:
                index === 0
                    ? `${slugify(card.name)}-trigger`
                    : `${slugify(card.name)}-trigger-${index + 1}`,
            oracleText: `When ${card.name} leaves the battlefield, return the exiled card to the battlefield under its owner's control.`,
            head: { kind: "left", scope: "self" },
            condition: { kind: "holds-exile-bundle" },
            effects: [{ op: "returnExiledForSource" }],
        });
    }

    const definition: CompiledDefinition = {
        name: card.name,
        types: [...typeLine.types],
    };
    if (typeLine.supertypes.length > 0)
        definition.supertypes = [...typeLine.supertypes];
    if (typeLine.subtypes.length > 0)
        definition.subtypes = [...typeLine.subtypes];

    if (card.manaCost.trim().length > 0) {
        const cost = readManaCost(card.manaCost);
        if (!cost.ok)
            return { ok: false, reason: cost.reason, fragment: cost.fragment };
        definition.manaCost = cost.cost;
    }
    // CR 202.2e — the object is each colour its colour indicator denotes; the
    // corpus row states it (no rules text does).
    if (card.colorIndicator !== undefined && card.colorIndicator.length > 0)
        definition.colorIndicator = [...card.colorIndicator] as Color[];

    if (typeLine.types.includes("Creature")) {
        const power = readSide(card, "power", acc.compiledStaticEffects);
        if (typeof power !== "number")
            return { ok: false, reason: power.error, fragment: card.typeLine };
        const toughness = readSide(
            card,
            "toughness",
            acc.compiledStaticEffects
        );
        if (typeof toughness !== "number")
            return {
                ok: false,
                reason: toughness.error,
                fragment: card.typeLine,
            };
        definition.power = power;
        definition.toughness = toughness;
    }
    if (typeLine.types.includes("Planeswalker")) {
        const loyalty = readPt(card.loyalty, "loyalty");
        if (typeof loyalty !== "number")
            return {
                ok: false,
                reason: loyalty.error,
                fragment: card.typeLine,
            };
        definition.loyalty = loyalty;
    }

    if (card.oracleText.length > 0) definition.oracleText = card.oracleText;
    if (acc.staticAbilities.length > 0)
        definition.staticAbilities = acc.staticAbilities;
    if (acc.activatedAbilities.length > 0)
        definition.activatedAbilities = acc.activatedAbilities;
    // CR 113.3c — descriptors, not abilities: the seam rebuilds them
    // (`cards/compiledTriggers.ts`). Nothing downstream of the compiler ever
    // sees this field — `expandDefinition` consumes it.
    if (acc.triggerDescriptors.length > 0)
        definition.triggerDescriptors = acc.triggerDescriptors;
    // CR 400.7d — a body reading the mana spent to cast its source, or an
    // as-enters copy capped by it, asks the cast payment to record it.
    if (
        readsSourceManaSpentOnCast(acc.triggerDescriptors) ||
        acc.asEntersCosts.some(
            (c) => c.kind === "copy" && c.manaValueAtMost === "manaSpentToCast"
        )
    )
        definition.noteManaSpent = true;
    // CR 715.2 — plain data: `expandChapterAbilities` derives the triggers.
    if (acc.chapterAbilities.length > 0)
        definition.chapterAbilities = acc.chapterAbilities;
    // CR 611 — descriptors, not effects, for the same reason as the triggers
    // above: `StaticEffect` is a predicate closure and the compiler emits JSON
    // (`cards/compiledStatics.ts`). `expandDefinition` consumes the field.
    if (acc.compiledStaticEffects.length > 0)
        definition.compiledStaticEffects = acc.compiledStaticEffects;
    // CR 614.1c / 122.1 — entry riders, applied AS the permanent enters. Never
    // a continuous effect and never a trigger (issue #1693).
    if (acc.entersTapped) definition.entersTapped = true;
    // CR 614.12 — the shockland pay-choice, applied AS the land enters.
    if (acc.entersTappedUnlessPay)
        definition.entersTappedUnlessPay = acc.entersTappedUnlessPay;
    // CR 614.1d — the board-conditional sibling, read AS the land enters.
    if (acc.entersTappedUnlessControls)
        definition.entersTappedUnlessControls = acc.entersTappedUnlessControls;
    // CR 614.1d — the turn-conditional sibling, read at the same moment.
    if (acc.entersTappedUnlessYourTurn)
        definition.entersTappedUnlessYourTurn = true;
    // CR 723.3a — "enters prepared", the same as-it-enters slot.
    if (acc.entersPrepared) definition.entersPrepared = true;
    // CR 614.10 — "Skip your draw step" is a replacement effect the phase code
    // reads off the definition, never a trigger and never a continuous effect.
    if (acc.drawStepReplacement) definition.drawStepReplacement = true;
    // CR 614.1a — a replacement is a closure; the compiler emits the flag and
    // `expandDefinition` rebuilds the `replacementEffects[]` entry from it.
    if (acc.shuffleFromAnywhere) definition.shuffleFromAnywhere = true;
    // CR 305.1 + CR 601.3 — the two card-level permissions `gre/rules.ts`
    // reads live off the battlefield; no cost replacement (that is the
    // Citadel's pay-life rider, a different clause).
    if (acc.playsFromLibraryTop) {
        const { lands, spellFilter } = acc.playsFromLibraryTop;
        if (lands) definition.playsLandsFromTopOfLibrary = true;
        definition.castsSpellsFromTopOfLibrary =
            spellFilter !== undefined ? { spellFilter } : {};
    }
    // CR 702.8a — the card-level flash permission the timing authority reads
    // (`castTimingBaseLegal`, `gre/rules.ts`); not the keyword (CR 604.1).
    if (acc.castAsThoughFlash) definition.castAsThoughFlash = true;
    // CR 601.3c — the timing authority (`castTimingBaseLegal`) and the charge
    // (`flashSurchargeRequired`) both read this field off the card.
    if (acc.flashSurcharge !== undefined)
        definition.flashSurcharge = acc.flashSurcharge;
    if (acc.sacrificeCostReduction !== undefined)
        definition.sacrificeCostReduction = acc.sacrificeCostReduction;
    if (acc.handExileCostReduction !== undefined)
        definition.handExileCostReduction = acc.handExileCostReduction;
    // CR 601.2f — folded by `getCostModifiers` as the spell is announced.
    if (acc.selfCostReduction !== undefined)
        definition.selfCostReduction = acc.selfCostReduction;
    // CR 615 — likewise a closure pair; `expandDefinition` rebuilds it.
    if (acc.damagePreventionCounterRemoval)
        definition.damagePreventionCounterRemoval = true;
    // CR 614.1a — likewise a closure; `expandDefinition` rebuilds it.
    if (acc.damageLifeFloor !== undefined)
        definition.damageLifeFloor = acc.damageLifeFloor;
    // CR 614.1a — likewise closures; `expandDefinition` rebuilds them.
    if (acc.compiledReplacements.length > 0)
        definition.compiledReplacements = acc.compiledReplacements;
    // CR 702.33d — `count: "kicker"` reads how many times the spell was
    // kicked. "If this creature was kicked, it enters with N counters" means
    // 0 or N, which that tally gives only for a lone, single kicker: a second
    // kicker or Multikicker would multiply the counters. "For each time it
    // was kicked" is the tally itself, and needs only a kicker to count.
    // A rider naming its kicker (CR 702.33f) reads that kicker's own payment
    // record, already resolved against this card's kicker line in lowering.
    const rider = acc.kickerRiders.find((r) => r.kickerId === undefined);
    if (rider !== undefined) {
        const kickers = acc.kickers ?? [];
        if (kickers.length === 0)
            return {
                ok: false,
                reason: "a kicked entry rider on a card that prints no kicker (CR 702.33e)",
                fragment: rider.line,
            };
        if (
            rider.per === "kicked" &&
            (kickers.length !== 1 || kickers[0]!.multi === true)
        )
            return {
                ok: false,
                reason: '"if it was kicked" counted by the kicker tally needs exactly one single kicker (CR 702.33d)',
                fragment: rider.line,
            };
    }
    // CR 608.2h — a cost printed below the spell text shares the cast's one
    // snapshot too.
    if (
        readsCostVictim(acc.spellEffects) &&
        (acc.alternativeCosts !== undefined ||
            acc.kickers !== undefined ||
            acc.bargain !== undefined)
    )
        return {
            ok: false,
            reason: "a cost's victim beside another optional or alternative cost (CR 608.2h)",
            fragment: card.name,
        };
    // CR 608.2h — "the discarded card" is the kicker's one hand-leg card
    // only while no other cost of the card gives a card up: an additional or
    // alternative cost's card would share (or take) the cast's one snapshot.
    if (
        acc.entersWithCounters.some((c) => c.count === "additionalCostMv") &&
        (acc.additionalCosts !== undefined ||
            acc.alternativeCosts !== undefined)
    )
        return {
            ok: false,
            reason: '"the discarded card" beside another additional or alternative cost (CR 608.2h)',
            fragment: rider?.line ?? card.name,
        };
    // CR 702.175a — the offspring cost rides the same `kickers[]` the cast
    // path reads; its `keyword` keeps it out of every "kicked" read.
    const keywordCosts = [
        acc.offspring,
        acc.conspire,
        acc.gift?.cost,
        acc.bargain,
        ...(acc.modeCosts ?? []),
    ].filter((cost): cost is KickerCost => cost !== undefined);
    const castKickers =
        keywordCosts.length === 0
            ? acc.kickers
            : [...(acc.kickers ?? []), ...keywordCosts];
    if (castKickers !== undefined) definition.kickers = castKickers;
    // CR 702.6a — "Equip is an activated ability of Equipment cards".
    if (acc.equipLine !== undefined && !typeLine.subtypes.includes("Equipment"))
        return {
            ok: false,
            reason: "equip on a card that is not an Equipment (CR 702.6a)",
            fragment: acc.equipLine,
        };
    // CR 301.5c — reconfigure is what lets an Equipment that's also a creature
    // equip at all; on anything else the attach half has nothing to mean.
    if (
        acc.reconfigureLine !== undefined &&
        !typeLine.subtypes.includes("Equipment")
    )
        return {
            ok: false,
            reason: "reconfigure on a card that is not an Equipment (CR 301.5c)",
            fragment: acc.reconfigureLine,
        };
    // CR 702.122a — "Crew is an activated ability of Vehicle cards"; a
    // Vehicle that is already a creature is a shape no fixture reads.
    if (acc.crewLine !== undefined) {
        if (
            !typeLine.subtypes.includes("Vehicle") ||
            typeLine.types.includes("Creature")
        )
            return {
                ok: false,
                reason: "crew on a card that is not a non-creature Vehicle (CR 702.122a)",
                fragment: acc.crewLine,
            };
        // CR 301.7a — a Vehicle's printed P/T, declared as `makeVehicle` does.
        definition.power = acc.vehiclePt!.power;
        definition.toughness = acc.vehiclePt!.toughness;
    }
    // CR 702.171a — every printed Saddle sits on a creature Mount; another
    // shape is one no fixture reads.
    if (
        acc.saddleLine !== undefined &&
        (!typeLine.subtypes.includes("Mount") ||
            !typeLine.types.includes("Creature"))
    )
        return {
            ok: false,
            reason: "saddle on a card that is not a creature Mount (CR 702.171a)",
            fragment: acc.saddleLine,
        };
    // CR 612.6 — "has the text "<ability>"" keeps the card's OWN activated
    // ability with that text; it must exist, or the clause retains nothing.
    if (acc.fullText !== undefined) {
        const retained = acc.activatedAbilities.find(
            (a) => a.oracleText === acc.fullText!.retainedAbilityText
        );
        if (retained === undefined)
            return {
                ok: false,
                reason: "a full-text effect retaining an ability the card does not print (CR 612.6)",
                fragment: acc.fullText.retainedAbilityText,
            };
        definition.fullText = {
            from: acc.fullText.from,
            requiresType: acc.fullText.requiresType,
            retainedActivatedAbilityIds: [retained.id],
        };
    }
    // CR 201.2a — a line reading "the chosen name" with no choice on the card
    // reads nothing (the engine would lock no spell): refuse, don't ship inert.
    if (
        acc.readsChosenNameLines.length > 0 &&
        acc.asEntersCardNameLines.length === 0
    )
        return {
            ok: false,
            reason: '"the chosen name" on a card with no as-enters card-name choice',
            fragment: acc.readsChosenNameLines[0]!,
        };
    // CR 614.12a — the reverse: a name choice no line of the card reads is a
    // choice the compiled card would ask for and never use — refuse.
    if (
        acc.asEntersCardNameLines.length > 0 &&
        acc.readsChosenNameLines.length === 0
    )
        return {
            ok: false,
            reason: "an as-enters card-name choice no line of the card reads",
            fragment: acc.asEntersCardNameLines[0]!,
        };
    // CR 607.2d — "the chosen type" with no creature-type choice on the card
    // names nothing (the predicate matches no creature): refuse, don't ship inert.
    if (
        acc.readsChosenTypeLines.length > 0 &&
        acc.asEntersCreatureTypeLines.length === 0
    )
        return {
            ok: false,
            reason: '"the chosen type" on a card with no as-enters creature-type choice',
            fragment: acc.readsChosenTypeLines[0]!,
        };
    // CR 106.5 — "the chosen color" with no colour choice on the card is mana
    // of an undefined type, for good: refuse, don't ship a land that taps for
    // nothing.
    if (
        acc.readsChosenColorLines.length > 0 &&
        acc.asEntersColorLines.length === 0
    )
        return {
            ok: false,
            reason: '"the chosen color" on a card with no as-enters color choice',
            fragment: acc.readsChosenColorLines[0]!,
        };
    // CR 614.12a — a condition on "the chosen player" with no opponent choice
    // on the card fails closed on every board: refuse, don't ship a trigger
    // that never fires.
    if (
        acc.readsChosenPlayerLines.length > 0 &&
        acc.asEntersOpponentLines.length === 0
    )
        return {
            ok: false,
            reason: '"the chosen player" on a card with no as-enters opponent choice',
            fragment: acc.readsChosenPlayerLines[0]!,
        };
    // CR 614.12a — the converse: a choice nothing on the card reads. Every
    // printed one has a reader, so this card is one whose reader was not read.
    if (
        acc.asEntersColorLines.length > 0 &&
        acc.readsChosenColorLines.length === 0
    )
        return {
            ok: false,
            reason: "an as-enters color choice no line of the card reads",
            fragment: acc.asEntersColorLines[0]!,
        };
    // CR 614.12a — "choose a color and an opponent" is ONE line making both
    // choices of the one entry, so it counts once.
    const colorAndOpponent = colorAndOpponentLine(acc);
    const asEntersChoiceLines = [
        acc.asEntersCardNameLines,
        acc.asEntersCreatureTypeLines,
        colorAndOpponent ? [] : acc.asEntersOpponentLines,
        acc.asEntersColorLines,
    ].filter((lines) => lines.length > 0);
    if (asEntersChoiceLines.length > 1)
        return {
            ok: false,
            reason: "a card declares two as-enters choices",
            fragment: asEntersChoiceLines[0]![0]!,
        };
    // CR 614.12b — two as-enters choices on one card would be staged together
    // and the cost is cost-bearing; the compiler reads exactly one choice.
    if (
        acc.asEntersCosts.length > 1 ||
        (acc.asEntersCosts.length > 0 &&
            (acc.asEntersCardNameLines.length > 0 ||
                acc.asEntersCreatureTypeLines.length > 0 ||
                acc.asEntersOpponentLines.length > 0 ||
                acc.asEntersColorLines.length > 0))
    )
        return {
            ok: false,
            reason: "a card declares two as-enters choices",
            fragment: card.oracleText,
        };
    // CR 305.2 — additional land plays are a count on the definition.
    if (acc.extraLandDrops > 0) definition.extraLandDrops = acc.extraLandDrops;
    // CR 401.5 — the reveal scope is a flat field read live off the battlefield.
    if (acc.revealsLibraryTop) definition.revealsLibraryTop = "controller";
    // CR 701.18c + CR 402.3 — the revealed-hands scope, the same flat
    // live-read field (`computeHandRevealedPlayers`).
    if (acc.revealsHand !== undefined) definition.revealsHand = acc.revealsHand;
    // CR 401.5 — the private look scope, the same flat live-read field.
    if (acc.looksAtLibraryTop) definition.looksAtLibraryTop = "controller";
    // CR 305.1-analog — the unlimited land row of the graveyard play
    // permission record (ADR 0093); no gate, no cast half.
    if (acc.graveyardLandPlay && acc.graveyardCast !== undefined)
        return {
            ok: false,
            reason: "a graveyard land permission beside a cast permission with its own terms (one record, ADR 0093)",
            fragment: card.oracleText,
        };
    if (acc.graveyardLandPlay)
        definition.graveyardPlayPermission = { actions: ["play-land"] };
    if (acc.graveyardCast !== undefined)
        definition.graveyardPlayPermission = acc.graveyardCast;
    // CR 601.3 — the card's own graveyard cast permission; CR 702.178a — gated
    // on the owner's max speed unless an ungated line also grants it.
    if (acc.castableFromOwnGraveyard) {
        definition.castableFromOwnGraveyard = true;
        if (!acc.castableFromOwnGraveyardUngated)
            definition.castableFromOwnGraveyardRequiresMaxSpeed = true;
    }
    if (
        acc.entersWithCounters.length > 0 ||
        acc.asEntersCreatureTypeLines.length > 0 ||
        acc.asEntersCardNameLines.length > 0 ||
        acc.asEntersOpponentLines.length > 0 ||
        acc.asEntersColorLines.length > 0 ||
        acc.asEntersCosts.length > 0
    )
        definition.entersWith = {
            ...(acc.entersWithCounters.length > 0
                ? { counters: acc.entersWithCounters }
                : {}),
            // CR 614.12a / 205.3m — the whole creature-type list, the shape
            // the hand-written catalogue declares (Brass Herald).
            ...(acc.asEntersCreatureTypeLines.length > 0
                ? {
                      asEnters: [
                          {
                              kind: "subtypes" as const,
                              from: [...CREATURE_SUBTYPES],
                              count: 1,
                          },
                      ],
                  }
                : {}),
            // CR 614.1a — Mox Diamond's declined-discard-goes-to-graveyard,
            // Heart of Yavimaya's sacrifice-or-graveyard and CR 614.12a —
            // Sutured Ghoul's graveyard exile, the shapes the hand-written
            // cards declare.
            ...(acc.asEntersCosts.length > 0
                ? { asEnters: [acc.asEntersCosts[0]!] }
                : {}),
            // CR 614.1c / 614.12a — the shape Cursed Rack and The Rack declare.
            ...(acc.asEntersOpponentLines.length > 0 && !colorAndOpponent
                ? { asEnters: [{ kind: "opponent" as const }] }
                : {}),
            // CR 614.12a — the shape Quirion Elves and Voice of All declare:
            // the answer lands on `chosenModeId`, one of the `modes` below.
            ...(acc.asEntersColorLines.length > 0 && !colorAndOpponent
                ? { asEnters: [{ kind: "mode" as const }] }
                : {}),
            // CR 614.12a — both, in printed order (Jihad): the colour lands
            // on `chosenModeId`, the opponent on `chosenPlayerId`.
            ...(colorAndOpponent
                ? {
                      asEnters: [
                          { kind: "mode" as const },
                          { kind: "opponent" as const },
                      ],
                  }
                : {}),
            // CR 614.12a / 201.4a — "nonland card name", enforced exactly by
            // the filter (the shape Meddling Mage is hand-written with); CR
            // 201.4 — a bare "card name" allows every name, so no filter.
            ...(acc.asEntersCardNameLines.length > 0
                ? {
                      asEnters: [
                          acc.asEntersCardNames === "any"
                              ? { kind: "name" as const }
                              : {
                                    kind: "name" as const,
                                    filter: { excludeType: "Land" as const },
                                },
                      ],
                  }
                : {}),
        };
    // CR 113.3a — the spell site. `modes` and `effects` are mutually exclusive
    // by construction (one `lowerLine` case writes each, and a line of the
    // other kind fails the card), which is also what `validateEffectScript`
    // asserts. Several plain spell-text lines are ONE `effects` body.
    // CR 601.2f / 702.34a — an additional cost and a flashback cost are RIDERS
    // on casting the spell; neither is a spell. A card that consumed one and
    // no body line is a card whose effect line we failed to read while
    // reporting success, so it fails rather than compiling to a castable spell
    // that does nothing. (No corpus card reaches this today — it is the
    // invariant, not a fix.)
    // A kicker (CR 702.33a) on an instant or sorcery is the same kind of
    // rider; on a permanent it rides the permanent spell, which has no text
    // of its own to lose.
    const isSpellCard =
        typeLine.types.includes("Instant") ||
        typeLine.types.includes("Sorcery");
    if (
        (acc.additionalCosts !== undefined ||
            acc.flashback !== undefined ||
            (acc.kickers !== undefined && isSpellCard)) &&
        acc.spellEffects === undefined &&
        acc.spellModes === undefined
    )
        return {
            ok: false,
            reason: "a cast-time cost rider with no spell text to ride on",
            fragment: card.oracleText,
        };
    // CR 303.4b — "enchanted <noun>" is the Aura's host. A card that says it
    // without an enchant line has no host we read, and a noun its enchant
    // restriction can never satisfy ("Enchant land" + "Enchanted creature")
    // names an object the Aura cannot be attached to — both misreads.
    // CR 702.103b — a bestowed spell "gains enchant creature": the host a
    // bestow card's "enchanted creature" names, with no enchant line printed.
    if (acc.hostNouns.length > 0) {
        const requirement =
            acc.enchantRequirement ??
            (acc.bestow !== undefined
                ? ({ type: "Creature" } satisfies Pick<
                      TargetRequirement,
                      "type"
                  >)
                : undefined);
        if (requirement === undefined)
            return {
                ok: false,
                reason: '"enchanted" on a card with no enchant line (CR 303.4b)',
                fragment: card.oracleText,
            };
        const enchantable = Array.isArray(requirement.type)
            ? requirement.type
            : [requirement.type];
        const stranger = acc.hostNouns.find(
            (noun) => noun !== "permanent" && !enchantable.includes(noun)
        );
        if (stranger !== undefined)
            return {
                ok: false,
                reason: `"enchanted ${stranger.toLowerCase()}" on an Aura that cannot enchant one (CR 303.4b)`,
                fragment: card.oracleText,
            };
    }
    if (acc.grantTemplates.length > 0)
        definition.grantTemplates = acc.grantTemplates;
    if (acc.triggeredGrantTemplates.length > 0)
        definition.triggerGrantDescriptors = acc.triggeredGrantTemplates;
    if (acc.exemptFromProtectionDetach === true)
        definition.exemptFromProtectionDetach = true;
    if (acc.cantBeCountered === true) definition.cantBeCountered = true;
    if (acc.openingHandAction !== undefined)
        definition.openingHandAction = acc.openingHandAction;
    if (acc.deckConstructionAbility !== undefined)
        definition.deckConstructionAbility = acc.deckConstructionAbility;
    if (acc.enchantRequirement !== undefined) {
        // CR 702.5a / 303.4a — enchant restricts an AURA; on any other object
        // it restricts nothing the engine would ever ask about, so a card that
        // reads as one is a card whose type line or text we misread.
        if (!typeLine.subtypes.includes("Aura"))
            return {
                ok: false,
                reason: "enchant on an object that is not an Aura (CR 702.5a)",
                fragment: card.typeLine,
            };
        // The same card-level field carries a spell's announced target; an
        // Aura with spell text as well would have two claims on it.
        //
        // Issue #4220 — the ADDITIONAL list is checked too. `declareTargets`
        // leaves `targetRequirement` undefined when the spell's first group is
        // kicker-gated (CR 702.33g), so an Aura whose only target sits inside
        // the gate would slip past a primary-only check: the enchant
        // restriction would take slot 0 and shift the gated group to slot 1,
        // while the compiled script's gated op still reads `{ target: 0 }`.
        // Emitting a wrong definition is the one thing a fail-closed compiler
        // may not do, so the refusal covers both claims. UNREACHABLE today
        // and untestable through the compiler: the spell slot refuses "If
        // this spell was kicked, …" on an Aura type line two layers earlier,
        // and the corpus holds no Aura that is kicked AND targets. Kept for
        // the same reason `castAdjustedTargetRequirement`'s morph branch is —
        // this states a fact about the RULE, not about today's corpus.
        if (
            acc.spellTargetRequirement !== undefined ||
            acc.spellAdditionalTargetRequirements !== undefined
        )
            return {
                ok: false,
                reason: "an Aura's enchant restriction and a spell target both claim targetRequirement",
                fragment: card.oracleText,
            };
        definition.targetRequirement = acc.enchantRequirement;
    }
    if (acc.overload !== undefined) {
        // CR 702.96a — overload is a spell's alternative cost; a permanent
        // spell has no text of its own to change.
        if (acc.spellEffects === undefined || !isSpellCard)
            return {
                ok: false,
                reason: "an overload cost with no instant or sorcery text to change (CR 702.96a)",
                fragment: card.oracleText,
            };
        if (
            acc.spellAdditionalTargetRequirements !== undefined ||
            acc.spellKickedTargetRequirement !== undefined ||
            acc.spellTargetRequirement === undefined
        )
            return {
                ok: false,
                reason: "an overload spell reads exactly one printed target requirement (CR 702.96b)",
                fragment: card.oracleText,
            };
        const swept = lowerOverloadSweep(acc.spellEffects);
        if (!swept.ok)
            return {
                ok: false,
                reason: swept.reason,
                fragment: card.oracleText,
            };
        acc.spellEffects = swept.value;
        definition.overload = acc.overload;
    }
    if (acc.gift !== undefined && isSpellCard) {
        // CR 702.174b/j — "If this spell's gift cost was paid, [effect]",
        // before any other spell ability of the card.
        if (acc.spellEffects === undefined)
            return {
                ok: false,
                reason: "a gift on an instant or sorcery with no Effect Script to open (CR 702.174j)",
                fragment: card.oracleText,
            };
        acc.spellEffects = [
            ...giftSpellOps(acc.gift.kind, acc.gift.cost.id),
            ...acc.spellEffects,
        ];
    }
    if (acc.spellEffects !== undefined) {
        definition.effects = acc.spellEffects;
        if (destroysEveryLand(acc.spellEffects))
            definition.destroysAllLands = true;
    }
    if (acc.spellTargetRequirement !== undefined)
        definition.targetRequirement = acc.spellTargetRequirement;
    if (acc.spellAdditionalTargetRequirements !== undefined)
        definition.additionalTargetRequirements =
            acc.spellAdditionalTargetRequirements;
    if (acc.spellKickedTargetRequirement !== undefined)
        definition.kickedTargetRequirement = acc.spellKickedTargetRequirement;
    if (acc.spellModes !== undefined) definition.modes = acc.spellModes;
    // CR 105.1 — the as-enters picker's five answers; each id is a colour.
    if (acc.asEntersColorLines.length > 0)
        definition.modes = asEntersColorModes();
    if (acc.spellModeSelection !== undefined)
        definition.modeSelection = acc.spellModeSelection;
    if (acc.additionalCosts !== undefined)
        definition.additionalCosts = acc.additionalCosts;
    if (acc.flashback !== undefined) definition.flashback = acc.flashback;
    if (acc.castPhaseRestriction !== undefined)
        definition.castPhaseRestriction = acc.castPhaseRestriction;
    if (acc.alternativeCosts !== undefined)
        definition.alternativeCosts = acc.alternativeCosts;
    if (acc.madness !== undefined) definition.madness = acc.madness;
    if (acc.plot !== undefined) definition.plot = acc.plot;
    if (acc.suspend !== undefined) definition.suspend = acc.suspend;
    if (acc.foretell !== undefined) definition.foretell = acc.foretell;
    if (acc.miracle !== undefined) definition.miracle = acc.miracle;
    if (acc.harmonize !== undefined) definition.harmonize = acc.harmonize;
    if (acc.mayhem !== undefined) definition.mayhem = acc.mayhem;
    if (acc.morph !== undefined) definition.morph = acc.morph;
    if (acc.impending !== undefined) definition.impending = acc.impending;
    if (acc.warp !== undefined) definition.warp = acc.warp;
    if (acc.bestow !== undefined) definition.bestow = acc.bestow;
    if (acc.escape !== undefined) definition.escape = acc.escape;
    if (acc.echo !== undefined) definition.echo = acc.echo;
    if (acc.cumulativeUpkeep !== undefined)
        definition.cumulativeUpkeep = acc.cumulativeUpkeep;
    if (acc.splice !== undefined) {
        const spliced: CompiledDefinition = {
            ...definition,
            splice: acc.splice,
        };
        if (!isRevealableSpliceCard(spliced))
            return {
                ok: false,
                reason: "a splice card whose text is not one untargeted Effect Script (CR 702.47b)",
                fragment: card.oracleText,
            };
        definition.splice = acc.splice;
    }
    restorePrintedSelf(definition, printedSelfName(card));
    return {
        ok: true,
        definition,
        plannedMechanics: acc.plannedMechanics,
        ungrantableKeywords: acc.ungrantableKeywords,
    };
}

/** Display strings a player reads: an ability's printed line and a mode's
 *  picker row. Everything else is behaviour and keeps whatever it holds. */
const SELF_DISPLAY_KEYS: ReadonlySet<string> = new Set(["oracleText", "label"]);

/**
 * CR 201.5 — `normalize.ts` replaced the card's own name with `SELF_MARKER`
 * so the GRAMMAR could bind a referent; every display string the lowering
 * copied from a parsed line still carries it (issue #10429: "Exile {self}:
 * Destroy all creatures." on the stack, `{self}` drawn as a broken mana
 * symbol). One pass over the finished definition puts the printed name back
 * in every nested display string, so no ability kind can miss it. The card's
 * own `oracleText` is the raw Oracle and never held the marker.
 */
function restorePrintedSelf(
    definition: CompiledDefinition,
    selfName: string
): void {
    const visit = (node: unknown): void => {
        if (Array.isArray(node)) {
            for (const item of node) visit(item);
            return;
        }
        if (node === null || typeof node !== "object") return;
        const record = node as Record<string, unknown>;
        for (const [key, value] of Object.entries(record)) {
            if (
                typeof value === "string" &&
                SELF_DISPLAY_KEYS.has(key) &&
                value.includes(SELF_MARKER)
            )
                record[key] = value.split(SELF_MARKER).join(selfName);
            else visit(value);
        }
    };
    for (const [key, value] of Object.entries(definition))
        if (key !== "oracleText") visit(value);
}

/**
 * The fields a revealable splice card's Compiled Definition may carry: its
 * characteristics, its one Effect Script, and the splice ability itself.
 *
 * CR 702.47a adds the card's rules text to the spell it is spliced onto, and
 * `gre/splice.ts` adds exactly the `effects` list — so any other field the
 * card's text lowered to (a target, a mode, a trigger, an additional cost) is
 * text a reveal would be paid for and then not deliver. Listed by what is
 * ALLOWED rather than by what is not, so a field the lowering learns later is
 * refused here until someone decides a reveal carries it.
 */
const REVEALABLE_SPLICE_FIELDS: ReadonlySet<string> = new Set([
    "name",
    "types",
    "supertypes",
    "subtypes",
    "manaCost",
    // CR 202.2e — a characteristic of the revealed card, like its mana cost;
    // the spell it is spliced onto gains only its text (CR 702.47a).
    "colorIndicator",
    "oracleText",
    "effects",
    // CR 702.47d — "Choose targets for the added text normally (see rule
    // 601.2c)": a spliced card's target requirement joins the spell's own
    // announcement (`splicedTargetGroups`, `gre/splice.ts`), so it is text a
    // reveal delivers. Which requirement SHAPES it can carry is the engine
    // predicate's call (`spliceTargetGroupIsAnnounceable`), not this list's.
    "targetRequirement",
    "destroysAllLands",
    "splice",
]);

/** CR 702.47b — "You can't choose to use a splice ability if you can't make
 *  the required choices (targets, etc.) for that card's rules text": is this
 *  compiled splice card one the engine can reveal end to end? The engine's
 *  own predicate (`spliceCardIsSupported`) is the authority on the hydrated
 *  shape; the field allowlist closes the compiled-only fields it never sees. */
function isRevealableSpliceCard(definition: CompiledDefinition): boolean {
    return (
        Object.keys(definition).every((key) =>
            REVEALABLE_SPLICE_FIELDS.has(key)
        ) &&
        // The allowlist above refuses `triggerDescriptors`, so the definition has
        // no trigger left to expand.
        spliceCardIsSupported(definition as ExpandedCardDefinition)
    );
}
