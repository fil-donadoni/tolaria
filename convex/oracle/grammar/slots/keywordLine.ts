/**
 * Slot: keyword line (CR 113.3d static abilities named as keywords, CR 702.1).
 *
 * A keyword line is a line whose entire content is keyword ability names,
 * separated by `"; "` or `", "` — "Flying", "Flying, vigilance",
 * "Flying; banding".
 *
 * The vocabulary is DERIVED from the Mechanics Registry, never hand-listed
 * here: the registry is this repo's single authority on mechanic names
 * (CLAUDE.md § Card Definition System), and a hand-copied list would be a
 * second authority that drifts. A name the registry does not carry is not a
 * keyword as far as this compiler is concerned, and the card fails — which is
 * also, for free, how PARAMETERISED keywords stay out of grammar v0: "Rampage
 * 1" is not a registry name, so it does not match, so the card is `unparsed`
 * rather than compiled with the parameter dropped. Dropping a parameter is precisely the misparse class this compiler
 * exists to refuse.
 *
 * The one parameterised keyword read here is Enchant (CR 702.5a), whose
 * parameter is an object descriptor and becomes the Aura's whole restriction —
 * see `enchantRule` below. The other is Kicker (CR 702.33), whose parameter
 * is a COST read by the shared cost sub-grammar — see `kickerRule`. The table
 * itself lives in `shared/keywordVocabulary.ts`.
 */

import { parseWard } from "../../../cards/abilities/ward";
import { giftKindOfLine, type GiftKind } from "../../../cards/abilities/gift";
import type {
    ManaCost,
    PermanentFilter,
    TargetRequirement,
} from "../../../cards/types";
import { readManaCost } from "../../manaCost";
import {
    atom,
    fail,
    listOf,
    map,
    oneOf,
    ok,
    rule,
    subGrammar,
    terminated,
    type Rule,
    type RuleResult,
} from "../../rule";
import type { KeywordIR, KickerIR, SlotIR } from "../ir";
import { activationCostRule } from "../shared/cost";
import { keywordVocabulary } from "../shared/keywordVocabulary";
import { readNumberWord } from "../shared/quantity";
import {
    protectionKeywordsRule,
    protectionListRule,
} from "../shared/protectionKeyword";
import { hexproofFromKeywordsRule } from "../shared/hexproofFromKeyword";
import {
    targetDescriptorRule,
    targetRequirementFromDescriptor,
} from "../shared/targetFilter";
import { readTypeParameter } from "../shared/typeParameter";

const KEYWORD_VOCABULARY = keywordVocabulary();

/** The sub-grammar the attribution diagnostic names for this slot. */
export const KEYWORD_ABILITY = "keyword ability";

/**
 * Does the span open with a keyword's name — "Equip {2}", "Protection from
 * white", "Enchant creature"? Only then is a refusal this slot's to own: a
 * parameterised keyword the vocabulary cannot read. Any other span reached
 * the atom because `listOf` split a sentence at its commas, and blaming the
 * keyword vocabulary for "Destroy target creature" would rank a gap nobody
 * can close (issue #3822).
 */
function opensWithKeyword(span: string): boolean {
    const probe = span.toLowerCase();
    for (const name of KEYWORD_VOCABULARY.keys()) {
        if (!probe.startsWith(name)) continue;
        const next = probe.charAt(name.length);
        if (next === " " || next === "\u2014") return true;
    }
    return false;
}

/** The registry's ward keyword spelled with its cost, as the card declares it
 *  and `expandWard` reads it (ADR 0054). */
function wardKeyword(ability: string, span: string): RuleResult<KeywordIR> {
    const row = KEYWORD_VOCABULARY.get("ward");
    if (row === undefined)
        return fail("the Mechanics Registry names no ward row", span);
    return ok({ ...row, ability });
}

/**
 * CR 702.21a — "Ward {N}" as one member of a keyword run ("Flying, ward {2}").
 * The whole counter-unless-pay trigger is expanded from the string at the
 * `getDefinition` seam, so the rule emits that string and nothing else.
 *
 * Refused: a coloured or variable mana cost, which no printed ward in the
 * corpus reads this way and `parseWard` does not; "Ward {0}".
 */
const wardManaRule: Rule<readonly KeywordIR[]> = rule("ward", (span) => {
    const ability = span.toLowerCase();
    if (!ability.startsWith("ward {") || parseWard(ability) === null)
        return fail('a mana ward is "Ward {N}"', span);
    const keyword = wardKeyword(ability, span);
    return keyword.ok ? ok([keyword.value]) : keyword;
});

/**
 * One keyword span: a registry name, the parameterised "Ward {N}", the
 * parameterised "Protection from [quality]" (CR 702.16a) — which may name two
 * qualities (CR 702.16g) and so yields a list —
 * or the parameterised "Hexproof from [quality]" (CR 702.11d), the same shape
 * (CR 702.11f).
 */
const keyword: Rule<readonly KeywordIR[]> = subGrammar(
    KEYWORD_ABILITY,
    oneOf(KEYWORD_ABILITY, [
        map(
            atom(KEYWORD_ABILITY, KEYWORD_VOCABULARY),
            (k): RuleResult<readonly KeywordIR[]> => ok([k])
        ),
        wardManaRule,
        protectionKeywordsRule,
        hexproofFromKeywordsRule,
    ]),
    opensWithKeyword
);

/** `"Flying, vigilance"` — a comma-separated run of keywords. */
const commaRun: Rule<KeywordIR[]> = map(
    listOf("keyword run", ", ", keyword),
    (runs): RuleResult<KeywordIR[]> => ok(runs.flat())
);

/** `"Flying; banding"` — semicolon groups, each a comma run. */
const semicolonGroups: Rule<KeywordIR[][]> = listOf(
    "keyword groups",
    "; ",
    commaRun
);

export const KEYWORD_LINE_SLOT = "keyword-line";

/**
 * CR 702.85c — "If a spell has multiple instances of cascade, each triggers
 * separately": "Cascade, cascade" is a printed shape, and `expandCascade`
 * counts every literal repeat. Registry-keyed by mechanic id, not by name.
 */
const REPEATABLE_KEYWORD_IDS: ReadonlySet<string> = new Set(["cascade"]);

/** One `keywords` slot, refusing a keyword named twice on the line. */
function keywordsSlot(keywords: readonly KeywordIR[]): RuleResult<SlotIR> {
    const seen = new Set<string>();
    for (const k of keywords) {
        if (REPEATABLE_KEYWORD_IDS.has(k.registryId)) continue;
        // The same keyword twice on one line is not a shape Magic prints;
        // it is a sign the line was misread, so it fails rather than being
        // silently deduped.
        if (seen.has(k.ability)) {
            return fail(
                `keyword "${k.ability}" named twice on one line`,
                k.ability
            );
        }
        seen.add(k.ability);
    }
    return ok({ kind: "keywords", keywords });
}

const keywordRunRule: Rule<SlotIR> = map(semicolonGroups, (groups) =>
    keywordsSlot(groups.flat())
);

// ── Enchant <descriptor> (CR 702.5a) ───────────────────────────────────────

const ENCHANT_HEAD = "Enchant ";

/**
 * CR 702.5a — "Enchant is a static ability, written 'Enchant [object or
 * player].' The enchant ability restricts what an Aura spell can target and
 * what an Aura can enchant."
 *
 * The one PARAMETERISED keyword the keyword line reads, and the reason the
 * header's rule still holds: the parameter is not dropped, it is the whole
 * output. The object after the keyword is an ordinary object descriptor, read
 * by the SAME sub-grammar as "target creature you control" — "Enchant creature
 * you control" and "target creature you control" name one set of objects, and
 * a second reader for it here would be a second place the trailing filter can
 * go missing.
 *
 * The engine's printed enchant restriction IS the Aura's cast-time
 * `targetRequirement` (`resolveEnchantRestriction`, `gre/state.ts`) — every
 * hand-written Aura writes "Enchant creature" as `{ type: "Creature", count: 1
 * }` — so this rule emits exactly that, and lowering hangs it on the card.
 *
 * A PLAYER ("Enchant player", "Enchant opponent") is read as the player
 * target its Aura spell announces: CR 702.5d — "Auras that can enchant a
 * player can target and be attached to players. Such Auras can't target
 * permanents and can't be attached to permanents." The engine reads the
 * player branch off that requirement (`resolveEnchantRestriction`), and the
 * opponent narrowing bounds the host as well as the target. The requirement
 * comes off the same descriptor reader as "target opponent", so the two
 * cannot disagree.
 *
 * Refused, each for a reason the filter cannot carry:
 *
 *  - a CARD outside a graveyard — only "creature card in a graveyard" is
 *    printed (Animate Dead, CR 303.4a), and it is read, not refused;
 *  - a PLURAL noun — "Enchant creatures" is not a printed shape, so reading
 *    one means the line was misread.
 *  - a COMBAT ROLE ("attacking creature") — likewise not a printed shape.
 */
export const enchantRule: Rule<SlotIR> = rule("enchant", (span, ctx) => {
    if (!span.startsWith(ENCHANT_HEAD))
        return fail(`an enchant line starts with "${ENCHANT_HEAD}"`, span);
    const phrase = span.slice(ENCHANT_HEAD.length);
    const descriptor = targetDescriptorRule.run(phrase, ctx);
    if (!descriptor.ok) return descriptor;
    const d = descriptor.value;
    if (d.anyTarget === true)
        return fail('an Aura never enchants "any target"', phrase);
    // "Enchant attacking creature" is not a printed shape: the Aura would be
    // legal to cast only mid-combat and fall off at end of combat, which no
    // card means. Reading one means the line was misread.
    if (d.combatRole !== undefined)
        return fail("an enchant filter never names a combat role", phrase);
    // CR 303.4a — an Aura spell's target is defined by its enchant ability, so
    // "Enchant creature card in a graveyard" is the Aura's cast-time target: a
    // creature CARD in any graveyard, which is exactly the `zone: "graveyard"`
    // target requirement the hand-written graveyard Auras carry. What the Aura
    // does with that card afterwards is its own text, read (or refused) by the
    // lines that print it. Any other zone, card type or owner is not a
    // printed shape.
    const graveyardCard =
        d.card === true &&
        d.zone === "graveyard" &&
        d.zoneOwner === "any" &&
        d.types?.length === 1 &&
        d.types[0] === "Creature";
    if (!graveyardCard && (d.card === true || d.zone !== undefined))
        return fail(
            "an Aura enchants a permanent or a card in a graveyard, no other zone",
            phrase
        );
    const requirement: RuleResult<TargetRequirement> =
        targetRequirementFromDescriptor(d);
    if (!requirement.ok) return requirement;
    // CR 107.3 — an Aura announces no {X} for "mana value X" to read.
    if (
        requirement.value.mvFilter?.equals === "X" ||
        requirement.value.mvFilter?.max === "X"
    )
        return fail("an Aura has no announced X to read", phrase);
    // Only the bare "creature card in a graveyard" is fixtured: a colour,
    // subtype or other filter on the card would ride into the requirement
    // unchecked, so any extra constraint is refused.
    if (graveyardCard) {
        const keys = Object.keys(requirement.value).sort().join();
        if (keys !== "controller,count,type,zone")
            return fail(
                "an Aura enchanting a card in a graveyard names no further filter",
                phrase
            );
    }
    return ok({ kind: "enchant" as const, requirement: requirement.value });
});

// ── Kicker <cost> (CR 702.33) ──────────────────────────────────────────────

const KICKER_HEAD = "Kicker ";
const MULTIKICKER_HEAD = "Multikicker ";
const KICKER_DASH_HEAD = "Kicker—";
const AND_OR = " and/or ";

/**
 * A kicker's MANA cost, read by the shared mana reader.
 *
 * Narrower than a printed mana cost in one place, an engine fact rather than
 * a grammar one: neither Phyrexian nor hybrid pips are exercised on the kicker
 * payment path by any hand-written kicker. A variable {X} is read as-is: the
 * caster announces one X shared by the mana cost and the kicker (CR 107.3a,
 * `paidKickersAnnounceX`). A cost the path might mis-pay is refused rather
 * than compiled into a kicker that is free, or unpayable, in play.
 */
export function kickerMana(
    printed: string,
    allowVariableX = false
): RuleResult<ManaCost> {
    if (!printed.startsWith("{"))
        return fail("a kicker mana cost is a run of mana symbols", printed);
    const read = readManaCost(printed);
    if (!read.ok) return fail(read.reason, read.fragment);
    return payableKickerMana(read.cost, printed, allowVariableX);
}

/** The engine-side half of {@link kickerMana}, for an already-read cost. */
function payableKickerMana(
    cost: ManaCost,
    fragment: string,
    allowVariableX: boolean
): RuleResult<ManaCost> {
    if (cost.X === "X" && !allowVariableX)
        return fail(
            "a variable {X} is read only on a single plain kicker cost (CR 107.3a)",
            fragment
        );
    if (cost.xFactor !== undefined)
        return fail(
            "a kicker cost repeating {X} is not exercised on the kicker payment path",
            fragment
        );
    if (cost.phyrexian !== undefined || cost.hybrid !== undefined)
        return fail(
            "a Phyrexian or hybrid kicker cost is not exercised on the kicker payment path",
            fragment
        );
    return ok(cost);
}

/**
 * "Kicker—<cost>." — a kicker cost with a non-mana component (CR 702.33a:
 * "an additional [cost]", of any kind). Read by the SAME cost sub-grammar an
 * activation cost is (`shared/cost.ts`), so "Sacrifice a land" means one thing
 * everywhere; what differs is only which atoms have a `KickerCost` leg to land
 * in. Every other atom is REFUSED, not dropped: an unpaid kicker leg is a
 * kicked spell for less than its printed price, the unbounded failure the cost
 * grammar's own header describes.
 */
function dashKicker(body: string, ctx: unknown): RuleResult<KickerIR> {
    const parsed = terminated(".", activationCostRule).run(body, ctx);
    if (!parsed.ok) return parsed;
    const legs: {
        mana?: ManaCost;
        life?: number;
        sacrifice?: { filter: PermanentFilter; count: number };
        discard?: KickerIR["discard"];
    } = {};
    for (const atom of parsed.value.atoms) {
        switch (atom.kind) {
            case "mana": {
                const mana = payableKickerMana(atom.mana, body, false);
                if (!mana.ok) return mana;
                legs.mana = mana.value;
                break;
            }
            case "pay-life":
                legs.life = atom.amount;
                break;
            case "sacrifice-other":
                // `excludeSource` is resolved on activation costs only.
                if (atom.filter.excludeSource === true)
                    return fail(
                        "a kicker sacrifice excluding the source has no encoding",
                        body
                    );
                legs.sacrifice = { filter: atom.filter, count: atom.count };
                break;
            // CR 701.9a — a chosen discard from the caster's hand: the
            // kicker's HAND leg. "At random", "X cards" and "this card" are
            // other atoms, refused below.
            case "discard":
                legs.discard = { filter: atom.filter, count: atom.count };
                break;
            default:
                return fail(
                    `"${atom.kind}" is not a kicker cost leg this grammar can encode (CR 702.33a)`,
                    body
                );
        }
    }
    return ok({
        // Without the stop, as the catalogue writes it ("Kicker—Pay 3 life").
        description: `${KICKER_DASH_HEAD}${body.slice(0, -1)}`,
        ...legs,
        multi: false,
    });
}

/**
 * CR 702.33a / 702.33b / 702.33c — the kicker line.
 *
 *   "Kicker {2}{U}"                 → one kicker
 *   "Kicker {1}{U} and/or {B}"      → two kickers (CR 702.33b: "the same thing
 *                                     as 'Kicker [cost 1], kicker [cost 2]'")
 *   "Kicker—Sacrifice a land."      → one kicker with a non-mana leg
 *   "Multikicker {2}"               → one kicker payable any number of times
 *
 * Why the keyword-line slot: kicker is a keyword ability (CR 702.33a) printed
 * on its own line with its parameter, exactly as Enchant is, and a registry
 * table lookup cannot read the parameter — which is the refusal the header
 * describes working as designed. Printed on permanents and spells alike, so
 * the slot guard below (none) is the right one.
 *
 * Refused: an "and/or" with other than two costs, a non-mana cost on either
 * side of "and/or" (not a printed shape), a Multikicker with a non-mana cost
 * (likewise), and every cost the helpers above refuse.
 */
export const kickerRule: Rule<SlotIR> = rule("kicker", (span, ctx) => {
    if (span.startsWith(KICKER_DASH_HEAD)) {
        const kicker = dashKicker(span.slice(KICKER_DASH_HEAD.length), ctx);
        if (!kicker.ok) return kicker;
        return ok({ kind: "kicker" as const, kickers: [kicker.value] });
    }
    if (span.startsWith(MULTIKICKER_HEAD)) {
        const printed = span.slice(MULTIKICKER_HEAD.length);
        const mana = kickerMana(printed);
        if (!mana.ok) return mana;
        return ok({
            kind: "kicker" as const,
            kickers: [
                {
                    description: `Multikicker ${printed}`,
                    mana: mana.value,
                    multi: true,
                },
            ],
        });
    }
    if (!span.startsWith(KICKER_HEAD))
        return fail(`a kicker line starts with "${KICKER_HEAD}"`, span);
    const costs = span.slice(KICKER_HEAD.length).split(AND_OR);
    if (costs.length > 2)
        return fail(
            '"and/or" joins exactly two kicker costs (CR 702.33b)',
            span
        );
    const kickers: KickerIR[] = [];
    for (const printed of costs) {
        const mana = kickerMana(printed, costs.length === 1);
        if (!mana.ok) return mana;
        kickers.push({
            description: `Kicker ${printed}`,
            mana: mana.value,
            multi: false,
        });
    }
    return ok({ kind: "kicker" as const, kickers });
});

// ── Replicate <cost> (CR 702.56) ───────────────────────────────────────────

const REPLICATE_HEAD = "Replicate ";

/**
 * CR 702.56a — "Replicate [cost]" means "As an additional cost to cast this
 * spell, you may pay [cost] any number of times" and a cast trigger copying
 * the spell once per payment. The card authors only the COST half: a
 * `kickers[]` entry with `multi: true` under the `"replicate"` keyword, whose
 * engine row supplies the copy trigger — so the line is a cost entry of the
 * kicker family, read by the same mana reader as Multikicker.
 *
 * Refused: a non-mana replicate cost ("Replicate—Pay {E}{E}{E}", "Replicate—Tap
 * an untapped Dalek you control": no cost leg this grammar encodes on the
 * entry), and every mana cost the kicker reader refuses.
 */
export const replicateRule: Rule<SlotIR> = rule("replicate", (span) => {
    if (!span.startsWith(REPLICATE_HEAD))
        return fail(`a replicate line starts with "${REPLICATE_HEAD}"`, span);
    const printed = span.slice(REPLICATE_HEAD.length);
    const mana = kickerMana(printed);
    if (!mana.ok) return mana;
    return ok({
        kind: "kicker" as const,
        kickers: [
            {
                description: `Replicate ${printed}`,
                mana: mana.value,
                multi: true,
                replicate: true,
            },
        ],
    });
});

/** CR 701.59c — the whole line, so "This spell costs {2} less to cast if
 *  evidence was collected" behind it is refused rather than dropped. */
const OPTIONAL_COLLECT_EVIDENCE =
    /^As an additional cost to cast this spell, you may collect evidence (\d+)\.$/;

/**
 * CR 701.59c — "As an additional cost to cast this spell, you may collect
 * evidence N." An optional additional cost, so it is a cost entry of the kicker
 * family, printed on its own line like one; `lowerKickers` names it and the
 * linked "if evidence was collected" reads its payment record.
 *
 * Refused: the X form (Urgent Necropsy's is mandatory and computed), and any
 * sentence sharing the line.
 */
export const optionalCollectEvidenceRule: Rule<SlotIR> = rule(
    "optional collect evidence",
    (span) => {
        const match = span.match(OPTIONAL_COLLECT_EVIDENCE);
        if (match === null)
            return fail("not an optional collect evidence line", span);
        const collectEvidence = Number(match[1]);
        return ok({
            kind: "kicker" as const,
            kickers: [
                {
                    description: `Collect evidence ${collectEvidence}`,
                    collectEvidence,
                    multi: false,
                },
            ],
        });
    }
);

// ── Cycling / Madness / Morph <mana cost> (CR 702.29a, 702.35a, 702.37) ────

/**
 * The mana cost parameter of a keyword line — "Cycling {B}", "Madness {0}",
 * "Morph {2}{W}{W}" — or a refusal.
 *
 * Narrower than a printed mana cost in one place, an engine fact rather than
 * a grammar one: the cycling label renderer, the madness cast and the morph
 * turn-up payment are exercised on plain generic and coloured pips only — no
 * variable {X}, hybrid or Phyrexian pip. A cost they might mis-pay (or
 * mis-print) is refused rather than compiled into a keyword that is free, or
 * unpayable, in play. A non-mana cost ("Morph—Reveal a card…", "Cycling—Pay 2
 * life") does not start with a mana symbol and is refused by the same test.
 * `pips.guildHybrid` lifts the narrowing for the one pip a rule's own payment
 * path is proven on ({@link warpRule}); a monocolour hybrid ({2/W}) stays out.
 */
function costParameter(
    head: string,
    span: string,
    pips: {
        readonly guildHybrid?: boolean;
        /** One variable {X} pip: a keyword whose cost the engine pays with
         *  the X announced for the cast (CR 107.3a). `{X}{X}` stays refused. */
        readonly variableX?: boolean;
    } = {}
): RuleResult<ManaCost> {
    if (!span.startsWith(head))
        return fail(`a line starts with "${head}"`, span);
    const printed = span.slice(head.length);
    if (!printed.startsWith("{"))
        return fail(`a ${head.trim()} cost is a run of mana symbols`, printed);
    const read = readManaCost(printed);
    if (!read.ok) return fail(read.reason, read.fragment);
    const cost = read.cost;
    if (
        (cost.X === "X" && pips.variableX !== true) ||
        cost.xFactor !== undefined
    )
        return fail(
            `a variable {X} ${head.trim()} cost is not exercised on its payment path`,
            printed
        );
    if (
        cost.phyrexian !== undefined ||
        cost.hybridGeneric !== undefined ||
        (cost.hybrid !== undefined && pips.guildHybrid !== true)
    )
        return fail(
            `a Phyrexian or hybrid ${head.trim()} cost is not exercised on its payment path`,
            printed
        );
    return ok(cost);
}

const CYCLING_HEAD = "Cycling ";
const MADNESS_HEAD = "Madness ";
const PLOT_HEAD = "Plot ";
const FORETELL_HEAD = "Foretell ";
const MIRACLE_HEAD = "Miracle ";
const HARMONIZE_HEAD = "Harmonize ";
const MAYHEM_HEAD = "Mayhem ";
const OVERLOAD_HEAD = "Overload ";
const MORPH_HEAD = "Morph ";

/**
 * CR 702.29a — "Cycling [cost]" means "[Cost], Discard this card: Draw a
 * card." An activated ability that functions only in the hand, built by the
 * SAME factory the catalogue uses (`cyclingAbility`), so a compiled cycling
 * card carries the hand-written ability field for field.
 *
 * Refused: a typecycling line ("Plainscycling {1}" — CR 702.29e, another
 * keyword with a search body, not this rule's draw: {@link typecyclingRule}),
 * every cost {@link costParameter} refuses.
 */
export const cyclingRule: Rule<SlotIR> = rule("cycling", (span) => {
    const cost = costParameter(CYCLING_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "cycling" as const, cost: cost.value });
});

const TYPECYCLING = /^(\S(?:.*?\S)?)cycling \{/;

/**
 * CR 702.29e — "[Type]cycling [cost]" means "[Cost], Discard this card:
 * Search your library for a [type] card, reveal it, and put it into your
 * hand. Then shuffle your library." The type is the word glued to "cycling",
 * singular ("Plainscycling", "Wizardcycling", "Basic landcycling"), read by
 * the shared type parameter reader the affinity line uses; the ability is
 * built by the SAME factory the catalogue uses (`typecyclingAbility`).
 *
 * Refused: a noun the reader refuses ("Artifact landcycling" — two card
 * types; "Affinitycycling" — not a type), two typecycling abilities on one
 * line ("Plainscycling {2}, islandcycling {2}" — the engine keys every
 * cycling ability on one ability id, which a second would repeat), every cost {@link costParameter} refuses.
 */
export const typecyclingRule: Rule<SlotIR> = rule(
    "typecycling",
    (span, ctx) => {
        const match = TYPECYCLING.exec(span);
        if (match === null)
            return fail('a typecycling line is "[Type]cycling [cost]"', span);
        const noun = match[1]!;
        const parameter = readTypeParameter(noun, "singular", ctx);
        if (!parameter.ok) return parameter;
        const cost = costParameter(`${noun}cycling `, span);
        if (!cost.ok) return cost;
        return ok({
            kind: "typecycling" as const,
            cost: cost.value,
            parameter: parameter.value,
        });
    }
);

/**
 * CR 702.35a — "Madness [cost]": the cost its owner may pay to cast the card
 * when it is discarded. The engine reads it off `CardDefinition.madness`
 * (`gre/madness.ts`); "Madness {0}" is the empty cost.
 */
export const madnessRule: Rule<SlotIR> = rule("madness", (span) => {
    const cost = costParameter(MADNESS_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "madness" as const, cost: cost.value });
});

/**
 * CR 702.170a — "Plot [cost]": the cost of the plot special action (exile the
 * card from hand; it becomes plotted). The engine reads it off
 * `CardDefinition.plot` (`gre/plot.ts`); the later free cast belongs to the
 * plotted designation, not to this cost.
 */
export const plotRule: Rule<SlotIR> = rule("plot", (span) => {
    const cost = costParameter(PLOT_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "plot" as const, cost: cost.value });
});

/**
 * CR 702.143a — "Foretell [cost]": the cost a foretold card is cast for from
 * exile. The special action that foretells it always costs {2} (the rule's
 * cost, not the card's); the engine reads this cost off
 * `CardDefinition.foretell` (`gre/foretell.ts`).
 */
export const foretellRule: Rule<SlotIR> = rule("foretell", (span) => {
    const cost = costParameter(FORETELL_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "foretell" as const, cost: cost.value });
});

/**
 * CR 702.94a — "Miracle [cost]": the cost a card may be cast for when its
 * owner reveals it as the first card they drew this turn. The engine reads it
 * off `CardDefinition.miracle` (`gre/miracle.ts`), which also opens the reveal
 * window; the linked triggered ability is the keyword's, never the card's.
 */
export const miracleRule: Rule<SlotIR> = rule("miracle", (span) => {
    const cost = costParameter(MIRACLE_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "miracle" as const, cost: cost.value });
});

/**
 * CR 702.180a — "Harmonize [cost]": the alternative cost the card may be cast
 * for from its owner's graveyard, reduced by the power of up to one creature
 * its caster taps (CR 702.180b), the spell exiled as it leaves the stack.
 * Lowered onto `CardDefinition.harmonize`.
 *
 * Refused: a variable {X} harmonize cost (Nature's Rhythm, Zenith Festival —
 * the power reduction and the announced X share the generic component, and no
 * payment path prices them), every other cost {@link costParameter} refuses.
 */
export const harmonizeRule: Rule<SlotIR> = rule("harmonize", (span) => {
    const cost = costParameter(HARMONIZE_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "harmonize" as const, cost: cost.value });
});

/**
 * CR 702.187b — "Mayhem [cost]": the alternative cost a card its owner
 * discarded this turn may be cast for from their graveyard. Lowered onto
 * `CardDefinition.mayhem`. The costless "Mayhem" (CR 702.187c) is a bare
 * registry keyword, read by the keyword run.
 */
export const mayhemRule: Rule<SlotIR> = rule("mayhem", (span) => {
    const cost = costParameter(MAYHEM_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "mayhem" as const, cost: cost.value });
});

// ── Splice onto <quality> <cost> (CR 702.47) ──────────────────────────────

/** The one quality a printed splice ability names (CR 702.47a's
 *  "[quality]"): every splice card ever printed splices onto Arcane. */
const SPLICE_ONTO_ARCANE_HEAD = "Splice onto Arcane ";

/**
 * CR 702.47a — "Splice onto Arcane [cost]": the cost its owner pays to reveal
 * the card from hand as they cast an Arcane spell, which then gains this
 * card's rules text. The engine reads it off `CardDefinition.splice`
 * (`gre/splice.ts`), which synthesizes the per-cast additional cost; whether
 * the card's own text is one a reveal can add is the whole card's question,
 * answered in `lower.ts`.
 *
 * Refused: a non-mana splice cost ("Splice onto Arcane—Sacrifice two
 * Mountains"), any other quality, every cost {@link costParameter} refuses.
 */
export const spliceRule: Rule<SlotIR> = rule("splice", (span) => {
    const cost = costParameter(SPLICE_ONTO_ARCANE_HEAD, span);
    if (!cost.ok) return cost;
    return ok({
        kind: "splice" as const,
        subtype: "Arcane",
        cost: cost.value,
        description: span,
    });
});

/**
 * CR 702.96a — "Overload [cost]": the alternative cost that makes the spell
 * affect each object instead of a target. The engine reads it off
 * `CardDefinition.overload` (`gre/overload.ts`); the text-changing half is the
 * spell body's `forEach { set: "targets" }` shape, written by `lower.ts`.
 */
export const overloadRule: Rule<SlotIR> = rule("overload", (span) => {
    const cost = costParameter(OVERLOAD_HEAD, span);
    if (!cost.ok) return cost;
    return ok({
        kind: "overload" as const,
        cost: cost.value,
        description: span,
    });
});

/**
 * CR 702.37a / 702.37e — "Morph [cost]": the cost to turn the face-down
 * permanent face up. The engine reads it off `CardDefinition.morph`; the
 * face-down cast's own {3} (CR 702.37a) is the keyword's, not the line's.
 */
export const morphRule: Rule<SlotIR> = rule("morph", (span) => {
    const cost = costParameter(MORPH_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "morph" as const, cost: cost.value });
});

const ECHO_HEAD = "Echo ";
const CUMULATIVE_UPKEEP_HEAD = "Cumulative upkeep";
const CUMULATIVE_UPKEEP_LIFE = /^Cumulative upkeep—Pay (\d+) life\.$/;

/**
 * CR 702.30a — "Echo [cost]": the cost owed at the controller's first upkeep
 * after the permanent came under their control. The engine reads it off
 * `CardDefinition.echo` (ADR 0155).
 */
export const echoRule: Rule<SlotIR> = rule("echo", (span) => {
    const cost = costParameter(ECHO_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "echo" as const, cost: cost.value });
});

/**
 * CR 702.24a — "Cumulative upkeep [cost]": a mana cost ("Cumulative upkeep
 * {1}{U}") or the dashed life form ("Cumulative upkeep—Pay 1 life."), the
 * printed cost per age counter. Read off `CardDefinition.cumulativeUpkeep`.
 *
 * Refused (CR 702.24a): a per-counter cost CHOICE ("{W} or {U}") — no
 * `MayPayCost` shape expresses it, so it stays a gap of its own — and every
 * other non-mana cost, which no fixture reads yet.
 */
export const cumulativeUpkeepRule: Rule<SlotIR> = rule(
    "cumulative upkeep",
    (span): RuleResult<SlotIR> => {
        const life = CUMULATIVE_UPKEEP_LIFE.exec(span);
        if (life !== null) {
            const amount = Number(life[1]);
            if (amount < 1) return fail("a life cost counts from 1", span);
            return ok({
                kind: "cumulativeUpkeep" as const,
                cost: { life: amount },
            });
        }
        const cost = costParameter(`${CUMULATIVE_UPKEEP_HEAD} `, span);
        if (!cost.ok) return cost;
        return ok({ kind: "cumulativeUpkeep" as const, cost: cost.value });
    }
);

// ── Ward—<cost> (CR 702.21a) ───────────────────────────────────────────────

const WARD_DASH_HEAD = "Ward—";

/**
 * CR 702.21a — "Ward—Pay N life.", "Ward—Discard a card.", "Ward—Sacrifice
 * a Food." and "Ward—Sacrifice three nonland permanents.": the dashed forms,
 * each a whole line ended by its own full stop,
 * emitting the string `expandWard` reads.
 *
 * Refused: every other dashed cost ("Discard a card at random", "Sacrifice a
 * creature", "pay life equal to …", a cost pair joined by "or"/"and"), which
 * `parseWard` has no `MayPayCost` reading for; "Pay 0 life".
 */
export const wardDashedCostRule: Rule<SlotIR> = rule(
    "ward dashed cost",
    (span) => {
        if (!span.startsWith(WARD_DASH_HEAD) || !span.endsWith("."))
            return fail('a dashed ward line is "Ward—<cost>."', span);
        const ability = span.slice(0, -1).toLowerCase();
        if (parseWard(ability) === null)
            return fail("not a dashed ward cost `parseWard` reads", span);
        const keyword = wardKeyword(ability, span);
        if (!keyword.ok) return keyword;
        return ok({ kind: "keywords" as const, keywords: [keyword.value] });
    }
);

// ── Fading N (CR 702.32a) ──────────────────────────────────────────────────

const FADING = /^Fading (\d+)$/;

/**
 * CR 702.32a — "Fading N" means "This permanent enters with N fade counters on
 * it" and "At the beginning of your upkeep, remove a fade counter from this
 * permanent. If you can't, sacrifice the permanent." Both halves are expanded
 * from the one `staticAbilities` string "fading N" at the `getDefinition`
 * seam (ADR 0054), so the rule emits that string and nothing else — N lives
 * in exactly one place, the keyword, as in every hand-written fading card.
 *
 * Refused: "Fading 0" (a permanent that enters with no counter is a different
 * printed shape this grammar has no card for).
 */
export const fadingRule: Rule<SlotIR> = rule("fading", (span) => {
    const match = FADING.exec(span);
    if (match === null) return fail('a fading line is "Fading N"', span);
    const count = Number(match[1]);
    if (count < 1) return fail("fading counts from 1", span);
    const row = KEYWORD_VOCABULARY.get("fading");
    if (row === undefined)
        return fail("the Mechanics Registry names no fading row", span);
    return ok({
        kind: "keywords" as const,
        keywords: [{ ...row, ability: `fading ${count}` }],
    });
});

// ── Mobilize N (CR 702.181a) ───────────────────────────────────────────────

const MOBILIZE = /^Mobilize (\d+)$/;

/**
 * CR 702.181a — "Mobilize N" means "Whenever this creature attacks, create N
 * 1/1 red Warrior creature tokens. Those tokens enter tapped and attacking.
 * Sacrifice them at the beginning of the next end step." The whole trigger is
 * expanded from the one `staticAbilities` string "mobilize N" at the
 * `getDefinition` seam (ADR 0054, `expandMobilize`), so the rule emits that
 * string and nothing else — the `fadingRule` shape.
 *
 * Refused: "Mobilize 0" (no printed card), "Mobilize X" (a variable N is a
 * different printed shape this grammar has no card for).
 */
export const mobilizeRule: Rule<SlotIR> = rule("mobilize", (span) => {
    const match = MOBILIZE.exec(span);
    if (match === null) return fail('a mobilize line is "Mobilize N"', span);
    const count = Number(match[1]);
    if (count < 1) return fail("mobilize counts from 1", span);
    const row = KEYWORD_VOCABULARY.get("mobilize");
    if (row === undefined)
        return fail("the Mechanics Registry names no mobilize row", span);
    return ok({
        kind: "keywords" as const,
        keywords: [{ ...row, ability: `mobilize ${count}` }],
    });
});

// ── Modular N (CR 702.43a) ─────────────────────────────────────────────────

const MODULAR = /^Modular (\d+)$/;

/**
 * CR 702.43a — "Modular N" means "This permanent enters with N +1/+1 counters
 * on it" and "When this permanent is put into a graveyard from the
 * battlefield, you may put a +1/+1 counter on target artifact creature for
 * each +1/+1 counter on this permanent." Both halves are expanded from the one
 * `staticAbilities` string "modular N" at the `getDefinition` seam (ADR 0054,
 * `expandModular`), so the rule emits that string and nothing else — the
 * `mobilizeRule` shape.
 *
 * Refused: "Modular 0" (no printed card), "Modular X" (no printed card), and
 * "Modular—Sunburst" (CR 702.44c — sunburst sets N, another head the engine's
 * expansion does not read).
 */
export const modularRule: Rule<SlotIR> = rule("modular", (span) => {
    const match = MODULAR.exec(span);
    if (match === null) return fail('a modular line is "Modular N"', span);
    const count = Number(match[1]);
    if (count < 1) return fail("modular counts from 1", span);
    const row = KEYWORD_VOCABULARY.get("modular");
    if (row === undefined)
        return fail("the Mechanics Registry names no modular row", span);
    return ok({
        kind: "keywords" as const,
        keywords: [{ ...row, ability: `modular ${count}` }],
    });
});

// ── Affinity for <type> (CR 702.41) ────────────────────────────────────────

const AFFINITY = /^Affinity for (.+)$/;

/**
 * CR 702.41a — "Affinity for [text]" means "This spell costs {1} less to cast
 * for each [text] you control." Read for ONE type noun ("artifacts",
 * "Frogs"), printed plural as the keyword always prints it, by the shared
 * type parameter reader the typecycling line uses.
 *
 * Refused: what that reader refuses — two card types ("artifact creatures"),
 * a supertype other than "basic land" ("snow lands"), "outlaws" (CR 700.12),
 * "tokens", a noun whose plural reads as its singular ("Plains",
 * "Equipment") — and any clause beyond the noun.
 */
export const affinityRule: Rule<SlotIR> = rule("affinity", (span, ctx) => {
    const match = AFFINITY.exec(span);
    if (match === null)
        return fail('an affinity line is "Affinity for <text>"', span);
    const quality = match[1]!;
    const parameter = readTypeParameter(quality, "plural", ctx);
    if (!parameter.ok) return parameter;
    return ok({
        kind: "affinity" as const,
        quality,
        parameter: parameter.value,
    });
});

// ── Firebending N (CR 702.189a) ────────────────────────────────────────────

const FIREBENDING = /^Firebending (\d+)$/;

/**
 * CR 702.189a — "Firebending N" means "Whenever this creature attacks, add N
 * {R}. Until end of combat, you don't lose this mana as steps and phases
 * end." The whole trigger is expanded from the one `staticAbilities` string
 * "firebending N" at the `getDefinition` seam (ADR 0054,
 * `expandFirebending`), so the rule emits that string and nothing else — the
 * `mobilizeRule` shape.
 *
 * Refused: "Firebending 0" (no printed card), "Firebending X, where X is …"
 * (a variable N is a different printed shape the keyword's binding pattern
 * does not carry).
 */
export const firebendingRule: Rule<SlotIR> = rule("firebending", (span) => {
    const match = FIREBENDING.exec(span);
    if (match === null)
        return fail('a firebending line is "Firebending N"', span);
    const count = Number(match[1]);
    if (count < 1) return fail("firebending counts from 1", span);
    const row = KEYWORD_VOCABULARY.get("firebending");
    if (row === undefined)
        return fail("the Mechanics Registry names no firebending row", span);
    return ok({
        kind: "keywords" as const,
        keywords: [{ ...row, ability: `firebending ${count}` }],
    });
});

// ── Hideaway N (CR 702.75a) ────────────────────────────────────────────────

const HIDEAWAY = /^Hideaway (\d+)$/;

/**
 * CR 702.75a — "Hideaway N" means "When this permanent enters, look at the
 * top N cards of your library. Exile one of them face down and put the rest on
 * the bottom of your library in a random order." The whole trigger is expanded
 * from the one `staticAbilities` string "hideaway N" at the `getDefinition`
 * seam (ADR 0054, `expandHideaway`), so the rule emits that string and nothing
 * else — the `mobilizeRule` shape. The exile it performs is the one a later
 * "the exiled card" ability is linked to (CR 607.2a, `linkExile.ts`).
 *
 * Refused: "Hideaway 0" (no printed card), and two instances on one line
 * ("Hideaway 3, hideaway 3"): the expander injects ONE trigger per card, so a
 * second instance would be read and silently dropped.
 */
export const hideawayRule: Rule<SlotIR> = rule("hideaway", (span) => {
    const match = HIDEAWAY.exec(span);
    if (match === null) return fail('a hideaway line is "Hideaway N"', span);
    const count = Number(match[1]);
    if (count < 1) return fail("hideaway counts from 1", span);
    const row = KEYWORD_VOCABULARY.get("hideaway");
    if (row === undefined)
        return fail("the Mechanics Registry names no hideaway row", span);
    return ok({
        kind: "keywords" as const,
        keywords: [{ ...row, ability: `hideaway ${count}` }],
    });
});

// ── Dredge N (CR 702.52a) ──────────────────────────────────────────────────

const DREDGE = /^Dredge (\d+)$/;

/**
 * CR 702.52a — "Dredge N" is a static ability that functions while the card
 * is in a graveyard: "As long as you have at least N cards in your library,
 * if you would draw a card, you may instead mill N cards and return this card
 * from your graveyard to your hand." The draw seam reads the one
 * `staticAbilities` string "dredge N" off the graveyard card
 * (`convex/cards/abilities/dredge.ts`), so the rule emits that string and
 * nothing else — the `hideawayRule` shape.
 *
 * Refused: "Dredge 0" and a variable N (no printed card), and two instances
 * on one line ("Dredge 2, dredge 3"), a form no card prints.
 */
export const dredgeRule: Rule<SlotIR> = rule("dredge", (span) => {
    const match = DREDGE.exec(span);
    if (match === null) return fail('a dredge line is "Dredge N"', span);
    const count = Number(match[1]);
    if (count < 1) return fail("dredge counts from 1", span);
    const row = KEYWORD_VOCABULARY.get("dredge");
    if (row === undefined)
        return fail("the Mechanics Registry names no dredge row", span);
    return ok({
        kind: "keywords" as const,
        keywords: [{ ...row, ability: `dredge ${count}` }],
    });
});

// ── Impending N—[cost] (CR 702.176a) ──────────────────────────────────────

const IMPENDING = /^Impending (\d+)—(.+)$/;

/**
 * CR 702.176a — "Impending N—[cost]": an alternative cost and three more
 * abilities keyed on N. The rule emits the cost (read by
 * {@link costParameter}, so the same mana-only narrowing applies) and N; the
 * lowering writes `CardDefinition.impending` and the `"impending N"` keyword
 * string the `getDefinition` seam expands (ADR 0054).
 *
 * Refused: "Impending 0" (a permanent that is never "not a creature" is a
 * different printed shape this grammar has no card for), every cost
 * {@link costParameter} refuses.
 */
export const impendingRule: Rule<SlotIR> = rule("impending", (span) => {
    const match = IMPENDING.exec(span);
    if (match === null)
        return fail('an impending line is "Impending N—[cost]"', span);
    const count = Number(match[1]);
    if (count < 1) return fail("impending counts from 1", span);
    const cost = costParameter("", match[2]!);
    if (!cost.ok) return cost;
    if (KEYWORD_VOCABULARY.get("impending") === undefined)
        return fail("the Mechanics Registry names no impending row", span);
    return ok({
        kind: "impending" as const,
        count,
        cost: cost.value,
        description: span,
    });
});

// ── Suspend N—[cost] (CR 702.62a) ─────────────────────────────────────────

const SUSPEND = /^Suspend (\d+)—(.+)$/;

/**
 * CR 702.62a — "Suspend N—[cost]": the cost of the suspend special action
 * (exile the card from hand with N time counters, CR 116.2f) and two
 * exile-zone triggered abilities keyed on N. The rule emits the cost (read by
 * {@link costParameter}, so the same mana-only narrowing applies; "{0}" is
 * the empty cost) and N; the lowering writes `CardDefinition.suspend` and the
 * `"suspend N"` keyword string the `getDefinition` seam expands (ADR 0054).
 *
 * Refused: "Suspend 0" (a card exiled with no time counter is never
 * suspended, CR 702.62b — no printed shape), "Suspend X—…" (a variable N is a
 * different printed shape the keyword's binding pattern does not carry), every
 * cost {@link costParameter} refuses.
 */
export const suspendRule: Rule<SlotIR> = rule("suspend", (span) => {
    const match = SUSPEND.exec(span);
    if (match === null)
        return fail('a suspend line is "Suspend N—[cost]"', span);
    const count = Number(match[1]);
    if (count < 1) return fail("suspend counts from 1", span);
    const cost = costParameter("", match[2]!);
    if (!cost.ok) return cost;
    if (KEYWORD_VOCABULARY.get("suspend") === undefined)
        return fail("the Mechanics Registry names no suspend row", span);
    return ok({ kind: "suspend" as const, count, cost: cost.value });
});

// ── Warp [cost] (CR 702.185a) ─────────────────────────────────────────────

const WARP_HEAD = "Warp ";

/**
 * CR 702.185a — "Warp [cost]": an alternative cost and the delayed exile with
 * its later recast. The rule emits the cost; the lowering writes
 * `CardDefinition.warp` and the `"warp"` keyword `gre/warp.ts` reads.
 *
 * A guild-hybrid pip is read ("Warp {U/R}", Pinnacle Emissary): the mana leg of
 * an alternative cost is normalized like a printed cost, so the caster pays
 * either colour (`warp.test.ts`). Refused: {X} ("Warp {X}{G}", no card
 * exercises it on an alternative cost's mana leg), a Phyrexian or monocolour
 * hybrid pip, and the ability words that start with the word ("Warp Blast — …").
 */
export const warpRule: Rule<SlotIR> = rule("warp", (span) => {
    const cost = costParameter(WARP_HEAD, span, { guildHybrid: true });
    if (!cost.ok) return cost;
    if (KEYWORD_VOCABULARY.get("warp") === undefined)
        return fail("the Mechanics Registry names no warp row", span);
    return ok({
        kind: "warp" as const,
        cost: cost.value,
        description: span,
    });
});

// ── Bestow [cost] (CR 702.103a) ───────────────────────────────────────────

const BESTOW_HEAD = "Bestow ";

/**
 * CR 702.103a — "Bestow [cost]": "As you cast this spell, you may choose to
 * cast it bestowed. If you do, you pay [cost] rather than its mana cost." The
 * rule emits the cost; the lowering writes `CardDefinition.bestow`, which
 * `getAlternativeCost` resolves and `cards/abilities/bestow.ts` expands into
 * the Aura characteristics (CR 702.103b).
 *
 * One variable {X} pip is read ("Bestow {X}{G}{G}", Nyxborn Hydra): CR 107.3a
 * makes any X in an alternative cost equal the value announced for the
 * spell, the same `chosenX` its "enters with X counters" reads.
 *
 * Refused: the dashed form with a non-mana leg ("Bestow—{R}, Collect
 * evidence 6."), a bare "Bestow", {X}{X}, a Phyrexian or hybrid pip.
 */
export const bestowRule: Rule<SlotIR> = rule("bestow", (span) => {
    const cost = costParameter(BESTOW_HEAD, span, { variableX: true });
    if (!cost.ok) return cost;
    if (KEYWORD_VOCABULARY.get("bestow") === undefined)
        return fail("the Mechanics Registry names no bestow row", span);
    return ok({
        kind: "bestow" as const,
        cost: cost.value,
        description: span,
    });
});

// ── Spectacle [cost] (CR 702.137a) ────────────────────────────────────────

const SPECTACLE_HEAD = "Spectacle ";

/**
 * CR 702.137a — "Spectacle [cost]": "You may pay [cost] rather than pay this
 * spell's mana cost if an opponent lost life this turn", an alternative cost
 * gated by a cast condition. The rule emits the cost; the lowering writes one
 * `alternativeCosts` entry whose `condition` is
 * `opponent-lost-life-this-turn`.
 *
 * Refused: every cost {@link costParameter} refuses ({X}, a Phyrexian or
 * hybrid pip — no Spectacle card prints one), and a bare "Spectacle" with no
 * cost.
 */
export const spectacleRule: Rule<SlotIR> = rule("spectacle", (span) => {
    const cost = costParameter(SPECTACLE_HEAD, span);
    if (!cost.ok) return cost;
    if (KEYWORD_VOCABULARY.get("spectacle") === undefined)
        return fail("the Mechanics Registry names no spectacle row", span);
    return ok({
        kind: "spectacle" as const,
        cost: cost.value,
        description: span,
    });
});

// ── Web-slinging [cost] (CR 702.188a) ─────────────────────────────────────

const WEB_SLINGING_HEAD = "Web-slinging ";

/**
 * CR 702.188a — "Web-slinging [cost]": "You may cast this spell by paying
 * [cost] and returning a tapped creature you control to its owner's hand
 * rather than paying its mana cost." The rule emits the mana cost; the return
 * leg belongs to the keyword, so the lowering writes it.
 *
 * Refused: every cost {@link costParameter} refuses ({X}, a Phyrexian or
 * hybrid pip — no web-slinging card prints one).
 */
export const webSlingingRule: Rule<SlotIR> = rule("web-slinging", (span) => {
    const cost = costParameter(WEB_SLINGING_HEAD, span);
    if (!cost.ok) return cost;
    if (KEYWORD_VOCABULARY.get("web-slinging") === undefined)
        return fail("the Mechanics Registry names no web-slinging row", span);
    return ok({
        kind: "web-slinging" as const,
        cost: cost.value,
        description: span,
    });
});

// ── Escape—[mana], Exile N other cards from your graveyard (CR 702.138a) ──

const ESCAPE_HEAD = "Escape—";
const ESCAPE_LINE =
    /^(\{[^,]+\}), Exile (\S+) other cards from your graveyard\.$/;

/**
 * CR 702.138a — "Escape [cost]" means "You may cast this card from your
 * graveyard by paying [cost] rather than paying its mana cost." The cost read
 * here is a mana cost plus the exile of a FIXED number of OTHER cards from the
 * caster's graveyard, the `EscapeCost` `{ count }` shape.
 *
 * Refused: the card-type-constrained exile ("any number of other cards … with
 * four or more card types among them"), a second cost leg ("Exile a land you
 * control, …"), an exile that omits "other", a count below two (no card
 * prints one), and every mana cost {@link costParameter} refuses.
 */
export const escapeRule: Rule<SlotIR> = rule("escape", (span) => {
    if (!span.startsWith(ESCAPE_HEAD))
        return fail(`a line starts with "${ESCAPE_HEAD}"`, span);
    const line = ESCAPE_LINE.exec(span.slice(ESCAPE_HEAD.length));
    if (line === null)
        return fail(
            'an escape cost is "[mana], Exile N other cards from your graveyard."',
            span
        );
    const count = readNumberWord(line[2]!);
    if (count === null || count < 2)
        return fail("an escape exiles two or more other cards", span);
    const cost = costParameter("", line[1]!);
    if (!cost.ok) return cost;
    return ok({
        kind: "escape" as const,
        cost: cost.value,
        exileCount: count,
    });
});

// ── Equip / Ninjutsu / Offspring <mana cost>, Crew N ──────────────────────

const EQUIP_HEAD = "Equip ";
const RECONFIGURE_HEAD = "Reconfigure ";
const NINJUTSU_HEAD = "Ninjutsu ";
const TRANSMUTE_HEAD = "Transmute ";
const UNEARTH_HEAD = "Unearth ";
const OFFSPRING_HEAD = "Offspring ";
const CREW = /^Crew (\d+)$/;
const SADDLE = /^Saddle (\d+)$/;

/**
 * CR 702.6a — "Equip [cost]" means "[Cost]: Attach this permanent to target
 * creature you control. Activate only as a sorcery." Lowered through the
 * catalogue's `equipAbility` factory, so the compiled ability IS the
 * hand-written one.
 *
 * Refused: a restricted equip ("Equip legendary creature {3}", CR 702.6c) —
 * its quality narrows the target, and reading only the cost would attach to
 * any creature; "Equip planeswalker" (CR 702.6e), the same shape; a non-mana
 * cost ("Equip—Pay 3 life"); every cost {@link costParameter} refuses.
 */
export const equipRule: Rule<SlotIR> = rule("equip", (span) => {
    const cost = costParameter(EQUIP_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "equip" as const, cost: cost.value });
});

/**
 * CR 702.151a — "Reconfigure [cost]" means "[Cost]: Attach this permanent to
 * another target creature you control. Activate only as a sorcery" and
 * "[Cost]: Unattach this permanent. Activate only if this permanent is
 * attached to a creature and only as a sorcery." Lowered through the
 * catalogue's `reconfigureAbilities` factory.
 *
 * Refused: a non-mana cost ("Reconfigure—Pay {2} or {E}{E}{E}."), and every
 * cost {@link costParameter} refuses.
 */
export const reconfigureRule: Rule<SlotIR> = rule("reconfigure", (span) => {
    const cost = costParameter(RECONFIGURE_HEAD, span);
    if (!cost.ok) return cost;
    return ok({
        kind: "reconfigure" as const,
        cost: cost.value,
        costText: span.slice(RECONFIGURE_HEAD.length),
    });
});

/**
 * CR 702.122a — "Crew N" means "Tap any number of other untapped creatures
 * you control with total power N or greater: This permanent becomes an
 * artifact creature until end of turn." Lowered through the catalogue's
 * `crewAbility` factory; the printed P/T it animates to is the card's own
 * (CR 301.7b), read by lowering.
 *
 * Refused: "Crew 0" (no printed card; a crew that taps nothing is a
 * different shape this grammar has no card for).
 */
export const crewRule: Rule<SlotIR> = rule("crew", (span) => {
    const match = CREW.exec(span);
    if (match === null) return fail('a crew line is "Crew N"', span);
    const count = Number(match[1]);
    if (count < 1) return fail("crew counts from 1", span);
    return ok({ kind: "crew" as const, count });
});

/**
 * CR 702.171a — "Saddle N" means "Tap any number of other untapped creatures
 * you control with total power N or greater: This permanent becomes saddled
 * until end of turn. Activate only as a sorcery." Lowered through the
 * catalogue's `saddleAbility` factory.
 *
 * Refused: "Saddle 0" (no printed card; a saddle that taps nothing is a
 * different shape this grammar has no card for).
 */
export const saddleRule: Rule<SlotIR> = rule("saddle", (span) => {
    const match = SADDLE.exec(span);
    if (match === null) return fail('a saddle line is "Saddle N"', span);
    const count = Number(match[1]);
    if (count < 1) return fail("saddle counts from 1", span);
    return ok({ kind: "saddle" as const, count });
});

/**
 * CR 702.49a — "Ninjutsu [cost]": an activated ability that functions only
 * while the card is in its owner's hand. Lowered through the catalogue's
 * `ninjutsuAbility` factory.
 *
 * Refused: commander ninjutsu (CR 702.49d, another head — this engine models
 * no command zone), every cost {@link costParameter} refuses.
 */
export const ninjutsuRule: Rule<SlotIR> = rule("ninjutsu", (span) => {
    const cost = costParameter(NINJUTSU_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "ninjutsu" as const, cost: cost.value });
});

/**
 * CR 702.53a — "Transmute [cost]" means "[Cost], Discard this card: Search
 * your library for a card with the same mana value as the discarded card,
 * reveal that card, and put it into your hand. Then shuffle your library.
 * Activate only as a sorcery." An activated ability that functions only in
 * the hand, lowered through the catalogue's `transmuteAbility` factory with
 * the card's own printed mana value (CR 202.3), read by lowering.
 *
 * Refused: a non-mana cost (no printed card), every cost
 * {@link costParameter} refuses.
 */
export const transmuteRule: Rule<SlotIR> = rule("transmute", (span) => {
    const cost = costParameter(TRANSMUTE_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "transmute" as const, cost: cost.value });
});

/**
 * CR 702.84a — "Unearth [cost]": an activated ability that functions while the
 * card is in a graveyard. Lowered through the catalogue's `unearthAbility`
 * factory.
 *
 * Refused: a non-mana cost ("Unearth—Pay eight {E}") and every other cost
 * {@link costParameter} refuses.
 */
export const unearthRule: Rule<SlotIR> = rule("unearth", (span) => {
    const cost = costParameter(UNEARTH_HEAD, span);
    if (!cost.ok) return cost;
    return ok({ kind: "unearth" as const, cost: cost.value });
});

/**
 * CR 702.175a — "Offspring [cost]" means "You may pay an additional [cost] as
 * you cast this spell" and "When this permanent enters, if its offspring cost
 * was paid, create a token that's a copy of it, except it's 1/1." Both halves
 * are lowered from this one line: the cost entry and its twin trigger.
 *
 * Refused: every cost {@link costParameter} refuses.
 */
export const offspringRule: Rule<SlotIR> = rule("offspring", (span) => {
    const cost = costParameter(OFFSPRING_HEAD, span);
    if (!cost.ok) return cost;
    return ok({
        kind: "offspring" as const,
        cost: cost.value,
        description: span,
    });
});

/**
 * CR 702.174a — "Gift a [something]": "As an additional cost to cast this
 * spell, you may choose an opponent" plus the second ability CR 702.174d–i
 * defines for the [something]. Both halves are lowered from this one line.
 *
 * Accepted: the four gifts this cluster's cards print — a card (CR 702.174e),
 * a Food (d), a tapped Fish (f), a Treasure (h). Refused: "Gift an extra turn"
 * and "Gift an Octopus" (the engine template delivers both; no golden fixture
 * reads them yet), and any [something] no CR subrule defines.
 */
const GIFT_ACCEPTED: ReadonlySet<GiftKind> = new Set<GiftKind>([
    "card",
    "food",
    "tapped-fish",
    "treasure",
]);

export const giftRule: Rule<SlotIR> = rule("gift", (span) => {
    if (!span.startsWith("Gift "))
        return fail('a gift line is "Gift a [something]"', span);
    const gift = giftKindOfLine(span);
    if (gift === null)
        return fail("a gift no CR 702.174 subrule defines", span);
    if (!GIFT_ACCEPTED.has(gift))
        return fail("a gift this grammar has no fixture for", span);
    return ok({ kind: "gift" as const, gift });
});

/**
 * The keyword line: a run of registry keywords, one `Enchant <descriptor>`,
 * one kicker or replicate line, or one cost-parameter keyword (cycling, typecycling, madness, plot,
 * foretell, miracle, harmonize, mayhem, splice, overload, morph, fading, mobilize, modular, affinity, firebending, hideaway, dredge, ward dashed cost, impending, suspend, warp, bestow, spectacle, web-slinging, equip,
 * reconfigure, crew,
 * saddle, ninjutsu, transmute, unearth, escape, offspring, gift). They are disjoint by construction — no registry keyword name
 * carries a trailing descriptor, cost or number, a bare "Enchant" names no
 * object, and each parameterised rule reads only its own head — and `oneOf`
 * enforces it rather than trusting it.
 */
export const keywordLineRule: Rule<SlotIR> = oneOf("keyword line", [
    keywordRunRule,
    map(protectionListRule, keywordsSlot),
    enchantRule,
    kickerRule,
    replicateRule,
    optionalCollectEvidenceRule,
    cyclingRule,
    typecyclingRule,
    madnessRule,
    plotRule,
    foretellRule,
    miracleRule,
    harmonizeRule,
    mayhemRule,
    spliceRule,
    overloadRule,
    morphRule,
    echoRule,
    cumulativeUpkeepRule,
    fadingRule,
    mobilizeRule,
    modularRule,
    affinityRule,
    firebendingRule,
    hideawayRule,
    dredgeRule,
    wardDashedCostRule,
    impendingRule,
    suspendRule,
    warpRule,
    bestowRule,
    spectacleRule,
    webSlingingRule,
    equipRule,
    reconfigureRule,
    crewRule,
    saddleRule,
    ninjutsuRule,
    transmuteRule,
    unearthRule,
    escapeRule,
    offspringRule,
    giftRule,
]);

/** Guard: keyword lines are only meaningful on an object with a text box. */
export const keywordLineSlot: Rule<SlotIR> = rule(
    KEYWORD_LINE_SLOT,
    (span, ctx) => keywordLineRule.run(span, ctx)
);
