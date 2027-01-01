/**
 * Lowering: static-clause IR → the `CardDefinition` fields a continuous static
 * ability lives in (CR 113.3d, ADR 0045 / ADR 0105).
 *
 * There are five destinations, and which one a clause takes is a statement
 * about the ENGINE, not about the sentence — which is why this file exists
 * rather than the clause carrying its own encoding:
 *
 *  - `compiledStaticEffects[]` — a real CR 611 continuous effect, emitted as a
 *    JSON descriptor because every `StaticEffect` kind carries a predicate
 *    closure (`cards/compiledStatics.ts`);
 *  - `entersTapped` / `entersWith` — a CR 614.1c self-replacement. NOT a
 *    continuous effect and deliberately not modelled as one: it is applied as
 *    the permanent enters, before the first layer read, and the catalogue-wide
 *    guard `cards/__tests__/entersWithCounters.test.ts` reds on the trigger-
 *    shaped alternative;
 *  - `drawStepReplacement` — CR 614.10, an unconditional skip of the
 *    turn-based draw: a per-card flag `gre/phases.ts` reads live, exactly as
 *    the hand-written Necropotence / Solitary Confinement declare it (it
 *    suppresses the draw, not the step — see the frame in `staticClause.ts`);
 *  - `shuffleFromAnywhere` — CR 614.1a, the self-referential "shuffle it into
 *    its owner's library instead" replacement: a JSON-pure flag
 *    `expandDefinition` rebuilds into the hand-written catalogue's
 *    `replacementEffects[]` entry (a replacement is a closure);
 *  - `damagePreventionCounterRemoval` — CR 615, the self "prevent that damage.
 *    Remove a +1/+1 counter" shield: the same JSON-pure-flag-for-a-closure
 *    shape, rebuilt by `expandDefinition` into two `replacementEffects[]`
 *    entries;
 *  - `damageLifeFloor` — CR 614.1a, the conditional "damage that would reduce
 *    your life total to less than N reduces it to N instead" declaration,
 *    rebuilt by `expandDefinition` into a `replacementEffects[]` entry;
 *  - `staticAbilities[]` — the `does-not-untap` marker, which the untap step
 *    reads directly (`gre/phases.ts`), and the CR 509.1b `minimum-blockers:N`
 *    marker, which the combat registry reads (`gre/combatRegistry.ts`). A filtered `untap-restriction` static
 *    would be the wrong encoding for a permanent talking about itself; the
 *    marker is what the hand-written catalogue writes (Island Fish Jasconius,
 *    Basalt Monolith).
 *
 * Nothing here allocates a target slot: a static ability targets nothing
 * (CR 115.1 — only spells and abilities that say "target" do), so there is no
 * `TargetSlots` walk and no one-target ceiling to pay.
 */

import type { CastProvenanceTest } from "../cards/castProvenance";
import { expandAnnihilator } from "../cards/abilities/annihilator";
import { expandChangeling } from "../cards/abilities/changeling";
import { expandMentor } from "../cards/abilities/mentor";
import { expandDemonstrate } from "../cards/abilities/demonstrate";
import { expandIngest } from "../cards/abilities/ingest";
import { expandCipher } from "../cards/abilities/cipher";
import { expandUndaunted } from "../cards/abilities/undaunted";
import { expandMobilize } from "../cards/abilities/mobilize";
import { expandModular } from "../cards/abilities/modular";
import { expandSunburst } from "../cards/abilities/sunburst";
import { expandEquipmentAttachTokens } from "../cards/abilities/equipment";
import { expandRavenous } from "../cards/abilities/ravenous";
import { expandUnleash } from "../cards/abilities/unleash";
import { expandWard } from "../cards/abilities/ward";
import { expandRiot } from "../cards/abilities/riot";
import { expandExtort } from "../cards/abilities/extort";
import { expandFadingVanishing } from "../cards/abilities/fadingVanishing";
import { expandHideaway } from "../cards/abilities/hideaway";
import { expandKeywordTriggers } from "../cards/abilities/keywordTriggers";
import {
    CONDITION_FILTER_FIELDS,
    MATERIALISED_FILTER_FIELDS,
    STATIC_FILTER_FIELDS,
    type CompiledCdaTerm,
    type CompiledStaticCondition,
    type CompiledStaticEffect,
} from "../cards/compiledStatics";
import type { CompiledReplacementEffect } from "../cards/compiledReplacements";
import type {
    CompiledControlsCondition,
    TriggerDescriptor,
} from "../cards/compiledTriggers";
import {
    BASIC_LAND_SUBTYPES,
    PERMANENT_TYPES,
    type DeckConstructionAbility,
    type FullTextEffect,
    type OpeningHandAction,
} from "../cards/types";
import type { PermanentFilter, SpellFilter } from "../cards/filters";
import type {
    AsEntersChoice,
    CardType,
    BeholdCost,
    CardDefinition,
    ExpandedCardDefinition,
    DamageLifeFloor,
    GraveyardPlayPermission,
    KickerCost,
    ManaCost,
    SelfCostReduction,
} from "../cards/types";
import { kickedValue } from "./lowerEffects";
import { deriveCastPermissionId } from "./castPermissionId";
import type { EffectSentenceIR } from "./grammar/shared/effectClause";
import type {
    HostNoun,
    QuotedAbilityIR,
    StaticClauseIR,
} from "./grammar/shared/staticClause";
import type { StaticConditionIR } from "./grammar/shared/condition";

/** Where one lowered static clause lands. All fields are optional and merged. */
export interface LoweredStatic {
    readonly effects?: readonly CompiledStaticEffect[];
    /** CR 702.1 — keywords this clause GRANTS, censused like printed ones. */
    readonly grantedKeywords?: readonly {
        readonly ability: string;
        readonly implemented: boolean;
    }[];
    /**
     * CR 303.4b — the noun "enchanted" was printed with. Present only on a
     * host clause; `lower.ts` checks it against the card's enchant line,
     * which this per-line lowering cannot see.
     */
    readonly host?: HostNoun;
    /**
     * CR 113.1a — abilities granted in quotation marks, still as IR: they
     * are lowered by `lower.ts` through the same functions a printed ability
     * goes through, onto `grantTemplates[]` under `id` — the id the
     * `activated-grant` descriptor in `effects` names.
     */
    readonly quotedAbilities?: readonly {
        readonly id: string;
        readonly text: string;
        readonly ability: QuotedAbilityIR;
        /** The name the granted ability's prompts use for its source, where
         *  that is not the granting card: a set-wide grant's source is each
         *  recipient ("this artifact"), never the card that grants. */
        readonly selfName?: string;
    }[];
    /** CR 702.16n — "This effect doesn't remove this Aura." */
    readonly exemptFromProtectionDetach?: true;
    readonly entersTapped?: true;
    /** CR 614.12 — the shockland pay-choice (`entersTappedUnlessPay`), or
     *  CR 701.4a — the behold land's. */
    readonly entersTappedUnlessPay?:
        | { readonly life: number }
        | { readonly behold: BeholdCost };
    /** CR 614.1d — "enters tapped unless you control …" (`entersTappedUnlessControls`). */
    readonly entersTappedUnlessControls?: CompiledControlsCondition;
    /** CR 614.1d — "enters tapped if it's not your turn". */
    readonly entersTappedUnlessYourTurn?: true;
    /** CR 723.3a — "This creature enters prepared." */
    readonly entersPrepared?: true;
    /** CR 113.6g — "This spell can't be countered." */
    readonly cantBeCountered?: true;
    /** CR 103.6a — "you may begin the game with it on the battlefield". */
    readonly openingHandAction?: OpeningHandAction;
    /** CR 113.6n — "<self> can be your commander.", "A deck can have any number
     *  of cards named <self>." */
    readonly deckConstructionAbility?: DeckConstructionAbility;
    /** CR 614.10 — "Skip your draw step". */
    readonly drawStepReplacement?: true;
    /**
     * CR 614.1a / 614.10 — "you may skip that draw|step. If you do, <body>":
     * still IR, because the body is lowered by `lower.ts` into the card's own
     * DRAW trigger (it needs the card's name and the trigger lowering).
     */
    readonly optionalDrawSkip?: {
        readonly skips: "draw" | "step";
        readonly effects: readonly EffectSentenceIR[];
    };
    /** CR 305.2 — additional land plays each turn. */
    readonly extraLandDrops?: number;
    /** CR 401.5 — the controller plays with their library top revealed. */
    readonly revealsLibraryTop?: "controller";
    /** CR 701.18c + CR 402.3 — whose hands are played revealed. */
    readonly revealsHand?: "opponents";
    /** CR 401.5 — the controller may look at their library top any time. */
    readonly looksAtLibraryTop?: "controller";
    /** CR 305.1-analog — the controller may play lands from their graveyard. */
    readonly graveyardLandPlay?: true;
    /** CR 601.3 — a standing permission to cast from the graveyard. */
    readonly graveyardCast?: GraveyardPlayPermission;
    /** CR 601.3 — "You may cast this card from your graveyard". */
    readonly castableFromOwnGraveyard?: true;
    /** CR 702.178a / 702.178b — that permission behind "Max speed —". */
    readonly castableFromOwnGraveyardRequiresMaxSpeed?: true;

    /** CR 614.1a — the "instead" cost an entering permanent pays (discard a
     *  card, sacrifice a permanent), as the `entersWith.asEnters` member. */
    readonly asEntersCost?: AsEntersCost;
    /** CR 305.1 + CR 601.3 — "You may play lands and cast spells from the top
     *  of your library": land plays and casts off the top card. */
    readonly playsFromLibraryTop?: {
        readonly lands: boolean;
        readonly spellFilter?: SpellFilter;
    };
    /** CR 614.1a — the self-shuffle replacement. */
    readonly shuffleFromAnywhere?: true;
    /** CR 702.8a — "You may cast this spell as though it had flash." */
    readonly castAsThoughFlash?: true;
    /** CR 601.3c — the additional cost of casting outside sorcery timing. */
    readonly flashSurcharge?: ManaCost;
    /** CR 601.2f — the spell's own reduction, read as it is cast. */
    readonly selfCostReduction?: SelfCostReduction;
    /** CR 601.2b — an optional additional cost that reduces the spell's own
     *  cost, paid in permanents or in cards from hand. */
    readonly sacrificeCostReduction?: CardDefinition["sacrificeCostReduction"];
    readonly handExileCostReduction?: CardDefinition["handExileCostReduction"];
    /** CR 603.7a — triggered abilities the clause arms, as descriptors. */
    readonly triggeredAbilities?: readonly TriggerDescriptor[];
    /** CR 615 — "prevent that damage. Remove a +1/+1 counter". */
    readonly damagePreventionCounterRemoval?: true;
    /** CR 614.1a — "damage that would reduce your life total to less than N
     *  reduces it to N instead", while the controller controls a creature. */
    readonly damageLifeFloor?: DamageLifeFloor;
    /** CR 614.1a — replacement effects, as JSON descriptors
     *  `expandDefinition` rebuilds (`cards/compiledReplacements.ts`). */
    readonly replacements?: readonly CompiledReplacementEffect[];
    readonly entersWithCounters?: {
        readonly type: string;
        /** `"X"`: CR 107.3m, the cast X (`lower.ts` checks the {X} pip).
         *  `{ ifOpponentLostLifeThisTurn }`: CR 119.3, gated on the tally.
         *  `{ ifCast }`: CR 400.7d, gated on the spell it was. */
        readonly count:
            | number
            | "X"
            | { ifOpponentLostLifeThisTurn: number }
            | { ifCast: CastProvenanceTest; count: number }
            | { countedSet: CompiledCdaTerm };
    };
    /** CR 614.12a / 205.3m — "As this enters, choose a creature type". */
    readonly asEntersCreatureType?: true;
    /** CR 614.12a / 201.4 / 201.4a — "As this enters, choose a [nonland]
     *  card name": which names are legal. */
    readonly asEntersCardName?: "nonland" | "any";
    /** CR 614.1c / 614.12a — "As this enters, choose an opponent". */
    readonly asEntersOpponent?: true;
    /** CR 614.12a / 105.1 — "As this enters, choose a color". */
    readonly asEntersColor?: true;
    /** CR 601.3a — the lowered clause reads the card's `chosenName`;
     *  `lower.ts` checks the card also declares the as-enters choice. */
    readonly readsChosenName?: true;
    /** CR 607.2d — the lowered clause reads the card's `chosenSubtypes`;
     *  `lower.ts` checks the card also declares the as-enters type choice. */
    readonly readsChosenType?: true;
    /**
     * CR 614.1c / 702.33e — kicker-counted entry counters, one `"kicker"`
     * entry per printed counter: `entersWith` SUMS same-type entries, and
     * `count: "kicker"` reads the times-kicked tally, so N entries is N
     * counters per kick (the catalogue's own encoding — Duskwalker, Llanowar
     * Elite). `per` is kept for `lower.ts`, which owns the card-level check
     * that a "kicked" rider reads a lone single kicker.
     */
    readonly kickerCounters?: {
        readonly counters: readonly {
            readonly type: string;
            readonly count:
                | "kicker"
                | "additionalCostMv"
                | { readonly additionalCostPaid: string };
        }[];
        readonly per: "kicked" | "each-kick";
        /** CR 702.33f — the one kicker a "with its {A} kicker" rider reads;
         *  absent when the rider reads the tally. */
        readonly kickerId?: string;
    };
    /** CR 612.6 — the card's full-text effect; `lower.ts` resolves the quoted
     *  ability's text to the id of the card's own activated ability. */
    readonly fullText?: {
        readonly from: FullTextEffect["from"];
        readonly requiresType: FullTextEffect["requiresType"];
        readonly retainedAbilityText: string;
    };
    readonly staticAbility?: string;
    /** CR 702.1 — granted, but only ever implemented for a PRINTED keyword. */
    readonly ungrantableKeywords?: readonly string[];
}

/** The as-enters members that are a COST the entering permanent pays (or,
 *  for the graveyard exile, a pile it takes: CR 614.12a; for the copy, the
 *  object it enters as: CR 614.1c). */
export type AsEntersCost = Extract<
    AsEntersChoice,
    { kind: "discard" | "sacrifice" | "exileFromGraveyard" | "copy" }
>;

export type LowerStaticResult =
    | { readonly ok: true; readonly lowered: LoweredStatic }
    | { readonly ok: false; readonly reason: string };

/**
 * CR 502.3 — the engine-internal marker for "doesn't untap during your untap
 * step", read by the untap step in `gre/phases.ts`. Named from the Mechanics
 * Registry row id (`ENGINE_INTERNAL_MARKERS`, `cards/mechanicsRegistry.ts`)
 * rather than spelled inline at the call site.
 */
const DOES_NOT_UNTAP_MARKER = "does-not-untap";

/**
 * CR 509.1b — "can't be blocked", spelled as the Mechanics Registry's
 * `unblockable` keyword row (the obsolete keyword name the engine still reads,
 * `gre/combatRegistry.ts`).
 */
export const UNBLOCKABLE_KEYWORD = "unblockable";

/**
 * CR 509.1b — the engine-internal `minimum-blockers:N` marker for "can't be
 * blocked except by N or more creatures", read by `MINIMUM_BLOCKER_RULES`
 * (`gre/combatRegistry.ts`). Spelled as the Mechanics Registry row's
 * `bindingPattern` (`ENGINE_INTERNAL_MARKERS`, `cards/mechanicsRegistry.ts`).
 */
function minimumBlockersMarker(count: number): string {
    return `minimum-blockers:${count}`;
}

/**
 * Is this keyword implemented by DEFINITION-LEVEL EXPANSION rather than by an
 * instance-level `staticAbilities` read?
 *
 * A `keyword-grant` writes its keyword onto the TARGET INSTANCE's
 * `staticAbilities` (`beginApplyingStaticEffects`, `gre/state.ts`). That is
 * enough for a keyword the engine honours by reading that array —
 * `haste`, `flying`, `lifelink`. It is NOT enough for one whose implementation
 * is an ADR 0054 expander: `expandMentor` reads
 * `def.staticAbilities` off the DEFINITION and injects a triggered ability
 * there (CR 702.134a mentor), and trigger collection reads the definition's
 * `triggeredAbilities`, never the instance's keyword list. Granting `mentor`
 * therefore produces no trigger at all: "Creatures you control have mentor"
 * would ship `ready` and do nothing.
 *
 * The registry's `status: "implemented"` cannot answer this — it is a claim
 * about the PRINTED keyword, and reading it as a claim about the GRANTED one
 * is the actual defect. So the question is asked of the expanders themselves:
 * run the ADR 0054 chain over a synthetic definition carrying only this
 * keyword and see whether anything was injected. Derived, not hand-listed, so
 * a keyword that becomes expander-backed later cannot silently start shipping
 * inert grants.
 */
export function isDefinitionLevelKeyword(keyword: string): boolean {
    const bare: ExpandedCardDefinition = {
        ...GRANT_PROBE,
        staticAbilities: [keyword],
    };
    return expandKeywords(bare) !== bare;
}

/**
 * Does a STATIC grant of `keyword` reach the engine anyway, because an expander
 * puts a `triggered-grant` of its trigger beside it (`staticKeywordGrant.ts`)?
 * The census' exception to "granting an expander-backed keyword does nothing",
 * asked of the expanders for the same reason as above.
 */
function staticGrantOfKeywordIsExpanded(keyword: string): boolean {
    const expanded = expandKeywords({
        ...GRANT_PROBE,
        staticEffects: [
            { kind: "keyword-grant", applies: () => true, keyword },
        ],
    });
    return (
        expanded.staticEffects?.some((e) => e.kind === "triggered-grant") ===
        true
    );
}

const GRANT_PROBE: ExpandedCardDefinition = {
    id: "oracle-grant-probe",
    rarity: "common",
    name: "Grant probe",
    types: ["Creature"],
    power: 1,
    toughness: 1,
};

/**
 * The keyword expanders from `expandDefinition`'s chain (`cards/registry.ts`)
 * that key off `staticAbilities` or a static grant. `expandChapterAbilities` is
 * deliberately absent: it reads `chapterAbilities`, not a keyword, so no grant
 * can reach it. Each returns its INPUT unchanged when its keyword is absent,
 * which is what makes identity the honest test.
 */
function expandKeywords(def: ExpandedCardDefinition): ExpandedCardDefinition {
    return expandRavenous(
        expandEquipmentAttachTokens(
            expandSunburst(
                expandModular(
                    expandCipher(
                        expandDemonstrate(
                            expandChangeling(
                                expandUndaunted(
                                    expandIngest(
                                        expandMobilize(
                                            expandAnnihilator(
                                                expandHideaway(
                                                    expandFadingVanishing(
                                                        expandKeywordTriggers(
                                                            expandExtort(
                                                                expandMentor(
                                                                    expandRiot(
                                                                        expandUnleash(
                                                                            expandWard(
                                                                                def
                                                                            )
                                                                        )
                                                                    )
                                                                )
                                                            )
                                                        )
                                                    )
                                                )
                                            )
                                        )
                                    )
                                )
                            )
                        )
                    )
                )
            )
        )
    );
}

/**
 * A one-member `types` / `subtypes` array spelled as the bare string the
 * hand-written catalogue writes (`{ types: "Land", subtypes: "Island" }`).
 * `PermanentFilter` reads both identically; the spelling is kept so a compiled
 * lock and a hand-written one are the same object to the gold harness.
 */
function catalogueSpelling(filter: PermanentFilter): PermanentFilter {
    const out: Record<string, unknown> = { ...filter };
    for (const field of ["types", "subtypes"] as const) {
        const value = out[field];
        if (Array.isArray(value) && value.length === 1) out[field] = value[0];
    }
    return out as PermanentFilter;
}

/** How a prompt names the recipient of an ability granted to a set: by the one
 *  card type the set names, or as the permanent it is. */
function hostSelfName(filter: PermanentFilter): string {
    const types = [filter.types ?? []].flat();
    return `this ${types.length === 1 ? types[0]!.toLowerCase() : "permanent"}`;
}

/**
 * @param oracleText the whole static LINE, full stop included. The
 * `cast-permission` kind needs it because the sentence is what the caster
 * reads on the cast option itself (`AlternativeCost.description`,
 * `gre/castPermissions.ts`), so it is behaviour-adjacent text rather than a
 * label lowering could synthesise.
 * @param nextId a card-unique id for an object this clause names — a granted
 * ability's template, a combat restriction. Minted by `lower.ts`, which is
 * the only place that knows what the card has already claimed.
 */
export function lowerStaticClause(
    clause: StaticClauseIR,
    oracleText: string,
    nextId: (suffix: string) => string,
    /** CR 702.33a — the card's kicker costs, ids assigned (`lowerKickers`),
     *  for a line that reads one back. Empty on a card with no kicker. */
    kickers: readonly KickerCost[] = []
): LowerStaticResult {
    switch (clause.kind) {
        case "pt-buff":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "pt-buff",
                            filter: clause.filter,
                            power: clause.power,
                            toughness: clause.toughness,
                            // CR 702.179f — the buff is per point of speed.
                            ...(clause.perYourSpeed === true
                                ? {
                                      count: {
                                          kind: "controller-speed" as const,
                                      },
                                  }
                                : {}),
                            // CR 122.1 — per counter of the kind on the source.
                            ...(clause.perSourceCounter !== undefined
                                ? { count: clause.perSourceCounter }
                                : {}),
                        },
                    ],
                },
            };
        case "self-pt-buff-conditional": {
            const condition = lowerStaticCondition(clause.condition);
            if (!condition.ok) return condition;
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "pt-buff",
                            appliesTo: "self",
                            power: clause.power,
                            toughness: clause.toughness,
                            condition: condition.condition,
                        },
                    ],
                },
            };
        }
        case "self-pt-buff-per-controlled": {
            // CR 613.4c — the count is re-read at every stat read, so any
            // field a static filter answers is live here.
            const unreadable = Object.keys(clause.filter).find(
                (field) => !STATIC_FILTER_FIELDS.has(field)
            );
            if (unreadable !== undefined)
                return {
                    ok: false,
                    reason: `a "${unreadable}" clause cannot be counted by a static buff`,
                };
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "pt-buff",
                            appliesTo: "self",
                            power: clause.power,
                            toughness: clause.toughness,
                            count: {
                                kind: "controlled-permanents",
                                filter:
                                    clause.anyController === true
                                        ? clause.filter
                                        : {
                                              ...clause.filter,
                                              controllerRelation: "you",
                                          },
                            },
                        },
                    ],
                },
            };
        }
        case "self-pt-buff-counted":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "pt-buff",
                            appliesTo: "self",
                            power: clause.power,
                            toughness: clause.toughness,
                            count: clause.count,
                        },
                    ],
                },
            };
        case "self-pt-buff-per-graveyard-card":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "pt-buff",
                            appliesTo: "self",
                            power: clause.power,
                            toughness: clause.toughness,
                            count: {
                                kind: "controller-graveyard-cards",
                                types: clause.cardTypes,
                            },
                        },
                    ],
                },
            };
        case "keyword-grant":
            return {
                ok: true,
                lowered: {
                    ...grantCensus(clause.keywords, true),
                    effects: clause.keywords.map((keyword) => ({
                        kind: "keyword-grant" as const,
                        filter: clause.filter,
                        keyword: keyword.ability,
                    })),
                },
            };
        case "base-pt-set":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "pt-set",
                            filter: clause.filter,
                            ...(clause.power !== undefined
                                ? {
                                      power: clause.power,
                                      toughness: clause.toughness,
                                  }
                                : { toughness: clause.toughness }),
                        },
                    ],
                },
            };
        case "ability-grant": {
            const id = nextId("granted");
            return {
                ok: true,
                lowered: {
                    quotedAbilities: [
                        {
                            id,
                            text: clause.text,
                            ability: clause.ability,
                            selfName: hostSelfName(clause.filter),
                        },
                    ],
                    effects: [
                        {
                            kind:
                                clause.ability.kind === "triggered"
                                    ? "triggered-grant"
                                    : "activated-grant",
                            filter: clause.filter,
                            abilityId: id,
                        },
                    ],
                },
            };
        }
        // CR 701.6a + CR 101.2 — the engine's own `StaticSpellCounterImmunity`.
        case "spell-counter-immunity":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "spell-counter-immunity",
                            id: nextId("spell-counter-immunity"),
                            oracleText,
                            ...(clause.spells !== undefined
                                ? { spells: clause.spells }
                                : {}),
                            controlledBy: clause.controlledBy,
                        },
                    ],
                },
            };
        case "full-text-effect":
            return {
                ok: true,
                lowered: {
                    fullText: {
                        from: clause.from,
                        requiresType: clause.requiresType,
                        retainedAbilityText: clause.retainedAbilityText,
                    },
                },
            };
        case "graveyard-keyword-grant": {
            // CR 611.3a — the condition is read off the LAYER view, so its
            // filter may only name fields that view can answer.
            const unreadable = Object.keys(clause.condition.filter).find(
                (field) => !MATERIALISED_FILTER_FIELDS.has(field)
            );
            if (unreadable !== undefined)
                return {
                    ok: false,
                    reason: `a "${unreadable}" clause cannot be read by a static condition`,
                };
            return {
                ok: true,
                lowered: {
                    ...grantCensus([clause.keyword]),
                    effects: [
                        {
                            kind: "keyword-grant",
                            filter: clause.filter,
                            keyword: clause.keyword.ability,
                            zone: "graveyard",
                            condition: {
                                kind: clause.condition.kind,
                                filter: clause.condition.filter,
                                atLeast: clause.condition.atLeast,
                            },
                        },
                    ],
                },
            };
        }
        case "loyalty-activation-allowance":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "loyalty-activation-allowance",
                            extra: clause.extra,
                        },
                    ],
                },
            };
        case "cost-modifier":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "cost-modifier",
                            ...(clause.spells !== undefined
                                ? { spells: clause.spells }
                                : { abilities: clause.abilities }),
                            ...(clause.onlyOutsideAnnouncersTurn === true
                                ? { onlyOutsideAnnouncersTurn: true as const }
                                : {}),
                            ...(clause.onlyOutsideAnnouncersHand === true
                                ? { onlyOutsideAnnouncersHand: true as const }
                                : {}),
                            ...(clause.onlyAnnouncersNthSpellThisTurn !==
                            undefined
                                ? {
                                      onlyAnnouncersNthSpellThisTurn:
                                          clause.onlyAnnouncersNthSpellThisTurn,
                                  }
                                : {}),
                            // CR 118.7a — a generic reduction affects ONLY the
                            // generic component of a cost: a bare number, which
                            // the descriptor turns into mana (CR 601.2f applies
                            // it). A coloured one is carried as mana.
                            ...(clause.direction === "more"
                                ? { increase: clause.amount }
                                : { reduction: clause.amount }),
                            // CR 702.179f — the reduction is per point of speed.
                            ...(clause.perYourSpeed === true
                                ? {
                                      count: {
                                          kind: "controller-speed" as const,
                                      },
                                  }
                                : {}),
                            ...(clause.perControlled !== undefined
                                ? {
                                      count: {
                                          kind: "controlled-permanents" as const,
                                          filter: clause.perControlled,
                                      },
                                  }
                                : {}),
                        },
                    ],
                },
            };
        // CR 508.1d — the tax's id is a card-scoped private handle, like a
        // combat restriction's; the sentence is the rejection reason a player
        // reads when the tax cannot be paid.
        case "attack-mana-tax":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "attack-mana-tax",
                            id: nextId("attack-tax"),
                            oracleText,
                            attackers: clause.attackers,
                            perAttacker: clause.perAttacker,
                        },
                    ],
                },
            };
        // CR 508.1c — the id is a card-scoped private handle, like the tax's.
        case "attack-prohibition":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "attack-prohibition",
                            id: nextId("attack-ban"),
                            oracleText,
                            attackers: clause.attackers,
                        },
                    ],
                },
            };
        // CR 602.5 / 605.1a — the id is a card-scoped private handle.
        case "activation-lock":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "activation-restriction",
                            id: nextId(
                                `${clause.permanentTypes.join("-").toLowerCase()}-activation-lock`
                            ),
                            filter: {
                                types:
                                    clause.permanentTypes.length === 1
                                        ? clause.permanentTypes[0]!
                                        : [...clause.permanentTypes],
                                ...(clause.opponentsOnly && {
                                    controllerRelation: "opponents" as const,
                                }),
                            },
                            ...(clause.exemptManaAbilities && {
                                exemptManaAbilities: true as const,
                            }),
                            oracleText,
                        },
                    ],
                },
            };
        // CR 603.2 / 603.6a / 603.10a — the id is a card-scoped private
        // handle; entering always, dying when the sentence says so.
        case "trigger-suppression":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "trigger-suppression",
                            id: nextId("trigger-suppression"),
                            events: clause.dying
                                ? ["PERMANENT_ENTERED", "CREATURE_DIED"]
                                : ["PERMANENT_ENTERED"],
                            filter: {
                                types:
                                    clause.types.length === 1
                                        ? clause.types[0]
                                        : [...clause.types],
                            },
                            oracleText,
                        },
                    ],
                },
            };
        case "cast-permission": {
            // CR 601.3 — the permission's id is DERIVED from the clause, never
            // from the card: `collectCastPermissions` deduplicates on the bare
            // id across both battlefields, so two cards printing the same
            // sentence must offer ONE cast option rather than two
            // (`oracle/castPermissionId.ts` carries the whole argument).
            const terms = {
                kind: "cast-permission" as const,
                grantee: clause.grantee,
                filter: clause.filter,
                ...(clause.withoutPayingManaCost === true
                    ? { withoutPayingManaCost: true }
                    : {}),
                ...(clause.asThoughFlash === true
                    ? { asThoughFlash: true }
                    : {}),
                // CARD DATA, and part of the identity: the printed sentence
                // (issue #3284). The UI's short row name is `label`, which the
                // compiler never emits — it is an author's copy, and no
                // grammar derives one (`oracle/castPermissionId.ts`).
                oracleText,
            };
            return {
                ok: true,
                lowered: {
                    effects: [{ ...terms, id: deriveCastPermissionId(terms) }],
                },
            };
        }
        case "enters-with-counters": {
            const { type, count } = clause.counters;
            // CR 614.1c + CR 119.3 — the gated count rides the entry
            // vocabulary; a gated "X" is no printed form.
            if (clause.ifOpponentLostLifeThisTurn === true) {
                if (typeof count !== "number")
                    return {
                        ok: false,
                        reason: "a life-loss-gated entry rider needs a printed count",
                    };
                return {
                    ok: true,
                    lowered: {
                        entersWithCounters: {
                            type,
                            count: { ifOpponentLostLifeThisTurn: count },
                        },
                    },
                };
            }
            if (clause.ifCast !== undefined) {
                if (typeof count !== "number")
                    return {
                        ok: false,
                        reason: "a cast-gated entry rider needs a printed count",
                    };
                return {
                    ok: true,
                    lowered: {
                        entersWithCounters: {
                            type,
                            count: { ifCast: clause.ifCast, count },
                        },
                    },
                };
            }
            return {
                ok: true,
                lowered: { entersWithCounters: clause.counters },
            };
        }
        case "enters-tapped":
            return {
                ok: true,
                lowered: {
                    entersTapped: true,
                    ...(clause.counters !== undefined
                        ? { entersWithCounters: clause.counters }
                        : {}),
                },
            };
        case "enters-tapped-unless-pay-life":
            return {
                ok: true,
                lowered: { entersTappedUnlessPay: { life: clause.life } },
            };
        case "enters-tapped-unless-behold":
            // CR 701.4a — one object with the quality.
            return {
                ok: true,
                lowered: {
                    entersTappedUnlessPay: {
                        behold: { filter: clause.filter, count: 1 },
                    },
                },
            };
        case "enters-tapped-unless-controls":
            return {
                ok: true,
                lowered: { entersTappedUnlessControls: clause.condition },
            };
        case "enters-tapped-if-not-your-turn":
            return { ok: true, lowered: { entersTappedUnlessYourTurn: true } };
        case "enters-prepared":
            return { ok: true, lowered: { entersPrepared: true } };
        case "cant-be-countered":
            return { ok: true, lowered: { cantBeCountered: true } };
        case "begin-on-battlefield":
            return {
                ok: true,
                lowered: { openingHandAction: "begin-on-battlefield" },
            };
        case "can-be-your-commander":
        case "any-number-of-copies":
            return {
                ok: true,
                lowered: { deckConstructionAbility: clause.kind },
            };
        case "ability-loss-pt-set":
            // CR 613.1f + 613.4b — one clause, two layers, one scope.
            return {
                ok: true,
                lowered: {
                    effects: [
                        { kind: "ability-loss", filter: clause.filter },
                        {
                            kind: "pt-set",
                            filter: clause.filter,
                            power: clause.power,
                            toughness: clause.toughness,
                        },
                    ],
                },
            };
        case "chosen-type-pt-buff":
            return {
                ok: true,
                lowered: {
                    readsChosenType: true,
                    effects: [
                        {
                            kind: "pt-buff",
                            appliesTo: "chosen-subtype",
                            ...(clause.youControl === true
                                ? { youControl: true as const }
                                : {}),
                            power: clause.power,
                            toughness: clause.toughness,
                        },
                    ],
                },
            };
        case "animate-mana-value-pt":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "type-add",
                            filter: clause.filter,
                            types: clause.addTypes,
                        },
                        {
                            kind: "pt-set",
                            filter: clause.filter,
                            count: { kind: "mana-value" },
                        },
                    ],
                },
            };
        case "basic-land-types-add":
            // CR 305.7 / 613.1d — additive layer-4 land types, all five basics.
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "subtype-add",
                            filter: clause.filter,
                            subtypes: [...BASIC_LAND_SUBTYPES],
                        },
                    ],
                },
            };
        case "self-pt-cda-count": {
            const { kind: _kind, ...size } = clause;
            return {
                ok: true,
                lowered: {
                    effects: [{ kind: "pt-cda", appliesTo: "self", ...size }],
                },
            };
        }
        case "self-pt-cda-exiled-totals":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "pt-cda",
                            appliesTo: "self",
                            count: { kind: "exiled-with-source-totals" },
                        },
                    ],
                },
            };
        case "as-enters-choose-creature-type":
            return { ok: true, lowered: { asEntersCreatureType: true } };
        case "as-enters-choose-card-name":
            return { ok: true, lowered: { asEntersCardName: clause.names } };
        case "as-enters-choose-opponent":
            return { ok: true, lowered: { asEntersOpponent: true } };
        case "as-enters-choose-color":
            return { ok: true, lowered: { asEntersColor: true } };
        // CR 614.12a — the two choices of one entry, each its own record.
        case "as-enters-choose-color-and-opponent":
            return {
                ok: true,
                lowered: { asEntersColor: true, asEntersOpponent: true },
            };
        case "enters-tapped-choose-color":
            return {
                ok: true,
                lowered: { entersTapped: true, asEntersColor: true },
            };
        case "chosen-name-spells-cant-be-cast":
            return {
                ok: true,
                lowered: {
                    readsChosenName: true,
                    effects: [
                        {
                            kind: "cast-restriction",
                            id: nextId("name-lock"),
                            oracleText:
                                "Spells with the chosen name can't be cast.",
                        },
                    ],
                },
            };
        // CR 602.5 / 113.7 — a name-keyed activation gate over sources in
        // every zone; CR 605.1a — the printed tail exempts mana abilities.
        case "chosen-name-activation-lock":
            return {
                ok: true,
                lowered: {
                    readsChosenName: true,
                    effects: [
                        {
                            kind: "activation-restriction",
                            id: nextId("name-activation-lock"),
                            sourcesNamed: "chosen-name",
                            ...(clause.exemptManaAbilities
                                ? { exemptManaAbilities: true as const }
                                : {}),
                            oracleText,
                        },
                    ],
                },
            };
        // CR 601.3 / 102.1 — the read-time cast gate, scoped to the source
        // controller's opponents while that controller is the active player.
        case "opponents-cant-cast-during-your-turn":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "cast-restriction",
                            id: nextId("opponent-cast-lock"),
                            oracleText:
                                "Your opponents can't cast spells during your turn.",
                            opponentsDuringControllersTurn: true,
                        },
                    ],
                },
            };
        // CR 601.3 — the read-time cast gate on every player whose spell
        // count this turn already reached the cap.
        case "each-player-one-spell-per-turn":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "cast-restriction",
                            id: nextId("spell-cap"),
                            oracleText,
                            maxSpellsEachTurn: 1,
                            ...(clause.excludeType !== undefined
                                ? {
                                      spells: {
                                          excludeTypes: clause.excludeType,
                                      },
                                  }
                                : {}),
                        },
                    ],
                },
            };
        // CR 601.3 + CR 109.5 — the same gate, on the source's controller
        // alone.
        case "you-one-spell-per-turn":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "cast-restriction",
                            id: nextId("spell-cap"),
                            oracleText:
                                "You can't cast more than one spell each turn.",
                            maxSpellsEachTurn: 1,
                            controllerOnly: true,
                        },
                    ],
                },
            };
        // CR 601.3 + CR 105.2 — the read-time cast gate on every player,
        // against the colours of the last spell cast this turn.
        case "last-spell-colour-cast-lock":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "cast-restriction",
                            id: nextId("last-spell-colour-lock"),
                            oracleText,
                            sharesColorWithLastSpellCast: true,
                        },
                    ],
                },
            };
        // CR 121.2b — the cap the draw seam reads (`gre/drawCaps.ts`).
        case "per-turn-draw-cap":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "draw-count-cap",
                            id: nextId("draw-cap"),
                            oracleText,
                            players: clause.players,
                            max: clause.max,
                        },
                    ],
                },
            };
        // CR 601.3 + CR 202.3 — the cast gate, on a class of spells above a
        // mana value.
        case "mana-value-cast-lock":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "cast-restriction",
                            id: nextId("mana-value-lock"),
                            oracleText,
                            manaValueLock: {
                                casters: clause.casters,
                                excludeType: clause.excludeType,
                                bound: clause.bound,
                            },
                        },
                    ],
                },
            };
        // CR 601.3 + CR 307.1 — the read-time timing gate on every opponent
        // of the source's controller.
        case "opponents-sorcery-timing-lock":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "cast-timing-lock",
                            id: nextId("opponent-timing-lock"),
                            oracleText:
                                "Each opponent can cast spells only any time they could cast a sorcery.",
                        },
                    ],
                },
            };
        case "kicked-enters-with":
            return lowerKickedRider(clause, kickers, nextId);
        // CR 509.1b — the engine collects a block restriction from the
        // creature's own definition (`collectBlockRestrictions`), so no scope.
        case "self-block-restriction":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "block-restriction",
                            id: nextId(
                                clause.onlyAgainst === undefined
                                    ? "cant-block"
                                    : `blocks-only-${clause.onlyAgainst.keyword}`
                            ),
                            oracleText: clause.sentence,
                            ...(clause.unlessControlMoreCreatures === true
                                ? { unlessControlMoreCreatures: true as const }
                                : {}),
                            ...(clause.onlyAgainst !== undefined
                                ? { onlyAgainst: clause.onlyAgainst }
                                : {}),
                        },
                    ],
                },
            };
        // CR 508.1c — the engine collects an attack restriction from the
        // creature's own definition (`collectAttackRestrictions`).
        case "self-attack-restriction":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "attack-restriction",
                            id: nextId("cant-attack"),
                            oracleText: clause.sentence,
                            unless: clause.unless,
                        },
                    ],
                },
            };
        // CR 509.1b — the same collection, from the attacker's side: the
        // restriction names who may NOT block the source.
        case "self-evasion-restriction":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "block-restriction",
                            id: nextId("cant-be-blocked-by"),
                            oracleText: clause.sentence,
                            ...("neverAgainst" in clause
                                ? { neverAgainst: clause.neverAgainst }
                                : { onlyBlockedBy: clause.onlyBlockedBy }),
                        },
                    ],
                },
            };
        // CR 508.1d — the engine reads an attack requirement off the
        // creature's own definition (`hasAttackRequirement`).
        case "self-attack-requirement":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "attack-requirement",
                            id: nextId("attacks-if-able"),
                            oracleText: clause.sentence,
                        },
                    ],
                },
            };
        case "does-not-untap":
            return {
                ok: true,
                lowered: { staticAbility: DOES_NOT_UNTAP_MARKER },
            };
        case "minimum-blockers":
            return {
                ok: true,
                lowered: { staticAbility: minimumBlockersMarker(clause.count) },
            };
        // CR 509.1b — no creature may block it: the `unblockable` keyword the
        // combat registry's evasion rule reads off the permanent.
        case "self-unblockable":
            return {
                ok: true,
                lowered: { staticAbility: UNBLOCKABLE_KEYWORD },
            };
        // CR 601.2c — the engine's own `StaticTargetChoiceRequirement`, whole
        // (see `CompiledStaticEffect`). The id is a private handle, so it is
        // card-scoped like a combat restriction's. The engine dedups by
        // CLAUSE — `JSON.stringify({ binds, filter })`
        // (`activeTargetChoiceRequirements`) — so the filter is spelled
        // exactly as the catalogue spells it (`subtypes: "<Type>"`, not a
        // one-element array): a compiled Flagbearer beside a hand-written one
        // must be ONE requirement, not two.
        case "target-choice-requirement":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "target-choice-requirement",
                            id: nextId(
                                `${clause.subtype.toLowerCase()}-requirement`
                            ),
                            oracleText,
                            binds: clause.binds,
                            filter: { subtypes: clause.subtype },
                        },
                    ],
                },
            };
        // CR 502.3 — the engine's `untap-restriction`, as a descriptor. The id
        // is a private handle, card-scoped like a combat restriction's.
        case "untap-lock":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "untap-restriction",
                            id: nextId("untap-lock"),
                            oracleText,
                            filter: catalogueSpelling(clause.filter),
                            maxUntap: clause.maxUntap,
                            ...(clause.whileSourceUntapped === true
                                ? { whileSourceUntapped: true }
                                : {}),
                            ...(clause.nonManaActivatedAbility === true
                                ? { nonManaActivatedAbility: true }
                                : {}),
                        },
                    ],
                },
            };
        // CR 614.10 — the untap step is skipped (`skipsStep`); the filter
        // over every permanent type still holds every permanent tapped.
        case "skip-untap-steps":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "untap-restriction",
                            id: nextId("untap-lock"),
                            oracleText,
                            filter: { types: [...PERMANENT_TYPES] },
                            maxUntap: 0,
                            skipsStep: true,
                        },
                    ],
                },
            };
        // CR 614.1d — the engine's `enters-tapped-restriction`.
        case "enters-tapped-lock":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "enters-tapped-restriction",
                            id: nextId("enters-tapped-lock"),
                            oracleText,
                            filter: catalogueSpelling(clause.filter),
                        },
                    ],
                },
            };
        // CR 614.1d / 616.1 — the engine's `enters-untapped-replacement`.
        case "enters-untapped-replacement":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "enters-untapped-replacement",
                            id: nextId("enters-untapped"),
                            oracleText,
                            filter: catalogueSpelling(clause.filter),
                        },
                    ],
                },
            };
        // CR 614.1c — the engine's `additional-entry-counters`.
        case "additional-entry-counters":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "additional-entry-counters",
                            id: nextId("additional-entry-counters"),
                            oracleText,
                            filter: catalogueSpelling(clause.filter),
                            counterType: clause.counterType,
                            count:
                                clause.perOpponentWhoLostLife === true
                                    ? {
                                          perOpponentWhoLostLifeThisTurn:
                                              clause.count,
                                      }
                                    : clause.count,
                        },
                    ],
                },
            };
        // CR 105.3 / 109.2a / 109.2b — a colour set over every object, in
        // every zone.
        case "every-object-color-set":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "color-set",
                            appliesTo: "every-object",
                            colors: clause.colors,
                        },
                    ],
                },
            };
        // CR 609.4b — the engine's `mana-substitution`, verbatim.
        case "mana-substitution":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "mana-substitution",
                            breadth: clause.breadth,
                            ...(clause.grantee !== undefined
                                ? { grantee: clause.grantee }
                                : {}),
                        },
                    ],
                },
            };
        // CR 704.5j — the engine's `legend-rule-exemption`.
        case "legend-rule-exemption":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "legend-rule-exemption",
                            id: nextId("legend-rule-exemption"),
                            oracleText,
                            filter: catalogueSpelling(clause.filter),
                        },
                    ],
                },
            };
        case "skip-draw-step":
            return { ok: true, lowered: { drawStepReplacement: true } };
        case "optional-draw-skip":
            return {
                ok: true,
                lowered: {
                    drawStepReplacement: true,
                    optionalDrawSkip: {
                        skips: clause.skips,
                        effects: clause.effects,
                    },
                },
            };
        // CR 401.5 / 604.2 — a flat scope `computeLibraryTopRevealedPlayers`
        // reads live off the battlefield; never stored state.
        case "reveal-library-top":
            return { ok: true, lowered: { revealsLibraryTop: "controller" } };
        // CR 701.18c + CR 402.3 — a flat scope `computeHandRevealedPlayers`
        // reads live off the battlefield; never stored state.
        case "reveal-hands":
            return { ok: true, lowered: { revealsHand: clause.scope } };
        // CR 401.5 — the private twin of the reveal, read the same way.
        case "look-at-library-top":
            return { ok: true, lowered: { looksAtLibraryTop: "controller" } };
        // CR 305.1-analog — a row on the one graveyard play permission
        // record (ADR 0093), read live off the battlefield.
        case "graveyard-land-play":
            return { ok: true, lowered: { graveyardLandPlay: true } };
        case "graveyard-cast":
            return { ok: true, lowered: { graveyardCast: clause.permission } };
        // CR 601.3 / 113.6b — the card's own graveyard cast permission, a flat
        // definition field read by the intrinsic graveyard-cast mechanism.
        case "cast-self-from-graveyard":
            return { ok: true, lowered: { castableFromOwnGraveyard: true } };
        case "extra-land-drop":
            return { ok: true, lowered: { extraLandDrops: clause.count } };
        case "as-enters-discard":
            return {
                ok: true,
                lowered: {
                    asEntersCost: {
                        kind: "discard",
                        filter: clause.filter,
                        ifDeclined: "graveyard",
                    },
                },
            };
        case "as-enters-sacrifice":
            return {
                ok: true,
                lowered: {
                    asEntersCost: {
                        kind: "sacrifice",
                        filter: clause.filter,
                        ifDeclined: "graveyard",
                    },
                },
            };
        case "as-enters-exile-from-graveyard":
            return {
                ok: true,
                lowered: {
                    asEntersCost: {
                        kind: "exileFromGraveyard",
                        filter: clause.filter,
                    },
                },
            };
        // CR 707.2 / 707.9a / 707.9b — the copy drawn from every graveyard, its except
        // clause stamped as copiable values (the shape Echoing Deeps declares).
        case "as-enters-graveyard-copy":
            return {
                ok: true,
                lowered: {
                    asEntersCost: {
                        kind: "copy",
                        fromGraveyard: { type: "Creature" },
                        opts: {
                            additionalSubtypes: [...clause.additionalSubtypes],
                            additionalStaticAbilities: [
                                clause.additionalKeyword,
                            ],
                        },
                    },
                },
            };
        // CR 400.7d — the cap reads the mana spent to cast this permanent;
        // `lower.ts` asks the cast payment to record it (`noteManaSpent`).
        case "as-enters-mana-capped-copy":
            return {
                ok: true,
                lowered: {
                    asEntersCost: {
                        kind: "copy",
                        filter: { types: "Creature" },
                        manaValueAtMost: "manaSpentToCast",
                        opts: {
                            additionalSubtypes: [clause.additionalSubtype],
                            additionalStaticAbilities: [
                                clause.additionalKeyword,
                            ],
                        },
                    },
                },
            };
        // CR 702.18a — the player-scoped guard is already the engine's own
        // JSON-pure effect (`StaticPlayerGuard` carries no predicate).
        case "player-keyword":
            return {
                ok: true,
                lowered: {
                    ...(clause.groups.length > 0
                        ? grantCensus([clause.keyword], true)
                        : {}),
                    effects: [
                        clause.keyword.ability === "shroud"
                            ? {
                                  kind: "player-guard",
                                  id: nextId("player-shroud"),
                                  cantBeTargeted: true,
                              }
                            : {
                                  kind: "player-guard",
                                  id: nextId("player-hexproof"),
                                  hexproof: true,
                              },
                        ...clause.groups.map((filter) => ({
                            kind: "keyword-grant" as const,
                            filter,
                            keyword: clause.keyword.ability,
                        })),
                    ],
                },
            };
        // CR 101.2 — the same player-scoped guard, by the actions it bars.
        case "opponents-cant-cause":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "player-guard",
                            id: nextId("opponents-cant-cause"),
                            opponentsCantCause: clause.actions,
                        },
                    ],
                },
            };
        // CR 119.7 / 611.3a — the each-player life-gain lock is already the
        // engine's own JSON-pure effect (`StaticPlayerRestriction` carries no
        // predicate).
        case "players-cant-gain-life":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "player-restriction",
                            id: nextId("players-cant-gain-life"),
                            restriction: "cantGainLife",
                            appliesTo: "each-player",
                        },
                    ],
                },
            };
        // CR 615.12 / 611.3a — the game-wide prevention lock is already the
        // engine's own JSON-pure effect (`StaticDamageUnpreventable` carries
        // no predicate).
        case "damage-cant-be-prevented":
            return {
                ok: true,
                lowered: {
                    effects: [
                        {
                            kind: "damage-unpreventable",
                            id: nextId("damage-cant-be-prevented"),
                        },
                    ],
                },
            };
        // CR 402.2 — the hand-size override is already the engine's own
        // JSON-pure effect (`StaticHandSizeOverride` carries no predicate).
        // The controller's form leaves `appliesTo` at its default, the shape
        // every hand-written "You have no maximum hand size" declares.
        case "no-maximum-hand-size":
            return {
                ok: true,
                lowered: {
                    effects: [
                        clause.holders === "controller"
                            ? { kind: "hand-size-override", value: "unlimited" }
                            : {
                                  kind: "hand-size-override",
                                  value: "unlimited",
                                  appliesTo: "each-player",
                              },
                    ],
                },
            };
        case "play-from-library-top":
            return {
                ok: true,
                lowered: {
                    playsFromLibraryTop: {
                        lands: clause.spellsOnly !== true,
                        ...(clause.spellFilter !== undefined
                            ? { spellFilter: clause.spellFilter }
                            : {}),
                    },
                },
            };
        case "shuffle-from-anywhere":
            return { ok: true, lowered: { shuffleFromAnywhere: true } };
        case "flash-cast-cleanup-sacrifice":
            return {
                ok: true,
                lowered: {
                    castAsThoughFlash: true,
                    triggeredAbilities: [flashCastCleanupSacrifice(nextId)],
                },
            };
        case "flash-surcharge":
            return {
                ok: true,
                lowered: { flashSurcharge: { X: clause.generic } },
            };
        case "domain-self-cost-reduction":
            return {
                ok: true,
                lowered: {
                    selfCostReduction: {
                        costReduction: {
                            perCount: { X: clause.generic },
                            countMode: "domain",
                        },
                    },
                },
            };
        case "controls-self-cost-reduction":
            return {
                ok: true,
                lowered: {
                    selfCostReduction: {
                        costReduction: { X: clause.generic },
                        ifControls: clause.ifControls,
                    },
                },
            };
        case "targets-self-cost-reduction":
            return {
                ok: true,
                lowered: {
                    selfCostReduction: {
                        costReduction: clause.reduction,
                        ifTargets: clause.ifTargets,
                    },
                },
            };
        case "sacrifice-cost-reduction":
            return {
                ok: true,
                lowered: {
                    sacrificeCostReduction: {
                        filter: clause.filter,
                        perPermanent: clause.perPermanent,
                    },
                },
            };
        case "hand-exile-cost-reduction":
            return {
                ok: true,
                lowered: {
                    handExileCostReduction: {
                        color: clause.color,
                        perCard: clause.perCard,
                    },
                },
            };
        case "owned-cards-self-cost-reduction":
            return {
                ok: true,
                lowered: {
                    selfCostReduction: {
                        costReduction: {
                            perCount: { X: clause.generic },
                            countMode: "owned-cards",
                            cardTypes: [...clause.cardTypes],
                            ...(clause.orHasAdventure === true
                                ? { orHasAdventure: true as const }
                                : {}),
                            zones: [...clause.zones],
                        },
                    },
                },
            };
        case "turn-tally-self-cost-reduction":
            return {
                ok: true,
                lowered: {
                    selfCostReduction: {
                        costReduction: {
                            perCount: { X: clause.generic },
                            countMode: clause.countMode,
                        },
                    },
                },
            };
        case "aggregate-self-cost-reduction":
            return {
                ok: true,
                lowered: {
                    selfCostReduction: {
                        costReduction: {
                            perCount: { X: 1 },
                            countFilter: clause.filter,
                            measure: {
                                aggregate: clause.aggregate,
                                characteristic: clause.characteristic,
                            },
                        },
                    },
                },
            };
        case "damage-prevention-counter-removal":
            return {
                ok: true,
                lowered: { damagePreventionCounterRemoval: true },
            };
        case "damage-life-floor":
            return {
                ok: true,
                lowered: {
                    damageLifeFloor: {
                        floor: clause.floor,
                        whileControlling: "Creature",
                    },
                },
            };
        case "damage-prevention":
            return {
                ok: true,
                lowered: {
                    replacements: [
                        {
                            kind: "damage-prevention",
                            id: nextId("damage-prevention"),
                            oracleText,
                            ...(clause.damage !== undefined
                                ? { damage: clause.damage }
                                : {}),
                            ...(clause.to !== undefined
                                ? { to: clause.to }
                                : {}),
                            ...(clause.by !== undefined
                                ? { by: clause.by }
                                : {}),
                        },
                    ],
                    ...(clause.host !== undefined ? { host: clause.host } : {}),
                },
            };
        case "draw-count-replacement":
            return {
                ok: true,
                lowered: {
                    replacements: [
                        {
                            kind: "draw-count",
                            id: nextId("draw-replacement"),
                            oracleText,
                            count: clause.count,
                        },
                    ],
                },
            };
        case "damage-bonus-replacement":
            return {
                ok: true,
                lowered: {
                    replacements: [
                        {
                            kind: "damage-bonus",
                            id: nextId("damage-bonus"),
                            oracleText,
                            amount: clause.amount,
                            ...(clause.sourceSubtypes !== undefined
                                ? {
                                      source: {
                                          subtypes: clause.sourceSubtypes,
                                      },
                                  }
                                : {}),
                            ...(clause.recipient !== undefined
                                ? { recipient: clause.recipient }
                                : {}),
                        },
                    ],
                },
            };
        // CR 701.10g — "double": twice that much damage.
        case "damage-double-replacement":
            return {
                ok: true,
                lowered: {
                    replacements: [
                        {
                            kind: "damage-multiply",
                            id: nextId("damage-double"),
                            oracleText,
                            factor: 2,
                            source: clause.source,
                            recipient: clause.recipient,
                        },
                    ],
                },
            };
        case "token-count-replacement":
            return {
                ok: true,
                lowered: {
                    replacements: [
                        {
                            kind: "token-count",
                            id: nextId("token-count"),
                            oracleText,
                            controller: clause.controller,
                            // "twice that many" — CR 614.1a.
                            outcome: { kind: "multiply-count", factor: 2 },
                        },
                    ],
                },
            };
        case "counter-count-you-put-replacement":
            return {
                ok: true,
                lowered: {
                    replacements: [
                        {
                            kind: "counter-count-you-put",
                            id: nextId("counter-count"),
                            oracleText,
                            // "twice that many" — CR 614.1a.
                            outcome: { kind: "multiply-count", factor: 2 },
                        },
                    ],
                },
            };
        case "counter-count-replacement":
            return {
                ok: true,
                lowered: {
                    replacements: [
                        {
                            kind: "counter-count",
                            id: nextId("counter-count"),
                            oracleText,
                            counterType: "+1/+1",
                            controller: "you",
                            // "that many plus one" — CR 614.1a.
                            outcome: {
                                kind: "modify-count",
                                delta: clause.delta,
                            },
                        },
                    ],
                },
            };
        case "graveyard-exile-replacement":
            return {
                ok: true,
                lowered: {
                    replacements: [
                        {
                            kind: "graveyard-exile",
                            id: nextId("graveyard-exile"),
                            oracleText,
                            scope: clause.scope,
                        },
                    ],
                },
            };
        case "zero-life-loss-exemption":
            return {
                ok: true,
                lowered: {
                    replacements: [
                        {
                            kind: "loss-exemption",
                            id: nextId("loss-exemption"),
                            oracleText,
                            reason: "life-zero",
                        },
                    ],
                },
            };
        case "enchanted-host":
        case "equipped-host":
        case "set-characteristics":
            return lowerHostClause(clause, nextId);
        case "max-speed":
            return lowerMaxSpeed(clause, oracleText, nextId, kickers);
        case "as-long-as":
            return lowerAsLongAs(clause, oracleText, nextId, kickers);
        default: {
            const never: never = clause;
            return {
                ok: false,
                reason: `no lowering for static clause ${JSON.stringify(never)}`,
            };
        }
    }
}

/**
 * CR 603.7a + CR 400.7d — the price of the flash permission: when the
 * permanent this spell became enters, if the spell was cast when a sorcery
 * couldn't have been (the `castOffSorceryTiming` snapshot it carries), a
 * delayed trigger sacrifices it at the beginning of the next cleanup step
 * (CR 514.3a). Armed from an entered trigger because a permanent spell runs no
 * script of its own as it resolves — the hand-written Necromancy's shape
 * (`vis/black.cards.ts`). `$source` is captured now and re-bound when the
 * delayed trigger fires; gone by then, the body skips (CR 608.2b). To
 * sacrifice it is its controller's act (CR 701.21a): "the controller of the
 * permanent it becomes" is the Op's default, so no player is named.
 */
function flashCastCleanupSacrifice(
    nextId: (suffix: string) => string
): TriggerDescriptor {
    return {
        id: nextId("cleanup-sacrifice"),
        oracleText:
            "If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step.",
        head: { kind: "entered", scope: "self" },
        condition: { kind: "cast-off-sorcery-timing" },
        effects: [
            {
                op: "delayedTrigger",
                timing: "next-cleanup-step",
                oracleText:
                    "At the beginning of the next cleanup step, the controller of this permanent sacrifices it.",
                capture: { $becomes: { ref: "$source" } },
                effects: [{ op: "sacrifice", target: { ref: "$becomes" } }],
            },
        ],
    };
}

/**
 * CR 614.1c / 702.33e — a kicked entry rider: its counters, and whatever the
 * "and with …" tail grants the permanent itself.
 *
 * The counters are one entry per printed counter, because `entersWith` SUMS
 * same-type entries (the catalogue's own encoding — Duskwalker, Llanowar
 * Elite): `"kicker"` reads the times-kicked tally, `{ additionalCostPaid }`
 * the one named kicker's payment record (CR 702.33f — the Apocalypse Volvers).
 * The grants are self-scoped descriptors gated on the SAME kicker
 * (`self-if-kicked`, `cards/compiledStatics.ts`), so a Volver kicked with only
 * its {R} kicker gets first strike and not the {1}{B} kicker's ability.
 */
function lowerKickedRider(
    clause: Extract<StaticClauseIR, { kind: "kicked-enters-with" }>,
    kickers: readonly KickerCost[],
    nextId: (suffix: string) => string
): LowerStaticResult {
    const { type, count: printed } = clause.counters;
    // CR 608.2h — "X is the discarded card's mana value": the card the
    // kicker's discard leg gave up, snapshotted as the cast commits and read
    // by `count: "additionalCostMv"`. That snapshot has ONE referent only
    // when the card's one kicker discards exactly one card and gives up no
    // permanent (a sacrificed one would take the snapshot instead); a card
    // never kicked gave up nothing, and enters with no counters.
    if (printed === "discarded-card-mv") {
        const kicker = kickers.length === 1 ? kickers[0]! : undefined;
        const hand = kicker?.hand;
        if (
            kicker === undefined ||
            kicker.multi === true ||
            kicker.permanent !== undefined ||
            hand?.action !== "discard" ||
            hand.requirements.length !== 1 ||
            hand.requirements[0]!.count !== 1
        )
            return {
                ok: false,
                reason: '"the discarded card" names no single card the one kicker discards (CR 608.2h)',
            };
    }
    // CR 122.1 — "a +1/+1 counter" is one; zero is not a printed count and
    // would lower to a rider that places nothing.
    else if (printed < 1)
        return {
            ok: false,
            reason: "an entry rider that places no counters",
        };
    let kickerId: string | undefined;
    if (clause.kickedWith !== undefined) {
        const named = kickedValue(
            { kind: "named", mana: clause.kickedWith },
            kickers
        );
        if (!named.ok) return named;
        const value = named.value;
        if (
            typeof value !== "object" ||
            value === null ||
            !("additionalCostPaid" in value) ||
            typeof value.additionalCostPaid !== "string"
        )
            return {
                ok: false,
                reason: '"with its [A] kicker" resolved to no single kicker (CR 702.33f)',
            };
        kickerId = value.additionalCostPaid;
        // CR 702.33c — a multikicker is paid any number of times, so its
        // payment count is not the 0-or-1 this rider's counters multiply.
        if (kickers.find((k) => k.id === kickerId)?.multi === true)
            return {
                ok: false,
                reason: '"with its [A] kicker" naming a multikicker (CR 702.33c)',
            };
    }
    const count: "kicker" | { additionalCostPaid: string } =
        kickerId === undefined ? "kicker" : { additionalCostPaid: kickerId };
    const effects: CompiledStaticEffect[] = [];
    const keywords: { ability: string; status: string }[] = [];
    const quotedAbilities: {
        id: string;
        text: string;
        ability: QuotedAbilityIR;
    }[] = [];
    const gate = {
        appliesTo: "self-if-kicked" as const,
        ...(kickerId !== undefined ? { kickerId } : {}),
    };
    for (const grant of clause.grants ?? []) {
        switch (grant.kind) {
            case "keyword-grant":
                keywords.push(grant.keyword);
                effects.push({
                    kind: "keyword-grant",
                    keyword: grant.keyword.ability,
                    ...gate,
                });
                break;
            case "activated-grant": {
                const id = nextId("kicked");
                quotedAbilities.push({
                    id,
                    text: grant.text,
                    ability: grant.ability,
                });
                effects.push({
                    kind: "activated-grant",
                    abilityId: id,
                    ...gate,
                });
                break;
            }
            case "triggered-grant": {
                const id = nextId("kicked");
                quotedAbilities.push({
                    id,
                    text: grant.text,
                    ability: grant.ability,
                });
                effects.push({
                    kind: "triggered-grant",
                    abilityId: id,
                    ...gate,
                });
                break;
            }
            default: {
                const never: never = grant;
                return {
                    ok: false,
                    reason: `no lowering for kicked grant ${JSON.stringify(never)}`,
                };
            }
        }
    }
    return {
        ok: true,
        lowered: {
            kickerCounters: {
                counters:
                    printed === "discarded-card-mv"
                        ? [{ type, count: "additionalCostMv" as const }]
                        : Array.from({ length: printed }, () => ({
                              type,
                              count,
                          })),
                per: clause.per,
                ...(kickerId !== undefined ? { kickerId } : {}),
            },
            ...(effects.length > 0 ? { effects } : {}),
            ...(keywords.length > 0 ? grantCensus(keywords) : {}),
            ...(quotedAbilities.length > 0 ? { quotedAbilities } : {}),
        },
    };
}

/**
 * CR 702.1 — the census every GRANTED keyword pays. A granted keyword the
 * engine does not implement ships a card whose whole behaviour is inert,
 * exactly like a printed one (the Guard A shape, #962) — so it is censused on
 * the same path, not trusted because the grant itself lowered cleanly. And one
 * whose implementation is a definition-level expander is QUARANTINED, never
 * refused: the SENTENCE was read correctly and only the engine's encoding is
 * missing, so recording it as a parse gap would put a fragment we understand
 * into the backlog histogram that ranks the next grammar rule (`compile.ts`).
 */
function grantCensus(
    keywords: readonly { ability: string; status: string }[],
    unconditionalStaticGrant = false
): Pick<LoweredStatic, "grantedKeywords" | "ungrantableKeywords"> {
    const ungrantable = keywords
        .map((k) => k.ability)
        .filter(isDefinitionLevelKeyword)
        .filter(
            (keyword) =>
                !(
                    unconditionalStaticGrant &&
                    staticGrantOfKeywordIsExpanded(keyword)
                )
        );
    return {
        grantedKeywords: keywords.map((k) => ({
            ability: k.ability,
            implemented: k.status === "implemented",
        })),
        ...(ungrantable.length > 0 ? { ungrantableKeywords: ungrantable } : {}),
    };
}

/**
 * CR 702.178a — "Max speed — <static ability>": every effect the clause
 * names, each existing only while its controller has max speed (CR 702.179e).
 * The permanent's own buff and keywords are lowered here; any other clause
 * goes through `lowerStaticClause` and has the gate attached to each effect
 * it yields. A clause that yields anything but `pt-buff` / `keyword-grant` /
 * `cost-modifier` effects or compiled replacements (an entry rider, a self
 * cost reduction), or an effect already carrying a condition, has no slot for
 * the gate, so the line fails whole rather than shipping the ability ungated.
 * A conditional grant, so no keyword is expanded at the definition level.
 */
function lowerMaxSpeed(
    clause: Extract<StaticClauseIR, { kind: "max-speed" }>,
    oracleText: string,
    nextId: (suffix: string) => string,
    kickers: readonly KickerCost[]
): LowerStaticResult {
    const condition = { kind: "you-have-max-speed" as const };
    const effects: CompiledStaticEffect[] = [];
    const replacements: CompiledReplacementEffect[] = [];
    const granted: { ability: string; implemented: boolean }[] = [];
    let castFromGraveyard = false;
    for (const effect of clause.effects) {
        if (effect.kind === "pt-buff") {
            effects.push({
                kind: "pt-buff",
                appliesTo: "self",
                power: effect.power,
                toughness: effect.toughness,
                condition,
            });
            continue;
        }
        granted.push({
            ability: effect.keyword.ability,
            implemented: effect.keyword.status === "implemented",
        });
        effects.push({
            kind: "keyword-grant",
            appliesTo: "self",
            keyword: effect.keyword.ability,
            condition,
        });
    }
    for (const other of clause.others) {
        const result = lowerStaticClause(other, oracleText, nextId, kickers);
        if (!result.ok) return result;
        const {
            effects: inner = [],
            grantedKeywords = [],
            castableFromOwnGraveyard,
            replacements: innerReplacements = [],
            ...rest
        } = result.lowered;
        // CR 702.178b — "Max speed — You may cast this card from your
        // graveyard": the granted permission functions from the graveyard, so
        // the gate does too, read against the owner (`intrinsicGraveyardCastScope`).
        if (castableFromOwnGraveyard === true) castFromGraveyard = true;
        const extra = Object.keys(rest).filter(
            (key) => key !== "ungrantableKeywords"
        );
        if (extra.length > 0)
            return {
                ok: false,
                reason: `max speed cannot gate "${extra.join(", ")}" (CR 702.178a)`,
            };
        for (const effect of inner) {
            const gated = gateOnCondition(effect, condition);
            if (gated === undefined)
                return {
                    ok: false,
                    reason: `max speed cannot gate a "${effect.kind}" effect (CR 702.178a)`,
                };
            effects.push(gated);
        }
        // CR 702.178a — a replacement exists only while the gate holds, read
        // each time the event would be replaced.
        for (const replacement of innerReplacements) {
            if (replacement.condition !== undefined)
                return {
                    ok: false,
                    reason: `max speed cannot gate an already conditional "${replacement.kind}" replacement (CR 702.178a)`,
                };
            replacements.push({ ...replacement, condition });
        }
        granted.push(...grantedKeywords);
    }
    const ungrantable = granted
        .map((k) => k.ability)
        .filter(isDefinitionLevelKeyword);
    return {
        ok: true,
        lowered: {
            effects,
            ...(replacements.length > 0 ? { replacements } : {}),
            ...(granted.length > 0 ? { grantedKeywords: granted } : {}),
            ...(ungrantable.length > 0
                ? { ungrantableKeywords: ungrantable }
                : {}),
            ...(castFromGraveyard
                ? {
                      castableFromOwnGraveyard: true as const,
                      castableFromOwnGraveyardRequiresMaxSpeed: true as const,
                  }
                : {}),
        },
    };
}

/**
 * CR 611.3a — the condition of a static as the compiled one its effects carry.
 * It is read off the LAYER view, so a permanent filter may only name fields
 * that view can answer.
 */
function lowerStaticCondition(
    condition: StaticConditionIR
):
    | { readonly ok: true; readonly condition: CompiledStaticCondition }
    | { readonly ok: false; readonly reason: string } {
    switch (condition.kind) {
        case "graveyard-count":
            return {
                ok: true,
                condition: {
                    kind: "graveyard-count",
                    atLeast: condition.atLeast,
                    ...(condition.types !== undefined && {
                        types: condition.types,
                    }),
                    ...(condition.subtypes !== undefined && {
                        subtypes: condition.subtypes,
                    }),
                },
            };
        case "source-has-counter":
            return {
                ok: true,
                condition: {
                    kind: "source-has-counter",
                    counterType: condition.counterType,
                },
            };
        case "life-changed-this-turn":
            return {
                ok: true,
                condition: {
                    kind: "life-changed-this-turn",
                    player: condition.player,
                    directions: [...condition.directions],
                    combine: condition.combine,
                },
            };
        default: {
            const unreadable = Object.keys(condition.filter).find(
                (field) => !CONDITION_FILTER_FIELDS.has(field)
            );
            if (unreadable !== undefined)
                return {
                    ok: false,
                    reason: `a "${unreadable}" clause cannot be read by a static condition`,
                };
            const { filter, atLeast } = condition;
            return {
                ok: true,
                condition:
                    condition.kind === "controls"
                        ? { kind: "controls", filter, atLeast }
                        : { kind: "opponent-controls", filter, atLeast },
            };
        }
    }
}

/**
 * CR 611.3a — "As long as <condition>, <static ability>": every effect the body
 * names exists only while the condition holds. The permanent's own buff,
 * keywords and "can't be blocked" (CR 509.1b, the `unblockable` keyword) are
 * self-scoped; any other body is lowered by the ordinary clause lowering and
 * then gated. An effect with no condition slot (a cast permission, an
 * "enter untapped" replacement) fails rather than shipping ungated.
 */
function lowerAsLongAs(
    clause: Extract<StaticClauseIR, { kind: "as-long-as" }>,
    oracleText: string,
    nextId: (suffix: string) => string,
    kickers: readonly KickerCost[]
): LowerStaticResult {
    const lowered = lowerStaticCondition(clause.condition);
    if (!lowered.ok) return lowered;
    const { condition } = lowered;
    const effects: CompiledStaticEffect[] = [];
    const granted: { ability: string; implemented: boolean }[] = [];
    for (const effect of clause.effects) {
        if (effect.kind === "pt-buff") {
            effects.push({
                kind: "pt-buff",
                appliesTo: "self",
                power: effect.power,
                toughness: effect.toughness,
                condition,
            });
            continue;
        }
        granted.push({
            ability: effect.keyword.ability,
            implemented: effect.keyword.status === "implemented",
        });
        effects.push({
            kind: "keyword-grant",
            appliesTo: "self",
            keyword: effect.keyword.ability,
            condition,
        });
    }
    for (const other of clause.others) {
        const result = lowerStaticClause(other, oracleText, nextId, kickers);
        if (!result.ok) return result;
        const {
            effects: inner = [],
            grantedKeywords = [],
            ...rest
        } = result.lowered;
        const extra = Object.keys(rest).filter(
            (key) => key !== "ungrantableKeywords"
        );
        if (extra.length > 0)
            return {
                ok: false,
                reason: `"as long as" cannot gate "${extra.join(", ")}" (CR 611.3a)`,
            };
        for (const effect of inner) {
            const gated = gateOnCondition(effect, condition);
            if (gated === undefined)
                return {
                    ok: false,
                    reason: `"as long as" cannot gate a "${effect.kind}" effect (CR 611.3a)`,
                };
            effects.push(gated);
        }
        granted.push(...grantedKeywords);
    }
    // ADR 0054 — an expander puts a keyword's trigger beside an UNCONDITIONAL
    // grant only (`staticKeywordGrant.ts`): behind a condition the recipient
    // would get the word and no ability, so the card is quarantined.
    const ungrantable = granted
        .map((k) => k.ability)
        .filter(isDefinitionLevelKeyword);
    return {
        ok: true,
        lowered: {
            effects,
            ...(granted.length > 0 ? { grantedKeywords: granted } : {}),
            ...(ungrantable.length > 0
                ? { ungrantableKeywords: ungrantable }
                : {}),
        },
    };
}

/** The effect with `condition` as its gate, or `undefined` when its kind has
 *  no condition slot or already carries a condition of its own (the slot
 *  holds one condition; two are never composed into it). */
function gateOnCondition(
    effect: CompiledStaticEffect,
    condition: CompiledStaticCondition
): CompiledStaticEffect | undefined {
    switch (effect.kind) {
        case "pt-buff":
        case "keyword-grant":
        case "cost-modifier":
        case "additional-entry-counters":
            return effect.condition === undefined
                ? { ...effect, condition }
                : undefined;
        // CR 305.7 — a land type set and its ability strip, gated together.
        // The strip's predicate sees only the source, so only a condition
        // read off the source alone can gate it.
        case "subtype-set":
            return effect.condition === undefined && "filter" in effect
                ? { ...effect, condition }
                : undefined;
        case "ability-loss":
            return effect.condition === undefined &&
                "filter" in effect &&
                condition.kind === "source-has-counter"
                ? { ...effect, condition }
                : undefined;
        default:
            return undefined;
    }
}

/** CR 205.2a — the card types a permanent can have, plus kindred. */
const PERMANENT_CARD_TYPES: readonly CardType[] = [
    ...PERMANENT_TYPES,
    "Kindred",
];

/**
 * CR 303.4b / CR 301.5a — every effect a host clause names, scoped to the
 * Aura's or the Equipment's host, or to the set a characteristic sentence
 * describes.
 *
 * Emitted in the order the sentence prints them, one descriptor each — the
 * shape the hand-written catalogue writes ("gets +0/+2 and has reach" is a
 * `pt-buff` then a `keyword-grant`, Web). Only an Aura's clause carries the
 * `host` noun `lower.ts` checks against an enchant line; an Equipment has
 * none, and its frame has already read the card's Equipment subtype.
 */
function lowerHostClause(
    clause: Extract<
        StaticClauseIR,
        | { kind: "enchanted-host" }
        | { kind: "equipped-host" }
        | { kind: "set-characteristics" }
    >,
    nextId: (suffix: string) => string
): LowerStaticResult {
    const scope =
        clause.kind === "set-characteristics"
            ? { filter: clause.filter }
            : { appliesTo: "host" as const };
    // CR 611.3a — a host-colour gate ("As long as enchanted permanent is red
    // or green, …") rides the one effect kind that carries it.
    const hostColors =
        clause.kind === "enchanted-host" ? clause.hostColors : undefined;
    if (
        hostColors !== undefined &&
        clause.effects.some((effect) => effect.kind !== "triggered-grant")
    )
        return {
            ok: false,
            reason: "a host-colour gate on an effect other than a triggered grant",
        };
    const effects: CompiledStaticEffect[] = [];
    const keywords: { ability: string; status: string }[] = [];
    const quotedAbilities: {
        id: string;
        text: string;
        ability: QuotedAbilityIR;
    }[] = [];
    for (const effect of clause.effects) {
        switch (effect.kind) {
            case "pt-buff":
                effects.push({
                    kind: "pt-buff",
                    ...scope,
                    power: effect.power,
                    toughness: effect.toughness,
                    // CR 613.4c — "for each <set>", re-read at every stat read.
                    ...(effect.count !== undefined
                        ? { count: effect.count }
                        : {}),
                });
                break;
            case "keyword-grant":
                keywords.push(effect.keyword);
                effects.push({
                    kind: "keyword-grant",
                    ...scope,
                    keyword: effect.keyword.ability,
                });
                break;
            // CR 702.16i — one protection per colour, each behind the
            // condition that puts its colour in the set (CR 611.3a).
            case "controlled-color-protection":
                for (const grant of effect.grants) {
                    const gate = lowerStaticCondition(grant.condition);
                    if (!gate.ok) return gate;
                    keywords.push(grant.keyword);
                    effects.push({
                        kind: "keyword-grant",
                        ...scope,
                        keyword: grant.keyword.ability,
                        condition: gate.condition,
                    });
                }
                break;
            case "activated-grant": {
                const id = nextId("granted");
                quotedAbilities.push({
                    id,
                    text: effect.text,
                    ability: effect.ability,
                });
                effects.push({
                    kind: "activated-grant",
                    ...scope,
                    abilityId: id,
                });
                break;
            }
            case "triggered-grant": {
                const id = nextId("granted");
                quotedAbilities.push({
                    id,
                    text: effect.text,
                    ability: effect.ability,
                });
                effects.push({
                    kind: "triggered-grant",
                    ...scope,
                    abilityId: id,
                    ...(hostColors !== undefined
                        ? {
                              condition: {
                                  kind: "host-matches" as const,
                                  filter: { colors: [...hostColors] },
                              },
                          }
                        : {}),
                });
                break;
            }
            case "card-types": {
                // CR 205.1a — the replaced card types go first, so the subtypes
                // correlated with them go too (CR 205.3).
                const { add, keepOnly } = effect;
                if (keepOnly !== undefined) {
                    if (clause.kind === "set-characteristics")
                        return {
                            ok: false,
                            reason: "card types replaced over a set (CR 205.1a)",
                        };
                    effects.push({
                        kind: "type-remove",
                        appliesTo: "host",
                        types: PERMANENT_CARD_TYPES.filter(
                            (type) => !keepOnly.includes(type)
                        ),
                    });
                }
                if (add.length > 0)
                    effects.push({ kind: "type-add", ...scope, types: add });
                break;
            }
            case "subtypes":
                effects.push(
                    effect.mode === "add"
                        ? {
                              kind: "subtype-add",
                              ...scope,
                              subtypes: effect.subtypes,
                          }
                        : {
                              kind: "subtype-set",
                              ...scope,
                              subtypes: effect.subtypes,
                              ...(effect.family !== "land"
                                  ? { family: effect.family }
                                  : {}),
                          }
                );
                break;
            case "colors":
                effects.push({
                    kind: effect.mode === "add" ? "color-grant" : "color-set",
                    ...scope,
                    colors: effect.colors,
                });
                break;
            case "ability-loss":
                effects.push({ kind: "ability-loss", ...scope });
                break;
            case "pt-set":
                effects.push({
                    kind: "pt-set",
                    ...scope,
                    power: effect.power,
                    toughness: effect.toughness,
                });
                break;
            case "keyword-remove":
                // CR 613.1f — removing a keyword an expander turns into
                // triggers or definition fields would strip the word and
                // leave its abilities; only a keyword the engine reads off
                // `staticAbilities[]` is lost honestly.
                if (isDefinitionLevelKeyword(effect.keyword.ability))
                    return {
                        ok: false,
                        reason: `"loses ${effect.keyword.ability}": a definition-level keyword cannot be removed by a static`,
                    };
                effects.push({
                    kind: "keyword-remove",
                    appliesTo: "host",
                    keyword: effect.keyword.ability,
                });
                break;
            case "control-change":
                effects.push({ kind: "control-change", appliesTo: "host" });
                break;
            // CR 502.3 — the untap step's per-permanent marker, granted to
            // the host: an engine-internal marker, not a Mechanics Registry
            // keyword, so it joins no keyword census (the hand-written Auras
            // grant it the same way).
            case "does-not-untap":
                effects.push({
                    kind: "keyword-grant",
                    ...scope,
                    keyword: DOES_NOT_UNTAP_MARKER,
                });
                break;
            case "land-type-set":
                // CR 305.7 — two effects, the shape Blood Moon is written in:
                // the layer-6 strip of every ability the land's rules text
                // generates (CR 613.1f), then the layer-4 replacement of its
                // land types (CR 613.1d), whose new basic type grants the one
                // mana ability it keeps (CR 305.6).
                effects.push(
                    { kind: "ability-loss", ...scope },
                    {
                        kind: "subtype-set",
                        ...scope,
                        subtypes: [effect.subtype],
                    }
                );
                break;
            case "attack-restriction":
                effects.push({
                    kind: "attack-restriction",
                    id: nextId("cant-attack"),
                    oracleText: effect.sentence,
                });
                break;
            case "block-restriction":
                effects.push({
                    kind: "block-restriction",
                    id: nextId("cant-block"),
                    oracleText: effect.sentence,
                });
                break;
            default: {
                const never: never = effect;
                return {
                    ok: false,
                    reason: `no lowering for host effect ${JSON.stringify(never)}`,
                };
            }
        }
    }
    return {
        ok: true,
        lowered: {
            effects,
            ...(clause.kind === "enchanted-host" ? { host: clause.host } : {}),
            // A host grant carries no condition: the trigger an expander puts
            // beside a static grant reaches the host too.
            ...(keywords.length > 0 ? grantCensus(keywords, true) : {}),
            ...(quotedAbilities.length > 0 ? { quotedAbilities } : {}),
            ...(clause.kind === "enchanted-host" &&
            clause.keepsThisAura === true
                ? { exemptFromProtectionDetach: true as const }
                : {}),
        },
    };
}
