import type { PlaybookReviewState } from "~/hooks/usePlaybookReview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * The review's file (issue #11779): load one, how far it is, hand it back
 * with the rulings written in, or forget the copy this browser keeps (issue
 * #11837). It stands above the moves, so it never scrolls away under a long
 * list of them.
 */
export default function PlaybookReviewFile({
    review,
}: {
    review: PlaybookReviewState;
}) {
    const { upload, positions, rulings } = review;
    const allRuled = upload !== null && rulings.size === positions.length;
    return (
        <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 type-secondary text-text-muted">
                Owner sample (.md)
                <Input
                    type="file"
                    accept="text/markdown,.md"
                    onChange={(event) => {
                        const file = event.target.files?.[0];
                        // Cleared, so the same file can be chosen again.
                        event.target.value = "";
                        if (file) void review.load(file);
                    }}
                />
            </label>
            {upload !== null && (
                <>
                    <p
                        role="status"
                        className="break-words type-secondary text-text"
                    >
                        {rulings.size} of {positions.length} ruled ·{" "}
                        {upload.name}
                        {review.resumed && " · resumed from this browser"}
                        {allRuled && " · all ruled, download the file"}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            variant={allRuled ? "primary" : "secondary"}
                            onClick={review.download}
                        >
                            Download with my rulings
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={review.forget}
                        >
                            Clear saved review
                        </Button>
                    </div>
                </>
            )}
            {review.saveFailed && (
                <p className="type-secondary text-danger-strong">
                    This browser could not keep the review: download it to keep
                    your rulings.
                </p>
            )}
            {review.error !== null && (
                <p className="break-words type-secondary text-danger-strong">
                    {review.error}
                </p>
            )}
        </div>
    );
}
