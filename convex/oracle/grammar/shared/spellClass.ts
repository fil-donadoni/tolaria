/**
 * CR 109.2 + CR 601.2f — a class of spells named in Oracle text ("Goblin spells
 * you cast", "Artifact, instant, and sorcery spells"), read by the frames that
 * talk about one: the static cost modifier, the cast permission and the
 * floating "this turn" reduction.
 */

import { fail, ok, type RuleResult } from "../../rule";
import type { CompiledSpellFilter } from "../../../cards/compiledStatics";
import type { SpellFilter } from "../../../cards/filters";
import type { CardType, Color } from "../../../cards/types";
import { ENCHANTMENT_SUBTYPES, SPELL_SUBTYPES } from "./subtypes";
import { descriptorRule, type DescriptorIR } from "./targetFilter";

const SPELL_NOUN = " spells";

/**
 * The spell CLASSES a phrase names, as descriptor IR — one entry per
 * alternative, empty for the bare "spells".
 *
 * Shared by both frames that talk about a class of spells (the cost modifier
 * and the cast permission), because there is exactly one way to say it in
 * Oracle text and a second reader would be a second thing to drift. What the
 * two consumers do NOT share is the vocabulary they can honour: each keeps its
 * own field whitelist and its own projection below, fail-closed, because the
 * shapes they lower to are different (`CompiledSpellFilter` has no mana-value
 * field; `EffectCardFilter` has one and no `controller`).
 *
 * Reading "<x> spells" as "<x> cards" is not a trick: CR 109.2 — a spell is a
 * CARD on the stack, and "card" is the descriptor grammar's noun for an object
 * outside the battlefield, carrying exactly the vocabulary a spell has (types,
 * subtypes, colours, mana value) and none of the vocabulary it does not
 * (tapped, attacking). The noun is replaced IN PLACE rather than stripped off
 * the end, so a trailing qualifier survives: "creature spells with mana value
 * 3 or less" is a class phrase, not a class phrase with a tail nobody read —
 * the dropped-trailing-filter defect this grammar exists to refuse.
 *
 * A UNION is read as several alternatives ("creature and enchantment spells",
 * "Dragon spells and artifact spells"). Whether a union is expressible at all
 * is the consumer's question, not this one's.
 *
 * An enchantment or spell type on its own ("Aura spells", "Arcane spells", CR
 * 205.3h / 205.3k) is read HERE: the descriptor refuses it as the noun of a
 * permanent, but a spell carries it like any other subtype.
 */
export function readSpellClasses(
    span: string
): RuleResult<readonly DescriptorIR[]> {
    if (span.toLowerCase() === "spells") return ok([]);
    // A list of three prints a serial comma ("Artifact, instant, and sorcery
    // spells"); a bare comma with no ", and " is no list and stays refused by
    // the descriptor.
    const parts = span.includes(", and ")
        ? span.split(/, and |, /)
        : span.split(" and ");
    if (!parts[parts.length - 1]!.includes(SPELL_NOUN))
        return fail(`"${span}" does not describe a class of spells`, span);
    const classes: DescriptorIR[] = [];
    for (const part of parts) {
        const at = part.indexOf(SPELL_NOUN);
        const word = at === -1 ? part : part.slice(0, at);
        const whole = at === -1 || at + SPELL_NOUN.length === part.length;
        if (
            whole &&
            (ENCHANTMENT_SUBTYPES.has(word) || SPELL_SUBTYPES.has(word))
        ) {
            classes.push({ subtypes: [word], card: true, plural: true });
            continue;
        }
        const asCards =
            at === -1
                ? `${part} cards`
                : `${part.slice(0, at)} cards${part.slice(at + SPELL_NOUN.length)}`;
        const descriptor = descriptorRule.run(asCards, undefined);
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural !== true)
            return fail(
                `"${part}" does not name a CLASS of spells (CR 109.2)`,
                part
            );
        classes.push(descriptor.value);
    }
    return ok(classes);
}

/**
 * Read the head of a cost-modifier sentence into a spell filter (CR 601.2f).
 *
 * "Goblin spells you cast" → `{ subtypes: ["Goblin"], controller: "you" }`. A
 * bare "Spells" carries no filter at all and is accepted as the empty one: a
 * modifier that taxes every spell is a real card ("Spells cost {1} more to
 * cast"), which is why the "matches everything" refusal below applies only to
 * a phrase that NAMED a class and then projected to nothing.
 *
 * "Each spell you cast that's red or green" is the same class with its two
 * colours behind the noun (CR 105.2: a spell of both is one spell, matched
 * once). Its verb is singular, which is the caller's to check
 * ({@link isEachSpell}).
 */
export function readSpellFilter(span: string): RuleResult<CompiledSpellFilter> {
    const each = span.match(EACH_SPELL_OF_TWO_COLORS);
    let head = each === null ? span : `${each[1]!} spells you cast`;
    let controller: "you" | "opponents" | undefined;
    if (head.endsWith(" you cast")) {
        controller = "you";
        head = head.slice(0, -" you cast".length);
    } else if (head.endsWith(" your opponents cast")) {
        controller = "opponents";
        head = head.slice(0, -" your opponents cast".length);
    }
    const withController = <T extends CompiledSpellFilter>(f: T): T =>
        controller === undefined ? f : { ...f, controller };

    const classes = readSpellClasses(head);
    if (!classes.ok) return classes;
    if (classes.value.length === 0) return ok(withController({}));
    const filters: CompiledSpellFilter[] = [];
    for (const value of classes.value) {
        const filter = classFilter(value, span);
        if (!filter.ok) return filter;
        filters.push(filter.value);
    }
    const union = unionOnOneField(filters);
    if (union === null)
        return fail(
            "a UNION of spell classes that differ on two axes is not expressible (CR 601.2f)",
            span
        );
    return ok(withController(union));
}

/** "Each spell you cast that's red or green": two colour words, "or" only —
 *  "red and green" would be the spells of BOTH colours. */
const EACH_SPELL_OF_TWO_COLORS =
    /^Each spell you cast that's ((?:white|blue|black|red|green) or (?:white|blue|black|red|green))$/;

/** Whether the class phrase takes a singular verb ("each spell … costs"). */
export function isEachSpell(span: string): boolean {
    return span.startsWith("Each spell ");
}

/** The fields {@link CompiledSpellFilter} can say about one class. */
const FILTER_FIELDS = ["types", "subtypes", "colors", "excludeTypes"] as const;

/** One class as a filter, or the reason it has none. */
function classFilter(
    value: DescriptorIR,
    span: string
): RuleResult<CompiledSpellFilter> {
    for (const [field, present] of Object.entries(value)) {
        if (present === undefined) continue;
        if ([...FILTER_FIELDS, "card", "plural"].some((read) => read === field))
            continue;
        return fail(
            `"${field}" is not expressible as a spell filter (CR 601.2f)`,
            field
        );
    }
    // `spellMatches` reads each list as any-of, so two types stacked on one
    // noun ("artifact creature spells") have no encoding: they are BOTH.
    if ((value.types?.length ?? 0) > 1 || (value.subtypes?.length ?? 0) > 1)
        return fail(
            "stacked spell types are an intersection the filter cannot express",
            span
        );
    const filter: CompiledSpellFilter = {
        ...(value.types !== undefined ? { types: [...value.types] } : {}),
        ...(value.subtypes !== undefined
            ? { subtypes: [...value.subtypes] }
            : {}),
        ...(value.colors !== undefined ? { colors: [...value.colors] } : {}),
        ...(value.excludeTypes !== undefined
            ? { excludeTypes: [...value.excludeTypes] }
            : {}),
    };
    return Object.keys(filter).length === 0
        ? fail("spell filter matches everything", span)
        : ok(filter);
}

/**
 * The union of several classes as ONE filter, or `null`. The filter ANDs its
 * fields and reads each list as any-of, so a union is expressible exactly when
 * the classes agree on every field but one ("red creature spells and green
 * creature spells"): that field's lists are joined. `excludeTypes` is none-of,
 * so a union never joins it.
 */
function unionOnOneField(
    filters: readonly CompiledSpellFilter[]
): CompiledSpellFilter | null {
    const [first, ...rest] = filters;
    if (first === undefined) return null;
    if (rest.length === 0) return first;
    const differing = FILTER_FIELDS.filter((field) =>
        rest.some(
            (f) => JSON.stringify(f[field]) !== JSON.stringify(first[field])
        )
    );
    const [field, ...others] = differing;
    if (field === undefined || others.length > 0) return null;
    if (field === "excludeTypes" || filters.some((f) => f[field] === undefined))
        return null;
    return { ...first, [field]: filters.flatMap((f) => [...f[field]!]) };
}

/** The ONE card type a class names when it names nothing else ("artifact"). */
export function bareCardType(value: DescriptorIR): CardType | undefined {
    for (const [field, present] of Object.entries(value)) {
        if (present === undefined) continue;
        if (!["types", "card", "plural"].includes(field)) return undefined;
    }
    return value.types?.length === 1 ? value.types[0] : undefined;
}

/** CR 105.1 — the five colours, the set "colorless" has none of. */
const FIVE_COLORS: readonly Color[] = ["W", "U", "B", "R", "G"];

/**
 * CR 105.2b + CR 105.2c — the colour ADJECTIVES that name no one of the five
 * colours: "colorless" is none of them (`excludeColors` over all five, a
 * colourless spell having no colour to exclude) and "multicolored" is two or
 * more (a count bound, never an any-of over the five). Shared by every reader
 * that narrows a single object by colour — the cast head's spell class here
 * and the trigger subject's permanent (`triggerSubject.ts`) — so "colorless"
 * means one thing wherever a head prints it.
 */
export function readColourAdjective(
    word: string
): { excludeColors: Color[] } | { colorCountAtLeast: number } | null {
    if (word === "colorless") return { excludeColors: [...FIVE_COLORS] };
    if (word === "multicolored") return { colorCountAtLeast: 2 };
    return null;
}

/** CR 202.3e — "with mana value N or greater|less", last in the class. */
const CAST_MANA_VALUE_BOUND = / with mana value (\d+) or (greater|less)$/;

/**
 * CR 109.2b + CR 603.2 — the spell a cast trigger head names, "<class> spell
 * [with mana value N or greater|less]", read into the `SpellFilter` the cast
 * event is matched against. The class is the descriptor's
 * ({@link readSpellClasses}), projected through the cast head's own field
 * whitelist: one card type (CR 205.2a) or its negative ("noncreature"), one
 * subtype (CR 205.3), colour words or their negative (CR 105.2), "colorless"
 * / "multicolored" ({@link readColourAdjective}). Two classes joined by "or"
 * ("Spirit or Arcane", "artifact or creature") are either: one list where
 * both name the same field, else `any` over the two (CR 603.2 — the event
 * matches if the spell is one of them). Every other word — "historic",
 * "legendary", "kicked", a supertype, a second "or" — refuses the head, so a
 * narrowing nobody reads is never dropped (ADR 0105 § 2).
 */
export function readCastSpellFilter(phrase: string): RuleResult<SpellFilter> {
    let rest = phrase;
    let bound: SpellFilter = {};
    const mv = CAST_MANA_VALUE_BOUND.exec(rest);
    if (mv !== null) {
        rest = rest.slice(0, mv.index);
        const n = Number(mv[1]);
        bound =
            mv[2] === "greater"
                ? { manaValueAtLeast: n }
                : { manaValueAtMost: n };
    }
    if (rest === "spell") return finishCastFilter({}, bound, phrase);
    if (!rest.endsWith(" spell"))
        return fail(`"${phrase}" does not name a spell`, phrase);
    rest = rest.slice(0, -" spell".length);

    const firstSpace = rest.indexOf(" ");
    const leading = readColourAdjective(
        firstSpace === -1 ? rest : rest.slice(0, firstSpace)
    );
    if (leading !== null) {
        if (firstSpace === -1) return finishCastFilter(leading, bound, phrase);
        rest = rest.slice(firstSpace + 1);
    }
    const halves = rest.split(" or ");
    if (halves.length > 2)
        return fail('three classes joined by "or" are not read', phrase);
    const filters: SpellFilter[] = [];
    for (const half of halves) {
        const one = castClassFilter(half, phrase);
        if (!one.ok) return one;
        filters.push(one.value);
    }
    // A noun after the last class ("Beast or Bird creature spell", "red
    // instant or sorcery spell") narrows BOTH classes, but the halves are read
    // apart, so it would land on one of them only: an "or" half narrowing on
    // two fields is refused.
    if (filters.length === 2 && filters.some((f) => Object.keys(f).length > 1))
        return fail('a shared noun behind an "or" is not distributed', phrase);
    const union = filters.length === 1 ? filters[0]! : orOfTwo(filters);
    if (
        leading !== null &&
        (union.colors !== undefined ||
            union.excludeColors !== undefined ||
            union.any !== undefined)
    )
        return fail("a colour adjective beside a second colour", phrase);
    return finishCastFilter({ ...(leading ?? {}), ...union }, bound, phrase);
}

/** The filter with its mana-value bound, or a refusal when nothing narrows. */
function finishCastFilter(
    filter: SpellFilter,
    bound: SpellFilter,
    phrase: string
): RuleResult<SpellFilter> {
    const whole = { ...filter, ...bound };
    return Object.keys(whole).length === 0
        ? fail("a bare spell is the unnarrowed cast head's", phrase)
        : ok(whole);
}

/** The fields a cast head's class may set (`matchesSpellFilter`). */
const CAST_CLASS_FIELDS = new Set([
    "types",
    "subtypes",
    "colors",
    "excludeTypes",
    "excludeColors",
    "multicolored",
    "card",
    "plural",
]);

/** One class word (no "or") as a spell filter. */
function castClassFilter(
    words: string,
    phrase: string
): RuleResult<SpellFilter> {
    const classes = readSpellClasses(`${words} spells`);
    if (!classes.ok) return classes;
    if (classes.value.length !== 1)
        return fail(`"${words}" is not one class of spells`, phrase);
    const value = classes.value[0]!;
    for (const [field, present] of Object.entries(value))
        if (present !== undefined && !CAST_CLASS_FIELDS.has(field))
            return fail(
                `"${field}" is not expressible on a cast head (CR 603.2)`,
                phrase
            );
    // `matchesSpellFilter` reads each list as any-of, so two types stacked on
    // one noun ("artifact creature spell") are an intersection it cannot say.
    if ((value.types?.length ?? 0) > 1 || (value.subtypes?.length ?? 0) > 1)
        return fail("stacked spell types are an intersection", phrase);
    // CR 716.3a — an Adventure is cast with only its alternative
    // characteristics; nothing pins that the cast event carries them, so the
    // word is refused.
    if (value.subtypes?.includes("Adventure") === true)
        return fail(
            "an Adventure spell's characteristics are not read",
            phrase
        );
    const filter: SpellFilter = {
        ...(value.types !== undefined ? { types: [...value.types] } : {}),
        ...(value.excludeTypes !== undefined
            ? { excludeTypes: [...value.excludeTypes] }
            : {}),
        ...(value.subtypes !== undefined
            ? { subtypes: [...value.subtypes] }
            : {}),
        ...(value.colors !== undefined ? { colors: [...value.colors] } : {}),
        ...(value.excludeColors !== undefined
            ? { excludeColors: [...value.excludeColors] }
            : {}),
        ...(value.multicolored === true ? { colorCountAtLeast: 2 } : {}),
    };
    return Object.keys(filter).length === 0
        ? fail(`"${words}" narrows nothing`, phrase)
        : ok(filter);
}

/** CR 603.2 — two classes, either: one any-of list when both set the same
 *  single list field, else `any` over the pair. */
function orOfTwo(filters: readonly SpellFilter[]): SpellFilter {
    const [a, b] = filters as [SpellFilter, SpellFilter];
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    const field = keysA[0] as "types" | "subtypes" | "colors" | undefined;
    if (
        keysA.length === 1 &&
        keysB.length === 1 &&
        field === keysB[0] &&
        (field === "types" || field === "subtypes" || field === "colors")
    )
        return {
            [field]: [
                ...(a[field] as readonly string[]),
                ...(b[field] as readonly string[]),
            ],
        } as SpellFilter;
    return { any: [a, b] };
}
