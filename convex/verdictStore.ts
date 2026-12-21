// The Verdict Store port (issue #3576, ADR 0128 §1/§3).
//
// One private bucket every deployment writes to and every machine reads from,
// reached through three verbs and nothing else: `get`, `put`, `list`. Two
// implementations stand behind it — the in-memory fake every test in PRD #3574
// runs against (`verdictStoreMemory.ts`) and the thin GCS transport
// (`verdictStoreGcs.ts`). Every DECISION about what goes in the store — which
// name an object gets, which bytes, whether what came back is what was asked
// for — lives HERE, above the port, so it is exercised against the fake and
// the transport carries nothing worth testing (the convention
// `scripts/lib/seed-scenario-run.ts` documents).
//
// THE PORT'S CONTRACT, which both implementations honour:
//
//  - `put` never overwrites. A name that already exists answers `"exists"`,
//    is not an error, and leaves the stored bytes untouched. Objects are
//    content-addressed (ADR 0128 §3), so a second `put` of a verdict name is
//    the same judgement recorded again — on another deployment, or by a drain
//    that retried — and there is nothing to write.
//  - `get` of a missing name is `null`, never a throw: absence is an answer
//    the caller branches on (the outbox's re-read, the pack's cache miss).
//  - `list` returns names only, sorted, under a prefix.
//
// A READER has no `put`. The type split is the code half of ADR 0128's "two
// credentials, never one": what a development machine is handed is a
// `VerdictStoreReader`, so writing from one is a type error before it is an
// IAM refusal.

import {
    VERDICT_CANONICALISATION,
    VERDICT_HASH_PATTERN,
    canonicalJson,
    verdictIdOf,
    type VerdictJudgement,
} from "./gre/ai/verdicts/identity";
import {
    canonicalReading,
    decompositionIdOf,
    decompositionProblems,
    decompositionTargetProblem,
} from "./gre/ai/verdicts/decomposition";
import {
    resolutionIdOf,
    resolutionProblems,
} from "./gre/ai/verdicts/resolution";
import { currentAttestations } from "./gre/ai/verdicts/currentAttestation";
import { withoutLaneFixtures } from "./gre/ai/verdicts/laneFixture";
import { RETIRED_VERDICTS } from "./gre/ai/verdicts/retired";
import { readingOf, readingShapeProblem } from "./gre/ai/verdicts/reading";
import { sha256Hex, utf8Bytes } from "./gre/ai/verdicts/sha256";
import type {
    DecompositionReading,
    RationaleDecomposition,
    VerdictAttestation,
    VerdictAuthorAlias,
    VerdictResolution,
} from "./gre/ai/verdicts/types";

/** What a `put` did. `"exists"` is success: the name was already stored. */
export type VerdictStorePutOutcome = "created" | "exists";

/** The read half of the port — all a development machine ever holds. */
export interface VerdictStoreReader {
    /** The object's bytes, or `null` when no object has that name. */
    get(name: string): Promise<Uint8Array | null>;
    /** Every object name under `prefix`, sorted. */
    list(prefix: string): Promise<string[]>;
}

/** The whole port — held only where the write credential lives. */
export interface VerdictStoreWriter extends VerdictStoreReader {
    /** Create `name` with `bytes`, or answer `"exists"` without touching it. */
    put(
        name: string,
        bytes: Uint8Array,
        contentType: string
    ): Promise<VerdictStorePutOutcome>;
}

/** Where verdict objects live in the bucket (ADR 0128 § store layout). */
export const VERDICT_OBJECT_PREFIX = "verdicts/";

const VERDICT_OBJECT_SUFFIX = ".json";
const VERDICT_CONTENT_TYPE = "application/json";

/** A stored object that is not what its name promises. Loud by design: the
 *  name IS the hash, so a mismatch is corruption or tampering, never a
 *  format quirk to shrug past. */
export class VerdictStoreIntegrityError extends Error {
    readonly objectName: string;

    constructor(objectName: string, detail: string) {
        super(`Verdict Store object ${objectName}: ${detail}`);
        this.name = "VerdictStoreIntegrityError";
        this.objectName = objectName;
    }
}

/** `verdicts/v1-<sha256>.json` for a verdict id. Throws on anything that is
 *  not a verdict id, so a position key or a stray string can never be turned
 *  into an object name. */
export function verdictObjectName(verdictId: string): string {
    if (!VERDICT_HASH_PATTERN.test(verdictId)) {
        throw new Error(`Not a verdict id: ${JSON.stringify(verdictId)}`);
    }
    return `${VERDICT_OBJECT_PREFIX}${verdictId}${VERDICT_OBJECT_SUFFIX}`;
}

/** The verdict id a `verdicts/…` object name carries, or `null` when the name
 *  is not a verdict object's. */
export function verdictIdOfObjectName(name: string): string | null {
    if (
        !name.startsWith(VERDICT_OBJECT_PREFIX) ||
        !name.endsWith(VERDICT_OBJECT_SUFFIX)
    ) {
        return null;
    }
    const id = name.slice(
        VERDICT_OBJECT_PREFIX.length,
        name.length - VERDICT_OBJECT_SUFFIX.length
    );
    return VERDICT_HASH_PATTERN.test(id) ? id : null;
}

/** The fields a verdict object carries: the judgement, and nothing that is
 *  not in the hash's domain or beside it. Author, note, timestamps and origin
 *  belong to the ATTESTATION (ADR 0128 §4) — an object that carried them
 *  would differ between two deployments recording the same judgement, and
 *  the whole point of the name is that it does not. Candidate descriptions
 *  stay: they are not hashed, but a rebuilt position needs them to be read. */
function judgementPayload(verdict: VerdictJudgement): VerdictJudgement {
    // An empty `setup` / `deckKnowledge` is dropped exactly as `identity.ts`
    // drops it from the hash, so one judgement has ONE byte encoding whichever
    // deployment writes it first.
    return {
        spec: verdict.spec,
        ...(verdict.setup?.length ? { setup: verdict.setup } : {}),
        seat: verdict.seat,
        ...(verdict.deckKnowledge?.length
            ? { deckKnowledge: verdict.deckKnowledge }
            : {}),
        candidates: verdict.candidates,
        answer: verdict.answer,
        // ADR 0148 (issue #4793): part of the judgement and of its id, so of
        // its bytes. Absent on every object written before them, which keeps
        // those objects' bytes — and names — exactly as they were.
        ...(verdict.classification === undefined
            ? {}
            : { classification: verdict.classification }),
        ...(verdict.pairOf === undefined ? {} : { pairOf: verdict.pairOf }),
    };
}

/** A verdict as the object the store holds: its id, its name, its bytes. */
export function encodeVerdictObject(verdict: VerdictJudgement): {
    verdictId: string;
    name: string;
    bytes: Uint8Array;
} {
    const payload = judgementPayload(verdict);
    const verdictId = verdictIdOf(payload);
    return {
        verdictId,
        name: verdictObjectName(verdictId),
        bytes: utf8Bytes(canonicalJson(payload)),
    };
}

/** The judgement stored under `name`, verified twice: the bytes must RE-HASH
 *  to the id the name carries, AND they must be exactly the canonical encoding
 *  of the judgement they parse to — so an added field, a reformatting or a
 *  corrupted byte fails even where the hash alone would not see it. Anything
 *  else throws a `VerdictStoreIntegrityError` naming the object.
 *
 *  What neither check can vouch for: a candidate's `description`. It is
 *  outside the hash by design (`identity.ts` — describer wording may change
 *  without the judgement changing), so an object re-canonicalised with other
 *  wording still passes. It is display text; nothing the fit reads uses it. */
export function decodeVerdictObject(
    name: string,
    bytes: Uint8Array
): VerdictJudgement {
    const expected = verdictIdOfObjectName(name);
    if (expected === null) {
        throw new VerdictStoreIntegrityError(name, "not a verdict object name");
    }
    let verdict: VerdictJudgement;
    let actual: string;
    let canonical: Uint8Array;
    try {
        // No `fatal` decoding: a malformed byte becomes U+FFFD, and the
        // canonical-bytes comparison below rejects it without depending on
        // the option being supported by every runtime this module runs in.
        const text = new TextDecoder().decode(bytes);
        verdict = judgementPayload(JSON.parse(text) as VerdictJudgement);
        actual = verdictIdOf(verdict);
        canonical = utf8Bytes(canonicalJson(verdict));
    } catch (error) {
        throw new VerdictStoreIntegrityError(
            name,
            `unreadable (${error instanceof Error ? error.message : String(error)})`
        );
    }
    if (actual !== expected) {
        throw new VerdictStoreIntegrityError(
            name,
            `content hashes to ${actual}, not to the ${expected} its name promises`
        );
    }
    if (!sameBytes(canonical, bytes)) {
        throw new VerdictStoreIntegrityError(
            name,
            "bytes are not the canonical encoding of the judgement they carry"
        );
    }
    return verdict;
}

/** Byte-for-byte equality of two stored payloads. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

/** Store one verdict. Idempotent: the same judgement a second time — from
 *  another deployment, or a retried drain — answers `"exists"`. */
export async function putVerdict(
    store: VerdictStoreWriter,
    verdict: VerdictJudgement
): Promise<{
    verdictId: string;
    name: string;
    outcome: VerdictStorePutOutcome;
}> {
    const { verdictId, name, bytes } = encodeVerdictObject(verdict);
    const outcome = await store.put(name, bytes, VERDICT_CONTENT_TYPE);
    return { verdictId, name, outcome };
}

/** Read one verdict back by id, verified against that id. `null` when the
 *  store has no such object; a throw when it has one that is not it. */
export async function readVerdict(
    store: VerdictStoreReader,
    verdictId: string
): Promise<VerdictJudgement | null> {
    const name = verdictObjectName(verdictId);
    const bytes = await store.get(name);
    return bytes === null ? null : decodeVerdictObject(name, bytes);
}

// ── Attestations (issue #3580, ADR 0128 §4) ──────────────────────────────────
//
// One author's word on one verdict, and a word can be REVISED (issue #11395):
// a changed reading — grade, accepted alternatives, note — is a newer object,
// never an overwrite. Each attestation is named by its own content,
// `attestations/<verdictId>/<author>/<revisionId>`, the revision id being the
// hash of its canonical bytes, `createdAt` included. A retried drain uploads
// the same bytes under the same name and the port answers `"exists"`; a
// revision is other bytes under another name and is `"created"`. Objects
// written before revisions existed sit at `attestations/<verdictId>/<author>`
// and are still read. Which of an author's attestations counts is the
// readers' rule — the newest (`currentAttestation.ts`) — never the store's.

/** Where attestation objects live in the bucket. */
export const ATTESTATION_OBJECT_PREFIX = "attestations/";

/** The deployment half of an author: a Convex deployment's name, or
 *  `local-<port>` for a local backend (`verdictsOutbox.ts`). */
export const VERDICT_DEPLOYMENT_NAME_PATTERN = /^[a-z0-9][a-z0-9.-]*$/;

/** `${deployment}:${userId}` (ADR 0128 §4). The shape cannot hold an `@`, a
 *  space or a `/`, so an email, a nickname with a space, or a path segment is
 *  refused by the pattern rather than by a reviewer noticing. */
export const VERDICT_AUTHOR_PATTERN = /^[a-z0-9][a-z0-9.-]*:[A-Za-z0-9_-]+$/;

/** The author identity of `userId` on `deployment`. User ids are
 *  per-deployment, so the deployment is part of who someone is — the same
 *  person on two deployments is two authors here, and joining them is issue
 *  #3585's, never a guess made at write time. */
export function verdictAuthorOf(deployment: string, userId: string): string {
    const author = `${deployment}:${userId}`;
    if (!VERDICT_AUTHOR_PATTERN.test(author)) {
        throw new Error(`Not a verdict author: ${JSON.stringify(author)}`);
    }
    return author;
}

/** `attestations/<verdictId>/<author>/` — where every revision of one
 *  author's word on one verdict lives. Throws on a malformed half, so an
 *  email can never become part of an object name. */
export function attestationRevisionPrefix(
    verdictId: string,
    author: string
): string {
    return `${legacyAttestationObjectName(verdictId, author)}/`;
}

/** `attestations/<verdictId>/<author>`: the one name an attestation had
 *  before revisions existed. Read, never written. */
export function legacyAttestationObjectName(
    verdictId: string,
    author: string
): string {
    if (!VERDICT_HASH_PATTERN.test(verdictId)) {
        throw new Error(`Not a verdict id: ${JSON.stringify(verdictId)}`);
    }
    if (!VERDICT_AUTHOR_PATTERN.test(author)) {
        throw new Error(`Not a verdict author: ${JSON.stringify(author)}`);
    }
    return `${ATTESTATION_OBJECT_PREFIX}${verdictId}/${author}`;
}

/** `attestations/<verdictId>/<author>/<revisionId>`. Throws on a malformed
 *  part. */
export function attestationObjectName(
    verdictId: string,
    author: string,
    revisionId: string
): string {
    if (!VERDICT_HASH_PATTERN.test(revisionId)) {
        throw new Error(
            `Not an attestation revision id: ${JSON.stringify(revisionId)}`
        );
    }
    return `${attestationRevisionPrefix(verdictId, author)}${revisionId}`;
}

const ATTESTATION_CONTENT_TYPE = "application/json";

/** The attestation's fields, field by field — never "whatever the caller
 *  passed", so a stray property cannot ride into the bucket. */
function attestationPayload(
    attestation: VerdictAttestation
): VerdictAttestation {
    return {
        verdictId: attestation.verdictId,
        author: attestation.author,
        sourceAxis: attestation.sourceAxis,
        ...(attestation.createdAt === undefined
            ? {}
            : { createdAt: attestation.createdAt }),
        ...(attestation.note === undefined ? {} : { note: attestation.note }),
        ...(attestation.deployment === undefined
            ? {}
            : { deployment: attestation.deployment }),
        ...(attestation.deploymentKind === undefined
            ? {}
            : { deploymentKind: attestation.deploymentKind }),
        ...(attestation.botPickIndex === undefined
            ? {}
            : { botPickIndex: attestation.botPickIndex }),
        ...(attestation.gameId === undefined
            ? {}
            : { gameId: attestation.gameId }),
        ...(attestation.seq === undefined ? {} : { seq: attestation.seq }),
        ...readingOf(attestation),
    };
}

/** The revision id of an attestation: the hash of its canonical encoding. */
function attestationRevisionIdOf(canonical: string): string {
    return `${VERDICT_CANONICALISATION}-${sha256Hex(canonical)}`;
}

/** An attestation as the object the store holds: its revision name and its
 *  bytes. */
export function encodeAttestationObject(attestation: VerdictAttestation): {
    name: string;
    bytes: Uint8Array;
} {
    const payload = attestationPayload(attestation);
    const canonical = canonicalJson(payload);
    return {
        name: attestationObjectName(
            payload.verdictId,
            payload.author,
            attestationRevisionIdOf(canonical)
        ),
        bytes: utf8Bytes(canonical),
    };
}

/** The attestation stored under `name`, verified: it must name the verdict and
 *  the author its object name carries, and its bytes must be exactly the
 *  canonical encoding of what they parse to. */
export function decodeAttestationObject(
    name: string,
    bytes: Uint8Array
): VerdictAttestation {
    let attestation: VerdictAttestation;
    let canonical: Uint8Array;
    try {
        const raw = JSON.parse(new TextDecoder().decode(bytes)) as
            | VerdictAttestation
            | null
            | undefined;
        if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
            throw new Error("not a JSON object");
        }
        attestation = attestationPayload(raw);
        canonical = utf8Bytes(canonicalJson(attestation));
    } catch (error) {
        throw new VerdictStoreIntegrityError(
            name,
            `unreadable (${error instanceof Error ? error.message : String(error)})`
        );
    }
    // Either name an attestation can have: its content's revision name, or
    // the legacy `<verdictId>/<author>` every object before revisions has.
    let expected: string;
    let legacy: string;
    try {
        expected = encodeAttestationObject(attestation).name;
        legacy = legacyAttestationObjectName(
            attestation.verdictId,
            attestation.author
        );
    } catch (error) {
        throw new VerdictStoreIntegrityError(
            name,
            error instanceof Error ? error.message : String(error)
        );
    }
    if (name !== legacy && !name.startsWith(`${legacy}/`)) {
        throw new VerdictStoreIntegrityError(
            name,
            `attests ${attestation.verdictId} by ${attestation.author}, which is not what its name promises`
        );
    }
    if (
        attestation.sourceAxis !== "explicit" &&
        attestation.sourceAxis !== "implicit"
    ) {
        throw new VerdictStoreIntegrityError(name, "has no source axis");
    }
    // Canonical bytes say nothing about TYPES: `"createdAt":"x"` is canonical.
    const mistyped = (
        [
            ["createdAt", "number"],
            ["note", "string"],
            ["deployment", "string"],
            ["botPickIndex", "number"],
            ["gameId", "string"],
            ["seq", "number"],
        ] as const
    ).find(
        ([field, type]) =>
            attestation[field] !== undefined &&
            typeof attestation[field] !== type
    );
    if (
        mistyped !== undefined ||
        (attestation.deploymentKind !== undefined &&
            attestation.deploymentKind !== "cloud" &&
            attestation.deploymentKind !== "local")
    ) {
        throw new VerdictStoreIntegrityError(
            name,
            `field ${mistyped?.[0] ?? "deploymentKind"} has the wrong type`
        );
    }
    // The judge's reading: absent on every attestation written before it
    // existed, which therefore decodes exactly as it always did.
    const reading = readingShapeProblem(attestation);
    if (reading !== null) {
        throw new VerdictStoreIntegrityError(name, reading);
    }
    if (!sameBytes(canonical, bytes)) {
        throw new VerdictStoreIntegrityError(
            name,
            "bytes are not the canonical encoding of the attestation they carry"
        );
    }
    // Last, once the bytes are known canonical: a revision's name is its
    // content's hash, so other bytes under it are not that revision.
    if (name !== legacy && name !== expected) {
        throw new VerdictStoreIntegrityError(
            name,
            `its content is revision ${expected.slice(legacy.length + 1)}, which is not what its name promises`
        );
    }
    return attestation;
}

/** Store one attestation. Idempotent per content: the same word uploaded
 *  again answers `"exists"`; a revised one is a new object. */
export async function putAttestation(
    store: VerdictStoreWriter,
    attestation: VerdictAttestation
): Promise<{
    name: string;
    bytes: Uint8Array;
    outcome: VerdictStorePutOutcome;
}> {
    const { name, bytes } = encodeAttestationObject(attestation);
    const outcome = await store.put(name, bytes, ATTESTATION_CONTENT_TYPE);
    return { name, bytes, outcome };
}

/** The attestation object named `name`, verified against that name, or
 *  `null` when the store has no such object. */
export async function readAttestationObject(
    store: VerdictStoreReader,
    name: string
): Promise<{ attestation: VerdictAttestation; bytes: Uint8Array } | null> {
    const bytes = await store.get(name);
    return bytes === null
        ? null
        : { attestation: decodeAttestationObject(name, bytes), bytes };
}

/** One author's CURRENT attestation of one verdict — the newest of their
 *  revisions and legacy object (`currentAttestation.ts`), each verified
 *  against its name. `null` when the store has none. */
export async function readAttestation(
    store: VerdictStoreReader,
    verdictId: string,
    author: string
): Promise<VerdictAttestation | null> {
    const legacy = legacyAttestationObjectName(verdictId, author);
    const revisions = await store.list(
        attestationRevisionPrefix(verdictId, author)
    );
    const found: VerdictAttestation[] = [];
    const names = [legacy, ...revisions];
    for (let i = 0; i < names.length; i++) {
        const read = await readAttestationObject(store, names[i]);
        if (read !== null) found.push(read.attestation);
    }
    return currentAttestations(found)[0] ?? null;
}

// ── Resolutions (issue #3582, ADR 0128 §6) ───────────────────────────────────
//
// One object per decision: `resolutions/<positionKey>/<resolutionId>`, the id
// being the decision's own hash (`gre/ai/verdicts/resolution.ts`). Grouped
// under the position key so every resolution of one position is one listing.
// Immutable like everything else here: a changed mind is a newer object, and
// which one applies is the quarantine's rule, never the store's.

/** Where resolution objects live in the bucket. */
export const RESOLUTION_OBJECT_PREFIX = "resolutions/";

const RESOLUTION_CONTENT_TYPE = "application/json";

/** `resolutions/<positionKey>/<resolutionId>`. Throws on a malformed half. */
export function resolutionObjectName(
    positionKey: string,
    resolutionId: string
): string {
    if (!VERDICT_HASH_PATTERN.test(positionKey)) {
        throw new Error(`Not a position key: ${JSON.stringify(positionKey)}`);
    }
    if (!VERDICT_HASH_PATTERN.test(resolutionId)) {
        throw new Error(`Not a resolution id: ${JSON.stringify(resolutionId)}`);
    }
    return `${RESOLUTION_OBJECT_PREFIX}${positionKey}/${resolutionId}`;
}

/** The resolution's fields, field by field, rejected entries sorted by id —
 *  so one decision has ONE byte encoding whichever form listed it. */
function resolutionPayload(resolution: VerdictResolution): VerdictResolution {
    return {
        positionKey: resolution.positionKey,
        acceptedVerdictId: resolution.acceptedVerdictId,
        rejected: [...(resolution.rejected ?? [])]
            .map(({ verdictId, reason }) => ({ verdictId, reason }))
            .sort((a, b) =>
                a.verdictId < b.verdictId
                    ? -1
                    : a.verdictId > b.verdictId
                      ? 1
                      : 0
            ),
        author: resolution.author,
        ...(resolution.createdAt === undefined
            ? {}
            : { createdAt: resolution.createdAt }),
        ...(resolution.note === undefined ? {} : { note: resolution.note }),
        ...(resolution.deployment === undefined
            ? {}
            : { deployment: resolution.deployment }),
        ...(resolution.deploymentKind === undefined
            ? {}
            : { deploymentKind: resolution.deploymentKind }),
    };
}

/** A resolution as the object the store holds. Throws when it is not a
 *  decision (`resolutionProblems`) or its author is not an author: the
 *  store never receives a resolution that could not apply. */
export function encodeResolutionObject(resolution: VerdictResolution): {
    resolutionId: string;
    name: string;
    bytes: Uint8Array;
} {
    const payload = resolutionPayload(resolution);
    const problems = resolutionProblems(payload);
    if (!VERDICT_AUTHOR_PATTERN.test(payload.author)) {
        problems.push(`${JSON.stringify(payload.author)} is not an author`);
    }
    if (problems.length > 0) {
        throw new Error(`Not a resolution: ${problems.join("; ")}`);
    }
    const resolutionId = resolutionIdOf(payload);
    return {
        resolutionId,
        name: resolutionObjectName(payload.positionKey, resolutionId),
        bytes: utf8Bytes(canonicalJson(payload)),
    };
}

/** The resolution stored under `name`, verified: its decision must hash to
 *  the id the name carries, under the position key the name carries, it must
 *  be a decision at all, and its bytes must be exactly its canonical
 *  encoding. */
export function decodeResolutionObject(
    name: string,
    bytes: Uint8Array
): VerdictResolution {
    let resolution: VerdictResolution;
    let canonical: Uint8Array;
    let expected: string;
    try {
        const raw = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
        if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
            throw new Error("not a JSON object");
        }
        resolution = resolutionPayload(raw as VerdictResolution);
        canonical = utf8Bytes(canonicalJson(resolution));
        expected = resolutionObjectName(
            resolution.positionKey,
            resolutionIdOf(resolution)
        );
    } catch (error) {
        throw new VerdictStoreIntegrityError(
            name,
            `unreadable (${error instanceof Error ? error.message : String(error)})`
        );
    }
    if (expected !== name) {
        throw new VerdictStoreIntegrityError(
            name,
            `decides as ${expected}, which is not what its name promises`
        );
    }
    const mistyped =
        (resolution.acceptedVerdictId !== null &&
            typeof resolution.acceptedVerdictId !== "string") ||
        resolution.rejected.some(
            (r) =>
                typeof r.verdictId !== "string" || typeof r.reason !== "string"
        ) ||
        (resolution.createdAt !== undefined &&
            typeof resolution.createdAt !== "number") ||
        (resolution.note !== undefined && typeof resolution.note !== "string");
    const problems = mistyped ? [] : resolutionProblems(resolution);
    if (mistyped || problems.length > 0) {
        throw new VerdictStoreIntegrityError(
            name,
            mistyped ? "a field has the wrong type" : problems.join("; ")
        );
    }
    if (!sameBytes(canonical, bytes)) {
        throw new VerdictStoreIntegrityError(
            name,
            "bytes are not the canonical encoding of the resolution they carry"
        );
    }
    return resolution;
}

/** Store one resolution. Idempotent: the same decision by the same resolver
 *  answers `"exists"`. */
export async function putResolution(
    store: VerdictStoreWriter,
    resolution: VerdictResolution
): Promise<{
    resolutionId: string;
    name: string;
    outcome: VerdictStorePutOutcome;
}> {
    const { resolutionId, name, bytes } = encodeResolutionObject(resolution);
    const outcome = await store.put(name, bytes, RESOLUTION_CONTENT_TYPE);
    return { resolutionId, name, outcome };
}

/** Read one resolution back, verified. `null` when the store has none. */
export async function readResolution(
    store: VerdictStoreReader,
    positionKey: string,
    resolutionId: string
): Promise<VerdictResolution | null> {
    const name = resolutionObjectName(positionKey, resolutionId);
    const bytes = await store.get(name);
    return bytes === null ? null : decodeResolutionObject(name, bytes);
}

// ── Rationale decompositions (PRD issue #10083) ──────────────────────────────
//
// One object per DECIDED decomposition:
// `decompositions/<verdictId>/<attestationAuthor>/<decompositionId>`, the id
// being the record's own hash (`gre/ai/verdicts/decomposition.ts`). Grouped
// under the attestation it decomposes, so every decision about one Rationale
// is one listing. An open proposal is never stored — it is a question, and
// the store keeps answers — and the attestation itself is never touched: its
// object, its name and its verdict's id are what they were.

/** Where decomposition objects live in the bucket. */
export const DECOMPOSITION_OBJECT_PREFIX = "decompositions/";

const DECOMPOSITION_CONTENT_TYPE = "application/json";

/** `decompositions/<verdictId>/<author>/<decompositionId>`. Throws on a
 *  malformed part, so an email can never become part of an object name. */
export function decompositionObjectName(
    verdictId: string,
    attestationAuthor: string,
    decompositionId: string
): string {
    if (!VERDICT_HASH_PATTERN.test(verdictId)) {
        throw new Error(`Not a verdict id: ${JSON.stringify(verdictId)}`);
    }
    if (!VERDICT_AUTHOR_PATTERN.test(attestationAuthor)) {
        throw new Error(
            `Not a verdict author: ${JSON.stringify(attestationAuthor)}`
        );
    }
    if (!VERDICT_HASH_PATTERN.test(decompositionId)) {
        throw new Error(
            `Not a decomposition id: ${JSON.stringify(decompositionId)}`
        );
    }
    return `${DECOMPOSITION_OBJECT_PREFIX}${verdictId}/${attestationAuthor}/${decompositionId}`;
}

/** The record's fields, field by field, readings canonical — so one decision
 *  has ONE byte encoding whichever form listed its Factors. */
function decompositionPayload(
    record: RationaleDecomposition
): RationaleDecomposition {
    return {
        verdictId: record.verdictId,
        attestationAuthor: record.attestationAuthor,
        proposer: record.proposer,
        proposal: canonicalReading(record.proposal),
        state: record.state,
        ...(record.correction === undefined
            ? {}
            : { correction: canonicalReading(record.correction) }),
        ...(record.proposedAt === undefined
            ? {}
            : { proposedAt: record.proposedAt }),
        ...(record.decidedAt === undefined
            ? {}
            : { decidedAt: record.decidedAt }),
        ...(record.deployment === undefined
            ? {}
            : { deployment: record.deployment }),
        ...(record.deploymentKind === undefined
            ? {}
            : { deploymentKind: record.deploymentKind }),
    };
}

/** Every reason a decomposition cannot be STORED: not a decomposition, an
 *  author that is not one, or an open proposal. */
function storableDecompositionProblems(
    record: RationaleDecomposition
): string[] {
    const problems = decompositionProblems(record);
    if (!VERDICT_AUTHOR_PATTERN.test(record.attestationAuthor)) {
        problems.push(
            `${JSON.stringify(record.attestationAuthor)} is not an author`
        );
    }
    if (record.state === "proposed") {
        problems.push("an open proposal is not stored, only a decision");
    }
    return problems;
}

/** A decided decomposition as the object the store holds. Throws when it
 *  could not be stored (`storableDecompositionProblems`). */
export function encodeDecompositionObject(record: RationaleDecomposition): {
    decompositionId: string;
    name: string;
    bytes: Uint8Array;
} {
    const payload = decompositionPayload(record);
    const problems = storableDecompositionProblems(payload);
    if (problems.length > 0) {
        throw new Error(`Not a decomposition: ${problems.join("; ")}`);
    }
    const decompositionId = decompositionIdOf(payload);
    return {
        decompositionId,
        name: decompositionObjectName(
            payload.verdictId,
            payload.attestationAuthor,
            decompositionId
        ),
        bytes: utf8Bytes(canonicalJson(payload)),
    };
}

function isReadingShaped(value: unknown): value is DecompositionReading {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return false;
    }
    const { factors, dominant, condition } = value as Record<string, unknown>;
    return (
        Array.isArray(factors) &&
        factors.every(
            (f) =>
                f !== null &&
                typeof f === "object" &&
                typeof (f as DecompositionReading["factors"][number]).name ===
                    "string"
        ) &&
        typeof dominant === "string" &&
        condition !== null &&
        typeof condition === "object" &&
        !Array.isArray(condition)
    );
}

const DECOMPOSITION_REQUIRED: ReadonlySet<string> = new Set([
    "verdictId",
    "attestationAuthor",
    "proposer",
]);

/** The decomposition stored under `name`, verified: a storable decision, the
 *  attestation and id its name carries, and exactly its canonical bytes. */
export function decodeDecompositionObject(
    name: string,
    bytes: Uint8Array
): RationaleDecomposition {
    let record: RationaleDecomposition;
    let canonical: Uint8Array;
    try {
        const raw = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
        if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
            throw new Error("not a JSON object");
        }
        const fields = raw as Record<string, unknown>;
        if (
            !isReadingShaped(fields.proposal) ||
            (fields.correction !== undefined &&
                !isReadingShaped(fields.correction))
        ) {
            throw new Error("a reading is not an object of Factors");
        }
        record = decompositionPayload(raw as RationaleDecomposition);
        canonical = utf8Bytes(canonicalJson(record));
    } catch (error) {
        throw new VerdictStoreIntegrityError(
            name,
            `unreadable (${error instanceof Error ? error.message : String(error)})`
        );
    }
    const mistyped = (
        [
            ["verdictId", "string"],
            ["attestationAuthor", "string"],
            ["proposer", "string"],
            ["proposedAt", "number"],
            ["decidedAt", "number"],
            ["deployment", "string"],
        ] as const
    ).find(([field, type]) => {
        const value = record[field];
        return (
            (value !== undefined || DECOMPOSITION_REQUIRED.has(field)) &&
            typeof value !== type
        );
    });
    if (
        mistyped !== undefined ||
        (record.deploymentKind !== undefined &&
            record.deploymentKind !== "cloud" &&
            record.deploymentKind !== "local")
    ) {
        throw new VerdictStoreIntegrityError(
            name,
            `field ${mistyped?.[0] ?? "deploymentKind"} has the wrong type`
        );
    }
    const problems = storableDecompositionProblems(record);
    if (problems.length > 0) {
        throw new VerdictStoreIntegrityError(name, problems.join("; "));
    }
    const expected = decompositionObjectName(
        record.verdictId,
        record.attestationAuthor,
        decompositionIdOf(record)
    );
    if (expected !== name) {
        throw new VerdictStoreIntegrityError(
            name,
            `decides as ${expected}, which is not what its name promises`
        );
    }
    if (!sameBytes(canonical, bytes)) {
        throw new VerdictStoreIntegrityError(
            name,
            "bytes are not the canonical encoding of the decomposition they carry"
        );
    }
    return record;
}

/**
 * Store one decided decomposition. Refused unless the store already holds the
 * attestation it decomposes AND that attestation carries a Rationale: a
 * decomposition of words nobody attested would count for a judgement that
 * does not exist. Idempotent: the same decision answers `"exists"`.
 */
export async function putDecomposition(
    store: VerdictStoreWriter,
    record: RationaleDecomposition
): Promise<{
    decompositionId: string;
    name: string;
    outcome: VerdictStorePutOutcome;
}> {
    const { decompositionId, name, bytes } = encodeDecompositionObject(record);
    const attestation = await readAttestation(
        store,
        record.verdictId,
        record.attestationAuthor
    );
    if (attestation === null) {
        throw new Error(
            `the store holds no attestation of ${record.verdictId} by ${record.attestationAuthor}`
        );
    }
    const target = decompositionTargetProblem(attestation);
    if (target !== null) throw new Error(target);
    const outcome = await store.put(name, bytes, DECOMPOSITION_CONTENT_TYPE);
    return { decompositionId, name, outcome };
}

/** Read one decomposition back, verified. `null` when the store has none. */
export async function readDecomposition(
    store: VerdictStoreReader,
    verdictId: string,
    attestationAuthor: string,
    decompositionId: string
): Promise<RationaleDecomposition | null> {
    const name = decompositionObjectName(
        verdictId,
        attestationAuthor,
        decompositionId
    );
    const bytes = await store.get(name);
    return bytes === null ? null : decodeDecompositionObject(name, bytes);
}

// ── Author aliases (issue #3585, ADR 0128 §4) ────────────────────────────────
//
// One object per pair of authors who are one person:
// `aliases/<author>/<author>`, the two sorted, so the fact has one name
// whichever way round it was recorded. In the bucket, never in git: the
// repository is public, and a mapping of accounts to one human is exactly
// what the bucket is private for. Immutable like everything else — an alias
// is never retracted, because joining two of one's own accounts is not a
// judgement that goes stale.

/** Where alias objects live in the bucket. */
export const ALIAS_OBJECT_PREFIX = "aliases/";

const ALIAS_CONTENT_TYPE = "application/json";

/** The alias with its authors sorted. Throws when either is not an author or
 *  both are the same one — an alias joining nothing is not a fact. */
function aliasPayload(alias: VerdictAuthorAlias): VerdictAuthorAlias {
    const pair = alias.authors;
    if (!Array.isArray(pair) || pair.length !== 2) {
        throw new Error("an alias joins exactly two authors");
    }
    for (const author of pair) {
        if (
            typeof author !== "string" ||
            !VERDICT_AUTHOR_PATTERN.test(author)
        ) {
            throw new Error(`Not a verdict author: ${JSON.stringify(author)}`);
        }
    }
    if (pair[0] === pair[1]) {
        throw new Error(`an alias joins two authors, not ${pair[0]} to itself`);
    }
    const [a, b] = [...pair].sort();
    return { authors: [a, b] };
}

/** An alias as the object the store holds. */
export function encodeAliasObject(alias: VerdictAuthorAlias): {
    name: string;
    bytes: Uint8Array;
} {
    const payload = aliasPayload(alias);
    return {
        name: `${ALIAS_OBJECT_PREFIX}${payload.authors[0]}/${payload.authors[1]}`,
        bytes: utf8Bytes(canonicalJson(payload)),
    };
}

/** The alias stored under `name`, verified: two distinct authors, the name
 *  its sorted pair promises, and exactly its canonical bytes. */
export function decodeAliasObject(
    name: string,
    bytes: Uint8Array
): VerdictAuthorAlias {
    let alias: VerdictAuthorAlias;
    let encoded: { name: string; bytes: Uint8Array };
    try {
        const raw = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
        if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
            throw new Error("not a JSON object");
        }
        alias = aliasPayload(raw as VerdictAuthorAlias);
        encoded = encodeAliasObject(alias);
    } catch (error) {
        throw new VerdictStoreIntegrityError(
            name,
            `unreadable (${error instanceof Error ? error.message : String(error)})`
        );
    }
    if (encoded.name !== name) {
        throw new VerdictStoreIntegrityError(
            name,
            `joins what ${encoded.name} names, which is not what its name promises`
        );
    }
    if (!sameBytes(encoded.bytes, bytes)) {
        throw new VerdictStoreIntegrityError(
            name,
            "bytes are not the canonical encoding of the alias they carry"
        );
    }
    return alias;
}

/** Store one alias. Idempotent, whichever order the authors come in. */
export async function putAlias(
    store: VerdictStoreWriter,
    alias: VerdictAuthorAlias
): Promise<{ name: string; outcome: VerdictStorePutOutcome }> {
    const { name, bytes } = encodeAliasObject(alias);
    const outcome = await store.put(name, bytes, ALIAS_CONTENT_TYPE);
    return { name, outcome };
}

// ── The whole store, read for review (issue #3582) ───────────────────────────

/** Everything the store holds that a classification reads. */
export type StoredVerdictCorpus = {
    verdicts: VerdictJudgement[];
    attestations: VerdictAttestation[];
    resolutions: VerdictResolution[];
};

/** How many GETs a corpus read runs at once. */
const CORPUS_READ_CONCURRENCY = 16;

async function readAll<T>(
    store: VerdictStoreReader,
    names: readonly string[],
    decode: (name: string, bytes: Uint8Array) => T
): Promise<T[]> {
    const out: T[] = [];
    for (let i = 0; i < names.length; i += CORPUS_READ_CONCURRENCY) {
        const batch = names.slice(i, i + CORPUS_READ_CONCURRENCY);
        const read = await Promise.all(
            batch.map(async (name) => {
                const bytes = await store.get(name);
                // Listed a moment ago and gone now: the writer cannot delete,
                // so this is the bucket misbehaving — loud, like a mismatch.
                if (bytes === null) {
                    throw new VerdictStoreIntegrityError(
                        name,
                        "listed but not readable"
                    );
                }
                return decode(name, bytes);
            })
        );
        out.push(...read);
    }
    return out;
}

/**
 * Every verdict, attestation and resolution in the store, each verified
 * against its name. One GET per object: the review surface's read, where the
 * corpus must include what no lock names yet — the pack (ADR 0128 §9) holds
 * only what a promotion already selected, so it cannot serve this.
 */
export async function readStoredCorpus(
    store: VerdictStoreReader,
    retired: ReadonlyMap<string, string> = RETIRED_VERDICTS
): Promise<StoredVerdictCorpus> {
    // A listing is not a snapshot: another deployment's drain may store a
    // verdict and then its attestation while this reads. So the listings run
    // one after another, attestations FIRST — every attestation listed has a
    // verdict that was stored before it and is therefore in the verdict
    // listing that follows, and a verdict stored in between is at worst
    // unattested, never an orphan's missing half. Resolutions come last: one
    // naming a verdict this read missed simply does not match its position.
    const attestationNames = await store.list(ATTESTATION_OBJECT_PREFIX);
    const verdictNames = await store.list(VERDICT_OBJECT_PREFIX);
    const resolutionNames = await store.list(RESOLUTION_OBJECT_PREFIX);
    const [allAttestations, resolutions] = await Promise.all([
        readAll(store, attestationNames, decodeAttestationObject),
        readAll(store, resolutionNames, decodeResolutionObject),
    ]);
    // The lane fixtures that leaked before the outbox refused them (issue
    // #4905): the store never deletes, so the reader drops them — and every
    // verdict only a fixture attests, unread.
    // Each author's word as it stands: the newest of their revisions (issue
    // #11395) — so a fixture revised into a real word is read as the real one.
    const { attestations: unfixtured, fixtureOnlyVerdictIds } =
        withoutLaneFixtures(currentAttestations(allAttestations));
    // A retired verdict (`RETIRED_VERDICTS`, issue #13839) is never read,
    // and neither is any attestation of it.
    const attestations = unfixtured.filter((a) => !retired.has(a.verdictId));
    const verdicts = await readAll(
        store,
        verdictNames.filter((name) => {
            const id = verdictIdOfObjectName(name);
            return (
                id === null ||
                (!fixtureOnlyVerdictIds.has(id) && !retired.has(id))
            );
        }),
        decodeVerdictObject
    );
    return { verdicts, attestations, resolutions };
}

/** Every decomposition in the store, each verified against its name — the
 *  read the Factor vocabulary and the Gate 1 report are computed from. Apart
 *  from `readStoredCorpus`, whose verdicts and attestations it never moves. */
export async function readStoredDecompositions(
    store: VerdictStoreReader
): Promise<RationaleDecomposition[]> {
    const names = await store.list(DECOMPOSITION_OBJECT_PREFIX);
    return await readAll(store, names, decodeDecompositionObject);
}
