// The per-account limit on Playbook questions (ADR 0187 Decision 3, PRD issue
// #11330 story 28, issue #11341): so the Playbook cannot be rebuilt by asking.
// PURE — the bucket arithmetic and its configuration; the row it is kept in is
// `playbookQuota`, written by `convex/playbook.ts`.
//
// A TOKEN BUCKET per account: `burst` questions at once, refilled at
// `perMinute`. A Bot game asks once per real Bot decision, and a decision
// takes seconds of search, so a player never meets it; a script asking in a
// loop meets it within a minute. Over the limit is "absent", never an error:
// the Bot plays as today.
//
// CONFIGURATION, not code: the deployment's `PLAYBOOK_LIMIT_PER_MINUTE` and
// `PLAYBOOK_LIMIT_BURST` override the defaults below (`npx convex env set`).

/** The limit one account is held to. */
export type PlaybookLimit = { perMinute: number; burst: number };

/** The default: a question every two seconds, sustained, thirty at once —
 *  above any Bot's decision rate (a real decision is a search of seconds). */
export const DEFAULT_PLAYBOOK_LIMIT: PlaybookLimit = {
    perMinute: 30,
    burst: 30,
};

function positive(raw: string | undefined, fallback: number): number {
    if (raw === undefined || raw.trim() === "") return fallback;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** The limit the deployment is configured with. */
export function playbookLimitOf(
    env: Record<string, string | undefined>
): PlaybookLimit {
    return {
        perMinute: positive(
            env.PLAYBOOK_LIMIT_PER_MINUTE,
            DEFAULT_PLAYBOOK_LIMIT.perMinute
        ),
        burst: positive(env.PLAYBOOK_LIMIT_BURST, DEFAULT_PLAYBOOK_LIMIT.burst),
    };
}

/** One account's bucket: the tokens it held at `at` (ms). */
export type PlaybookBucket = { tokens: number; at: number };

/** Take one question from `bucket` at `now`: whether it is allowed, and the
 *  bucket to store. A fresh account starts full; a clock that went back
 *  refills nothing. */
export function takePlaybookQuestion(
    bucket: PlaybookBucket | null,
    now: number,
    limit: PlaybookLimit
): { allowed: boolean; bucket: PlaybookBucket } {
    const elapsed = bucket ? Math.max(0, now - bucket.at) : 0;
    const held = bucket
        ? Math.min(
              limit.burst,
              bucket.tokens + (elapsed * limit.perMinute) / 60_000
          )
        : limit.burst;
    if (held < 1) return { allowed: false, bucket: { tokens: held, at: now } };
    return { allowed: true, bucket: { tokens: held - 1, at: now } };
}
