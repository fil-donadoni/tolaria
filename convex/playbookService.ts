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
// identities the trace names: entry id, source id and kind, the two distances;
// and the store's curve (contract 5), four numbers that are an aggregate of
// the whole store, never of one entry; and the Policy's reading (contract 7,
// issue #13808): a score per candidate of the browser's own question, the
// proposal they make, and the margin curve's three numbers — never a tree.
// The answer is REBUILT field by field from the service's JSON
// (`clientAnswerOf`), never passed through, so a field the service adds — an
// entry's position, its candidates, its move — can never ride along.
//
// THE SIDEBOARDING PLAN. The second question, "the plan for this pair, or
// none", is asked the same way (`askSideboardingPlanService`) and read the
// same way: rebuilt, never passed through.
//
// ABSENT, NEVER AN ERROR. A timeout, a refused key, a 5xx, a body that is not
// an answer: each is `{ answered: false, absence }`, and the caller plays on.

import {
    PLAYBOOK_CONTRACT_VERSION,
    PLAYBOOK_REFERENCE_METRIC,
    playbookPolicyProposal,
    playbookSupportConfidence,
    type PlaybookAnswer,
    type PlaybookCurve,
    type PlaybookPolicyAnswer,
    type PlaybookRequest,
} from "./gre/ai/playbook/contract";
import type { PlaybookAbsence } from "./gre/ai/playbook/consult";
import { CLASS_OF_MOVE_KIND } from "./gre/ai/verdicts/coverage";
import {
    PLAYBOOK_SOURCE_KINDS,
    type PlaybookSupport,
} from "./gre/ai/playbook/source";
import {
    isSideboardingDeckId,
    SIDEBOARDING_PLAN_CONTRACT_VERSION,
    sideboardingPlanRequestOf,
    sideboardingPlanShapeProblem,
    type SideboardingPlan,
    type SideboardingPlanAnswer,
    type SideboardingPlanAskResult,
    type SideboardingPlanCard,
    type SideboardingPlanRequest,
    type SideboardingPlanSource,
} from "./gre/ai/playbook/sideboardingPlan";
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
          absence: Exclude<PlaybookAbsence, "mismatch" | "no-policy">;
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
    kinds: unknown;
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
    const kinds = moveKindsOf(args.kinds, candidates.length);
    if (!kinds) return null;
    return {
        contract: PLAYBOOK_CONTRACT_VERSION,
        metric: PLAYBOOK_REFERENCE_METRIC,
        k: Math.min(k, PLAYBOOK_MAX_NEIGHBOURS),
        position,
        candidates,
        kinds,
    };
}

/** The candidates' move kinds (contract 4), one per candidate and each a
 *  kind the engine has (`CLASS_OF_MOVE_KIND`), or `null`. */
function moveKindsOf(raw: unknown, count: number): string[] | null {
    if (!Array.isArray(raw) || raw.length !== count) return null;
    const out: string[] = [];
    for (let i = 0; i < raw.length; i++) {
        const kind: unknown = raw[i];
        if (
            typeof kind !== "string" ||
            !Object.prototype.hasOwnProperty.call(CLASS_OF_MOVE_KIND, kind)
        )
            return null;
        out.push(kind);
    }
    return out;
}

/** The answer's `uncovered` (contract 4): `null`, or the kinds the store
 *  holds none of — sorted, distinct, every one a kind the request asked
 *  about — or `undefined` when it is neither. */
function uncoveredOf(
    raw: unknown,
    asked: readonly string[]
): string[] | null | undefined {
    if (raw === null) return null;
    if (!Array.isArray(raw)) return undefined;
    const out: string[] = [];
    for (let i = 0; i < raw.length; i++) {
        const kind: unknown = raw[i];
        if (typeof kind !== "string" || !asked.includes(kind)) return undefined;
        if (i > 0 && !(out[i - 1] < kind)) return undefined;
        out.push(kind);
    }
    return out;
}

/** The answer's `curve` (contract 5): `null`, or the store's curve fitted at
 *  the request's `k` — four finite numbers, `k` the request's — or
 *  `undefined` when it is neither. */
function curveOf(raw: unknown, k: number): PlaybookCurve | null | undefined {
    if (raw === null) return null;
    if (!isRecord(raw) || raw.k !== k) return undefined;
    const { intercept, slope, candidatesSlope } = raw;
    if (
        typeof intercept !== "number" ||
        !Number.isFinite(intercept) ||
        typeof slope !== "number" ||
        !Number.isFinite(slope) ||
        typeof candidatesSlope !== "number" ||
        !Number.isFinite(candidatesSlope)
    ) {
        return undefined;
    }
    return { k, intercept, slope, candidatesSlope };
}

/** The answer's `policy` (contract 7): `null`, or one finite score per
 *  candidate, the proposal those scores make (the top one, ties to the
 *  lower index — checked, never trusted) and the margin curve's three
 *  finite coefficients — or `undefined` when it is neither. */
function policyOf(
    raw: unknown,
    candidateCount: number
): PlaybookPolicyAnswer | null | undefined {
    if (raw === null) return null;
    if (!isRecord(raw) || !Array.isArray(raw.scores) || !isRecord(raw.curve))
        return undefined;
    if (raw.scores.length !== candidateCount) return undefined;
    const scores: number[] = [];
    for (let i = 0; i < raw.scores.length; i++) {
        const score: unknown = raw.scores[i];
        if (typeof score !== "number" || !Number.isFinite(score))
            return undefined;
        scores.push(score);
    }
    const proposal = playbookPolicyProposal(scores);
    if (raw.proposal !== proposal) return undefined;
    const { intercept, slope, candidatesSlope } = raw.curve;
    if (
        typeof intercept !== "number" ||
        !Number.isFinite(intercept) ||
        typeof slope !== "number" ||
        !Number.isFinite(slope) ||
        typeof candidatesSlope !== "number" ||
        !Number.isFinite(candidatesSlope)
    ) {
        return undefined;
    }
    return { scores, proposal, curve: { intercept, slope, candidatesSlope } };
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
 *  service's JSON for `request` — `request.kinds.length` candidates of those
 *  move kinds, read at `request.k` — or `null` when the JSON is not an
 *  answer to it. */
export function clientAnswerOf(
    raw: unknown,
    request: Pick<PlaybookRequest, "kinds" | "k">
): PlaybookAnswer | null {
    const { kinds } = request;
    const candidateCount = kinds.length;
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
    // The confidence is checked, not trusted (contract 3): it is a function
    // of the proposal's support, which the answer carries, and the service
    // sums it in the one order the reference does — the same float, exactly.
    const confidence =
        proposal === null
            ? null
            : playbookSupportConfidence(candidates[proposal].support);
    if (raw.confidence !== confidence) return null;
    // Uncovered (contract 4) is checked too: it names only kinds asked about,
    // and an uncovered answer reads no entry, so it proposes nothing.
    const uncovered = uncoveredOf(raw.uncovered, kinds);
    if (uncovered === undefined) return null;
    if (
        uncovered !== null &&
        (proposal !== null || candidates.some((c) => c.support.length > 0))
    ) {
        return null;
    }
    // The curve (contract 5) is rebuilt too, and only one fitted at the
    // request's `k` is an answer to it.
    const curve = curveOf(raw.curve, request.k);
    if (curve === undefined) return null;
    // The Policy's reading (contract 7) is rebuilt too; an uncovered
    // question carries none.
    const policy = policyOf(raw.policy, candidateCount);
    if (policy === undefined) return null;
    if (uncovered !== null && policy !== null) return null;
    return {
        contract: PLAYBOOK_CONTRACT_VERSION,
        candidates,
        proposal,
        confidence,
        uncovered,
        curve,
        policy,
    };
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

/** POST `body` to the service at `path` and read the reply with `read`,
 *  waiting at most `timeoutMs`. Never throws: a refused, failed or unreadable
 *  reply is `failed`, a late one `timeout`. */
async function postToPlaybookService<T>(
    transport: PlaybookFetch,
    config: PlaybookServiceConfig,
    path: string,
    body: unknown,
    read: (raw: unknown) => T | null,
    timeoutMs: number
): Promise<
    | { answered: true; answer: T }
    | { answered: false; absence: "timeout" | "failed" }
> {
    type Result =
        | { answered: true; answer: T }
        | { answered: false; absence: "timeout" | "failed" };
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Raced as well as aborted: a transport that ignores the signal still
    // answers "absent" on time.
    const late = new Promise<Result>((resolve) => {
        timer = setTimeout(() => {
            controller.abort();
            resolve({ answered: false, absence: "timeout" });
        }, timeoutMs);
    });
    const asked = (async (): Promise<Result> => {
        try {
            const response = await transport(`${config.url}${path}`, {
                method: "POST",
                headers: {
                    authorization: `Bearer ${config.key}`,
                    "content-type": "application/json",
                },
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            if (!response.ok) return { answered: false, absence: "failed" };
            const answer = read(await response.json());
            return answer !== null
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

/** Ask the service `request`, waiting at most `timeoutMs`. Never throws. */
export function askPlaybookService(
    transport: PlaybookFetch,
    config: PlaybookServiceConfig,
    request: PlaybookRequest,
    timeoutMs: number = PLAYBOOK_SERVICE_TIMEOUT_MS
): Promise<PlaybookAskResult> {
    return postToPlaybookService(
        transport,
        config,
        "/v1/propose",
        request,
        (raw) => clientAnswerOf(raw, request),
        timeoutMs
    );
}

// ---------------------------------------------------------------------------
// The Sideboarding Plan question (PRD issue #12020): "the plan for this pair,
// or none" — `POST /v1/sideboarding-plan`, the contract of
// `./gre/ai/playbook/sideboardingPlan`. The plan is rebuilt field by field,
// never passed through, and a plan for another pair or of a bad shape is no
// answer: a service fault never reaches the Bot's deck.
// ---------------------------------------------------------------------------

/** The request the server sends for a pair, or `null` when it is not one. */
export function sideboardingPlanServiceRequestOf(args: {
    deck: unknown;
    opponentDeck: unknown;
}): SideboardingPlanRequest | null {
    const { deck, opponentDeck } = args;
    if (!isSideboardingDeckId(deck) || !isSideboardingDeckId(opponentDeck)) {
        return null;
    }
    return sideboardingPlanRequestOf(deck, opponentDeck);
}

function planCardsOf(raw: unknown): SideboardingPlanCard[] | null {
    if (!Array.isArray(raw)) return null;
    const out: SideboardingPlanCard[] = [];
    for (let i = 0; i < raw.length; i++) {
        const row: unknown = raw[i];
        if (!isRecord(row)) return null;
        const { cardId, count } = row;
        if (typeof cardId !== "string" || typeof count !== "number") {
            return null;
        }
        out.push({ cardId, count });
    }
    return out;
}

/** The answer to `request`, rebuilt field by field from the service's JSON,
 *  or `null` when the JSON is not an answer to it. */
export function sideboardingPlanAnswerOf(
    raw: unknown,
    request: SideboardingPlanRequest
): SideboardingPlanAnswer | null {
    if (!isRecord(raw) || raw.contract !== SIDEBOARDING_PLAN_CONTRACT_VERSION)
        return null;
    if (raw.plan === null) {
        return { contract: SIDEBOARDING_PLAN_CONTRACT_VERSION, plan: null };
    }
    if (!isRecord(raw.plan)) return null;
    const out = planCardsOf(raw.plan.out);
    const into = planCardsOf(raw.plan.in);
    if (!out || !into) return null;
    if (
        raw.plan.deck !== request.deck ||
        raw.plan.opponentDeck !== request.opponentDeck
    ) {
        return null;
    }
    const plan: SideboardingPlan = {
        deck: request.deck,
        opponentDeck: request.opponentDeck,
        out,
        in: into,
    };
    if (sideboardingPlanShapeProblem(plan) !== null) return null;
    return { contract: SIDEBOARDING_PLAN_CONTRACT_VERSION, plan };
}

/** Ask the service for the plan for `request`'s pair. Never throws. */
export function askSideboardingPlanService(
    transport: PlaybookFetch,
    config: PlaybookServiceConfig,
    request: SideboardingPlanRequest,
    timeoutMs: number = PLAYBOOK_SERVICE_TIMEOUT_MS
): Promise<SideboardingPlanAskResult> {
    return postToPlaybookService(
        transport,
        config,
        "/v1/sideboarding-plan",
        request,
        (raw) => sideboardingPlanAnswerOf(raw, request),
        timeoutMs
    );
}

/** Plans asked of the service; with no configuration, every answer is
 *  absent (`unconfigured`) and the Bot keeps its Maindeck. */
export function remoteSideboardingPlans(
    transport: PlaybookFetch,
    config: PlaybookServiceConfig | null,
    timeoutMs: number = PLAYBOOK_SERVICE_TIMEOUT_MS
): SideboardingPlanSource {
    return {
        kind: "remote",
        ask: (request) =>
            config
                ? askSideboardingPlanService(
                      transport,
                      config,
                      request,
                      timeoutMs
                  )
                : Promise.resolve({
                      answered: false,
                      absence: "unconfigured",
                  }),
    };
}
