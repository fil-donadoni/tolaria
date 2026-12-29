import { splitSecondSpellOnStack } from "../cards/abilities/splitSecond";
import { countControlledMatching } from "../cards/controlledCount";
import { readEffectivePT } from "../cards/effectivePT";
import { CARD_TYPES, countGraveyardCardTypes } from "../cards/types";
import type { PermanentFilter } from "../cards/filters";
import type {
    ActivatedAbility,
    ActivationCondition,
    ActivationConditionComparison,
    CardType,
    Color,
    EffectComparisonOp,
    PermanentView,
    TriggerStateView,
} from "../cards/types";
import { activationCapViolation } from "./activationCap";
import { activationRestrictionViolation } from "./activationRestrictions";
import { COLORED_MANA_COLORS, isManaAbilityForRules } from "./constants";
import { exhaustGateOpen } from "./exhaust";
import { sectionAbilityGateOpen } from "../cards/abilities/activatedSectionGate";
import { maxSpeedGateOpen } from "./speed";

/**
 * CR 602.1b / 602.5 — an activated ability's own printed restriction ("Activate only
 * if…", "Activate no more than twice each turn"), carried either as DATA
 * (`activationCondition`, an `ActivationCondition`, issue #3685) or as a
 * `canActivate` closure on the definition. Returns the rejection message, or
 * `null` when the ability carries neither or every one it carries currently
 * holds — both must hold when an ability carries both.
 *
 * The ONE authority the activation mutations (`gre/activation.ts`,
 * `game.ts`), the Bot (`enumerateAbilityMoves` in `gre/moves.ts`,
 * `hasFlexibleActivation` in `gre/evaluate.ts`) and the client affordance
 * (`getStackAbilities` and its siblings in `src/lib/card-utils.ts`) all read —
 * the `loyaltyActivationViolation` / `classLevelActivationViolation` shape, so
 * the enumerator can never offer an activation the server rejects, nor refuse
 * one the server would accept (issue #3441: before this, both Bot sites skipped
 * EVERY ability carrying a closure, and 21 shipped abilities were unreachable).
 *
 * It also answers CR 602.5's OTHER half — a prohibition imposed from outside
 * the ability, by an `activation-restriction` static on the battlefield
 * (Cursed Totem, `activationRestrictionViolation`) — checked first, so every
 * one of those consumers honours it with no second gate to forget. The same
 * goes for a prohibition imposed from the stack (CR 702.61a, split second), which
 * exempts mana abilities.
 *
 * `source` is the instance exactly as the mutation resolves it, from whichever
 * zone the ability functions in (a battlefield permanent, or the graveyard
 * card of an `activateFromGraveyard` ability); `state` is the live game state.
 */
export function activationPreconditionViolation(
    state: TriggerStateView,
    source: PermanentView,
    ability: Pick<
        ActivatedAbility,
        | "canActivate"
        | "activationCondition"
        | "activatableOnlyWhileAttached"
        | "requiresMaxSpeed"
        | "maxActivationsPerTurn"
        | "oncePerTurn"
        | "id"
        | "exhaust"
        | "functionsAtStationCharge"
        | "functionsWhileSolved"
        | "activateFromGraveyard"
        | "useStack"
        | "manaProduced"
        | "manaChoices"
        | "manaColorSource"
        | "getManaChoices"
        | "effects"
    > &
        Partial<Pick<ActivatedAbility, "cost">>
): string | null {
    const isManaAbility = isManaAbilityForRules(ability);
    if (!isManaAbility && splitSecondSpellOnStack(state)) {
        return "Players can't activate abilities that aren't mana abilities while a spell with split second is on the stack.";
    }
    const restricted = activationRestrictionViolation(
        state,
        source.id,
        isManaAbility,
        source
    );
    if (restricted !== null) return restricted;
    // CR 702.151a — "Activate only if this permanent is attached to a creature".
    if (
        ability.activatableOnlyWhileAttached === true &&
        source.attachedTo === undefined
    ) {
        return "Ability cannot be activated right now";
    }
    // CR 702.178a — "Max speed — <ability>": the ability exists only while
    // "your" speed is 4 (`maxSpeedGateOpen`).
    if (!maxSpeedGateOpen(ability, source, state.players)) {
        return "Ability cannot be activated right now";
    }
    // CR 602.5 / 602.5b — the per-turn cap ("Activate only once each turn",
    // "Activate no more than twice each turn"), read through the one cap
    // reader off the source's own tally of THIS ability, before the activation
    // records it.
    const capped = activationCapViolation(ability, source.activationsThisTurn);
    if (capped !== null) return capped;
    // CR 702.177a — an exhaust ability is activated only once.
    if (!exhaustGateOpen(ability, source)) {
        return "Activate only once";
    }
    // CR 722.2a (issue #10528) — an ability printed in a `{N+}` striation
    // exists only at N or more charge counters; CR 702.169d — one printed after
    // a Case's "Solved —" is activated only while the Case is solved.
    if (!sectionAbilityGateOpen(ability, source)) {
        return "Ability cannot be activated right now";
    }
    if (
        ability.activationCondition !== undefined &&
        !activationConditionHolds(state, source, ability.activationCondition)
    ) {
        return "Ability cannot be activated right now";
    }
    if (ability.canActivate === undefined) return null;
    return ability.canActivate(source, state)
        ? null
        : "Ability cannot be activated right now";
}

/**
 * CR 602.1b (issue #3685) — evaluates an `activationCondition` against the
 * activation-time game state. There is no `SpellContext` here (nothing has
 * been announced or bound), so this reads only the subset
 * `activationConditionErrors` accepts: a comparison — or an `anyOf` of
 * comparisons, true when one holds — of literal integers, `count`s of a
 * public-cardinality zone or of the battlefield, the per-turn player tallies
 * (cards that left a graveyard, permanents sacrificed, permanents entered,
 * life lost) and the source's own power. "controller"
 * is the SOURCE's controller (CR 109.5 — "your" on a permanent means its
 * controller); "opponent" is that controller's one opponent.
 *
 * Fail-CLOSED on anything outside that subset — the validator rejects it at
 * authoring time, so reaching it here means a definition skipped validation,
 * and an unreadable restriction must never let an activation through.
 */
export function activationConditionHolds(
    state: TriggerStateView,
    source: PermanentView,
    condition: ActivationCondition
): boolean {
    // The validator IS the subset's definition, so the evaluator cannot drift
    // from it: an unvalidated wrong zone or a `filter` refuses, never counts.
    if (activationConditionErrors(condition).length > 0) return false;
    if ("anyOf" in condition) {
        return condition.anyOf.some((c) => comparisonHolds(state, source, c));
    }
    return comparisonHolds(state, source, condition);
}

/**
 * CR 109.5 — the same grammar asked about a PLAYER, with no source object: a
 * mode count read as `playerId` announces (CR 700.2a / 700.2b). "controller"
 * is that player; `sourcePower` has no source to read and fails closed.
 */
export function playerConditionHolds(
    state: TriggerStateView,
    playerId: string,
    condition: ActivationCondition
): boolean {
    const noSource: PermanentView = {
        id: "",
        card: { id: "" },
        controllerId: playerId,
        ownerId: playerId,
        types: [],
        subtypes: [],
        isTapped: false,
    };
    return activationConditionHolds(state, noSource, condition);
}

/** One validated comparison, `left <op> right`. */
function comparisonHolds(
    state: TriggerStateView,
    source: PermanentView,
    condition: ActivationConditionComparison
): boolean {
    const left = activationConditionValue(state, source, condition.left);
    const right = activationConditionValue(state, source, condition.right);
    if (left === undefined || right === undefined) return false;
    return compare(left, condition.op, right);
}

/** One numeric operand of an activation condition, or `undefined` for a shape
 *  outside the activation-time subset. */
function activationConditionValue(
    state: TriggerStateView,
    source: PermanentView,
    value: unknown
): number | undefined {
    if (typeof value === "number") return value;
    if (typeof value !== "object" || value === null) return undefined;
    if ("cardsLeftGraveyardThisTurn" in value) {
        return playerTally(
            state,
            source,
            value.cardsLeftGraveyardThisTurn,
            (p) => p.leftGraveyardThisTurn ?? 0
        );
    }
    if ("sacrificedThisTurn" in value) {
        const matches = typeLineMatcher(value.sacrificedThisTurn);
        return playerTally(
            state,
            source,
            value.sacrificedThisTurn,
            (p) => (p.sacrificedThisTurn ?? []).filter(matches).length
        );
    }
    if ("enteredThisTurn" in value) {
        const matches = typeLineMatcher(value.enteredThisTurn);
        return playerTally(state, source, value.enteredThisTurn, (p) =>
            (p.enteredUnderControlThisTurn ?? [])
                .filter(matches)
                .reduce((n, r) => n + r.count, 0)
        );
    }
    if ("lifeLostThisTurn" in value) {
        return playerTally(
            state,
            source,
            value.lifeLostThisTurn,
            (p) => state.lifeLostThisTurn?.[p.id] ?? 0
        );
    }
    if ("sourcePower" in value) {
        // CR 208.3 — a noncreature permanent has no power to compare.
        return source.types.includes("Creature")
            ? readEffectivePT(source, state).power
            : undefined;
    }
    if (!("count" in value)) return undefined;
    const spec = (value as { count: Record<string, unknown> }).count;
    const filter = battlefieldFilterOf(spec.filter);
    // CR 205.2a — a filtered graveyard count reads printed card types alone.
    const matchesTypes = typeLineMatcher({ filter: spec.filter });
    // CR 404.2 / 402.3 — a graveyard's contents and a hand's SIZE are what
    // every player can see (a hand's cards are hidden, not how many there are).
    // CR 400.2 — the battlefield is public: the permanents a player controls
    // that the filter matches.
    const sizeOf = (p: TriggerStateView["players"][number]): number =>
        spec.zone === "battlefield"
            ? countControlledMatching(p, filter, source)
            : spec.zone === "graveyard"
              ? (p.graveyard ?? []).filter((c) =>
                    matchesTypes({ types: c.types, subtypes: [] })
                ).length
              : p.hand.length;
    const players = scopedPlayers(state, source, spec);
    if (players === undefined) return undefined;
    // Delirium (CR 207.2c ability word): the distinct card types AMONG the
    // scoped graveyards, a tally over their union rather than a per-player sum.
    const total =
        spec.countTypes === true
            ? countGraveyardCardTypes(players.flatMap((p) => p.graveyard ?? []))
            : players.reduce((n, p) => n + sizeOf(p), 0);
    return total * ((spec.times as number | undefined) ?? 1);
}

/** A per-turn player tally summed over the player `of` names (CR 109.5 —
 *  "your" is the source's controller), `undefined` when that player cannot
 *  be resolved. */
function playerTally(
    state: TriggerStateView,
    source: PermanentView,
    spec: unknown,
    read: (p: TriggerStateView["players"][number]) => number
): number | undefined {
    const of = (spec as { of?: unknown } | null)?.of;
    const players = scopedPlayers(state, source, { controller: of });
    if (players === undefined) return undefined;
    return players.reduce((n, p) => n + read(p), 0);
}

/** A validated operand's type-line `filter` as a predicate over a per-turn
 *  permanent record (CR 205.2a / 205.3a): each field any-of, both required. */
export function typeLineMatcher(
    spec: unknown
): (record: {
    types: ReadonlyArray<string>;
    subtypes: ReadonlyArray<string>;
}) => boolean {
    const filter = (
        spec as { filter?: { type?: unknown; subtype?: unknown } } | null
    )?.filter;
    const types = anyOfList(filter?.type);
    const subtypes = anyOfList(filter?.subtype);
    return (r) =>
        (types === undefined || r.types.some((t) => types.includes(t))) &&
        (subtypes === undefined ||
            r.subtypes.some((s) => subtypes.includes(s)));
}

/** A literal-or-list filter field as a list, `undefined` when absent. */
function anyOfList(value: unknown): unknown[] | undefined {
    if (value === undefined) return undefined;
    return Array.isArray(value) ? value : [value];
}

/**
 * CR 109.5 — whose zone a `count` reads. "opponent" is the controller's ONE
 * opponent, as the interpreter resolves it in the two-seat games this engine
 * runs; a table with any other number of opponents is outside what the
 * comparison means ("an opponent controls more lands than you" is a claim
 * about SOME opponent, not their sum), so it reads as `undefined` and the
 * restriction fails closed.
 */
function scopedPlayers(
    state: TriggerStateView,
    source: PermanentView,
    spec: Record<string, unknown>
): TriggerStateView["players"] | undefined {
    if (spec.acrossAllPlayers === true) return state.players;
    if (spec.controller === "opponent") {
        const opponents = state.players.filter(
            (p) => p.id !== source.controllerId
        );
        return opponents.length === 1 ? opponents : undefined;
    }
    return state.players.filter((p) => p.id === source.controllerId);
}

/** The activation-time `filter` (literal `type` / `color` only — the validator
 *  refuses every other key) as the `PermanentFilter` the board count reads.
 *  Both fields are any-of in either vocabulary. */
function battlefieldFilterOf(filter: unknown): PermanentFilter {
    if (typeof filter !== "object" || filter === null) return {};
    const f = filter as {
        type?: CardType | CardType[];
        color?: Color | Color[];
    };
    return {
        ...(f.type !== undefined ? { types: f.type } : {}),
        ...(f.color !== undefined ? { colors: f.color } : {}),
    };
}

/** CR 107 — number comparison. */
function compare(left: number, op: EffectComparisonOp, right: number): boolean {
    switch (op) {
        case "eq":
            return left === right;
        case "ne":
            return left !== right;
        case "lt":
            return left < right;
        case "le":
            return left <= right;
        case "gt":
            return left > right;
        case "ge":
            return left >= right;
    }
}

const COMPARISON_OPS: ReadonlySet<string> = new Set<EffectComparisonOp>([
    "eq",
    "ne",
    "lt",
    "le",
    "gt",
    "ge",
]);

/** The `count` spec keys an activation condition may carry. */
const COUNT_KEYS: ReadonlySet<string> = new Set([
    "zone",
    "controller",
    "acrossAllPlayers",
    "times",
    "filter",
    "countTypes",
]);

/** The `filter` keys a battlefield count may carry at activation time: the
 *  fields every board view reads (CR 205.2a types, CR 105.2 colours). A
 *  supertype is not on the raw engine view (CR 205.4a), a subtype ref or a
 *  name ref needs a binding, and the rest have no activation-time reading. */
const BATTLEFIELD_FILTER_KEYS: ReadonlySet<string> = new Set(["type", "color"]);

/** The `filter` keys a graveyard count may carry: `types` is on every view of
 *  a graveyard's cards, nothing else a filter asks about is. */
const GRAVEYARD_FILTER_KEYS: ReadonlySet<string> = new Set(["type"]);

const TYPE_WORDS: ReadonlySet<string> = new Set(CARD_TYPES);
const COLOR_WORDS: ReadonlySet<string> = new Set(COLORED_MANA_COLORS);

/**
 * CR 602.1b (issue #3685) — the `ActivationCondition` grammar,
 * as a list of errors (empty = accepted). The authority on what
 * `activationConditionHolds` can evaluate: a comparison (`left`, `op`,
 * `right`) whose operands are each an integer literal or a `count` over the
 * controller's (`controller: "controller"`), the opponent's
 * (`controller: "opponent"`) or every player's (`acrossAllPlayers: true`)
 * graveyard, hand or battlefield, optionally scaled by `times`. A
 * battlefield count carries a `filter` of literal `type` / `color` only
 * (issue #5258 — "Activate only if you control five or more lands"), a
 * graveyard count one of literal `type` only ("eight or more permanent cards
 * in your graveyard"). Only a
 * graveyard count carries `countTypes: true` (Delirium's "four or more card
 * types among cards in your graveyard"): a graveyard's contents are public and
 * `types` is on every view of them. An operand may also be a per-turn player
 * tally: `cardsLeftGraveyardThisTurn` (CR 400.7), `lifeLostThisTurn`
 * (CR 119.3), `sacrificedThisTurn` (CR 701.21a) or `enteredThisTurn`
 * (CR 603.6a), the last two filtered by literal `type` / `subtype`; or
 * `sourcePower: true`, the source's effective power (CR 613.4). `anyOf` lists two or
 * more such comparisons for "Activate only if A or if B".
 *
 * Everything else is refused, because it means something only during
 * resolution or reads what this evaluator cannot see: a binding / picks /
 * announced-target predicate (nothing is bound or announced before the
 * ability is activated), a `ref` operand, a hidden-zone `filter` or any other
 * filter key (the full card filter matcher lives on `SpellContext`), and the
 * `library` zone.
 */
export function activationConditionErrors(condition: unknown): string[] {
    if (typeof condition !== "object" || condition === null) {
        return ["activationCondition must be an ActivationCondition object"];
    }
    const keys = Object.keys(condition).sort().join(",");
    if (keys !== "anyOf")
        return comparisonErrors(condition, "activationCondition");
    // "Activate only if A or if B": two or more comparisons, never nested.
    const list = (condition as { anyOf: unknown }).anyOf;
    if (!Array.isArray(list) || list.length < 2) {
        return ["activationCondition.anyOf must list two or more comparisons"];
    }
    return list.flatMap((entry, i) =>
        comparisonErrors(entry, `activationCondition.anyOf[${i}]`)
    );
}

/** One comparison `{ left, op, right }` of the activation-time subset. */
function comparisonErrors(condition: unknown, label: string): string[] {
    if (typeof condition !== "object" || condition === null) {
        return [`${label} must be a comparison object`];
    }
    const pred = condition as Record<string, unknown>;
    const keys = Object.keys(pred).sort().join(",");
    if (keys !== "left,op,right") {
        return [
            `${label} accepts only a comparison predicate { left, op, right } — got { ${keys} }, which needs a resolution context (bindings, picks, announced targets) an activation does not have`,
        ];
    }
    const errors: string[] = [];
    if (typeof pred.op !== "string" || !COMPARISON_OPS.has(pred.op)) {
        errors.push(
            `${label}: unknown comparison op ${JSON.stringify(pred.op)}`
        );
    }
    // An entry tally only grows within a turn, and loop recognition leaves it
    // out of the state it compares because of that (`loopFingerprint.ts`): a
    // restriction it could CLOSE again would end a loop certified as endless.
    const lowerBound =
        (pred.op === "ge" || pred.op === "gt") &&
        typeof pred.right === "number";
    if (!lowerBound && [pred.left, pred.right].some(isEntryTally)) {
        errors.push(
            `${label}: an enteredThisTurn tally is read only as a lower bound (left, "ge" or "gt" a literal)`
        );
    }
    const sideList = ["left", "right"] as const;
    for (let i = 0; i < sideList.length; i++) {
        const side = sideList[i];
        errors.push(
            ...operandErrors(pred[side]).map((e) => `${label}.${side}: ${e}`)
        );
    }
    return errors;
}

function isEntryTally(value: unknown): boolean {
    return (
        typeof value === "object" &&
        value !== null &&
        "enteredThisTurn" in value
    );
}

function operandErrors(value: unknown): string[] {
    if (typeof value === "number") {
        return Number.isInteger(value) ? [] : ["a literal must be an integer"];
    }
    const tally = tallyOperandErrors(value);
    if (tally !== undefined) return tally;
    if (
        typeof value === "object" &&
        value !== null &&
        Object.keys(value).join(",") === "sourcePower"
    ) {
        return (value as { sourcePower: unknown }).sourcePower === true
            ? []
            : ["sourcePower must be the literal true"];
    }
    if (
        typeof value !== "object" ||
        value === null ||
        Object.keys(value).join(",") !== "count"
    ) {
        return [
            `operand ${JSON.stringify(value)} is neither an integer, a { count }, a { sourcePower } nor a per-turn tally (${[...TALLY_KEYS.keys()].join(", ")}) — only those are readable at activation time`,
        ];
    }
    const spec = (value as { count: unknown }).count;
    if (typeof spec !== "object" || spec === null) {
        return ["count must be an EffectCountSpec object"];
    }
    const s = spec as Record<string, unknown>;
    const errors: string[] = [];
    const keyList = Object.keys(s);
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        if (!COUNT_KEYS.has(key)) {
            errors.push(
                `count.${key} is not readable at activation time (accepted: ${[...COUNT_KEYS].join(", ")})`
            );
        }
    }
    if (
        s.zone !== "graveyard" &&
        s.zone !== "hand" &&
        s.zone !== "battlefield"
    ) {
        errors.push(
            `count.zone ${JSON.stringify(s.zone)} — only "graveyard", "hand" and "battlefield" are counted at activation time`
        );
    }
    if (s.filter !== undefined) {
        errors.push(...filterErrors(s.zone, s.filter));
    }
    if (s.countTypes !== undefined) {
        if (s.countTypes !== true) {
            errors.push("count.countTypes must be the literal true");
        }
        if (s.filter !== undefined) {
            errors.push("count.countTypes tallies every card, with no filter");
        }
        if (s.zone !== "graveyard") {
            errors.push(
                `count.countTypes on ${JSON.stringify(s.zone)} — only a graveyard count tallies card types at activation time`
            );
        }
    }
    const scoped = s.controller === "controller" || s.controller === "opponent";
    const everyone = s.acrossAllPlayers === true;
    if (scoped === everyone) {
        errors.push(
            'count needs exactly one scope: controller: "controller" | "opponent" or acrossAllPlayers: true'
        );
    }
    if (
        s.times !== undefined &&
        !(
            typeof s.times === "number" &&
            Number.isInteger(s.times) &&
            s.times > 0
        )
    ) {
        errors.push("count.times must be a positive integer");
    }
    return errors;
}

/** The per-turn player tallies and the keys each accepts (CR 400.7 — cards
 *  that left a graveyard; CR 119.3 — life lost; CR 701.21a — permanents
 *  sacrificed; CR 603.6a — permanents entered). Only the two over permanent
 *  records take a type-line `filter`. */
const TALLY_KEYS: ReadonlyMap<string, readonly string[]> = new Map([
    ["cardsLeftGraveyardThisTurn", ["of"]],
    ["lifeLostThisTurn", ["of"]],
    ["sacrificedThisTurn", ["of", "filter"]],
    ["enteredThisTurn", ["of", "filter"]],
]);

/** The errors of a per-turn player tally (`TALLY_KEYS`), or `undefined` when
 *  `value` is not one. */
function tallyOperandErrors(value: unknown): string[] | undefined {
    if (typeof value !== "object" || value === null) return undefined;
    const keys = Object.keys(value);
    if (keys.length !== 1) return undefined;
    const kind = keys[0];
    const allowed = TALLY_KEYS.get(kind);
    if (allowed === undefined) return undefined;
    const spec = (value as Record<string, unknown>)[kind];
    if (typeof spec !== "object" || spec === null) {
        return [`${kind} must be an object`];
    }
    const s = spec as Record<string, unknown>;
    const errors: string[] = [];
    const specKeys = Object.keys(s);
    for (let i = 0; i < specKeys.length; i++) {
        if (!allowed.includes(specKeys[i])) {
            errors.push(
                `${kind}.${specKeys[i]} is not readable at activation time (accepted: ${allowed.join(", ")})`
            );
        }
    }
    if (s.of !== "controller" && s.of !== "opponent") {
        errors.push(`${kind}.of must be "controller" or "opponent"`);
    }
    if (s.filter !== undefined && allowed.includes("filter")) {
        errors.push(...typeLineFilterErrors(kind, s.filter));
    }
    return errors;
}

/** A permanent record's `filter`: literal card types (CR 205.2a) and
 *  subtypes (CR 205.3a), each a word or a non-empty list. */
function typeLineFilterErrors(kind: string, filter: unknown): string[] {
    if (typeof filter !== "object" || filter === null) {
        return [`${kind}.filter must be an object`];
    }
    const errors: string[] = [];
    const entries = Object.entries(filter);
    for (let i = 0; i < entries.length; i++) {
        const [key, value] = entries[i];
        if (key !== "type" && key !== "subtype") {
            errors.push(
                `${kind}.filter.${key} is not readable at activation time (accepted: type, subtype)`
            );
            continue;
        }
        const values: unknown[] = Array.isArray(value) ? value : [value];
        const ok =
            values.length > 0 &&
            values.every(
                (v) =>
                    typeof v === "string" &&
                    (key === "subtype" ? v.length > 0 : TYPE_WORDS.has(v))
            );
        if (!ok) {
            errors.push(
                `${kind}.filter.${key} must be a literal ${key === "type" ? "card type" : "subtype"} or a non-empty list of them`
            );
        }
    }
    return errors;
}

/** A count's `filter`: literal card types and colours on the battlefield
 *  (`BATTLEFIELD_FILTER_KEYS`), literal card types in a graveyard
 *  (`GRAVEYARD_FILTER_KEYS`), nothing else. */
function filterErrors(zone: unknown, filter: unknown): string[] {
    if (zone !== "battlefield" && zone !== "graveyard") {
        return [
            `count.filter on ${JSON.stringify(zone)} — only a battlefield or graveyard count is filtered at activation time`,
        ];
    }
    const allowed =
        zone === "battlefield"
            ? BATTLEFIELD_FILTER_KEYS
            : GRAVEYARD_FILTER_KEYS;
    if (typeof filter !== "object" || filter === null) {
        return ["count.filter must be an EffectCardFilter object"];
    }
    const errors: string[] = [];
    const entries2 = Object.entries(filter);
    for (let i = 0; i < entries2.length; i++) {
        const [key, value] = entries2[i];
        if (!allowed.has(key)) {
            errors.push(
                `count.filter.${key} is not readable at activation time (accepted: ${[...allowed].join(", ")})`
            );
            continue;
        }
        const vocabulary = key === "type" ? TYPE_WORDS : COLOR_WORDS;
        const values: unknown[] = Array.isArray(value) ? value : [value];
        if (
            values.length === 0 ||
            !values.every((v) => typeof v === "string" && vocabulary.has(v))
        ) {
            errors.push(
                `count.filter.${key} must be a literal ${key === "type" ? "card type" : "colour"} or a non-empty list of them`
            );
        }
    }
    return errors;
}
