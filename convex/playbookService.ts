// The server's half of the Playbook question (ADR 0187 Decision 3, issue
// #11341), PURE: what the deployment is configured with, how the service is
// asked, and what of its answer may reach a browser. The Convex wiring —
// authentication, the per-account limit, the action itself — is
// `convex/playbook.ts`.
//
// THE CREDENTIAL. `PLAYBOOK_SERVICE_URL` and `PLAYBOOK_SERVICE_KEY` live only
// in the deployment's environment (`npx convex env set`), never in the
// repository. A deployment without both answers every question "absent"
// (`unconfigured`): the Bot plays as today.
//
// WHAT REACHES THE BROWSER. Only, per candidate, the support and the
// identities the trace names: entry id, source id and kind, the two distances.
// The answer is REBUILT field by field from the service's JSON
// (`clientAnswerOf`), never passed through, so a field the service adds — an
// entry's position, its candidates, its move — can never ride along.
//
// ABSENT, NEVER AN ERROR. A timeout, a refused key, a 5xx, a body that is not
// an answer: each is `{ answered: false, absence }`, and the caller plays on.

import {
    PLAYBOOK_CONTRACT_VERSION,
    PLAYBOOK_REFERENCE_METRIC,
    type PlaybookAnswer,
    type PlaybookRequest,
} from "./gre/ai/playbook/contract";
import type { PlaybookAbsence } from "./gre/ai/playbook/consult";
import {
    PLAYBOOK_SOURCE_KINDS,
    type PlaybookSupport,
} from "./gre/ai/playbook/source";
import type { NamedVector } from "./gre/ai/playbook/types";

/** How long the server waits for the service before the answer is "absent".
 *  The service answers from memory in well under this on one machine beside
 *  Convex (`docs/guides/playbook-repo.md` § Hosting); the bound is for a
 *  service that is down, cold or slow, so the Bot's search loses at most this
 *  much of its budget to the server's leg. */
export const PLAYBOOK_SERVICE_TIMEOUT_MS = 400;

/** The most neighbours a question may ask for. */
export const PLAYBOOK_MAX_NEIGHBOURS = 20;

/** The most candidates a question may carry: a root wider than this is not a
 *  question the Playbook is asked (the search still plays it). */
export const PLAYBOOK_MAX_CANDIDATES = 256;

/** The most named columns one vector may carry (the Generated Vector has
 *  ~10,700 columns, a real position names a few hundred at most). */
export const PLAYBOOK_MAX_COLUMNS = 4096;

/** Where the service is and the key it asks for. */
export type PlaybookServiceConfig = { url: string; key: string };

/** The deployment's service configuration, or `null` when it holds none. */
export function playbookServiceConfig(
    env: Record<string, string | undefined>
): PlaybookServiceConfig | null {
    const url = env.PLAYBOOK_SERVICE_URL?.trim();
    const key = env.PLAYBOOK_SERVICE_KEY?.trim();
    if (!url || !key) return null;
    return { url: url.replace(/\/+$/, ""), key };
}

/** What the server answers the browser. */
export type PlaybookAskResult =
    | { answered: true; answer: PlaybookAnswer }
    | {
          answered: false;
          absence: Exclude<PlaybookAbsence, "mismatch">;
      };

/** A named vector as the contract spells it: `[name, count]` rows, names
 *  strictly ascending, counts whole and non-zero. `null` when it is not one
 *  (the service would refuse it). */
export function namedVectorOf(raw: unknown): NamedVector | null {
    if (!Array.isArray(raw) || raw.length > PLAYBOOK_MAX_COLUMNS) return null;
    const out: NamedVector = [];
    let previous: string | null = null;
    for (let i = 0; i < raw.length; i++) {
        const row: unknown = raw[i];
        if (!Array.isArray(row) || row.length !== 2) return null;
        const [name, count] = row as unknown[];
        if (typeof name !== "string" || typeof count !== "number") return null;
        if (!Number.isSafeInteger(count) || count === 0) return null;
        if (previous !== null && !(previous < name)) return null;
        previous = name;
        out.push([name, count]);
    }
    return out;
}

/** The request the server sends for a browser's question, or `null` when the
 *  question is not one the service can be asked. */
export function playbookServiceRequestOf(args: {
    position: unknown;
    candidates: unknown;
    k: unknown;
}): PlaybookRequest | null {
    const position = namedVectorOf(args.position);
    if (!position) return null;
    if (
        !Array.isArray(args.candidates) ||
        args.candidates.length === 0 ||
        args.candidates.length > PLAYBOOK_MAX_CANDIDATES
    ) {
        return null;
    }
    const candidates: NamedVector[] = [];
    for (let i = 0; i < args.candidates.length; i++) {
        const vector = namedVectorOf(args.candidates[i]);
        if (!vector) return null;
        candidates.push(vector);
    }
    const k = args.k;
    if (typeof k !== "number" || !Number.isSafeInteger(k) || k < 1) return null;
    return {
        contract: PLAYBOOK_CONTRACT_VERSION,
        metric: PLAYBOOK_REFERENCE_METRIC,
        k: Math.min(k, PLAYBOOK_MAX_NEIGHBOURS),
        position,
        candidates,
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function distanceOf(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) && value >= 0
        ? value
        : null;
}

const SOURCE_KINDS: readonly string[] = PLAYBOOK_SOURCE_KINDS;

function supportOf(raw: unknown): PlaybookSupport | null {
    if (!isRecord(raw) || !isRecord(raw.source)) return null;
    const { entryId } = raw;
    const { id, kind } = raw.source;
    const distance = distanceOf(raw.distance);
    const moveDistance = distanceOf(raw.moveDistance);
    if (
        typeof entryId !== "string" ||
        typeof id !== "string" ||
        typeof kind !== "string" ||
        !SOURCE_KINDS.includes(kind) ||
        distance === null ||
        moveDistance === null
    ) {
        return null;
    }
    return {
        entryId,
        source: { id, kind: kind as PlaybookSupport["source"]["kind"] },
        distance,
        moveDistance,
    };
}

/** The answer the browser may receive, rebuilt field by field from the
 *  service's JSON for a request of `candidateCount` candidates — or `null`
 *  when the JSON is not an answer to that request. */
export function clientAnswerOf(
    raw: unknown,
    candidateCount: number
): PlaybookAnswer | null {
    if (!isRecord(raw) || raw.contract !== PLAYBOOK_CONTRACT_VERSION)
        return null;
    if (!Array.isArray(raw.candidates)) return null;
    if (raw.candidates.length !== candidateCount) return null;
    const candidates: PlaybookAnswer["candidates"] = [];
    for (let i = 0; i < raw.candidates.length; i++) {
        const row: unknown = raw.candidates[i];
        if (!isRecord(row) || row.index !== i || !Array.isArray(row.support))
            return null;
        const support: PlaybookSupport[] = [];
        for (let j = 0; j < row.support.length; j++) {
            const one = supportOf(row.support[j]);
            if (!one) return null;
            support.push(one);
        }
        candidates.push({ index: i, support });
    }
    const { proposal } = raw;
    if (
        proposal !== null &&
        !(
            typeof proposal === "number" &&
            Number.isSafeInteger(proposal) &&
            proposal >= 0 &&
            proposal < candidateCount
        )
    ) {
        return null;
    }
    return { contract: PLAYBOOK_CONTRACT_VERSION, candidates, proposal };
}

/** The transport: `fetch`'s shape, so a test hands in a failing one. */
export type PlaybookFetch = (
    url: string,
    init: {
        method: "POST";
        headers: Record<string, string>;
        body: string;
        signal: AbortSignal;
    }
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** Ask the service `request`, waiting at most `timeoutMs`. Never throws. */
export async function askPlaybookService(
    transport: PlaybookFetch,
    config: PlaybookServiceConfig,
    request: PlaybookRequest,
    timeoutMs: number = PLAYBOOK_SERVICE_TIMEOUT_MS
): Promise<PlaybookAskResult> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Raced as well as aborted: a transport that ignores the signal still
    // answers "absent" on time.
    const late = new Promise<PlaybookAskResult>((resolve) => {
        timer = setTimeout(() => {
            controller.abort();
            resolve({ answered: false, absence: "timeout" });
        }, timeoutMs);
    });
    const asked = (async (): Promise<PlaybookAskResult> => {
        try {
            const response = await transport(`${config.url}/v1/propose`, {
                method: "POST",
                headers: {
                    authorization: `Bearer ${config.key}`,
                    "content-type": "application/json",
                },
                body: JSON.stringify(request),
                signal: controller.signal,
            });
            if (!response.ok) return { answered: false, absence: "failed" };
            const answer = clientAnswerOf(
                await response.json(),
                request.candidates.length
            );
            return answer
                ? { answered: true, answer }
                : { answered: false, absence: "failed" };
        } catch {
            return {
                answered: false,
                absence: controller.signal.aborted ? "timeout" : "failed",
            };
        }
    })();
    try {
        return await Promise.race([asked, late]);
    } finally {
        clearTimeout(timer);
    }
}
