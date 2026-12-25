import { useState } from "react";
import {
    parseReviewFile,
    reviewFileWithRulings,
    type ReviewPosition,
    type ReviewRuling,
} from "@convex/playbookReviewFile";
import {
    nextUnruledId,
    ruledFileName,
    type ReviewUpload,
} from "@/components/admin/playbook-review-model";
import { downloadTextFile } from "~/lib/downloadTextFile";
import {
    clearSavedReview,
    readSavedReview,
    saveReview,
} from "~/lib/playbookReviewStore";

export type PlaybookReviewState = {
    upload: ReviewUpload | null;
    positions: readonly ReviewPosition[];
    rulings: ReadonlyMap<string, ReviewRuling>;
    /** The position on the board; null only while no file is loaded. */
    open: ReviewPosition | null;
    /** The review came back from this browser's copy, not from an upload. */
    resumed: boolean;
    /** This browser refused to keep the last change. */
    saveFailed: boolean;
    error: string | null;
    load: (file: File) => Promise<void>;
    openPosition: (positionId: string) => void;
    /** Keep a ruling and open the next unruled position. */
    rule: (ruling: ReviewRuling) => void;
    download: () => void;
    forget: () => void;
};

/**
 * A Playbook owner sample being ruled (issue #11779, ADR 0187 Decision 5):
 * the markdown `playbook:synthetic report` writes, read in the browser, ruled
 * and downloaded with the rulings written in — it goes back to the Playbook.
 *
 * The rulings live in the page and in this browser's `localStorage`, so a
 * reload or a laptop gone to sleep resumes the review (issue #11837). Nothing
 * is stored in Convex. A file ruled in part also resumes when uploaded again;
 * loading another file replaces the review this browser kept.
 *
 * Held by the page, above its tabs: a look at another tab must not drop
 * rulings the browser refused to keep.
 */
export function usePlaybookReview(): PlaybookReviewState {
    const [restored] = useState(restoreSavedReview);
    const [upload, setUpload] = useState<ReviewUpload | null>(
        restored?.upload ?? null
    );
    const [rulings, setRulings] = useState<Map<string, ReviewRuling>>(
        restored?.rulings ?? new Map()
    );
    const [openId, setOpenId] = useState<string | null>(
        restored && firstToRule(restored.upload, restored.rulings)
    );
    const [resumed, setResumed] = useState(restored !== null);
    const [saveFailed, setSaveFailed] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Every change is kept in this browser as it is made: a ruling is never
    // only in page state.
    function keep(
        current: ReviewUpload,
        next: Map<string, ReviewRuling>
    ): boolean {
        const saved = saveReview({
            name: current.name,
            text: reviewFileWithRulings(current.text, next),
        });
        setSaveFailed(!saved);
        return saved;
    }

    async function load(file: File) {
        setError(null);
        setResumed(false);
        try {
            const text = (await file.text()).replace(/\r\n/g, "\n");
            const parsed = parseReviewFile(text);
            const next = { name: file.name, text, positions: parsed.positions };
            setUpload(next);
            setRulings(parsed.rulings);
            setOpenId(firstToRule(next, parsed.rulings));
            // A copy of another file must not resume in this one's place.
            if (!keep(next, parsed.rulings)) clearSavedReview();
        } catch (cause) {
            setUpload(null);
            setRulings(new Map());
            setOpenId(null);
            setError(
                cause instanceof Error ? cause.message : "Unreadable file"
            );
        }
    }

    function forget() {
        clearSavedReview();
        setUpload(null);
        setRulings(new Map());
        setOpenId(null);
        setResumed(false);
        setSaveFailed(false);
    }

    function rule(ruling: ReviewRuling) {
        if (upload === null) return;
        const next = new Map(rulings).set(ruling.positionId, ruling);
        setRulings(next);
        keep(upload, next);
        const at = upload.positions.findIndex(
            (p) => p.positionId === ruling.positionId
        );
        // With none left to rule, the last one stays on the board.
        setOpenId(
            nextUnruledId(upload.positions, at, (id) => next.has(id)) ??
                ruling.positionId
        );
    }

    function download() {
        if (upload === null) return;
        downloadTextFile(
            ruledFileName(upload.name),
            reviewFileWithRulings(upload.text, rulings),
            "text/markdown"
        );
    }

    const positions = upload?.positions ?? [];
    return {
        upload,
        positions,
        rulings,
        open: positions.find((p) => p.positionId === openId) ?? null,
        resumed,
        saveFailed,
        error,
        load,
        openPosition: setOpenId,
        rule,
        download,
        forget,
    };
}

/** Where a review opens: its first unruled position, else its first. */
function firstToRule(
    { positions }: ReviewUpload,
    rulings: ReadonlyMap<string, ReviewRuling>
): string | null {
    const first = positions.find((p) => !rulings.has(p.positionId));
    return (first ?? positions[0])?.positionId ?? null;
}

/** The review this browser kept, parsed as an upload would be; a copy that
 *  no longer parses is forgotten. */
function restoreSavedReview(): {
    upload: ReviewUpload;
    rulings: Map<string, ReviewRuling>;
} | null {
    const saved = readSavedReview();
    if (saved === null) return null;
    try {
        const parsed = parseReviewFile(saved.text);
        return {
            upload: {
                name: saved.name,
                text: saved.text,
                positions: parsed.positions,
            },
            rulings: parsed.rulings,
        };
    } catch {
        clearSavedReview();
        return null;
    }
}
