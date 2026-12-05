// A designated player's decision, captured on Tolaria (ADR 0187 Decision 5,
// issue #11342): the position, every legal move, the one the player made, the
// game it was made in and the account it came from — the record a Playbook
// entry of kind `designated-player` is lowered from.
//
// WHO IS A SOURCE. An account the owner designated by the deployment's
// `PLAYBOOK_DESIGNATED_ACCOUNTS` (user ids, never a name in code), that has
// accepted the notice telling it its decisions are kept. Nobody else
// contributes anything: `playbookCaptureStanding` is the one gate the server's
// status query and its intake mutation both read.
//
// ONE RECORD PER DECISION, SIDE BY GAME. Every human-seat decision of a
// vs-Bot game is one record; its side is its game's (`playbookSideOfGame`,
// one game in five on that source's exam) and is stamped on the record, so a
// reader never re-derives it differently.
//
// NOT YET AN ENTRY. A record is unmoderated: the owner's ruling of
// 2026-12-03 (ADR 0187 Amendment II) puts an agent's moderation between a
// captured decision and the Playbook (`./moderation`, issue #11718). The
// record names everything that moderation and the export need — the source,
// the game, the `seq` — so a bad decision stays traceable to the account and
// the game it came from. The record is never rewritten: a ruling is kept
// beside it, named by its id.
//
// Pure, synchronous and runtime-free: the `"use node"` drain reaches it, so
// it imports nothing that reaches the card registry.

import { canonicalJson } from "../verdicts/identity";
import { sha256Hex } from "../verdicts/sha256";
import type { VerdictCandidate } from "../verdicts/types";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import { playbookSideOfGame, type PlaybookSide } from "./split";
import type { PlaybookSource } from "./source";

/** The record layout this module writes. A reader refuses any other. */
export const DESIGNATED_DECISION_SCHEMA = 1;

/** The prefix of a record id; versions the encoding, never the payload. */
export const DESIGNATED_DECISION_ID_PREFIX = "pd1-";

/** Where the records live in the Verdict Store's bucket: a prefix of their
 *  own, so no reader of the Verdict corpus ever lists one. */
export const DESIGNATED_DECISION_OBJECT_PREFIX = "playbook-designated/";

/** The deployment variable naming the designated accounts: user ids,
 *  separated by commas or whitespace. Absent or blank = nobody. */
export const PLAYBOOK_DESIGNATED_ACCOUNTS_ENV = "PLAYBOOK_DESIGNATED_ACCOUNTS";

/** A Convex document id: lowercase letters and digits. */
const ACCOUNT_ID_PATTERN = /^[a-z0-9]+$/;

/** The designated accounts named by `text`. Throws, naming the variable and
 *  never echoing its value, on anything that is not a list of ids — a
 *  malformed list designates nobody rather than a misread somebody. */
export function parseDesignatedAccounts(
    text: string | undefined
): ReadonlySet<string> {
    const ids = (text ?? "").split(/[\s,]+/).filter((id) => id !== "");
    for (let i = 0; i < ids.length; i++) {
        if (!ACCOUNT_ID_PATTERN.test(ids[i])) {
            throw new Error(
                `${PLAYBOOK_DESIGNATED_ACCOUNTS_ENV} is not a list of user ids`
            );
        }
    }
    return new Set(ids);
}

/** What the account answered to the notice, or `null` before it was shown
 *  an answer. Declining is for good: it removes the designation's effect. */
export type PlaybookNoticeAnswer = "accepted" | "declined";

/** Where an account stands. Only `capturing` keeps anything. */
export type PlaybookCaptureStanding =
    | "not-designated"
    | "notice-owed"
    | "declined"
    | "capturing";

/** The one gate: designated by the deployment AND accepted the notice. */
export function playbookCaptureStanding(
    userId: string,
    designated: ReadonlySet<string>,
    answer: PlaybookNoticeAnswer | null
): PlaybookCaptureStanding {
    if (!designated.has(userId)) return "not-designated";
    if (answer === null) return "notice-owed";
    return answer === "declined" ? "declined" : "capturing";
}

/** One captured decision, as the client lowers it and the server admits it. */
export type DesignatedDecisionInput = {
    /** The position, lowered from the seat's own view (`lowerDecision`): the
     *  deciding seat is `"me"`. */
    spec: ScenarioSpec;
    /** Every legal move of the rebuilt position, in enumeration order. */
    candidates: VerdictCandidate[];
    /** The move the player made, by candidate index. */
    playedIndex: number;
    gameId: string;
    /** The `seq` of the state the decision was made on. */
    seq: number;
};

/** One designated player's decision, as stored. */
export type DesignatedDecision = DesignatedDecisionInput & {
    schema: typeof DESIGNATED_DECISION_SCHEMA;
    /** `pd1-<sha256>` over the decision, the source and the game
     *  (`designatedDecisionIdOf`): a decision sent twice is one record. */
    id: string;
    /** The deciding seat, in the spec's own frame. */
    seat: "me";
    source: PlaybookSource;
    /** The game's side of the split (ADR 0187 Decision 8). */
    side: PlaybookSide;
    /** When the server admitted it (epoch ms). Outside the id. */
    capturedAt: number;
};

/** Why `input` is not a decision worth a record, or `null`. */
export function designatedDecisionProblem(
    input: DesignatedDecisionInput
): string | null {
    const count = input.candidates.length;
    if (count < 2) return "a decision with one legal move states nothing";
    if (new Set(input.candidates.map((c) => c.key)).size !== count) {
        return "two candidates carry the same move key";
    }
    if (
        !Number.isInteger(input.playedIndex) ||
        input.playedIndex < 0 ||
        input.playedIndex >= count
    ) {
        return `played index ${input.playedIndex} is outside the ${count}-candidate list`;
    }
    if (input.gameId.length === 0) return "a captured decision names its game";
    if (!Number.isInteger(input.seq) || input.seq < 0) {
        return `seq ${input.seq} is not a state version`;
    }
    return null;
}

/** The content name of a record: the decision, the source and the game. */
export function designatedDecisionIdOf(
    input: DesignatedDecisionInput,
    source: PlaybookSource
): string {
    return `${DESIGNATED_DECISION_ID_PREFIX}${sha256Hex(
        canonicalJson({
            spec: input.spec,
            candidates: input.candidates.map((c) => ({
                key: c.key,
                description: c.description,
            })),
            playedIndex: input.playedIndex,
            source: { id: source.id, kind: source.kind },
            game: { gameId: input.gameId, seq: input.seq },
        })
    )}`;
}

/** `input` as the record of `sourceId`'s account, or why it is none. */
export function designatedDecisionOf(
    input: DesignatedDecisionInput,
    sourceId: string,
    capturedAt: number
): { decision: DesignatedDecision } | { refused: string } {
    const problem = designatedDecisionProblem(input);
    if (problem !== null) return { refused: problem };
    const source: PlaybookSource = { id: sourceId, kind: "designated-player" };
    return {
        decision: {
            schema: DESIGNATED_DECISION_SCHEMA,
            id: designatedDecisionIdOf(input, source),
            spec: input.spec,
            seat: "me",
            candidates: input.candidates.map((c) => ({
                key: c.key,
                description: c.description,
            })),
            playedIndex: input.playedIndex,
            gameId: input.gameId,
            seq: input.seq,
            source,
            side: playbookSideOfGame(input.gameId),
            capturedAt,
        },
    };
}

/** The object a record is stored under. */
export function designatedDecisionObjectName(id: string): string {
    if (!id.startsWith(DESIGNATED_DECISION_ID_PREFIX)) {
        throw new Error(`not a designated decision id: ${id}`);
    }
    return `${DESIGNATED_DECISION_OBJECT_PREFIX}${id}.json`;
}

/** The bytes a record is stored as: its canonical JSON. */
export function designatedDecisionBytes(decision: DesignatedDecision): string {
    return canonicalJson(decision);
}

/** The store half the drain needs — the Verdict Store's writer port. */
export type DesignatedDecisionStore = {
    put(
        name: string,
        bytes: Uint8Array,
        contentType: string
    ): Promise<"created" | "exists">;
    get(name: string): Promise<Uint8Array | null>;
};

/** What one drain pass did: the records the store holds now (each re-read
 *  after its write), and the ones left in the outbox for the next pass. */
export type DesignatedDrainReport = {
    stored: string[];
    failed: { decisionId: string; error: string }[];
};

/** Write each record under its own name and read it back. A record the store
 *  already holds (`exists`) is stored: the name is the content's. A failed
 *  write or read-back leaves its row in the outbox, retried by the next
 *  drain — a captured decision is never forgotten before the store has it. */
export async function storeDesignatedDecisions(
    store: DesignatedDecisionStore,
    records: readonly DesignatedDecision[]
): Promise<DesignatedDrainReport> {
    const report: DesignatedDrainReport = { stored: [], failed: [] };
    const encoder = new TextEncoder();
    for (let i = 0; i < records.length; i++) {
        const record = records[i];
        try {
            const name = designatedDecisionObjectName(record.id);
            await store.put(
                name,
                encoder.encode(designatedDecisionBytes(record)),
                "application/json"
            );
            if ((await store.get(name)) === null) {
                throw new Error(`${name} does not read back`);
            }
            report.stored.push(record.id);
        } catch (error) {
            report.failed.push({
                decisionId: record.id,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    return report;
}

/** A stored record read back: its bytes as a `DesignatedDecision`, or a
 *  thrown reason naming `name`. A record whose id is not the hash of its own
 *  content, or whose side is not its game's, is refused — the moderation and
 *  the export read only what the drain wrote. */
export function parseDesignatedDecision(
    text: string,
    name: string
): DesignatedDecision {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        throw new Error(`${name} is not JSON`);
    }
    const record = value as DesignatedDecision | null;
    if (!record || typeof record !== "object") {
        throw new Error(`${name} is not a record`);
    }
    if (record.schema !== DESIGNATED_DECISION_SCHEMA) {
        throw new Error(
            `${name} has schema ${String(record.schema)}, not ${DESIGNATED_DECISION_SCHEMA}`
        );
    }
    if (
        typeof record.id !== "string" ||
        !record.id.startsWith(DESIGNATED_DECISION_ID_PREFIX) ||
        !record.source ||
        record.source.kind !== "designated-player" ||
        typeof record.source.id !== "string" ||
        !Array.isArray(record.candidates) ||
        record.seat !== "me" ||
        !Number.isFinite(record.capturedAt) ||
        Number.isNaN(new Date(record.capturedAt).getTime())
    ) {
        throw new Error(`${name} is not a designated decision record`);
    }
    const problem = designatedDecisionProblem(record);
    if (problem !== null) throw new Error(`${name}: ${problem}`);
    if (designatedDecisionIdOf(record, record.source) !== record.id) {
        throw new Error(`${name}: the id is not the hash of the record`);
    }
    if (record.side !== playbookSideOfGame(record.gameId)) {
        throw new Error(`${name}: the side is not its game's`);
    }
    return record;
}

/** Every record under `DESIGNATED_DECISION_OBJECT_PREFIX`, read through the
 *  store's read half; an object that does not parse is reported, never
 *  read as a record. */
export async function readDesignatedDecisions(store: {
    list(prefix: string): Promise<string[]>;
    get(name: string): Promise<Uint8Array | null>;
}): Promise<{
    records: DesignatedDecision[];
    unreadable: { name: string; error: string }[];
}> {
    const decoder = new TextDecoder();
    const records: DesignatedDecision[] = [];
    const unreadable: { name: string; error: string }[] = [];
    const names = await store.list(DESIGNATED_DECISION_OBJECT_PREFIX);
    for (let i = 0; i < names.length; i++) {
        const name = names[i];
        try {
            const bytes = await store.get(name);
            if (bytes === null) throw new Error(`${name} does not read back`);
            records.push(parseDesignatedDecision(decoder.decode(bytes), name));
        } catch (error) {
            unreadable.push({
                name,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    return { records, unreadable };
}
