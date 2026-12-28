// The Playbook's part of a bot decision, as the decision box shows it
// (ADR 0187 Decision 2, issue #15005).
//
// The DecisionTrace carries what the Playbook proposed (`PlaybookTrace`,
// `convex/gre/search.ts`). `playbookReading` turns it into what the box
// draws: the suggested move, the candidates right below it with their margin,
// how hard it pushed, or one sentence saying why there is no suggestion.
// `PLAYBOOK_SOURCE_LABELS` is exhaustive BY TYPE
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
import type { LadderRung } from "./playbook-ladder";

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

/** What the box draws of one consultation. */
export type PlaybookReading =
    | { kind: "silent"; sentence: string }
    | {
          kind: "suggestion";
          move: string;
          followed: boolean;
          /** Best first; empty when the proposal is not the Policy's, or
           *  nothing else was on the table. */
          runnersUp: LadderRung[];
          /** How hard it pushed the search, 0–100. */
          weight: number;
          /** Why it did not push at all; set only when it did not. */
          weightNote?: string;
          /** What judging by likeness alone would have proposed; set only
           *  beside a Policy's proposal. */
          likeness?: string;
      };

/** A score gap as the box shows it. Three decimals under a tenth, so a close
 *  call never reads as a tie. */
export function formatPolicyMargin(margin: number): string {
    if (margin <= 0) return "tied";
    return `−${margin.toFixed(margin < 0.1 ? 3 : 2)}`;
}

function weightOf(playbook: PlaybookTrace): {
    weight: number;
    weightNote?: string;
} {
    if (playbook.weight <= 0) {
        return { weight: 0, weightNote: "Shown only: the search ignores it." };
    }
    const pull = playbook.pull ?? 0;
    const weight = Math.round(pull * 100);
    return pull > 0
        ? { weight }
        : {
              weight,
              weightNote: "Too unsure to push: no better than chance.",
          };
}

function likenessOf(policy: NonNullable<PlaybookTrace["policy"]>): string {
    if (policy.likeness === null) {
        return "Likeness alone proposes nothing here.";
    }
    const confidence =
        policy.likenessConfidence === null
            ? ""
            : ` (confidence ${Number(policy.likenessConfidence.toFixed(2))})`;
    return `Likeness alone proposes ${policy.likeness}${confidence}; it does not count.`;
}

/** What the Playbook said about one decision. */
export function playbookReading(playbook: PlaybookTrace): PlaybookReading {
    // A question with no suggestion still cost the search its time.
    const asked =
        playbook.ms === undefined
            ? ""
            : ` Asked in ${Math.round(playbook.ms)} ms.`;
    if (playbook.absence) {
        return {
            kind: "silent",
            sentence: `No answer: ${PLAYBOOK_ABSENCE_LABELS[playbook.absence]}. The Bot played without it.${asked}`,
        };
    }
    if (playbook.uncovered) {
        return {
            kind: "silent",
            sentence: `No suggestion: it holds no entry at this kind of decision (${playbook.uncovered.join(", ")}).${asked}`,
        };
    }
    if (playbook.proposal === null) {
        return {
            kind: "silent",
            sentence: `No suggestion: no entry is near this position.${asked}`,
        };
    }
    return {
        kind: "suggestion",
        move: playbook.proposal,
        followed: playbook.followed,
        runnersUp: playbook.policy?.runnersUp ?? [],
        ...weightOf(playbook),
        ...(playbook.policy ? { likeness: likenessOf(playbook.policy) } : {}),
    };
}

/** Who an entry comes from: its kind, then its id when the id says more than
 *  the kind (`synthetic · claude-opus-5-5:high:judge-4`). */
export function playbookEntrySource({ source }: PlaybookSupport): string {
    const label = PLAYBOOK_SOURCE_LABELS[source.kind];
    const id = source.id.startsWith(`${source.kind}:`)
        ? source.id.slice(source.kind.length + 1)
        : source.id;
    return id === "" || id === source.kind ? label : `${label} · ${id}`;
}
