// The Playbook's part of a bot decision, in words (ADR 0187 Decision 2).
//
// The DecisionTrace carries what the Playbook proposed (`PlaybookTrace`,
// `convex/gre/search.ts`): the move, how near the nearest entry sat, the
// entries behind it and whether the Bot played it. This file is how the
// decision box says it. `PLAYBOOK_SOURCE_LABELS` is exhaustive BY TYPE
// (`Record<PlaybookSourceKind, …>`), so a new kind of source does not compile
// until the box can name it — the `eval-term-labels` discipline.
//
// Pure and client-only (ADR 0074): it reads a trace the search already built.

import type { PlaybookTrace } from "@convex/gre";
import type { PlaybookAbsence } from "@convex/gre/ai/playbook/consult";
import type {
    PlaybookSourceKind,
    PlaybookSupport,
} from "@convex/gre/ai/playbook/source";

/** How the box names each kind of source an entry comes from. */
export const PLAYBOOK_SOURCE_LABELS: Record<PlaybookSourceKind, string> = {
    "designated-player": "player",
    synthetic: "synthetic",
    owner: "owner",
    "must-tier": "must tier",
    parallel: "parallel scenario",
};

/** Why an asked Playbook had nothing to say (issue #11341), exhaustive by
 *  type like the source labels. */
export const PLAYBOOK_ABSENCE_LABELS: Record<PlaybookAbsence, string> = {
    unconfigured: "no service is configured",
    limited: "this account is over its question limit",
    timeout: "it did not answer in time",
    failed: "the question failed",
    mismatch: "its answer did not fit these moves",
    "no-policy": "its answer carried no Policy reading",
};

/** How long the question took, for a Playbook asked before the search. */
function askedIn(playbook: PlaybookTrace): string {
    return playbook.ms === undefined
        ? ""
        : ` Asked in ${Math.round(playbook.ms)} ms.`;
}

/** A pull in [0, 1] as a percentage, whole. */
function formatPull(pull: number): string {
    return `${Math.round(pull * 100)}%`;
}

/** How far a proposal steered the root, in words. */
function steeringOf(playbook: PlaybookTrace, chance: string): string {
    return playbook.weight <= 0
        ? " It was read, not weighed (weight 0)."
        : (playbook.pull ?? 0) > 0
          ? ` It pulled ${formatPull(playbook.pull ?? 0)} of full weight.`
          : ` It pulled nothing: ${chance} puts it at or below chance.`;
}

/** The sentence for a proposal the Playbook Policy made (issue #13809): the
 *  Policy's move, its margin and pull, and the likeness reading beside it,
 *  which pulls nothing. */
function policySentence(
    playbook: PlaybookTrace,
    policy: NonNullable<PlaybookTrace["policy"]>
): string {
    const verdict = playbook.followed ? "played" : "not played";
    const count = playbook.entries.length;
    const support =
        count === 0
            ? "no entry near this position played it"
            : `${count} ${count === 1 ? "entry" : "entries"} near this position played it`;
    const likeness =
        policy.likeness === null
            ? "The likeness reading proposed nothing."
            : `The likeness reading proposed ${policy.likeness}${policy.likenessConfidence === null ? "" : ` (confidence ${Number(policy.likenessConfidence.toFixed(2))})`}; it pulls nothing.`;
    return `The Playbook Policy proposed ${playbook.proposal} — margin ${Number(policy.margin.toFixed(3))} over its next candidate, ${support}; ${verdict}.${steeringOf(playbook, "its margin curve")} ${likeness}${askedIn(playbook)}`;
}

/** One sentence: what the Playbook proposed and whether the Bot played it. */
export function playbookSentence(playbook: PlaybookTrace): string {
    if (playbook.absence) {
        return `The Playbook was absent — ${PLAYBOOK_ABSENCE_LABELS[playbook.absence]}; the Bot played without it.${askedIn(playbook)}`;
    }
    if (playbook.uncovered) {
        return `The Playbook holds no entry at this kind of decision (${playbook.uncovered.join(", ")}); it proposed nothing.${askedIn(playbook)}`;
    }
    if (playbook.proposal === null) {
        return `The Playbook had no entry near this position.${askedIn(playbook)}`;
    }
    if (playbook.policy) return policySentence(playbook, playbook.policy);
    const count = playbook.entries.length;
    const entries = `${count} supporting ${count === 1 ? "entry" : "entries"}`;
    const verdict = playbook.followed ? "played" : "not played";
    const steering = steeringOf(playbook, "the store's curve");
    return `The Playbook proposed ${playbook.proposal} — nearest entry at distance ${playbook.nearestDistance}, ${entries}; ${verdict}.${steering}${askedIn(playbook)}`;
}

/** One line per entry behind the proposal, nearest first. The move distance
 *  is a cosine distance (0 = the same change, 2 = the opposite), read to two
 *  decimals. */
export function playbookEntryLine(support: PlaybookSupport): string {
    return `${PLAYBOOK_SOURCE_LABELS[support.source.kind]} ${support.source.id} — distance ${support.distance}, move distance ${Number(support.moveDistance.toFixed(2))}`;
}
