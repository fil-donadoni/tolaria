// The Playbook review's view state (issue #11779): pure functions the panel,
// the row and the detail read, so each component only draws.
import {
    candidateIndexOf,
    type ReviewPosition,
    type ReviewRuling,
} from "@convex/gre/ai/playbook/reviewFile";

/** What a candidate row is: the model's move, the Bot's, the owner's. */
export type ReviewCandidateMarks = {
    label: string;
    model: boolean;
    bot: boolean;
    owner: boolean;
};

/** Each shown candidate with the moves that name it. */
export function reviewCandidateMarks(
    position: ReviewPosition,
    ruling: ReviewRuling | undefined
): ReviewCandidateMarks[] {
    const modelAt = candidateIndexOf(
        position.candidates,
        position.model.verdictIndexes
    );
    const botAt = candidateIndexOf(position.candidates, [
        position.botPickIndex,
    ]);
    const ownerAt =
        ruling?.ownerIndexes === undefined
            ? -1
            : candidateIndexOf(position.candidates, ruling.ownerIndexes);
    return position.candidates.map((c, i) => ({
        label: c.label,
        model: i === modelAt,
        bot: i === botAt,
        owner: i === ownerAt,
    }));
}

/** The model's move as its candidate label. */
export function modelMoveLabel(position: ReviewPosition): string {
    const at = candidateIndexOf(
        position.candidates,
        position.model.verdictIndexes
    );
    return at < 0 ? "(no candidate)" : position.candidates[at].label;
}

/** A ruling in a few words, or "Not ruled". */
export function reviewRulingLabel(
    position: ReviewPosition,
    ruling: ReviewRuling | undefined
): string {
    if (ruling === undefined) return "Not ruled";
    if (ruling.ruling === "model") return "The model was right";
    const at = candidateIndexOf(position.candidates, ruling.ownerIndexes ?? []);
    const label = at < 0 ? "?" : position.candidates[at].label;
    return ruling.ruling === "both"
        ? `Both stand (with ${label})`
        : `Another move: ${label}`;
}

/** The download's name: the uploaded file's, marked as ruled. */
export function ruledFileName(uploaded: string): string {
    const base = uploaded.replace(/\.md$/i, "").replace(/\.ruled$/i, "");
    return `${base}.ruled.md`;
}
