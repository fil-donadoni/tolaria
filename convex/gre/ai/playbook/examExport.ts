// An exam Verdict written in the shape of a Playbook entry, for the Playbook
// Policy experiment (PRD issue #12502; `GLOSSARY.md` § Exam Side): the
// experiment fits on the store's entries and is read on the exam, so each
// exam Verdict leaves as one row that reads the way an entry does — the
// position's Generated Vector, each candidate's, the right index(es), the
// Verdict id and its Decision Class — plus the picks the experiment is
// compared against on the same position:
//
//   - `brain`: the Brain alone, the search at the given budget, one pick per
//     seed as the Verdict candidate it is (`searchVerdict`, the pick
//     agreement's own run);
//   - `likeness`: when a Playbook is handed in, its first proposal read by
//     likeness, with no search behind it ("Playbook alone"). The search is
//     handed the Playbook only under a variant that weighs it; at the shipped
//     weight 0 the Brain's searches are today's, byte for byte.
//
// THE EXAM SIDE ONLY. A Verdict on the store side of the Playbook split
// (`playbookSideOfVerdict`) is refused before anything is computed: the
// experiment's exam file must never hold a decision the fit may read.

import type { Verdict } from "../verdicts/types";
import {
    searchVerdict,
    type VerdictSearchBudget,
} from "../verdicts/searchAgreement";
import type { Playbook } from "./consult";
import { playbookEntryOf, type PlaybookRefusal } from "./entry";
import { playbookSideOfVerdict } from "./split";
import type { PlaybookEntry, PlaybookSource } from "./types";

/** The exam rows' source: every exam Verdict is the owner's judgement. */
export const PLAYBOOK_EXAM_SOURCE: PlaybookSource = {
    id: "owner",
    kind: "owner",
};

/** The Brain alone on the row's position. */
export type PlaybookExamBrainPick = {
    iterations: number;
    seeds: number[];
    /** Per seed, the Verdict candidate the search picked, or `null` for a
     *  move that is none of them. */
    picks: (number | null)[];
    /** Seeds whose pick agrees with the Verdict (`agreesWithVerdict`). */
    agreed: number;
};

/** The Playbook read by likeness on the row's position: its first proposal
 *  as the Verdict candidate it is, `null` when it proposed nothing or a move
 *  that is none of them. */
export type PlaybookExamLikenessPick = {
    proposed: number | null;
    agrees: boolean;
    nearestDistance: number | null;
    support: number;
    confidence: number | null;
    pull: number | null;
};

/** One exam Verdict as the experiment reads it: an entry, plus the picks. */
export type PlaybookExamRow = PlaybookEntry & {
    side: "exam";
    brain: PlaybookExamBrainPick;
    likeness?: PlaybookExamLikenessPick;
};

/** `verdict` as an exam row, or why it is none. `examVerdictIds` is the
 *  ids of `heldOutVerdicts` over the WHOLE corpus, the split
 *  `playbook:export` reads. */
export function playbookExamRowOf(
    verdict: Verdict,
    examVerdictIds: ReadonlySet<string>,
    options: {
        catalogueVersion: string;
        budget: VerdictSearchBudget;
        playbook?: Playbook;
    }
): { row: PlaybookExamRow } | PlaybookRefusal {
    if (playbookSideOfVerdict(verdict, examVerdictIds) !== "exam") {
        return {
            verdictId: verdict.id,
            refused:
                "a store-side Verdict: the exam export holds the Exam Side only",
        };
    }
    const lowered = playbookEntryOf(verdict, {
        source: PLAYBOOK_EXAM_SOURCE,
        catalogueVersion: options.catalogueVersion,
    });
    if (!("entry" in lowered)) return lowered;
    const searched = searchVerdict(verdict, options.budget, options.playbook);
    if (searched.error !== undefined) {
        return { verdictId: verdict.id, refused: searched.error };
    }
    const reading = searched.playbook;
    return {
        row: {
            ...lowered.entry,
            side: "exam",
            brain: {
                iterations: options.budget.iterations,
                seeds: [...options.budget.seeds],
                picks: (searched.pickIndexes ?? []).map((i) =>
                    i >= 0 ? i : null
                ),
                agreed: searched.agreed,
            },
            ...(reading
                ? {
                      likeness: {
                          proposed: reading.proposed,
                          agrees: reading.agrees,
                          nearestDistance: reading.nearestDistance,
                          support: reading.support,
                          confidence: reading.confidence,
                          pull: reading.pull,
                      },
                  }
                : {}),
        },
    };
}
