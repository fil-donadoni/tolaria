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
 *    carries no colour, the died event no colour, the tapped event
 *    neither).
 *  - `scopes` — the subject scopes the engine head takes.
 *  - `creatureNoun` — the verb happens only to creatures (CR 508.3a
 *    attacking, CR 510.1 combat damage, the engine's creature-only
 *    `CREATURE_DIED`), so the noun must name one.
 *  - `host` — the head for the source's HOST ("equipped creature attacks",
 *    CR 301.5a / CR 303.4b), present only where the engine head has a `host`
 *    scope.
 *  - `orSelf` — the head for "<self> or another <subject>" (CR 201.5 +
 *    CR 109.2), present only where the lowering checks the printed source
 *    against the subject (`lower.ts`, `selfOrAnotherRefusal`).
 *  - `self` — the head for the source itself ("this creature", CR 201.5 +
 *    CR 109.2), read only inside an event union (`matchUnionHead`): a lone
 *    self phrase is the exact table's (`SELF_HEADS`), and the union's halves
 *    are those same heads. Present only on a verb some union pair names.
 *  - `oneOrMore` — the plural verb words and the head for "one or more
 *    <subject> <verb>" (CR 603.2c), present only where the engine fires the
 *    head ONCE for an event however many objects qualify: the factory takes
 *    `oncePerEventBatch` (enters, dies, leaves without dying, combat damage), or the event is
 *    already one per batch (the attack declaration, CR 508.1m).
 *
 * This frame is tried AFTER every exact row of `triggerHead.ts`, so a phrase
 * a row already reads keeps the descriptor it has always compiled to; the
 * frame only reaches the phrases no row spells.
 */

import { isSelfPhrase } from "./cost";
import { SELF_MARKER } from "../../normalize";
import { readDealtDamage } from "./dealtDamageHead";
import type { TriggerHeadIR } from "./triggerHead";
import {
    namesCreature,
    readBlockObject,
    readHostSubject,
    readOneOrMoreSubject,
    readSelfOrAnotherSubject,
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
    readonly host?: () => TriggerHeadIR;
    /** The verb a subject naming a union of card types reads instead, when
     *  this verb's engine event sees only one of them. */
    readonly typeUnion?: SubjectVerb;
    readonly self?: () => TriggerHeadIR;
    readonly orSelf?: (subject: TriggerSubjectIR) => TriggerHeadIR;
    readonly oneOrMore?: {
        /** The verb as a plural subject prints it ("enter", "die"). */
        readonly words: string;
        readonly build: (subject: TriggerSubjectIR) => TriggerHeadIR;
    };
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

/** CR 603.10a — the type line, plus the counters the departed object left
 *  with (`PERMANENT_LEFT.countersBeforeLeave`). */
const DEPARTURE_FIELDS: ReadonlySet<SubjectFilterKey> = new Set([
    "types",
    "subtypes",
    "hasCounter",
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

/** CR 603.6a — the entering permanent, its whole filter on the head. */
function entersHead(
    subject: TriggerSubjectIR
): Extract<TriggerHeadIR, { readonly kind: "enters" }> {
    return {
        kind: "enters",
        scope: subject.scope,
        // A type union ("creature or planeswalker") admits a non-creature:
        // the head is the permanent's, and its pronoun is "that permanent".
        creaturesOnly:
            subject.filter.types !== undefined &&
            subject.filter.types.every((t) => t === "Creature"),
        filter: subject.filter,
    };
}

/** CR 700.4 — the dying creature, the creature type the event's own. */
function diesHead(
    subject: TriggerSubjectIR
): Extract<TriggerHeadIR, { readonly kind: "dies" }> {
    const filter = withoutCreatureType(subject.filter);
    return {
        kind: "dies",
        scope: subject.scope,
        ...(isEmpty(filter) ? {} : { filter }),
    };
}

/** CR 510.1 + CR 603.10 — a creature of yours dealing combat damage to a
 *  player, the creature type the head's own. */
function combatDamageHead(
    subject: TriggerSubjectIR
): Extract<TriggerHeadIR, { readonly kind: "damage-dealt" }> {
    const sourceFilter = withoutCreatureType(subject.filter);
    return {
        kind: "damage-dealt",
        source: "creature-yours",
        recipient: "player",
        combat: true,
        ...(isEmpty(sourceFilter) ? {} : { sourceFilter }),
    };
}

type BlockKind = "blocks" | "becomes-blocked" | "blocks-or-becomes-blocked";

/** CR 509.3 — a block head on the subject, the creature type the event's
 *  own; `perPair` is the object "a creature" (CR 509.3b / 509.3d). */
function blockHead(
    kind: BlockKind,
    perPair: boolean
): (subject: TriggerSubjectIR) => TriggerHeadIR {
    return (subject) => {
        const filter = withoutCreatureType(subject.filter);
        return {
            kind,
            scope: subject.scope,
            ...(isEmpty(filter) ? {} : { filter }),
            ...(perPair ? { perPair: true as const } : {}),
        };
    };
}

/** CR 509.3 + CR 509.3f — a block verb: the subject's type line as the block
 *  is declared (the events snapshot types and subtypes), any scope, and the
 *  source's host ("enchanted creature blocks", CR 303.4b). */
function blockVerb(kind: BlockKind, perPair: boolean): SubjectVerb {
    return {
        fields: TYPE_FIELDS,
        scopes: ALL_SCOPES,
        creatureNoun: true,
        build: blockHead(kind, perPair),
        host: () => ({
            kind,
            scope: "host",
            ...(perPair ? { perPair: true as const } : {}),
        }),
    };
}

/** CR 603.6c + CR 700.4 — "is put into a graveyard from the battlefield":
 *  any permanent type, read off the `PERMANENT_LEFT` snapshot (CR 603.10a). */
const TO_GRAVEYARD_VERB: SubjectVerb = {
    fields: DEPARTURE_FIELDS,
    scopes: ALL_SCOPES,
    creatureNoun: false,
    build: (subject) => ({
        kind: "left-to-graveyard",
        scope: subject.scope,
        ...(isEmpty(subject.filter) ? {} : { filter: subject.filter }),
    }),
    self: () => ({ kind: "left-to-graveyard", scope: "self" }),
};

/** CR 120.3 + CR 603.10 — "<subject> is dealt [combat | noncombat] damage":
 *  the recipient a group of permanents, read off the damage event's snapshot
 *  of it (types, subtypes, controller), so a creature that lethal damage put
 *  into a graveyard before the trigger scan still matches. The kind is the
 *  shared reader's (`readDealtDamage`). The source itself and its host are
 *  `dealtDamageHead.ts`'s positions, not this verb's. */
const DEALT_DAMAGE_GROUP_SCOPES = ["any", "yours", "opponents"] as const;
type DealtDamageGroupScope = (typeof DEALT_DAMAGE_GROUP_SCOPES)[number];

function dealtDamageVerb(
    kind: "damage" | "combat damage" | "noncombat damage"
): readonly [string, SubjectVerb] {
    const dealt = readDealtDamage(`dealt ${kind}`)!;
    return [
        `is dealt ${kind}`,
        {
            fields: TYPE_FIELDS,
            scopes: new Set<SubjectScope>(DEALT_DAMAGE_GROUP_SCOPES),
            creatureNoun: false,
            // `scopes` above admits only these three (`verbTakes`).
            build: (subject) => ({
                kind: "damage-taken",
                scope: subject.scope as DealtDamageGroupScope,
                ...(isEmpty(subject.filter) ? {} : { filter: subject.filter }),
                ...dealt,
            }),
        },
    ];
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
    // (CR 111.1), colours (CR 105.2), power (CR 208.1), mana value
    // (CR 202.3) and keywords (CR 702.1d), as `emitPermanentEntered`
    // snapshots them.
    [
        "enters",
        {
            fields: new Set<SubjectFilterKey>([
                "types",
                "subtypes",
                "isToken",
                "colors",
                "excludeColors",
                "powerAtLeast",
                "powerAtMost",
                "manaValueAtLeast",
                "manaValueAtMost",
                "requireAbility",
                "toughnessGreaterThanPower",
            ]),
            scopes: ALL_SCOPES,
            creatureNoun: false,
            build: (subject) => entersHead(subject),
            self: () => ({
                kind: "enters",
                scope: "self",
                creaturesOnly: false,
            }),
            orSelf: (subject) => ({ ...entersHead(subject), orSelf: true }),
            // CR 603.6a + CR 603.2c — one event putting several permanents
            // onto the battlefield (`enteredTrigger`'s `oncePerEventBatch`).
            oneOrMore: {
                words: "enter",
                build: (subject) => ({
                    ...entersHead(subject),
                    oneOrMore: true,
                }),
            },
        },
    ],
    // CR 700.4 + CR 603.6c — "dies": the engine's event is `CREATURE_DIED`,
    // which snapshots the creature's types, subtypes, token status
    // (CR 111.1), power and keywords (CR 603.10a); the creature type is the
    // event's own, so it is dropped from the filter.
    [
        "dies",
        {
            fields: new Set<SubjectFilterKey>([
                "types",
                "subtypes",
                "isToken",
                "powerAtLeast",
                "powerAtMost",
                "requireAbility",
                "hasCounter",
            ]),
            scopes: ALL_SCOPES,
            creatureNoun: true,
            build: (subject) => diesHead(subject),
            // CR 700.4 — "dies" is "is put into a graveyard from the
            // battlefield", whatever the type: a union naming a non-creature
            // ("another creature or planeswalker you control dies") is that
            // exit, which `CREATURE_DIED` would miss for the planeswalker.
            typeUnion: TO_GRAVEYARD_VERB,
            // CR 700.4 + CR 603.10a — the host put into a graveyard, seen
            // through the departure's last-known attachments.
            host: () => ({ kind: "dies", scope: "host" }),
            self: () => ({ kind: "dies", scope: "self" }),
            orSelf: (subject) => ({ ...diesHead(subject), orSelf: true }),
            // CR 700.4 + CR 603.2c — creatures dying at once, a wrath or a
            // combat damage step (`diedTrigger`'s `oncePerEventBatch`).
            oneOrMore: {
                words: "die",
                build: (subject) => ({ ...diesHead(subject), oneOrMore: true }),
            },
        },
    ],
    // CR 603.6c + CR 603.10a — any exit from the battlefield, read off the
    // `PERMANENT_LEFT` snapshot (types and subtypes).
    [
        "leaves the battlefield",
        {
            fields: DEPARTURE_FIELDS,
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
    ["is put into a graveyard from the battlefield", TO_GRAVEYARD_VERB],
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
            // CR 303.4b — the host becoming tapped, however it was tapped.
            host: () => ({ kind: "becomes-tapped", scope: "host" }),
        },
    ],
    // CR 508.3a — per attacking creature. The engine head reads the
    // attacker's type line off the board as it is declared, so a subtype
    // narrows it ("a Bat you control attacks"); the creature type is the
    // event's own.
    [
        "attacks",
        {
            fields: TYPE_FIELDS,
            scopes: ALL_SCOPES,
            creatureNoun: true,
            build: (subject) => {
                const filter = withoutCreatureType(subject.filter);
                return {
                    kind: "attacks",
                    scope: subject.scope,
                    ...(isEmpty(filter) ? {} : { filter }),
                };
            },
            // CR 301.5a / CR 303.4b — the host declared as an attacker.
            host: () => ({ kind: "attacks", scope: "host" }),
            // CR 508.1m + CR 603.2c — the declaration is ONE event carrying
            // every attacker, so the head fires once when any matches.
            oneOrMore: {
                words: "attack",
                build: (subject) => {
                    const filter = withoutCreatureType(subject.filter);
                    return {
                        kind: "attacks",
                        scope: subject.scope,
                        ...(isEmpty(filter) ? {} : { filter }),
                        oneOrMore: true,
                    };
                },
            },
        },
    ],
    // CR 506.5 — the subject as the ONE creature declared as an attacker: the
    // attack head narrowed by a count of the declaration, never a head of its
    // own (the event, the moment and the subject are the attack's). The
    // engine head reads the attacker's type line off the board as it is
    // declared, so a subtype narrows it ("a Samurai or Warrior you control");
    // the creature type is the event's own. No "one or more": a lone attacker
    // is one creature.
    [
        "attacks alone",
        {
            fields: TYPE_FIELDS,
            scopes: ALL_SCOPES,
            creatureNoun: true,
            build: (subject) => {
                const filter = withoutCreatureType(subject.filter);
                return {
                    kind: "attacks",
                    scope: subject.scope,
                    ...(isEmpty(filter) ? {} : { filter }),
                    alone: true,
                };
            },
            // CR 301.5a / CR 303.4b — the host declared as the lone attacker.
            host: () => ({ kind: "attacks", scope: "host", alone: true }),
        },
    ],
    // CR 509.3a — per blocking creature, once each combat.
    ["blocks", blockVerb("blocks", false)],
    // CR 509.3b — per attacker the subject blocks.
    ["blocks a creature", blockVerb("blocks", true)],
    // CR 509.3c — per blocked attacker, once each combat.
    ["becomes blocked", blockVerb("becomes-blocked", false)],
    // CR 509.3d — per creature blocking the subject.
    ["becomes blocked by a creature", blockVerb("becomes-blocked", true)],
    // CR 509.3a + CR 509.3c — either side, one line (CR 603.2).
    [
        "blocks or becomes blocked",
        blockVerb("blocks-or-becomes-blocked", false),
    ],
    // CR 509.3b + CR 509.3d — either side, once per pair.
    [
        "blocks or becomes blocked by a creature",
        blockVerb("blocks-or-becomes-blocked", true),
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
            build: (subject) => combatDamageHead(subject),
            // CR 510.1 + CR 303.4b — the host dealing combat damage to a
            // player.
            host: () => ({
                kind: "damage-dealt",
                source: "host",
                recipient: "player",
                combat: true,
            }),
            // CR 510.1 — the source dealing combat damage to a player.
            self: () => ({ kind: "combat-damage-to-player" }),
            // CR 510.2 + CR 603.2c — combat damage is dealt simultaneously,
            // one event per creature in one batch (`damageDealtTrigger`'s
            // `oncePerEventBatch`).
            oneOrMore: {
                words: "deal combat damage to a player",
                build: (subject) => ({
                    ...combatDamageHead(subject),
                    oneOrMore: true,
                }),
            },
        },
    ],
    dealtDamageVerb("damage"),
    dealtDamageVerb("combat damage"),
    dealtDamageVerb("noncombat damage"),
    // CR 603.2 + CR 115.1 — a creature of yours named as a target. The
    // engine head takes the `yours` scope and no filter.
    [
        "becomes the target of a spell or ability",
        {
            fields: new Set<SubjectFilterKey>(["types"]),
            scopes: new Set<SubjectScope>(["yours"]),
            creatureNoun: true,
            build: () => ({ kind: "becomes-target", scope: "yours" }),
            // CR 603.2 + CR 303.4b — the host named as a target.
            host: () => ({ kind: "becomes-target", scope: "host" }),
        },
    ],
    // CR 603.6c + CR 700.4 — "leaves the battlefield without dying": a
    // creature's exit to any zone but a graveyard. The engine head filters on
    // the creature type alone.
    [
        "leaves the battlefield without dying",
        {
            fields: new Set<SubjectFilterKey>(["types"]),
            scopes: ALL_SCOPES,
            creatureNoun: true,
            build: (subject) => ({
                kind: "leaves-without-dying",
                scope: subject.scope,
            }),
            orSelf: (subject) => ({
                kind: "leaves-without-dying",
                scope: subject.scope,
                orSelf: true,
            }),
            // CR 603.2c — creatures leaving at once, a mass bounce or exile
            // (`leftTrigger`'s `oncePerEventBatch`).
            oneOrMore: {
                words: "leave the battlefield without dying",
                build: (subject) => ({
                    kind: "leaves-without-dying",
                    scope: subject.scope,
                    oneOrMore: true,
                }),
            },
        },
    ],
]);

/**
 * The verbs whose head takes the source and no other subject: offered to the
 * source alone, inside a union. The frame above never reads them, so their
 * subject phrases stay refused.
 */
const SELF_ONLY_VERBS: ReadonlyMap<string, SubjectVerb> = new Map<
    string,
    SubjectVerb
>([
    // CR 708.8 — the source, face down, turned face up: the event names the
    // one permanent turned up.
    [
        "is turned face up",
        {
            fields: new Set<SubjectFilterKey>(),
            scopes: new Set<SubjectScope>(),
            creatureNoun: false,
            build: () => ({ kind: "turned-face-up" }),
            self: () => ({ kind: "turned-face-up" }),
        },
    ],
    // CR 701.37a — the source became monstrous: the event names the one
    // permanent that did.
    [
        "becomes monstrous",
        {
            fields: new Set<SubjectFilterKey>(),
            scopes: new Set<SubjectScope>(),
            creatureNoun: false,
            build: () => ({ kind: "became-monstrous" }),
            self: () => ({ kind: "became-monstrous" }),
        },
    ],
]);

const VERBS_BY_LENGTH = [...SUBJECT_VERBS.keys()].sort(
    (a, b) => b.length - a.length
);

/** The verbs a "one or more" subject is offered to, by their plural words. */
const PLURAL_VERBS: ReadonlyMap<string, SubjectVerb> = new Map(
    [...SUBJECT_VERBS.values()].flatMap((verb) =>
        verb.oneOrMore !== undefined
            ? [[verb.oneOrMore.words, verb] as const]
            : []
    )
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

/** The opener-less span split into its subject phrase and its verb. */
function splitSpan(
    span: string
): { readonly subject: string; readonly verb: SubjectVerb } | null {
    const opener = OPENER.exec(span);
    if (opener === null) return null;
    const split = splitVerb(span.slice(opener[0].length));
    if (split === null) return null;
    return { subject: split.subject, verb: SUBJECT_VERBS.get(split.verb)! };
}

/**
 * CR 201.5 + CR 109.2 — "when[ever] <self> or another <subject> <verb>", or
 * `null` when the phrase is not that subject or the verb has no head for it.
 */
export function matchSelfOrAnotherHead(span: string): TriggerHeadIR | null {
    const split = splitSpan(span);
    if (split === null) return null;
    const { verb } = split;
    const subject = readSelfOrAnotherSubject(split.subject);
    if (subject === null || verb.orSelf === undefined) return null;
    return verbTakes(verb, subject) ? verb.orSelf(subject) : null;
}

/**
 * CR 508.3d — "you attack with one or more <objects>", the player's words for
 * "one or more <objects> you control attack": both name the declared
 * attackers of one declaration, so the objects are handed to the batched
 * attack head as its subject. Any other body is returned unchanged, "two or
 * more" and "another" included: a threshold on the declaration is a count
 * this head does not carry.
 */
function attackWithAsSubject(body: string): string {
    const objects = /^you attack with (one or more .+)$/.exec(body);
    return objects === null ? body : `${objects[1]!} you control attack`;
}

/**
 * CR 603.2c — "whenever one or more <subject> <plural verb>", or `null` when
 * the phrase is not that subject or the verb has no batched head.
 */
export function matchOneOrMoreHead(span: string): TriggerHeadIR | null {
    const opener = OPENER.exec(span);
    if (opener === null) return null;
    const body = attackWithAsSubject(span.slice(opener[0].length));
    for (const [words, verb] of PLURAL_VERBS) {
        if (!body.endsWith(` ${words}`)) continue;
        const subject = readOneOrMoreSubject(body.slice(0, -words.length - 1));
        if (subject === null) return null;
        return verbTakes(verb, subject) ? verb.oneOrMore!.build(subject) : null;
    }
    return null;
}

/**
 * "when[ever] <subject> <verb>" as a head, or `null` when the subject is
 * outside the shared grammar or the verb's head cannot carry it. The subject
 * is read ONCE, as one of four classes — an object with a filter, the
 * source's host, "<self> or another <object>", or "one or more <objects>" —
 * and offered to the verb.
 */
export function matchSubjectHead(span: string): TriggerHeadIR | null {
    const objected = matchBlockObjectHead(span);
    if (objected !== null) return objected;
    const plural = matchOneOrMoreHead(span);
    if (plural !== null) return plural;
    const split = splitSpan(span);
    if (split === null) return null;
    const { verb } = split;
    const host = readHostSubject(split.subject);
    if (host !== null)
        return verb.host !== undefined &&
            (!verb.creatureNoun || host.noun === "Creature")
            ? verb.host()
            : null;
    const subject = readTriggerSubject(split.subject);
    if (subject !== null) {
        const reading =
            verb.typeUnion !== undefined &&
            (subject.filter.types?.length ?? 0) > 1
                ? verb.typeUnion
                : verb;
        return verbTakes(reading, subject) ? reading.build(subject) : null;
    }
    return matchSelfOrAnotherHead(span);
}

/** The per-pair block verbs, as their object-less row spells each with the
 *  object "a creature" (CR 509.3b / 509.3d). Longest first. */
const BLOCK_OBJECT_VERBS: readonly (readonly [string, string, BlockKind])[] = [
    [
        "blocks or becomes blocked by",
        "blocks or becomes blocked by a creature",
        "blocks-or-becomes-blocked",
    ],
    ["becomes blocked by", "becomes blocked by a creature", "becomes-blocked"],
    ["blocks", "blocks a creature", "blocks"],
];

/**
 * CR 509.3b / 509.3d — "when[ever] <subject> <block verb> <object>" with a
 * narrowed object ("becomes blocked by a Wall", "blocks or becomes blocked by
 * one or more blue and/or black creatures"): the head the same line with the
 * object "a creature" reads — the source's own (CR 109.2), or the shared
 * subject's verb — plus the object's filter, read off the pair event's snapshot, and "one or
 * more" as one firing for the declaration (CR 603.2c). `null` when the
 * object is "a creature" (that row's own), the object is outside
 * `readBlockObject`, or the subject is one no per-pair head carries.
 */
export function matchBlockObjectHead(span: string): TriggerHeadIR | null {
    const opener = OPENER.exec(span);
    if (opener === null) return null;
    const body = span.slice(opener[0].length);
    for (const [verb, plain, kind] of BLOCK_OBJECT_VERBS) {
        const at = body.indexOf(` ${verb} `);
        if (at < 0) continue;
        const object = readBlockObject(body.slice(at + verb.length + 2));
        if (object === null) return null;
        if (!object.oneOrMore && Object.keys(object.filter).length === 0)
            return null;
        const subject = body.slice(0, at);
        const head: TriggerHeadIR | null = isSelfPhrase(subject)
            ? { kind, scope: "self", perPair: true }
            : matchSubjectHead(`${opener[0]}${subject} ${plain}`);
        if (head === null || !isBlockHead(head) || head.perPair !== true)
            return null;
        return {
            ...head,
            ...(Object.keys(object.filter).length > 0
                ? { objectFilter: object.filter }
                : {}),
            ...(object.oneOrMore ? { oneOrMore: true as const } : {}),
        };
    }
    return null;
}

function isBlockHead(
    head: TriggerHeadIR
): head is Extract<TriggerHeadIR, { readonly kind: BlockKind }> {
    return (
        head.kind === "blocks" ||
        head.kind === "becomes-blocked" ||
        head.kind === "blocks-or-becomes-blocked"
    );
}

/**
 * CR 603.2 — the event unions read: "<subject> <first> or <second>", ONE
 * Oracle line whose trigger event is either. A pair is listed only once a
 * fixture pins it; a pair an existing kind already spells ("enters or
 * attacks", "attacks or blocks", "blocks or becomes blocked", "enters or
 * leaves the battlefield") keeps that kind's exact row and is not here.
 */
const UNION_PAIRS: readonly (readonly [string, string])[] = [
    ["enters", "dies"],
    ["enters", "deals combat damage to a player"],
    ["enters", "is put into a graveyard from the battlefield"],
    ["enters", "is turned face up"],
    ["enters", "becomes monstrous"],
    ["deals combat damage to a player", "dies"],
];

/**
 * The two halves of a union over ONE subject, read once and offered to both
 * verbs. Only the source itself is read: an object with a filter, the host,
 * "<self> or another" and "one or more" print unions whose lines no fixture
 * compiles yet, so they stay refused.
 */
function unionHalves(
    subjectPhrase: string,
    verbs: readonly [SubjectVerb, SubjectVerb]
): readonly [TriggerHeadIR, TriggerHeadIR] | null {
    if (!isSelfPhrase(subjectPhrase)) return null;
    // A verb whose engine event is a creature's (`creatureNoun`: the
    // creature-only `CREATURE_DIED`; CR 510.1 — combat damage is dealt by
    // attacking and blocking creatures) needs a source the words call one
    // ("this artifact dies" is no union this reads).
    const creature =
        subjectPhrase === "this creature" || subjectPhrase === SELF_MARKER;
    const takes = (verb: SubjectVerb): boolean =>
        verb.self !== undefined && (!verb.creatureNoun || creature);
    const [first, second] = verbs;
    return takes(first) && takes(second)
        ? [first.self!(), second.self!()]
        : null;
}

/** A union half's verb: the frame's, or one the source alone takes. */
function unionVerb(words: string): SubjectVerb {
    return (SUBJECT_VERBS.get(words) ?? SELF_ONLY_VERBS.get(words))!;
}

/**
 * CR 603.2 — "when[ever] <subject> <verb> or <verb>" as ONE union head, or
 * `null` when the pair is not one `UNION_PAIRS` lists or either verb's head
 * cannot carry the subject.
 */
export function matchUnionHead(span: string): TriggerHeadIR | null {
    const opener = OPENER.exec(span);
    if (opener === null) return null;
    const body = span.slice(opener[0].length);
    for (const [first, second] of UNION_PAIRS) {
        const tail = ` ${first} or ${second}`;
        if (!body.endsWith(tail)) continue;
        const halves = unionHalves(body.slice(0, -tail.length), [
            unionVerb(first),
            unionVerb(second),
        ]);
        return halves === null ? null : { kind: "union", heads: halves };
    }
    return null;
}

/** The verb pairs a union reads (tests sweep them). */
export const UNION_HEAD_PAIRS: readonly (readonly [string, string])[] =
    UNION_PAIRS;

/** The verbs the shared subject is offered to (tests sweep it). */
export const SUBJECT_HEAD_VERBS: readonly string[] = [...SUBJECT_VERBS.keys()];

/** The plural verbs a "one or more" subject is offered to (tests sweep it). */
export const ONE_OR_MORE_HEAD_VERBS: readonly string[] = [
    ...PLURAL_VERBS.keys(),
];
