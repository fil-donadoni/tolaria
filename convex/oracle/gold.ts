/**
 * The gold round-trip harness.
 *
 * The 2,026 hand-written cards are the compiler's oracle in the other sense of
 * the word: each one is a known-good answer to "what does this Oracle text
 * mean?", written by a human against the CR. Compiling a card's OWN text and
 * comparing the result to the hand-written definition is the only measurement
 * that can distinguish "the grammar parsed it" from "the grammar parsed it
 * CORRECTLY" — and it is precisely the measurement the competitor never took,
 * which is how 88% "supported" and ~4,700 silent misparses coexist (PRD #2693).
 *
 * ── Precision is the gate; recall is a number ──────────────────────────────
 *
 * PRECISION = of the gold cards the compiler ACCEPTED (emitted a definition
 * for), how many match. This is gated at 100%, for every bucket, always. A
 * wrong accepted card is the defect this whole project is organised around;
 * one is too many.
 *
 * RECALL = of the gold cards in a bucket, how many the compiler accepted. This
 * is REPORTED and never gated. Grammar v0 refuses far more than it accepts by
 * design, and a recall gate would create pressure to accept doubtful cards —
 * exactly the wrong incentive.
 *
 * ── What is compared, and why not everything ───────────────────────────────
 *
 * Only the BEHAVIOURAL projection (below). `manaCost`, `types`, `power` and so
 * on are read from Scryfall's structured fields, not from rules text: no
 * grammar is involved, so comparing them would measure the fixture rather than
 * the compiler. `aiValue`/`aiCombatHint`/`aiEffects` are hand-tuned Bot hints
 * with no Oracle text behind them at all. Everything else — every ability,
 * effect, static effect, target requirement, replacement, cost rider — is
 * compared, and a compiler that INVENTED a behavioural field would fail here
 * just as loudly as one that dropped a keyword.
 */

import { expandDefinition } from "../cards/registry";
import type {
    CardBackFace,
    CardDefinition,
    CaseSectionsDefinition,
    ExpandedCardDefinition,
    GameEventType,
    InsetSpell,
    SplitHalf,
    TriggeredAbility,
} from "../cards/types";
import type { TriggerHead } from "../cards/compiledTriggers";
import {
    compileCard,
    compileCardLines,
    MODAL_DFC_LAYOUT,
    oracleLayoutForInsetKind,
    TRANSFORM_LAYOUT,
    CASE_LAYOUT,
    CLASS_LAYOUT,
} from "./compile";
import { canonicaliseShorthands, sortKeys } from "./gates";
import { printManaCost } from "./manaCost";
import { MELD_LAYOUT } from "./meldPairs";
import { normalizeOracleText } from "./normalize";
import { groupLines } from "./grammar/lineGroups";
import type {
    CompiledDefinition,
    CompileOutcome,
    OracleCard,
    OracleFace,
} from "./types";

export { printManaCost };

/** Fields with no rules text behind them — see the header. */
export const PASSTHROUGH_KEYS: ReadonlySet<string> = new Set([
    "id",
    "name",
    "rarity",
    "manaCost",
    "types",
    "subtypes",
    "supertypes",
    "power",
    "toughness",
    "loyalty",
    "oracleText",
    "imagePrintId",
    "imagePrintFace",
    "aiValue",
    "aiCombatHint",
    "aiEffects",
    "offBattlefieldCharacteristics",
]);

/**
 * Per-ability keys excluded from the comparison.
 *
 * `oracleText` on an ability is a DISPLAY string: the catalogue stores the
 * printing's wording ("Sacrifice Black Lotus") while Scryfall's current Oracle
 * says something else ("Sacrifice this artifact"), and neither is more correct
 * than the other. `id` is an engine-internal handle. Both are compared nowhere
 * and asserted nowhere else, so this exclusion is stated rather than assumed.
 */
const ABILITY_DISPLAY_KEYS: ReadonlySet<string> = new Set([
    "oracleText",
    "id",
    // CR 700.2 — a MODE's picker label, by the same argument. The catalogue
    // writes a human's shortened phrasing ("Counter target blue spell") where
    // the compiler can only offer the bullet as printed ("Counter target spell
    // if it's blue"); neither is more correct, and `ModeOption.label` is
    // display-only — no engine path reads it. Only modes carry the field, so
    // adding it here scopes itself.
    "label",
]);

/**
 * Dead-field elision on a FIXED-OUTPUT mana ability.
 *
 * Several hand-written mana abilities carry BOTH `manaProduced` and a legacy
 * `effect: (ctx) => ctx.addMana(...)` closure. `convex/gre/effects/validate.ts`
 * (the token mana-ability validator) states the engine's rule outright: a mana
 * authority recognises a mana ability by its DESCRIPTOR — `!useStack &&
 * (manaProduced | manaChoices | manaColorSource | getManaChoices)` — and "never
 * by reading an `effects` body, which a fixed-output mana ability does not
 * execute at all (the mana is deposited structurally from this field)".
 *
 * The closure on such an ability is therefore dead code, and a compiled ability
 * that omits it is not missing behaviour. The elision is deliberately as narrow
 * as that claim: descriptor present, no Effect Script, `useStack` false. Any
 * other closure anywhere in a definition shows up as `"[closure]"` and fails
 * the comparison, which is what should happen.
 */
function isDeadManaAbilityClosure(ability: Record<string, unknown>): boolean {
    return (
        ability.useStack === false &&
        ability.effects === undefined &&
        (ability.manaProduced !== undefined ||
            ability.manaChoices !== undefined)
    );
}

const ABILITY_ARRAY_KEYS: ReadonlySet<string> = new Set([
    "activatedAbilities",
    "triggeredAbilities",
    "grantTemplates",
    "triggeredGrantTemplates",
    // CR 700.2 — a modal spell's modes carry the same display-vs-behaviour
    // split an ability does: `id` is an engine handle and `label`/`oracleText`
    // are strings a picker renders, while `effects` and `targetRequirement`
    // are the behaviour this harness exists to compare.
    "modes",
]);

export type GoldBucket =
    | "vanilla"
    | "keyword-only"
    | "mana-ability"
    | "activated"
    | "triggered"
    | "static"
    | "spell"
    | "other";

/**
 * `effect: "<shorthand>"` is a CLOSURE reached by name.
 *
 * `cards/effectRegistry.ts` maps the shorthand to a `ResolveFn`, so a card
 * authoring its behaviour this way is in exactly the position `GoldIncomparable`
 * describes for `resolve()`: an Effect Script and a closure are not comparable
 * in either direction. The only thing that kept these cards out of that bucket
 * was a representation accident — the projection sees the registry KEY, a
 * string, where a `resolve()` body is a function `sortKeys` already renders as
 * the sentinel.
 *
 * `CompiledDefinition` omits `effect` by construction (`oracle/types.ts`), so
 * the compiled side can never carry one: a gold card that does is saying "my
 * behaviour lives in a closure", and rendering it as one says so to the
 * comparison too.
 *
 * Six cards once printed `effect: "destroy-target"`. Five (Disenchant, Ice
 * Storm, Shatter, Sinkhole, Stone Rain) agreed with the compiler on everything
 * else and were counted `incomparable`; the sixth, Desert Twister, did NOT
 * (issue #3073), and was a mismatch — see `BODY_KEYS`, which is what keeps
 * the sentinel from exempting a card's comparable fields along with its body.
 */
const CLOSURE_VALUED_KEYS: ReadonlySet<string> = new Set(["effect"]);

/**
 * Static-effect arrays, and the ONE display key their elements carry.
 *
 * Narrower than {@link ABILITY_DISPLAY_KEYS} in exactly the place that
 * matters: `id` is NOT here. ADR 0114 §4 — the comparator never folds a field
 * the engine reads to DECIDE — and a `cast-permission`'s id is read twice
 * (the cross-battlefield dedupe in `gre/castPermissions.ts`, and the
 * `alternativeCostId` the cast mutation resolves). It stays compared.
 *
 * `label` is the opposite kind of field, and it is the SAME field the modes'
 * `label` row above describes: UI copy the catalogue writes ("Cast with
 * Aluren") in place of the printed paragraph. Issue #3284 split it out of
 * `oracleText` precisely because one field was doing two jobs; comparing it
 * would make Guard C unsatisfiable for every card whose author writes one,
 * since no grammar can derive an author's copy. `oracleText` beside it is
 * card data and IS compared — the compiler emits the sentence it read.
 *
 * `cast-permission` is the only static kind carrying either field, so the
 * entry scopes itself exactly as the modes' `label` does (issue #3268).
 */
const STATIC_ARRAY_KEYS: ReadonlySet<string> = new Set([
    "staticEffects",
    "compiledStaticEffects",
]);
const STATIC_DISPLAY_KEYS: ReadonlySet<string> = new Set(["label"]);

/**
 * How a projection reads a triggered ability's firing test (ADR 0182 §2).
 *
 * `heads: true` — an ability that carries its Trigger Head (and condition)
 * is compared by them: every function on it but `resolve` was DERIVED from
 * that data by the expander — the functions inside its `factoryHead`
 * included — so the head stands for `matches` and for the condition
 * closures, and two abilities differing only in scope differ here. An
 * ability with no head keeps its closures, rendered as the sentinel.
 *
 * `heads: false` (the default) — the head and condition are dropped and the
 * closures kept, which is the projection as it stood before abilities kept
 * their heads. `roundTripCard` takes it when the HAND-WRITTEN side carries no
 * head at all: its triggers are factory calls whose closures render as the
 * sentinel, so comparing the compiled twin's heads against them would report
 * an authoring form as a behavioural difference. What such a factory call
 * closed over is still compared — as its `factoryHead`, see
 * {@link factoryHeadsDiffer}.
 */
export interface ProjectionOptions {
    readonly heads?: boolean;
}

/** Whether `value` is an expanded `TriggeredAbility` — the only object a
 *  definition holds with a `matches` function or a kept head beside one. */
function isTriggeredAbilityRecord(record: Record<string, unknown>): boolean {
    return typeof record.matches === "function";
}

/** `record` without its function-valued keys. */
function withoutFunctions(record: unknown): unknown {
    if (record === null || typeof record !== "object") return record;
    return Object.fromEntries(
        Object.entries(record).filter(([, v]) => typeof v !== "function")
    );
}

/**
 * Every expanded triggered ability under `value`, folded per
 * {@link ProjectionOptions}. Walks the whole definition, because a trigger
 * sits in more places than `triggeredAbilities`: grant templates, Class bars,
 * station thresholds, a back face.
 */
function foldTriggerHeads(value: unknown, heads: boolean): unknown {
    if (Array.isArray(value))
        return value.map((v) => foldTriggerHeads(v, heads));
    if (value === null || typeof value !== "object") return value;
    const record = value as Record<string, unknown>;
    const ability = isTriggeredAbilityRecord(record);
    const headed = ability && heads && record.head !== undefined;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(record)) {
        if (ability && !heads && (key === "head" || key === "headCondition"))
            continue;
        // ADR 0182 §4 — `resolve` and the narrowing predicate are the
        // declared escapes a head does not describe, so they stay and render
        // as the sentinel; every other function here was built from the head.
        if (
            headed &&
            typeof inner === "function" &&
            key !== "resolve" &&
            key !== "headNarrow"
        )
            continue;
        if (headed && key === "factoryHead") {
            out[key] = foldTriggerHeads(withoutFunctions(inner), heads);
            continue;
        }
        out[key] =
            typeof inner === "function"
                ? inner
                : foldTriggerHeads(inner, heads);
    }
    return out;
}

/**
 * Whether two projections hold a trigger, at the same place, whose factories
 * were given different heads (ADR 0182 §2) — a `factoryHead` each, stamped by
 * `withFactoryHead`, that differ.
 *
 * A factory-built trigger projects its `matches` as the closure sentinel, so
 * a card holding one would otherwise read `incomparable` whatever else
 * differed — and a hand-written trigger watching "any other creature" beside
 * a twin watching "another creature you control" was exactly that. The head
 * is data on both sides: when the two differ, and neither holds a function
 * the author passed the factory, the card is a `mismatch` whatever closure
 * sits beside them. Only aligned pairs are read — the same
 * key, the same array index — and a trigger with no `factoryHead` on either
 * side (a raw `matches`) proves nothing here.
 */
export function factoryHeadsDiffer(
    expected: unknown,
    actual: unknown
): boolean {
    if (Array.isArray(expected) && Array.isArray(actual)) {
        const n = Math.min(expected.length, actual.length);
        for (let i = 0; i < n; i++)
            if (factoryHeadsDiffer(expected[i], actual[i])) return true;
        return false;
    }
    if (
        expected === null ||
        actual === null ||
        typeof expected !== "object" ||
        typeof actual !== "object" ||
        Array.isArray(expected) ||
        Array.isArray(actual)
    )
        return false;
    const e = expected as Record<string, unknown>;
    const a = actual as Record<string, unknown>;
    if (
        e.factoryHead !== undefined &&
        a.factoryHead !== undefined &&
        e.event === a.event
    ) {
        const eHead = JSON.stringify(e.factoryHead);
        const aHead = JSON.stringify(a.factoryHead);
        // ADR 0182 §4 — a function argument (a `condition`, a narrowing
        // predicate) may narrow a broader head to the other side's tighter
        // one ("any" permanent tapped, narrowed to the enchanted one): two
        // heads prove a difference only when neither carries one.
        if (
            eHead !== aHead &&
            !eHead.includes(CLOSURE_SENTINEL) &&
            !aHead.includes(CLOSURE_SENTINEL)
        )
            return true;
    }
    return Object.keys(e).some(
        (key) => key in a && factoryHeadsDiffer(e[key], a[key])
    );
}

/** Whether any triggered ability of `definition` carries its head — the
 *  switch {@link roundTripCard} reads to pick {@link ProjectionOptions}. */
export function carriesTriggerHeads(value: unknown): boolean {
    if (Array.isArray(value)) return value.some(carriesTriggerHeads);
    if (value === null || typeof value !== "object") return false;
    const record = value as Record<string, unknown>;
    if (isTriggeredAbilityRecord(record) && record.head !== undefined)
        return true;
    return Object.values(record).some(
        (inner) => typeof inner === "object" && carriesTriggerHeads(inner)
    );
}

/** Behavioural projection: everything the GRAMMAR is responsible for. */
export function behaviouralProjection(
    raw: CardDefinition | CompiledDefinition,
    options: ProjectionOptions = {}
): Record<string, unknown> {
    const heads = options.heads === true;
    const definition = foldTriggerHeads(raw, heads) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(definition)) {
        if (PASSTHROUGH_KEYS.has(key) || value === undefined) continue;
        if (CLOSURE_VALUED_KEYS.has(key)) {
            out[key] = sortKeys(() => undefined);
            continue;
        }
        // CR 717.2 — a bar's section holds the same ability arrays a card does,
        // so its ids and display strings fold the same way.
        if (
            (key === "classLevelBars" || key === "stationThresholds") &&
            Array.isArray(value)
        ) {
            out[key] = value.map((bar) =>
                behaviouralProjection(bar as CardDefinition, options)
            );
            continue;
        }
        // CR 720.3 — a Case's sections: the condition, and the "Solved" arrays
        // folded as a bar's are. The printed "To solve" line is display text.
        if (key === "caseSections" && definition.caseSections !== undefined) {
            const { toSolve, solved } =
                definition.caseSections as CaseSectionsDefinition;
            out[key] = {
                toSolve: sortKeys(toSolve.condition),
                solved: behaviouralProjection(
                    solved as CardDefinition,
                    options
                ),
            };
            continue;
        }
        // A back face's `imagePrintId` is ART, as the card's own is (a
        // PASSTHROUGH key): it names the Scryfall print to draw (for a meld
        // face, the combined face's own row), never a characteristic.
        if (key === "backFace" && value !== null && typeof value === "object") {
            const face = { ...(value as Record<string, unknown>) };
            delete face.imagePrintId;
            out[key] = sortKeys(face);
            continue;
        }
        if (STATIC_ARRAY_KEYS.has(key) && Array.isArray(value)) {
            out[key] = value.map((effect) => {
                const record = effect as Record<string, unknown>;
                const copy: Record<string, unknown> = {};
                for (const [k, v] of Object.entries(record)) {
                    if (STATIC_DISPLAY_KEYS.has(k)) continue;
                    copy[k] = v;
                }
                return sortKeys(copy);
            });
            continue;
        }
        if (ABILITY_ARRAY_KEYS.has(key) && Array.isArray(value)) {
            out[key] = value.map((ability) => {
                const record = ability as Record<string, unknown>;
                const deadClosure = isDeadManaAbilityClosure(record);
                const copy: Record<string, unknown> = {};
                for (const [k, v] of Object.entries(record)) {
                    if (ABILITY_DISPLAY_KEYS.has(k)) continue;
                    if (k === "effect" && deadClosure) continue;
                    copy[k] = v;
                }
                return sortKeys(copy);
            });
            continue;
        }
        out[key] = sortKeys(value);
    }
    return alphaRenameBindings(
        withoutTokenDualEncodings(canonicaliseShorthands(sortKeys(out)))
    ) as Record<string, unknown>;
}

/**
 * Two `createToken` spellings of ONE behaviour, folded to one.
 *
 * `count: 1` is the Op's default (`interpreter.ts` — an omitted count creates
 * one token), so the catalogue writes it both ways and neither is more
 * correct. A token spec's `imagePrintId` is ART, not rules text (CR 111.3
 * defines a token's characteristics; the picture is none of them): the
 * runtime resolves it per producer from `token-prints.json`, and an author
 * pins it by hand only where that lookup has nothing — a fact about Scryfall's
 * `all_parts`, never about the Oracle line. Folding it keeps ADR 0114 §4: the
 * engine reads it to DRAW, never to DECIDE.
 */
function withoutTokenDualEncodings(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(withoutTokenDualEncodings);
    if (value === null || typeof value !== "object") return value;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>))
        out[key] = withoutTokenDualEncodings(inner);
    // An Op's `prompt` is the string a player READS ("Discard a card
    // (Traumatic Critique).", "Attunement: discard four cards.") — display
    // text, like an ability's `oracleText`, never read to decide. A `choice`
    // Op's `id` is its pending-choice handle, defaulting to its `bind`
    // (`interpreter.ts`: `op.id ?? op.bind`) — wiring, compared no more than
    // the binding names `alphaRenameBindings` folds (issue #4126).
    if (typeof out.op === "string" && typeof out.prompt === "string")
        delete out.prompt;
    if (out.op === "choice") delete out.id;
    if (out.op !== "createToken") return out;
    if (out.count === 1) delete out.count;
    const token = out.token as Record<string, unknown> | undefined;
    // CR 111.3 / 105.2 — a token's colours are the ones the effect defines,
    // and `colors: []` defines none, exactly as an omitted `colors` does: both
    // build the same token (`tokenCostAndColors` reads `colors?.length`, and
    // `tokenDefinitionId` joins `colors ?? []`).
    const emptyColors =
        token !== undefined &&
        Array.isArray(token.colors) &&
        token.colors.length === 0;
    if (token !== undefined && ("imagePrintId" in token || emptyColors)) {
        const rest = { ...token };
        delete rest.imagePrintId;
        if (emptyColors) delete rest.colors;
        out.token = rest;
    }
    const spec = out.token as Record<string, unknown> | undefined;
    if (spec === undefined) return out;
    const abilities = { ...spec };
    for (const key of ["activatedAbilities", "triggeredAbilities"])
        if (Array.isArray(spec[key]))
            abilities[key] = spec[key].map(tokenAbilityBehaviour);
    out.token = abilities;
    return out;
}

/**
 * A token's ability without its display string and engine handle, as a card's
 * own abilities are compared ({@link ABILITY_DISPLAY_KEYS}).
 *
 * CR 605.1a — a stackless one that declares `manaProduced` deposits its mana
 * from that field and never runs its script (`isTokenActivatedAbility`), so an
 * `addMana` of the very same mana beside it (the shared Eldrazi Spawn token)
 * says it twice and is dropped. Any other script is kept, and differs.
 */
function tokenAbilityBehaviour(ability: unknown): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(
        ability as Record<string, unknown>
    ))
        if (!ABILITY_DISPLAY_KEYS.has(key)) out[key] = value;
    const twice = [{ op: "addMana", mana: out.manaProduced }];
    if (
        out.useStack === false &&
        out.manaProduced !== undefined &&
        JSON.stringify(sortKeys(out.effects)) ===
            JSON.stringify(sortKeys(twice))
    )
        delete out.effects;
    return out;
}

/** An Op key that NAMES a binding: `bind`, and the Op-specific `bind…`
 *  family (`mill`'s `bindAll`, `moveZone`'s `bindCount`, …), each storing a
 *  `$name` later read by `ref` exactly as `bind`'s is. */
function isBindingKey(key: string): boolean {
    return key === "bind" || /^bind[A-Z]/.test(key);
}

/**
 * Binding names are script-local identifiers (ADR 0045's `bind` / `ref`): a
 * script that binds `$art` and reads `$art.manaValue` is the script that binds
 * `$that1` and reads `$that1.manaValue`. Every name an Op binds (`bind`, or
 * one of {@link isBindingKey}'s `bind…` keys) is renamed to
 * its position in the (key-sorted, so deterministic) traversal, and every ref
 * to it follows — so two scripts compare equal exactly when they are equal up
 * to the names their author chose. Implicit bindings (`$source`, a `forEach`'s
 * loop variable) are never `bind` values and are left as written.
 */
function alphaRenameBindings(value: unknown): unknown {
    const names = new Map<string, string>();
    const collect = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(collect);
        if (node === null || typeof node !== "object") return;
        for (const [key, inner] of Object.entries(
            node as Record<string, unknown>
        )) {
            if (
                isBindingKey(key) &&
                typeof inner === "string" &&
                !names.has(inner)
            )
                names.set(inner, `$bind${names.size + 1}`);
            collect(inner);
        }
    };
    collect(value);
    if (names.size === 0) return value;
    const rename = (node: unknown): unknown => {
        if (typeof node === "string") {
            const dot = node.indexOf(".");
            const head = dot === -1 ? node : node.slice(0, dot);
            const renamed = names.get(head);
            return renamed === undefined
                ? node
                : renamed + (dot === -1 ? "" : node.slice(dot));
        }
        if (Array.isArray(node)) return node.map(rename);
        if (node === null || typeof node !== "object") return node;
        const out: Record<string, unknown> = {};
        for (const [key, inner] of Object.entries(
            node as Record<string, unknown>
        ))
            out[key] = rename(inner);
        return out;
    };
    return rename(value);
}

/**
 * The card-level keys a compiled SPELL may write (`lower.ts`), and nothing
 * else. Enumerated rather than derived so a new card-level field cannot widen
 * the bucket silently: a card carrying a rider the spell slot does not emit is
 * not a spell-slot measurement, whatever its type line says.
 */
const SPELL_BUCKET_KEYS: ReadonlySet<string> = new Set([
    "effects",
    "modes",
    "modeSelection",
    "targetRequirement",
    "additionalCosts",
    "alternativeCosts",
    "flashback",
    "castPhaseRestriction",
]);

/** Which v0 shape a hand-written card is, judged from the HAND-WRITTEN side. */
export function goldBucket(definition: CardDefinition): GoldBucket {
    const keys = Object.keys(behaviouralProjection(definition));
    if (keys.length === 0) return "vanilla";
    if (keys.length === 1 && keys[0] === "staticAbilities")
        return "keyword-only";
    // CR 113.3c — a card whose only behaviour is triggered abilities is the
    // #2698 shape, measured on its own for the same reason `mana-ability` and
    // `activated` are: it is produced by its own slot, so a bucket that mixed
    // it into `other` would hide a trigger regression behind the 1,400-card
    // bucket the grammar deliberately refuses.
    if (keys.length === 1 && keys[0] === "triggeredAbilities")
        return "triggered";
    // CR 113.3d — a card whose only behaviour is a continuous static effect is
    // the #2700 shape, measured on its own for the same reason `triggered` is:
    // it is produced by its own slot, so folding it into the 1,200-card `other`
    // bucket the grammar deliberately refuses would hide a static regression.
    if (keys.length === 1 && keys[0] === "staticEffects") return "static";
    // CR 113.3a — an instant or sorcery, measured on its own for the reason
    // every other slot bucket is: it is produced by its own slot (#2699), and
    // it is the one shape whose behaviour hangs on the CARD rather than in an
    // ability array, so its keys are a SET rather than a single field —
    // `effects` or `modes` for the body, plus whatever cast-time riders the
    // card prints. A card with any key outside this vocabulary is a shape the
    // spell slot did not produce alone, and belongs in `other`.
    if (
        (keys.includes("effects") || keys.includes("modes")) &&
        keys.every((key) => SPELL_BUCKET_KEYS.has(key))
    )
        return "spell";
    if (keys.length === 1 && keys[0] === "activatedAbilities") {
        const abilities = definition.activatedAbilities ?? [];
        if (abilities.length === 0) return "other";
        // CR 605.1a — a card whose every activated ability is a mana ability is
        // the shape grammar v0 shipped first; anything with a stack-using
        // ability is the #2697 shape, and the two are measured separately
        // because they are produced by different slots.
        if (abilities.every((a) => a.useStack === false)) return "mana-ability";
        return "activated";
    }
    return "other";
}

/** Reconstruct the Scryfall-shaped input for a hand-written card. */
export function goldOracleCard(definition: CardDefinition): OracleCard {
    const head = [...(definition.supertypes ?? []), ...definition.types].join(
        " "
    );
    const subtypes = definition.subtypes ?? [];
    return {
        oracleId: definition.id,
        name: definition.name,
        manaCost: printManaCost(definition.manaCost),
        typeLine:
            subtypes.length > 0 ? `${head} — ${subtypes.join(" ")}` : head,
        oracleText: definition.oracleText ?? "",
        // CR 722.2b — a station card's printed P/T is its one striation box,
        // which the compiler moves off the card (CR 722.2c).
        power: printedPT(definition, "power"),
        toughness: printedPT(definition, "toughness"),
        loyalty:
            definition.loyalty === undefined
                ? undefined
                : String(definition.loyalty),
        // CR 202.2e — a front face's colour indicator is corpus data, not
        // rules text: the hand-written card's claim is the compiler's input.
        ...(definition.colorIndicator
            ? { colorIndicator: [...definition.colorIndicator] }
            : {}),
        // CR 716 / 723 (ADR 0120 §5) — an adventurer card's Oracle text lives
        // in `card_faces`, and so must the round-trip's input: compiling the
        // parent's text alone would compile a fragment of the card while
        // looking complete, which is the failure `SUPPORTED_LAYOUTS` was
        // written to prevent. The two faces are rebuilt from the definition and
        // its `insetSpell` — the same halves the compiler lowered them from.
        // CR 709 (ADR 0121 §5) — a SPLIT card's Oracle text likewise lives in
        // `card_faces`, and the combined `name` / `manaCost` / `typeLine`
        // above are a DERIVATION no printed face carries. So the round-trip's
        // input rebuilds the two faces from `splitHalves` — the same halves
        // the compiler lowered them from — and the compiler re-derives the
        // combination through the same `deriveSplitCombination`. Checked
        // BEFORE `insetSpell`: no card can carry both, and a split card that
        // fell through to the `layout: "normal"` branch would be compiled from
        // a type line reading "Instant Sorcery" and a summed cost, which is
        // not a printed card at all.
        ...(definition.splitHalves
            ? {
                  layout: "split",
                  faces: definition.splitHalves.map(splitFaceOf),
              }
            : definition.insetSpell
              ? {
                    layout: oracleLayoutForInsetKind(
                        definition.insetSpell.kind
                    ),
                    faces: [
                        {
                            name: definition.name,
                            manaCost: printManaCost(definition.manaCost),
                            typeLine:
                                subtypes.length > 0
                                    ? `${head} — ${subtypes.join(" ")}`
                                    : head,
                            oracleText: definition.oracleText ?? "",
                            ...(definition.power === undefined
                                ? {}
                                : { power: String(definition.power) }),
                            ...(definition.toughness === undefined
                                ? {}
                                : { toughness: String(definition.toughness) }),
                        },
                        insetFaceOf(definition.insetSpell),
                    ],
                }
              : definition.backFace?.kind === "modal"
                ? {
                      // CR 712.6a / 712.3 (ADR 0122 §5) — a MODAL
                      // double-faced card's Oracle text lives in
                      // `card_faces` too, but unlike split nothing above is a
                      // derivation: 712.6a makes the card's own name, cost and
                      // type line its FRONT face's, so the front face is
                      // rebuilt from exactly the fields already computed for
                      // the top level and the back face from `backFace`.
                      // Checked AFTER `insetSpell` and before the `"normal"`
                      // fallback for the same reason those two are ordered: a
                      // modal card compiled as `"normal"` would compile its
                      // front face alone while looking complete, silently
                      // dropping the land the whole layout exists for.
                      layout: MODAL_DFC_LAYOUT,
                      faces: [
                          {
                              name: definition.name,
                              manaCost: printManaCost(definition.manaCost),
                              typeLine:
                                  subtypes.length > 0
                                      ? `${head} — ${subtypes.join(" ")}`
                                      : head,
                              oracleText: definition.oracleText ?? "",
                              ...(definition.power === undefined
                                  ? {}
                                  : { power: String(definition.power) }),
                              ...(definition.toughness === undefined
                                  ? {}
                                  : {
                                        toughness: String(definition.toughness),
                                    }),
                          },
                          backFaceAsOracleFace(definition.backFace),
                      ],
                  }
                : definition.backFace?.kind === "meld"
                  ? {
                        // CR 713.1 (issue #7581) — a MELD front card is its
                        // own Scryfall row (no `card_faces`); the combined
                        // back face reaches the compiler as `meldBack`,
                        // stamped at corpus level by `withMeldPairs`. Rebuilt
                        // here from `backFace`, the face it was lowered from.
                        // Its colours are its colour indicator's (CR
                        // 202.2e), as for a transform face below.
                        layout: MELD_LAYOUT,
                        meldBack: {
                            ...backFaceAsOracleFace(definition.backFace),
                            colors: [...(definition.backFace.colors ?? [])],
                        },
                    }
                  : definition.backFace
                    ? {
                          // CR 712.6a — a NONMODAL (transform) card's text
                          // lives in `card_faces` like a modal card's; the
                          // back face also carries its colours, which a
                          // transform face's colour indicator states and no
                          // rules text does (CR 202.2e). An absent `colors`
                          // is the hand-written card's claim of colourless.
                          layout: TRANSFORM_LAYOUT,
                          faces: [
                              {
                                  name: definition.name,
                                  manaCost: printManaCost(definition.manaCost),
                                  typeLine:
                                      subtypes.length > 0
                                          ? `${head} — ${subtypes.join(" ")}`
                                          : head,
                                  oracleText: definition.oracleText ?? "",
                                  ...(definition.power === undefined
                                      ? {}
                                      : { power: String(definition.power) }),
                                  ...(definition.toughness === undefined
                                      ? {}
                                      : {
                                            toughness: String(
                                                definition.toughness
                                            ),
                                        }),
                              },
                              {
                                  ...backFaceAsOracleFace(definition.backFace),
                                  colors: [
                                      ...(definition.backFace.colors ?? []),
                                  ],
                              },
                          ],
                      }
                    : definition.classLevelBars
                      ? // CR 717.2 — a Class prints its sections in one text
                        // box, so the input is the whole `oracleText` and the
                        // layout alone says to read its bars.
                        { layout: CLASS_LAYOUT }
                      : definition.caseSections
                        ? // CR 720.3 — a Case likewise.
                          { layout: CASE_LAYOUT }
                        : { layout: "normal" }),
    };
}

/** The P/T a card PRINTS: its own, or a station card's striation box. */
function printedPT(
    definition: CardDefinition,
    stat: "power" | "toughness"
): string | undefined {
    const value =
        definition[stat] ??
        definition.stationThresholds?.find((t) => t.creature)?.creature?.[stat];
    return value === undefined ? undefined : String(value);
}

/** CR 712.3 / 713.1 — the {@link OracleFace} a modal or meld
 *  {@link CardBackFace} was lowered from, the inverse of
 *  `compileModalDfcLayout`'s and `compileMeldLayout`'s copies. The mana cost
 *  is the back face's own (CR 712.8b, issue #7200): empty on a land back
 *  face and on a meld back face (CR 713.5c), the printed cost on a cast one. */
function backFaceAsOracleFace(back: CardBackFace): OracleFace {
    const head = [...(back.supertypes ?? []), ...back.types].join(" ");
    const subtypes = back.subtypes ?? [];
    return {
        name: back.name,
        manaCost: printManaCost(back.manaCost),
        typeLine:
            subtypes.length > 0 ? `${head} — ${subtypes.join(" ")}` : head,
        oracleText: back.oracleText ?? "",
        ...(back.power === undefined ? {} : { power: String(back.power) }),
        ...(back.toughness === undefined
            ? {}
            : { toughness: String(back.toughness) }),
        ...(back.loyalty === undefined
            ? {}
            : { loyalty: String(back.loyalty) }),
    };
}

/** The {@link OracleFace} a {@link SplitHalf} was lowered from — the inverse
 *  of `compileSplitLayout`'s copy, so a card that round-trips one half
 *  round-trips both. */
function splitFaceOf(half: SplitHalf): OracleFace {
    const head = half.types.join(" ");
    const subtypes = half.subtypes ?? [];
    return {
        name: half.name,
        manaCost: printManaCost(half.manaCost),
        typeLine:
            subtypes.length > 0 ? `${head} — ${subtypes.join(" ")}` : head,
        oracleText: half.oracleText,
    };
}

/** The {@link OracleFace} an {@link InsetSpell} was lowered from — the inverse
 *  of `compileInsetLayout`'s copy, so a card that round-trips its front face
 *  round-trips its inset half too. */
function insetFaceOf(inset: InsetSpell): OracleFace {
    const head = inset.types.join(" ");
    const subtypes = inset.subtypes ?? [];
    return {
        name: inset.name,
        manaCost: printManaCost(inset.manaCost),
        typeLine:
            subtypes.length > 0 ? `${head} — ${subtypes.join(" ")}` : head,
        oracleText: inset.oracleText,
    };
}

export interface GoldMismatch {
    readonly name: string;
    readonly bucket: GoldBucket;
    readonly state: "ready" | "quarantine";
    readonly expected: string;
    readonly actual: string;
}

export interface GoldBucketStats {
    total: number;
    accepted: number;
    equal: number;
    /** Accepted cards whose hand-written side the projection cannot read. */
    incomparable: number;
}

/**
 * An accepted card whose hand-written definition keeps its behaviour in a
 * CLOSURE (`resolve` / `resolveSteps` / `canActivate` / `getTargetRequirement`).
 *
 * `sortKeys` renders a function as the sentinel `"[closure]"` rather than
 * dropping it, so such a card never silently "matches" — but it never
 * legitimately mismatches either: an Effect Script and a closure are not
 * comparable in either direction, and calling the difference a compiler defect
 * would be as unfounded as calling it a pass. Counted and listed on its own, so
 * the hole is a number somebody can watch rather than an absence, exactly like
 * `withoutOracleText`.
 */
export interface GoldIncomparable {
    readonly name: string;
    readonly bucket: GoldBucket;
    readonly expected: string;
    readonly actual: string;
}

export interface GoldReport {
    readonly buckets: Record<GoldBucket, GoldBucketStats>;
    readonly slots: Record<string, GoldBucketStats>;
    readonly mismatches: readonly GoldMismatch[];
    /** Accepted cards the projection cannot compare — see `GoldIncomparable`. */
    readonly incomparable: readonly GoldIncomparable[];
    /**
     * Hand-written cards with NO `oracleText` field at all. They are excluded
     * from every count above, because the compiler's INPUT is missing rather
     * than empty: compiling `""` would "succeed" on a card that plainly has
     * rules text (Berserk, Channel, Fear …) and score it as a vanilla match.
     * A missing fixture is not a passing test.
     *
     * Empty TODAY, and asserted so — issue #3075 backfilled the 23 that
     * predated the harness and `gold.test.ts` pins the list at zero. The field
     * stays optional in `CardDefinition`, so the list stays: it is what turns
     * the next omission into a red instead of a silent vanilla match.
     */
    readonly withoutOracleText: readonly string[];
}

/**
 * The TOP-LEVEL fields that hold a card's resolution body, in either encoding.
 *
 * A card whose body is a closure is incomparable IN ITS BODY — that is the
 * whole of `GoldIncomparable`'s argument. It is not incomparable in its
 * `targetRequirement`, its `additionalCosts` or its `flashback`, and treating
 * it as such is how the harness stopped seeing that Desert Twister
 * ("Destroy target permanent.") declares `targetRequirement.type: "any"` — CR
 * 115.4's *any target*, which cannot name an artifact — the fifth instance of
 * a catalogue defect this compiler exists to surface.
 *
 * So the sentinel exempts these keys, and the rest of the card is compared
 * like anyone's.
 */
const BODY_KEYS: ReadonlySet<string> = new Set([
    "effect",
    "effects",
    "resolve",
    "resolveSteps",
]);

/** A projection with the resolution body removed from BOTH sides.
 *
 *  Exported for `scripts/lib/catalogue-merge.ts`, which needs the same rule
 *  the verdict below is taken on — and needs the OBJECT, not its rendering,
 *  because it names the field a divergence sits on. Keeping one implementation
 *  is the point: a merge that exempted a closure card more broadly than this
 *  would reintroduce exactly the Desert Twister blind spot `roundTripCard`
 *  documents. */
export function withoutBodyProjection(
    projection: Record<string, unknown>
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(projection)) {
        if (BODY_KEYS.has(key)) continue;
        out[key] = value;
    }
    return out;
}

/** A projection with the resolution body removed from BOTH sides. */
function withoutBody(projection: Record<string, unknown>): string {
    return JSON.stringify(withoutBodyProjection(projection));
}

/** What `sortKeys` renders a function-valued field as (`gates.ts`).
 *  Exported for `scripts/oracle-behavioural.ts`, which selects the closure
 *  cards by asking the projection rather than walking the object for
 *  `typeof === "function"` — the walk misses the `effect: "<name>"` shorthand
 *  that `cards/effectRegistry.ts` resolves to a closure at resolution time. */
export const CLOSURE_SENTINEL = '"[closure]"';

/**
 * What compiling ONE hand-written card's own Oracle text back against its own
 * definition proved.
 *
 * `equal` and `incomparable` are both round-trip PASSES for Guard C (issue
 * #2701) and are still counted apart by the gold report, because they answer
 * different questions: `equal` says the grammar read the card correctly,
 * `incomparable` says only that it produced a definition for a card whose
 * hand-written behaviour lives in a closure an Effect Script can never equal
 * (see `GoldIncomparable`). Guard C accepts the weaker claim on purpose — the
 * issue's own wording, "for closure cards, 'compiles to a definition' is enough
 * at this guard"; behavioural equality for those is its own ticket.
 */
export type RoundTripVerdict =
    | { readonly ok: true; readonly kind: "equal" | "incomparable" }
    | {
          readonly ok: false;
          readonly kind: "no-oracle-text" | "unparsed" | "mismatch";
          /** One clause naming what stopped it — a gap's fragment, or the
           *  first differing projection. */
          readonly detail: string;
      };

export interface RoundTrip {
    readonly verdict: RoundTripVerdict;
    /** `undefined` only for `no-oracle-text`, where nothing was compiled. */
    readonly outcome?: CompileOutcome;
    /** The two compared projections — present whenever a comparison ran. */
    readonly expected?: string;
    readonly actual?: string;
}

/** What `compiledTwin` produced, or why it could not. */
export type TwinResult =
    | {
          readonly ok: true;
          /** The compiler's own output, id/rarity restored, BEFORE
           *  `expandDefinition`. This is the object to hand
           *  `preloadDefinitions`: the registry expands on read, and expanding
           *  an already-expanded definition would inject an implicit keyword's
           *  triggers a second time. */
          readonly raw: CardDefinition;
          /** `expandDefinition(raw)` — what `getDefinition` will return for
           *  this card once `raw` is registered, by the expansion memo's
           *  identity guarantee. */
          readonly definition: ExpandedCardDefinition;
          readonly outcome: CompileOutcome;
      }
    | {
          readonly ok: false;
          readonly kind: "no-oracle-text" | "unparsed";
          readonly detail: string;
          readonly outcome?: CompileOutcome;
      };

/**
 * A hand-written card's COMPILED TWIN: its own Oracle text run through the
 * compiler and dressed so the result is interchangeable with the hand-written
 * definition at the registry seam (ADR 0046).
 *
 * Two consumers, one implementation, deliberately. `roundTripCard` below
 * compares the twin STRUCTURALLY — which is decisive for a DSL card and
 * impossible for a closure card, whose body is a function nothing can diff
 * (`GoldIncomparable`). The behavioural harness (issue #2703,
 * `scripts/oracle-behavioural.ts` + `vitest.setup.node.ts`) serves the twin
 * FROM the registry for the duration of the card's own tests, so a closure
 * card's proof is its assertions passing against the compiled body. If the two
 * built their twin separately, "the compiler accepted this card" and "the card
 * we then tested" could drift apart and neither report would say so.
 *
 * The `id`/`rarity` restore and the `expandDefinition` pass are the dressing.
 * `getAllCards()` returns EXPANDED definitions, so a bare
 * `staticAbilities: ["exalted"]` on the gold side already carries its injected
 * CR 702.83a trigger; a twin that skipped the same seam would read as a dropped
 * ability in the comparison and would behave differently under test.
 *
 * A card with NO `oracleText` fails rather than being skipped. Compiling `""`
 * does not error — it produces a behaviourless definition, which MATCHES a
 * vanilla creature, so treating the missing input as an empty one would score a
 * fixture hole as a pass. Grizzly Bears was exactly such a card until issue
 * #3075 gave it the `oracleText: ""` it always had on Scryfall — which is the
 * distinction this branch turns on, and the reason it is `undefined` it tests
 * and never falsiness.
 */
export function compiledTwin(definition: ExpandedCardDefinition): TwinResult {
    if (definition.oracleText === undefined) {
        return {
            ok: false,
            kind: "no-oracle-text",
            detail: "the definition carries no `oracleText` — the compiler's input is missing, not empty",
        };
    }
    const outcome = compileCard(goldOracleCard(definition));
    if (outcome.state === "unparsed") {
        return {
            ok: false,
            kind: "unparsed",
            detail: outcome.gaps
                .map((g) => `"${g.fragment}" (${g.reason})`)
                .join("; "),
            outcome,
        };
    }
    const raw: CardDefinition = graftAbilityIds(definition, {
        ...(outcome.definition as CardDefinition),
        id: definition.id,
        rarity: definition.rarity,
    });
    return { ok: true, raw, definition: expandDefinition(raw), outcome };
}

/**
 * The `GameEventType` a compiled trigger HEAD fires on — the same event each
 * factory in `cards/abilities/triggers/*Trigger.ts` bakes into the
 * `TriggeredAbility` it returns (`enteredTrigger` → `PERMANENT_ENTERED`,
 * `diedTrigger` → `CREATURE_DIED`, and so on). `Record<TriggerHead
 * ["kind"], …>` makes the table exhaustive by construction: a new head added
 * to that closed union without a row here is a compile error, not a silent
 * pairing gap. Used to pair a compiled descriptor against the hand-written
 * ability that shares its trigger head (issue #3060 gap 3), rather than by
 * array position.
 */
const TRIGGER_HEAD_EVENT: Record<TriggerHead["kind"], GameEventType> = {
    entered: "PERMANENT_ENTERED",
    died: "CREATURE_DIED",
    left: "PERMANENT_LEFT",
    // CR 603.2 — two events; the pairing key names the first member.
    "enters-or-leaves": "PERMANENT_ENTERED",
    // CR 603.2 — two events; the pairing key names the first member.
    "enters-or-sacrificed": "PERMANENT_ENTERED",
    sacrificed: "PERMANENT_LEFT",
    "library-searched": "LIBRARY_SEARCHED",
    "gift-given": "GIFT_GIVEN",
    "spell-kicked": "SPELL_KICKED",
    "card-milled": "CARD_MILLED",
    "became-monstrous": "PERMANENT_BECAME_MONSTROUS",
    expend: "MANA_EXPENDED",
    foraged: "FORAGED",
    "crime-committed": "CRIME_COMMITTED",
    "targets-chosen": "TARGETS_CHOSEN",
    "loyalty-ability-activated": "ABILITY_ACTIVATED",
    "counters-put": "COUNTER_ADDED",
    "life-gained": "LIFE_GAINED",
    // CR 603.2 — two events; the pairing key names the first member.
    "life-gained-or-lost": "LIFE_GAINED",
    "left-to-graveyard": "PERMANENT_LEFT",
    // CR 603.2 — spans the four graveyard-arrival events; pairing names the
    // first, as `attacks-or-blocks` does (a hand-written twin declares the same
    // array, so its first member matches).
    "graveyard-entry": "PERMANENT_LEFT",
    "library-to-graveyard": "CARD_MILLED",
    attacks: "ATTACKERS_DECLARED",
    // CR 603.2 — the head spans two events; the pairing key names the first,
    // which is what `eventsOf` below compares a scalar against. A hand-written
    // twin of this head declares the same array, so its first member matches.
    "attacks-or-blocks": "ATTACKERS_DECLARED",
    blocks: "BLOCKER_DECLARED",
    // CR 603.2 — two events; the pairing key names the first member.
    "blocks-or-becomes-blocked": "BLOCKER_DECLARED",
    // CR 603.2 — two events again; the pairing key names the first member of
    // the array a hand-written twin declares.
    "enters-or-attacks": "PERMANENT_ENTERED",
    // CR 603.2 — two events; the pairing key names the first member.
    "enters-or-upkeep": "PERMANENT_ENTERED",
    "combat-damage-to-player": "DAMAGE_DEALT",
    "damage-dealt": "DAMAGE_DEALT",
    "damage-taken": "DAMAGE_DEALT",
    "attacks-unblocked": "ATTACKER_UNBLOCKED",
    "becomes-blocked": "ATTACKER_BLOCKED",
    "turned-face-up": "PERMANENT_TURNED_FACE_UP",
    transforms: "PERMANENT_TRANSFORMED",
    "door-unlocked": "PERMANENT_HALF_UNLOCKED",
    "became-attached": "PERMANENT_ATTACHED",
    "power-reached": "STATE_CHECK",
    tapped: "PERMANENT_TAPPED",
    "tapped-for-mana": "PERMANENT_TAPPED",
    "became-target": "BECAME_TARGET",
    cycled: "CARD_DISCARDED",
    phase: "PHASE_BEGIN",
    "spell-cast": "SPELL_CAST",
    "class-level-gained": "LEVEL_GAINED",
    "card-drawn": "CARD_DRAWN",
    "card-discarded": "CARD_DISCARDED",
    "life-lost": "LIFE_LOST",
    untapped: "PERMANENT_UNTAPPED",
    exerted: "PERMANENT_EXERTED",
    "tokens-created": "TOKENS_CREATED",
    "cards-exiled": "CARDS_EXILED",
    "cards-put-into-library": "CARDS_PUT_INTO_LIBRARY",
    "card-left-graveyard": "CARD_LEFT_GRAVEYARD",
    "ability-activated": "ABILITY_ACTIVATED",
    "counter-added": "COUNTER_ADDED",
    "counter-removed": "COUNTER_REMOVED",
    state: "STATE_CHECK",
    // CR 603.2 — two events; the pairing key is the first half's, which
    // `headPairingEvent` reads off the half itself.
    union: "STATE_CHECK",
};

/**
 * The pairing key of one head: its kind's row, except where a field of the
 * head moves it to another event. CR 509.3b / 509.3d — a block head with the
 * object "a creature" fires on the per-pair `BLOCKERS_CONFIRMED`, the event a
 * hand-written twin of it declares.
 */
function headPairingEvent(head: TriggerHead): GameEventType {
    if (head.kind === "union") return headPairingEvent(head.heads[0]);
    if (
        (head.kind === "blocks" ||
            head.kind === "becomes-blocked" ||
            head.kind === "blocks-or-becomes-blocked") &&
        head.perPair === true
    )
        return "BLOCKERS_CONFIRMED";
    return TRIGGER_HEAD_EVENT[head.kind];
}

/** `TriggeredAbility.event` normalised to an array — CR 603.2 lets one Oracle
 *  line span several engine events, so a scalar and a singleton array mean
 *  the same thing for pairing purposes. */
function eventsOf(event: GameEventType | GameEventType[]): GameEventType[] {
    return Array.isArray(event) ? event : [event];
}

/**
 * Carry the HAND-WRITTEN ability ids onto the twin, PAIRED by a structural
 * key rather than by array position (issue #3060 gap 3).
 *
 * An ability `id` is an engine handle, not behaviour, and this file already
 * says so: it sits in `ABILITY_DISPLAY_KEYS`, excluded from the structural
 * comparison, because no Oracle text produces it — the compiler invents
 * `<slug>-ability` and the catalogue invents `royal-assassin-destroy`, and
 * neither is more correct.
 *
 * The behavioural harness has to neutralise it for the same reason, or the two
 * harnesses disagree about what counts as behaviour. Concretely: a per-card
 * test pushes an ability onto the stack by its literal id
 * (`abilityId: "royal-assassin-destroy"`), so an un-grafted twin — which the
 * compiler names `royal-assassin-ability` — is never found, nothing resolves,
 * and the test reds — reporting a NAME difference as a semantic one, on a
 * card whose compiled body is exactly right. That is the same false signal in
 * the opposite direction from a vacuous green, and just as wrong.
 *
 * The PREVIOUS version paired ability `i` on one side with ability `i` on the
 * other whenever the counts matched, with nothing checking the compiler read
 * them in the SAME order — dormant only because every card in the population
 * carries exactly one ability of each kind. A compiler that emitted the right
 * number in a different order would graft the wrong hand-written id onto the
 * wrong compiled body, and a test addressing that id by name would then
 * execute something other than what its title claims.
 *
 * Paired instead by a STRUCTURAL key: activation `cost` (CR 602.1's "[Cost]:
 * [Effect]") for an activated ability, trigger HEAD event for a triggered one
 * — see `TRIGGER_HEAD_EVENT`. A single ability on each side (today's whole
 * population) pairs trivially, since there is nothing else it could pair
 * with. Two or more abilities pair by exact key match; a key this card's own
 * abilities SHARE (which the key alone cannot disambiguate) is left
 * UNGRAFTED rather than guessed — the compiled body keeps its own invented
 * id, the per-card test addressing the hand-written id cannot find it, and
 * the run reds. That refusal is the safe direction: a spurious red gets
 * investigated, a wrong pairing does not.
 *
 * A different COUNT is still refused outright, before any pairing is
 * attempted — a different count means the compiler read a different NUMBER
 * of abilities out of the card, which IS a behavioural difference the twin
 * must keep so the run reds on it.
 *
 * `modes` carries an `id` too, addressed as `chosenModeId`, and is deliberately
 * not grafted: no modal card is in the behavioural population yet, and a graft
 * nothing exercises is untested code claiming to be a guarantee. Add it with the
 * first modal card that needs it. `compiledStaticEffects` needs nothing — a
 * static effect is never addressed by an id.
 */
/** Exported for `convex/oracle/__tests__/gold.test.ts` (issue #3060 gap 3) —
 *  the pairing logic below has no compiled fixture in the current catalogue
 *  with more than one ability of a kind, so it is exercised with hand-built
 *  `CardDefinition` fragments rather than through `compiledTwin`. */
export function graftAbilityIds(
    handWritten: ExpandedCardDefinition,
    compiled: CardDefinition
): CardDefinition {
    const patched: CardDefinition = {
        ...compiled,
        ...graftIds("activatedAbilities", handWritten, compiled),
    };
    return { ...patched, ...graftTriggerIds(handWritten, compiled) };
}

/** Id graft over one same-named array on both sides, paired by `cost` — see
 *  the header on `graftAbilityIds` above. */
function graftIds(
    key: "activatedAbilities",
    handWritten: CardDefinition,
    compiled: CardDefinition
): Partial<CardDefinition> {
    const gold = handWritten[key];
    const mine = compiled[key];
    if (gold === undefined || mine === undefined) return {};
    if (gold.length !== mine.length) return {};
    if (gold.length === 1) {
        // Nothing else the single compiled ability could pair with —
        // today's whole population, and the case a cost-key comparison would
        // trivially resolve anyway.
        return typeof gold[0].id === "string"
            ? { [key]: [{ ...mine[0], id: gold[0].id }] }
            : {};
    }
    const costKey = (a: { cost: unknown }) => JSON.stringify(sortKeys(a.cost));
    const goldByCost = new Map<string, number[]>();
    gold.forEach((a, i) => {
        const k = costKey(a);
        goldByCost.set(k, [...(goldByCost.get(k) ?? []), i]);
    });
    return {
        [key]: mine.map((ability) => {
            const candidates = goldByCost.get(costKey(ability)) ?? [];
            // Ambiguous — 0 or ≥2 of this card's OWN abilities share this
            // cost — refuse rather than guess; see the header.
            if (candidates.length !== 1) return ability;
            const goldId = gold[candidates[0]].id;
            return typeof goldId === "string"
                ? { ...ability, id: goldId }
                : ability;
        }),
    };
}

/**
 * The trigger graft, which needs its own function because the compiler does not
 * emit a `TriggeredAbility`.
 *
 * `TriggeredAbility.matches` is a required closure and the compiler emits only
 * JSON, so a compiled trigger travels as a DESCRIPTOR in
 * `triggerDescriptors` and `expandCompiledTriggers` rebuilds the real
 * ability from it at the registry seam (issue #2698). The rebuilt ability takes
 * its `id` straight from the descriptor, so the graft has to happen on the
 * descriptor, BEFORE expansion — grafting `triggeredAbilities` on the raw
 * compiled definition finds nothing there and silently does nothing, which is
 * how all four of the first run's behavioural reds turned out to be one
 * un-grafted id (Juzám Djinn, Mogg Sentry, Onulet, Serendib Efreet — every red
 * a triggered card, and every twin otherwise identical to the hand-written
 * ability).
 *
 * PAIRED by trigger HEAD event (issue #3060 gap 3) rather than by position,
 * in descriptor order, so an earlier pairing's claim is visible to a later
 * one. See `graftIds`'s header for the same argument in the activated-ability
 * case: a single ability on each side (today's whole population) pairs
 * trivially; with more than one, a card whose own abilities fire on the SAME
 * event is left ungrafted rather than paired by a guess.
 */
function graftTriggerIds(
    handWritten: ExpandedCardDefinition,
    compiled: CardDefinition
): Partial<CardDefinition> {
    const gold = handWritten.triggeredAbilities;
    const descriptors = compiled.triggerDescriptors;
    if (gold === undefined || descriptors === undefined) return {};
    if (gold.length !== descriptors.length) return {};

    if (gold.length === 1)
        return { triggerDescriptors: [withGoldIds(descriptors[0], gold[0])] };

    const claimed = new Set<number>();
    return {
        triggerDescriptors: descriptors.map((descriptor) => {
            // The event(s) the descriptor fires on, read off its trigger HEAD.
            const expected =
                descriptor.head === undefined
                    ? eventsOf(descriptor.event)
                    : [headPairingEvent(descriptor.head)];
            const candidates = gold
                .map((g, j) => ({ j, events: eventsOf(g.event) }))
                .filter(
                    ({ j, events }) =>
                        !claimed.has(j) &&
                        expected.some((e) => events.includes(e))
                );
            // Ambiguous — no candidate, or this card's own abilities share an
            // event the head alone cannot disambiguate — refuse; see the
            // header.
            if (candidates.length !== 1) return descriptor;
            claimed.add(candidates[0].j);
            return withGoldIds(descriptor, gold[candidates[0].j]);
        }),
    };
}

/** A compiled trigger the graft can stamp: its id, and its modes' ids. */
type GraftableTrigger = {
    readonly id: string;
    readonly modes?: readonly { readonly id: string }[];
};

/**
 * The paired hand-written trigger's id onto the compiled one, and — for a
 * MODAL trigger (CR 700.2b) — each mode's id, paired by POSITION. A mode id
 * is the `chosenModeId` the engine dispatches on, minted ordinally by the
 * compiler and picked by the author, so it is grafted rather than folded.
 * The compiler reads the bullets in printed order, so position is the pairing;
 * a different number of modes is a behavioural difference and is not grafted.
 */
function withGoldIds<T extends GraftableTrigger>(
    compiled: T,
    gold: TriggeredAbility
): T {
    const id = typeof gold.id === "string" ? gold.id : compiled.id;
    const goldModes = gold.modes;
    const modes =
        compiled.modes !== undefined &&
        goldModes !== undefined &&
        goldModes.length === compiled.modes.length
            ? compiled.modes.map((mode, i) => ({
                  ...mode,
                  id: goldModes[i].id,
              }))
            : compiled.modes;
    return {
        ...compiled,
        id,
        ...(modes !== undefined ? { modes } : {}),
    };
}

/**
 * Compile one hand-written card's own Oracle text and compare the result to the
 * card itself. THE single comparator: `runGoldHarness` below and Guard C
 * (`convex/cards/__tests__/compilerRoundTrip.test.ts`) both route through it,
 * so a catalogue-wide report and a catalogue-wide gate can never disagree about
 * what "round-trips" means.
 */
export function roundTripCard(definition: ExpandedCardDefinition): RoundTrip {
    const twin = compiledTwin(definition);
    if (!twin.ok) {
        return {
            verdict: { ok: false, kind: twin.kind, detail: twin.detail },
            outcome: twin.outcome,
        };
    }
    const { outcome, definition: expandedActual } = twin;
    // ADR 0182 §2 — heads are compared when the hand-written side keeps them;
    // see `ProjectionOptions`.
    const options: ProjectionOptions = {
        heads: carriesTriggerHeads(definition),
    };
    const expected = JSON.stringify(behaviouralProjection(definition, options));
    const actual = JSON.stringify(
        behaviouralProjection(expandedActual, options)
    );
    if (expected === actual) {
        return {
            verdict: { ok: true, kind: "equal" },
            outcome,
            expected,
            actual,
        };
    }
    // A closure on the gold side makes the card's BODY incomparable and
    // nothing else — see `BODY_KEYS`. Testing the sentinel against the WHOLE
    // serialised projection exempted the entire card, which is how Desert
    // Twister's `type: "any"` for "target permanent" went unseen: its body is
    // the `effect: "destroy-target"` shorthand, so the sentinel was present
    // and every other field rode along under it. The verdict is therefore
    // taken on the card MINUS its body, unless the sentinel SURVIVES that
    // strip — a closure nested inside an ability, which this projection cannot
    // separate from that ability's comparable fields.
    if (
        expected.includes(CLOSURE_SENTINEL) &&
        !factoryHeadsDiffer(JSON.parse(expected), JSON.parse(actual))
    ) {
        const bodilessExpected = withoutBody(
            behaviouralProjection(definition, options)
        );
        if (
            bodilessExpected.includes(CLOSURE_SENTINEL) ||
            bodilessExpected ===
                withoutBody(behaviouralProjection(expandedActual, options))
        ) {
            return {
                verdict: { ok: true, kind: "incomparable" },
                outcome,
                expected,
                actual,
            };
        }
    }
    return {
        verdict: {
            ok: false,
            kind: "mismatch",
            detail: `expected ${expected}`,
        },
        outcome,
        expected,
        actual,
    };
}

export function runGoldHarness(
    cards: readonly ExpandedCardDefinition[]
): GoldReport {
    const buckets: Record<GoldBucket, GoldBucketStats> = {
        vanilla: { total: 0, accepted: 0, equal: 0, incomparable: 0 },
        "keyword-only": { total: 0, accepted: 0, equal: 0, incomparable: 0 },
        "mana-ability": { total: 0, accepted: 0, equal: 0, incomparable: 0 },
        activated: { total: 0, accepted: 0, equal: 0, incomparable: 0 },
        triggered: { total: 0, accepted: 0, equal: 0, incomparable: 0 },
        static: { total: 0, accepted: 0, equal: 0, incomparable: 0 },
        spell: { total: 0, accepted: 0, equal: 0, incomparable: 0 },
        other: { total: 0, accepted: 0, equal: 0, incomparable: 0 },
    };
    const slots: Record<string, GoldBucketStats> = {};
    const mismatches: GoldMismatch[] = [];
    const incomparable: GoldIncomparable[] = [];
    const withoutOracleText: string[] = [];

    for (const definition of cards) {
        if (definition.oracleText === undefined) {
            withoutOracleText.push(definition.name);
            continue;
        }
        const bucket = goldBucket(definition);
        buckets[bucket].total += 1;
        // ONE comparator, shared with Guard C — see `roundTripCard`.
        const { verdict, outcome, expected, actual } =
            roundTripCard(definition);
        if (outcome === undefined || outcome.state === "unparsed") continue;
        buckets[bucket].accepted += 1;

        const slotKey =
            outcome.slots.length === 0 ? "vanilla" : outcome.slots.join("+");
        slots[slotKey] ??= { total: 0, accepted: 0, equal: 0, incomparable: 0 };
        slots[slotKey].total += 1;
        slots[slotKey].accepted += 1;

        if (verdict.kind === "equal") {
            buckets[bucket].equal += 1;
            slots[slotKey].equal += 1;
        } else if (verdict.kind === "incomparable") {
            buckets[bucket].incomparable += 1;
            slots[slotKey].incomparable += 1;
            incomparable.push({
                name: definition.name,
                bucket,
                expected: expected!,
                actual: actual!,
            });
        } else {
            mismatches.push({
                name: definition.name,
                bucket,
                state: outcome.state,
                expected: expected!,
                actual: actual!,
            });
        }
    }

    return {
        buckets,
        slots,
        mismatches,
        incomparable,
        withoutOracleText: withoutOracleText.sort(),
    };
}

/**
 * What comparing ONE Oracle line of a card with the hand-written ability it
 * corresponds to proved (issue #11079). `gap` is the line the compiler
 * refused — never compared, since it has no compiled body; `unmapped` is a
 * line whose counterpart cannot be named with certainty, reported and never
 * counted as a pass.
 */
export type LineVerdict =
    | { readonly kind: "gap"; readonly line: string }
    | {
          readonly kind: "equal" | "incomparable";
          readonly line: string;
      }
    | {
          readonly kind: "unmapped";
          readonly line: string;
          readonly reason: string;
      }
    | {
          readonly kind: "mismatch";
          readonly line: string;
          /** The definition field the line's body sits in. */
          readonly field: string;
          readonly expected: string;
          readonly actual: string;
      };

/**
 * The abilities a line maps onto through their own `oracleText`: the two
 * kinds that carry it on every hand-written card (an activated and a
 * triggered ability). Every other field a line can write is shared by the
 * card's lines (`effects`, `staticEffects`, a modal spell's `modes`), so no
 * single line can be named its author with certainty.
 */
const LINE_MAPPED_ABILITY_KEYS = [
    "activatedAbilities",
    "triggeredAbilities",
] as const;

/** An ability's `oracleText` normalised the way the compiler normalises the
 *  card's own lines, so the two can be matched as strings. `undefined` when
 *  it is absent or does not normalise to exactly one (grouped) line. */
function normalisedAbilityLine(
    card: OracleCard,
    text: string | undefined
): string | undefined {
    if (text === undefined) return undefined;
    const normalized = normalizeOracleText({ ...card, oracleText: text });
    if (!normalized.ok) return undefined;
    const grouped = groupLines(normalized.text.lines, false);
    if (!grouped.ok || grouped.lines.length !== 1) return undefined;
    return grouped.lines[0];
}

/** One ability, projected the way `behaviouralProjection` projects it inside
 *  a card — alone, so its binding names are renamed from `$bind1` whatever
 *  its position among the card's abilities. */
function projectedAbility(
    key: string,
    ability: unknown,
    options: ProjectionOptions = {}
): string {
    return JSON.stringify(
        behaviouralProjection({ [key]: [ability] } as never, options)
    );
}

/**
 * Guard C's PER-LINE round-trip (issue #11079): each line of a card the
 * compiler reads, compared with the hand-written ability it corresponds to,
 * through the same behavioural projection `roundTripCard` takes on the whole
 * card. One refused line no longer exempts its siblings.
 *
 * The line → ability correspondence goes through the ability's own
 * `oracleText`, normalised as the line was. A keyword line maps onto the
 * card's `staticAbilities` by the keyword itself. Anything else — a card-level
 * field, an ability with no matching text, two abilities sharing it — is
 * `unmapped`.
 *
 * `null` when the card has no `oracleText` or a layout the partial compile
 * does not read (`compileCardLines`).
 */
export function roundTripLines(
    definition: ExpandedCardDefinition
): readonly LineVerdict[] | null {
    if (definition.oracleText === undefined) return null;
    const oracleCard = goldOracleCard(definition);
    const lines = compileCardLines(oracleCard);
    if (lines === null) return null;
    const handKeywords = new Set(definition.staticAbilities ?? []);
    const handByLine = new Map<string, { key: string; ability: unknown }[]>();
    for (const key of LINE_MAPPED_ABILITY_KEYS) {
        for (const ability of definition[key] ?? []) {
            const line = normalisedAbilityLine(oracleCard, ability.oracleText);
            if (line === undefined) continue;
            handByLine.set(line, [
                ...(handByLine.get(line) ?? []),
                { key, ability },
            ]);
        }
    }
    return lines.map((compiled): LineVerdict => {
        const { line } = compiled;
        if (compiled.state === "gap") return { kind: "gap", line };
        if (compiled.state === "unlowered")
            return {
                kind: "unmapped",
                line,
                reason: `lowered alone, the line is refused: ${compiled.reason}`,
            };
        const expanded = expandDefinition({
            ...(compiled.definition as CardDefinition),
            id: definition.id,
            rarity: definition.rarity,
        });
        return compareLine(line, expanded, handKeywords, handByLine);
    });
}

function compareLine(
    line: string,
    expanded: ExpandedCardDefinition,
    handKeywords: ReadonlySet<string>,
    handByLine: ReadonlyMap<
        string,
        readonly { key: string; ability: unknown }[]
    >
): LineVerdict {
    const projection = behaviouralProjection(expanded);
    const fields = Object.keys(projection);
    if (fields.length === 0)
        return {
            kind: "unmapped",
            line,
            reason: "the line compiles to no field",
        };
    let incomparable = false;
    for (const field of fields) {
        if (field === "staticAbilities") {
            const missing = (expanded.staticAbilities ?? []).filter(
                (k) => !handKeywords.has(k)
            );
            if (missing.length > 0)
                return {
                    kind: "mismatch",
                    line,
                    field,
                    expected: JSON.stringify([...handKeywords]),
                    actual: JSON.stringify(expanded.staticAbilities),
                };
            continue;
        }
        const key = LINE_MAPPED_ABILITY_KEYS.find((k) => k === field);
        const compiledAbilities =
            key === undefined ? [] : (expanded[key] ?? []);
        if (key === undefined || compiledAbilities.length !== 1)
            return {
                kind: "unmapped",
                line,
                reason: `the line writes \`${field}\`, which no ability's own text names`,
            };
        const hand = (handByLine.get(line) ?? []).filter((h) => h.key === key);
        if (hand.length !== 1)
            return {
                kind: "unmapped",
                line,
                reason: `${hand.length} hand-written ${key} carry this line's text`,
            };
        // ADR 0182 §2 — the line's heads are compared when the hand-written
        // ability keeps its own (`ProjectionOptions`).
        const options: ProjectionOptions = {
            heads: carriesTriggerHeads(hand[0].ability),
        };
        const expected = projectedAbility(key, hand[0].ability, options);
        const actual = projectedAbility(key, compiledAbilities[0], options);
        if (expected === actual) continue;
        // A closure in the hand-written ability: its body is not comparable
        // with an Effect Script — `roundTripCard`'s `incomparable`, per line.
        if (
            expected.includes(CLOSURE_SENTINEL) &&
            !factoryHeadsDiffer(JSON.parse(expected), JSON.parse(actual))
        ) {
            incomparable = true;
            continue;
        }
        return { kind: "mismatch", line, field, expected, actual };
    }
    return { kind: incomparable ? "incomparable" : "equal", line };
}
