// The Playbook review's copy in this browser (issue #11837): the owner sample
// being ruled, kept in `localStorage` so a reload, a crash or a laptop gone to
// sleep resumes the review instead of losing it. One review at a time, under
// one key: the uploaded file's name and its text WITH the rulings written in
// (`reviewFileWithRulings`), so restoring is the same parse an upload runs.
// Client-local only — nothing reaches Convex; the downloaded ruled file stays
// the hand-off to the Playbook.

export const PLAYBOOK_REVIEW_STORAGE_KEY = "tolaria:playbookReview:v1";

/** A review as this browser keeps it. */
export type SavedReview = { name: string; text: string };

/** The review this browser kept, or null (none, unreadable, or storage
 *  unavailable). */
export function readSavedReview(): SavedReview | null {
    try {
        const raw = window.localStorage.getItem(PLAYBOOK_REVIEW_STORAGE_KEY);
        if (raw === null) return null;
        const value = JSON.parse(raw) as Partial<SavedReview>;
        return typeof value.name === "string" && typeof value.text === "string"
            ? { name: value.name, text: value.text }
            : null;
    } catch {
        return null;
    }
}

/** Keep `review` in this browser; false when the browser refused it (quota,
 *  private mode), so the page can say the download is the only copy. */
export function saveReview(review: SavedReview): boolean {
    try {
        window.localStorage.setItem(
            PLAYBOOK_REVIEW_STORAGE_KEY,
            JSON.stringify(review)
        );
        return true;
    } catch {
        return false;
    }
}

/** Forget the review this browser kept. */
export function clearSavedReview(): void {
    try {
        window.localStorage.removeItem(PLAYBOOK_REVIEW_STORAGE_KEY);
    } catch {
        // nothing kept, nothing to forget
    }
}
