/**
 * Static clauses that let a player cast a CLASS of spells from a zone other
 * than the hand (CR 601.3): the top of the library, and the graveyard at the
 * price of life.
 */

import { fail, ok, pattern, type Rule, type RuleResult } from "../../rule";
import type { SpellFilter } from "../../../cards/filters";
import {
    PERMANENT_TYPES,
    type CardType,
    type GraveyardPlayPermission,
} from "../../../cards/types";
import { bareCardType, readSpellClasses } from "./spellClass";
import type { StaticClauseIR } from "./staticClause";
import type { DescriptorIR } from "./targetFilter";

// ── The class of spells, as the library permission's filter ────────────────

/** The descriptor fields a class may name; every other one is refused by name,
 *  because dropping it would widen the permission. */
const CLASS_FIELDS: ReadonlySet<string> = new Set([
    "types",
    "subtypes",
    "excludeTypes",
    "card",
    "plural",
]);

/** CR 202.3 — "spells with mana value N or greater", the whole phrase. */
const MANA_VALUE_FLOOR = /^spells with mana value (\d+) or greater$/;

const one = <T>(values: readonly T[]): T | T[] =>
    values.length === 1 ? values[0]! : [...values];

/** One class. `SpellFilter` reads a list as ANY of it, while two adjectives on
 *  one noun mean BOTH ("artifact creature spells"), so a class naming two card
 *  types or two subtypes is refused. */
function classFilter(value: DescriptorIR): RuleResult<SpellFilter> {
    for (const [field, present] of Object.entries(value))
        if (present !== undefined && !CLASS_FIELDS.has(field))
            return fail(
                `"${field}" is not expressible as a library cast permission's filter (CR 601.3)`,
                field
            );
    if ((value.types?.length ?? 0) > 1 || (value.subtypes?.length ?? 0) > 1)
        return fail(
            "a class naming two types at once is not a union (CR 205.2a)",
            JSON.stringify(value)
        );
    const filter: SpellFilter = {
        ...(value.types ? { types: one(value.types) } : {}),
        ...(value.subtypes ? { subtypes: one(value.subtypes) } : {}),
        ...(value.excludeTypes
            ? { excludeTypes: one(value.excludeTypes) }
            : {}),
    };
    return Object.keys(filter).length === 0
        ? fail("a spell class that names nothing", "filter")
        : ok(filter);
}

/** The whole phrase. A union on ONE axis is that axis' own list; a union
 *  across axes ("Spider spells and noncreature spells") is `any`. */
function readLibraryTopFilter(span: string): RuleResult<SpellFilter> {
    const floor = MANA_VALUE_FLOOR.exec(span);
    if (floor) return ok({ manaValueAtLeast: Number(floor[1]) });
    const classes = readSpellClasses(span);
    if (!classes.ok) return classes;
    if (classes.value.length === 0)
        return fail("a permission over every spell names no class", span);
    const filters: SpellFilter[] = [];
    for (const value of classes.value) {
        const filter = classFilter(value);
        if (!filter.ok) return filter;
        filters.push(filter.value);
    }
    if (filters.length === 1) return ok(filters[0]!);
    for (const axis of ["types", "subtypes"] as const)
        if (filters.every((f) => Object.keys(f).join() === axis))
            return ok({ [axis]: filters.map((f) => f[axis]) } as SpellFilter);
    return ok({ any: filters });
}

// ── Frame: cast spells from the top of the library ─────────────────────────

/**
 * "You may [play lands and ]cast <class> spells from the top of your library."
 * (Future Sight, Glarb, Conspicuous Snoop, Melek.) CR 601.3: a player can begin
 * to cast a spell only if a rule or effect allows it, and this one allows it
 * for the top card; CR 305.1: the same permission for a land play. The
 * land-only wording (Courser of Kruphix) and every rider behind the sentence
 * (Bolas's Citadel's life, Elsha's flash) differ from the anchored text.
 */
const FROM_LIBRARY_TOP =
    /^You may (play lands and )?cast (.+) from the top of your library$/;

export const playFromLibraryTopRule: Rule<StaticClauseIR> = pattern(
    "play from library top",
    FROM_LIBRARY_TOP,
    (match): RuleResult<StaticClauseIR> => {
        const lands = match[1] !== undefined;
        if (lands && match[2] === "spells")
            return ok({ kind: "play-from-library-top" as const });
        const filter = readLibraryTopFilter(match[2]!);
        if (!filter.ok) return filter;
        return ok({
            kind: "play-from-library-top" as const,
            ...(lands ? {} : { spellsOnly: true as const }),
            spellFilter: filter.value,
        });
    }
);

// ── Frame: cast spells from the graveyard by paying life ───────────────────

/**
 * "[During your turn, ]you may cast <card type> spells from your graveyard by
 * paying N life in addition to [paying ]their other costs[. If you cast a
 * spell this way, that <card type> enters with a finality counter on it]."
 * (Festival of Embers, Noctis.) CR 601.2b — the life is an additional cost of
 * the cast (CR 119.4), and the permission lives in the engine's one graveyard
 * play permission record (ADR 0093). Its classes are bare card types, the
 * record's only class axis; a cost other than life, and the once-per-turn
 * wordings, stay refused.
 */
const FROM_GRAVEYARD_FOR_LIFE =
    /^(During your turn, you|You) may cast (.+) from your graveyard by paying ([1-9]\d*) life in addition to (?:paying )?their other costs(?:\. If you cast a spell this way, that (\w+) enters with a finality counter on it)?$/;

export const graveyardCastForLifeRule: Rule<StaticClauseIR> = pattern(
    "graveyard cast for life",
    FROM_GRAVEYARD_FOR_LIFE,
    (match): RuleResult<StaticClauseIR> => {
        const classes = readSpellClasses(match[2]!);
        if (!classes.ok) return classes;
        const cardTypes: CardType[] = [];
        for (const value of classes.value) {
            const type = bareCardType(value);
            if (type === undefined)
                return fail(
                    "a graveyard cast permission's class is a card type (CR 205.2a)",
                    match[2]!
                );
            cardTypes.push(type);
        }
        if (cardTypes.length === 0)
            return fail(
                "a graveyard cast permission over every spell is not read",
                match[2]!
            );
        // CR 122.1h — the rider names the permanent the spell becomes.
        if (
            match[4] !== undefined &&
            (cardTypes.length !== 1 ||
                cardTypes[0]!.toLowerCase() !== match[4] ||
                !PERMANENT_TYPES.some((type) => type === cardTypes[0]))
        )
            return fail(
                "the finality rider does not name the class the permission casts",
                match[4]
            );
        const permission: GraveyardPlayPermission = {
            actions: ["cast"],
            cardTypes,
            ...(match[1] === "You" ? {} : { yourTurnOnly: true }),
            additionalLife: Number(match[3]),
            ...(match[4] !== undefined
                ? { entersWithCounter: "finality" }
                : {}),
        };
        return ok({ kind: "graveyard-cast" as const, permission });
    }
);
