/**
 * Candidate Trigger Descriptors for one hand-written trigger (ADR 0182 §6).
 *
 *  - A FACTORY CALL is rewritten syntactically: `TRIGGER_FACTORY_TABLE` names
 *    where each argument lives — a head field, a descriptor field, derived by
 *    the expander (dropped: the proof decides), or an exception with no place
 *    (refused, and the exception is the residue's vocabulary item). One
 *    candidate per head kind the factory serves.
 *  - A RAW CLOSURE is inferred: every head of the inference vocabulary whose
 *    expansion listens to the same events and answers the same on the corpus
 *    is a candidate (seed: the head-inference prototype kept with
 *    `docs/research/capability-derivation-feasibility.md`).
 *
 * A candidate is only a candidate: `proveCandidate` expands it through the
 * real seam (`resolveCompiledTrigger`) and runs the equivalence comparison.
 */

import {
    resolveCompiledTrigger,
    type AuthoredTriggerDescriptor,
    type TriggerHead,
} from "../../../convex/cards/compiledTriggers";
import {
    TRIGGER_FACTORY_TABLE,
    type ArgPlace,
    type TriggerFactoryRow,
} from "../../../convex/cards/triggerFactoryTable";
import type { TriggeredAbility } from "../../../convex/cards/types";
import { buildCorpus } from "./corpus";
import {
    compareAbilities,
    eventsOf,
    type EquivalenceResult,
} from "./equivalence";
import { answer } from "./readSet";

/** The descriptor fields an authored descriptor may carry beside its head. */
export const DESCRIPTOR_FIELDS: ReadonlySet<string> = new Set([
    "id",
    "oracleText",
    "maxTriggersPerTurn",
    "oncePerTurnAction",
    "zone",
    "targetRequirement",
    "resolvesIfTargetsIllegal",
    "effects",
    "modes",
    "additionalCostTwin",
    "resolve",
]);

/** Fields a head derives (or a reader restates): dropped from a raw closure's
 *  literal, the proof checking the derived value equals the authored one. */
export const DERIVED_RAW_FIELDS: ReadonlySet<string> = new Set([
    "event",
    "matches",
    "etbAbility",
    "gate",
    "phaseScope",
    "phaseStep",
    "sourceTapCondition",
    // CR 603.2c — "one or more": the heads that can say it carry it.
    "oncePerEventBatch",
]);

/** How one candidate is written back: a head field's source, or JSON. */
export interface Candidate {
    readonly head: TriggerHead;
    /** Factory path: head field → the call argument whose text it takes. */
    readonly headArgs?: Readonly<Record<string, string>>;
    /** Factory path: descriptor field → the call argument whose text it takes. */
    readonly descriptorArgs?: Readonly<Record<string, string>>;
    readonly descriptor: AuthoredTriggerDescriptor;
}

/** A refusal: the vocabulary item it waits for, and the detail. */
export interface Refusal {
    readonly item: string;
    readonly detail: string;
}

export type CandidateSet =
    | { readonly ok: true; readonly candidates: readonly Candidate[] }
    | { readonly ok: false; readonly refusal: Refusal };

function rowOf(factory: string): TriggerFactoryRow | undefined {
    return Object.values(TRIGGER_FACTORY_TABLE).find(
        (row) => row.factory === factory
    );
}

const IDENT = /^[A-Za-z]+$/;

/** The body fields every descriptor takes from the old ability as-is. */
function bodyOf(old: TriggeredAbility): Record<string, unknown> {
    const out: Record<string, unknown> = {
        id: old.id,
        oracleText: old.oracleText,
    };
    if (old.resolve !== undefined) out.resolve = old.resolve;
    else out.effects = old.effects ?? [];
    return out;
}

/** Factory path: the candidates for `factory(args)` where `argNames` are the
 *  call's argument keys, values read off the built ability. */
export function factoryCandidates(
    factory: string,
    argNames: readonly string[],
    old: TriggeredAbility
): CandidateSet {
    const row = rowOf(factory);
    if (row === undefined)
        return refuse(`factory ${factory}`, "no row in TRIGGER_FACTORY_TABLE");
    // The keyword is the authored form: the card declares it in
    // `staticAbilities` and the expander builds the trigger, by hand.
    if ("keywordExpander" in row)
        return refuse(`keyword ${factory}`, row.keywordExpander);
    if (row.kinds.length === 0)
        return refuse(`factory ${factory}`, "no head kind serves this factory");
    const args = row.args as Readonly<Record<string, ArgPlace>>;
    const given = (old.factoryHead ?? {}) as Record<string, unknown>;
    const headFields: Record<string, unknown> = {};
    const headArgs: Record<string, string> = {};
    const descriptorArgs: Record<string, string> = {};
    const extra: Record<string, unknown> = {};
    for (const name of argNames) {
        if (name === "id" || name === "oracleText" || name === "effects")
            continue;
        const place = args[name];
        if (place === undefined)
            return refuse(
                `${factory}.${name}`,
                "argument not in the factory table"
            );
        // A `resolve` argument lands here too: every row names it an
        // exception. The factory wraps it (narrowing the event, passing extra
        // arguments) and a descriptor's `resolve` is called bare, so the body
        // cannot be copied across unchanged.
        if ("exception" in place)
            return refuse(`${factory}.${name}`, place.exception);
        if ("derived" in place) continue;
        if ("descriptor" in place) {
            const key = place.descriptor as string;
            if (key === "condition")
                return refuse(
                    `${factory}.${name}`,
                    "a closure condition: the TriggerCondition vocabulary cannot say it"
                );
            const value =
                name in given
                    ? given[name]
                    : (old as unknown as Record<string, unknown>)[key];
            extra[key] = value;
            descriptorArgs[key] = name;
            continue;
        }
        if (!IDENT.test(place.head))
            return refuse(
                `${factory}.${name}`,
                `composite head place: ${place.head}`
            );
        const value = given[name];
        if (typeof value === "function")
            return refuse(
                `${factory}.${name}`,
                "a function argument has no head place"
            );
        headFields[place.head] = value;
        headArgs[place.head] = name;
    }
    const candidates: Candidate[] = [];
    for (const kind of row.kinds) {
        const head = { kind, ...row.fixed, ...headFields } as TriggerHead;
        candidates.push({
            head,
            headArgs,
            descriptorArgs,
            descriptor: {
                ...bodyOf(old),
                ...extra,
                head,
            } as AuthoredTriggerDescriptor,
        });
    }
    return { ok: true, candidates };
}

function refuse(item: string, detail: string): CandidateSet {
    return { ok: false, refusal: { item, detail } };
}

// --- Inference vocabulary ----------------------------------------------------

const PERMANENT_SCOPES = [
    "self",
    "yours",
    "opponents",
    "any",
    "another-yours",
    "any-other",
    "host",
] as const;
const LEFT_SCOPES = PERMANENT_SCOPES.filter((s) => s !== "host");
const FILTERS = [
    undefined,
    { types: ["Creature"] },
    { types: ["Land"] },
    { types: ["Artifact"] },
    { types: ["Enchantment"] },
    { types: ["Planeswalker"] },
];
const ONE_ONE_CREATURE = {
    types: ["Creature"],
    powerAtLeast: 1,
    powerAtMost: 1,
    toughnessAtLeast: 1,
    toughnessAtMost: 1,
};
const PHASES = [
    "UPKEEP",
    "DRAW",
    "PRECOMBAT_MAIN",
    "BEGINNING_OF_COMBAT",
    "DECLARE_ATTACKERS",
    "DECLARE_BLOCKERS",
    "COMBAT_DAMAGE",
    "END_OF_COMBAT",
    "POSTCOMBAT_MAIN",
    "END_STEP",
];

const COLORS = ["W", "U", "B", "R", "G"] as const;

function withFilter<T extends object>(head: T, filter: unknown): T {
    return filter === undefined ? head : { ...head, filter };
}

/** Every head the inference tries, most specific shapes first. */
export function inferenceVocabulary(): TriggerHead[] {
    const out: object[] = [];
    for (const scope of PERMANENT_SCOPES)
        for (const filter of FILTERS) {
            out.push(withFilter({ kind: "entered", scope }, filter));
            out.push(withFilter({ kind: "tapped", scope }, filter));
            // CR 701.43a — exert, either payment site.
            out.push(withFilter({ kind: "exerted", scope }, filter));
        }
    for (const scope of PERMANENT_SCOPES) {
        // CR 305.1 — "whenever [you / a player] PLAY[S] a land"; never
        // the source itself, which is not played while it has the ability.
        if (scope !== "self")
            out.push({
                kind: "entered",
                scope,
                filter: { types: ["Land"] },
                played: true,
            });
        // CR 400.3 — "enters from your graveyard".
        out.push({ kind: "entered", scope, fromGraveyard: "yours" });
        // CR 208.1 — "a 1/1 creature": an exact P/T, both bounds per axis.
        out.push({ kind: "entered", scope, filter: ONE_ONE_CREATURE });
    }
    for (const scope of PERMANENT_SCOPES) {
        out.push({ kind: "died", scope });
        out.push({ kind: "attacks", scope });
        out.push({ kind: "attacks-or-blocks", scope });
    }
    // CR 506.5 / 508.1 / 508.3a — the attack head narrowed by a count of the
    // declaration ("attacks alone", "two or more … attack") and by the
    // defender ("attacks a player"), per subject scope; `self` left off.
    for (const scope of PERMANENT_SCOPES) {
        const subject = scope === "self" ? {} : { scope };
        out.push({ kind: "attacks", ...subject, alone: true });
        for (const attacking of [undefined, "player"])
            for (const attackersAtLeast of [undefined, 2]) {
                if (attacking === undefined && attackersAtLeast === undefined)
                    continue;
                out.push({
                    kind: "attacks",
                    ...subject,
                    ...(attacking !== undefined ? { attacking } : {}),
                    ...(attackersAtLeast !== undefined
                        ? { attackersAtLeast }
                        : {}),
                });
            }
    }
    // CR 509.1h — "[enchanted creature / a creature you control] attacks and
    // isn't blocked"; the source itself is the bare kind below.
    for (const scope of PERMANENT_SCOPES)
        if (scope !== "self") out.push({ kind: "attacks-unblocked", scope });
    // CR 509.3 — the three block heads, per subject scope, with and without
    // the object "a creature" (CR 509.3b / 509.3d). `self` is the scope left
    // off, the descriptor a compiled self head carries.
    for (const kind of [
        "blocks",
        "becomes-blocked",
        "blocks-or-becomes-blocked",
    ])
        for (const scope of PERMANENT_SCOPES) {
            for (const perPair of [false, true])
                out.push({
                    kind,
                    ...(scope === "self" ? {} : { scope }),
                    ...(perPair ? { perPair: true } : {}),
                });
            // CR 509.3b / 509.3d — the object's colour ("becomes blocked by
            // a GREEN creature"), on the pair reading that names it.
            for (const color of COLORS)
                out.push({
                    kind,
                    ...(scope === "self" ? {} : { scope }),
                    perPair: true,
                    objectFilter: { colors: [color] },
                });
        }
    for (const scope of LEFT_SCOPES)
        for (const filter of FILTERS) {
            out.push(withFilter({ kind: "left", scope }, filter));
            out.push(withFilter({ kind: "sacrificed", scope }, filter));
            out.push(withFilter({ kind: "left-to-graveyard", scope }, filter));
            for (const toZone of [
                ["graveyard"],
                ["exile"],
                ["hand"],
                ["library"],
            ])
                out.push(withFilter({ kind: "left", scope, toZone }, filter));
        }
    // CR 603.10a — "when the token leaves the battlefield": the token linked
    // to the source, no filter to narrow the one permanent it names.
    out.push({ kind: "left", scope: "linked-token" });
    for (const kind of [
        "enters-or-leaves",
        "enters-or-sacrificed",
        "enters-or-attacks",
        "enters-or-upkeep",
        "combat-damage-to-player",
        "attacks-unblocked",
        "turned-face-up",
        "transforms",
        "cycled",
        "library-to-graveyard",
    ])
        out.push({ kind });
    for (const scope of ["host", "any"])
        out.push({ kind: "tapped-for-mana", scope });
    for (const scope of [
        undefined,
        "host",
        "yours",
        "another-yours",
        "you-or-yours",
    ])
        for (const by of [undefined, "you", "opponent"])
            for (const sourceKind of [undefined, "spell"])
                out.push({
                    kind: "became-target",
                    ...(scope ? { scope } : {}),
                    ...(by ? { by } : {}),
                    ...(sourceKind ? { sourceKind } : {}),
                });
    for (const scope of ["you", "opponent", "any", "self"])
        for (const filter of [
            undefined,
            { types: ["Creature"] },
            { types: ["Instant", "Sorcery"] },
            { types: ["Artifact"] },
            { types: ["Enchantment"] },
            { excludeTypes: ["Creature"] },
        ])
            out.push(withFilter({ kind: "spell-cast", scope }, filter));
    // CR 702.33d — "whenever [you / an opponent / a player] kicks a spell",
    // with the same spell filters the cast head is tried with.
    for (const scope of ["you", "opponents", "any"])
        for (const filter of [
            undefined,
            { types: ["Creature"] },
            { types: ["Instant", "Sorcery"] },
            { excludeTypes: ["Creature"] },
        ])
            out.push(withFilter({ kind: "spell-kicked", scope }, filter));
    // CR 701.17a — "whenever [you / an opponent / a player] mills a <type>
    // card" and "when this card is milled"; a "one or more" closure gets
    // `oncePerEventBatch` from `inferredCandidates`.
    for (const scope of ["self", "yours", "opponents", "any"])
        for (const filter of [
            undefined,
            { types: ["Creature"] },
            { excludeTypes: ["Land"] },
        ])
            out.push(withFilter({ kind: "card-milled", scope }, filter));
    // CR 701.37a — "when this creature becomes monstrous", per scope.
    for (const scope of PERMANENT_SCOPES)
        out.push({ kind: "became-monstrous", scope });
    for (const phase of PHASES)
        for (const scope of ["your", "each", "opponents"])
            out.push({ kind: "phase", phase, scope });
    for (const source of ["self", "yours", "opponents", "any", "host"])
        for (const recipient of ["any", "opponent", "creature", "player"])
            for (const combat of [undefined, true])
                out.push({
                    kind: "damage-dealt",
                    source,
                    recipient,
                    ...(combat ? { combat } : {}),
                });
    for (const scope of ["self", "host", "any"])
        for (const combat of [undefined, true])
            out.push({
                kind: "damage-taken",
                scope,
                ...(combat ? { combat } : {}),
            });
    for (const scope of ["your", "opponents", "each"])
        out.push({ kind: "life-gained", scope });
    // CR 701.9a — "whenever [you / a player / an opponent] discards a card";
    // a "one or more cards" closure gets `oncePerEventBatch` from
    // `inferredCandidates`.
    for (const scope of ["your", "each", "opponents"])
        out.push({ kind: "card-discarded", scope });
    for (const graveyard of ["any", "yours", "opponents"])
        for (const excludeSelf of [undefined, true])
            out.push({
                kind: "graveyard-entry",
                graveyard,
                ...(excludeSelf ? { excludeSelf } : {}),
            });
    out.push({ kind: "graveyard-entry", scope: "self" });
    return out as TriggerHead[];
}

interface Probe {
    readonly head: TriggerHead;
    readonly events: string;
    readonly signature: string;
}

let probes: Probe[] | undefined;

function signature(
    ability: Pick<TriggeredAbility, "matches">,
    events: readonly string[]
): string {
    const corpus = buildCorpus();
    let s = "";
    for (const t of events)
        for (const c of corpus.get(t as never) ?? [])
            s += answer(ability.matches as never, c.event, c.self, c.state);
    return s;
}

/** Every vocabulary head expanded once, with its event set and its answer
 *  signature on the corpus. */
function allProbes(): Probe[] {
    if (probes !== undefined) return probes;
    probes = [];
    for (const head of inferenceVocabulary()) {
        let ability: TriggeredAbility;
        try {
            ability = resolveCompiledTrigger({
                id: "probe",
                oracleText: "probe",
                head,
                effects: [],
            });
        } catch {
            continue;
        }
        const events = eventsOf(ability);
        probes.push({
            head,
            events: events.join(),
            signature: signature(ability, events),
        });
    }
    return probes;
}

/** The most event types a union's split is tried over: two halves of one
 *  Oracle line name two events, a half at most a pair of its own. */
const UNION_MAX_EVENTS = 4;

/**
 * CR 603.2 — the union heads answering as `old.matches` does over an event
 * set no single head listens to: each split of the set into two parts whose
 * halves are vocabulary heads listening to exactly that part and answering
 * there as the closure does. Halves are written in the vocabulary's order,
 * which puts the entering half first, as Oracle prints a union.
 */
function unionHeads(
    old: TriggeredAbility,
    events: readonly string[]
): TriggerHead[] {
    if (events.length < 2 || events.length > UNION_MAX_EVENTS) return [];
    const all = allProbes();
    const answering = (part: readonly string[]): number[] => {
        const key = part.join();
        const sig = signature(old, part);
        const out: number[] = [];
        for (let i = 0; i < all.length; i++)
            if (all[i].events === key && all[i].signature === sig) out.push(i);
        return out;
    };
    const out: TriggerHead[] = [];
    // The first event always sits in the first part, so no split is tried
    // twice as its mirror.
    const rest = events.slice(1);
    for (let mask = 0; mask < 1 << rest.length; mask++) {
        const first = [events[0], ...rest.filter((_, i) => mask & (1 << i))];
        const second = rest.filter((_, i) => !(mask & (1 << i)));
        if (second.length === 0) continue;
        for (const a of answering(first))
            for (const b of answering(second)) {
                const [x, y] = a < b ? [a, b] : [b, a];
                out.push({
                    kind: "union",
                    heads: [all[x].head, all[y].head],
                } as TriggerHead);
            }
    }
    return out;
}

/** Raw-closure path: the vocabulary heads answering as `old.matches` does. */
export function inferredCandidates(old: TriggeredAbility): CandidateSet {
    const events = eventsOf(old);
    const key = events.join();
    const sameEvents = allProbes().filter((p) => p.events === key);
    if (sameEvents.length === 0) {
        // CR 603.2c — no union half carries "one or more" for the other.
        const unions =
            old.oncePerEventBatch === true ? [] : unionHeads(old, events);
        if (unions.length > 0)
            return {
                ok: true,
                candidates: unions.map((head) => ({
                    head,
                    descriptor: {
                        ...bodyOf(old),
                        ...carried(old),
                        head,
                    } as AuthoredTriggerDescriptor,
                })),
            };
        return refuse(
            `head for ${events.join("+")}`,
            "no head kind listens to this event set"
        );
    }
    const sig = signature(old, events);
    const answering = sameEvents.filter((p) => p.signature === sig);
    if (answering.length === 0)
        return refuse(
            `head for ${events.join("+")}`,
            "no vocabulary head answers as the closure does"
        );
    const heads =
        old.oncePerEventBatch === true
            ? answering
                  .map((p) => ({ ...p.head, oncePerEventBatch: true }))
                  .filter(carriesBatch)
            : answering.map((p) => p.head);
    if (heads.length === 0)
        return refuse(
            `head ${[...new Set(answering.map((p) => p.head.kind))].join("|")} oncePerEventBatch`,
            "no answering head kind carries oncePerEventBatch (CR 603.2c)"
        );
    return {
        ok: true,
        candidates: heads.map((head) => ({
            head: head as TriggerHead,
            descriptor: {
                ...bodyOf(old),
                ...carried(old),
                head,
            } as AuthoredTriggerDescriptor,
        })),
    };
}

/** Whether `head`'s kind says CR 603.2c's "one or more": its expansion
 *  through the seam keeps the flag. A kind with no such field drops it. */
function carriesBatch(head: object): boolean {
    try {
        return (
            resolveCompiledTrigger({
                id: "probe",
                oracleText: "probe",
                head: head as TriggerHead,
                effects: [],
            }).oncePerEventBatch === true
        );
    } catch {
        return false;
    }
}

/** The descriptor fields a raw literal carries over verbatim. */
function carried(old: TriggeredAbility): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const rec = old as unknown as Record<string, unknown>;
    for (const key of DESCRIPTOR_FIELDS)
        if (
            key !== "id" &&
            key !== "oracleText" &&
            key !== "effects" &&
            key !== "resolve" &&
            rec[key] !== undefined
        )
            out[key] = rec[key];
    return out;
}

/** The proof of one candidate: expand it through the seam, compare. */
export function proveCandidate(
    old: TriggeredAbility,
    candidate: Candidate
): EquivalenceResult {
    let next: TriggeredAbility;
    try {
        next = resolveCompiledTrigger(candidate.descriptor);
    } catch (e) {
        return {
            equivalent: false,
            casesCompared: 0,
            disagreements: [{ field: "expand", detail: (e as Error).message }],
            unvariedReads: [],
        };
    }
    return compareAbilities(old, next);
}
