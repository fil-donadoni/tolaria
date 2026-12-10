/**
 * Trigger heads built on the shared TRIGGER SUBJECT (`triggerSubject.ts`,
 * ADR 0182): "when[ever] <subject> <verb>", the subject read once and offered
 * to every verb below.
 *
 * Each verb names what its engine head can MATCH, and nothing more:
 *
 *  - `fields` — the filter fields the verb's event snapshots of the object
 *    (CR 603.10a: a leaves-the-battlefield head looks back at it). A subject
 *    printing a narrowing outside them is refused, never lowered to a filter
 *    that fails closed against an event lacking the field (the entered event
 *    carries no colour, the died event no token flag, the tapped event
 *    neither).
 *  - `scopes` — the subject scopes the engine head takes.
 *  - `creatureNoun` — the verb happens only to creatures (CR 508.3a
 *    attacking, CR 510.1 combat damage, the engine's creature-only
 *    `CREATURE_DIED`), so the noun must name one.
 *
 * This frame is tried AFTER every exact row of `triggerHead.ts`, so a phrase
 * a row already reads keeps the descriptor it has always compiled to; the
 * frame only reaches the phrases no row spells.
 */

import type { TriggerHeadIR } from "./triggerHead";
import {
    namesCreature,
    readTriggerSubject,
    type SubjectFilterIR,
    type SubjectFilterKey,
    type SubjectScope,
    type TriggerSubjectIR,
} from "./triggerSubject";

interface SubjectVerb {
    readonly fields: ReadonlySet<SubjectFilterKey>;
    readonly scopes: ReadonlySet<SubjectScope>;
    readonly creatureNoun: boolean;
    readonly build: (subject: TriggerSubjectIR) => TriggerHeadIR;
}

const ALL_SCOPES: ReadonlySet<SubjectScope> = new Set([
    "any",
    "yours",
    "opponents",
    "another-yours",
    "any-other",
]);

/** CR 205.2a / 205.3 — the type line, which every zone-change event carries. */
const TYPE_FIELDS: ReadonlySet<SubjectFilterKey> = new Set([
    "types",
    "subtypes",
]);

/** The filter without its creature type, when the event already is one. */
function withoutCreatureType(filter: SubjectFilterIR): SubjectFilterIR {
    if (filter.types === undefined) return filter;
    const types = filter.types.filter((t) => t !== "Creature");
    const rest: SubjectFilterIR = { ...filter, types: undefined };
    return Object.fromEntries(
        Object.entries(types.length > 0 ? { ...rest, types } : rest).filter(
            ([, value]) => value !== undefined
        )
    ) as SubjectFilterIR;
}

function isEmpty(filter: SubjectFilterIR): boolean {
    return Object.keys(filter).length === 0;
}

/**
 * The verbs, keyed by their printed words. Every key is one an engine head
 * kind already exists for; a verb whose head takes no subject other than the
 * source ("is turned face up") is absent, so its subject phrases stay refused.
 */
const SUBJECT_VERBS: ReadonlyMap<string, SubjectVerb> = new Map<
    string,
    SubjectVerb
>([
    // CR 603.6a — the entering permanent, by its type line, token status
    // (CR 111.1), power (CR 208.1) and mana value (CR 202.3), as
    // `emitPermanentEntered` snapshots them.
    [
        "enters",
        {
            fields: new Set<SubjectFilterKey>([
                "types",
                "subtypes",
                "isToken",
                "powerAtLeast",
                "powerAtMost",
                "manaValueAtLeast",
                "manaValueAtMost",
            ]),
            scopes: ALL_SCOPES,
            creatureNoun: false,
            build: (subject) => ({
                kind: "enters",
                scope: subject.scope,
                creaturesOnly:
                    subject.filter.types?.includes("Creature") ?? false,
                filter: subject.filter,
            }),
        },
    ],
    // CR 700.4 + CR 603.6c — "dies": the engine's event is `CREATURE_DIED`,
    // which snapshots the creature's types, subtypes and power; the creature
    // type is the event's own, so it is dropped from the filter.
    [
        "dies",
        {
            fields: new Set<SubjectFilterKey>([
                "types",
                "subtypes",
                "powerAtLeast",
                "powerAtMost",
            ]),
            scopes: ALL_SCOPES,
            creatureNoun: true,
            build: (subject) => {
                const filter = withoutCreatureType(subject.filter);
                return {
                    kind: "dies",
                    scope: subject.scope,
                    ...(isEmpty(filter) ? {} : { filter }),
                };
            },
        },
    ],
    // CR 603.6c + CR 603.10a — any exit from the battlefield, read off the
    // `PERMANENT_LEFT` snapshot (types and subtypes).
    [
        "leaves the battlefield",
        {
            fields: TYPE_FIELDS,
            scopes: ALL_SCOPES,
            creatureNoun: false,
            build: (subject) => ({
                kind: "leaves",
                scope: subject.scope,
                ...(isEmpty(subject.filter) ? {} : { filter: subject.filter }),
            }),
        },
    ],
    // CR 603.6c + CR 700.4 — the exit that ends in a graveyard, any permanent
    // type, read off the same `PERMANENT_LEFT` snapshot.
    [
        "is put into a graveyard from the battlefield",
        {
            fields: TYPE_FIELDS,
            scopes: ALL_SCOPES,
            creatureNoun: false,
            build: (subject) => ({
                kind: "left-to-graveyard",
                scope: subject.scope,
                ...(isEmpty(subject.filter) ? {} : { filter: subject.filter }),
            }),
        },
    ],
    // CR 701.26a — a permanent becoming tapped, however it was tapped, read
    // off the `PERMANENT_TAPPED` snapshot (types and subtypes).
    [
        "becomes tapped",
        {
            fields: TYPE_FIELDS,
            scopes: ALL_SCOPES,
            creatureNoun: false,
            build: (subject) => ({
                kind: "becomes-tapped",
                scope: subject.scope,
                ...(isEmpty(subject.filter) ? {} : { filter: subject.filter }),
            }),
        },
    ],
    // CR 508.3a — per attacking creature. The engine head takes a scope and
    // no filter, so only the bare creature noun is read.
    [
        "attacks",
        {
            fields: new Set<SubjectFilterKey>(["types"]),
            scopes: ALL_SCOPES,
            creatureNoun: true,
            build: (subject) => ({ kind: "attacks", scope: subject.scope }),
        },
    ],
    // CR 510.1 + CR 510.2 — combat damage to a player, one firing per
    // creature of yours dealing it; the damage event snapshots the source's
    // types, subtypes and colours (CR 603.10).
    [
        "deals combat damage to a player",
        {
            fields: new Set<SubjectFilterKey>(["types", "subtypes", "colors"]),
            scopes: new Set<SubjectScope>(["yours"]),
            creatureNoun: true,
            build: (subject) => {
                const sourceFilter = withoutCreatureType(subject.filter);
                return {
                    kind: "damage-dealt",
                    source: "creature-yours",
                    recipient: "player",
                    combat: true,
                    ...(isEmpty(sourceFilter) ? {} : { sourceFilter }),
                };
            },
        },
    ],
    // CR 603.2 + CR 115.1 — a creature of yours named as a target. The
    // engine head takes the `yours` scope and no filter.
    [
        "becomes the target of a spell or ability",
        {
            fields: new Set<SubjectFilterKey>(["types"]),
            scopes: new Set<SubjectScope>(["yours"]),
            creatureNoun: true,
            build: () => ({ kind: "becomes-target", scope: "yours" }),
        },
    ],
]);

const VERBS_BY_LENGTH = [...SUBJECT_VERBS.keys()].sort(
    (a, b) => b.length - a.length
);

const OPENER = /^(when|whenever) /i;

/** The verb the span ends with, and the subject phrase before it. */
function splitVerb(
    body: string
): { readonly subject: string; readonly verb: string } | null {
    for (const verb of VERBS_BY_LENGTH)
        if (body.endsWith(` ${verb}`))
            return { subject: body.slice(0, -verb.length - 1), verb };
    return null;
}

/** True when the subject fits what the verb's head can carry. */
function verbTakes(verb: SubjectVerb, subject: TriggerSubjectIR): boolean {
    if (!verb.scopes.has(subject.scope)) return false;
    const keys = Object.keys(subject.filter) as SubjectFilterKey[];
    if (!keys.every((k) => verb.fields.has(k))) return false;
    return !verb.creatureNoun || namesCreature(subject.filter);
}

/**
 * "when[ever] <subject> <verb>" as a head, or `null` when the subject is
 * outside the shared grammar or the verb's head cannot carry it.
 */
export function matchSubjectHead(span: string): TriggerHeadIR | null {
    const opener = OPENER.exec(span);
    if (opener === null) return null;
    const split = splitVerb(span.slice(opener[0].length));
    if (split === null) return null;
    const verb = SUBJECT_VERBS.get(split.verb)!;
    const subject = readTriggerSubject(split.subject);
    if (subject === null || !verbTakes(verb, subject)) return null;
    return verb.build(subject);
}

/** The verbs the shared subject is offered to (tests sweep it). */
export const SUBJECT_HEAD_VERBS: readonly string[] = [...SUBJECT_VERBS.keys()];
