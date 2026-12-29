/**
 * CR 109.2 + CR 601.2f — a class of spells named in Oracle text ("Goblin spells
 * you cast", "Artifact, instant, and sorcery spells"), read by the frames that
 * talk about one: the static cost modifier, the cast permission and the
 * floating "this turn" reduction.
 */

import { fail, ok, type RuleResult } from "../../rule";
import type { CompiledSpellFilter } from "../../../cards/compiledStatics";
import type { CardType } from "../../../cards/types";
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
