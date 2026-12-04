import { createContext, useContext } from "react";
import type { ReviewVerdict } from "@convex/verdictReview";
import type { JudgeDisagreement } from "@/components/admin/verdict-review-model";

/** What a loaded `verdicts:judge` result leaves for the review: who answered,
 *  and where it disagreed. The positions' boards are not kept — the Verdicts
 *  are opened from the store by id. */
export type LoadedDisagreements = {
    model: string;
    promptVersion: string;
    disagreements: JudgeDisagreement[];
};

/** The owner–model disagreement review's state (PRD issue #11330), held
 *  above `/admin/verdicts` and `/admin/verdicts/$verdictId` so opening a
 *  disagreement is a navigation that keeps the loaded file. */
export type DisagreementReview = {
    loaded: LoadedDisagreements | null;
    verdicts: ReadonlyMap<string, ReviewVerdict>;
    /** The Verdicts named by the loaded file are still being opened. */
    loading: boolean;
    error: string | null;
    /** What the last ruling recorded, said once on the list. */
    notice: string | null;
    setNotice: (notice: string | null) => void;
    load: (file: File) => Promise<void>;
};

export const DisagreementReviewContext =
    createContext<DisagreementReview | null>(null);

export function useDisagreementReview(): DisagreementReview {
    const review = useContext(DisagreementReviewContext);
    if (review === null) {
        throw new Error(
            "useDisagreementReview outside DisagreementReviewProvider"
        );
    }
    return review;
}

/** Where a loaded file's disagreements are kept for this tab, so a reload or
 *  a link to one disagreement finds them. */
export const DISAGREEMENTS_STORAGE_KEY = "tolaria.verdict-disagreements.v1";

/** The kept disagreements, or `null` when none are kept or they do not read
 *  as such. */
export function readStoredDisagreements(
    storage: Pick<Storage, "getItem"> | undefined
): LoadedDisagreements | null {
    const text = storage?.getItem(DISAGREEMENTS_STORAGE_KEY);
    if (!text) return null;
    try {
        const raw = JSON.parse(text) as Partial<LoadedDisagreements>;
        return typeof raw.model === "string" &&
            typeof raw.promptVersion === "string" &&
            Array.isArray(raw.disagreements)
            ? (raw as LoadedDisagreements)
            : null;
    } catch {
        return null;
    }
}
