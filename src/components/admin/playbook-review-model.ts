// The Playbook review's view state (issue #11779): pure functions its
// components read, so each one only draws.
import {
    candidateIndexOf,
    type ReviewPosition,
    type ReviewRuling,
} from "@convex/playbookReviewFile";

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

/** Whether a model was asked about this position: a blind file names none. */
export function modelAnswered(position: ReviewPosition): boolean {
    return position.model.verdictIndexes.length > 0;
}

function noteOf(note: string): Pick<ReviewRuling, "note"> {
    const trimmed = note.trim();
    return trimmed ? { note: trimmed } : {};
}

/** Pressing candidate `index`: the model was right when the move is its own,
 *  else that move is right instead. */
export function rulingOfMove(
    position: ReviewPosition,
    index: number,
    note: string
): ReviewRuling {
    const { positionId } = position;
    return reviewCandidateMarks(position, undefined)[index].model
        ? { positionId, ruling: "model", ...noteOf(note) }
        : {
              positionId,
              ruling: "other",
              ownerIndexes: position.candidates[index].verdictIndexes,
              ...noteOf(note),
          };
}

/** "Both stand": candidate `index` beside the model's move. Null when there
 *  is no model's move to stand beside, or `index` is that move. */
export function bothStandRuling(
    position: ReviewPosition,
    index: number,
    note: string
): ReviewRuling | null {
    const marks = reviewCandidateMarks(position, undefined);
    if (!marks.some((m) => m.model) || marks[index].model) return null;
    return {
        positionId: position.positionId,
        ruling: "both",
        ownerIndexes: position.candidates[index].verdictIndexes,
        ...noteOf(note),
    };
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

/** An uploaded owner sample: its name, its text (line endings made LF) and
 *  its positions. */
export type ReviewUpload = {
    name: string;
    text: string;
    positions: ReviewPosition[];
};

/** The position to open after ruling the one at `from`: the next unruled
 *  one after it, else the first unruled one before it, else none. */
export function nextUnruledId(
    positions: readonly ReviewPosition[],
    from: number,
    ruled: (positionId: string) => boolean
): string | null {
    const order = [...positions.slice(from + 1), ...positions.slice(0, from)];
    return order.find((p) => !ruled(p.positionId))?.positionId ?? null;
}

/** The download's name: the uploaded file's, marked as ruled. */
export function ruledFileName(uploaded: string): string {
    const base = uploaded.replace(/\.md$/i, "").replace(/\.ruled$/i, "");
    return `${base}.ruled.md`;
}
