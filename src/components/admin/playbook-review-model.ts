// The Playbook review's view state (issue #11779): pure functions the panel,
// the row and the detail read, so each component only draws.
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

/** The model's move as its candidate label. */
export function modelMoveLabel(position: ReviewPosition): string {
    const at = candidateIndexOf(
        position.candidates,
        position.model.verdictIndexes
    );
    return at < 0 ? "(no candidate)" : position.candidates[at].label;
}

/** The candidate the Bot played, by its label. */
export function botMoveLabel(position: ReviewPosition): string {
    const at = candidateIndexOf(position.candidates, [position.botPickIndex]);
    return at < 0 ? "(no candidate)" : position.candidates[at].label;
}

/** The two moves the owner rules between, in one line: "Model: X · Bot: Y",
 *  or "Model and Bot: X" when they are the same candidate. */
export function movesLine(position: ReviewPosition): string {
    const model = modelMoveLabel(position);
    const bot = botMoveLabel(position);
    const same =
        candidateIndexOf(position.candidates, position.model.verdictIndexes) ===
        candidateIndexOf(position.candidates, [position.botPickIndex]);
    return same ? `Model and Bot: ${model}` : `Model: ${model} · Bot: ${bot}`;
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
