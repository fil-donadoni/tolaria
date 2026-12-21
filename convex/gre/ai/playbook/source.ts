// Who stands behind a Playbook entry, and how an entry supports a move (ADR
// 0187): the leaf types the search, the decision record and the decision box
// read. A leaf on purpose — it imports nothing — so reading a proposal never
// pulls the Verdict modules an entry is built from into the Brain's graph.

/** The kinds of source a Playbook entry comes from (ADR 0187): a player the
 *  owner designated, a language model's Synthetic Verdict, the owner, the
 *  blade registry's `must` tier with its verified variants (Amendment III
 *  point 5, issue #12050), and a Parallel Scenario written from the Rule of
 *  Engagement of a `must` or Must-not entry (issue #13803). */
export const PLAYBOOK_SOURCE_KINDS = [
    "designated-player",
    "synthetic",
    "owner",
    "must-tier",
    "parallel",
] as const;

export type PlaybookSourceKind = (typeof PLAYBOOK_SOURCE_KINDS)[number];

/** Who an entry's judgement came from: an opaque id (an account handle, a
 *  model and prompt version, `owner`) and its kind. Never an email. */
export type PlaybookSource = { id: string; kind: PlaybookSourceKind };

/** One neighbour's support for one candidate. */
export type PlaybookSupport = {
    entryId: string;
    source: PlaybookSource;
    /** L1 between the request's position and the entry's. */
    distance: number;
    /** Cosine distance between the entry's right move's change and this
     *  candidate's (`changeCosineDistance`): 0 = the same direction. */
    moveDistance: number;
};
